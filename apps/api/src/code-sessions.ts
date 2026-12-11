import { setPriority } from "node:os";
import { and, desc, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import { mkdir, readdir, readFile, realpath, rename, rm } from "node:fs/promises";
import { basename, isAbsolute, join, resolve, sep } from "node:path";
import type { Subprocess } from "bun";
import { CODE_ENGINE_NAMES, CODE_PRIORITIES, codeEngineModes, codeInstructionText, type CodeApproval, type CodeIssue, type CodePriority, type CodePullRequest, type CodeEngine, type CodeApprovalAnswer, type CodeCommand, type CodeFile, type CodeGitAction, type CodePermissionMode, type CodeQuestion, type CodeSession, type CodeSessionDetail, type CodeSessionStatus, type CodeStep, type CodeUsage } from "@agora/core";
import { activateClaudeAccount, activeClaudeAccountId, claudeAccessToken, claudeCodeEnv, claudeProfiles } from "./claude-accounts";
import { claudeProjectsDir, projectSlug, reasoningArgs, resultUsage, sessionExists, sessionLog, workspace, type ClaudeResult } from "./claude-code";
import type { Reasoning } from "./hermes";
import { engineBin, headlessEngine, type HeadlessEngine } from "./code-engines";
import { whenBranchFree as waitForBranch } from "./code-branch-wait";
import * as gitOps from "./code-git";
import { branchWaitText, GitError, githubAccess, githubToken, HELPER, onPlace, parseRepo, prepareWorktree, readGit, reattachBranch, removeWorktree, sessionBranch, writeCredentials } from "./code-git";
import { clip, isMode, planTitle, Transcript, withoutNul } from "./code-steps";
import { db, schema } from "./db";
import { env } from "./env";
import { BUILTIN_COMMANDS as BUILTINS, linkSkills, skillsDirOf, teamProfiles, teamSkills } from "./code-skills";
import { claudeMcpConfig, teamMcp, type EngineMcp } from "./engine-mcp";
import { publishToConversation } from "./events";
import { cliEnv } from "./host";
import { addHostForAgent, hostsFor, openSshForRun, sshNote, testHostForAgent, type SshAccess } from "./ssh";
import { readLines } from "./lines";
import { defineMessages, tr } from "./i18n";
import { serverOrcaReady } from "./server-orca";
import { serverTarget, codeMachine, fetchFileFrom, killOn, machineEngines, machineGithubAccess, machinePlace, machineRoot, MachineError, mustOn, sendFileTo, orcaAgentPane, orcaWorktree, q, remoteEngineBin, removeOrcaWorktree, reverseTunnel, runOn, setOrcaCard, spawnOn, writeOn, type HostRow, type OrcaCardStatus } from "./code-machine";
import { postEvent } from "./messages";
import { ARTIFACT_PAGE_RULES, postArtifact } from "./previews";
import { INLINE_IMAGE, MAX_INLINE_IMAGES, type AttachmentRow } from "./prompt";
import { repoEnv } from "./repo-env";
import { screenEnv } from "./screen";
import { recordEngineUsage, type EngineUsage } from "./usage";
import { hasReadableVault } from "./vaults";
import { VAULT_TOOL_NAMES, VAULT_TOOLS, vaultNote, vaultToolCall } from "./vault-tools";

/**
 * Claude Code sessions: a `claude` agent working in a directory of the
 * server, started by a bot (the agora_code Hermes plugin) on behalf of the
 * owner of the subscription, in a conversation.
 *
 * Every step (what it writes, each tool call with its detail and result) is
 * streamed to the conversation's members as it happens. The owner can write
 * to it while it works (the message reaches it at its next tool call),
 * approve or deny the actions Claude Code asks about, and stop it.
 *
 * A session started on a GitHub repository works in a git worktree of its own
 * (code-git.ts), from the clone the repository's sessions share, with the
 * project's credentials written into it (repo-env.ts). Once it is done, its
 * owner deletes the worktree; a new instruction recreates it on its branch.
 *
 * One `claude -p` process per run: it starts with an instruction and ends
 * with its answer; the next instruction resumes the same Claude Code session
 * (its id is the session's). Stdin stays open during the run for the owner's
 * messages and answers (stream-json control protocol, --permission-prompt-tool stdio).
 *
 * As in its terminal, the owner picks its permission mode (autonomous by
 * default, plan, accept edits, ask for everything), answers its questions
 * (AskUserQuestion), approves its plans (ExitPlanMode), follows its task list
 * and calls its skills and slash commands.
 */

type Row = typeof schema.codeSession.$inferSelect;
type Permissions = Row["permissions"];
type Json = Record<string, any>;
/**
 * `files`: joined to it, shown under it; `prompt`: its text with where they are on the server, and
 * `images` the images among them, shown to Claude Code (what is written on its stdin).
 */
type Instruction = { text: string; by: string | null; files?: CodeFile[]; prompt?: string; images?: Json[] };

type PendingApproval = CodeApproval & { requestId: string; toolUseId?: string; input: Json; suggestions: Json[] };

/** An ask_bot call: answered on its control request (`requestId`), with the JSON-RPC id of its tools/call. */
type PendingQuestion = {
  requestId: string;
  rpcId: unknown;
  text: string;
  context?: string;
  options: { label: string; description?: string }[];
  askedAt: Date;
  timer: ReturnType<typeof setTimeout>;
};

type Live = {
  row: Row;
  /** The machine it runs on (`row.hostId`), loaded once; null: the server. */
  host: HostRow | null;
  transcript: Transcript;
  /** A run is under way, from the instruction to its result (the process may not be there yet). */
  running: boolean;
  /**
   * The Claude Code process. It outlives a run that ended well: kept warm, it takes the next instruction,
   * and what it started in the background (a dev server, the browser on the conversation's screen) keeps
   * running in between, until WARM_MS without a run.
   */
  proc: Subprocess<"pipe", "pipe", "pipe"> | null;
  /** Lets go of the warm process at the end of WARM_MS. */
  idleTimer: ReturnType<typeof setTimeout> | null;
  /** Number of the latest process started: a process let go (cool) no longer touches the session's state. */
  procId: number;
  /** Instructions not written yet (the process is starting). */
  outbox: Instruction[];
  /** Written, not yet taken into account by Claude Code (--replay-user-messages acknowledges each). */
  unread: Instruction[];
  approval: PendingApproval | null;
  /** Name of the bot that started it, for its ask_bot tool (null: started by its owner, no tool). */
  bot: string | null;
  /** Its question to that bot (ask_bot), waiting for an answer. */
  question: PendingQuestion | null;
  /** That bot may read a vault of its requester (Coffre-fort): the vault tools are offered. */
  vault: boolean;
  /** Its login requests (vault_use_login) waiting for the requester's answer on their card. */
  vaultWaits: Set<string>;
  /** The Machines SSH of its running process: a machine it adds and tests (ssh_add_host) joins it. */
  ssh: SshAccess | null;
  /** Moments its bot must hear of (a run ended, it failed, it asks a question), counted; see onCodeMilestone. */
  milestone: number;
  /** The last of them a report already gave the bot (it was waiting on the session): no need to wake it. */
  delivered: number;
  activity: string | null;
  limit: CodeSession["limit"];
  stopping: boolean;
  /** Worktree to make before the next run (the first one; again after a failed clone, or once deleted). */
  prepare: { repo: string; branch: string; clone: string | null } | null;
  /** Instructions of a run whose clone failed: they go with the next one. */
  held: Instruction[];
  /** Its owner's messages written during a run, sent once it ended (or now, on request, or once it only waits). */
  queued: (Instruction & { id: string })[];
  /** Sends them once Claude Code has stayed quiet a while (watchQuiet). */
  quietTimer: ReturnType<typeof setTimeout> | null;
  /** A git action of the owner is under way. */
  gitBusy: boolean;
  /** The clone's state being read (one read at a time), and when the last one started. */
  gitReading: Promise<void> | null;
  gitReadAt: number;
  /** Steps changed since the last broadcast. */
  dirty: Map<string, CodeStep>;
  summaryDirty: boolean;
  flushTimer: ReturnType<typeof setTimeout> | null;
  saveTimer: ReturnType<typeof setTimeout> | null;
  /** Deleted by its owner: what its process still does is dropped. */
  deleted: boolean;
};

const live = new Map<string, Live>();

/** The machines' names, for the summaries: a list doesn't load each session's machine. */
const machineNames = new Map<string, string>();

async function knowMachineNames() {
  for (const h of await db.select({ id: schema.sshHost.id, name: schema.sshHost.name }).from(schema.sshHost)) machineNames.set(h.id, h.name);
}

/** The session's machine, loaded once; null on the server. */
async function hostOf(s: Live): Promise<HostRow | null> {
  if (!s.row.hostId) return null;
  // Someone's Mac: its tunnel's port changes with each connection of their app, read again each time.
  if (s.host && !s.host.deviceUserId) return s.host;
  const [h] = await db.select().from(schema.sshHost).where(eq(schema.sshHost.id, s.row.hostId));
  if (!h) throw new CodeSessionError("gone", "Its machine was removed from Settings › Machines.");
  s.host = h;
  machineNames.set(h.id, h.name);
  return h;
}

/** Where its git commands and files run (code-git.ts onPlace): its machine, or the server (null). */
const placeOf = async (s: Live) => {
  const h = await hostOf(s);
  return h ? machinePlace(h) : null;
};

/** Its worktree's card in the machine's Orca, kept in step with it. */
function orcaCard(s: Live, status: OrcaCardStatus, comment?: string) {
  const r = s.row;
  // Its machine's Orca, or the server's when that one made its worktree.
  const target = s.host ?? (r.worktree?.orca ? serverTarget : null);
  if (!target || !r.worktree || r.worktree.removedAt || r.cwd.includes("/pending-")) return;
  setOrcaCard(target, r.cwd, status, comment);
}

/**
 * Its Claude Code as an agent of the Orca that made its worktree (its machine's, or the server's):
 * the status hooks' environment and plugin of a terminal named after it (code-machine.ts
 * orcaAgentPane). Null without an Orca worktree, or when that Orca can't show it.
 */
async function orcaAgent(s: Live, host: HostRow | null) {
  const r = s.row;
  if (!r.worktree?.orca || r.worktree.removedAt || r.cwd.includes("/pending-")) return null;
  return orcaAgentPane(host ?? serverTarget, r.cwd, r.title).catch((err) => {
    console.error("code session: orca agent", err instanceof Error ? err.message : err);
    return null;
  });
}

const FLUSH_MS = 150;
const SAVE_MS = 2_000;
/** Steps kept in the database: the latest ones. */
const MAX_STEPS = 800;
const STOP_GRACE_MS = 5_000;
/** How long a session's Claude Code process, and what it left running, waits for its next instruction. */
const WARM_MS = 2 * 60 * 60_000;
/** A process let go: Claude Code stops its background tasks and exits, or is killed after this. */
const COOL_GRACE_MS = 60_000;

/** Claude Code's answer when the account ran out of its subscription's usage. */
const LIMIT_HIT = /hit your .*limit|usage limit reached|limit reached/i;

/** Sessions act on their own unless their owner picks another mode. */
const DEFAULT_MODE: CodePermissionMode = "bypassPermissions";

const modeOf = (r: Row): CodePermissionMode => (isMode(r.permissions.mode) ? r.permissions.mode : DEFAULT_MODE);
/** The mode a plan approved goes on in: the last one the session had besides plan. */
const actModeOf = (r: Row): CodePermissionMode => (isMode(r.permissions.actMode) && r.permissions.actMode !== "plan" ? r.permissions.actMode : DEFAULT_MODE);

function setMode(r: Row, mode: CodePermissionMode) {
  r.permissions = { ...r.permissions, mode, ...(mode !== "plan" && { actMode: mode }) };
}

const PROJECT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:\-[\]]{0,99}$/;

export class CodeSessionError extends Error {
  /** `detail`: what went wrong, for the person (a git failure, a bad repository). */
  constructor(
    public code: "not_found" | "invalid" | "gone" | "busy" | "git",
    public detail?: string,
  ) {
    super(detail ?? code);
  }
}

/* ---------- reading ---------- */

/**
 * A session is done once its pull request is merged, not when Claude Code stops talking: until
 * then it only waits for the next instruction.
 */
const statusOf = (r: Row): CodeSessionStatus => (r.status === "idle" && r.git?.pr?.state === "merged" ? "done" : r.status);

