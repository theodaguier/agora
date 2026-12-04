import { and, desc, eq, inArray, lt, ne, sql } from "drizzle-orm";
import { bumpAgentRevision, companyMemory, hermesSessionId, turnContext } from "./company";
import { orgContext, userLocale } from "./org";
import { defineMessages, orgLocale, tr } from "./i18n";
import { readMediaTags, renderEvent, withoutMediaTags } from "@agora/core";
import { db, schema } from "./db";
import { publishToAll, publishToConversation } from "./events";
import { excerpt, findHandoffs, formatGroupContext, isNoReply, MAX_RELAYS, newChain, NO_REPLY, withQuote, type Chain, type ImplicitCall, type Quoting } from "./group";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { canUseCodeSessions } from "./code-engines";
import { AUTO_MODEL, routeClaudeCodeModel } from "./claude-code-router";
import { CLAUDE_CODE_PROVIDER, claudeCodeChat, claudeToolResultDirs, canUseClaudeCode, isClaudeCodeModel, resolveClaudeCodeModel } from "./claude-code";
import { CODEX_PROVIDER, canUseCodex, codexChat, isCodexModel } from "./codex";
import { answerApproval, chat, profileHome, toolsets, type HermesApproval, type Reasoning } from "./hermes";
import { profileReady } from "./hermes-admin";
import { blockedModels, profileOffers, resolveHermesModel, userDefaultModel } from "./models";

/** An employee's default model, when the bot's Hermes profile offers it. */
async function personalDefault(profile: string, userId: string) {
  const model = await userDefaultModel(userId).catch(() => null);
  return model && (await profileOffers(profile, model).catch(() => false)) ? model : null;
}
import { attributeSession, recordEngineUsage, syncHermesUsage } from "./usage";
import { agentAuthor, listMessages, postEvent, postMessage, unseenMessages, type MessageDto } from "./messages";
import { connectorsPrompt, createRequest, MCP_REQUEST_PROMPT } from "./mcp-requests";
import { engineMcpOrNone } from "./engine-mcp";
import { browserPrompt, browserToolName, engineBrowser, type EngineBrowser } from "./engine-browser";
import { currentPage } from "./screen";
import { engineTools, type EngineTools } from "./engine-tools";
import { deniedToolsets } from "./sandbox";
import { onboardingPrompt, parseReply, writeSoul } from "./onboarding";
import { QUESTIONS_PROMPT } from "./questions";
import { createSkillCreation, createSkillRequest, SKILL_CREATE_PROMPT, SKILL_REQUEST_PROMPT } from "./skill-requests";
import { BOT_CREATE_PROMPT, createBotRequest } from "./bot-requests";
import { accessibleAgentIds } from "./conversations";
import { applyDiscussionTitle, applyProjectContext, projectPrompt, titleFromFirstMessage } from "./projects";
import { applyTasksBlock, TASKS_PROMPT, tasksContext } from "./tasks";
import { jobIds, linkNewRoutines, listRoutines } from "./routines";
import { applyPersonMessage, isRelayKey, PERSON_MESSAGE_PROMPT, onBehalfPrompt } from "./person-relay";
import { CODE_DELEGATION_PROMPT, codeSessionsContext, wakePrompt } from "./code-sessions";
import { webhookTurnPrompt } from "./webhook-prompt";
import { applyAvailabilityBlock, AVAILABILITY_BLOCK_PROMPT, availabilityContext } from "./availability-bot";
import { withAttachments, withInvocations, type Invocation } from "./prompt";
import { typesForProfile } from "./integrations";
import { viewPrompt, withViewAction } from "./views";
import { PREVIEW_PROMPT, savePreviews } from "./previews";
import { mediaPrompt, outboxDir, saveBotFiles } from "./bot-files";
import { withVideoContext } from "./video";
import type { CodeSessionRef, StoredVideoRef, TemplateRef, ViewAction } from "@agora/core";
import { hasReadableVault, VAULT_PROMPT } from "./vaults";
import { IMESSAGE_SIGN_IN_PROMPT, isImessageChat } from "./imessage";
import { assignMailbox, decideMail, forwardedMailNote, mailPrompt, pendingMailPrompt } from "./mail-inbound";

const { agent, attachment, conversation, conversationAgent, conversationMember, message, pendingTurn, user } = schema;

/** A turn = one bot reply, triggered by a message (from a human, or a bot handing off to it). */
export type TurnRequest = {
  conversationId: string;
  agentId: string;
  triggerId: string;
  /** Employee who started the chain (null if unknown). */
  requestedBy: string | null;
  /** Exchange this turn belongs to, started by a human message. */
  chain: Chain;
  /** The trigger answers a request this bot made to another bot: nothing goes back automatically. */
  answer?: boolean;
  /** Called without a mention (group): the bot may stay silent. */
  implicit?: ImplicitCall;
  /** /retry: the trigger is sent again, asking for a different answer. */
  retry?: boolean;
  /** Woken by a Claude Code session it started (code-wake.ts): the trigger is the event line, the prompt is the session's report. */
  wake?: CodeWake;
  /** Started by an outside service (webhooks.ts): the trigger is the event line, the prompt comes from this delivery. */
  webhook?: string;
  /** The colleague it wrote to for this person answered (person-relay.ts): the trigger is the event line. */
  personAnswer?: { name: string; text: string };
};

/** Why a session woke its bot, and what it had to say then. */
export type CodeWake = { sessionId: string; reason: "idle" | "failed" | "question" };

/** Approval requested by the agent, as seen by conversation members. */
export type PendingApproval = { id: string; command: string; description: string; choices: string[] };

type Turn = TurnRequest & {
  turnId: string;
  controller: AbortController;
  started: boolean;
  startedAt?: string;
  text: string;
  tools: { name: string; status: string }[];
  profile?: string;
  /** Session key of the turn (Hermes, or Claude Code/Codex): its plugins and code-tools.ts name it to act on the turn's behalf. */
  hermesSession?: string;
  /** Claude Code sessions the bot started during the turn, saved with its reply. */
  codeSessions: CodeSessionRef[];
  approval?: PendingApproval & { hermes: HermesApproval };
  /** Decisions made during the turn, kept with the reply. */
  approvals: { command: string; choice: string; by: string | null }[];
};

const turns = new Map<string, Turn>();
/** Queue per (conversation, bot): a bot never handles two turns at once in the same Hermes session. */
const tails = new Map<string, Promise<void>>();

/** Runs `job` after everything already queued for this bot in this conversation. */
function enqueue(conversationId: string, agentId: string, job: () => Promise<void>) {
  const key = `${conversationId}:${agentId}`;
  const next = (tails.get(key) ?? Promise.resolve())
    .then(job)
    .catch((err) => console.error("bot-runner: turn", err))
    .finally(() => {
      if (tails.get(key) === next) tails.delete(key);
    });
  tails.set(key, next);
}

function newTurn(req: TurnRequest): Turn {
  const turn: Turn = { ...req, turnId: crypto.randomUUID(), controller: new AbortController(), started: false, text: "", tools: [], approvals: [], codeSessions: [] };
  turns.set(turn.turnId, turn);
  return turn;
}

/** A bot is replying in the conversation, or about to: its queued messages wait (routes/conversations.ts). */
export const conversationBusy = (conversationId: string) => [...turns.values()].some((t) => t.conversationId === conversationId);

const idleListeners: ((conversationId: string) => void)[] = [];
/** Called once no bot works in a conversation any more. */
export const onConversationIdle = (fn: (conversationId: string) => void) => void idleListeners.push(fn);
/** A reply often calls the next one (a bot relaying to another, "@all"): idle only if still so a moment later. */
const IDLE_SETTLE_MS = 1_500;

function endTurn(turn: Turn) {
  turns.delete(turn.turnId);
  if (!conversationBusy(turn.conversationId)) {
    setTimeout(() => {
      if (conversationBusy(turn.conversationId)) return;
      for (const fn of idleListeners) fn(turn.conversationId);
    }, IDLE_SETTLE_MS);
  }
  if (turn.started) setWorking(turn.agentId, -1);
  db.delete(pendingTurn)
    .where(eq(pendingTurn.id, turn.turnId))
    .catch((err) => console.error("bot-runner: pending turn", err));
}

