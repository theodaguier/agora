import { useQuery } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { homeSessions, type CodeSession, type HomeWait } from "@agora/core";
import { useState } from "react";
import { allCodeSessionsQuery } from "./code-sessions";
import { inboxQuery, pendingMailsQuery } from "./queries";
import type { InboxItem, PendingMail } from "./api";

/**
 * Accueil (Figma « Agora v3 · Accueil (validé) »): everything there is to know, from every agent, session
 * and project. What waits for your decision (a session's question, approval, failure or pull request to
 * merge; a mention, a reply, a task given to you; a mail held for an agent), and what runs.
 */

export type HomeItem =
  | { key: string; at: string; kind: "session"; session: CodeSession; why?: HomeWait }
  | { key: string; at: string; kind: "notification"; item: InboxItem }
  | { key: string; at: string; kind: "mail"; mail: PendingMail };

const bySession = (session: CodeSession, why?: HomeWait): HomeItem => ({ key: `s:${session.id}`, at: session.updatedAt, kind: "session", session, why });
const byNotification = (item: InboxItem): HomeItem => ({ key: `n:${item.id}`, at: item.createdAt, kind: "notification", item });
const byMail = (mail: PendingMail): HomeItem => ({ key: `m:${mail.id}`, at: mail.createdAt, kind: "mail", mail });
const latestFirst = (a: HomeItem, b: HomeItem) => b.at.localeCompare(a.at);

/** Notifications that ask something of you (a task done for you only informs: left out). */
const ASKS = new Set<InboxItem["kind"]>(["mention", "reply", "task.assigned"]);

/**
 * The Accueil's lists. `keep`: items opened here, kept where they were (an unread mention read by opening
 * it) so a row doesn't jump away from under the pointer.
 */
export type HomeList = "waiting" | "running" | "pulls";

export function useHome(keep: ReadonlySet<string> = new Set(), pinned?: { item: HomeItem; list: HomeList }) {
  const { user } = useRouteContext({ from: "/app" });
  const sessions = useQuery(allCodeSessionsQuery);
  const inbox = useQuery(inboxQuery());
  const mails = useQuery(pendingMailsQuery);
  const h = homeSessions(sessions.data ?? [], user.id);
  const notes = (inbox.data?.items ?? []).filter((i) => !i.read || keep.has(`n:${i.id}`));
  const waiting = [
    ...h.waiting.map((w) => bySession(w.session, w.why)),
    ...notes.filter((i) => ASKS.has(i.kind)).map(byNotification),
    ...(mails.data ?? []).map(byMail),
  ].sort(latestFirst);
  const lists: Record<HomeList, HomeItem[]> = { waiting, running: h.running.map((s) => bySession(s)), pulls: h.pulls.map((s) => bySession(s)) };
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

export type HomeWidget = "waiting" | "pulls" | "running" | "digest" | "activity" | "plans";

/** In the order of the « + » menu; the left column holds what asks for an action, the right one what informs. */
export const HOME_WIDGETS: HomeWidget[] = ["waiting", "running", "digest", "activity", "plans", "pulls"];
export const HOME_LEFT: HomeWidget[] = ["waiting", "pulls"];
const DEFAULT: HomeWidget[] = ["waiting", "running", "digest", "activity", "plans"];
const KEY = "agora.home.widgets";

function load(): HomeWidget[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (Array.isArray(saved)) return saved.filter((w): w is HomeWidget => HOME_WIDGETS.includes(w));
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
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {}
  };
  return { shown, toggle };
}
