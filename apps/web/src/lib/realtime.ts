import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import type { ActiveTurn, ConversationDetail, ConversationKind, ConversationSummary, Inbox, Message, PendingApproval } from "./api";
import { codeSessionState, insertMessage, MOOD_MS, removeMessage, type AgentMood, type CodeSessionState, type QueuedMessageDto, type Schedule } from "@agora/core";
import { notifyBotMessage, notifyCodeSession } from "./attention";
import { conversationTitle } from "./participants";
import { applySchedule } from "./availability";
import { applyAgentStatus, applyPresence, presenceQuery } from "./presence";
import type { CodeSession, CodeSessionRef, CodeStep } from "@agora/core";
import { applyCodeSession, applyCodeStep, dropCodeSession, codeSessionsQuery } from "./code-sessions";
import { playSound } from "./sounds";
import { authClient } from "./auth";

/** Delay after which "X is typing" disappears without a new signal. */
const TYPING_MS = 5_000;

type Typing = { userId: string; name: string; until: number };

type State = {
  /** In-progress bot replies, per conversation. */
  turns: Record<string, ActiveTurn[]>;
  typing: Record<string, Typing[]>;
  /** A mood an agent's face shows for a moment (it just finished, failed, was woken), per agent. */
  passing: Record<string, { mood: AgentMood; until: number }>;
};

let state: State = { turns: {}, typing: {}, passing: {} };
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

const EMPTY_TURNS: ActiveTurn[] = [];
const EMPTY_TYPING: Typing[] = [];

export const useTurns = (conversationId: string) =>
  useSyncExternalStore(subscribe, () => state.turns[conversationId] ?? EMPTY_TURNS);

/** Bots replying right now in any of your conversations, as a sorted "id,id" key (stable while it doesn't change). */
const workingKey = () =>
  [...new Set(Object.values(state.turns).flatMap((ts) => ts.flatMap((t) => (t.agentId ? [t.agentId] : []))))].sort().join(",");

export const useWorkingAgents = () => useSyncExternalStore(subscribe, workingKey);

/** Shows `mood` on the agent's face for its MOOD_MS, then lets the face go back to what the agent is doing. */
function passMood(agentId: string | undefined, mood: AgentMood) {
  const ms = MOOD_MS[mood];
  if (!agentId || !ms) return;
  const until = Date.now() + ms;
  set({ ...state, passing: { ...state.passing, [agentId]: { mood, until } } });
  setTimeout(() => {
    if (state.passing[agentId]?.until !== until) return;
    const { [agentId]: _, ...rest } = state.passing;
    set({ ...state, passing: rest });
  }, ms + 20);
}

/**
 * What an agent's face shows from what it is doing in your conversations: a passing mood first, then
 * its reply underway (waiting for an approval: worried; tools running before any text: thinking;
 * writing: focused). Undefined when it does nothing: the caller decides between neutral and sleepy.
 */
function moodOf(agentId: string): AgentMood | "" {
  const p = state.passing[agentId];
  if (p && p.until > Date.now()) return p.mood;
  const turns = Object.values(state.turns).flatMap((ts) => ts.filter((t) => t.agentId === agentId));
  if (!turns.length) return "";
  if (turns.some((t) => t.approval)) return "worried";
  return turns.some((t) => t.text) ? "focused" : turns.some((t) => t.tools.length) ? "thinking" : "focused";
}

export const useAgentActivity = (agentId: string | undefined): AgentMood | undefined =>
  useSyncExternalStore(subscribe, () => (agentId ? moodOf(agentId) : "")) || undefined;

/** A trigger posted in a conversation names its bot: that bot's face shows surprise. */
function wakeFromEvent(qc: QueryClient, m: Message) {
  const ev = m.kind === "event" ? (m.data?.event as { type?: string; bot?: string } | undefined) : undefined;
  if (!ev?.bot || (ev.type !== "webhook.received" && ev.type !== "code.wake")) return;
  const agents = qc.getQueryData<{ id: string; name: string }[]>(["agents"]);
  passMood(agents?.find((a) => a.name === ev.bot)?.id, "surprised");
}

