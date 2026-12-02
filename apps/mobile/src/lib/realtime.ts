import { codeSessionState, insertMessage, MOOD_MS, removeMessage, type AgentMood, type CodeSession, type CodeSessionState, type CodeSessionRef, type CodeStep, type Schedule } from "@agora/core";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { fetch } from "expo/fetch";
import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { apiUrl, authHeaders } from "./api";
import { applyCodeSession, applyCodeStep, codeSessionsQuery, dropCodeSession } from "./code-sessions";
import { demoEvents, isDemo } from "./demo";
import { presenceQuery } from "./presence";
import type { ActiveTurn, ConversationDetail, ConversationSummary, Message, PendingApproval } from "./types";

/*
 * apps/web/src/lib/realtime.ts: same store and same event handling. The stream is read with
 * expo/fetch (React Native has no EventSource, and the session travels in a header), and it is
 * closed while the app is in the background, reopened when it comes back.
 */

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

/** A step of a bot's reply, for what reacts to it as it happens (the open thread's haptics). */
export type TurnEvent = Extract<ServerEvent, { type: `bot.${string}` }>;
const turnListeners = new Set<(ev: TurnEvent) => void>();

/** Calls `fn` on each step of the replies in `conversationId`; returns the unsubscribe. */
export function onTurnEvent(conversationId: string, fn: (ev: TurnEvent) => void) {
  const l = (ev: TurnEvent) => ev.conversationId === conversationId && fn(ev);
  turnListeners.add(l);
  return () => void turnListeners.delete(l);
}

/**
 * What happens away from your eyes (apps/web/src/lib/attention.tsx): a session of yours reached a state
 * worth telling, or a bot answered you. components/attention-toasts.tsx turns them into toasts,
 * unless what they are about is on screen.
 */
export type AttentionEvent =
  | { kind: "code"; session: CodeSession; state: "waiting" | "finished" | "merged" | "failed" }
  | { kind: "message"; conversationId: string; message: Message };
const attentionListeners = new Set<(ev: AttentionEvent) => void>();

export function onAttention(fn: (ev: AttentionEvent) => void) {
  attentionListeners.add(fn);
  return () => void attentionListeners.delete(fn);
}

const tell = (ev: AttentionEvent) => attentionListeners.forEach((l) => l(ev));

const kindOf = (qc: QueryClient, conversationId: string) =>
  qc.getQueryData<ConversationSummary[]>(["conversations"])?.find((c) => c.id === conversationId)?.kind ??
  qc.getQueryData<ConversationDetail>(["conversation", conversationId])?.kind;

/** Replies of yours: ones you asked for, and in a direct conversation with a bot, the ones nobody asked for (routines). */
const yours = (qc: QueryClient, me: string, conversationId: string, turn: ActiveTurn | undefined) =>
  !!turn && (turn.requestedBy === me || (turn.requestedBy === null && kindOf(qc, conversationId) === "direct"));

/** Last state of each session, as the lists show it: its toast goes on a change. */
const codeStates = new Map<string, CodeSessionState>();
const TOLD = new Set<CodeSessionState>(["waiting", "finished", "merged", "failed"]);

function codeAttention(qc: QueryClient, me: string, session: CodeSession) {
  const cached = qc.getQueryData(codeSessionsQuery(session.conversationId).queryKey)?.find((s) => s.id === session.id);
  const before = codeStates.get(session.id) ?? (cached && codeSessionState(cached));
  const state = codeSessionState(session);
  codeStates.set(session.id, state);
  if (session.requestedBy === me && before && before !== state && TOLD.has(state)) tell({ kind: "code", session, state: state as "waiting" | "finished" | "merged" | "failed" });
}

const EMPTY_TURNS: ActiveTurn[] = [];
const EMPTY_TYPING: Typing[] = [];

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

/** apps/web/src/lib/realtime.ts `moodOf`: a passing mood, then the reply underway; "" when idle. */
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
  passMood(qc.getQueryData<{ id: string; name: string }[]>(["agents"])?.find((a) => a.name === ev.bot)?.id, "surprised");
}

export const useTurns = (conversationId: string) => useSyncExternalStore(subscribe, () => state.turns[conversationId] ?? EMPTY_TURNS);

export const useTyping = (conversationId: string) => useSyncExternalStore(subscribe, () => state.typing[conversationId] ?? EMPTY_TYPING);

function updateTurns(conversationId: string, fn: (turns: ActiveTurn[]) => ActiveTurn[]) {
  set({ ...state, turns: { ...state.turns, [conversationId]: fn(state.turns[conversationId] ?? EMPTY_TURNS) } });
}

