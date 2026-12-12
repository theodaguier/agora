/**
 * Claude Code sessions: a `claude` agent a bot (or its owner) starts on the
 * server, which everyone in the conversation can watch step by step, and the
 * owner can talk to, approve or stop (apps/api/src/code-sessions.ts).
 */

import { connectorName } from "./model-names";

/**
 * running: working; waiting: an action is waiting for approval, or its question to its bot for an answer; idle: it answered, and waits for the
 * next instruction; done: its pull request is merged, the task is over (never stored: an idle session
 * whose PR is merged); stopped: interrupted by someone; failed: the CLI ended on an error.
 */
export type CodeSessionStatus = "running" | "waiting" | "idle" | "done" | "stopped" | "failed";

export type CodeToolStatus = "running" | "done" | "error" | "denied";

/** A subagent Claude Code started: running, or how it ended; its actions so far and the latest one. */
export type CodeSubagent = { state: "running" | "done" | "error" | "stopped"; tools?: number; last?: string; summary?: string };

export type CodeStep =
  /** What Claude Code writes between its actions (streamed). */
  | { id: string; kind: "text"; text: string; parentId?: string }
  | {
      id: string;
      kind: "tool";
      /** Claude Code's tool name: Bash, Edit, Read, Task… */
      name: string;
      /** One line: the command, the file, the pattern… */
      title: string;
      /** The detail of the call: full command, diff, file content, todo list… (truncated). */
      input?: string;
      /** What the tool returned (truncated). */
      output?: string;
      status: CodeToolStatus;
      /** A subagent's step: the Task/Agent call it belongs to. */
      parentId?: string;
      /** A Task/Agent call: where its subagent stands (it may run on in the background after the call returned). */
      agent?: CodeSubagent;
    }
  /** An instruction sent to the session: the initial task, then each follow-up; `by` is the sender's name, `files` the ones it joined. */
  | { id: string; kind: "user"; text: string; by: string | null; files?: CodeFile[] }
  /**
   * stopped: by its owner; restart: the server restarted during a run, which stopped there; resumed: it
   * restarted during a run, which picked up where it was on its own; error: the CLI failed (`text`).
   */
  | { id: string; kind: "notice"; code: "stopped" | "restart" | "resumed" | "error"; text?: string }
  /** A git or GitHub action Agora ran for the session (clone, or the owner's from the panel); `text`: its outcome in one line. */
  | { id: string; kind: "git"; action: CodeGitAction; ok: boolean; text: string; by: string | null; detail?: string };

/**
 * What the session and the people or the bot driving it said to each other, in order: each
 * instruction, its questions to its bot (ask_bot), and the answer that followed each question.
 * Its own work (text, tools, git) is left out: that is its log.
 */
export type CodeExchange = { id: string; kind: "instruction" | "question" | "answer"; by: string | null; text: string };

export function codeExchanges(steps: CodeStep[]): CodeExchange[] {
  const out: CodeExchange[] = [];
  for (const step of steps) {
    if (step.kind === "tool" && step.name === "mcp__agora__ask_bot" && !step.parentId) {
      out.push({ id: step.id, kind: "question", by: null, text: step.input || step.title });
    } else if (step.kind === "user") {
      out.push({ id: step.id, kind: out.at(-1)?.kind === "question" ? "answer" : "instruction", by: step.by, text: codeInstructionText(step) });
    }
  }
  return out;
}

/** A file joined to an instruction: an attachment of the conversation (served by /api/attachments/:id), copied where Claude Code reads it. */
export type CodeFile = { id: string; name: string; mime: string; size: number };

/** An instruction's text, or the names of its files when it was sent without one. */
export const codeInstructionText = (step: { text: string; files?: CodeFile[] }) => step.text || (step.files ?? []).map((f) => f.name).join(", ");

/** clone: the session's worktree prepared (the repository's clone fetched, the project's credentials written); worktree: its worktree deleted. */
export type CodeGitAction = "clone" | "commit" | "push" | "pr" | "merge" | "pull" | "worktree";