function summary(s: Live): CodeSession {
  const r = s.row;
  const a = s.approval;
  return {
    id: r.id,
    conversationId: r.conversationId,
    engine: r.engine,
    agentId: r.agentId,
    requestedBy: r.requestedBy,
    title: r.title,
    // Its question to its bot holds the run as an approval does.
    status: s.question && r.status === "running" ? "waiting" : statusOf(r),
    priority: r.priority,
    parked: r.parkedAt != null,
    issue: r.issue ?? null,
    cwd: r.cwd,
    machine: r.hostId ? { id: r.hostId, name: machineNames.get(r.hostId) ?? s.host?.name ?? "?" } : null,
    repo: r.repo,
    git: r.git,
    worktree: r.worktree,
    model: r.model,
    effort: r.effort,
    fast: r.fast,
    mode: modeOf(r),
    todos: s.transcript.todos,
    commands: r.commands,
    account: r.account,
    activity: s.activity,
    // Always sent, even empty: clients merge summaries into what they hold, an absent key would keep the old queue.
    queued: s.queued.map((m) => ({ id: m.id, text: m.text, by: m.by, files: m.files?.length ?? 0 })),
    limit: s.limit,
    approval: a && {
      id: a.id,
      kind: a.kind,
      tool: a.tool,
      title: a.title,
      ...(a.detail && { detail: a.detail }),
      choices: a.choices,
      ...(a.questions && { questions: a.questions }),
      ...(a.plan !== undefined && { plan: a.plan }),
    },
    question: s.question && {
      bot: s.bot ?? "",
      text: s.question.text,
      ...(s.question.context && { context: s.question.context }),
      ...(s.question.options.length && { options: s.question.options }),
      askedAt: s.question.askedAt.toISOString(),
    },
    result: r.result,
    usage: r.usage,
    stepCount: s.transcript.steps.length,
    instruction: lastInstruction(s.transcript.steps),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

const INSTRUCTION_MAX = 200;

/** The last instruction given to the session, cut short: what it is working on, and who asked. */
function lastInstruction(steps: CodeStep[]): CodeSession["instruction"] {
  const last = steps.findLast((st) => st.kind === "user");
  if (last?.kind !== "user") return null;
  const text = codeInstructionText(last).replace(/\s+/g, " ").trim();
  return { by: last.by, text: text.length > INSTRUCTION_MAX ? `${text.slice(0, INSTRUCTION_MAX - 1)}…` : text };
}

function fromRow(row: Row): Live {
  return {
    row,
    host: null,
    transcript: new Transcript(row.cwd, row.steps, row.todos),
    running: false,
    proc: null,
    idleTimer: null,
    procId: 0,
    outbox: [],
    unread: [],
    approval: null,
    bot: null,
    question: null,
    vault: false,
    vaultWaits: new Set(),
    ssh: null,
    milestone: 0,
    delivered: 0,
    activity: null,
    limit: null,
    stopping: false,
    prepare: null,
    held: [],
    queued: [],
    quietTimer: null,
    gitBusy: false,
    gitReading: null,
    gitReadAt: 0,
    dirty: new Map(),
    summaryDirty: false,
    flushTimer: null,
    saveTimer: null,
    deleted: false,
  };
}

/** The live session, loaded from the database when it is not running. */
async function load(id: string, conversationId?: string): Promise<Live> {
  let s = live.get(id);
  if (!s) {
    const [row] = await db.select().from(schema.codeSession).where(eq(schema.codeSession.id, id));
    if (!row) throw new CodeSessionError("not_found");
    // Loaded meanwhile by another request.
    s = live.get(id) ?? fromRow(row);
    live.set(id, s);
    if (row.hostId) await hostOf(s).catch((err) => console.error("code session: machine", err));
  }
  if (conversationId && s.row.conversationId !== conversationId) throw new CodeSessionError("not_found");
  return s;
}

export async function getCodeSession(id: string, conversationId?: string): Promise<CodeSessionDetail> {
  const s = await load(id, conversationId);
  return { ...summary(s), steps: s.transcript.steps };
}

/**
 * A list row: every column but the steps (a long session's transcript weighs megabytes; read for every
 * session of a list, it held the API for seconds), with their count and the last instruction, read by
 * Postgres itself.
 */
const { steps: _steps, ...listColumns } = getTableColumns(schema.codeSession);
// The steps weigh megabytes: a list reads their count and the last instruction kept beside them (save).
const listFields = listColumns;
type ListRow = Omit<Row, "steps">;

/** A session of a list: the live one when it runs, else from its row without loading its steps. */
function listSummary(row: ListRow): CodeSession {
  const s = live.get(row.id);
  if (s) return summary(s);
  return { ...summary(fromRow({ ...row, steps: [] })), stepCount: row.stepCount, instruction: row.instruction ?? null };
}

/** A conversation's sessions, newest first, without their steps. */
export async function listCodeSessions(conversationId: string): Promise<CodeSession[]> {
  await knowMachineNames().catch(() => {});
  const rows = await db
    .select(listFields)
    .from(schema.codeSession)
    .where(eq(schema.codeSession.conversationId, conversationId))
    .orderBy(desc(schema.codeSession.createdAt));
  return rows.map(listSummary);
}

/** The latest sessions of these conversations, all together (the Sessions page): the last changed first. */
export async function listCodeSessionsOf(conversationIds: string[], limit = 100): Promise<CodeSession[]> {
  if (!conversationIds.length) return [];
  await knowMachineNames().catch(() => {});
  const rows = await db
    .select(listFields)
    .from(schema.codeSession)
    .where(inArray(schema.codeSession.conversationId, conversationIds))
    .orderBy(desc(schema.codeSession.updatedAt))
    .limit(limit);
  return rows.map(listSummary);
}

/**
 * What a bot needs to follow a session: status, answer, the actions since the last instruction,
 * and the instructions and git actions of everyone (its owner drives it from the panel too).
 */
export async function codeSessionReport(id: string) {
  const s = await load(id);
  const steps = s.transcript.steps;
  const since = steps.findLastIndex((st) => st.kind === "user");
  const actions = steps
    .slice(since + 1)
    .filter((st): st is Extract<CodeStep, { kind: "tool" }> => st.kind === "tool" && !st.parentId)
    .slice(-25)
    .map((st) => `${{ done: "✓", running: "…", error: "✗", denied: "✗ (refusé)" }[st.status]} ${st.name}: ${st.title}`);
  const history = steps
    .filter((st) => st.kind === "user" || st.kind === "git")
    .slice(-10)
    .map((st) => (st.kind === "user" ? `${st.by ?? "?"}: ${clipLine(codeInstructionText(st), 400)}` : `[git ${st.action}${st.ok ? "" : " failed"}${st.by ? ` by ${st.by}` : ""}] ${st.text}`));
  const { id: _, conversationId: __, agentId: ___, requestedBy: ____, commands: _____, ...rest } = summary(s);
  // Its question to the bot: claude_code_wait returns on it, and claude_code_send answers it.
  const { question: _q, ...report } = rest;
  const q = s.question;
  const question = q && { text: q.text, ...(q.context && { context: q.context }), ...(q.options.length && { options: q.options }), asked_at: q.askedAt.toISOString() };
  // The bot now knows where the session stands: what it waited for is no reason to wake it.
  if (q || !s.running) s.delivered = s.milestone;
  return { session_id: id, ...report, ...(question && { question }), actions, history };
}

/* ---------- waking the bot ---------- */

/** Why a session needs its bot: its run ended, it failed, or it asks the bot a question (ask_bot). */
export type CodeMilestoneReason = "idle" | "failed" | "question";
export type CodeMilestone = { sessionId: string; conversationId: string; agentId: string; requestedBy: string; title: string; reason: CodeMilestoneReason; seq: number };

let milestoneHandler: ((m: CodeMilestone) => void) | null = null;
/** Who hears of a session's milestones (code-wake.ts): set once at startup, kept out of here to avoid an import cycle with bot-runner. */
export const onCodeMilestone = (handler: (m: CodeMilestone) => void) => {
  milestoneHandler = handler;
};

/** Where the session's milestones stand: the latest, and the latest a report already gave the bot. */
export const codeMilestoneState = (id: string) => {
  const s = live.get(id);
  return s ? { milestone: s.milestone, delivered: s.delivered, running: s.running } : null;
};

/**
 * A moment the bot that started the session must hear of. Its own run ending wakes it only when the
 * bot gave the last instruction: once the owner drives the session from its panel, the bot stays out of it.
 * Its question is addressed to the bot whoever drives.
 */
function milestone(s: Live, reason: CodeMilestoneReason) {
  const r = s.row;
  if (!r.agentId || !r.requestedBy || !s.bot || s.deleted) return;
  if (reason !== "question") {
    const last = s.transcript.steps.findLast((st) => st.kind === "user");
    if (last?.kind === "user" && last.by !== s.bot) return;
  }
  s.milestone += 1;
  milestoneHandler?.({ sessionId: r.id, conversationId: r.conversationId, agentId: r.agentId, requestedBy: r.requestedBy, title: r.title, reason, seq: s.milestone });
}

/* ---------- broadcasting and saving ---------- */

function touch(s: Live, steps: (CodeStep | undefined)[] = [], summaryChanged = false) {
  if (s.deleted) return;
  // A step: it acts, its waiting messages wait a little longer.
  if (s.queued.length && steps.length) watchQuiet(s);
  for (const step of steps) if (step) s.dirty.set(step.id, step);
  if (summaryChanged || steps.length) s.summaryDirty = true;
  s.flushTimer ??= setTimeout(() => void flush(s), FLUSH_MS);
  s.saveTimer ??= setTimeout(() => void save(s), SAVE_MS);
}

async function flush(s: Live) {
  if (s.flushTimer) clearTimeout(s.flushTimer);
  s.flushTimer = null;
  if (s.deleted) return;
  const { conversationId, id } = s.row;
  const steps = [...s.dirty.values()];
  s.dirty.clear();
  try {
    for (const step of steps) await publishToConversation(conversationId, { type: "code.step", conversationId, sessionId: id, step });
    if (s.summaryDirty) {
      s.summaryDirty = false;
      await publishToConversation(conversationId, { type: "code.session", conversationId, session: summary(s) });
    }
  } catch (err) {
    console.error("code session: broadcast", err);
  }
}

async function save(s: Live) {
  if (s.saveTimer) clearTimeout(s.saveTimer);
  s.saveTimer = null;
  if (s.deleted) return;
  const r = s.row;
  r.updatedAt = new Date();
  try {
    await db
      .update(schema.codeSession)
      .set({
        status: r.status,
        priority: r.priority,
        parkedAt: r.parkedAt,
        issue: r.issue,
        result: r.result && withoutNul(r.result),
        model: r.model,
        effort: r.effort,
        fast: r.fast,
        permissions: r.permissions,
        cwd: r.cwd,
        hostId: r.hostId,
        git: r.git,
        worktree: r.worktree,
        account: r.account,
        engineThread: r.engineThread,
        // What a command printed may hold binary bytes: one NUL would fail the whole save, every time.
        steps: withoutNul(s.transcript.steps.slice(-MAX_STEPS)),
        stepCount: s.transcript.steps.length,
        instruction: withoutNul(lastInstruction(s.transcript.steps)),
        todos: withoutNul(s.transcript.todos),
        commands: r.commands,
        usage: r.usage,
        updatedAt: r.updatedAt,
      })
      .where(eq(schema.codeSession.id, r.id));
  } catch (err) {
    console.error("code session: save", err);
  }
}

/** Status reached at the end of a run: saved and broadcast right away, with where its clone stands now. */
async function settle(s: Live, status: CodeSessionStatus) {
  s.row.status = status;
  await refreshGit(s);
  const card = statusOf(s.row) === "done" ? "completed" : "in-review";
  orcaCard(s, card, { idle: s.row.result?.split("\n").find((l) => l.trim()), failed: "Échec : voir la session dans Agora", stopped: "Arrêtée", running: undefined, waiting: undefined, done: undefined }[status] ?? undefined);
  touch(s, [], true);
  await save(s);
  await flush(s);
  if (status === "idle" || status === "failed") milestone(s, status);
}

function setStatus(s: Live, status: CodeSessionStatus) {
  if (s.row.status === status) return;
  s.row.status = status;
  touch(s, [], true);
}

/** Reads of the clone asked from the panel, at most this often: each one queries GitHub. */
const GIT_READ_MS = 15_000;
/** A tool call after which the branch or its pull request may have changed. */
const GIT_TOUCHING = /\bgit\b[^\n|;&]*?\s(push|commit|merge|rebase|reset|checkout|switch|pull)\b|\bgh\s+pr\b|github\.com\/[^\s/]+\/[^\s/]+\/pull\/\d+/;

/**
 * The clone's state read again and broadcast, one read at a time: during a run after a tool call
 * that pushed or touched a pull request, and when a member looks at the session (`throttle`: not
 * more often than GIT_READ_MS, a merge done on GitHub shows up at the next look).
 */
async function rereadGit(s: Live, throttle: boolean) {
  if (s.gitReading) return s.gitReading;
  if (throttle && Date.now() - s.gitReadAt < GIT_READ_MS) return;
  s.gitReadAt = Date.now();
  const before = JSON.stringify(s.row.git);
  s.gitReading = (async () => {
    try {
      await refreshGit(s);
      if (JSON.stringify(s.row.git) !== before) {
        touch(s, [], true);
        if (!s.running) await save(s);
      }
    } finally {
      s.gitReading = null;
    }
  })();
  return s.gitReading;
}

/** A member looking at the session: its branch and pull request as they are now (a PR merged on GitHub). */
export async function refreshCodeSessionGit(id: string, conversationId?: string) {
  const s = await load(id, conversationId);
  if (!s.gitBusy && !s.prepare) await rereadGit(s, true);
  return summary(s);
}

/**
 * The session's pull request was merged outside its panel (a bot's merge request a person approved,
 * github-merge.ts): recorded in its steps and the conversation like a merge from the panel, and its
 * branch read again.
 */
export async function noteCodeSessionMerge(id: string, conversationId: string, by: string, pr: CodePullRequest, method: string) {
  const s = await load(id, conversationId);
  gitStep(s, "merge", true, gitOps.mergedText(pr, method), by);
  await postEvent(s.row.conversationId, { type: "code.pr", actor: by, title: s.row.title, sessionId: s.row.id, number: pr.number, url: pr.url, merged: true }).catch((err) =>
    console.error("code session: pr event", err),
  );
  if (!s.gitBusy && !s.prepare) await rereadGit(s, false);
  touch(s, [], true);
  if (!s.running) await save(s);
  return summary(s);
}

/**
 * Reads where the clone stands. A pull request Claude Code opened itself (gh, in its terminal) is
 * found by the links it printed, and announced like one opened from the panel.
 */
async function refreshGit(s: Live) {
  // Its worktree is gone: its state stays as it was last read.
  if (s.row.worktree?.removedAt) return;
  const before = s.row.git?.pr ?? null;
  const texts = s.transcript.steps.flatMap((st) => (st.kind === "tool" ? [st.input ?? "", st.output ?? ""] : st.kind === "text" ? [st.text] : []));
  // Not made yet on its machine: nothing to read.
  if (s.row.hostId && s.prepare) return;
  const where = await placeOf(s).catch(() => undefined);
  if (where === undefined) return;
  s.row.git = await onPlace(where, () => readGit(s.row.cwd, { repo: s.row.repo, pulls: gitOps.pullRequestLinks(texts) })).catch(
    (err) => (console.error("code session: git state", err), s.row.git),
  );
  const pr = s.row.git?.pr;
  if (!pr || (before?.number === pr.number && before.url === pr.url) || s.gitBusy) return;
  // Opened from the panel: runGitAction announces it.
  if (s.transcript.steps.some((st) => st.kind === "git" && st.action === "pr" && st.ok && st.text.includes(`#${pr.number}`))) return;
  gitStep(s, "pr", true, gitOps.prFoundText(pr), null);
  await postEvent(s.row.conversationId, {
    type: "code.pr",
    actor: "Claude Code",
    title: s.row.title,
    sessionId: s.row.id,
    number: pr.number,
    url: pr.url,
    merged: pr.state === "merged",
  }).catch((err) => console.error("code session: pr event", err));
}

function gitStep(s: Live, action: CodeGitAction, ok: boolean, text: string, by: string | null) {
  touch(s, [s.transcript.add({ id: crypto.randomUUID(), kind: "git", action, ok, text, by })]);
}

function notice(s: Live, code: "stopped" | "restart" | "error", text?: string) {
  touch(s, [s.transcript.add({ id: crypto.randomUUID(), kind: "notice", code, ...(text && { text }) })]);
}

/* ---------- starting and driving ---------- */

export async function startCodeSession(opts: {
  conversationId: string;
  agentId: string | null;
  /** Owner of the subscription on whose behalf it runs (checked by the caller). */
  requestedBy: string;
  /** Who gives the instruction, as shown in the steps (the bot's name, or the owner's). */
  by: string;
  /** The bot's name for the conversation's event line (null: started by the owner). */
  botName: string | null;
  /** Posts the conversation's event line; false when the card goes into the bot's reply instead. */
  announce: boolean;
  title: string;
  task: string;
  /** The agent CLI it runs on (default: Claude Code); the caller checks it is installed and the person's. */
  engine?: CodeEngine;
  /**
   * Sub-directory of the Claude Code workspace, shared by the sessions that name it. Once it holds a
   * clone of a GitHub repository, each session gets a worktree of that clone instead, as with `repo`.
   */
  project?: string;
  model?: string;
  /** Its effort and fast mode (the caller checks the model has them). */
  reasoning?: Reasoning;
  /** GitHub repository (owner/name or URL): the session works in a worktree of its clone, made before the first run. */
  repo?: string;
  /** Its branch to work on (default: a new one named after the session). */
  branch?: string;
  /** Its permission mode (default: it acts on its own); plan: it starts by writing a plan to approve. */
  mode?: CodePermissionMode;
  /** Attachments of the conversation joined to the task (checked by the caller). */
  files?: AttachmentRow[];
  /** The webhook whose call started the bot's turn (webhooks.ts): its rules follow the session. */
  webhookId?: string | null;
  /** The machine it runs on (code-machine.ts codeMachine, checked by the caller); default: the server. */
  host?: HostRow | null;
}): Promise<CodeSession> {
  const task = opts.task.trim();
  const files = opts.files ?? [];
  const project = opts.project?.trim();
  const model = opts.model?.trim() || null;
  const engine = opts.engine ?? "claude";
  if ((!task && !files.length) || (project && !PROJECT.test(project)) || (model && !MODEL.test(model))) throw new CodeSessionError("invalid");
  if (opts.mode && !codeEngineModes(engine).includes(opts.mode)) throw new CodeSessionError("invalid", `${engine} sessions have no ${opts.mode} mode.`);
  const repo = opts.repo?.trim() ? parseRepo(opts.repo) : null;
  if (opts.repo?.trim() && !repo) throw new CodeSessionError("invalid", `Not a GitHub repository: ${opts.repo}. Expected owner/name or its URL.`);
  const id = crypto.randomUUID();
  const root = await workspace();
  const host = opts.host ?? null;
  if (host) return startOnMachine(opts, { id, root, host, task, files, project, model, engine, repo });
  // A project an earlier session cloned a repository into: its sessions get worktrees of that clone,
  // instead of all working in it at once.
  const projectDir = project ? join(root, "projects", project) : null;
  const projectRepo = projectDir ? await gitOps.cloneOf(projectDir) : null;
  const shared =
    projectDir && projectRepo && (!repo || projectRepo.toLowerCase() === repo.toLowerCase())
      ? { repo: projectRepo, clone: projectDir }
      : repo
        ? { repo, clone: cloneDir(root, repo) }
        : null;
  // A repository's worktree is made by git, before the first run.
  const cwd = shared ? join(worktreesDir(root), `${shared.repo.split("/")[1]}-${id.slice(0, 8)}`) : join(root, "projects", project || `session-${id.slice(0, 8)}`);
  if (!shared) await mkdir(cwd, { recursive: true });
  // Untitled (started from the panel): Claude Code names it from the task, the first line otherwise.
  const named = opts.title.trim() ? null : await nameTask(shared ? root : cwd, task || files.map((f) => f.name).join(", "));
  const title = opts.title.trim().slice(0, 200) || named?.title || (task.split("\n")[0] || files.map((f) => f.name).join(", ")).slice(0, 120);
  const branch = shared ? opts.branch?.trim() || sessionBranch(title, id) : null;
  const [row] = await db
    .insert(schema.codeSession)
    .values({
      id,
      conversationId: opts.conversationId,
      agentId: opts.agentId,
      requestedBy: opts.requestedBy,
      webhookId: opts.webhookId ?? null,
      title,
      engine,
      status: "running",
      cwd,
      repo: shared?.repo ?? null,
      worktree: shared && branch ? { branch, removedAt: null, clone: shared.clone } : null,
      model,
      effort: opts.reasoning?.effort || null,
      fast: !!opts.reasoning?.fast,
      permissions: { allowedTools: [], dirs: [], ...(opts.mode && opts.mode !== DEFAULT_MODE && { mode: opts.mode }) },
      steps: [],
    })
    .returning();
  const s = fromRow(row!);
  if (named) recordQuickUsage(s.row, named.result);
  if (shared && branch) s.prepare = { ...shared, branch };
  live.set(id, s);
  if (opts.announce) await announceCodeSession(opts.conversationId, id, title, opts.botName);
  instruct(s, await withFiles(root, id, { text: task, by: opts.by }, files));
  return summary(s);
}

/**
 * A session on a machine (code-machine.ts): its directory is the machine's. On a repository, the
 * machine's Orca makes its worktree before the first run (its path is known then); otherwise it gets
 * a directory of the machine's ~/.agora/projects.
 */
async function startOnMachine(
  opts: Parameters<typeof startCodeSession>[0],
  c: { id: string; root: string; host: HostRow; task: string; files: AttachmentRow[]; project: string | undefined; model: string | null; engine: CodeEngine; repo: string | null },
): Promise<CodeSession> {
  const { id, host, task, files, repo } = c;
  const remoteRoot = await machineRoot(host).catch((err) => {
    throw new CodeSessionError("invalid", err instanceof Error ? err.message : String(err));
  });
  const cwd = repo ? `${remoteRoot}/worktrees/pending-${id.slice(0, 8)}` : `${remoteRoot}/projects/${c.project || `session-${id.slice(0, 8)}`}`;
  if (!repo) await mustOn(host, `mkdir -p ${q(cwd)}`).catch((err) => Promise.reject(new CodeSessionError("invalid", err instanceof Error ? err.message : String(err))));
  // Named on the server: the title needs no files.
  const named = opts.title.trim() ? null : await nameTask(c.root, task || files.map((f) => f.name).join(", "));
  const title = opts.title.trim().slice(0, 200) || named?.title || (task.split("\n")[0] || files.map((f) => f.name).join(", ")).slice(0, 120);
  const branch = repo ? opts.branch?.trim() || sessionBranch(title, id) : null;
  const [row] = await db
    .insert(schema.codeSession)
    .values({
      id,
      conversationId: opts.conversationId,
      agentId: opts.agentId,
      requestedBy: opts.requestedBy,
      webhookId: opts.webhookId ?? null,
      title,
      engine: c.engine,
      status: "running",
      cwd,
      hostId: host.id,
      repo,
      worktree: repo && branch ? { branch, removedAt: null } : null,
      model: c.model,
      effort: opts.reasoning?.effort || null,
      fast: !!opts.reasoning?.fast,
      permissions: { allowedTools: [], dirs: [], ...(opts.mode && opts.mode !== DEFAULT_MODE && { mode: opts.mode }) },
      steps: [],
    })
    .returning();
  const s = fromRow(row!);
  s.host = host;
  machineNames.set(host.id, host.name);
  if (named) recordQuickUsage(s.row, named.result);
  if (repo && branch) s.prepare = { repo, branch, clone: null };
  live.set(id, s);
  if (opts.announce) await announceCodeSession(opts.conversationId, id, title, opts.botName);
  instruct(s, await withFiles(c.root, id, { text: task, by: opts.by }, files, host));
  return summary(s);
}

const TITLE_TIMEOUT_MS = 30_000;

const TITLE_SYSTEM = [
  "You name a coding task, like the title of its ticket. Answer with the title only: no preamble, no quotes, no final period.",
  "At most 60 characters, in the language of the task. Name what is to be done, not how. Keep the issue or pull request number the task refers to (#402).",
].join("\n");

/** A title for a task given without one, by Claude Code: null when it could not write one. */
async function nameTask(cwd: string, task: string) {
  const answer = await quickClaude(cwd, TITLE_SYSTEM, clip(task, 4_000), TITLE_TIMEOUT_MS);
  const title = answer && cleanMessage(answer.text).split("\n")[0]!.replace(/[.\s]+$/, "").slice(0, 120);
  return title ? { title, result: answer.result } : null;
}

/** The conversation's event line for a session, with its card (when no reply of the bot holds it). */
export const announceCodeSession = (conversationId: string, sessionId: string, title: string, bot: string | null) =>
  postEvent(conversationId, { type: "code.started", bot, title, sessionId });

/**
 * An instruction for the session: written to Claude Code while it works (it reads it at its next
 * tool call), or the start of a new run that resumes the session.
 */
export async function sendToCodeSession(id: string, text: string, by: string, conversationId?: string, files: AttachmentRow[] = [], opts: { queue?: boolean } = {}) {
  const s = await load(id, conversationId);
  if (!text.trim() && !files.length) throw new CodeSessionError("invalid");
  const m = await withFiles(await workspace(), s.row.id, { text: text.trim(), by }, files, await hostOf(s));
  // Its owner writes while it works: the message waits for the end of the run (a question is answered at once).
  if (opts.queue && s.running && !s.stopping && !s.question) {
    s.queued.push({ ...m, id: crypto.randomUUID() });
    watchQuiet(s);
    touch(s, [], true);
  } else instruct(s, m);
  return summary(s);
}

/** A waiting message: sent now (read at its next step), reworded, or taken out. */
export async function changeQueuedMessage(id: string, queuedId: string, change: { send: true } | { text: string } | { remove: true }, conversationId?: string) {
  const s = await load(id, conversationId);
  const i = s.queued.findIndex((m) => m.id === queuedId);
  // Already sent or taken out (a second click, the run that ended meanwhile): nothing left to do.
  if (i < 0 && !("text" in change)) return summary(s);
  if (i < 0) throw new CodeSessionError("gone");
  if ("send" in change) instruct(s, s.queued.splice(i, 1)[0]!);
  else if ("remove" in change) s.queued.splice(i, 1);
  else {
    const m = s.queued[i]!;
    const text = change.text.trim();
    if (!text && !m.files?.length) throw new CodeSessionError("invalid");
    // The files' note follows the words.
    const note = m.prompt && m.text ? m.prompt.slice(m.text.length) : m.prompt && !m.text ? `\n\n${m.prompt}` : "";
    s.queued[i] = { ...m, text, ...(m.prompt && { prompt: `${text}${note}`.trim() }) };
  }
  touch(s, [], true);
  return summary(s);
}

/**
 * Claude Code done with its turn but not with its run: it waits on a background task (a long test suite,
 * a wakeup) without acting. Waiting messages go after QUIET_MS without a new step and with no action
 * under way, as it reads them between turns (the run would otherwise hold them for as long as the task).
 */
const QUIET_MS = 20_000;
function watchQuiet(s: Live) {
  if (s.quietTimer) clearTimeout(s.quietTimer);
  s.quietTimer = null;
  if (!s.queued.length || !s.running || s.row.engine !== "claude") return;
  s.quietTimer = setTimeout(() => {
    s.quietTimer = null;
    if (!s.queued.length || !s.running || s.stopping || s.question || s.approval || !s.proc) return;
    const acting = s.transcript.steps.some((st) => st.kind === "tool" && !st.parentId && st.status === "running");
    if (acting) return watchQuiet(s);
    for (const m of s.queued.splice(0)) instruct(s, m);
    touch(s, [], true);
  }, QUIET_MS);
}

/** The run ended well: the messages written meanwhile go, in order, as one next run. */
function sendQueued(s: Live) {
  if (!s.queued.length || s.running || s.gitBusy || s.deleted) return;
  for (const m of s.queued.splice(0)) instruct(s, m);
}

/** Where the files joined to a session's instructions are copied: out of its clone (nothing to commit), readable by it (--add-dir). */
const uploadsDir = (root: string, sessionId: string) => join(root, "uploads", sessionId);

/**
 * The files joined to an instruction, copied into the session's uploads: Claude Code gets their paths
 * (to read them, or to put them into the project), and sees the images among them while they fit.
 */
async function withFiles(root: string, sessionId: string, m: Instruction, files: AttachmentRow[], host: HostRow | null = null): Promise<Instruction> {
  if (!files.length) return m;
  const dir = uploadsDir(root, sessionId);
  await mkdir(dir, { recursive: true });
  // On a machine: copied there as well, where the session reads them.
  const remoteDir = host ? uploadsDir(await machineRoot(host), sessionId) : null;
  const images: Json[] = [];
  const lines: string[] = [];
  let budget = MAX_INLINE_IMAGES;
  for (const f of files) {
    const path = join(dir, basename(f.path));
    await Bun.write(path, Bun.file(f.path));
    const remote = host && remoteDir ? `${remoteDir}/${basename(f.path)}` : null;
    if (host && remote) await writeOn(host, remote, new Uint8Array(await Bun.file(path).arrayBuffer()), "644");
    lines.push(`- ${f.name} (${f.mime}, ${Math.ceil(f.size / 1024)} KB): ${remote ?? path}`);
    if (INLINE_IMAGE.test(f.mime) && f.size <= budget) {
      budget -= f.size;
      images.push({ type: "image", source: { type: "base64", media_type: f.mime, data: Buffer.from(await Bun.file(path).arrayBuffer()).toString("base64") } });
    }
  }
  const note = `[Files ${m.by ?? "the user"} joined to this message${images.length ? " (the images are shown above)" : ""}:]\n${lines.join("\n")}`;
  return { ...m, files: files.map(({ id, name, mime, size }) => ({ id, name, mime, size })), prompt: m.text ? `${m.text}\n\n${note}` : note, images };
}

function instruct(s: Live, m: Instruction) {
  // Set aside until now: an instruction brings it back with the active ones.
  s.row.parkedAt = null;
  touch(s, [s.transcript.add({ id: crypto.randomUUID(), kind: "user", text: m.text, by: m.by, ...(m.files?.length && { files: m.files }) })]);
  // Its worktree was deleted: the next run starts in a new one, on the same branch.
  const wt = s.row.worktree;
  if (wt?.removedAt && s.row.repo && !s.prepare) s.prepare = { repo: s.row.repo, branch: wt.branch, clone: wt.clone ?? null };
  if (s.running && !s.stopping) {
    // It waits on its question: whoever writes to it (the bot, or its owner from the panel) answers it.
    if (s.question) answerQuestion(s, `Réponse de ${m.by ?? "son propriétaire"} :\n${m.prompt ?? m.text}`);
    // A headless engine reads its instruction once: what is written meanwhile starts the next run.
    else if (s.proc && s.row.engine === "claude") deliver(s, m);
    else s.outbox.push(m);
    return;
  }
  s.outbox.push(...s.held.splice(0), m);
  // Stopping: the new run starts once the current one has exited; a git action: once it is done.
  if (!s.running && !s.gitBusy) start(s);
}

function deliver(s: Live, m: Instruction) {
  s.unread.push(m);
  write(s, { type: "user", message: { role: "user", content: [...(m.images ?? []), { type: "text", text: m.prompt ?? m.text }] } });
}

export async function answerCodeApproval(id: string, approvalId: string, answer: CodeApprovalAnswer, conversationId?: string) {
  const s = await load(id, conversationId);
  const a = s.approval;
  const { choice } = answer;
  if (!a || a.id !== approvalId || !s.proc) throw new CodeSessionError("gone");
  // A question is answered (its answers) or dismissed, whatever the choices say.
  if (a.kind === "question" ? choice === "session" : !a.choices.includes(choice)) throw new CodeSessionError("invalid");
  let response: Json;
  if (a.kind === "question") {
    if (choice === "deny") {
      response = { behavior: "deny", message: "The user dismissed your questions without answering. Go on with your best judgment, and say what you assumed." };
    } else {
      const answers = questionAnswers(a.questions ?? [], answer.answers ?? {});
      if (!answers) throw new CodeSessionError("invalid");
      response = { behavior: "allow", updatedInput: { ...a.input, answers } };
    }
  } else if (a.kind === "plan") {
    if (choice === "deny") {
      const feedback = answer.feedback?.trim();
      response = {
        behavior: "deny",
        message: feedback
          ? `The user wants changes to the plan before you start. Stay in plan mode, revise the plan with this feedback, then present it again:\n${feedback}`
          : "The user rejected this plan. Stay in plan mode and ask what they want changed.",
      };
    } else {
      // Approved: it goes on in the mode the owner had before planning, as Claude Code's own dialog does.
      const mode = actModeOf(s.row);
      setMode(s.row, mode);
      response = { behavior: "allow", updatedInput: a.input, updatedPermissions: [{ type: "setMode", mode, destination: "session" }] };
    }
  } else if (choice === "deny") {
    response = { behavior: "deny", message: "The user denied this action. Do not retry it: take another approach, or stop and explain what you need." };
    if (a.toolUseId) touch(s, [s.transcript.deny(a.toolUseId)]);
  } else if (choice === "session") {
    const suggestions = a.suggestions.length ? a.suggestions : [{ type: "addRules", rules: [{ toolName: a.tool }], behavior: "allow", destination: "session" }];
    s.row.permissions = remember(s.row.permissions, suggestions);
    response = { behavior: "allow", updatedInput: a.input, updatedPermissions: suggestions };
  } else {
    response = { behavior: "allow", updatedInput: a.input };
  }
  s.approval = null;
  write(s, { type: "control_response", response: { subtype: "success", request_id: a.requestId, response } });
  s.row.status = "running";
  touch(s, [], true);
  return summary(s);
}

const ANSWER_MAX = 2_000;

/** Answers keyed by the questions asked, each one given (an option's label, several joined, or the owner's own words); null otherwise. */
function questionAnswers(questions: CodeQuestion[], given: Record<string, string>) {
  const answers: Record<string, string> = {};
  for (const q of questions) {
    const value = given[q.question]?.trim();
    if (!value) return null;
    answers[q.question] = value.slice(0, ANSWER_MAX);
  }
  return questions.length ? answers : null;
}

/**
 * Its permission mode, as shift+tab switches it in the terminal: right away when a process is there
 * (Claude Code's set_permission_mode), otherwise from the next run.
 */
export async function setCodeSessionMode(id: string, mode: CodePermissionMode, conversationId?: string) {
  const s = await load(id, conversationId);
  if (!isMode(mode) || !codeEngineModes(s.row.engine).includes(mode)) throw new CodeSessionError("invalid");
  setMode(s.row, mode);
  if (s.proc) write(s, { type: "control_request", request_id: crypto.randomUUID(), request: { subtype: "set_permission_mode", mode } });
  touch(s, [], true);
  await save(s);
  return summary(s);
}

/** Its owner's priority for it: broadcast to the conversation, kept with the session. */
export async function setCodeSessionPriority(id: string, priority: CodePriority, conversationId?: string) {
  const s = await load(id, conversationId);
  if (!CODE_PRIORITIES.includes(priority)) throw new CodeSessionError("invalid");
  s.row.priority = priority;
  touch(s, [], true);
  await save(s);
  return summary(s);
}

/** Set aside by its owner, or brought back: out of the active ones until its next instruction. A running session can't be set aside. */
export async function setCodeSessionParked(id: string, parked: boolean, conversationId?: string) {
  const s = await load(id, conversationId);
  if (parked && s.running) throw new CodeSessionError("busy");
  s.row.parkedAt = parked ? new Date() : null;
  touch(s, [], true);
  await save(s);
  return summary(s);
}

/** Its issue detached by its owner: the session linked the wrong one. */
export async function detachCodeSessionIssue(id: string, conversationId?: string) {
  const s = await load(id, conversationId);
  s.row.issue = null;
  touch(s, [], true);
  await save(s);
  return summary(s);
}

/**
 * The model of the next runs; a run under way switches right away (Claude Code's set_model
 * control request). The caller checks the model is one the owner may use, and passes the effort and
 * fast mode it keeps (the ones the new model has).
 */
export async function setCodeSessionModel(id: string, model: string, conversationId?: string, reasoning?: Reasoning) {
  const s = await load(id, conversationId);
  if (!MODEL.test(model)) throw new CodeSessionError("invalid");
  s.row.model = model;
  if (s.proc) write(s, { type: "control_request", request_id: crypto.randomUUID(), request: { subtype: "set_model", model } });
  if (reasoning) applyReasoning(s, reasoning);
  touch(s, [], true);
  await save(s);
  return summary(s);
}

/** The effort and fast mode of the next runs, and of the one under way for Claude Code. The caller checks its model has them. */
export async function setCodeSessionReasoning(id: string, reasoning: Reasoning, conversationId?: string) {
  const s = await load(id, conversationId);
  if (reasoning.effort && !EFFORT.test(reasoning.effort)) throw new CodeSessionError("invalid");
  applyReasoning(s, reasoning);
  touch(s, [], true);
  await save(s);
  return summary(s);
}

const EFFORT = /^[a-z]{1,20}$/;

function applyReasoning(s: Live, { effort, fast }: Reasoning) {
  const changed = (effort || null) !== s.row.effort || !!fast !== s.row.fast;
  s.row.effort = effort || null;
  s.row.fast = !!fast;
  // Its warm process takes them from its flag settings, as `--effort` and `--settings` would at its start (null: the model's default).
  if (changed && s.proc) write(s, { type: "control_request", request_id: crypto.randomUUID(), request: { subtype: "apply_flag_settings", settings: { effortLevel: s.row.effort, fastMode: s.row.fast } } });
}

/** Stops the run under way: Claude Code is interrupted (the tool in progress stops), then killed if it does not end. */
export async function stopCodeSession(id: string, conversationId?: string) {
  const s = await load(id, conversationId);
  if (!s.running) return summary(s);
  s.stopping = true;
  s.outbox = [];
  s.unread = [];
  s.approval = null;
  dropQuestion(s);
  const proc = s.proc;
  // Nothing to interrupt a headless engine with: it ends there.
  if (proc && s.row.engine !== "claude") proc.kill();
  else if (proc) {
    write(s, { type: "control_request", request_id: crypto.randomUUID(), request: { subtype: "interrupt" } });
    setTimeout(() => {
      if (s.proc === proc) proc.kill();
    }, STOP_GRACE_MS);
  }
  touch(s, [], true);
  return summary(s);
}

export type GitRequest =
  /** An empty message: Claude Code writes it from the diff. */
  | { action: "commit"; message: string }
  | { action: "push" }
  | { action: "pull" }
  | { action: "pr"; title: string; body: string; draft: boolean }
  | { action: "merge"; method: "squash" | "merge" | "rebase" };

/**
 * A git action of the owner, from the panel: never while Claude Code works in the directory.
 * Recorded in the steps (the bot reads them), and in the conversation for a pull request.
 */
/** A pull request opened from the panel closes the session's issue once merged (GitHub's "Closes #n"). */
function withIssue(req: Extract<GitRequest, { action: "pr" }>, issue: CodeIssue | null | undefined) {
  if (!issue || new RegExp(`(close[sd]?|fix(e[sd])?|resolve[sd]?) #${issue.number}\\b`, "i").test(req.body)) return req;
  return { ...req, body: `${req.body.trim()}${req.body.trim() ? "\n\n" : ""}Closes #${issue.number}` };
}

export async function runGitAction(id: string, req: GitRequest, by: string, conversationId?: string) {
  const s = await load(id, conversationId);
  if (s.running || s.gitBusy) throw new CodeSessionError("busy");
  noWorktree(s);
  s.gitBusy = true;
  const cwd = s.row.cwd;
  try {
    const where = await placeOf(s);
    const outcome = await onPlace(where, () => ({
      commit: async () => gitOps.commit(cwd, (req as Extract<GitRequest, { action: "commit" }>).message.trim() || (await writeCommitMessage(s))),
      push: () => gitOps.push(cwd),
      pull: () => gitOps.pull(cwd),
      pr: () => gitOps.openPullRequest(cwd, withIssue(req as Extract<GitRequest, { action: "pr" }>, s.row.issue)),
      merge: () => gitOps.mergePullRequest(cwd, (req as Extract<GitRequest, { action: "merge" }>).method),
    })[req.action]());
    gitStep(s, req.action, true, outcome.text, by);
    if (outcome.pr && (outcome.opened || req.action === "merge")) {
      await postEvent(s.row.conversationId, {
        type: "code.pr",
        actor: by,
        title: s.row.title,
        sessionId: s.row.id,
        number: outcome.pr.number,
        url: outcome.pr.url,
        merged: req.action === "merge",
      }).catch((err) => console.error("code session: pr event", err));
    }
  } catch (err) {
    if (!(err instanceof GitError)) throw err;
    gitStep(s, req.action, false, err.message, by);
    throw new CodeSessionError("git", err.message);
  } finally {
    s.gitBusy = false;
    await refreshGit(s);
    touch(s, [], true);
    await save(s);
    await flush(s);
    // An instruction came during the action.
    if (s.outbox.length && !s.running) start(s);
  }
  return summary(s);
}

/* ---------- worktrees ---------- */

/** The repository's clone its sessions share, and where their worktrees go. */
const cloneDir = (root: string, repo: string) => join(root, "repos", ...repo.toLowerCase().split("/"));
const worktreesDir = (root: string) => join(root, "worktrees");

/** Who commits in the session's worktree: its owner. */
async function authorOf(userId: string | null) {
  const [owner] = userId ? await db.select({ name: schema.user.name, email: schema.user.email }).from(schema.user).where(eq(schema.user.id, userId)) : [];
  return owner ?? { name: "Agora", email: "agora@localhost" };
}

const noWorktree = (s: Live) => {
  if (s.row.worktree?.removedAt) throw new CodeSessionError("gone", "This session's worktree was deleted: give it an instruction to make a new one on its branch.");
};

/**
 * Its owner is done with the session: its worktree is deleted, with what is not committed, and
 * what the session left running there stops. The branch stays in the repository's clone, and the
 * next instruction makes a new worktree on it.
 */
export async function removeCodeSessionWorktree(id: string, by: string, conversationId?: string) {
  const s = await load(id, conversationId);
  const r = s.row;
  const wt = r.worktree;
  if (!wt || !r.repo) throw new CodeSessionError("invalid", "This session has no worktree.");
  if (wt.removedAt) return summary(s);
  if (s.running || s.gitBusy) throw new CodeSessionError("busy");
  const host = await hostOf(s);
  if (host) return removeMachineWorktree(s, host, by);
  // Made by the server's Orca: Orca removes it.
  if (wt.orca) return removeMachineWorktree(s, serverTarget, by);
  const root = await workspace();
  // Never anything outside the worktrees' directory.
  if (!r.cwd.startsWith(worktreesDir(root) + sep)) throw new CodeSessionError("invalid", "This session has no worktree.");
  s.gitBusy = true;
  try {
    // Its warm process and what it started (a dev server, its browser) work in the directory.
    const proc = s.proc;
    cool(s);
    proc?.kill();
    stopLeftovers((await sessionProcesses()).get(id) ?? []);
    const { branch, text } = await removeWorktree(wt.clone ?? cloneDir(root, r.repo), r.cwd);
    r.worktree = { ...wt, branch: branch ?? wt.branch, removedAt: new Date().toISOString() };
    // An instruction written meanwhile starts in a new worktree.
    s.prepare = s.outbox.length ? { repo: r.repo, branch: r.worktree.branch, clone: wt.clone ?? null } : null;
    // What was not committed is gone; its commits stay on the branch.
    if (r.git) r.git = { ...r.git, changes: 0, files: [] };
    gitStep(s, "worktree", true, text, by);
  } catch (err) {
    if (!(err instanceof GitError)) throw err;
    gitStep(s, "worktree", false, err.message, by);
    throw new CodeSessionError("git", err.message);
  } finally {
    s.gitBusy = false;
    touch(s, [], true);
    await save(s);
    await flush(s);
    if (s.outbox.length && !s.running) start(s);
  }
  return summary(s);
}

/** Same, on its machine: Orca removes the worktree (the branch stays unless it is merged). */
async function removeMachineWorktree(s: Live, host: HostRow, by: string) {
  const r = s.row;
  const wt = r.worktree!;
  s.gitBusy = true;
  try {
    const proc = s.proc;
    cool(s);
    proc?.kill();
    const branch = (await onPlace(machinePlace(host), () => readGit(r.cwd)).catch(() => null))?.branch ?? wt.branch;
    if (!r.cwd.includes("/pending-")) await removeOrcaWorktree(host, r.cwd);
    r.worktree = { ...wt, branch, removedAt: new Date().toISOString() };
    s.prepare = s.outbox.length ? { repo: r.repo!, branch, clone: null } : null;
    if (r.git) r.git = { ...r.git, changes: 0, files: [] };
    gitStep(s, "worktree", true, tr(machineMessages).removed(host.name, branch), by);
  } catch (err) {
    if (!(err instanceof MachineError)) throw err;
    gitStep(s, "worktree", false, err.message, by);
    throw new CodeSessionError("git", err.message);
  } finally {
    s.gitBusy = false;
    touch(s, [], true);
    await save(s);
    await flush(s);
    if (s.outbox.length && !s.running) start(s);
  }
  return summary(s);
}

/**
 * Its owner deletes the session: its run stops, with what it left running, its worktree goes (the
 * branch stays in the clone), and its steps with it. Its cards stay in the conversation, without it.
 */
export async function deleteCodeSession(id: string, conversationId?: string) {
  const s = await load(id, conversationId);
  if (s.gitBusy) throw new CodeSessionError("busy");
  const r = s.row;
  s.deleted = true;
  // Its process, warm or working, no longer touches the session (start, execute).
  s.procId++;
  for (const timer of [s.idleTimer, s.flushTimer, s.saveTimer]) if (timer) clearTimeout(timer);
  dropQuestion(s);
  s.proc?.kill();
  s.proc = null;
  s.running = false;
  stopLeftovers((await sessionProcesses()).get(id) ?? []);
  live.delete(id);
  const root = await workspace();
  const host = s.host ?? (await hostOf(s).catch(() => null));
  if (host) {
    if (r.worktree && !r.worktree.removedAt && !r.cwd.includes("/pending-")) await removeOrcaWorktree(host, r.cwd).catch((err) => console.error("code session: delete worktree", err));
    await runOn(host, `rm -rf ${q(uploadsDir(await machineRoot(host), id))}`).catch(() => {});
  } else if (r.worktree?.orca && !r.worktree.removedAt) {
    await removeOrcaWorktree(serverTarget, r.cwd).catch((err) => console.error("code session: delete worktree", err));
  } else if (r.worktree && !r.worktree.removedAt && r.repo && r.cwd.startsWith(worktreesDir(root) + sep)) {
    await removeWorktree(r.worktree.clone ?? cloneDir(root, r.repo), r.cwd).catch((err) => console.error("code session: delete worktree", err));
  }
  await db.delete(schema.codeSession).where(eq(schema.codeSession.id, id));
  await publishToConversation(r.conversationId, { type: "code.removed", conversationId: r.conversationId, sessionId: id }).catch((err) => console.error("code session: broadcast", err));
}

/* ---------- commit messages ---------- */

/** Fast and cheap: a commit message or a title needs no more. */
const QUICK_MODEL = "haiku";
const COMMIT_TIMEOUT_MS = 90_000;

const COMMIT_SYSTEM = [
  "You write git commit messages. Answer with the message only: no preamble, no code fence, no quotes.",
  "First line: at most 72 characters, imperative mood, what the change does. Follow the convention of the repository's recent subjects (prefixes such as feat:/fix(scope):, language, casing); plain imperative English when there are none.",
  "Then, only when the change is not obvious from the first line: a blank line and a short body saying why, wrapped at 72 characters. Never list the files.",
].join("\n");

/** The owner's request, while no run is working in the directory: a message for every change, to edit before committing. */
export async function commitMessageFor(id: string, conversationId?: string) {
  const s = await load(id, conversationId);
  if (s.running || s.gitBusy) throw new CodeSessionError("busy");
  noWorktree(s);
  return writeCommitMessage(s);
}

/**
 * A commit message for every change of the session's clone, by Claude Code (on the owner's active
 * account) from the diff, the task and the repository's recent subjects. Counted in the session's usage.
 */
async function writeCommitMessage(s: Live) {
  let material: Awaited<ReturnType<typeof gitOps.commitMaterial>>;
  try {
    material = await onPlace(await placeOf(s), () => gitOps.commitMaterial(s.row.cwd));
  } catch (err) {
    if (err instanceof GitError) throw new CodeSessionError("git", err.message);
    throw err;
  }
  const prompt = [
    `Task of the session: ${s.row.title}`,
    material.recent.length ? `Recent subjects of the repository:\n${material.recent.map((l) => `- ${l}`).join("\n")}` : "",
    material.stat ? `Diff stat:\n${material.stat}` : "",
    material.untracked.length ? `New files:\n${material.untracked.join("\n")}` : "",
    material.diff ? `Diff:\n${material.diff}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  // On a machine, it is written on the server: the diff is all it needs.
  const answer = await quickClaude(s.row.hostId ? await workspace() : s.row.cwd, COMMIT_SYSTEM, prompt, COMMIT_TIMEOUT_MS);
  const message = answer ? cleanMessage(answer.text) : "";
  if (!message) throw new CodeSessionError("git", "Claude Code could not write the commit message.");
  if (answer) recordQuickUsage(s.row, answer.result);
  return message;
}

/**
 * One short answer from Claude Code (Haiku, on the owner's active account): no tools, no session
 * kept. Null when it failed, logged.
 */
async function quickClaude(cwd: string, system: string, prompt: string, timeout: number) {
  const args = [
    env.CLAUDE_CODE_BIN,
    "-p",
    "--output-format", "json",
    "--model", QUICK_MODEL,
    "--system-prompt", system,
    // Nothing to run nor read: everything it needs is in the prompt.
    "--tools", "",
    "--setting-sources", "project",
    "--strict-mcp-config",
    "--no-session-persistence",
  ];
  let proc: Subprocess<"pipe", "pipe", "pipe">;
  try {
    proc = Bun.spawn(args, { cwd, env: await claudeCodeEnv(), stdin: "pipe", stdout: "pipe", stderr: "pipe", timeout });
  } catch (err) {
    // Claude Code is not installed: a session on another engine goes without its title.
    console.error("code session: quick answer", err);
    return null;
  }
  proc.stdin.write(prompt);
  proc.stdin.end();
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  let result: (ClaudeResult & { result?: string; is_error?: boolean }) | null = null;
  try {
    result = JSON.parse(out);
  } catch {
    // Reported below.
  }
  if (!result || result.is_error || !String(result.result ?? "").trim()) {
    console.error("code session: quick answer", err.slice(-500) || out.slice(-500));
    return null;
  }
  return { text: String(result.result), result };
}

/** Counted in the session's usage. */
function recordQuickUsage(row: Row, result: ClaudeResult) {
  recordEngineUsage(
    "claude-code",
    resultUsage(result, QUICK_MODEL),
    { userId: row.requestedBy, agentId: row.agentId, conversationId: row.conversationId, sessionId: row.id },
    { source: "code", taskId: row.id, taskName: row.title },
  ).catch((e) => console.error("code session: usage", e));
}

/** Without the fence or quotes a model sometimes adds anyway. */
const cleanMessage = (text: string) =>
  text
    .trim()
    .replace(/^```[a-z]*\n?|\n?```$/g, "")
    .replace(/^["'`](.*)["'`]$/s, "$1")
    .trim()
    .slice(0, 5_000);

/* ---------- what the bots know ---------- */

const clipLine = (text: string, max: number) => {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

/** The clone's state in one line, for a bot. */
function gitLine(git: CodeSession["git"]) {
  if (!git) return null;
  const parts = [git.repo ?? "dépôt local", git.branch ? `branche ${git.branch}` : "aucune branche"];
  if (git.changes) parts.push(`${git.changes} fichier(s) modifié(s) non commités`);
  if (git.ahead) parts.push(git.pushed ? `${git.ahead} commit(s) non poussé(s)` : `${git.ahead} commit(s), branche jamais poussée`);
  if (git.pr) parts.push(`PR #${git.pr.number} ${{ open: "ouverte", closed: "fermée", merged: "mergée" }[git.pr.state]} (${git.pr.url})`);
  if (!git.github) parts.push("pas d'accès GitHub");
  return parts.join(", ");
}

/**
 * The browser the API image ships (infra/api-runtime.Dockerfile). Left to itself, Claude Code runs
 * `playwright install`, which hangs there: the browsers directory belongs to root.
 */
const browserNote = (chromium: string) =>
  [
    `Chromium est déjà installé sur cette machine, avec ses bibliothèques système : ${chromium}.`,
    "Ne lance jamais `playwright install` ni `npx playwright install-deps`, et n'installe aucun autre navigateur : le téléchargement bloque la session.",
    `Si la version de Playwright du projet réclame une autre révision, lance Chromium avec executablePath: "${chromium}" (Puppeteer le trouve déjà via PUPPETEER_EXECUTABLE_PATH).`,
    "Ce que tu lances en tâche de fond (serveur de dev, navigateur) reste ouvert entre tes réponses : ne garde jamais une réponse ouverte pour le faire vivre, termine-la. Tout s'arrête quand la session reste deux heures sans instruction.",
    "Les membres de la conversation voient en direct le navigateur ouvert et peuvent le piloter. Pour leur montrer une page, le plus simple est le navigateur de la session : la commande `agora-browser` affiche l'adresse DevTools d'un Chromium qui reste ouvert, toujours le même. Connecte-toi avec `chromium.connectOverCDP(adresse)` (Playwright) ou `puppeteer.connect({ browserURL: adresse })`, travaille dans son contexte et son onglet existants (`browser.contexts()[0]` et sa première page), et laisse-les ouverts.",
  ].join("\n");

/**
 * A session is followed through its own worktree (its changes, commits, PR): a worktree the agent makes
 * itself (EnterWorktree, a sub-agent with `isolation: "worktree"`, `git worktree add`) holds work nobody
 * sees, and the session looks idle while it runs (2026-12-08).
 */
const WORKTREE_NOTE = [
  "Ce répertoire est le worktree de la session, sur sa branche : c'est là qu'Agora montre tes modifications, tes commits et ta PR.",
  "Travaille uniquement dedans. Ne crée jamais d'autre worktree ni d'autre branche (pas de `git worktree add`, pas de `git checkout -b`), et ne lance aucun sous-agent avec `isolation: \"worktree\"` : ce travail serait invisible pour la personne.",
  "Pour travailler en parallèle, lance des sous-agents sans isolation, sur des fichiers différents, dans ce même répertoire.",
].join("\n");

/** Claude Code's tools that move a session out of its worktree (WORKTREE_NOTE). */
const WORKTREE_TOOLS = ["EnterWorktree", "ExitWorktree"];

/** The project's credentials, written into its worktree (code-git.ts writeCredentials). */
const CREDENTIALS_NOTE = [
  "Les credentials du projet (clés d'API, URL de base de données…) sont déjà dans le fichier .env du répertoire, ou .env.local quand le dépôt versionne son .env : Agora l'a écrit, et git l'ignore.",
  "Utilise-les tels quels. N'affiche jamais leurs valeurs, ne les recopie dans aucun fichier versionné et ne committe jamais ce fichier.",
].join("\n");

/**
 * The standing rule of a bot that has the agora_code tools, in a turn its owner started: code goes
 * through a session. Without it, a conversation where no session ran yet says nothing of them, and
 * a bot with a GitHub connector writes the fix itself, out of sight, file by file.
 */
export const CODE_DELEGATION_PROMPT = [
  "# Travail de code : sessions Claude Code",
  "Tu as les outils claude_code_start, claude_code_wait, claude_code_send, claude_code_stop, github_pull_request et github_merge (tool_describe si tu ne vois pas leurs paramètres).",
  "Tout travail sur du code (corriger une issue, écrire une fonctionnalité, un correctif, un test, ouvrir une PR) passe par une session : claude_code_start avec repo (owner/nom), un titre qui nomme la tâche et un brief complet (but, contraintes, comment vérifier). La session clone le dépôt, a git et gh, et les membres de la conversation la suivent en direct.",
  "Ne code jamais toi-même : ni fichier créé, modifié ou poussé avec le connecteur GitHub (branches, commits, PR comprises), ni dans ton terminal. Lire une issue ou quelques fichiers pour écrire le brief reste permis, sans t'y attarder.",
  "Une session par tâche : chaque nouvelle issue ou fonctionnalité a sa propre session (claude_code_start), pour que la conversation la voie sous son propre titre. Chaque session sur un dépôt travaille dans son propre worktree, avec les credentials du projet déjà en place : plusieurs sessions sur le même dépôt ne se gênent pas. claude_code_send ne sert qu'à poursuivre ou corriger la tâche de la session, et il est refusé une fois sa PR mergée ou fermée.",
  "Annonce la session en une phrase à la conversation, puis termine ta réponse : claude_code_start et claude_code_send rendent la main tout de suite. Tu seras réveillé automatiquement, avec son rapport, quand elle aura fini, échoué ou qu'elle te posera une question. N'attends avec claude_code_wait que pour une tâche courte dont tu as besoin du résultat dans cette réponse.",
  "Une session que tu as lancée peut te poser une question pendant qu'elle travaille : tu es réveillé avec elle (champ question) et elle attend. Réponds avec claude_code_send (ta réponse lui arrive comme résultat de sa question), après avoir demandé au propriétaire si la décision lui revient.",
  "PR GitHub : github_pull_request (session_id ou lien de la PR) donne son état, sa CI, sa review et si elle est mergeable. Pour merger, utilise uniquement github_merge avec la raison : la personne reçoit une carte dans la conversation et doit l'autoriser, l'outil attend sa réponse. Ne merge jamais autrement (gh, git, connecteur GitHub). Vérifie la CI et les conflits avant de demander.",
].join("\n");

/**
 * The prompt of a turn a session woke its bot for (code-wake.ts): not a message from anyone, the
 * session's report (the same as claude_code_wait's) and what is expected of the bot now.
 */
export async function wakePrompt(wake: { sessionId: string; reason: CodeMilestoneReason }, owner: string | null) {
  const report = await codeSessionReport(wake.sessionId).catch(() => null);
  if (!report) return "Une session Claude Code que tu as lancée a été supprimée entre-temps. Ne réponds rien de plus qu'une phrase pour le dire.";
  const who = owner ?? "le propriétaire de la session";
  const what = {
    idle: `vient de finir ce que tu lui as demandé. Vérifie son résultat (\`result\`, \`actions\`, \`git\`). S'il manque quelque chose, relance-la avec claude_code_send (wait: false) en disant à ${who} ce que tu lui redemandes. Sinon, écris à ${who} un message court : ce qui est fait, où le voir (PR, branche), ce qui reste à décider.`,
    failed: `a échoué. Lis ses dernières actions pour comprendre pourquoi. Si tu peux corriger le tir, relance-la avec claude_code_send (wait: false) et dis-le à ${who}. Sinon, dis-lui clairement ce qui a échoué, sans inventer de cause.`,
    question: `te pose une question (\`question\`) et attend ta réponse pour continuer. Si tu sais répondre, réponds-lui avec claude_code_send (wait: false) et dis en une phrase à ${who} ce que tu as répondu. Si la décision revient à ${who}, pose-lui la question ici et n'envoie rien à la session : sa réponse te reviendra.`,
  }[wake.reason];
  return [
    `[Réveil automatique, ce n'est pas un message de ${who}] La session Claude Code « ${report.title} » ${what}`,
    "Son rapport :",
    "```json",
    JSON.stringify(report, null, 2),
    "```",
    "N'appelle pas claude_code_wait : tu seras réveillé de nouveau quand elle aura besoin de toi.",
  ].join("\n");
}

/**
 * The conversation's Claude Code sessions, as they stand, for the system prompt of every bot turn:
 * what the owner told them from the panel, the git actions, their last answer. A bot only hears of
 * a session through its own tool calls otherwise, and would miss what happened since.
 */
export async function codeSessionsContext(conversationId: string) {
  await knowMachineNames().catch(() => {});
  const rows = await db
    .select()
    .from(schema.codeSession)
    .where(eq(schema.codeSession.conversationId, conversationId))
    .orderBy(desc(schema.codeSession.updatedAt))
    .limit(6);
  const recent = rows.filter((r) => Date.now() - r.updatedAt.getTime() < 14 * 24 * 3_600_000);
  if (!recent.length) return "";
  const agentIds = [...new Set(recent.map((r) => r.agentId).filter((a): a is string => !!a))];
  const agentNames = new Map(
    agentIds.length ? (await db.select({ id: schema.agent.id, name: schema.agent.name }).from(schema.agent).where(inArray(schema.agent.id, agentIds))).map((a) => [a.id, a.name]) : [],
  );
  const profiles = recent.some((r) => live.get(r.id)?.limit?.status === "rejected") ? await claudeProfiles().catch(() => []) : [];
  const status: Record<CodeSessionStatus, string> = {
    running: "en cours",
    waiting: "attend une autorisation de son propriétaire",
    idle: "a répondu et attend la suite (sa PR n'est pas mergée)",
    done: "terminée : sa PR est mergée",
    stopped: "arrêtée",
    failed: "en échec",
  };
  const blocks = recent.map((row) => {
    const s = live.get(row.id) ?? fromRow(row);
    const r = s.row;
    const steps = s.transcript.steps;
    const by = r.agentId ? (agentNames.get(r.agentId) ?? "un bot") : "son propriétaire";
    const waitingFor = r.status === "waiting" && s.approval?.kind === "question" ? "attend la réponse de son propriétaire à une question" : r.status === "waiting" && s.approval?.kind === "plan" ? "attend que son propriétaire approuve son plan" : status[statusOf(r)];
    const lines = [
      `## « ${r.title} » (session_id ${r.id})`,
      `${CODE_ENGINE_NAMES[r.engine]}, lancée par ${by}. État : ${waitingFor}${r.model ? `, modèle ${r.model}` : ""}${modeOf(r) === "plan" ? ", en mode plan" : ""}.`,
    ];
    if (r.hostId) lines.push(`Tourne sur la machine ${machineNames.get(r.hostId) ?? "?"}, pas sur le serveur.`);
    const git = gitLine(r.git);
    if (git) lines.push(`Dépôt : ${git}.`);
    if (s.question) {
      const options = s.question.options.length ? ` Options : ${s.question.options.map((o) => `« ${o.label} »`).join(", ")}.` : "";
      lines.push(`Claude Code attend la réponse de ${by} à sa question : « ${clipLine(s.question.text, 1500)} ».${options} Réponds-lui avec claude_code_send.`);
    }
    if (r.worktree?.removedAt) lines.push(`Son worktree a été supprimé par son propriétaire : une nouvelle instruction en recrée un sur la branche ${r.worktree.branch}.`);
    if (r.account?.email) lines.push(`Compte ${r.engine === "codex" ? "ChatGPT" : "Claude"} de son dernier run : ${r.account.email}.`);
    if (s.limit?.status === "rejected") {
      const others = profiles.filter((p) => p.id !== r.account?.id).map((p) => p.email ?? "compte du serveur");
      lines.push(
        `Limite de l'abonnement atteinte${s.limit.resetsAt ? `, reprise ${s.limit.resetsAt}` : ""}.` +
          (others.length ? ` Autre compte prêt : ${others.join(", ")}. Propose au propriétaire d'y passer (bouton de la session), elle reprendra d'elle-même.` : ""),
      );
    }
    const events = steps.filter((st) => st.kind === "user" || st.kind === "git" || st.kind === "notice").slice(-8);
    if (events.length) {
      lines.push("Dernières instructions et actions :");
      for (const st of events) {
        if (st.kind === "user") lines.push(`- ${st.by ?? "?"} a écrit à la session : ${clipLine(codeInstructionText(st), 300)}`);
        else if (st.kind === "git") lines.push(`- ${st.ok ? "" : "ÉCHEC "}${st.action}${st.by ? ` par ${st.by}` : ""} : ${clipLine(st.text, 300)}`);
        else if (st.kind === "notice") lines.push(`- ${{ stopped: "Arrêtée", restart: "Interrompue par un redémarrage", error: "Erreur" }[st.code]}${st.text ? ` : ${clipLine(st.text, 300)}` : ""}`);
      }
    }
    if (r.result) lines.push(`Sa dernière réponse :\n${clipLine(r.result, 1500)}`);
    return lines.join("\n");
  });
  return [
    "# Sessions Claude Code de cette conversation",
    "État réel, relu à chaque message : il fait foi sur ce que tu croyais savoir. Le propriétaire peut piloter une session sans toi, depuis son panneau (instructions, autorisations, commit, push, PR, merge) : tout ce qu'il y a fait est ci-dessous.",
    "Règles :",
    "- Une session qui porte sur une tâche fait ce travail : ne le refais jamais toi-même en parallèle. Suis-la (claude_code_wait) ou écris-lui (claude_code_send).",
    "- Une session par tâche : une nouvelle issue ou fonctionnalité ouvre sa propre session (claude_code_start, dans son propre worktree du dépôt), jamais un claude_code_send à une session lancée pour autre chose.",
    "- N'affirme rien sur ce qu'une session a produit sans t'appuyer sur ce bloc ou sur claude_code_wait.",
    "- Si une session est bloquée (limite, erreur, autorisation), dis-le et demande au propriétaire comment continuer avant de changer d'approche.",
    "- Ne lance ni n'installe jamais le CLI `claude` dans ton terminal : passe par les outils claude_code_*.",
    "",
    blocks.join("\n\n"),
  ].join("\n");
}

/**
 * The subscription ran out: Claude Code moves to another of the owner's accounts (the active one of
 * Settings › Models, for the engine too), and the session picks up where it stopped.
 */
export async function switchCodeSessionAccount(id: string, accountId: string | null, by: { id: string; name: string }, conversationId?: string) {
  const s = await load(id, conversationId);
  if (s.row.engine !== "claude") throw new CodeSessionError("invalid", "Only Claude Code sessions change accounts from here.");
  if (!(await claudeProfiles()).some((p) => p.id === accountId)) throw new CodeSessionError("invalid", "Unknown or signed-out Claude account.");
  await activateClaudeAccount(accountId, by.id);
  // Warm processes run on the previous account: the next instruction starts one on this one.
  for (const other of live.values()) cool(other);
  const limited = s.limit?.status === "rejected";
  s.limit = null;
  touch(s, [], true);
  if (limited && !s.running) instruct(s, { text: RESUME, by: by.name });
  return summary(s);
}

const RESUME = "Tu avais été arrêté par la limite de l'abonnement : reprends exactement là où tu t'étais arrêté.";

/* ---------- moving to another machine ---------- */

const moveMessages = defineMessages({
  en: {
    moved: (from: string, to: string, branch: string) => `Moved from ${from} to ${to}: branch ${branch} pushed to GitHub, the conversation goes with it.`,
    sameMachine: "The session already runs there.",
    claudeOnly: "Only Claude Code sessions move to another machine.",
    repoOnly: "Only sessions working on a GitHub repository move to another machine.",
    gone: "This session's worktree was deleted: give it an instruction first, it makes a new one where it is.",
    noClaude: (machine: string) => `Claude Code isn't installed on ${machine}.`,
    notStopped: "Its run did not stop: try again in a moment.",
  },
  fr: {
    moved: (from: string, to: string, branch: string) => `Déplacée de ${from} vers ${to} : branche ${branch} poussée sur GitHub, la conversation suit.`,
    sameMachine: "La session tourne déjà là.",
    claudeOnly: "Seules les sessions Claude Code changent de machine.",
    repoOnly: "Seules les sessions sur un dépôt GitHub changent de machine.",
    gone: "Le worktree de cette session a été supprimé : donne-lui d'abord une instruction, elle en refait un là où elle est.",
    noClaude: (machine: string) => `Claude Code n'est pas installé sur ${machine}.`,
    notStopped: "Son tour ne s'est pas arrêté : réessaie dans un instant.",
  },
});

/** What the session is told when it moved in the middle of its work. */
const MOVED = (machine: string) =>
  `Ta session vient d'être déplacée sur ${machine} : nouveau dossier de travail, même branche, tout ce que tu avais fait est commité et poussé. Ce que tu avais lancé (serveurs, navigateur) ne tourne plus. Reprends exactement là où tu t'étais arrêté.`;

const STOP_WAIT_MS = 60_000;

/** Its run stopped (its instructions kept for after) and its warm process gone, with what it started. */
async function halt(s: Live, from: HostRow | null) {
  const kept = { outbox: [...s.outbox], held: [...s.held] };
  if (s.running) {
    await stopCodeSession(s.row.id, s.row.conversationId);
    const until = Date.now() + STOP_WAIT_MS;
    while (s.running && Date.now() < until) await Bun.sleep(250);
    if (s.running) throw new CodeSessionError("busy", tr(moveMessages).notStopped);
  }
  const proc = s.proc;
  if (proc) {
    cool(s);
    proc.kill();
    await Promise.race([proc.exited, Bun.sleep(15_000)]);
  }
  if (!from) stopLeftovers((await sessionProcesses()).get(s.row.id) ?? []);
  s.outbox.push(...kept.outbox.filter((m) => !s.outbox.includes(m)));
  s.held.push(...kept.held.filter((m) => !s.held.includes(m)));
}

/** Where a session's conversation waits on its new machine until its next run puts it beside its directory. */
const inboxOf = async (h: HostRow | null, id: string) => `${await machineRoot(h ?? serverTarget)}/moves/${id}.jsonl`;

/** The file of its Claude Code conversation where it ran; null when it never ran. */
async function conversationFile(h: HostRow | null, id: string) {
  if (!h) return sessionLog(id);
  const out = await runOn(h, `ls "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}"/projects/*/${id}.jsonl 2>/dev/null | head -1`);
  return out.stdout.trim() || null;
}

/** Its conversation copied from where it ran to its new machine's inbox (through the server between two machines), then removed there. */
async function carryConversation(from: HostRow | null, to: HostRow | null, id: string) {
  const file = await conversationFile(from, id);
  if (!file) return;
  const inbox = await inboxOf(to, id);
  if (!from && to) await sendFileTo(to, file, inbox);
  else if (from && !to) await fetchFileFrom(from, file, inbox);
  else if (from && to) {
    const transit = join(await workspace(), "moves", `${id}.transit.jsonl`);
    try {
      await fetchFileFrom(from, file, transit);
      await sendFileTo(to, transit, inbox);
    } finally {
      await rm(transit, { force: true });
    }
  }
  if (from) await runOn(from, `rm -f ${q(file)}`).catch(() => {});
  else await rm(file, { force: true });
}

/**
 * Before a run: a conversation brought by a move goes beside its working directory, where Claude
 * Code looks for it (projects/<its real path>), so the run resumes it with everything it knew.
 */
async function adoptConversation(s: Live, host: HostRow | null): Promise<boolean> {
  const r = s.row;
  const inbox = await inboxOf(host, r.id);
  try {
    if (host) {
      const dest = `"\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects/$(cd ${q(r.cwd)} && pwd -P | sed 's/[^a-zA-Z0-9]/-/g')"`;
      const out = await mustOn(host, `[ -f ${q(inbox)} ] || exit 0; d=${dest}; mkdir -p "$d" && mv -f ${q(inbox)} "$d/${r.id}.jsonl" && echo adopted`);
      return out.trim() === "adopted";
    }
    if (!(await Bun.file(inbox).exists())) return false;
    const dir = join(claudeProjectsDir(), projectSlug(await realpath(r.cwd)));
    await mkdir(dir, { recursive: true });
    await rename(inbox, join(dir, `${r.id}.jsonl`));
    return true;
  } catch (err) {
    console.error("code session: adopt conversation", err);
    return false;
  }
}

/**
 * Its owner moves the session to another machine (their Mac, one of Settings › Machines) or back to
 * the server (`hostId` null). Its run stops, what it changed is committed and pushed on its branch,
 * its Claude Code conversation is copied there and its old worktree removed: the next run makes a
 * worktree of the branch there and resumes the conversation, as if it had always been there. In the
 * middle of its work, it is told and goes on.
 */
export async function moveCodeSession(id: string, hostId: string | null, by: { id: string; name: string }, conversationId?: string) {
  const s = await load(id, conversationId);
  const r = s.row;
  const m = tr(moveMessages);
  if (r.engine !== "claude") throw new CodeSessionError("invalid", m.claudeOnly);
  const repo = r.repo;
  const wt = r.worktree;
  if (!repo || !wt) throw new CodeSessionError("invalid", m.repoOnly);
  if (wt.removedAt) throw new CodeSessionError("gone", m.gone);
  if (s.gitBusy) throw new CodeSessionError("busy");
  if ((r.hostId ?? null) === hostId) throw new CodeSessionError("invalid", m.sameMachine);
  const from = await hostOf(s);
  let to: HostRow | null = null;
  try {
    to = hostId ? await codeMachine({ id: hostId }, by.id) : null;
  } catch (err) {
    if (err instanceof MachineError) throw new CodeSessionError("invalid", err.message);
    throw err;
  }
  if (to && !machineEngines(to).includes("claude")) throw new CodeSessionError("invalid", m.noClaude(to.name));
  const wasRunning = s.running;
  s.gitBusy = true;
  touch(s, [], true);
  let branch = wt.branch;
  try {
    await halt(s, from);
    const made = !r.cwd.includes("/pending-");
    try {
      if (made) {
        // Everything it did goes with it: committed as it is, pushed on its branch.
        await onPlace(from ? machinePlace(from) : null, async () => {
          const git = await readGit(r.cwd);
          branch = git?.branch || branch;
          if (git?.changes) await gitOps.commit(r.cwd, `wip: ${r.title.slice(0, 60)}`);
          await gitOps.push(r.cwd);
        });
      }
      await carryConversation(from, to, r.id);
    } catch (err) {
      if (!(err instanceof GitError) && !(err instanceof MachineError)) throw err;
      gitStep(s, "worktree", false, err.message, by.name);
      throw new CodeSessionError("git", err.message);
    }
    // The old worktree goes (the branch stays in its clone): it is the new one that works now.
    if (made) {
      const root = await workspace();
      const old = from ?? (wt.orca ? serverTarget : null);
      await (old ? removeOrcaWorktree(old, r.cwd) : r.cwd.startsWith(worktreesDir(root) + sep) ? removeWorktree(wt.clone ?? cloneDir(root, repo), r.cwd) : Promise.resolve()).catch((err) =>
        console.error("code session: move, old worktree", err),
      );
    }
    const fromName = from?.name ?? serverTarget.name;
    const root = to ? await machineRoot(to) : await workspace();
    const clone = to ? null : cloneDir(root, repo);
    r.hostId = to?.id ?? null;
    s.host = to;
    if (to) machineNames.set(to.id, to.name);
    r.cwd = to ? `${root}/worktrees/pending-${r.id.slice(0, 8)}` : join(worktreesDir(root), `${repo.split("/")[1]}-${r.id.slice(0, 8)}`);
    s.transcript.cwd = r.cwd;
    r.worktree = { branch, removedAt: null, ...(clone && { clone }) };
    s.prepare = { repo, branch, clone };
    if (r.git) r.git = { ...r.git, changes: 0, files: [] };
    gitStep(s, "worktree", true, m.moved(fromName, to?.name ?? serverTarget.name, branch), by.name);
  } finally {
    s.gitBusy = false;
    touch(s, [], true);
    await save(s);
    await flush(s);
  }
  if (wasRunning) instruct(s, { text: MOVED(to?.name ?? serverTarget.name), by: by.name });
  else if (s.outbox.length && !s.running) start(s);
  return summary(s);
}

/** At startup: the runs the previous process had under way died with it. */
export async function recoverCodeSessions() {
  const rows = await db.select({ id: schema.codeSession.id }).from(schema.codeSession).where(inArray(schema.codeSession.status, ["running", "waiting"]));
  for (const { id } of rows) {
    const s = await load(id);
    notice(s, "restart");
    await settle(s, "stopped");
  }
}

/** How long what a session leaves running between its replies (its lasting browser, a dev server) outlives its last activity. */
const LEFTOVER_MS = 2 * 60 * 60_000;
const SWEEP_MS = 10 * 60_000;
/** The environment every process a session starts inherits (screenEnv): `AGORA_SCREEN=<dir>/agora-<conversation>-code-<session>`. */
const SESSION_ENV = /(?:^|\0)AGORA_SCREEN=[^\0]*-code-([0-9a-f-]{36})(?:\0|$)/;

/**
 * Stops what sessions idle for LEFTOVER_MS left running: the browser of agora-browser, servers started
 * with setsid, found by their environment. Linux only (/proc); nothing to do elsewhere.
 */
async function sweepLeftovers() {
  const bySession = await sessionProcesses();
  if (!bySession.size) return;
  const rows = await db
    .select({ id: schema.codeSession.id, updatedAt: schema.codeSession.updatedAt })
    .from(schema.codeSession)
    .where(inArray(schema.codeSession.id, [...bySession.keys()]));
  const active = new Map(rows.map((r) => [r.id, r.updatedAt.getTime()]));
  for (const [id, pids] of bySession) {
    const l = live.get(id);
    // A warm process lets go of its own when it cools down.
    if (l?.running || l?.proc || Date.now() - (active.get(id) ?? 0) < LEFTOVER_MS) continue;
    stopLeftovers(pids);
  }
}

/** The processes sessions started, by session, found by their environment. Linux only (/proc); none elsewhere. */
async function sessionProcesses() {
  const bySession = new Map<string, number[]>();
  for (const name of await readdir("/proc").catch(() => [] as string[])) {
    if (!/^\d+$/.test(name) || Number(name) === process.pid) continue;
    const id = SESSION_ENV.exec(await readFile(`/proc/${name}/environ`, "latin1").catch(() => ""))?.[1];
    if (id) bySession.set(id, [...(bySession.get(id) ?? []), Number(name)]);
  }
  return bySession;
}

function stopLeftovers(pids: number[]) {
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // Already gone.
    }
  }
}

/* ---------- ports ---------- */

/**
 * The sessions share the container's network: left to themselves, their dev servers all reach for the
 * framework's port (or the API's own PORT, inherited), and a session ends up testing another one's
 * branch. Each gets a range of its own, kept while it runs or has something running; an idle one's
 * goes back to the others.
 */
const PORT_BASE = 20_000;
const PORT_RANGE = 10;
const PORT_RANGES = 1_000;
const portRanges = new Map<string, number>();

type Ports = { first: number; last: number };

async function portsOf(id: string): Promise<Ports> {
  const busy = await sessionProcesses();
  const taken = new Set<number>();
  for (const [other, range] of portRanges) {
    if (other === id) continue;
    const l = live.get(other);
    if (l?.running || l?.proc || busy.has(other)) taken.add(range);
    else portRanges.delete(other);
  }
  // The same range as last time when it is still free, so its servers left running keep their address.
  let range = portRanges.get(id) ?? Number.parseInt(id.slice(0, 8), 16) % PORT_RANGES;
  while (taken.has(range)) range = (range + 1) % PORT_RANGES;
  portRanges.set(id, range);
  const first = PORT_BASE + range * PORT_RANGE;
  return { first, last: first + PORT_RANGE - 1 };
}

/** What every process of the session inherits: its screen (and with it, its leftovers found by sessionProcesses), its ports. */
async function sessionEnv(r: Row, ports: Ports) {
  return {
    ...(await screenEnv(r.conversationId, `code-${r.id}`).catch(() => ({}))),
    PORT: String(ports.first),
    AGORA_PORTS: `${ports.first}-${ports.last}`,
  };
}

const portsNote = ({ first, last }: Ports) =>
  [
    `D'autres sessions travaillent en même temps sur cette machine, avec le même réseau. Les ports ${first} à ${last} sont à toi seul : PORT vaut ${first}, AGORA_PORTS donne la plage.`,
    "Tout ce que tu lances et qui écoute (serveur de dev, API, base de données, Redis, mock, tunnel SSH) prend un de ces ports, avec l'option qui l'empêche de passer à un autre s'il est pris (Vite : --port et --strictPort). Sur un port hors de ta plage, ce qui répond peut être le serveur d'une autre session, sur une autre branche.",
    "N'arrête jamais un processus par son nom ou par son port (pkill, killall, fuser -k, kill $(lsof -t …)) : tu arrêterais aussi ceux des autres sessions. Arrête seulement les PID de ce que tu as lancé.",
  ].join("\n");

/** This start of the API: the GitHub tokens of the previous ones are left behind (startCodeSessionSweep). */
const BOOT = Date.now().toString(36);

/** Where a session's process keeps its GitHub token (githubAccess): its own, a cooling process may still be exiting. */
const githubDir = (root: string, sessionId: string, procId: number) => join(root, "github", BOOT, `${sessionId}-${procId}`);

/** Removes the GitHub tokens previous starts of the API left on disk. */
async function clearOldGithubDirs() {
  const dir = join(await workspace(), "github");
  for (const name of await readdir(dir).catch(() => [])) if (name !== BOOT) await rm(join(dir, name), { recursive: true, force: true });
}

export function startCodeSessionSweep() {
  void clearOldGithubDirs().catch((err) => console.error("code sessions: github tokens", err));
  setInterval(() => void sweepLeftovers().catch((err) => console.error("code sessions: leftovers", err)), SWEEP_MS);
  setTimeout(() => void sweepOpenPulls().catch((err) => console.error("code sessions: pull requests", err)), 30_000);
  setInterval(() => void sweepOpenPulls().catch((err) => console.error("code sessions: pull requests", err)), PULLS_SWEEP_MS);
}

const PULLS_SWEEP_MS = 5 * 60_000;

/**
 * The pull requests the sessions recorded as open, read again from GitHub: one merged or closed there
 * (by hand, by another session) no longer waits for its owner's merge on the Accueil. A session read
 * only when someone opens it would otherwise move from « Attend ta décision » to « Terminé » under
 * their eyes. Its worktree may be gone: the state comes from GitHub, not from the clone.
 */
async function sweepOpenPulls() {
  const rows = await db
    .select({ id: schema.codeSession.id, git: schema.codeSession.git })
    .from(schema.codeSession)
    .where(sql`${schema.codeSession.git}->'pr'->>'state' = 'open'`);
  for (const row of rows) {
    const pr = row.git?.pr;
    const repo = row.git?.repo;
    if (!pr || !repo) continue;
    const s = live.get(row.id);
    // A loaded session keeps its own state (rereadGit), unless it isn't doing anything.
    if (s?.running || s?.gitBusy || s?.prepare) continue;
    const fresh = await gitOps.getPullRequest(repo, pr.number).catch(() => null);
    if (!fresh || fresh.state === pr.state) continue;
    const git = { ...row.git!, pr: { ...pr, ...fresh } };
    if (s) {
      s.row.git = git;
      touch(s, [], true);
      await save(s);
      continue;
    }
    const [saved] = await db.update(schema.codeSession).set({ git, updatedAt: new Date() }).where(eq(schema.codeSession.id, row.id)).returning(listFields);
    if (saved) await publishToConversation(saved.conversationId, { type: "code.session", conversationId: saved.conversationId, session: listSummary(saved) });
  }
}

/* ---------- the process ---------- */

function write(s: Live, line: Json) {
  // Only Claude Code reads its stdin during a run.
  if (s.row.engine !== "claude") return;
  try {
    s.proc?.stdin.write(`${JSON.stringify(line)}\n`);
    s.proc?.stdin.flush();
  } catch (err) {
    console.error("code session: stdin", err);
  }
}

/** "Allow for the session" suggestions, kept as flags for the next runs. */
export function remember(p: Permissions, suggestions: Json[]): Permissions {
  const allowedTools = new Set(p.allowedTools);
  const dirs = new Set(p.dirs);
  let mode = p.mode;
  for (const s of suggestions) {
    if (s?.type === "addRules" && s.behavior === "allow") {
      for (const r of Array.isArray(s.rules) ? s.rules : []) {
        if (r?.toolName) allowedTools.add(r.ruleContent ? `${r.toolName}(${r.ruleContent})` : String(r.toolName));
      }
    } else if (s?.type === "setMode" && typeof s.mode === "string") {
      mode = s.mode;
    } else if (s?.type === "addDirectories") {
      for (const d of Array.isArray(s.directories) ? s.directories : []) dirs.add(String(d));
    }
  }
  return { ...p, allowedTools: [...allowedTools], dirs: [...dirs], ...(mode && { mode }), ...(mode && mode !== "plan" && { actMode: mode }) };
}

/**
 * A session's process, and all it starts (bun install, test suites, builds), gives way to the server:
 * lower CPU priority, and first in line for the kernel when memory runs out. Ten installs at once
 * filled the VPS's memory twice (2026-10-06, 2026-11-04) and took the whole site down with them.
 */
function yieldToTheServer(pid: number) {
  try {
    setPriority(pid, 10);
  } catch {}
  void Bun.write(`/proc/${pid}/oom_score_adj`, "1000").catch(() => {});
}

function start(s: Live) {
  if (s.idleTimer) clearTimeout(s.idleTimer);
  s.idleTimer = null;
  s.running = true;
  s.stopping = false;
  s.row.result = null;
  setStatus(s, "running");
  orcaCard(s, "in-progress", lastInstruction(s.transcript.steps)?.text);
  // Warm: the process of the previous run takes the instruction, with everything it knows and left running.
  if (s.proc) {
    checkConnectors(s);
    for (const m of s.outbox.splice(0)) deliver(s, m);
    return;
  }
  const id = ++s.procId;
  execute(s, id)
    .catch(async (err) => {
      console.error("code session: run", err);
      if (s.procId !== id) return;
      s.proc = null;
      // The CLI could not even start: its instructions would fail the same way.
      s.outbox = [];
      notice(s, "error", clip(String(err instanceof Error ? err.message : err), 1_000));
      await settle(s, "failed");
    })
    .finally(() => {
      // A process let go while a newer one started: the session's state is that one's.
      if (s.procId !== id) return;
      s.running = false;
      s.proc = null;
      s.approval = null;
      dropQuestion(s);
      s.activity = null;
      // An instruction arrived while it was stopping: it starts the next run (a git action, or its worktree being deleted, starts it once done).
      if (s.outbox.length && !s.gitBusy) start(s);
      // Stopped or failed: what its owner wrote meanwhile goes now, as they asked for "after".
      else sendQueued(s);
    });
}

/** The run just ended well: the process stays, waiting for the next instruction for WARM_MS. */
async function rest(s: Live) {
  touch(s, s.transcript.settle(), true);
  s.running = false;
  s.approval = null;
  s.activity = null;
  s.idleTimer = setTimeout(() => cool(s), WARM_MS);
  // Ready for the next instruction: a connector lost during this run (or at its start) comes back.
  checkConnectors(s);
  await settle(s, "idle");
  // Written while it was settling.
  if (s.outbox.length && !s.running && !s.gitBusy) start(s);
  else sendQueued(s);
}

/** Lets go of a warm process: its stdin closes, Claude Code stops its background tasks and exits. */
function cool(s: Live) {
  const proc = s.proc;
  if (!proc || s.running) return;
  if (s.idleTimer) clearTimeout(s.idleTimer);
  s.idleTimer = null;
  s.proc = null;
  try {
    proc.stdin.end();
  } catch {
    // Already gone.
  }
  setTimeout(() => proc.kill(), COOL_GRACE_MS).unref();
}

/** A direct conversation's bot; null in a group, where no single bot is meant. */
async function directBot(conversationId: string) {
  const bots = await db
    .select({ id: schema.agent.id, profile: schema.agent.hermesProfile })
    .from(schema.conversation)
    .innerJoin(schema.conversationAgent, eq(schema.conversationAgent.conversationId, schema.conversation.id))
    .innerJoin(schema.agent, eq(schema.agent.id, schema.conversationAgent.agentId))
    .where(and(eq(schema.conversation.id, conversationId), eq(schema.conversation.kind, "direct")));
  return bots.length === 1 ? bots[0]! : null;
}

/**
 * The bots a session inherits from: the ones its requester may use (every bot for an admin), its own
 * bot first (the conversation's, started from the panel of a direct conversation), whose connector or
 * skill wins on a shared name.
 */
async function inheritedProfiles(r: Row, bot: { profile: string } | undefined) {
  const own = bot ? { id: r.agentId, profile: bot.profile } : await directBot(r.conversationId);
  if (!r.requestedBy) return own ? [own.profile] : [];
  return teamProfiles(r.requestedBy, own?.id ?? null).catch((err) => {
    console.error("code session: team", err);
    return own ? [own.profile] : [];
  });
}

/** The team's skills, linked where the session's engine reads its project skills (code-skills.ts). */
async function inheritSkills(r: Row, profiles: string[]) {
  try {
    return await linkSkills(r.cwd, skillsDirOf(r.engine), await teamSkills(profiles));
  } catch (err) {
    console.error("code session: skills", err);
    return [];
  }
}

/** No session is working in the directory `dir`: the branch checked out there can be taken. */
/**
 * The branch's worktree on a machine (orcaWorktree) is a session's, not working: given up. A worktree no
 * session has (one its owner opened in Orca) is never taken.
 */
async function sessionIdleAt(dir: string) {
  const [owner] = await db.select({ id: schema.codeSession.id }).from(schema.codeSession).where(eq(schema.codeSession.cwd, dir)).limit(1);
  return !!owner && idleAt(dir);
}

async function idleAt(dir: string) {
  const target = await realpath(dir).catch(() => dir);
  for (const s of live.values()) {
    if (s.running && (await realpath(s.row.cwd).catch(() => s.row.cwd)) === target) return false;
  }
  return true;
}

/** How often a session waiting for its branch looks whether the session that has it is done, and for how long at most. */
const BRANCH_POLL_MS = 15_000;
const BRANCH_WAIT_MS = 6 * 60 * 60_000;

/** Its worktree, waiting for its branch while another session at work has it (whenBranchFree); null when stopped meanwhile. */
function whenBranchFree<T>(s: Live, id: number, make: () => Promise<T>) {
  return waitForBranch(make, {
    owner: async (dir) => (await sessionAt(dir))?.title ?? null,
    working: async (dir) => !(await idleAt(dir)),
    onWait: (branch, holder) => gitStep(s, "clone", true, branchWaitText(branch, holder), null),
    stopped: () => s.stopping || s.procId !== id,
    pollMs: BRANCH_POLL_MS,
    maxMs: BRANCH_WAIT_MS,
  });
}

/** The session whose worktree is `dir`, if any. */
async function sessionAt(dir: string) {
  const dirs = [...new Set([dir, await realpath(dir).catch(() => dir)])];
  const [row] = await db.select({ id: schema.codeSession.id, title: schema.codeSession.title }).from(schema.codeSession).where(inArray(schema.codeSession.cwd, dirs)).limit(1);
  return row ?? null;
}

/** Stopped by its owner while it waited for its branch (else a newer run took over: nothing to settle). */
async function stoppedWaiting(s: Live) {
  if (!s.stopping) return;
  notice(s, "stopped");
  await settle(s, "stopped");
}

async function execute(s: Live, id: number): Promise<void> {
  const r = s.row;
  const host = await hostOf(s);
  if (host) {
    if (!(await prepareOnMachine(s, host, id))) return;
  } else if (s.prepare && (!s.prepare.clone || s.prepare.clone === cloneDir(await workspace(), s.prepare.repo)) && (await serverOrcaReady())) {
    // The server's Orca makes it (server-orca.ts), in the repository's clone the sessions already share.
    const { repo, branch } = s.prepare;
    try {
      const made = await whenBranchFree(s, id, async () =>
        orcaWorktree(serverTarget, {
          repo,
          branch,
          title: r.title,
          token: await githubToken(repo),
          helper: HELPER,
          author: await authorOf(r.requestedBy),
          release: sessionIdleAt,
        }),
      );
      if (!made) return stoppedWaiting(s);
      r.cwd = made.path;
      s.transcript.cwd = made.path;
      const credentials = await writeCredentials(made.path, await repoEnv(repo));
      gitStep(s, "clone", true, [tr(machineMessages).made(serverTarget.name, made.path, made.branch), credentials].filter(Boolean).join(" "), null);
      s.prepare = null;
      if (r.worktree) r.worktree = { ...r.worktree, branch: made.branch, removedAt: null, clone: made.clone, orca: true };
      await save(s);
    } catch (err) {
      if (!(err instanceof MachineError) && !(err instanceof GitError)) throw err;
      gitStep(s, "clone", false, err.message, null);
      s.held.push(...s.outbox.splice(0));
      return settle(s, "failed");
    }
    await refreshGit(s);
    touch(s, [], true);
  } else if (s.prepare) {
    const { repo, branch, clone } = s.prepare;
    try {
      const made = await whenBranchFree(s, id, async () =>
        prepareWorktree(clone ?? cloneDir(await workspace(), repo), r.cwd, repo, {
          branch,
          author: await authorOf(r.requestedBy),
          release: (holder) => idleAt(holder),
        }),
      );
      if (made === null) return stoppedWaiting(s);
      const credentials = await writeCredentials(r.cwd, await repoEnv(repo));
      gitStep(s, "clone", true, [made, credentials].filter(Boolean).join(" "), null);
      s.prepare = null;
      if (r.worktree) r.worktree = { ...r.worktree, branch, removedAt: null };
    } catch (err) {
      if (!(err instanceof GitError)) throw err;
      gitStep(s, "clone", false, err.message, null);
      // Its instructions wait for the next one, which tries the clone again.
      s.held.push(...s.outbox.splice(0));
      return settle(s, "failed");
    }
    await refreshGit(s);
    touch(s, [], true);
  } else if (r.worktree?.branch && !r.worktree.removedAt) {
    // Its branch was taken by another session meanwhile (prepareWorktree's release): back on it when free.
    await reattachBranch(r.cwd, r.worktree.branch).catch(() => false);
  }
  // A conversation brought by a move: resumed beside its new directory, on its branch as it was pushed
  // from where it ran (a clone here may hold an older copy of the branch, from an earlier stay).
  if (r.engine === "claude" && (await adoptConversation(s, host))) {
    await onPlace(host ? machinePlace(host) : null, () => gitOps.pull(r.cwd)).catch((err) => console.error("code session: move, pull", err));
    await refreshGit(s);
  }
  // Started by a bot: it can ask that bot a question (ask_bot, answered on its stdin like a permission).
  const [bot] = r.agentId
    ? await db.select({ name: schema.agent.name, profile: schema.agent.hermesProfile }).from(schema.agent).where(eq(schema.agent.id, r.agentId))
    : [];
  s.bot = bot?.name ?? null;
  // It inherits the team's connectors (enabled for the bots in Hermes) and skills.
  const profiles = await inheritedProfiles(r, bot);
  // On a machine, the team's skills aren't linked: they are files of the server.
  const [connectors, skills] = await Promise.all([teamMcp(profiles), host ? Promise.resolve([]) : inheritSkills(r, profiles)]);
  const headless = r.engine !== "claude";
  // Its requester's vault, read for its bot (unless they excluded it) or, started by them, for them: the
  // vault tools, through the same cards as the bot's.
  s.vault = !headless && (await hasReadableVault(s.bot ? r.agentId : null, r.requestedBy).catch(() => false));
  const ports = await portsOf(r.id);
  // The Machines SSH its bot may reach (all of them for a session without bot): ssh in its shell, through
  // an agent of its own opened just before the process starts (sshRun).
  const machines = await hostsFor(r.agentId).catch((err) => (console.error("code session: ssh", err), []));
  const sshRun = () => openSshForRun(machines, { agentId: r.agentId, userId: r.requestedBy, conversationId: r.conversationId });
  const appended = (host
    ? [
        machineNote(host.name),
        r.worktree && WORKTREE_NOTE,
        r.worktree && r.repo && (await repoEnv(r.repo)) && CREDENTIALS_NOTE,
        s.bot && !headless && askNote(s.bot),
        s.vault && vaultNote(vaultTool, s.bot ?? undefined),
        issueRepo(r) && !headless && issueNote(r.issue),
        !headless && artifactNote,
      ]
    : [
    portsNote(ports),
    env.CHROMIUM_PATH && browserNote(env.CHROMIUM_PATH),
    r.worktree && WORKTREE_NOTE,
    r.worktree && r.repo && (await repoEnv(r.repo)) && CREDENTIALS_NOTE,
    // ask_bot is an MCP tool of Claude Code's control protocol.
    s.bot && !headless && askNote(s.bot),
    skills.length > 0 && skillsNote(r.engine, skills.length),
    s.vault && vaultNote(vaultTool, s.bot ?? undefined),
    issueRepo(r) && !headless && issueNote(r.issue),
    sshNote(machines),
    !headless && sshAddNote,
    !headless && artifactNote,
  ])
    .filter(Boolean)
    .join("\n\n");
  if (headless) return executeHeadless(s, id, headlessEngine(r.engine as Exclude<CodeEngine, "claude">), appended, connectors, ports, sshRun, host);
  const own = agoraTools(s);
  const mcp = await claudeMcpConfig(connectors, own.length ? { [MCP_SERVER]: { type: "sdk", name: MCP_SERVER } } : {});
  const allowed = [...env.CLAUDE_CODE_ALLOWED_TOOLS.split(/[\s,]+/).filter(Boolean), ...r.permissions.allowedTools, ...own.map((t) => `mcp__${MCP_SERVER}__${t.name}`), ...mcp.allowed];
  // The files joined to its instructions, including the ones sent while this process stays warm.
  const uploads = host ? uploadsDir(await machineRoot(host), r.id) : uploadsDir(await workspace(), r.id);
  if (host) await mustOn(host, `mkdir -p ${q(uploads)}`);
  else await mkdir(uploads, { recursive: true });
  const args = [
    env.CLAUDE_CODE_BIN,
    "-p",
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--verbose",
    "--include-partial-messages",
    // Tells which of the owner's messages Claude Code has taken into account.
    "--replay-user-messages",
    // Actions outside the allowed ones are asked on stdout (can_use_tool) and answered on stdin.
    "--permission-prompt-tool", "stdio",
    // Its mode is the owner's: by default nothing is asked, the sessions act on their own (they still watch and
    // can stop them); plan, accept edits or ask for everything otherwise, switched during the run as well.
    "--allow-dangerously-skip-permissions",
    "--permission-mode", modeOf(r),
    // None of the owner's hooks, CLAUDE.md or personal MCP servers; the project's own settings apply.
    "--setting-sources", "project",
    "--strict-mcp-config",
    ...((host ? await sessionExistsOn(host, r.id) : await sessionExists(r.id)) ? ["--resume", r.id] : ["--session-id", r.id]),
    ...(r.model ? ["--model", r.model] : []),
    ...reasoningArgs({ effort: r.effort, fast: r.fast }),
    ...(allowed.length ? ["--allowedTools", ...allowed] : []),
    ...(r.worktree ? ["--disallowedTools", ...WORKTREE_TOOLS] : []),
    ...[uploads, ...r.permissions.dirs].flatMap((d) => ["--add-dir", d]),
    ...(appended ? ["--append-system-prompt", appended] : []),
    ...mcp.args,
  ];
  // Shown as an agent in the Orca that made its worktree, with its real state.
  const seen = await orcaAgent(s, host);
  if (seen) args.push("--plugin-dir", seen.plugin);
  if (host) return runClaudeOnMachine(s, id, host, args, mcp, connectors.servers.length > 0, own.length > 0, seen?.env);
  // git and gh reach GitHub with a token renewed while the process lives (githubAccess).
  // The browsers it launches show on the conversation's screen.
  const github = await githubAccess(githubDir(await workspace(), r.id, id), r.repo);
  const baseEnv = {
    ...(await claudeCodeEnv()),
    ...github.env,
    ...(await sessionEnv(r, ports)),
    // Its question waits for the bot longer than an MCP call usually does.
    ...(s.bot && { MCP_TOOL_TIMEOUT: String(QUESTION_MS + 60_000) }),
    ...seen?.env,
  };
  // The account this run uses, shown in the panel (the active one of Settings › Models).
  const accountId = await activeClaudeAccountId();
  const profile = (await claudeProfiles().catch(() => [])).find((p) => p.id === accountId);
  r.account = { id: accountId, email: profile?.email ?? null, plan: profile?.plan ?? null };
  touch(s, [], true);
  const ssh = await sshRun();
  s.ssh = ssh;
  const spawnEnv = ssh ? ssh.env(baseEnv) : baseEnv;
  let proc: Subprocess<"pipe", "pipe", "pipe">;
  try {
    proc = Bun.spawn(args, { cwd: r.cwd, env: spawnEnv, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    yieldToTheServer(proc.pid);
  } catch (err) {
    await Promise.all([mcp.dispose(), ssh?.dispose(), github.dispose()]);
    throw err;
  }
  void proc.exited.finally(() => {
    if (s.ssh === ssh) s.ssh = null;
    return Promise.all([mcp.dispose(), ssh?.dispose(), github.dispose()]);
  });
  return driveClaude(s, id, proc, own.length > 0);
}

/**
 * A Claude Code process, on the server or on the session's machine: its stream-json output read
 * into the session's steps until it exits, its control requests answered on its stdin. `sdk`: it
 * was given Agora's own tools (an in-process MCP server of the control protocol).
 */
async function driveClaude(s: Live, id: number, proc: Subprocess<"pipe", "pipe", "pipe">, sdk: boolean): Promise<void> {
  const r = s.row;
  s.proc = proc;
  // Stopped while it was starting.
  if (s.stopping) proc.kill();
  // Its slash commands and skills, with their descriptions, for the owner's field.
  write(s, { type: "control_request", request_id: `${INITIALIZE}${id}`, request: { subtype: "initialize", ...(sdk && { sdkMcpServers: [MCP_SERVER] }) } });
  for (const m of s.outbox.splice(0)) deliver(s, m);

  let result: { text: string; isError: boolean } | null = null;
  for await (const line of readLines(proc.stdout)) {
    let ev: Json;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (ev.type === "control_request") {
      onControlRequest(s, ev);
      continue;
    }
    if (ev.type === "control_response") {
      onControlResponse(s, ev);
      continue;
    }
    // Interrupted while it waited on its question.
    if (ev.type === "control_cancel_request") {
      if (s.question?.requestId === ev.request_id) dropQuestion(s);
      continue;
    }
    // A turn of its own while warm (a background task that ended): shown as a run.
    if (!s.running && s.proc === proc && (ev.type === "assistant" || ev.type === "stream_event")) {
      if (s.idleTimer) clearTimeout(s.idleTimer);
      s.idleTimer = null;
      s.running = true;
      setStatus(s, "running");
    }
    // One of the instructions written, now in Claude Code's context.
    if (ev.type === "user" && ev.isReplay) {
      s.unread.shift();
      continue;
    }
    const change = s.transcript.apply(ev);
    let summaryChanged = false;
    if (change.init?.model && change.init.model !== r.model) {
      r.model = change.init.model;
      summaryChanged = true;
    }
    if (change.init?.skills) {
      const skills = new Set(change.init.skills);
      r.commands = r.commands.map((c) => ({ ...c, skill: skills.has(c.name) }));
      summaryChanged = true;
    }
    if (change.mode && change.mode !== modeOf(r)) {
      setMode(r, change.mode);
      summaryChanged = true;
    }
    if (change.todos) summaryChanged = true;
    if (change.activity !== undefined && change.activity !== s.activity) {
      s.activity = change.activity;
      summaryChanged = true;
    }
    if (change.limit !== undefined && JSON.stringify(change.limit) !== JSON.stringify(s.limit)) {
      s.limit = change.limit;
      summaryChanged = true;
    }
    touch(s, change.steps, summaryChanged);
    // It pushed, committed or opened a pull request: the panel shows it now, not at the end of the run.
    if (change.steps.some((st) => st?.kind === "tool" && st.status !== "running" && GIT_TOUCHING.test(`${st.input ?? ""}\n${st.output ?? ""}`))) {
      void rereadGit(s, false).catch((err) => console.error("code session: git state", err));
    }
    if (change.result) {
      result = change.result;
      r.result = result.text || null;
      // "You've hit your session limit · resets …": the run ends on it, sometimes without a rate-limit event.
      if (result.isError && LIMIT_HIT.test(result.text) && s.limit?.status !== "rejected") {
        s.limit = { status: "rejected", window: s.limit?.window ?? "session", ...(s.limit?.resetsAt && { resetsAt: s.limit.resetsAt }) };
      }
      account(s, change.result.event);
      // Written during the run, not answered yet: it goes on with them.
      if (s.unread.length && !s.stopping) continue;
      // Stopped, or failed: the process ends (stdin closed), and the run with it.
      if (s.stopping || result.isError || s.proc !== proc) {
        proc.stdin.end();
        continue;
      }
      await rest(s);
      result = null;
    }
  }
  const code = await proc.exited;
  // Let go while warm, or replaced: no run of this process was under way.
  if (s.procId !== id || s.proc !== proc || !s.running) {
    if (s.proc === proc) s.proc = null;
    return;
  }
  s.proc = null;
  s.approval = null;
  dropQuestion(s);
  s.activity = null;
  touch(s, s.transcript.settle(), true);

  if (s.stopping) {
    notice(s, "stopped");
    return settle(s, "stopped");
  }
  const failed = result?.isError || (!result && code !== 0);
  // Written but never taken into account (the process ended first): they go to the next run. When it
  // failed, they wait for the next instruction: started again now, a process that dies at once would loop.
  if (s.unread.length) (failed ? s.held : s.outbox).unshift(...s.unread.splice(0));
  if (failed) {
    const detail = result?.text || (await new Response(proc.stderr).text().catch(() => "")).trim() || `exit code ${code}`;
    notice(s, "error", clip(detail, 1_000));
    return settle(s, "failed");
  }
  return settle(s, "idle");
}

/* ---------- on a machine (code-machine.ts) ---------- */

const machineMessages = defineMessages({
  en: {
    made: (machine: string, path: string, branch: string) => `Worktree made by Orca on ${machine}: ${path}, branch ${branch}.`,
    removed: (machine: string, branch: string) => `Worktree removed on ${machine}; branch ${branch} stays in the repository.`,
  },
  fr: {
    made: (machine: string, path: string, branch: string) => `Worktree créé par Orca sur ${machine} : ${path}, branche ${branch}.`,
    removed: (machine: string, branch: string) => `Worktree supprimé sur ${machine} ; la branche ${branch} reste dans le dépôt.`,
  },
});

/** What a session on a machine is told of where it works. */
const machineNote = (machine: string) =>
  [
    `Tu travailles sur la machine ${machine}, pas sur le serveur d'Agora : ton répertoire et tes commandes sont les siens, avec ses propres outils et comptes.`,
    "Ton worktree est géré par Orca sur cette machine : ne le supprime pas et ne le déplace pas. Ce que tu lances en tâche de fond reste ouvert entre tes réponses : termine tes réponses sans le garder ouvert.",
  ].join("\n");

/** Where a run on the machine keeps its files (environment, connectors, GitHub token, pid): removed when it exits. */
const runDirOf = (root: string, sessionId: string, procId: number) => `${root}/runs/${sessionId}-${BOOT}-${procId}`;

/** Its Claude Code session already exists on the machine: the next run resumes it. */
async function sessionExistsOn(host: HostRow, id: string) {
  const out = await runOn(host, `ls "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}"/projects/*/${id}.jsonl >/dev/null 2>&1`).catch(() => null);
  return out?.code === 0;
}

/**
 * Before a run on the machine: its worktree made by the machine's Orca (the first time, or again
 * once deleted), with the project's credentials; or back on its branch. False when that failed: the
 * session is settled as failed and its instructions wait for the next one.
 */
async function prepareOnMachine(s: Live, host: HostRow, id: number) {
  const r = s.row;
  const place = machinePlace(host);
  // Its worktree was never made (the API restarted meanwhile, which forgets what was to be prepared).
  if (!s.prepare && r.repo && r.worktree && !r.worktree.removedAt && r.cwd.includes("/pending-")) s.prepare = { repo: r.repo, branch: r.worktree.branch, clone: null };
  if (s.prepare) {
    const { repo, branch } = s.prepare;
    try {
      const made = await whenBranchFree(s, id, async () =>
        orcaWorktree(host, {
          repo,
          branch,
          title: r.title,
          token: await githubToken(repo),
          helper: HELPER,
          author: await authorOf(r.requestedBy),
          release: sessionIdleAt,
        }),
      );
      if (!made) {
        await stoppedWaiting(s);
        return false;
      }
      r.cwd = made.path;
      s.transcript.cwd = made.path;
      const credentials = await onPlace(place, async () => writeCredentials(made.path, await repoEnv(repo)));
      gitStep(s, "clone", true, [tr(machineMessages).made(host.name, made.path, made.branch), credentials].filter(Boolean).join(" "), null);
      s.prepare = null;
      if (r.worktree) r.worktree = { ...r.worktree, branch: made.branch, removedAt: null, clone: made.clone, orca: true };
      await save(s);
    } catch (err) {
      if (!(err instanceof MachineError) && !(err instanceof GitError)) throw err;
      gitStep(s, "clone", false, err.message, null);
      s.held.push(...s.outbox.splice(0));
      await settle(s, "failed");
      return false;
    }
    await refreshGit(s);
    touch(s, [], true);
  } else if (r.worktree?.branch && !r.worktree.removedAt) {
    await onPlace(place, () => reattachBranch(r.cwd, r.worktree!.branch)).catch(() => false);
  }
  return true;
}

/**
 * An agent CLI started on the machine, in the session's directory, through ssh: its stdin and
 * stdout are the run's (the stream-json protocol goes through as it is). Its environment is a file
 * of the machine (the GitHub token renewed beside it, never in the arguments); the connectors'
 * gateway comes through a reverse tunnel, their addresses rewritten to its port. Stopping it stops
 * its process group on the machine.
 */
async function launchOnMachine(
  s: Live,
  id: number,
  host: HostRow,
  o: { argv: string[]; env: Record<string, string>; connectors: boolean; files?: { path: string; content: string }[]; cleanup?: () => Promise<void> },
) {
  const r = s.row;
  const root = await machineRoot(host);
  const dir = runDirOf(root, r.id, id);
  // What runs cut short left (the API died with them): their environment holds tokens. A folder
  // without its pid yet is a run starting, left alone unless it is old.
  await runOn(host, `for d in ${q(`${root}/runs`)}/*/; do [ -d "$d" ] || continue; p=$(cat "$d/pid" 2>/dev/null); if [ -n "$p" ]; then kill -0 "$p" 2>/dev/null || rm -rf "$d"; elif [ -n "$(find "$d" -maxdepth 0 -mmin +10)" ]; then rm -rf "$d"; fi; done`).catch(() => {});
  const tunnel = o.connectors ? await reverseTunnel(host, Number(env.PORT)) : null;
  const gateway = `127.0.0.1:${env.PORT}`;
  const fix = (text: string) => (tunnel ? text.replaceAll(gateway, `127.0.0.1:${tunnel.port}`) : text);
  let github: Awaited<ReturnType<typeof machineGithubAccess>> | null = null;
  try {
    github = await machineGithubAccess(host, `${dir}/github`, r.repo);
    for (const f of o.files ?? []) await writeOn(host, f.path, fix(f.content));
    const vars = { ...github.env, ...o.env };
    await writeOn(host, `${dir}/env`, Object.entries(vars).map(([k, v]) => `export ${k}=${q(v)}`).join("\n") + "\n");
    const pidFile = `${dir}/pid`;
    const [bin, ...args] = o.argv;
    const { proc, dispose } = await spawnOn(host, `cd ${q(r.cwd)} && . ${q(`${dir}/env`)} && exec ${bin} ${args.map((a) => q(fix(a))).join(" ")}`, pidFile);
    // Killing ssh leaves the agent running on the machine until it writes: its process group is stopped there too.
    const kill = proc.kill.bind(proc);
    (proc as { kill: (signal?: number | NodeJS.Signals) => void }).kill = (signal) => {
      void killOn(host, pidFile);
      kill(signal);
    };
    const gh = github;
    void proc.exited.finally(() => Promise.all([dispose(), tunnel?.close(), gh.dispose(), o.cleanup?.(), runOn(host, `rm -rf ${q(dir)}`).catch(() => {})]));
    return proc;
  } catch (err) {
    await Promise.all([tunnel?.close(), github?.dispose()]);
    throw err;
  }
}

/** A Claude Code run on the machine: the same arguments as on the server, its connectors' config copied there. */
async function runClaudeOnMachine(
  s: Live,
  id: number,
  host: HostRow,
  args: string[],
  mcp: { args: string[]; dispose: () => Promise<void> },
  connectors: boolean,
  sdk: boolean,
  orcaEnv: Record<string, string> = {},
) {
  const r = s.row;
  const dir = runDirOf(await machineRoot(host), r.id, id);
  const files: { path: string; content: string }[] = [];
  const argv = [remoteEngineBin("claude"), ...args.slice(1)];
  const at = argv.indexOf("--mcp-config");
  let proc: Subprocess<"pipe", "pipe", "pipe">;
  try {
    if (at >= 0) {
      files.push({ path: `${dir}/mcp.json`, content: await readFile(argv[at + 1]!, "utf8") });
      argv[at + 1] = `${dir}/mcp.json`;
    }
    // The account in use on the server (Settings › Models), by its access token: the machine needs no
    // login of its own. Without one (expired, never signed in), the machine's own login.
    const token = await claudeAccessToken().catch(() => null);
    const accountId = await activeClaudeAccountId();
    const profile = token ? (await claudeProfiles().catch(() => [])).find((p) => p.id === accountId) : undefined;
    r.account = token ? { id: accountId, email: profile?.email ?? null, plan: profile?.plan ?? null } : null;
    touch(s, [], true);
    proc = await launchOnMachine(s, id, host, {
      argv,
      env: { ...(token && { CLAUDE_CODE_OAUTH_TOKEN: token }), ...(s.bot && { MCP_TOOL_TIMEOUT: String(QUESTION_MS + 60_000) }), ...orcaEnv },
      connectors,
      files,
      cleanup: mcp.dispose,
    });
  } catch (err) {
    await mcp.dispose();
    throw err;
  }
  return driveClaude(s, id, proc, sdk);
}

/** A run's tokens: added to the session's totals and to the organization's usage (Settings › Usage), as a "code" task. */
function account(s: Live, ev: Json) {
  const r = s.row;
  const usage = resultUsage(ev as ClaudeResult, r.model ?? "claude");
  const total: CodeUsage = r.usage ?? { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, runs: 0, turns: 0, durationMs: 0 };
  for (const u of usage) {
    total.inputTokens += u.inputTokens;
    total.outputTokens += u.outputTokens;
    total.cacheReadTokens += u.cacheReadTokens;
    total.cacheWriteTokens += u.cacheWriteTokens;
    total.costUsd += u.costUsd;
  }
  total.runs += 1;
  total.turns += Number(ev.num_turns) || 0;
  total.durationMs += Number(ev.duration_ms) || 0;
  r.usage = total;
  touch(s, [], true);
  recordEngineUsage(
    "claude-code",
    usage,
    { userId: r.requestedBy, agentId: r.agentId, conversationId: r.conversationId, sessionId: r.id },
    { source: "code", taskId: r.id, taskName: r.title },
  ).catch((err) => console.error("code session: usage", err));
}

/**
 * A run of a headless engine (Codex, Cursor): the instructions written so far in one prompt, its
 * output read until it exits. The next instruction resumes its thread in a new process.
 */
async function executeHeadless(s: Live, id: number, engine: HeadlessEngine, system: string, mcp: EngineMcp, ports: Ports, sshRun: () => Promise<SshAccess | null>, host: HostRow | null = null): Promise<void> {
  const r = s.row;
  // On a machine: its own binary and login. Cursor's connectors are files of the project: none there.
  const bin = host ? r.engine : engineBin(r.engine);
  if (!bin) throw new Error(`${CODE_ENGINE_NAMES[r.engine]} is not installed on the server.`);
  if (host && r.engine === "cursor") mcp = { ...mcp, servers: [] };
  const prompt = s.outbox
    .splice(0)
    .map((m) => m.prompt ?? m.text)
    .join("\n\n");
  const thread = r.engineThread;
  const run = await engine.command({ bin, cwd: r.cwd, prompt, model: r.model, reasoning: { effort: r.effort, fast: r.fast }, mode: modeOf(r), thread, system, mcp });
  r.account = host ? null : await engine.account().catch(() => null);
  touch(s, [], true);
  let proc: Subprocess<"pipe", "pipe", "pipe">;
  if (host) {
    try {
      proc = await launchOnMachine(s, id, host, {
        argv: [remoteEngineBin(r.engine), ...run.args.slice(1)],
        // Only the connectors' token: its account and PATH are the machine's.
        env: Object.fromEntries(Object.entries(run.env).filter(([k]) => k === "AGORA_MCP_TOKEN")),
        connectors: mcp.servers.length > 0,
        cleanup: run.cleanup,
      });
    } catch (err) {
      await run.cleanup?.();
      throw err;
    }
  } else {
    // As Claude Code's: git and gh reach GitHub with a renewed token, its browsers show on the conversation's screen.
    const github = await githubAccess(githubDir(await workspace(), r.id, id), r.repo);
    const cli = cliEnv(bin, { ...run.env, ...github.env, ...(await sessionEnv(r, ports)) });
    // Its Machines SSH: the wrappers come first in PATH.
    const ssh = await sshRun();
    const spawnEnv = ssh ? ssh.env(cli) : cli;
    try {
      proc = Bun.spawn(run.args, { cwd: r.cwd, env: spawnEnv, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
      yieldToTheServer(proc.pid);
    } catch (err) {
      await Promise.all([run.cleanup?.(), ssh?.dispose(), github.dispose()]);
      throw err;
    }
    void proc.exited.finally(() => Promise.all([run.cleanup?.(), ssh?.dispose(), github.dispose()]));
  }
  s.proc = proc;
  // Stopped while it was starting.
  if (s.stopping) proc.kill();
  if (run.stdin !== null) proc.stdin.write(run.stdin);
  proc.stdin.end();
  const stderr = new Response(proc.stderr).text().catch(() => "");

  const read = engine.reader(s.transcript, r.cwd, r.model);
  let result: { text: string; isError: boolean; durationMs?: number } | null = null;
  let lastText = "";
  let warning: string | null = null;
  let produced = false;
  const usage: EngineUsage[] = [];
  const started = Date.now();
  for await (const line of readLines(proc.stdout)) {
    let ev: Json;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (s.procId !== id) continue;
    const change = read(ev);
    let summaryChanged = false;
    if (change.thread && change.thread !== r.engineThread) r.engineThread = change.thread;
    if (change.todos) {
      s.transcript.todos = change.todos;
      summaryChanged = true;
    }
    if (change.activity !== undefined && change.activity !== s.activity) {
      s.activity = change.activity;
      summaryChanged = true;
    }
    if (change.usage) usage.push(...change.usage);
    if (change.warning) warning = change.warning;
    if (change.result) result = change.result;
    for (const st of change.steps) {
      produced = true;
      if (st.kind === "text") lastText = st.text;
    }
    touch(s, change.steps, summaryChanged);
    if (change.steps.some((st) => st.kind === "tool" && st.status !== "running" && GIT_TOUCHING.test(`${st.input ?? ""}\n${st.output ?? ""}`))) {
      void rereadGit(s, false).catch((err) => console.error("code session: git state", err));
    }
  }
  const code = await proc.exited;
  // Deleted, or replaced: this run no longer owns the session.
  if (s.procId !== id || s.proc !== proc) return;
  s.proc = null;
  s.activity = null;
  touch(s, s.transcript.settle(), true);
  accountHeadless(s, usage, result?.durationMs ?? Date.now() - started);

  if (s.stopping) {
    notice(s, "stopped");
    return settle(s, "stopped");
  }
  if (result?.isError || code !== 0) {
    const detail = result?.text || warning || (await stderr).trim().split("\n").slice(-5).join("\n") || `exit code ${code}`;
    if (LIMIT_HIT.test(detail)) s.limit = { status: "rejected", window: "session" };
    // Its thread could not be resumed (deleted, another account): the next instruction starts a new one.
    if (thread && !produced) r.engineThread = null;
    notice(s, "error", clip(detail, 1_000));
    return settle(s, "failed");
  }
  r.result = result?.text || lastText || null;
  return settle(s, "idle");
}

/** A headless run in the session's totals, and its tokens in the organization's usage when the engine reports them (Codex). */
function accountHeadless(s: Live, usage: EngineUsage[], durationMs: number) {
  const r = s.row;
  const total: CodeUsage = r.usage ?? { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, runs: 0, turns: 0, durationMs: 0 };
  for (const u of usage) {
    total.inputTokens += u.inputTokens;
    total.outputTokens += u.outputTokens;
    total.cacheReadTokens += u.cacheReadTokens;
    total.cacheWriteTokens += u.cacheWriteTokens;
  }
  total.runs += 1;
  total.turns += usage.length;
  total.durationMs += durationMs;
  r.usage = total;
  if (r.engine !== "codex" || !usage.length) return;
  recordEngineUsage(
    "codex",
    usage,
    { userId: r.requestedBy, agentId: r.agentId, conversationId: r.conversationId, sessionId: r.id },
    { source: "code", taskId: r.id, taskName: r.title },
  ).catch((err) => console.error("code session: usage", err));
}

function onControlRequest(s: Live, ev: Json) {
  const req = ev.request ?? {};
  if (req.subtype === "mcp_message" && req.server_name === MCP_SERVER) {
    onMcpMessage(s, String(ev.request_id), req.message ?? {});
    return;
  }
  if (req.subtype !== "can_use_tool") {
    write(s, { type: "control_response", response: { subtype: "error", request_id: ev.request_id, error: `Unsupported request: ${req.subtype}` } });
    return;
  }
  const tool = String(req.tool_name ?? "tool");
  const toolUseId = req.tool_use_id ? String(req.tool_use_id) : undefined;
  const step = toolUseId ? s.transcript.get(toolUseId) : undefined;
  const input: Json = req.input ?? {};
  const base = { id: crypto.randomUUID(), requestId: String(ev.request_id), toolUseId, tool, input, suggestions: [] as Json[] };
  const questions = tool === "AskUserQuestion" ? parseQuestions(input.questions) : [];
  if (questions.length) {
    s.approval = { ...base, kind: "question", title: questions[0]!.question, questions, choices: ["deny"] };
  } else if (tool === "ExitPlanMode") {
    const plan = String(input.plan ?? "");
    s.approval = { ...base, kind: "plan", title: planTitle(plan) ?? "Plan", plan: clip(plan, PLAN_MAX), choices: ["once", "deny"] };
  } else {
    const detail = step?.kind === "tool" ? step.input : clip(JSON.stringify(input, null, 2));
    s.approval = {
      ...base,
      kind: "tool",
      title: step?.kind === "tool" ? step.title : String(req.description ?? tool),
      ...(detail && { detail }),
      suggestions: Array.isArray(req.permission_suggestions) ? req.permission_suggestions : [],
      choices: ["once", "session", "deny"],
    };
  }
  s.row.status = "waiting";
  touch(s, [], true);
}

/** A plan is read whole before it is approved. */
const PLAN_MAX = 40_000;

function parseQuestions(value: unknown): CodeQuestion[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((q) => q && typeof q.question === "string" && q.question.trim())
    .map((q) => ({
      question: String(q.question),
      header: String(q.header ?? ""),
      options: (Array.isArray(q.options) ? q.options : [])
        .filter((o: Json) => o && typeof o.label === "string")
        .map((o: Json) => ({ label: String(o.label), ...(o.description && { description: String(o.description) }) })),
      multiSelect: !!q.multiSelect,
    }));
}

/* ---------- its questions to the bot ---------- */

/**
 * A session a bot started can ask that bot a question while it works: the ask_bot tool of an MCP
 * server this process hosts (Claude Code's SDK MCP servers: each JSON-RPC message comes as an
 * mcp_message control request, answered on stdin). The call stays open until the answer: the bot's
 * claude_code_wait returns on the question, and its claude_code_send answers it (or the owner's
 * message from the panel). Without an answer after QUESTION_MS, it goes on with its best judgment.
 */
const MCP_SERVER = "agora";
const ASK = "ask_bot";
const ASK_TOOL = `mcp__${MCP_SERVER}__${ASK}`;
const QUESTION_MS = 15 * 60_000;
const QUESTION_MAX = 4_000;
const OPTIONS_MIN = 2;
const OPTIONS_MAX = 4;
const OPTION_MAX = 300;

const askNote = (bot: string) =>
  `Tu travailles pour ${bot}, le bot qui t'a confié cette tâche dans une conversation Agora. Si le brief ne tranche pas un choix qui compte, pose-lui la question avec l'outil ${ASK_TOOL} plutôt que de deviner.`;

const askTool = (bot: string) => ({
  name: ASK,
  description: [
    `Pose une question à ${bot}, le bot qui t'a confié cette tâche, et attends sa réponse : elle revient comme résultat de cet outil. Le propriétaire de la session peut aussi y répondre depuis son panneau.`,
    "Pour un choix que le brief ne tranche pas et qui change le résultat, ou une information que tu ne peux pas trouver toi-même. Jamais pour ce que tu peux vérifier dans le code, ni pour annoncer ce que tu fais.",
    "Une question à la fois. Elle s'affiche dans une carte qu'un humain lit d'un coup d'œil : la question en une phrase, le contexte à part et court, les réponses possibles en options qu'il choisit d'un clic.",
    `Sans réponse au bout de ${QUESTION_MS / 60_000} minutes, continue avec la première option, ou ton meilleur jugement sans options.`,
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      question: { type: "string", description: "La question elle-même, en une phrase courte. Sans le contexte ni les options." },
      context: {
        type: "string",
        description: "Ce qu'il faut savoir pour trancher sans lire ton code : les faits et contraintes utiles, en Markdown, en liste courte plutôt qu'en paragraphe.",
      },
      options: {
        type: "array",
        description: `Les réponses possibles (${OPTIONS_MIN} à ${OPTIONS_MAX}), dans l'ordre de ta préférence : la première est ce que tu fais sans réponse. Omets-les seulement pour une question ouverte.`,
        items: {
          type: "object",
          properties: {
            label: { type: "string", description: "La réponse, en quelques mots." },
            description: { type: "string", description: "Ce qu'elle implique, en une phrase." },
          },
          required: ["label"],
          additionalProperties: false,
        },
      },
    },
    required: ["question"],
    additionalProperties: false,
  },
});

/* ---------- its GitHub issue ---------- */

/**
 * A session on a GitHub repository links itself to the issue its task answers: it reads the open
 * issues (find_issues) and links the one that matches (link_issue), so its owner finds it by issue.
 * Its pull request then closes the issue.
 */
const FIND_ISSUES = "find_issues";
const LINK_ISSUE = "link_issue";

/** Its repository on GitHub, when it can read its issues. */
const issueRepo = (r: Row) => (r.engine === "claude" && (r.repo ?? r.git?.repo)) || null;

const issueNote = (issue: CodeIssue | null | undefined) =>
  issue
    ? `Cette session est rattachée à l'issue GitHub #${issue.number} (« ${issue.title} »). Si tu ouvres une pull request, écris « Closes #${issue.number} » dans sa description.`
    : `Au début de ta tâche, regarde les issues ouvertes du dépôt avec ${`mcp__${MCP_SERVER}__${FIND_ISSUES}`}. Si l'une décrit clairement ce qu'on te demande, rattache-la avec ${`mcp__${MCP_SERVER}__${LINK_ISSUE}`}, une seule fois, puis écris « Closes #n » dans la description de ta pull request. Si aucune ne correspond clairement, n'en rattache aucune.`;

/* ---------- what it inherits from the team ---------- */

const skillsNote = (engine: CodeEngine, n: number) =>
  `Les skills des bots de l'équipe sont installées dans ce projet (${n}, dans ${skillsDirOf(engine)}) : sers-toi de celle qui correspond à la tâche. Une instruction qui commence par /nom appelle la skill de ce nom. Ne les modifie pas et ne les commite pas : elles ne font pas partie du dépôt.`;

/**
 * The Coffre-fort of its requester, read for its bot (vaults.ts), as the bot reads it on Hermes: a
 * login's password only once the requester agreed on the card posted in the conversation, a payment
 * card's number never. Offered when its bot may read one of the requester's vaults, or when the
 * requester started it themself (no bot).
 */
const vaultTool = (name: string) => `mcp__${MCP_SERVER}__${name}`;

/** A login request of the session, waiting on its card: approving it reaches a session still there. */
export const codeSessionAwaitsVault = (requestId: string) => [...live.values()].some((s) => s.vaultWaits.has(requestId));

function vaultCall(s: Live, name: string, args: Json): Promise<string> {
  const r = s.row;
  if (!s.vault || !r.requestedBy) return Promise.reject(new Error("Le coffre-fort n'est pas disponible dans cette session."));
  const proc = s.proc;
  const agentId = s.bot ? r.agentId : null;
  return vaultToolCall({ conversationId: r.conversationId, agentId, requestedBy: r.requestedBy, codeSessionId: r.id }, name, args, {
    alive: () => s.proc === proc && !s.deleted,
    waiting: (id, on) => (on ? s.vaultWaits.add(id) : s.vaultWaits.delete(id)),
  });
}

/** Its own MCP tools: its question to its bot, its issue on a GitHub repository, its requester's vault. */
function agoraTools(s: Live): Json[] {
  const r = s.row;
  return [
    ...(s.bot && r.engine === "claude" ? [askTool(s.bot)] : []),
    ...(s.vault && r.engine === "claude" ? VAULT_TOOLS : []),
    ...(r.engine === "claude" ? sshTools : []),
    ...(r.engine === "claude" ? [artifactTool] : []),
    ...(issueRepo(r)
      ? [
          {
            name: FIND_ISSUES,
            description: "Liste les issues ouvertes du dépôt GitHub de la session (numéro, titre, étiquettes, début de la description), les plus récentes d'abord.",
            inputSchema: { type: "object", properties: {}, additionalProperties: false },
          },
          {
            name: LINK_ISSUE,
            description:
              "Rattache la session à une issue ouverte du dépôt dont le contenu correspond clairement à ta tâche. Son propriétaire la voit sous le titre de la session et peut la détacher. Une seule issue : un nouvel appel remplace la précédente.",
            inputSchema: { type: "object", properties: { number: { type: "integer", description: "Le numéro de l'issue." } }, required: ["number"], additionalProperties: false },
          },
        ]
      : []),
  ];
}

/* ---------- artifacts it posts (previews.ts) ---------- */

/**
 * A session can't write a ```artifact block (only a bot's reply is read for one): it writes the page
 * to a file and posts it with publish_artifact, which makes the same artifact a bot's block would.
 */
const PUBLISH_ARTIFACT = "publish_artifact";

const artifactNote = [
  "# Agora artifacts",
  `When you are asked for an artifact (an Agora artifact, a page, a deck, a dashboard or a document to show or share in the conversation), write it as one HTML file and post it with mcp__${MCP_SERVER}__${PUBLISH_ARTIFACT}: it appears in the conversation as a card the members open, is kept as an artifact and can be shared by link. Don't serve it with a dev server or show it in the browser instead. To change it, edit the file and post it again with the same slug: it becomes the next version.`,
  ...ARTIFACT_PAGE_RULES,
  "- Embed images as `data:` URLs or link them over https: files next to the page are not published with it.",
].join("\n");

const artifactTool = {
  name: PUBLISH_ARTIFACT,
  description:
    "Posts an HTML file as an Agora artifact of this session's conversation: the members get its card in the conversation, open it, and can share it by link. Posting again with the same slug publishes a new version of the same artifact. Returns its version and share link.",
  inputSchema: {
    type: "object",
    properties: {
      path: { type: "string", description: "The HTML file, absolute or relative to your working directory. One self-contained file." },
      title: { type: "string", description: "The artifact's name, as shown on its card (\"Sales dashboard — Q3\")." },
      slug: { type: "string", description: "Short lowercase hyphenated id of the artifact (sales-dashboard-q3). Same slug: new version of the same artifact. Defaults to one drawn from the title." },
      message: { type: "string", description: "An optional short sentence shown with the card in the conversation." },
    },
    required: ["path", "title"],
    additionalProperties: false,
  },
};

async function artifactCall(s: Live, args: Json): Promise<string> {
  const path = typeof args.path === "string" ? args.path.trim() : "";
  const title = typeof args.title === "string" ? args.title.trim() : "";
  if (!path) throw new Error("path is required.");
  if (!title) throw new Error("title is required.");
  const file = isAbsolute(path) ? path : resolve(s.row.cwd, path);
  const html = await readFile(file, "utf8").catch(() => {
    throw new Error(`Cannot read ${file}.`);
  });
  const posted = await postArtifact({
    conversationId: s.row.conversationId,
    agentId: s.row.agentId,
    html,
    title,
    ...(typeof args.slug === "string" && { slug: args.slug }),
    ...(typeof args.message === "string" && { text: args.message }),
  });
  const version = posted.version ? `version ${posted.version}` : "posted";
  const link = posted.link ? ` Share link (${posted.shareMode === "private" ? "conversation members only until shared from the app" : `shared: ${posted.shareMode}`}): ${posted.link}` : "";
  return `Artifact "${title}" ${version} is in the conversation.${link}`;
}

/* ---------- Machines SSH it sets up (ssh.ts) ---------- */

const SSH_ADD = "ssh_add_host";
const SSH_TEST = "ssh_test_host";

const sshAddNote = [
  `Pour donner à Agora une nouvelle machine SSH (pour toi et tous les autres agents) : mcp__${MCP_SERVER}__${SSH_ADD} crée la machine et sa clé, et rend la commande qui installe la clé publique sur la machine ;`,
  `lance-la sur la machine avec l'accès que tu as déjà, ou donne-la à la personne, puis appelle mcp__${MCP_SERVER}__${SSH_TEST}. Dès que le test réussit, \`ssh <nom>\` marche dans ton shell. N'ajoute jamais une machine déjà listée.`,
].join(" ");

const sshTools = [
  {
    name: SSH_ADD,
    description:
      "Déclare une nouvelle machine SSH dans Agora, joignable par tous les agents et toutes les sessions une fois testée. Agora crée sa clé et rend la clé publique avec la commande qui l'installe dans ~/.ssh/authorized_keys. Ensuite : installe-la, puis ssh_test_host.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nom court que les agents utiliseront : minuscules, chiffres et tirets (ex. prod-web)." },
        host: { type: "string", description: "Nom d'hôte ou adresse IP, sans utilisateur ni port." },
        username: { type: "string", description: "Le compte sur la machine." },
        port: { type: "integer", description: "Port SSH (22 par défaut)." },
        description: { type: "string", description: "Ce qui tourne dessus et ce que les agents peuvent y faire, en une ou deux phrases." },
      },
      required: ["name", "host", "username"],
      additionalProperties: false,
    },
  },
  {
    name: SSH_TEST,
    description:
      "Se connecte à une machine avec la clé d'Agora. Le premier succès épingle son empreinte : la machine devient utilisable (ssh <nom> dans ton shell, et pour les autres agents). En cas d'échec, l'erreur dit quoi corriger.",
    inputSchema: {
      type: "object",
      properties: { host: { type: "string", description: "Le nom de la machine." } },
      required: ["host"],
      additionalProperties: false,
    },
  },
];

async function sshCall(s: Live, name: string, args: Json): Promise<string> {
  const r = s.row;
  const actor = { agentId: r.agentId, userId: r.requestedBy, conversationId: r.conversationId };
  if (name === SSH_ADD) return JSON.stringify(await addHostForAgent(actor, args), null, 2);
  const host = typeof args.host === "string" ? args.host.trim() : "";
  if (!host) throw new Error("host est requis.");
  const { result, host: row } = await testHostForAgent(actor, host);
  if (!result.ok) throw new Error(result.error);
  // The running process reaches it right away.
  if (row && s.ssh) await s.ssh.add(row);
  return `Connexion réussie, empreinte épinglée (${result.fingerprint}). \`ssh ${host} 'commande'\` marche maintenant dans ton shell.`;
}

async function issueCall(s: Live, name: string, args: Json): Promise<string> {
  const repo = issueRepo(s.row);
  if (!repo) throw new Error("Cette session ne travaille pas sur un dépôt GitHub.");
  if (name === FIND_ISSUES) {
    const issues = await gitOps.listIssues(repo);
    if (!issues.length) return "Aucune issue ouverte.";
    return issues.map((i) => `#${i.number} ${i.title}${i.labels.length ? ` [${i.labels.join(", ")}]` : ""}${i.body ? `\n  ${i.body}` : ""}`).join("\n");
  }
  const number = Number(args.number);
  if (!Number.isInteger(number) || number <= 0) throw new Error("number est requis.");
  const issue = await gitOps.getIssue(repo, number);
  if (!issue) throw new Error(`L'issue #${number} n'existe pas dans ${repo}.`);
  s.row.issue = issue;
  touch(s, [], true);
  await save(s);
  return `Session rattachée à #${issue.number} (« ${issue.title} »). Écris « Closes #${issue.number} » dans la description de ta pull request.`;
}

function mcpReply(s: Live, requestId: string, message: Json) {
  write(s, { type: "control_response", response: { subtype: "success", request_id: requestId, response: { mcp_response: message } } });
}

function onMcpMessage(s: Live, requestId: string, msg: Json) {
  const reply = (body: Json) => mcpReply(s, requestId, { jsonrpc: "2.0", id: msg.id ?? null, ...body });
  const toolError = (text: string) => reply({ result: { content: [{ type: "text", text }], isError: true } });
  switch (msg.method) {
    case "initialize":
      return reply({ result: { protocolVersion: msg.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: MCP_SERVER, version: "1" } } });
    case "tools/list":
      return reply({ result: { tools: agoraTools(s) } });
    case "tools/call": {
      if (VAULT_TOOL_NAMES.includes(msg.params?.name)) {
        void vaultCall(s, msg.params.name, msg.params?.arguments ?? {}).then(
          (text) => reply({ result: { content: [{ type: "text", text }] } }),
          (err) => toolError(err instanceof Error ? err.message : String(err)),
        );
        return;
      }
      if (msg.params?.name === SSH_ADD || msg.params?.name === SSH_TEST) {
        void sshCall(s, msg.params.name, msg.params?.arguments ?? {}).then(
          (text) => reply({ result: { content: [{ type: "text", text }] } }),
          (err) => toolError(err instanceof Error ? err.message : String(err)),
        );
        return;
      }
      if (msg.params?.name === PUBLISH_ARTIFACT) {
        void artifactCall(s, msg.params?.arguments ?? {}).then(
          (text) => reply({ result: { content: [{ type: "text", text }] } }),
          (err) => toolError(err instanceof Error ? err.message : String(err)),
        );
        return;
      }
      if (msg.params?.name === FIND_ISSUES || msg.params?.name === LINK_ISSUE) {
        void issueCall(s, msg.params.name, msg.params?.arguments ?? {}).then(
          (text) => reply({ result: { content: [{ type: "text", text }] } }),
          (err) => toolError(err instanceof Error ? err.message : String(err)),
        );
        return;
      }
      if (msg.params?.name !== ASK || !s.bot) return toolError(`Unknown tool: ${String(msg.params?.name)}`);
      const args = msg.params?.arguments ?? {};
      const text = String(args.question ?? "").trim();
      if (!text) return toolError("question is required");
      const context = String(args.context ?? "").trim();
      const options = (Array.isArray(args.options) ? args.options : [])
        .filter((o: Json) => o && typeof o.label === "string" && o.label.trim())
        .slice(0, OPTIONS_MAX)
        .map((o: Json) => ({
          label: clipLine(String(o.label).trim(), OPTION_MAX),
          ...(typeof o.description === "string" && o.description.trim() && { description: clipLine(o.description.trim(), OPTION_MAX) }),
        }));
      if (s.question) return toolError("Une question attend déjà sa réponse : une à la fois.");
      const question: PendingQuestion = {
        requestId,
        rpcId: msg.id ?? null,
        text: clip(text, QUESTION_MAX),
        ...(context && { context: clip(context, QUESTION_MAX) }),
        // A single option is no choice: the question stays open.
        options: options.length >= OPTIONS_MIN ? options : [],
        askedAt: new Date(),
        timer: setTimeout(() => {
          if (s.question !== question) return;
          const fallback = question.options[0] ? `Continue avec la première option (« ${question.options[0].label} »)` : "Continue avec ton meilleur jugement";
          answerQuestion(s, `${s.bot} n'a pas répondu dans les ${QUESTION_MS / 60_000} minutes. ${fallback}, et dis dans ta réponse ce que tu as supposé.`);
        }, QUESTION_MS),
      };
      s.question = question;
      touch(s, [], true);
      milestone(s, "question");
      return;
    }
    default:
      // A notification (notifications/initialized…) is acknowledged with an empty result.
      return msg.id === undefined ? reply({ result: {} }) : reply({ error: { code: -32601, message: `Method not found: ${String(msg.method)}` } });
  }
}

/** Its question answered: the text is the ask_bot call's result. */
function answerQuestion(s: Live, text: string) {
  const q = s.question;
  if (!q) return;
  dropQuestion(s);
  mcpReply(s, q.requestId, { jsonrpc: "2.0", id: q.rpcId, result: { content: [{ type: "text", text }] } });
  touch(s, [], true);
}

function dropQuestion(s: Live) {
  if (s.question) clearTimeout(s.question.timer);
  s.question = null;
}

/** Request ids of the initialize request sent to each process. */
const INITIALIZE = "agora-initialize-";

/** Commands of Claude Code's own offered besides the project's skills and commands: the ones that work without its terminal. */
const BUILTIN_COMMANDS = new Set<string>(BUILTINS);

/** Request ids of the connectors' status asked of a process (checkConnectors). */
const MCP_STATUS = "agora-mcp-status-";

/**
 * Claude Code never reconnects an MCP server on its own: one that failed (its first start, or it
 * stopped) stays without tools for the whole life of a warm process. Its connectors' status is
 * asked after each run and before an instruction to a warm process; the failed ones reconnect.
 */
function checkConnectors(s: Live) {
  if (s.proc) write(s, { type: "control_request", request_id: `${MCP_STATUS}${crypto.randomUUID()}`, request: { subtype: "mcp_status" } });
}

/** The failed ones among the servers of an mcp_status answer, to reconnect. */
export function failedConnectors(response: Json | undefined): string[] {
  const servers: Json[] = Array.isArray(response?.mcpServers) ? response.mcpServers : [];
  return servers.filter((m) => m?.status === "failed" && typeof m.name === "string" && m.name !== MCP_SERVER).map((m) => String(m.name));
}

/** Claude Code's answer to a control request: its commands and skills after initialize, its connectors' status. */
function onControlResponse(s: Live, ev: Json) {
  const res = ev.response ?? {};
  if (res.subtype === "success" && String(res.request_id ?? "").startsWith(MCP_STATUS)) {
    for (const name of failedConnectors(res.response)) {
      console.error(`code session ${s.row.id}: connector ${name} failed, reconnecting`);
      write(s, { type: "control_request", request_id: crypto.randomUUID(), request: { subtype: "mcp_reconnect", serverName: name } });
    }
    return;
  }
  if (res.subtype !== "success" || !String(res.request_id ?? "").startsWith(INITIALIZE)) return;
  const commands: Json[] = Array.isArray(res.response?.commands) ? res.response.commands : [];
  const known = new Map(s.row.commands.map((c) => [c.name, c]));
  s.row.commands = commands
    .filter((c) => typeof c?.name === "string" && !c.name.startsWith("_") && (!c.builtin || BUILTIN_COMMANDS.has(c.name)))
    .map(
      (c): CodeCommand => ({
        name: String(c.name),
        description: clipLine(String(c.description ?? ""), 300),
        ...(c.argumentHint && { argumentHint: String(c.argumentHint) }),
        // Told by the init event, once the first instruction is read.
        skill: known.get(String(c.name))?.skill ?? false,
      }),
    );
  touch(s, [], true);
}