export const useTyping = (conversationId: string) =>
  useSyncExternalStore(subscribe, () => state.typing[conversationId] ?? EMPTY_TYPING);

function updateTurns(conversationId: string, fn: (turns: ActiveTurn[]) => ActiveTurn[]) {
  set({ ...state, turns: { ...state.turns, [conversationId]: fn(state.turns[conversationId] ?? EMPTY_TURNS) } });
}

/**
 * Token bursts are coalesced. Each one is a synchronous store update, and Streamdown's code
 * highlighter calls setState from an effect inside that same commit. React counts those as nested
 * updates and throws minified error #185 once fifty of them pile up before the next macrotask.
 */
const DELTA_MS = 50;
type PendingDelta = { conversationId: string; turnId: string; text: string; timer: ReturnType<typeof setTimeout> };
const pendingDeltas = new Map<string, PendingDelta>();
const deltaKey = (conversationId: string, turnId: string) => `${conversationId}\0${turnId}`;

function appendTurnText(conversationId: string, turnId: string, text: string) {
  if (!text) return;
  updateTurns(conversationId, (ts) => ts.map((t) => (t.turnId === turnId ? { ...t, text: t.text + text } : t)));
}

function flushDelta(key: string) {
  const pending = pendingDeltas.get(key);
  if (!pending) return;
  clearTimeout(pending.timer);
  pendingDeltas.delete(key);
  appendTurnText(pending.conversationId, pending.turnId, pending.text);
}

/** Paints the first token immediately, then at most one update per DELTA_MS for the burst that follows. */
function queueDelta(conversationId: string, turnId: string, text: string) {
  const key = deltaKey(conversationId, turnId);
  const pending = pendingDeltas.get(key);
  if (pending) {
    pending.text += text;
    return;
  }
  appendTurnText(conversationId, turnId, text);
  pendingDeltas.set(key, { conversationId, turnId, text: "", timer: setTimeout(() => flushDelta(key), DELTA_MS) });
}

function flushTurn(conversationId: string, turnId: string) {
  flushDelta(deltaKey(conversationId, turnId));
}

function dropDeltas() {
  for (const pending of pendingDeltas.values()) clearTimeout(pending.timer);
  pendingDeltas.clear();
}

function updateTyping(conversationId: string, fn: (typing: Typing[]) => Typing[]) {
  set({ ...state, typing: { ...state.typing, [conversationId]: fn(state.typing[conversationId] ?? EMPTY_TYPING) } });
}

/** An approval answered: drops its card right away, without waiting for the stream to confirm it. */
export function clearApproval(conversationId: string, turnId: string) {
  updateTurns(conversationId, (ts) => ts.map((t) => (t.turnId === turnId ? { ...t, approval: null } : t)));
}

/**
 * Replies the stream saw end: a GET /conversations/:id that left before `bot.done` still lists
 * them, and seeding them back would leave "working…" on screen until a reload.
 */
const finished = new Set<string>();

/** Replies already started when the conversation is opened (GET /conversations/:id). */
export function seedTurns(conversationId: string, turns: ActiveTurn[]) {
  const known = state.turns[conversationId] ?? EMPTY_TURNS;
  const missing = turns.filter((t) => !finished.has(t.turnId) && !known.some((k) => k.turnId === t.turnId));
  if (missing.length) updateTurns(conversationId, (ts) => [...ts, ...missing]);
}

const kindOf = (qc: QueryClient, conversationId: string): ConversationKind | undefined =>
  qc.getQueryData<ConversationSummary[]>(["conversations"])?.find((c) => c.id === conversationId)?.kind ??
  qc.getQueryData<ConversationDetail>(["conversation", conversationId])?.kind;