/**
 * A session started on a GitHub repository works in a git worktree of its own, from the clone the
 * repository's sessions share. Once it is done, its owner deletes the worktree: the branch stays in
 * the clone, and a new instruction checks it out again in a fresh worktree.
 */
/** A machine a code session runs on, or can be started on. */
export type CodeSessionMachine = {
  id: string;
  name: string;
};

/** A machine a new session can be started on: the engines it has, and whether it is the default one. */
export type CodeMachineChoice = CodeSessionMachine & {
  engines: CodeEngine[];
  default: boolean;
  ready: boolean;
  /** The person's own Mac, through their desktop app (« Mon Mac »). */
  device: boolean;
};

export type CodeWorktree = {
  /** The branch it works on (the one checked out when it was deleted). */
  branch: string;
  /** Deleted, when. */
  removedAt: string | null;
  /** The clone it is a worktree of, on the server: the repository's own, or a project directory an earlier session cloned it into. */
  clone?: string;
  /** Made by an Orca (its machine's, or the server's): Orca removes it, and shows it with its card. */
  orca?: boolean;
};

/** One CI check of a pull request's head commit (a GitHub check run or a commit status). */
export type CodeCheck = {
  name: string;
  /** success | failure (failed, timed out, cancelled, action required) | pending (queued, running) | skipped (skipped, neutral). */
  state: "success" | "failure" | "pending" | "skipped";
  url: string | null;
};

/** The CI of a pull request's head commit, summed up. */
export type CodeChecks = {
  /** failure if any failed, else pending if any runs, else success; none without any check. */
  state: "success" | "failure" | "pending" | "none";
  passed: number;
  failed: number;
  pending: number;
  checks: CodeCheck[];
};

export type CodeMergeMethod = "squash" | "merge" | "rebase";

/** A pull request of the session's branch on GitHub. */
export type CodePullRequest = {
  number: number;
  url: string;
  title: string;
  state: "open" | "closed" | "merged";
  draft: boolean;
  base: string;
  /** Read when the pull request is open (absent on older rows): what merging depends on. */
  head?: string;
  additions?: number;
  deletions?: number;
  changedFiles?: number;
  /** approved | changes_requested | review_required | none (no review asked). */
  review?: "approved" | "changes_requested" | "review_required" | "none";
  /** GitHub's answer: true, false (conflicts, blocked by rules), or null while it computes. */
  mergeable?: boolean | null;
  /** Why it can't be merged yet, in GitHub's words (dirty, blocked, behind, unstable…). */
  mergeableState?: string;
  checks?: CodeChecks;
  /** Merge methods the repository allows. */
  methods?: CodeMergeMethod[];
};

/** A pull request read on its own (GET /api/github/pulls/:owner/:repo/:number): a link pasted in a conversation. */
export type GitHubPullRequest = CodePullRequest & {
  /** owner/name on GitHub. */
  repo: string;
  /** The viewer may merge it (admins, and the people who can use code sessions). */
  canMerge: boolean;
};

export type GitHubMergeRequestStatus = "pending" | "approved" | "denied" | "expired" | "failed";

/** A bot asking to merge a pull request, shown as a card in the conversation (event github.merge). */
export type GitHubMergeRequestDto = {
  id: string;
  /** approved: merged. failed: approved, but GitHub refused the merge (`error`). */
  status: GitHubMergeRequestStatus;
  repo: string;
  number: number;
  /** The pull request's title when the bot asked. */
  title: string;
  url: string;
  method: CodeMergeMethod;
  agentId: string;
  agentName: string;
  /** The code session whose pull request it is, when the bot named one. */
  sessionId: string | null;
  reason: string;
  /** The person who started the turn: the only one who can answer. */
  requestedBy: string | null;
  error: string | null;
  createdAt: string;
  decidedAt: string | null;
};