/** Kept in the database until it ends, so that a restart of the API doesn't lose it silently. */
function rememberTurn(turn: Turn) {
  const { implicit, answer, retry, chain, wake, webhook } = turn;
  return db
    .insert(pendingTurn)
    .values({
      id: turn.turnId,
      conversationId: turn.conversationId,
      agentId: turn.agentId,
      triggerId: turn.triggerId,
      requestedBy: turn.requestedBy,
      options: { implicit, answer, retry, wake, webhook, chainId: chain.id, relays: chain.relays },
    })
    .catch((err) => console.error("bot-runner: pending turn", err));
}

export function enqueueTurn(req: TurnRequest) {
  const turn = newTurn(req);
  const remembered = rememberTurn(turn);
  enqueue(req.conversationId, req.agentId, async () => {
    await remembered;
    try {
      if (!turn.controller.signal.aborted && !turn.chain.stopped) await runTurn(turn);
    } finally {
      endTurn(turn);
    }
  });
  return turn.turnId;
}

/**
 * At startup: the turns left by the previous process. Those still queued are
 * resumed; those it was running are reported as interrupted, since Hermes may
 * already have acted on them (tools, messages) and resending would repeat it.
 */
export async function recoverTurns() {
  const rows = await db.delete(pendingTurn).returning();
  if (!rows.length) return;
  const chains = new Map<string, Chain>();
  const names = new Map((await db.select({ id: agent.id, name: agent.name }).from(agent).where(inArray(agent.id, [...new Set(rows.map((r) => r.agentId))]))).map((a) => [a.id, a.name]));
  for (const r of rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    if (r.startedAt) {
      await postEvent(r.conversationId, { type: "bot.interrupted", bot: names.get(r.agentId) ?? "?" });
      continue;
    }
    const { chainId, relays, implicit, answer, retry, wake, webhook } = r.options;
    const chain = chains.get(chainId) ?? newChain(relays, chainId);
    chain.relays = Math.max(chain.relays, relays);
    chains.set(chainId, chain);
    enqueueTurn({ conversationId: r.conversationId, agentId: r.agentId, triggerId: r.triggerId, requestedBy: r.requestedBy, chain, implicit, answer, retry, wake, webhook });
  }
  console.log(`bot-runner: ${rows.length} turn(s) recovered after restart`);
}

/**
 * /new: the bot starts over on an empty Hermes session. Its turns in progress
 * are stopped first; the thread's messages stay on display.
 */
export function resetSession(conversationId: string, agentId: string, actor: { id: string; name: string }) {
  abandonTurns(conversationId, agentId);
  enqueue(conversationId, agentId, async () => {
    await db
      .update(conversationAgent)
      .set({ sessionGeneration: sql`${conversationAgent.sessionGeneration} + 1`, carryOver: null })
      .where(and(eq(conversationAgent.conversationId, conversationId), eq(conversationAgent.agentId, agentId)));
    await postEvent(conversationId, { type: "session.reset", actor: actor.name });
  });
}

const COMPACT_PROMPT =
  "Résume notre conversation jusqu'ici pour qu'elle puisse continuer dans une nouvelle session sans rien perdre d'utile : " +
  "objectifs, décisions prises, faits et chiffres importants, fichiers et ressources mentionnés, travail en cours, prochaines étapes. " +
  "Réponds uniquement avec ce résumé, en listes concises, dans la langue de la conversation.";

/**
 * /compact: the bot summarizes its session, then the thread moves to a new
 * session that receives this summary with its next message.
 */
export function compactSession(conversationId: string, agentId: string, actor: { id: string; name: string }) {
  const turn = newTurn({ conversationId, agentId, triggerId: "", requestedBy: actor.id, chain: newChain() });
  enqueue(conversationId, agentId, () => (turn.controller.signal.aborted ? Promise.resolve() : runCompaction(turn, actor)).finally(() => endTurn(turn)));
  return turn.turnId;
}

async function runCompaction(turn: Turn, actor: { id: string; name: string }) {
  const { conversationId, agentId } = turn;
  const [conv] = await db.select().from(conversation).where(eq(conversation.id, conversationId));
  const [link] = await db
    .select({ link: conversationAgent, agent })
    .from(conversationAgent)
    .innerJoin(agent, eq(agent.id, conversationAgent.agentId))
    .where(and(eq(conversationAgent.conversationId, conversationId), eq(conversationAgent.agentId, agentId)));
  if (!conv || !link) return;
  // Nothing said since the last /compact: the pending summary is still the whole context.
  if (link.link.carryOver) {
    await postEvent(conversationId, { type: "session.compacted", actor: actor.name });
    return;
  }
  const bot = link.agent;
  const [requester] = await db.select().from(user).where(eq(user.id, actor.id));
  const engine = await pickEngine(bot, link.link, requester ?? null, actor.id);
  if (!engine) return;

  turn.started = true;
  turn.startedAt = new Date().toISOString();
  setWorking(agentId, 1);
  // The summary is not streamed: members only see that the bot is working.
  await publishToConversation(conversationId, { type: "bot.started", conversationId, turnId: turn.turnId, agentId, requestedBy: turn.requestedBy, startedAt: turn.startedAt });

  const sessionId = hermesSessionId(conversationId, bot.revision, conv.kind === "group" ? agentId : undefined, link.link.sessionGeneration);
  let summary = "";
  let failed = false;
  try {
    for await (const ev of openChat(bot, engine, { sessionId, text: COMPACT_PROMPT, requestedBy: actor.id, conversationId, signal: turn.controller.signal })) {
      if (ev.type === "delta") summary += ev.text;
    }
  } catch (err) {
    failed = !turn.controller.signal.aborted;
    if (failed) console.error("bot-runner: compaction", err);
  }
  if (engine.kind === "hermes") await syncHermesUsage(bot.hermesProfile).catch((err) => console.error("bot-runner: usage sync", err));
  await publishToConversation(conversationId, { type: "bot.done", conversationId, turnId: turn.turnId, messageId: null });
  if (turn.controller.signal.aborted) return;
  summary = summary.trim();
  if (failed || !summary) {
    await postEvent(conversationId, { type: "session.compactFailed", bot: bot.name });
    return;
  }
  await db
    .update(conversationAgent)
    .set({ sessionGeneration: sql`${conversationAgent.sessionGeneration} + 1`, carryOver: summary })
    .where(and(eq(conversationAgent.conversationId, conversationId), eq(conversationAgent.agentId, agentId)));
  await postEvent(conversationId, { type: "session.compacted", actor: actor.name });
}

/** Hermes, or one of the owner's subscription CLIs (Claude Code, Codex), with the effort and fast mode chosen with the model. */
type Engine = { kind: "hermes" | "claude-code" | "codex"; model: string | null; reasoning?: Reasoning };

const isSubscriptionModel = (model: string | null) => isClaudeCodeModel(model) || isCodexModel(model);

/**
 * Claude Code or Codex if their subscription owner chose it and started the turn, Hermes otherwise.
 * Null when none of the Hermes models is allowed for the employee.
 */
async function pickEngine(
  bot: typeof agent.$inferSelect,
  link: Pick<typeof conversationAgent.$inferSelect, "model" | "effort" | "fast">,
  requester: typeof user.$inferSelect | null,
  requestedBy: string | null,
): Promise<Engine | null> {
  // No model chosen here: the one an admin set for the person, if this bot can run it.
  const personal = !link.model && requester?.defaultModel ? await personalDefault(bot.hermesProfile, requester.id) : null;
  const engine = await pickModel(bot, link.model ?? personal, requester, requestedBy);
  // The effort and fast mode were chosen for that model: not for the one it falls back to.
  return engine && engine.model === link.model ? { ...engine, reasoning: { effort: link.effort, fast: link.fast } } : engine;
}