/**
 * Token bursts are coalesced, same as the web client. Each one is a synchronous store update, and
 * React counts a setState from an effect inside that commit as a nested update. Past fifty of those
 * before the next macrotask it throws minified error #185.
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

/** An approval answered from this phone: closed right away, without waiting for the stream's `bot.approval`. */
export function clearApproval(conversationId: string, turnId: string, approvalId: string) {
  updateTurns(conversationId, (ts) => ts.map((t) => (t.turnId === turnId && t.approval?.id === approvalId ? { ...t, approval: null } : t)));
}

type ServerEvent =
  | { type: "message.created"; conversationId: string; message: Message }
  | { type: "message.deleted"; conversationId: string; messageId: string }
  | { type: "conversation.updated" | "conversation.removed"; conversationId: string }
  | { type: "read"; conversationId: string; userId: string }
  | { type: "typing"; conversationId: string; userId: string; name: string }
  | { type: "pins.changed"; conversationId: string }
  | { type: "bot.started"; conversationId: string; turnId: string; agentId: string; requestedBy: string | null }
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

type Snapshot = { users: Record<string, { online: boolean; lastSeenAt: string | null }>; workingAgents: string[]; schedules: Record<string, Schedule> };

function apply(qc: QueryClient, me: string, ev: ServerEvent | GlobalEvent) {
  const snapshot = (fn: (old: Snapshot) => Snapshot) => qc.setQueryData<Snapshot>(presenceQuery.queryKey, (old) => old && fn(old));
  if (ev.type === "presence") return snapshot((old) => ({ ...old, users: { ...old.users, [ev.userId]: { online: ev.online, lastSeenAt: ev.lastSeenAt } } }));
  if (ev.type === "agent.status")
    return snapshot((old) => {
      const others = old.workingAgents.filter((id) => id !== ev.agentId);
      return { ...old, workingAgents: ev.working ? [...others, ev.agentId] : others };
    });
  if (ev.type === "availability") return snapshot((old) => ({ ...old, schedules: { ...old.schedules, [ev.userId]: ev.schedule } }));
  if (ev.type === "digest.ready") return void qc.invalidateQueries({ queryKey: ["digest"] });
  if (ev.type === "inbox.changed") return void qc.invalidateQueries({ queryKey: ["inbox"] });
  // An admin changed the account's interface or role.
  if (ev.type === "session.changed") return void qc.invalidateQueries({ queryKey: ["session"] });
  if (ev.type === "tasks.changed") {
    qc.invalidateQueries({ queryKey: ["tasks"] });
    for (const id of ev.userIds) qc.invalidateQueries({ queryKey: ["user", id] });
    return;
  }
  const cid = ev.conversationId;
  if (ev.type.startsWith("bot.")) for (const l of turnListeners) l(ev as TurnEvent);
  switch (ev.type) {
    case "message.created": {
      qc.setQueryData<Message[]>(["messages", cid], (old) => old && insertMessage(old, ev.message));
      wakeFromEvent(qc, ev.message);
      const author = ev.message.author;
      if (author?.kind === "user") updateTyping(cid, (ts) => ts.filter((t) => t.userId !== author.id));
      // A bot's answer for you: a turn you started, or a direct conversation.
      if (author?.kind === "agent" && ev.message.kind === "bot") {
        const turn = state.turns[cid]?.find((t) => t.turnId === ev.message.data?.turn?.id);
        if (yours(qc, me, cid, turn) || kindOf(qc, cid) === "direct") tell({ kind: "message", conversationId: cid, message: ev.message });
      }
      qc.invalidateQueries({ queryKey: ["conversations"] });
      return;
    }
    case "message.deleted":
      qc.setQueryData<Message[]>(["messages", cid], (old) => old && removeMessage(old, ev.messageId));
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
        ts.some((t) => t.turnId === ev.turnId) ? ts : [...ts, { turnId: ev.turnId, agentId: ev.agentId, requestedBy: ev.requestedBy, text: "", tools: [] }],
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
      return;
    case "bot.code":
      // The text written until now: the card goes after it.
      flushTurn(cid, ev.turnId);
      updateTurns(cid, (ts) => ts.map((t) => (t.turnId === ev.turnId ? { ...t, codeSessions: [...(t.codeSessions ?? []), ev.session] } : t)));
      return;
    case "code.session":
      codeAttention(qc, me, ev.session);
      applyCodeSession(qc, ev.session);
      return;
    case "code.step":
      applyCodeStep(qc, cid, ev.sessionId, ev.step);
      return;
    case "code.removed":
      codeStates.delete(ev.sessionId);
      dropCodeSession(qc, cid, ev.sessionId);
      return;
    case "bot.done":
    case "bot.error":
      flushTurn(cid, ev.turnId);
      finished.add(ev.turnId);
      passMood(state.turns[cid]?.find((t) => t.turnId === ev.turnId)?.agentId, ev.type === "bot.error" ? "worried" : "happy");
      updateTurns(cid, (ts) => ts.filter((t) => t.turnId !== ev.turnId));
      // The reply was lost on the way (a refetch that left before it overwrote it): fetch it.
      if (ev.type === "bot.done" && ev.messageId && !qc.getQueryData<Message[]>(["messages", cid])?.some((m) => m.id === ev.messageId))
        qc.invalidateQueries({ queryKey: ["messages", cid] });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      qc.invalidateQueries({ queryKey: ["routines", cid] });
      return;
  }
}