/** Where the session's working directory stands, when it is a GitHub clone (read after each run and action). */
export type CodeGit = {
  /** owner/name on GitHub (null: another remote, or none). */
  repo: string | null;
  branch: string | null;
  /** The repository's default branch, target of the pull requests. */
  base: string | null;
  /** Files changed and not committed. */
  changes: number;
  /** Those files (the first 200), with their lines added and removed. */
  files?: CodeGitFile[];
  /** Commits not pushed (all of them when the branch was never pushed). */
  ahead: number;
  /** Commits of the pushed branch not pulled yet. */
  behind: number;
  /** The branch exists on GitHub. */
  pushed: boolean;
  lastCommit: { sha: string; subject: string } | null;
  pr: CodePullRequest | null;
  /** Agora has a GitHub token: pushing, pull requests and merging are possible. */
  github: boolean;
};

/** A file changed and not committed; lines are null for a binary. */
export type CodeGitFile = { path: string; state: "added" | "modified" | "deleted" | "renamed"; added: number | null; removed: number | null };

/**
 * Claude Code's permission mode, as in its terminal (shift+tab): default asks before each edit or
 * command, acceptEdits lets the edits through, plan only reads and writes a plan to approve,
 * bypassPermissions acts on its own (the sessions' default).
 */
export type CodePermissionMode = "default" | "acceptEdits" | "plan" | "bypassPermissions";

export const CODE_PERMISSION_MODES: CodePermissionMode[] = ["bypassPermissions", "acceptEdits", "default", "plan"];

/**
 * The agent CLI a session runs: Claude Code (stream-json control protocol: approvals, questions, live
 * messages, slash commands), or Codex / Cursor headless (one process per instruction, resumed by their
 * own thread id; no approvals: they act on their own, or only read and plan).
 */
export type CodeEngine = "claude" | "codex" | "cursor";

export const CODE_ENGINES: CodeEngine[] = ["claude", "codex", "cursor"];

export const CODE_ENGINE_NAMES: Record<CodeEngine, string> = { claude: "Claude Code", codex: "Codex", cursor: "Cursor" };

/** The modes an engine understands: the headless ones act on their own, or plan without touching anything. */
export const codeEngineModes = (engine: CodeEngine): CodePermissionMode[] => (engine === "claude" ? CODE_PERMISSION_MODES : ["bypassPermissions", "plan"]);

/** An engine a new session can run on: installed on the server, and its owner is the person asking. */
export type CodeEngineInfo = { id: CodeEngine; name: string };

/** A question Claude Code asks with its AskUserQuestion tool; "Other" (a free answer) is always possible. */
export type CodeQuestion = {
  question: string;
  /** Its short label (a chip in Claude Code). */
  header: string;
  options: { label: string; description?: string }[];
  multiSelect: boolean;
};

/**
 * What Claude Code waits for from the owner.
 * tool: an action to allow (default and acceptEdits modes, or a tool it asks about);
 * question: its questions to answer (AskUserQuestion), `answers` keyed by question;
 * plan: its plan to approve (ExitPlanMode), or to send back with what to change.
 */
export type CodeApproval = {
  id: string;
  /** Missing: tool (sessions saved before questions and plans). */
  kind?: "tool" | "question" | "plan";
  tool: string;
  title: string;
  detail?: string;
  /** "session": allowed for the rest of this session, as Claude Code suggests it. A question can only be answered or dismissed ("deny"). */
  choices: ("once" | "session" | "deny")[];
  questions?: CodeQuestion[];
  /** The plan, in Markdown. */
  plan?: string;
};

/**
 * Its question to the bot that started it (ask_bot), waiting for an answer: the bot's claude_code_send
 * answers it, or the owner's next message from the panel.
 */
export type CodeBotQuestion = {
  /** The bot's name. */
  bot: string;
  /** The question itself, in a sentence. */
  text: string;
  /** What to know to decide, in Markdown. */
  context?: string;
  /** The answers it sees; the first is what it does without an answer. */
  options?: { label: string; description?: string }[];
  askedAt: string;
};