async function pickModel(
  bot: typeof agent.$inferSelect,
  model: string | null,
  requester: typeof user.$inferSelect | null,
  requestedBy: string | null,
): Promise<Engine | null> {
  const kind = isClaudeCodeModel(model) ? "claude-code" : isCodexModel(model) ? "codex" : null;
  if (kind && !bot.onboarding && requester && (kind === "claude-code" ? canUseClaudeCode(requester) : canUseCodex(requester))) {
    const id = model!.split("::")[1]!;
    const key = kind === "claude-code" ? `${CLAUDE_CODE_PROVIDER}::${resolveClaudeCodeModel(id)}` : `${CODEX_PROVIDER}::${id}`;
    // A subscription model the admin blocked for the owner: back to Hermes, like a blocked Hermes model.
    if (!(await blockedModels(requester.id).catch(() => new Set<string>())).has(key)) return { kind, model };
  }
  // Models the admin forbids for the employee who started the turn: fall back to an allowed model.
  const hermesModel = await resolveHermesModel(bot.hermesProfile, requestedBy, isSubscriptionModel(model) ? null : model).catch((err) => {
    console.error("bot-runner: allowed models", err);
    return isSubscriptionModel(model) ? null : model;
  });
  return hermesModel === undefined ? null : { kind: "hermes", model: hermesModel };
}

function openChat(
  bot: typeof agent.$inferSelect,
  engine: Engine,
  opts: { sessionId: string; text: string; images?: string[]; system?: string; readDirs?: string[]; requestedBy: string | null; conversationId: string; signal: AbortSignal; browser?: EngineBrowser | null; tools?: EngineTools | null },
  turn?: Turn,
) {
  if (engine.kind !== "hermes") {
    // Its session key names the run as a Hermes session does: Agora's tools find the turn by it (code-tools.ts).
    if (turn) turn.hermesSession = opts.sessionId;
    return (async function* () {
      const common = {
        sessionKey: opts.sessionId,
        text: opts.text,
        images: opts.images,
        // « Auto »: GLM picks Haiku, Sonnet or Opus for this message (claude-code-router.ts).
        model: engine.kind === "claude-code" && engine.model === `${CLAUDE_CODE_PROVIDER}::${AUTO_MODEL}` ? await routeClaudeCodeModel(opts.sessionId, opts.text) : engine.model!.split("::")[1]!,
        reasoning: engine.reasoning,
        // Outside Hermes, the bot's personality is not injected automatically.
        system: [await readSoul(bot.hermesProfile), opts.system].filter(Boolean).join("\n\n"),
        // Nor its connectors: the ones enabled for it in Hermes, declared to the engine.
        mcp: await engineMcpOrNone(bot.hermesProfile),
        // Nor its browser: the conversation's own, through Playwright MCP (engine-browser.ts).
        browser: opts.browser,
        // Nor Agora's plugins: its own tools (the vault) through an MCP server of this API.
        tools: opts.tools,
        signal: opts.signal,
      };
      // Claude Code works in its workspace: the outbox, where it writes what it sends, is added to it.
      const outbox = outboxDir(opts.conversationId);
      if (engine.kind === "claude-code") await mkdir(outbox, { recursive: true }).catch(() => {});
      const events = engine.kind === "codex" ? codexChat(common) : claudeCodeChat({ ...common, readDirs: [...(opts.readDirs ?? []), outbox] });
      // Its browser's tools by the names Hermes gives its own, so every app reads them the same way.
      for await (const ev of events) yield ev.type === "tool" ? { ...ev, name: browserToolName(ev.name) } : ev;
    })();
  }
  return (async function* () {
    // Tokens Hermes counts from now on in this session belong to this employee.
    await attributeSession(bot.hermesProfile, opts.sessionId, { userId: opts.requestedBy, agentId: bot.id, conversationId: opts.conversationId }).catch((err) =>
      console.error("bot-runner: usage attribution", err),
    );
    if (turn) {
      turn.profile = bot.hermesProfile;
      turn.hermesSession = opts.sessionId;
    }
    yield* chat({ profile: bot.hermesProfile, sessionId: opts.sessionId, text: opts.text, images: opts.images, model: engine.model, reasoning: engine.reasoning, system: opts.system, signal: opts.signal });
  })();
}

/** Stops a turn, and the exchange between bots it belongs to; only the employee who triggered it may do so. */
export function cancelTurn(turnId: string, conversationId: string, userId: string) {
  const turn = turns.get(turnId);
  if (!turn || turn.conversationId !== conversationId) return "not_found" as const;
  if (turn.requestedBy !== userId) return "forbidden" as const;
  turn.chain.stopped = true;
  turn.controller.abort();
  return "ok" as const;
}

/**
 * Answers a pending approval: by the employee who started the turn, or by an
 * admin. The answer also applies for members who are watching.
 */
export async function answerTurnApproval(turnId: string, conversationId: string, viewer: { id: string; role?: string | null }, approvalId: string, choice: string) {
  const turn = turns.get(turnId);
  if (!turn || turn.conversationId !== conversationId) return "not_found" as const;
  if (turn.requestedBy !== viewer.id && viewer.role !== "admin") return "forbidden" as const;
  const pending = turn.approval;
  if (!pending || pending.id !== approvalId || !turn.profile) return "not_found" as const;
  if (!pending.choices.includes(choice)) return "invalid" as const;
  await answerApproval(turn.profile, pending.hermes, choice);
  turn.approvals.push({ command: pending.command, choice, by: viewer.id });
  turn.approval = undefined;
  await publishToConversation(conversationId, { type: "bot.approval", conversationId, turnId, approval: null });
  return "ok" as const;
}

/** Abandons the turns of a bot removed from a conversation. */
export function abandonTurns(conversationId: string, agentId?: string) {
  for (const turn of turns.values()) {
    if (turn.conversationId === conversationId && (!agentId || turn.agentId === agentId)) turn.controller.abort();
  }
}

/** Turns in progress, so a client joining late sees replies already underway. */
export function activeTurns(conversationId: string) {
  return [...turns.values()]
    .filter((t) => t.conversationId === conversationId && t.started)
    .map(({ turnId, agentId, requestedBy, text, tools, approval, codeSessions, startedAt }) => ({
      turnId,
      startedAt,
      agentId,
      requestedBy,
      text,
      tools,
      approval: publicApproval(approval),
      codeSessions,
    }));
}

/** The turn a Hermes session is running right now (a plugin's tool call happens during it). */
export function turnOfHermesSession(sessionId: string) {
  for (const t of turns.values()) {
    if (t.started && t.hermesSession === sessionId) return { conversationId: t.conversationId, agentId: t.agentId, requestedBy: t.requestedBy, webhook: t.webhook };
  }
  return null;
}

/** How much of the reply marks where a Claude Code session was started. */
const ANCHOR = 80;

/**
 * A Claude Code session the bot started or gave an instruction to: shown in its reply being
 * written, where it is in its text, and saved with it (once per reply). Without it, a reply that
 * puts an older session back to work shows nothing of it. False when that Hermes session has no
 * turn under way.
 */
export async function attachCodeSession(hermesSession: string, session: { id: string; title: string }) {
  const turn = [...turns.values()].find((t) => t.started && t.hermesSession === hermesSession);
  if (!turn) return false;
  if (turn.codeSessions.some((r) => r.id === session.id)) return true;
  const ref: CodeSessionRef = { ...session, after: turn.text.slice(-ANCHOR) };
  turn.codeSessions.push(ref);
  await publishToConversation(turn.conversationId, { type: "bot.code", conversationId: turn.conversationId, turnId: turn.turnId, session: ref });
  return true;
}

/** Started turns per bot, whatever the conversation: a bot "is working" while it has at least one. */
const working = new Map<string, number>();

function setWorking(agentId: string, delta: 1 | -1) {
  const before = working.get(agentId) ?? 0;
  const after = Math.max(0, before + delta);
  if (after) working.set(agentId, after);
  else working.delete(agentId);
  if (!before !== !after) publishToAll({ type: "agent.status", agentId, working: after > 0 });
}

export const workingAgentIds = () => [...working.keys()];