/** A group conversation's name, as the sidebar shows it, for a toast to say where; null for a direct one. */
function whereOf(qc: QueryClient, me: string, conversationId: string) {
  const c = qc.getQueryData<ConversationSummary[]>(["conversations"])?.find((x) => x.id === conversationId) ?? qc.getQueryData<ConversationDetail>(["conversation", conversationId]);
  return c && c.kind !== "direct" ? conversationTitle(c, me) : null;
}

/** A reply that asks something back: its answer waits for you. */
const asksBack = (m: Message | undefined) => !!(m?.data?.questions || m?.data?.choices || m?.data?.mcpRequest || m?.data?.skillRequest || m?.data?.botRequest);

/** Replies of yours: ones you asked for, and in a direct conversation with a bot, the ones nobody asked for (routines). */
function yours(qc: QueryClient, me: string, conversationId: string, turn: ActiveTurn | undefined) {
  if (!turn) return false;
  return turn.requestedBy === me || (turn.requestedBy === null && kindOf(qc, conversationId) === "direct");
}

type CodeSeen = { status: CodeSession["status"]; approval: string | null };

/** Last status seen of each Claude Code session, and the approval it was waiting on: sounds ring on a change. */
const codeSeen = new Map<string, CodeSeen>();

const seen = (s: CodeSession): CodeSeen => ({ status: s.status, approval: s.status === "waiting" ? (s.approval?.id ?? null) : null });

/** Last state of each session, as the lists show it: its toast goes on a change. */
const codeStates = new Map<string, CodeSessionState>();

/** Its owner gets a toast when it waits for them, is done, merged or fails, away from their eyes. */
function codeToast(qc: QueryClient, me: string, session: CodeSession) {
  const cached = qc.getQueryData(codeSessionsQuery(session.conversationId).queryKey)?.find((s) => s.id === session.id);
  const before = codeStates.get(session.id) ?? (cached && codeSessionState(cached));
  codeStates.set(session.id, codeSessionState(session));
  if (session.requestedBy === me) notifyCodeSession(session, before);
}

/** Its owner hears it wait for an approval, and finish (or fail) a run they started themselves. */
function codeSound(qc: QueryClient, me: string, session: CodeSession) {
  const cached = qc.getQueryData(codeSessionsQuery(session.conversationId).queryKey)?.find((s) => s.id === session.id);
  const prev = codeSeen.get(session.id) ?? (cached && seen(cached));
  const { approval } = seen(session);
  codeSeen.set(session.id, seen(session));
  if (session.requestedBy !== me) return;
  if (approval && approval !== prev?.approval) return void playSound("attention", `code:${approval}`);
  if (prev?.status !== "running") return;
  if (session.status === "failed") void playSound("error", `code:${session.id}:${session.updatedAt}`);
  // Started by a bot, its bot reports the result in its reply.
  else if ((session.status === "idle" || session.status === "done") && !session.agentId) void playSound("reply", `code:${session.id}:${session.updatedAt}`);
}

type ServerEvent =
  | { type: "message.created"; conversationId: string; message: Message }
  | { type: "message.deleted"; conversationId: string; messageId: string }
  | { type: "conversation.updated" | "conversation.removed"; conversationId: string }
  | { type: "read"; conversationId: string; userId: string }
  | { type: "typing"; conversationId: string; userId: string; name: string }
  | { type: "pins.changed"; conversationId: string }
  | { type: "queue.updated"; conversationId: string; items: QueuedMessageDto[] }
  | { type: "bot.started"; conversationId: string; turnId: string; agentId: string; requestedBy: string | null; startedAt?: string }
  | { type: "bot.delta"; conversationId: string; turnId: string; text: string }
  | { type: "bot.tool"; conversationId: string; turnId: string; name: string; status: string }
  | { type: "bot.approval"; conversationId: string; turnId: string; approval: PendingApproval | null }
  | { type: "bot.done"; conversationId: string; turnId: string; messageId: string | null }
  | { type: "bot.error"; conversationId: string; turnId: string }
  | { type: "bot.code"; conversationId: string; turnId: string; session: CodeSessionRef }
  | { type: "code.session"; conversationId: string; session: CodeSession }
  | { type: "code.step"; conversationId: string; sessionId: string; step: CodeStep }
  | { type: "code.removed"; conversationId: string; sessionId: string };

