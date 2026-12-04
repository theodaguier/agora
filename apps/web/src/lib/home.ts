import { useQuery } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { homeSessions, type CodeSession, type HomeWait } from "@agora/core";
import { useState } from "react";
import { allCodeSessionsQuery } from "./code-sessions";
import { conversationsQuery, inboxQuery, pendingMailsQuery } from "./queries";
import type { ConversationSummary, InboxItem, PendingMail } from "./api";

/**
 * Accueil (Figma « Agora v3 · Accueil (validé) »): everything there is to know, from every agent, session
 * and project. What waits for your decision (a session's question, approval, failure or pull request to
 * merge; a mention, a reply, a task given to you; a mail held for an agent), what agents answered you
 * (unread), and what runs.
 */

export type HomeItem =
  | { key: string; at: string; kind: "session"; session: CodeSession; why?: HomeWait }
  | { key: string; at: string; kind: "notification"; item: InboxItem }
  | { key: string; at: string; kind: "mail"; mail: PendingMail }
  | { key: string; at: string; kind: "reply"; conversation: ConversationSummary };

const bySession = (session: CodeSession, why?: HomeWait): HomeItem => ({ key: `s:${session.id}`, at: session.updatedAt, kind: "session", session, why });
const byNotification = (item: InboxItem): HomeItem => ({ key: `n:${item.id}`, at: item.createdAt, kind: "notification", item });
const byMail = (mail: PendingMail): HomeItem => ({ key: `m:${mail.id}`, at: mail.createdAt, kind: "mail", mail });
const byReply = (conversation: ConversationSummary): HomeItem => ({ key: `r:${conversation.id}`, at: conversation.lastAt, kind: "reply", conversation });
const latestFirst = (a: HomeItem, b: HomeItem) => b.at.localeCompare(a.at);

/** Notifications that ask something of you (a task done for you only informs: left out). */
const ASKS = new Set<InboxItem["kind"]>(["mention", "reply", "task.assigned"]);

/**
 * The Accueil's lists. `keep`: items opened here, kept where they were (an unread mention read by opening
 * it) so a row doesn't jump away from under the pointer.
 */
export type HomeList = "waiting" | "replies" | "running" | "pulls";

/** How far back an unread answer still shows: an older one was let go. */
const REPLIES_MS = 7 * 24 * 60 * 60 * 1000;

/** An agent's last word in a conversation not read yet (this week): its answer waits to be read. */
const agentAnswered = (c: ConversationSummary) =>
  c.unread &&
  Date.now() - Date.parse(c.lastAt) < REPLIES_MS &&
  !!c.preview &&
  !c.preview.fromMe &&
  !c.preview.event &&
  !!c.preview.author &&
  c.agents.some((a) => a.name === c.preview!.author);

export function useHome(keep: ReadonlySet<string> = new Set(), pinned?: { item: HomeItem; list: HomeList }) {
  const { user } = useRouteContext({ from: "/app" });
  const sessions = useQuery(allCodeSessionsQuery);
  const inbox = useQuery(inboxQuery());
  const mails = useQuery(pendingMailsQuery);
  const conversations = useQuery(conversationsQuery);
  const h = homeSessions(sessions.data ?? [], user.id);
  const notes = (inbox.data?.items ?? []).filter((i) => !i.read || keep.has(`n:${i.id}`));
  const waiting = [
    ...h.waiting.map((w) => bySession(w.session, w.why)),
    ...notes.filter((i) => ASKS.has(i.kind)).map(byNotification),
    ...(mails.data ?? []).map(byMail),
  ].sort(latestFirst);
  // Not twice: a reply already in « Attend ta décision » (a mention, a reply to you) stays there.
  const asked = new Set(notes.filter((i) => ASKS.has(i.kind)).map((i) => i.conversationId));
  const replies = (conversations.data ?? []).filter((c) => (agentAnswered(c) || keep.has(`r:${c.id}`)) && !asked.has(c.id)).map(byReply).sort(latestFirst);
  const lists: Record<HomeList, HomeItem[]> = { waiting, replies, running: h.running.map((s) => bySession(s)), pulls: h.pulls.map((s) => bySession(s)) };
  // The item open in the panel stays in the list it was opened from: reading a session refreshes it (its pull
  // request merged meanwhile), and it must not jump to another widget under the reader's eyes.
  // Gone from every list (answered, merged): it stays as it was when opened, the panel showing it live.
  const key = pinned?.item.key;
  if (pinned && !lists[pinned.list].some((i) => i.key === key)) {
    const moved = (Object.keys(lists) as HomeList[]).flatMap((l) => lists[l]).find((i) => i.key === key) ?? pinned.item;
    for (const l of Object.keys(lists) as HomeList[]) if (l !== "pulls") lists[l] = lists[l].filter((i) => i.key !== key);
    lists[pinned.list] = [moved, ...lists[pinned.list]].sort(latestFirst);
  }
  return { ...lists, isPending: sessions.isPending || inbox.isPending };
}

/** How many things wait for your decision: the sidebar's and the app icon's count. */
export function useWaitingCount() {
  return useHome().waiting.length;
}

/* ---------- widgets ---------- */

export type HomeWidget = "waiting" | "replies" | "pulls" | "running" | "digest" | "activity" | "plans";

/** In the order of the customize menu: the left column's widgets first, then the right one's. */
export const HOME_WIDGETS: HomeWidget[] = ["running", "replies", "pulls", "waiting", "digest", "activity", "plans"];
/** The left column: what is going on (Théo, 2026-12-04: what waits for a decision is rarer, it goes right). */
export const HOME_LEFT: HomeWidget[] = ["running", "replies", "pulls"];
const DEFAULT: HomeWidget[] = ["running", "replies", "waiting", "digest", "activity", "plans"];
const KEY = "agora.home.widgets";
/** Widgets added after a choice was saved: shown once, then the choice is theirs. */
const ADDED: HomeWidget[] = ["replies"];

function load(): HomeWidget[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    // Saved before ADDED existed (a plain list): those widgets come in.
    if (Array.isArray(saved)) return HOME_WIDGETS.filter((w) => saved.includes(w) || ADDED.includes(w));
    if (saved && Array.isArray(saved.shown) && Array.isArray(saved.known)) {
      const unseen = ADDED.filter((w) => !saved.known.includes(w));
      return HOME_WIDGETS.filter((w) => saved.shown.includes(w) || unseen.includes(w));
    }
  } catch {}
  return DEFAULT;
}

/** The widgets shown on this device, added or removed from the « + » menu. */
export function useHomeWidgets() {
  const [shown, setShown] = useState<HomeWidget[]>(load);
  const toggle = (w: HomeWidget, on: boolean) => {
    const next = on ? HOME_WIDGETS.filter((x) => x === w || shown.includes(x)) : shown.filter((x) => x !== w);
    setShown(next);
    try {
      localStorage.setItem(KEY, JSON.stringify({ shown: next, known: HOME_WIDGETS }));
    } catch {}
  };
  return { shown, toggle };
}