/** What a bot is doing right now: its started turns, with the last tool it used. */
export function agentTurns(agentId: string) {
  return [...turns.values()]
    .filter((t) => t.agentId === agentId && t.started)
    .map((t) => ({ conversationId: t.conversationId, requestedBy: t.requestedBy, tool: t.tools.at(-1)?.name ?? null, startedAt: t.startedAt }));
}

const publicApproval = (a: Turn["approval"]): PendingApproval | null => (a ? { id: a.id, command: a.command, description: a.description, choices: a.choices } : null);

async function loadAttachments(ids: string[], conversationId: string) {
  if (!ids.length) return [];
  return db
    .select()
    .from(attachment)
    .where(and(eq(attachment.conversationId, conversationId), inArray(attachment.id, ids)));
}

type TriggerData = ({ attachments?: { id: string }[]; invocations?: Invocation[]; mentions?: string[]; viewAction?: ViewAction; via?: string; email?: { from?: string }; video?: StoredVideoRef; template?: TemplateRef } & NonNullable<Quoting>) | null;

async function localeOf(userId: string | null) {
  if (!userId) return null;
  const [row] = await db.select({ locale: user.locale }).from(user).where(eq(user.id, userId));
  return row?.locale ?? null;
}

async function groupSystem(opts: { title: string; selfName: string; humans: string[]; bots: string[]; locale: string | null }) {
  const memory = (await companyMemory()).trim();
  return [
    [
      "# Ton identité",
      `Tu es « ${opts.selfName} », tel que décrit dans ta personnalité (SOUL). Si tes réponses précédentes dans cette conversation te présentaient autrement, ta configuration a changé depuis : suis celle-ci.`,
    ].join("\n"),
    ...(await orgContext(memory, opts.locale)),
    [
      "# Conversation de groupe",
      `Tu participes au groupe « ${opts.title} ».`,
      `Membres du groupe : ${opts.humans.join(", ") || "aucun"}.`,
      `Autres bots du groupe : ${opts.bots.map((b) => `@${b}`).join(", ") || "aucun"}.`,
      "On t'appelle quand on te mentionne (@Nom), qu'on répond à l'un de tes messages, qu'on te nomme ou qu'on écrit juste après ta réponse. Ne reproche jamais à quelqu'un de ne pas t'avoir mentionné. Chaque message reçu liste ce qui s'est dit depuis ta dernière intervention, préfixé par son auteur entre crochets ; ne préfixe pas ta réponse.",
      "Réponds à la dernière demande qui te concerne.",
      "« @all » appelle les bots du groupe concernés par le message : quand il t'appelle, réponds sur ce qui relève de ton rôle, sans reprendre la part des autres bots.",
      "Tu peux discuter avec les autres bots du groupe : chaque mention (@Nom) d'un bot le fait répondre. Mentionne-le pour lui demander quelque chose ou lui confier une partie du travail ; quand un bot t'a sollicité, ta réponse lui revient d'elle-même. Ne mentionne jamais un bot pour le remercier, le saluer ou conclure : ça relancerait l'échange pour rien. Pour parler d'un bot sans le solliciter, écris son nom sans @.",
      "Quand l'échange a abouti, conclus à l'attention des membres sans mentionner de bot : c'est ce qui y met fin.",
      "Ta mémoire « USER PROFILE » est commune à tous les membres : quand tu y notes quelque chose sur une personne, préfixe-le par son nom.",
    ].join("\n"),
  ]
    .filter(Boolean)
    .join("\n\n");
}