/** Events that do not belong to a conversation. */
type GlobalEvent =
  | { type: "presence"; userId: string; online: boolean; lastSeenAt: string | null }
  | { type: "agent.status"; agentId: string; working: boolean }
  | { type: "availability"; userId: string; schedule: Schedule }
  | { type: "tasks.changed"; userIds: string[] }
  | { type: "digest.ready"; id: string }
  | { type: "inbox.changed" }
  | { type: "session.changed" };

function apply(qc: QueryClient, me: string, ev: ServerEvent | GlobalEvent) {
  if (ev.type === "presence") return applyPresence(qc, ev.userId, { online: ev.online, lastSeenAt: ev.lastSeenAt });
  if (ev.type === "agent.status") return applyAgentStatus(qc, ev.agentId, ev.working);
  if (ev.type === "availability") {
    applySchedule(qc, ev.userId, ev.schedule);
    // The editor (settings, admin) shows the absences' notes, which the event leaves out.
    return void qc.invalidateQueries({ queryKey: ["availability", ev.userId] });
  }
  // Also refreshes the admin's recap settings (["digest", "config"]).
  if (ev.type === "digest.ready") return void qc.invalidateQueries({ queryKey: ["digest"] });
  // An admin changed the account's interface or role: the session is read again, and the shell follows it.
  if (ev.type === "session.changed") {
    authClient.$store.notify("$sessionSignal");
    // Imported when needed: the router's module loads the screens.
    void import("@/router").then(({ router }) => router.invalidate());
    return;
  }
  if (ev.type === "inbox.changed") {
    // A mention, a reply, a task: what lands in the inbox rings (reading it changes the inbox too, and stays silent).
    const before = qc.getQueryData<Inbox>(["inbox", "all"])?.unread;
    void qc.invalidateQueries({ queryKey: ["inbox"] }).then(() => {
      const after = qc.getQueryData<Inbox>(["inbox", "all"])?.unread;
      if (before !== undefined && after !== undefined && after > before) void playSound("message", `inbox:${after}`);
    });
    return;
  }
  if (ev.type === "tasks.changed") {
    qc.invalidateQueries({ queryKey: ["tasks"] });
    // Profiles show what each person is working on.
    for (const id of ev.userIds) qc.invalidateQueries({ queryKey: ["user", id] });
    return;
  }
  const cid = ev.conversationId;
  switch (ev.type) {
    case "message.created": {
      qc.setQueryData<Message[]>(["messages", cid], (old) => old && insertMessage(old, ev.message));
      wakeFromEvent(qc, ev.message);
      const author = ev.message.author;
      if (author?.kind === "user") updateTyping(cid, (ts) => ts.filter((t) => t.userId !== author.id));
      // Someone else's message in a direct conversation; in a group, only what reaches the inbox rings.
      if (author?.kind === "user" && author.id !== me && kindOf(qc, cid) !== "group") void playSound("message", ev.message.id);
      // A bot's answer for you, in a conversation you are not looking at.
      if (author?.kind === "agent") {
        const turn = state.turns[cid]?.find((t) => t.turnId === ev.message.data?.turn?.id);
        if (yours(qc, me, cid, turn) || kindOf(qc, cid) === "direct") notifyBotMessage(cid, ev.message, whereOf(qc, me, cid));
        // The sidebar lists the bots that spoke last.
        qc.invalidateQueries({ queryKey: ["agents"], exact: true });
      }
      qc.invalidateQueries({ queryKey: ["conversations"] });
      return;
    }
    case "message.deleted":
      // A response already in flight may still contain the deleted message or its quotes.
      // Cancel before updating the cache; the replacement GET starts after the deletion committed.
      void qc.cancelQueries({ queryKey: ["messages", cid], exact: true }, { revert: false });
      qc.setQueryData<Message[]>(["messages", cid], (old) => old && removeMessage(old, ev.messageId));
      qc.invalidateQueries({ queryKey: ["messages", cid], exact: true });
      // Its pins went with it, and the list shows the last message.
      qc.invalidateQueries({ queryKey: ["pins", cid] });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      return;
    case "conversation.updated":
      qc.invalidateQueries({ queryKey: ["conversations"] });
      qc.invalidateQueries({ queryKey: ["conversation", cid] });
      qc.invalidateQueries({ queryKey: ["agents"] });
      // A bot renamed: its profile, and the messages carry its name.
      qc.invalidateQueries({ queryKey: ["agent"] });
      qc.invalidateQueries({ queryKey: ["messages", cid] });
      return;
    case "conversation.removed":
      qc.invalidateQueries({ queryKey: ["conversations"] });
      qc.invalidateQueries({ queryKey: ["conversation", cid] });
      return;
    case "pins.changed":
      qc.invalidateQueries({ queryKey: ["pins", cid] });
      return;
    case "queue.updated":
      qc.setQueryData<QueuedMessageDto[]>(["queue", cid], ev.items);
      return;
    case "read":
      if (ev.userId === me) qc.invalidateQueries({ queryKey: ["conversations"] });
      return;
    case "typing":
      if (ev.userId === me) return;
      updateTyping(cid, (ts) => [...ts.filter((t) => t.userId !== ev.userId), { userId: ev.userId, name: ev.name, until: Date.now() + TYPING_MS }]);
      setTimeout(() => updateTyping(cid, (ts) => ts.filter((t) => t.until > Date.now())), TYPING_MS + 50);
      return;
    case "bot.started":
      updateTurns(cid, (ts) =>
        ts.some((t) => t.turnId === ev.turnId) ? ts : [...ts, { turnId: ev.turnId, startedAt: ev.startedAt, agentId: ev.agentId, requestedBy: ev.requestedBy, text: "", tools: [] }],
      );
      return;
    case "bot.delta":
      queueDelta(cid, ev.turnId, ev.text);
      return;
    case "bot.tool":
      flushTurn(cid, ev.turnId);
      updateTurns(cid, (ts) => ts.map((t) => (t.turnId === ev.turnId ? { ...t, tools: [...t.tools, { name: ev.name, status: ev.status }] } : t)));
      return;
    case "bot.approval":
      flushTurn(cid, ev.turnId);
      updateTurns(cid, (ts) => ts.map((t) => (t.turnId === ev.turnId ? { ...t, approval: ev.approval } : t)));
      if (ev.approval && state.turns[cid]?.find((t) => t.turnId === ev.turnId)?.requestedBy === me) void playSound("attention", ev.approval.id);
      return;
    case "bot.code":
      // The text written until now: the card goes after it.
      flushTurn(cid, ev.turnId);
      updateTurns(cid, (ts) => ts.map((t) => (t.turnId === ev.turnId ? { ...t, codeSessions: [...(t.codeSessions ?? []), ev.session] } : t)));
      return;
    case "code.session":
      codeSound(qc, me, ev.session);
      codeToast(qc, me, ev.session);
      applyCodeSession(qc, ev.session);
      return;
    case "code.step":
      applyCodeStep(qc, cid, ev.sessionId, ev.step);
      return;
    case "code.removed":
      codeSeen.delete(ev.sessionId);
      codeStates.delete(ev.sessionId);
      dropCodeSession(qc, cid, ev.sessionId);
      return;
    case "bot.done":
    case "bot.error": {
      if (!finished.has(ev.turnId) && yours(qc, me, cid, state.turns[cid]?.find((t) => t.turnId === ev.turnId))) {
        if (ev.type === "bot.error") void playSound("error", ev.turnId);
        else if (ev.messageId)
          void playSound(asksBack(qc.getQueryData<Message[]>(["messages", cid])?.find((m) => m.id === ev.messageId)) ? "attention" : "reply", ev.turnId);
      }
      flushTurn(cid, ev.turnId);
      finished.add(ev.turnId);
      const ended = state.turns[cid]?.find((t) => t.turnId === ev.turnId);
      updateTurns(cid, (ts) => ts.filter((t) => t.turnId !== ev.turnId));
      passMood(ended?.agentId, ev.type === "bot.error" ? "worried" : "happy");
      // The reply was lost on the way (a refetch that left before it overwrote it): fetch it.
      if (ev.type === "bot.done" && ev.messageId && !qc.getQueryData<Message[]>(["messages", cid])?.some((m) => m.id === ev.messageId))
        qc.invalidateQueries({ queryKey: ["messages", cid] });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      // The turn may have created or removed a routine.
      qc.invalidateQueries({ queryKey: ["routines", cid] });
      return;
    }
  }
}