/** The owner's answer to an approval: `answers` for a question, `feedback` when a plan goes back to planning. */
export type CodeApprovalAnswer = {
  choice: CodeApproval["choices"][number];
  answers?: Record<string, string>;
  feedback?: string;
};

/** The next mode, as Shift+Tab cycles them in Claude Code's terminal (among the engine's own). */
export const nextCodeMode = (mode: CodePermissionMode, engine: CodeEngine = "claude") => {
  const modes = codeEngineModes(engine);
  return modes[(modes.indexOf(mode) + 1) % modes.length]!;
};

/** A session's status in words (the codeSessions messages): what it waits for, when it waits. */
export function codeStatusText(
  t: { waitingQuestion: string; waitingPlan: string; states: Record<CodeSessionState, string> },
  session: { status: CodeSessionStatus; approval: CodeApproval | null; question?: CodeBotQuestion | null; git?: CodeGit | null },
) {
  if (session.question) return t.waitingQuestion;
  if (session.status === "waiting" && session.approval?.kind === "question") return t.waitingQuestion;
  if (session.status === "waiting" && session.approval?.kind === "plan") return t.waitingPlan;
  return t.states[codeSessionState(session)];
}

/** What it waits for, in one line: the action and its target, or the question, or the plan's title. */
export const codeApprovalLine = (a: CodeApproval) => a.title;

/** Its line under its title: what it waits for, or what it is doing while it works. */
export function codeDetailLine(session: { status: CodeSessionStatus; approval: CodeApproval | null; question?: CodeBotQuestion | null; activity: string | null }) {
  if (session.approval) return codeApprovalLine(session.approval);
  if (session.question) return session.question.text.split("\n", 1)[0]!;
  return session.status === "running" || session.status === "waiting" ? session.activity : null;
}

/** The value of "Other" among a question's picked options: the owner's own words. */
export const OTHER_ANSWER = "\u0000other";

/** One question's answer: the options picked, joined, and the owner's own words when "Other" is picked. */
export function questionAnswer(picked: string[], other: string) {
  const own = picked.includes(OTHER_ANSWER) ? other.trim() : "";
  return [...picked.filter((p) => p !== OTHER_ANSWER), ...(own ? [own] : [])].join(", ");
}

/** An item of Claude Code's task list (TodoWrite, or TaskCreate/TaskUpdate). */
export type CodeTodo = {
  id: string;
  content: string;
  /** What it says while doing it ("Running the tests"). */
  activeForm?: string;
  status: "pending" | "in_progress" | "completed";
};

/** A slash command the session knows: a skill (project's, or bundled with Claude Code) or a command. */
export type CodeCommand = {
  name: string;
  description: string;
  argumentHint?: string;
  skill: boolean;
};

/** The subscription is close to (warning) or at (rejected) one of its usage limits. */
export type CodeLimit = {
  status: "warning" | "rejected";
  /** Claude Code's window name: five_hour, seven_day… */
  window: string;
  /** 0 to 1. */
  utilization?: number;
  resetsAt?: string;
};

/** A Claude account Claude Code can run on (Settings › Models): the server's login (id null) or one added. */
/** A GitHub repository a new session can work in (the instance's token reaches it). */
export type CodeRepo = { repo: string; private: boolean; pushedAt: string | null };

export type CodeAccount = { id: string | null; email: string | null; plan?: string | null };

/** What a session consumed, all runs together (Claude Code's own count; cost: its API-price estimate). */
export type CodeUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  /** Runs: one per instruction answered. */
  runs: number;
  /** Model calls. */
  turns: number;
  durationMs: number;
};

/**
 * How much a session matters to its owner, as in Linear: Urgent first, Low for the ones set aside to focus
 * on others, None until it is given one. Its key is the shortcut that sets it.
 */