async function runTurn(turn: Turn) {
  const { conversationId, agentId } = turn;
  const [conv] = await db.select().from(conversation).where(eq(conversation.id, conversationId));
  const [link] = await db
    .select({ link: conversationAgent, agent })
    .from(conversationAgent)
    .innerJoin(agent, eq(agent.id, conversationAgent.agentId))
    .where(and(eq(conversationAgent.conversationId, conversationId), eq(conversationAgent.agentId, agentId)));
  const [trigger] = await db.select().from(message).where(eq(message.id, turn.triggerId));
  if (!conv || !link || !trigger) return;
  let bot = link.agent;
  const group = conv.kind === "group";

  turn.started = true;
  turn.startedAt = new Date().toISOString();
  setWorking(agentId, 1);
  await db.update(pendingTurn).set({ startedAt: new Date() }).where(eq(pendingTurn.id, turn.turnId));
  await publishToConversation(conversationId, { type: "bot.started", conversationId, turnId: turn.turnId, agentId, requestedBy: turn.requestedBy, startedAt: turn.startedAt });

  // A bot just created: its Hermes profile may still be being set up (POST /agents).
  const ready = await profileReady(bot.hermesProfile, `Agent « ${bot.name} »`).then(
    () => true,
    (err) => (console.error("bot-runner: profile setup", err), false),
  );
  if (!ready) {
    const event = { type: "bot.failed", bot: bot.name } as const;
    await publishToConversation(conversationId, { type: "bot.error", conversationId, turnId: turn.turnId, message: renderEvent(event, await userLocale(await localeOf(turn.requestedBy))) });
    await postEvent(conversationId, event);
    return;
  }

  // Build the message sent to Hermes.
  const data = trigger.data as TriggerData;
  // Called without a mention, or by another bot: it may stay silent.
  const fromBot = !!trigger.authorAgentId;
  const optional = group && (!!turn.implicit || fromBot);
  const files = await loadAttachments((data?.attachments ?? []).map((a) => a.id), conversationId);
  let text: string;
  let system: string;
  let groupBots: { id: string; name: string }[] = [];
  /** Employees whose tasks the bot sees. */
  let people: { id: string; name: string }[] = [];
  /** Direct conversation: the employee's other bots, which this bot may bring into a group. */
  let otherBots: { id: string; name: string }[] = [];
  /** Direct conversation: the bots the employee mentioned ("@Nom"), which this bot passes the message to. */
  let askedBots: { id: string; name: string }[] = [];
  // Woken by a session or a webhook: the event line has no author, the turn is its owner's.
  const requesterId = trigger.authorUserId ?? (turn.wake || turn.webhook || turn.personAnswer ? turn.requestedBy : null);
  const [requester] = !group && requesterId ? await db.select().from(user).where(eq(user.id, requesterId)) : [];
  if (group) {
    const [humans, bots, context] = await Promise.all([
      db
        .select({ id: user.id, name: user.name })
        .from(conversationMember)
        .innerJoin(user, eq(user.id, conversationMember.userId))
        .where(eq(conversationMember.conversationId, conversationId)),
      db
        .select({ id: agent.id, name: agent.name })
        .from(conversationAgent)
        .innerJoin(agent, eq(agent.id, conversationAgent.agentId))
        .where(eq(conversationAgent.conversationId, conversationId)),
      unseenMessages(conversationId, agentId, trigger.id),
    ]);
    groupBots = bots;
    people = humans;
    const history = formatGroupContext(
      context.map((m) => ({
        kind: m.kind,
        text: m.text,
        authorName: m.author?.name ?? null,
        authorAgentId: m.author?.kind === "agent" ? m.author.id : null,
        attachments: (m.data as { attachments?: { name: string }[] } | null)?.attachments,
        quoting: m.data as Quoting,
      })),
      agentId,
    );
    const by = context.at(-1)?.author;
    const ask =
      fromBot && by?.kind === "agent"
        ? `Le bot ${by.name} te sollicite : réponds-lui maintenant. S'il n'attend rien de toi (remerciement, simple conclusion), réponds uniquement ${NO_REPLY}.`
        : `${by?.name ?? "Un salarié"} te mentionne. Réponds maintenant.`;
    const who = by?.name ?? "Un salarié";
    const why = {
      reply: `${who} répond à l'un de tes messages, sans te mentionner.`,
      named: `${who} parle de toi, sans te mentionner avec @.`,
      followUp: `${who} écrit juste après ta réponse, sans mentionner personne : c'est peut-être la suite de votre échange.`,
      all: `${who} s'adresse à tous les bots du groupe (@all) : ne réponds que si la demande relève de ton rôle.`,
    };
    text = turn.implicit
      ? `Nouveaux messages du groupe depuis ta dernière intervention :\n\n${history}\n\n---\n\n${why[turn.implicit]} ` +
        `Réponds s'il s'adresse à toi ou attend quelque chose de toi : une question, une demande, une consigne, un feu vert, une information qui change ton travail. Dans le doute, réponds. ` +
        `S'il n'appelle rien de ta part (remerciement, simple accusé de réception, message clairement destiné à quelqu'un d'autre), réponds uniquement ${NO_REPLY}.`
      : `Nouveaux messages du groupe depuis ta dernière intervention :\n\n${history}\n\n---\n\n${ask}`;
    // Skills invoked for this bot with "/".
    const invoked = (data?.invocations ?? []).filter((v) => v.kind !== "routine" && v.agentId === agentId);
    text = await withVideoContext(withViewAction(await withInvocations(bot.hermesProfile, text, invoked), data?.viewAction), conversationId, data);
    system = await groupSystem({
      title: conv.title ?? "sans nom",
      selfName: bot.name,
      humans: humans.map((h) => h.name),
      bots: bots.filter((b) => b.id !== agentId).map((b) => b.name),
      // Language of the member who started the turn (including when a bot hands off).
      locale: await localeOf(trigger.authorUserId ?? turn.requestedBy),
    });
  } else {
    text = await withVideoContext(withViewAction(await withInvocations(bot.hermesProfile, withQuote(trigger.text, data), data?.invocations ?? []), data?.viewAction), conversationId, data);
    // Forwarded to the bot's address: the person sent a mail, not a chat message (mail-inbound.ts).
    if (data?.via === "email") text = `${forwardedMailNote(data.email?.from)}\n\n${text}`;
    text = (await outOfSessionContext(conversationId, trigger.createdAt)) + text;
    if (bot.onboarding) {
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(message)
        .where(and(eq(message.conversationId, conversationId), eq(message.kind, "user")));
      text = onboardingPrompt({ userName: requester?.name ?? "", text, turn: n ?? 1, locale: await userLocale(requester?.locale) });
    }
    system = await turnContext(requester ?? { name: "un membre", email: "inconnu" }, bot.name);
    if (requester) people = [{ id: requester.id, name: requester.name }];
    if (requester && !bot.onboarding) {
      otherBots = await relayableBots(requester.id, agentId).catch((err) => {
        console.error("bot-runner: other bots", err);
        return [];
      });
      if (otherBots.length) system = [system, relayPrompt(requester.name, otherBots)].join("\n\n");
      // "@Nom" in the employee's message: this bot writes to them, in the group its mention opens.
      askedBots = trigger.authorUserId ? otherBots.filter((b) => data?.mentions?.includes(b.id)) : [];
      if (askedBots.length) text = `${text}\n\n---\n\n${relayAsk(requester.name, askedBots)}`;
    }
  }
  // Its own mail address, next to its identity: at the end of a long prompt it was overlooked (mail-inbound.ts).
  const mail = bot.onboarding ? "" : await mailPrompt(bot.mailbox).catch(() => "");
  // Outside initial setup, the bot may request a missing MCP connector.
  if (!bot.onboarding) {
    const [tasks, schedules, views, code, project] = await Promise.all([
      tasksContext(people).catch((err) => {
        console.error("bot-runner: tasks context", err);
        return "";
      }),
      availabilityContext(people).catch((err) => {
        console.error("bot-runner: availability context", err);
        return "";
      }),
      typesForProfile(bot.hermesProfile).then(viewPrompt, (err) => {
        console.error("bot-runner: integration types", err);
        return "";
      }),
      codeSessionsContext(conversationId).catch((err) => {
        console.error("bot-runner: code sessions context", err);
        return "";
      }),
      projectPrompt(conv).catch((err) => {
        console.error("bot-runner: project context", err);
        return "";
      }),
    ]);
    const delegation = (await codeToolsUsable(bot.hermesProfile, turn.requestedBy)) ? CODE_DELEGATION_PROMPT : "";
    const routines = group ? "" : routinesContext(await listRoutines(bot.hermesProfile, conversationId).catch(() => []));
    const onBehalf = isRelayKey(conv.directKey) ? await onBehalfPrompt(conv.directKey!).catch(() => "") : "";
    system = [system, mail, onBehalf, project, QUESTIONS_PROMPT, MCP_REQUEST_PROMPT, SKILL_REQUEST_PROMPT, SKILL_CREATE_PROMPT, BOT_CREATE_PROMPT, TASKS_PROMPT, tasks, group ? "" : LIST_PROMPT, group ? "" : routines, turn.requestedBy ? PERSON_MESSAGE_PROMPT : "", AVAILABILITY_BLOCK_PROMPT, schedules, views, PREVIEW_PROMPT, mediaPrompt(conversationId), delegation, code]
      .filter(Boolean)
      .join("\n\n");
  }
  // Woken by a Claude Code session: the prompt is its report, whatever the event line says.
  if (turn.wake) text = await wakePrompt(turn.wake, requester?.name ?? null);
  // Started by an outside service: the prompt carries what it sent, marked as data.
  if (turn.webhook) text = (await webhookTurnPrompt(turn.webhook)) ?? text;
  if (turn.personAnswer)
    text = `${turn.personAnswer.name} answered the message you sent them for this person:\n\n${turn.personAnswer.text}\n\nTell this person what it means for their request, in a few words, and finish what they asked if this answer was what was missing.`;
  // /retry: same message again, but the previous answer is already in the session.
  if (turn.retry) text = `${text}\n\n---\n\n(Nouvelle tentative : ta réponse précédente à ce message ne convenait pas. Propose une autre réponse, sans y faire référence.)`;
  // First message after /compact: the new session starts from the summary.
  const carryOver = link.link.carryOver;
  if (carryOver) text = `${carried(carryOver)}\n\n---\n\n${text}`;
  const prompt = await withAttachments(text, files);

  const sessionId = hermesSessionId(conversationId, bot.revision, group ? agentId : undefined, link.link.sessionGeneration);
  const engine = await pickEngine(bot, link.link, requester ?? null, turn.requestedBy);
  if (!engine) {
    const event = { type: "bot.noAllowedModel", bot: bot.name } as const;
    await publishToConversation(conversationId, { type: "bot.error", conversationId, turnId: turn.turnId, message: renderEvent(event, await userLocale(await localeOf(turn.requestedBy))) });
    await postEvent(conversationId, event);
    return;
  }
  let browser: Awaited<ReturnType<typeof engineBrowser>> | null = null;
  let tools: EngineTools | null = null;
  if (!bot.onboarding) {
    const connectors = await connectorsPrompt(bot.hermesProfile, engine.kind).catch((err) => {
      console.error("bot-runner: connectors context", err);
      return "";
    });
    if (connectors) system = [system, connectors].filter(Boolean).join("\n\n");
    if (engine.kind !== "hermes") {
      tools = await engineTools(engine.kind, turn.requestedBy ? { conversationId, agentId, requestedBy: turn.requestedBy, webhook: turn.webhook } : null, {
        session: sessionId,
        code: await codeToolsUsable(bot.hermesProfile, turn.requestedBy),
        ssh: !(await deniedToolsets(bot.hermesProfile).catch(() => new Set(["agora_ssh"]))).has("agora_ssh"),
      }).catch((err) => (console.error("bot-runner: engine tools", err), null));
      if (tools) system = [system, tools.prompt].filter(Boolean).join("\n\n");
      browser = await engineBrowser(bot.hermesProfile, conversationId);
      if (browser.server) system = [system, browserPrompt(engine.kind, conversationId)].filter(Boolean).join("\n\n");
    } else if (!(await deniedToolsets(bot.hermesProfile).catch(() => new Set(["browser"]))).has("browser")) {
      system = [system, browserPrompt("hermes", conversationId)].filter(Boolean).join("\n\n");
    }
    // Coffre-fort on Hermes: its agora_vault plugin (Claude Code and Codex: engine-tools.ts, above).
    const vault = engine.kind === "hermes" && (await hasReadableVault(agentId, turn.requestedBy).catch((err) => (console.error("bot-runner: vaults", err), false)));
    if (vault) system = [system, VAULT_PROMPT].join("\n\n");
    // Their own iMessage chat: they can ask for a link that signs them in (on a computer, Safari).
    if (turn.requestedBy && (await isImessageChat(conversationId, turn.requestedBy).catch(() => false))) system = [system, IMESSAGE_SIGN_IN_PROMPT].join("\n\n");
    // Mail that waits: the person can accept or refuse it by telling the bot.
    const waiting = !group && turn.requestedBy && mail ? await pendingMailPrompt(agentId).catch(() => "") : "";
    if (waiting) system = [system, waiting].join("\n\n");
  }
  // The bot's jobs before the turn: one it creates is linked to this conversation and person, and shows as a card under its reply.
  const routinesBefore = group ? null : await jobIds(bot.hermesProfile).catch(() => null);
  const events = openChat(
    bot,
    engine,
    { sessionId, text: prompt.text, images: prompt.images, system, readDirs: files.map((f) => dirname(f.path)), requestedBy: turn.requestedBy, conversationId, signal: turn.controller.signal, browser: browser?.server, tools },
    turn,
  );

  // Reply streamed live to all members.
  let reply = "";
  let failed = false;
  try {
    for await (const ev of events) {
      if (ev.type === "delta") {
        reply += ev.text;
        turn.text = reply;
        await publishToConversation(conversationId, { type: "bot.delta", conversationId, turnId: turn.turnId, text: ev.text });
      } else if (ev.type === "approval") {
        turn.approval = { id: crypto.randomUUID(), command: ev.approval.command, description: ev.approval.description, choices: ev.approval.choices, hermes: ev.approval };
        await publishToConversation(conversationId, { type: "bot.approval", conversationId, turnId: turn.turnId, approval: publicApproval(turn.approval) });
      } else if (ev.type === "usage") {
        // Only the subscription engines report usage per reply (Hermes' is read from its state.db).
        if (engine.kind !== "hermes") {
          await recordEngineUsage(engine.kind, ev.usage, { userId: turn.requestedBy, agentId, conversationId, sessionId }).catch((err) =>
            console.error("bot-runner: usage", err),
          );
        }
      } else if (ev.type === "approval.resolved") {
        if (turn.approval) {
          // Answer came from elsewhere (timeout, another client): record it anyway.
          turn.approvals.push({ command: turn.approval.command, choice: ev.choice, by: null });
          turn.approval = undefined;
          await publishToConversation(conversationId, { type: "bot.approval", conversationId, turnId: turn.turnId, approval: null });
        }
      } else {
        turn.tools.push({ name: ev.name, status: ev.status });
        await publishToConversation(conversationId, { type: "bot.tool", conversationId, turnId: turn.turnId, name: ev.name, status: ev.status, label: ev.label });
      }
    }
  } catch (err) {
    failed = !turn.controller.signal.aborted;
    if (failed) console.error(`${engine.kind} chat failed`, err);
  } finally {
    browser?.dispose();
    tools?.dispose();
  }

  // Before the next turn in this session, which may be another employee's (group).
  if (engine.kind === "hermes") await syncHermesUsage(bot.hermesProfile).catch((err) => console.error("bot-runner: usage sync", err));

  // Bot removed during the turn: save nothing.
  const [still] = await db
    .select({ agentId: conversationAgent.agentId })
    .from(conversationAgent)
    .where(and(eq(conversationAgent.conversationId, conversationId), eq(conversationAgent.agentId, agentId)));
  if (!still) {
    await publishToConversation(conversationId, { type: "bot.done", conversationId, turnId: turn.turnId, messageId: null });
    return;
  }

  // Even if interrupted, keep what the agent already replied.
  const parsed = parseReply(reply);
  if (optional && isNoReply(parsed.text)) parsed.text = "";
  let saved: Awaited<ReturnType<typeof postMessage>> | null = null;
  const request =
    parsed.mcpRequest && !turn.controller.signal.aborted
      ? await createRequest(parsed.mcpRequest, { conversationId, agentId, requestedBy: turn.requestedBy }).catch((err) => {
          console.error("bot-runner: connector request", err);
          return null;
        })
      : null;
  // One skill card per message: a written skill wins over a hub request.
  const skillCtx = { conversationId, agentId, requestedBy: turn.requestedBy };
  const skill =
    (parsed.skillCreate || parsed.skillRequest) && !turn.controller.signal.aborted
      ? await (parsed.skillCreate ? createSkillCreation(parsed.skillCreate, skillCtx) : createSkillRequest(parsed.skillRequest!, skillCtx)).catch((err) => {
          console.error("bot-runner: skill request", err);
          return null;
        })
      : null;
  const bots =
    parsed.botCreate && !turn.controller.signal.aborted
      ? await createBotRequest(parsed.botCreate, skillCtx).catch((err) => {
          console.error("bot-runner: bot request", err);
          return null;
        })
      : null;
  if (parsed.tasks && !turn.controller.signal.aborted) {
    await applyTasksBlock(parsed.tasks, { conversationId, agentId, botName: bot.name, requestedBy: turn.requestedBy }).catch((err) =>
      console.error("bot-runner: tasks", err),
    );
  }
  if (group && !turn.controller.signal.aborted) {
    const ctx = { conversationId, agentId, botName: bot.name };
    if (parsed.projectContext) await applyProjectContext(parsed.projectContext, ctx).catch((err) => console.error("bot-runner: project context", err));
    if (parsed.discussionTitle) await applyDiscussionTitle(parsed.discussionTitle, ctx).catch((err) => console.error("bot-runner: discussion title", err));
    else if (conv.parentId && !conv.title) await titleFromFirstMessage(conversationId).catch((err) => console.error("bot-runner: discussion title", err));
  }
  // A "New chat" with the bot (conversations.ts openChat): named after its first message, like the history shows it.
  if (!group && conv.kind === "direct" && !conv.directKey && !conv.title) {
    await titleFromFirstMessage(conversationId).catch((err) => console.error("bot-runner: chat title", err));
  }
  for (const block of turn.controller.signal.aborted ? [] : (parsed.personMessages ?? [])) {
    await applyPersonMessage(block, { agentId, forUserId: turn.requestedBy, conversationId }).catch((err) => console.error("bot-runner: message person", err));
  }
  if (parsed.availability && !turn.controller.signal.aborted) {
    await applyAvailabilityBlock(parsed.availability, { conversationId, botName: bot.name, requestedBy: turn.requestedBy }).catch((err) =>
      console.error("bot-runner: availability", err),
    );
  }
  // Before the message is saved: the reply announcing the name is signed with it.
  if (!group) bot = await renameOnboarding(bot, parsed, conversationId);
  const previews = parsed.previews
    ? await savePreviews(parsed.previews, { conversationId, turnId: turn.turnId, directProfile: group ? null : bot.hermesProfile })
    : [];
  const media = readMediaTags(parsed.text);
  const sending = media.length
    ? await saveBotFiles(media, {
        conversationId,
        profile: bot.hermesProfile,
        directProfile: group ? null : bot.hermesProfile,
        // A connector's image on Claude Code lands in its own session folder, not in Hermes's caches.
        engineMedia: engine.kind === "claude-code" ? await claudeToolResultDirs(sessionId).catch(() => []) : [],
      })
    : null;
  if (sending?.sent.size) parsed.text = withoutMediaTags(parsed.text, (p) => sending.sent.has(p));
  const sentFiles = sending?.saved ?? [];
  // Another person's turn on the same profile meanwhile: a new job can't be told apart, so none is claimed.
  const sharedProfile = [...turns.values()].some((t) => t !== turn && t.started && t.profile === bot.hermesProfile && t.requestedBy !== turn.requestedBy);
  const createdRoutines = routinesBefore
    ? await linkNewRoutines(bot.hermesProfile, routinesBefore, { conversationId, agentId, userId: turn.requestedBy }, sharedProfile).catch((err) => {
        console.error("bot-runner: routines", err);
        return [];
      })
    : [];
  const routineCards = [...new Set([...createdRoutines, ...(parsed.routineList ?? [])])];
  // Its browser used during the turn (any engine): the page it left open shows as a window in its message.
  const usedBrowser = turn.tools.some((t) => t.name.startsWith("browser_")) || !!parsed.browserHandoff;
  const page = usedBrowser && !turn.controller.signal.aborted ? await currentPage(conversationId).catch(() => null) : null;
  if (page || parsed.text || parsed.choices || parsed.questions || parsed.views || previews.length || sentFiles.length || request || skill || bots || turn.codeSessions.length || routineCards.length || parsed.taskList || parsed.signIn) {
    const extra = {
      turn: { id: turn.turnId, startedAt: turn.startedAt! },
      ...(turn.tools.length && { tools: turn.tools }),
      ...(turn.approvals.length && { approvals: turn.approvals }),
      ...(turn.codeSessions.length && { codeSessions: turn.codeSessions }),
      ...(parsed.choices && { choices: parsed.choices }),
      ...(parsed.questions && { questions: parsed.questions }),
      ...(parsed.views && { views: parsed.views }),
      // The files too: the conversation's files list them, and deleting the message removes them.
      ...((previews.length || sentFiles.length) && { attachments: [...previews.map((p) => p.attachment), ...sentFiles] }),
      ...(previews.length && { previews: previews.map((p) => p.preview) }),
      ...(request && { mcpRequest: request.id }),
      ...(skill && { skillRequest: skill.id }),
      ...(bots && { botRequest: bots.id }),
      // Cards of tasks and routines (```task-list```, ```routine-list```, a routine just created).
      ...(parsed.taskList && { tasks: parsed.taskList }),
      ...(routineCards.length && { routines: routineCards }),
      ...(page && { browser: { url: page.url, title: page.title, ...(parsed.browserHandoff && { handoff: parsed.browserHandoff }) } }),
      // ```sign-in```: the iMessage relay adds a sign-in link for the chat's owner (imessage.ts).
      ...(parsed.signIn && { signIn: true }),
    };
    saved = await postMessage(
      {
        id: crypto.randomUUID(),
        conversationId,
        kind: "bot",
        authorAgentId: agentId,
        text: parsed.text,
        data: Object.keys(extra).length ? extra : null,
      },
      agentAuthor(bot),
    );
  }
  if (failed) {
    const event = { type: "bot.failed", bot: bot.name } as const;
    await publishToConversation(conversationId, { type: "bot.error", conversationId, turnId: turn.turnId, message: renderEvent(event, await userLocale(await localeOf(turn.requestedBy))) });
    await postEvent(conversationId, event);
    return;
  }
  await publishToConversation(conversationId, { type: "bot.done", conversationId, turnId: turn.turnId, messageId: saved?.id ?? null });
  // Only up to the trigger message: whatever was written during the reply still needs to be passed to it.
  // The /compact summary is now in the new session.
  await db
    .update(conversationAgent)
    .set({ seenUntil: sql`(select ${message.createdAt} from ${message} where ${message.id} = ${trigger.id})`, ...(carryOver && { carryOver: null }) })
    .where(and(eq(conversationAgent.conversationId, conversationId), eq(conversationAgent.agentId, agentId)));

  // What the person told the bot to do with mail that waits: after its reply, so the mail comes under it.
  if (parsed.mailDecisions && turn.requestedBy && !group && !turn.controller.signal.aborted) {
    for (const d of parsed.mailDecisions) await decideMail(d.id, turn.requestedBy, d.decision, d.always).catch((err) => console.error("bot-runner: mail decision", err));
  }

  if (!saved || turn.controller.signal.aborted || turn.chain.stopped) {
    if (!group) await finishOnboarding(bot, parsed, conversationId);
    return;
  }

  if (!group) {
    await finishOnboarding(bot, parsed, conversationId);
    // The bot mentions other bots of the employee: the exchange continues in a group.
    // Those the employee mentioned are reached even if the reply forgets to mention them.
    const targets = [...new Set([...findHandoffs(parsed.text, otherBots, agentId), ...askedBots.map((b) => b.id)])];
    if (targets.length && requester) {
      await openRelayGroup({ originId: conversationId, bot, requester, targets: otherBots.filter((b) => targets.includes(b.id)), message: saved, chain: turn.chain }).catch(
        (err) => console.error("bot-runner: relay group", err),
      );
    }
    return;
  }

  // The bot mentions other bots of the group: each one answers in turn.
  const mentioned = findHandoffs(parsed.text, groupBots, agentId);
  // Answering a bot that asked it something, without mentioning anyone (or with a
  // garbled mention): the asker gets the answer back and may stay silent.
  const asker = !turn.answer && trigger.authorAgentId && findHandoffs(trigger.text, groupBots, trigger.authorAgentId).includes(agentId) ? trigger.authorAgentId : null;
  const targets: { agentId: string; implicit?: ImplicitCall }[] = mentioned.length
    ? mentioned.map((id) => ({ agentId: id }))
    : asker && asker !== agentId
      ? [{ agentId: asker, implicit: "reply" }]
      : [];
  for (const target of targets) {
    if (turn.chain.relays >= MAX_RELAYS) {
      // Reported once per exchange, even when several bots reach it.
      if (turn.chain.limited) return;
      turn.chain.limited = true;
      await postEvent(conversationId, { type: "relay.limit" });
      return;
    }
    turn.chain.relays++;
    enqueueTurn({ conversationId, ...target, triggerId: saved.id, requestedBy: turn.requestedBy, chain: turn.chain, answer: target.agentId === trigger.authorAgentId });
  }
}