const EVENT_TYPES = [
  "message.created",
  "message.deleted",
  "conversation.updated",
  "conversation.removed",
  "read",
  "typing",
  "pins.changed",
  "queue.updated",
  "bot.started",
  "bot.delta",
  "bot.tool",
  "bot.approval",
  "bot.done",
  "bot.error",
  "bot.code",
  "code.session",
  "code.step",
  "code.removed",
  "presence",
  "agent.status",
  "availability",
  "tasks.changed",
  "digest.ready",
  "inbox.changed",
  "session.changed",
] as const;

/** The server pings every 25 s: past this silence the stream is dead (sleep, network change, a proxy dropping it). */
const SILENCE_MS = 60_000;

/**
 * A single SSE stream per tab. No server-side replay: on each
 * reconnect we start over from REST data and drop in-progress replies.
 *
 * EventSource gives up for good when a reconnection gets an HTTP error (a 502 while
 * the API restarts), and never notices a connection that silently died: both left
 * the tab deaf until a reload. So the stream is reopened here, with a growing delay.
 */
export function useEvents(me: string) {
  const qc = useQueryClient();
  useEffect(() => {
    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let connectedOnce = false;
    let lastEvent = Date.now();

    const connect = () => {
      clearTimeout(retry);
      source?.close();
      const current = new EventSource("/api/events", { withCredentials: true });
      source = current;
      lastEvent = Date.now();
      current.addEventListener("ready", () => {
        lastEvent = Date.now();
        attempt = 0;
        if (connectedOnce) {
          dropDeltas();
          set({ turns: {}, typing: {}, passing: {} });
          qc.invalidateQueries({ queryKey: ["conversations"] });
          qc.invalidateQueries({ queryKey: ["conversation"] });
          qc.invalidateQueries({ queryKey: ["messages"] });
          // Claude Code steps streamed while the tab was away.
          qc.invalidateQueries({ queryKey: ["code-sessions"] });
          qc.invalidateQueries({ queryKey: ["code-session"] });
          qc.invalidateQueries({ queryKey: presenceQuery.queryKey });
        }
        connectedOnce = true;
      });
      current.addEventListener("ping", () => (lastEvent = Date.now()));
      for (const type of EVENT_TYPES) {
        current.addEventListener(type, (e) => {
          lastEvent = Date.now();
          try {
            apply(qc, me, JSON.parse((e as MessageEvent<string>).data) as ServerEvent | GlobalEvent);
          } catch (err) {
            console.error("events", err);
          }
        });
      }
      current.addEventListener("error", () => {
        if (source !== current) return;
        drop();
        retry = setTimeout(connect, Math.min(30_000, 1000 * 2 ** attempt++));
      });
    };

    const drop = () => {
      source?.close();
      source = null;
    };

    // Timestamps rather than a timer per event: after a sleep, the check runs as soon as the machine wakes.
    const watchdog = setInterval(() => {
      if (source && Date.now() - lastEvent > SILENCE_MS) connect();
    }, 10_000);
    /** Back on the network or on the tab: no need to wait for the retry delay. */
    const wake = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (!source || Date.now() - lastEvent > SILENCE_MS) connect();
    };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    connect();
    return () => {
      clearInterval(watchdog);
      clearTimeout(retry);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
      drop();
      dropDeltas();
    };
  }, [qc, me]);
}