export type CodePriority = "urgent" | "high" | "medium" | "low" | "none";

export const CODE_PRIORITIES: CodePriority[] = ["urgent", "high", "medium", "low", "none"];

export const CODE_PRIORITY_KEYS: Record<CodePriority, string> = { urgent: "1", high: "2", medium: "3", low: "4", none: "0" };

/** The GitHub issue of its repository a session works on: it links it itself when its task matches one, and its owner can detach it. */
export type CodeIssue = { number: number; title: string; url: string; state: "open" | "closed" };

/**
 * A session's state as the lists show it: its status, with the end of a run split by what came of it.
 * waiting: it waits for an approval or an answer; idle: it waits for an instruction, without a pull request;
 * finished: it answered and its pull request is open (or closed unmerged); merged: its pull request is merged.
 */
export type CodeSessionState = "waiting" | "running" | "idle" | "parked" | "finished" | "merged" | "stopped" | "failed";

/** The order of the groups by state: what needs you first, then what works, then what is over. */
export const CODE_STATES: CodeSessionState[] = ["waiting", "running", "idle", "parked", "finished", "merged", "stopped", "failed"];

export function codeSessionState(s: { status: CodeSessionStatus; question?: CodeBotQuestion | null; git?: CodeGit | null; parked?: boolean }): CodeSessionState {
  if (s.question || s.status === "waiting") return "waiting";
  // Set aside by its owner, as Linear's backlog: out of the active ones until it gets an instruction.
  if (s.parked && s.status !== "running") return "parked";
  if (s.status === "done") return "merged";
  if (s.status === "idle") return s.git?.pr ? "finished" : "idle";
  return s.status;
}

/** Actives: still to follow (working, waiting); De côté: set aside by its owner; Finies: over (finished, merged, stopped, failed). */
export type CodeSessionView = "active" | "parked" | "finished" | "all";

const ACTIVE_STATES = new Set<CodeSessionState>(["waiting", "running", "idle"]);

export const inCodeSessionView = (state: CodeSessionState, view: CodeSessionView) =>
  view === "all" ||
  (view === "active" && ACTIVE_STATES.has(state)) ||
  (view === "parked" && state === "parked") ||
  (view === "finished" && !ACTIVE_STATES.has(state) && state !== "parked");

export type CodeSessionGrouping = "state" | "priority" | "project";
export type CodeSessionOrdering = "priority" | "updated" | "created";

/** Its project: the GitHub repository it works in ("" without one). */
export const codeSessionProject = (s: { repo: string | null; git?: CodeGit | null }) => s.repo ?? s.git?.repo ?? "";

type Groupable = Pick<CodeSession, "status" | "question" | "git" | "repo" | "priority" | "parked" | "updatedAt" | "createdAt">;

/**
 * A list of sessions in groups, as Linear shows issues: by state, priority or project, each group sorted
 * by `order` then by the last activity. Empty groups are left out; stopped and failed ones only on demand.
 */
export function groupCodeSessions<T extends Groupable>(
  sessions: T[],
  opts: { group: CodeSessionGrouping; order: CodeSessionOrdering; view: CodeSessionView; showStopped: boolean },
): { key: string; sessions: T[] }[] {
  const rank = (p: CodePriority) => CODE_PRIORITIES.indexOf(p);
  const shown = sessions.filter((s) => {
    const state = codeSessionState(s);
    return inCodeSessionView(state, opts.view) && (opts.showStopped || (state !== "stopped" && state !== "failed"));
  });
  const sorted = [...shown].sort(
    (a, b) =>
      (opts.order === "priority" ? rank(a.priority) - rank(b.priority) : 0) ||
      (opts.order === "created" ? b.createdAt.localeCompare(a.createdAt) : 0) ||
      b.updatedAt.localeCompare(a.updatedAt),
  );
  const keyOf = (s: T) => (opts.group === "state" ? codeSessionState(s) : opts.group === "priority" ? s.priority : codeSessionProject(s));
  const keys =
    opts.group === "state" ? CODE_STATES : opts.group === "priority" ? CODE_PRIORITIES : [...new Set(sorted.map(keyOf))].sort((a, b) => (a ? (b ? a.localeCompare(b) : -1) : 1));
  return keys.map((key) => ({ key, sessions: sorted.filter((s) => keyOf(s) === key) })).filter((g) => g.sessions.length);
}