/** Per profile: whether its agora_code toolset is on, read at most once a minute (a Hermes call). */
const codeToolsets = new Map<string, { on: boolean; at: number }>();

/** The bot can start Claude Code sessions in this turn: its agora_code toolset is on and the turn is its owner's. */
async function codeToolsUsable(profile: string, requestedBy: string | null) {
  if (!requestedBy) return false;
  const [who] = await db.select({ email: user.email }).from(user).where(eq(user.id, requestedBy));
  if (!canUseCodeSessions(who)) return false;
  const cached = codeToolsets.get(profile);
  if (cached && Date.now() - cached.at < 60_000) return cached.on;
  const on = await toolsets(profile).then(
    (list) => list.some((t) => t.name === "agora_code" && t.enabled),
    (err) => (console.error("bot-runner: toolsets", err), cached?.on ?? false),
  );
  codeToolsets.set(profile, { on, at: Date.now() });
  return on;
}

/** Context carried into a bot's next message: a /compact summary, or a titled excerpt (relay group). */
const carried = (text: string) => (text.startsWith("# ") ? text : `Résumé de notre conversation jusqu'ici (le contexte a été compacté) :\n\n${text}`);

/** The employee's other bots, which a bot of their direct conversation may bring into a group. */
async function relayableBots(userId: string, selfId: string) {
  const ids = [...(await accessibleAgentIds(userId))].filter((id) => id !== selfId);
  if (!ids.length) return [];
  const rows = await db.select({ id: agent.id, name: agent.name, onboarding: agent.onboarding }).from(agent).where(inArray(agent.id, ids));
  return rows.filter((a) => !a.onboarding && a.name.trim()).map(({ id, name }) => ({ id, name }));
}