/** After a reconnection: start over from the REST data and drop in-progress replies (no server-side replay). */
function resync(qc: QueryClient) {
  dropDeltas();
  set({ turns: {}, typing: {}, passing: {} });
  qc.invalidateQueries({ queryKey: ["conversations"] });
  qc.invalidateQueries({ queryKey: ["conversation"] });
  qc.invalidateQueries({ queryKey: ["messages"] });
  // Claude Code steps streamed while the app was away.
  qc.invalidateQueries({ queryKey: ["code-sessions"] });
  qc.invalidateQueries({ queryKey: ["code-session"] });
  qc.invalidateQueries({ queryKey: presenceQuery.queryKey });
  // A recap written meanwhile opens by itself (components/announcements.tsx).
  qc.invalidateQueries({ queryKey: ["digest"] });
}

/** Reads one SSE stream until it ends or is aborted; `onEvent(type, data)` for each event. */
async function readStream(signal: AbortSignal, onEvent: (type: string, data: string) => void) {
  if (isDemo(apiUrl(""))) return demoEvents(signal, onEvent);
  const res = await fetch(apiUrl("/events"), { headers: { Accept: "text/event-stream", ...authHeaders() }, signal });
  if (!res.ok || !res.body) throw new Error(`events: ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    // Events are separated by a blank line; each has "event:" and "data:" lines.
    let end: number;
    while ((end = buffer.search(/\r?\n\r?\n/)) >= 0) {
      const chunk = buffer.slice(0, end);
      buffer = buffer.slice(end).replace(/^\r?\n\r?\n/, "");
      let type = "message";
      const data: string[] = [];
      for (const line of chunk.split(/\r?\n/)) {
        if (line.startsWith("event:")) type = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      onEvent(type, data.join("\n"));
    }
  }
}

/** The server pings every 25 s: past this silence the stream is dead (network change, a proxy dropping it). */
const SILENCE_MS = 60_000;

/**
 * A single SSE stream for the instance, while the app is in the foreground. Reconnects with
 * a growing delay; every reconnection resyncs from REST, as on the web.
 */
export function useEvents(me: string) {
  const qc = useQueryClient();
  useEffect(() => {
    let controller: AbortController | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let connectedOnce = false;
    let active = AppState.currentState === "active";
    let lastEvent = Date.now();

    const connect = () => {
      if (!active || controller) return;
      const current = new AbortController();
      controller = current;
      lastEvent = Date.now();
      readStream(current.signal, (type, data) => {
        lastEvent = Date.now();
        if (type === "ping") return;
        if (type === "ready") {
          if (connectedOnce) resync(qc);
          connectedOnce = true;
          attempt = 0;
          return;
        }
        try {
          apply(qc, me, JSON.parse(data) as ServerEvent | GlobalEvent);
        } catch (err) {
          console.error("events", err);
        }
      })
        .catch(() => {})
        .finally(() => {
          if (controller !== current) return;
          controller = null;
          if (!active) return;
          const delay = Math.min(30_000, 1000 * 2 ** attempt);
          attempt += 1;
          retry = setTimeout(connect, delay);
        });
    };

    const stop = () => {
      clearTimeout(retry);
      controller?.abort();
      controller = null;
    };

    // A stream that went quiet without ending (the phone changed network) never errors: abort it, `finally` reconnects.
    // The demo's stream has no ping.
    const watchdog = setInterval(() => {
      if (controller && !isDemo(apiUrl("")) && Date.now() - lastEvent > SILENCE_MS) controller.abort();
    }, 10_000);

    const sub = AppState.addEventListener("change", (s) => {
      const next = s === "active";
      if (next === active) return;
      active = next;
      if (active) {
        // Whatever happened in the background was missed: start from REST again.
        if (connectedOnce) resync(qc);
        connect();
      } else stop();
    });
    connect();
    return () => {
      clearInterval(watchdog);
      sub.remove();
      active = false;
      stop();
      dropDeltas();
    };
  }, [qc, me]);
}