/** Workspace tabs: the most pressing first, so the ones you focus on stay readable. */
export const byCodePriority = <T extends { priority: CodePriority }>(list: T[]) =>
  [...list].sort((a, b) => CODE_PRIORITIES.indexOf(a.priority) - CODE_PRIORITIES.indexOf(b.priority));

/** A message waiting for the session's run to end; `files`: how many are joined. */
export type CodeQueuedMessage = { id: string; text: string; by: string | null; files: number };

export type CodeSession = {
  id: string;
  conversationId: string;
  /** The agent CLI it runs on. */
  engine: CodeEngine;
  /** The bot that started it (null: started by its owner). */
  agentId: string | null;
  /** Owner of the subscription: the only one who can drive the session. */
  requestedBy: string | null;
  title: string;
  status: CodeSessionStatus;
  priority: CodePriority;
  /** Set aside by its owner (« Mettre de côté »): out of the active ones until its next instruction. */
  parked: boolean;
  /** The GitHub issue it works on, once linked. */
  issue: CodeIssue | null;
  /** Working directory, on the server or on its machine. */
  cwd: string;
  /** The machine it runs on (Settings › Machines); null: the server. */
  machine: CodeSessionMachine | null;
  /** GitHub repository (owner/name) it was cloned from, when started on one. */
  repo: string | null;
  /** State of its clone (null: not a git repository, or not read yet); as it was last read, once its worktree is deleted. */
  git: CodeGit | null;
  /** Its worktree (null: a directory of its own, started without a repository or before worktrees). */
  worktree: CodeWorktree | null;
  model: string | null;
  /** Reasoning effort of its runs (null: the engine's default for the model). */
  effort: string | null;
  /** Its runs use the engine's fast mode. */
  fast: boolean;
  /** Its permission mode, for the next run and the one under way. */
  mode: CodePermissionMode;
  /** Claude Code's task list, as it last wrote it. */
  todos: CodeTodo[];
  /** The slash commands and skills it offers (read at each run's start; empty before the first). */
  commands: CodeCommand[];
  /** The Claude account (profile) its last run used: id null for the server's own login. */
  account: CodeAccount | null;
  /** What it is doing right now, in one line (Claude Code's own summary, or the running tool). */
  activity: string | null;
  /** Its owner's messages written while it works, waiting for the end of the run (they go then, in order). */
  queued?: CodeQueuedMessage[];
  /** Subscription usage warning, as Claude Code reports it. */
  limit: CodeLimit | null;
  approval: CodeApproval | null;
  /** Its question to its bot, waiting for an answer (status waiting meanwhile). */
  question: CodeBotQuestion | null;
  /** Last answer, once idle. */
  result: string | null;
  usage: CodeUsage | null;
  stepCount: number;
  /** The last instruction it was given, cut short, and its sender's name: what it is working on, and who asked. */
  instruction: { by: string | null; text: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type CodeSessionDetail = CodeSession & { steps: CodeStep[] };

/**
 * A session a bot started during its reply, kept with the reply: its card goes where the bot
 * was in its text when it started it (`after`: the end of the text written until then).
 */
export type CodeSessionRef = { id: string; title: string; after: string };

export type ReplyPart = { kind: "text"; text: string } | { kind: "code"; session: CodeSessionRef };

/**
 * A bot's reply cut where it started its Claude Code sessions: each card goes right after the text
 * the bot had written then. A session whose mark is not found (the text was reworded, or the mark
 * falls in a code block) goes before the text.
 */
export function placeCodeSessions(text: string, sessions: CodeSessionRef[] = []): ReplyPart[] {
  const before: ReplyPart[] = [];
  const parts: ReplyPart[] = [];
  let cursor = 0;
  for (const session of sessions) {
    const mark = session.after.trim();
    const at = mark ? text.indexOf(mark, cursor) : -1;
    const end = at + mark.length;
    // Inside a ``` block: cutting there would break its rendering.
    if (at < 0 || (text.slice(0, end).match(/```/g)?.length ?? 0) % 2 === 1) {
      before.push({ kind: "code", session });
      continue;
    }
    const chunk = text.slice(cursor, end).trim();
    if (chunk) parts.push({ kind: "text", text: chunk });
    parts.push({ kind: "code", session });
    cursor = end;
  }
  const rest = text.slice(cursor).trim();
  if (rest) parts.push({ kind: "text", text: rest });
  return [...before, ...parts];
}

export const CODE_MERGE_METHODS: CodeMergeMethod[] = ["squash", "merge", "rebase"];

/** A pull request's state as it reads: an open one may be a draft. */
export type PullRequestState = "open" | "draft" | "merged" | "closed";
export const pullRequestState = (pr: CodePullRequest): PullRequestState => (pr.state === "open" && pr.draft ? "draft" : pr.state);

/** The merge methods its repository allows (all three when GitHub didn't say). */
export const mergeMethods = (pr: CodePullRequest): CodeMergeMethod[] => (pr.methods?.length ? pr.methods : CODE_MERGE_METHODS);

/** Squash when the repository allows it, as GitHub suggests; else its first allowed method. */
export const defaultMergeMethod = (pr: CodePullRequest): CodeMergeMethod => {
  const methods = mergeMethods(pr);
  return methods.includes("squash") ? "squash" : methods[0]!;
};

/** Why merging is not possible right now (a key of `pullRequests.blocked`), or null. Failing CI does not block: it asks before. */
export type MergeBlock = "draft" | "dirty" | "blocked" | "behind" | "computing" | "other";
export function mergeBlock(pr: CodePullRequest): MergeBlock | null {
  if (pr.draft) return "draft";
  if (pr.mergeable === false) {
    const s = pr.mergeableState;
    return s === "dirty" || s === "blocked" || s === "behind" ? s : "other";
  }
  if (pr.mergeable === null) return "computing";
  return null;
}

/**
 * The GitHub pull requests a text links to, once each, in order (three at most): shown as cards under
 * the message. Looped with `exec`, not `matchAll`, which Hermes (the phone's engine) can't be trusted with.
 */
export function pullRequestLinks(text: string): { repo: string; number: number }[] {
  const re = /https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/gi;
  const seen = new Set<string>();
  const out: { repo: string; number: number }[] = [];
  for (let m = re.exec(text); m && out.length < 3; m = re.exec(text)) {
    const repo = `${m[1]}/${m[2]}`;
    const number = Number(m[3]);
    const key = `${repo.toLowerCase()}#${number}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ repo, number });
  }
  return out;
}

/**
 * What a tool call counts as in a session's work, told in plain language (« 6 lectures, 4 commandes »):
 * reads, commands, files changed, Figma's changes, images and captures, another connector's actions.
 * Null: bookkeeping (its tasks, a tool search, its questions), not counted; subagents have their own block.
 */
export type CodeWorkKind = "read" | "command" | "edit" | "figmaEdit" | "figmaUpload" | "figmaCapture" | "mcp";

const READ_TOOLS = new Set(["Read", "Grep", "Glob", "BashOutput", "WebFetch", "WebSearch"]);
const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);

export function codeWorkKind(tool: string): { kind: CodeWorkKind; server?: string } | null {
  if (READ_TOOLS.has(tool)) return { kind: "read" };
  if (tool === "Bash") return { kind: "command" };
  if (EDIT_TOOLS.has(tool)) return { kind: "edit" };
  const m = /^mcp__(.+?)__(.+)$/.exec(tool);
  // Agora's own (its question to its bot, its issue): said elsewhere in the session.
  if (!m || /^agora$/i.test(m[1]!)) return null;
  if (/figma/i.test(m[1]!)) {
    if (m[2] === "use_figma") return { kind: "figmaEdit" };
    if (m[2] === "upload_assets") return { kind: "figmaUpload" };
    if (m[2] === "get_screenshot") return { kind: "figmaCapture" };
    return { kind: "mcp", server: "Figma" };
  }
  return { kind: "mcp", server: connectorName(m[1]!) };
}

/** A tool call's input, when it is JSON (the connectors' calls): null when absent, cut or not JSON. */
export function codeToolInput(step: { input?: string }): Record<string, unknown> | null {
  if (!step.input) return null;
  try {
    const value: unknown = JSON.parse(step.input);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The images a Figma upload sends: its list of assets when its input says, else one. */
export function figmaUploadCount(step: { input?: string }): number {
  const input = codeToolInput(step);
  const list = input && Object.values(input).find((v) => Array.isArray(v));
  return Array.isArray(list) && list.length ? list.length : 1;
}

export type CodeWorkCounts = {
  read: number;
  command: number;
  /** Distinct files changed. */
  edit: number;
  figmaEdit: number;
  figmaUpload: number;
  figmaCapture: number;
  /** Other connectors' actions, by connector name. */
  mcp: Record<string, number>;
};

/** The work of these steps (their tool calls), counted by kind. */
export function codeWorkCounts(steps: CodeStep[]): CodeWorkCounts {
  const counts: CodeWorkCounts = { read: 0, command: 0, edit: 0, figmaEdit: 0, figmaUpload: 0, figmaCapture: 0, mcp: {} };
  const files = new Set<string>();
  for (const step of steps) {
    if (step.kind !== "tool") continue;
    const work = codeWorkKind(step.name);
    if (!work) continue;
    if (work.kind === "edit") files.add(step.title);
    else if (work.kind === "mcp") counts.mcp[work.server!] = (counts.mcp[work.server!] ?? 0) + 1;
    else if (work.kind === "figmaUpload") counts.figmaUpload += figmaUploadCount(step);
    else counts[work.kind] += 1;
  }
  counts.edit = files.size;
  return counts;
}

type WorkLabels = {
  reads: (n: number) => string;
  commands: (n: number) => string;
  files: (n: number) => string;
  figmaEdits: (n: number) => string;
  figmaUploads: (n: number) => string;
  figmaCaptures: (n: number) => string;
  actionsOf: (n: number, server: string) => string;
};

/**
 * The work in one line, the largest first: « 6 lectures, 4 commandes ». `figmaTogether`: Figma's
 * changes, images and captures as « N actions Figma » (a whole session's total). Empty: nothing counted.
 */
export function codeWorkSummary(c: CodeWorkCounts, t: WorkLabels, figmaTogether = false): string {
  const mcp = { ...c.mcp };
  const parts: [number, string][] = [
    [c.read, t.reads(c.read)],
    [c.command, t.commands(c.command)],
    [c.edit, t.files(c.edit)],
  ];
  if (figmaTogether) mcp.Figma = (mcp.Figma ?? 0) + c.figmaEdit + c.figmaUpload + c.figmaCapture;
  else parts.push([c.figmaEdit, t.figmaEdits(c.figmaEdit)], [c.figmaUpload, t.figmaUploads(c.figmaUpload)], [c.figmaCapture, t.figmaCaptures(c.figmaCapture)]);
  for (const [server, n] of Object.entries(mcp)) parts.push([n, t.actionsOf(n, server)]);
  return parts
    .filter(([n]) => n > 0)
    .sort((a, b) => b[0] - a[0])
    .map(([, label]) => label)
    .join(", ");
}