const relayPrompt = (userName: string, bots: { name: string }[]) =>
  [
    "# Autres bots",
    `Bots que ${userName} utilise aussi : ${bots.map((b) => `@${b.name}`).join(", ")}.`,
    `Quand l'aide de l'un d'eux est nécessaire, mentionne-le (@Nom) : un groupe s'ouvre avec ${userName}, toi et lui, où vous poursuivez l'échange ensemble. Il ne voit pas cette conversation : écris-lui une demande qui se suffit à elle-même.`,
    "Ne mentionne jamais un bot sans avoir besoin de lui : pour en parler, écris son nom sans @.",
  ].join("\n");

/** The employee mentioned other bots in their message: this bot writes to them on their behalf. */
const relayAsk = (userName: string, bots: { name: string }[]) =>
  `${userName} mentioned ${bots.map((b) => `@${b.name}`).join(", ")} in this message: they want you to pass it on. ` +
  `Write to ${bots.length > 1 ? "them" : "it"} now, mentioning ${bots.length > 1 ? "each one" : "it"} (@Name), with a request that stands on its own: ${bots.length > 1 ? "they don't" : "it doesn't"} see this conversation. ` +
  `A group opens with ${userName}, you and ${bots.length > 1 ? "them" : "it"}, where the answer comes. Answer in ${userName}'s language.`;

/** Messages of the direct conversation passed to the bot that opens a group from it. */
const RELAY_EXCERPT = 20;

/**
 * A bot mentioned other bots in a direct conversation: the exchange continues
 * in a group with the employee, the bot and those bots, opened from this
 * conversation (the same group each time for the same bots). The bot's message
 * is posted there, and each mentioned bot answers it.
 */
async function openRelayGroup(opts: {
  originId: string;
  bot: typeof agent.$inferSelect;
  requester: { id: string; name: string };
  targets: { id: string; name: string }[];
  message: MessageDto;
  chain: Chain;
}) {
  const { originId, bot, requester, targets } = opts;
  const wanted = [bot.id, ...targets.map((t) => t.id)];
  // Group already opened from this conversation, still with the employee and these bots.
  const groups = await db
    .select({ id: conversation.id })
    .from(conversation)
    .innerJoin(conversationMember, and(eq(conversationMember.conversationId, conversation.id), eq(conversationMember.userId, requester.id)))
    .where(and(eq(conversation.originId, originId), eq(conversation.kind, "group")))
    .orderBy(desc(conversation.updatedAt));
  const links = groups.length
    ? await db
        .select({ conversationId: conversationAgent.conversationId, agentId: conversationAgent.agentId })
        .from(conversationAgent)
        .where(inArray(conversationAgent.conversationId, groups.map((g) => g.id)))
    : [];
  const existing = groups.find((g) => wanted.every((id) => links.some((l) => l.conversationId === g.id && l.agentId === id)))?.id;

  // What was said in private, for the bot: its new session in the group starts without it.
  const history = (await listMessages(originId, RELAY_EXCERPT * 2)).filter((m) => m.kind !== "event").slice(-RELAY_EXCERPT);
  const excerptText = formatGroupContext(
    history.map((m) => ({ kind: m.kind, text: excerpt(m.text, 2000), authorName: m.author?.name ?? null, authorAgentId: m.author?.kind === "agent" ? m.author.id : null })),
    "",
  );
  const carryOver = `# Contexte\nTu as ouvert ce groupe depuis ta conversation privée avec ${requester.name}, en y sollicitant ${targets.map((t) => `@${t.name}`).join(", ")}. Derniers échanges de cette conversation :\n\n${excerptText}`;

  const groupId = existing ?? crypto.randomUUID();
  if (existing) {
    await db
      .update(conversationAgent)
      .set({ carryOver })
      .where(and(eq(conversationAgent.conversationId, groupId), eq(conversationAgent.agentId, bot.id)));
  } else {
    await db.transaction(async (tx) => {
      await tx.insert(conversation).values({ id: groupId, kind: "group", createdBy: requester.id, originId });
      await tx.insert(conversationMember).values({ conversationId: groupId, userId: requester.id });
      await tx
        .insert(conversationAgent)
        .values(wanted.map((agentId) => ({ conversationId: groupId, agentId, addedBy: requester.id, ...(agentId === bot.id && { carryOver }) })));
    });
    await postEvent(groupId, { type: "group.created", actor: bot.name });
  }
  const relayed = await postMessage(
    { id: crypto.randomUUID(), conversationId: groupId, kind: "bot", authorAgentId: bot.id, text: opts.message.text, data: null },
    agentAuthor(bot),
  );
  await publishToConversation(groupId, { type: "conversation.updated", conversationId: groupId });
  await postEvent(originId, { type: "relay.group", bot: bot.name, bots: targets.map((t) => t.name), conversationId: groupId });
  for (const target of targets) {
    opts.chain.relays++;
    enqueueTurn({ conversationId: groupId, agentId: target.id, triggerId: relayed.id, requestedBy: requester.id, chain: opts.chain });
  }
}

/**
 * What Agora posted here in the bot's name since the last exchange, which its Hermes session never saw
 * (a routine's result, an inbox item for the simple interface, its message to a colleague): told before
 * the new message, so « décale le shooting à vendredi » after a routine's result is understood.
 */
async function outOfSessionContext(conversationId: string, before: Date) {
  const recent = await db
    .select({ kind: message.kind, text: message.text, data: message.data })
    .from(message)
    .where(and(eq(message.conversationId, conversationId), lt(message.createdAt, before), ne(message.kind, "event")))
    .orderBy(desc(message.createdAt))
    .limit(10);
  const posted: string[] = [];
  for (const m of recent) {
    const d = m.data as { outOfSession?: boolean; routine?: { name: string }; relay?: { authorName: string; text: string } } | null;
    if (m.kind !== "bot" || !(d?.outOfSession || d?.routine || d?.relay)) break;
    const quote = d?.relay ? `\n> ${d.relay.authorName}: ${d.relay.text}` : "";
    posted.unshift(d?.routine ? `- Result of your routine "${d.routine.name}": ${m.text}` : `- ${m.text}${quote}`);
  }
  return posted.length ? `Posted in your name in this conversation since your last exchange (you did not see it):\n${posted.join("\n")}\n\n---\n\n` : "";
}

const LIST_PROMPT = [
  "# Showing tasks and routines",
  "When the person asks to see their tasks or routines, answer in one short sentence and end with one of these blocks, alone: the app shows them as a card where each one opens.",
  "```task-list",
  '{"ids": ["<task id>", "…"]}',
  "```",
  "```routine-list",
  '{"ids": ["<routine id>", "…"]}',
  "```",
  "- Only ids listed in your context. A routine you create here is shown by itself: no block for it.",
].join("\n");

/** This conversation's routines, with the ids a ```routine-list``` block takes. */
function routinesContext(list: { id: string; name: string; schedule: string; enabled: boolean }[]) {
  if (!list.length) return "";
  return ["# Routines created in this conversation", ...list.map((r) => `- ${r.id}: ${r.name} (${r.enabled ? r.schedule : "paused"})`)].join("\n");
}

/** The bot's personality (SOUL.md of its Hermes profile), if readable from here. */
async function readSoul(profile: string) {
  try {
    const soul = (await Bun.file(join(profileHome(profile), "SOUL.md")).text()).trim();
    return soul && `# Ta personnalité (SOUL)\n\n${soul}`;
  } catch {
    return "";
  }
}

/** A "Nouveau Bot" takes the name it just gave itself (```bot-name``` or ```bot-profile``` block). */
async function renameOnboarding(bot: typeof agent.$inferSelect, parsed: ReturnType<typeof parseReply>, conversationId: string) {
  if (!bot.onboarding || !parsed.name || parsed.name === bot.name) return bot;
  await db.update(agent).set({ name: parsed.name }).where(eq(agent.id, bot.id));
  // The clients refetch the conversation, the bot and the messages signed with its old name.
  await publishToConversation(conversationId, { type: "conversation.updated", conversationId });
  return { ...bot, name: parsed.name };
}

/** Finishes setting up a "Nouveau Bot" (already renamed by renameOnboarding): SOUL.md written. */
async function finishOnboarding(bot: typeof agent.$inferSelect, parsed: ReturnType<typeof parseReply>, conversationId: string) {
  if (!bot.onboarding || !parsed.profile) return;
  try {
    await writeSoul(bot.hermesProfile, parsed.profile);
    await db.update(agent).set({ onboarding: false }).where(eq(agent.id, bot.id));
    // Named at last: its mail address follows from that name.
    await assignMailbox(bot.id, parsed.profile.name || bot.name).catch((err) => console.error("onboarding: mail address", err));
    // New Hermes session: the old one caches the "Nouveau Bot" identity.
    // Event seen by every member of the bot's conversations: organization language.
    await bumpAgentRevision(bot.id, { type: "agent.ready", name: parsed.profile.name });
    await publishToConversation(conversationId, { type: "conversation.updated", conversationId });
  } catch (err) {
    console.error("onboarding: profile not saved", err);
  }
}
