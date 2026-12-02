import { codeSessionState, type CodeSession } from "@agora/core";
import type { AgentSummary, ConversationSummary } from "@/lib/api";
import { clockTime } from "@/lib/dates";
import { dateFormat } from "@/lib/intl";

/** Days between a date and today (0: today, 1: yesterday). */
export function daysAgo(date: Date) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return Math.round((today.getTime() - d.getTime()) / 86_400_000);
}

/** « 26 nov. »: a day before yesterday. */
export const shortDay = (date: Date) => dateFormat({ day: "numeric", month: "short" }).format(date);

/** When something last happened, as the list shows it: « 10:44 » today, « Hier », then « 26 nov. ». */
export function activityTime(date: Date, yesterday: string) {
  const diff = daysAgo(date);
  if (diff <= 0) return clockTime(date);
  if (diff === 1) return yesterday;
  return shortDay(date);
}

/** A project: a named group, not inside another one. */
export const isProject = (c: ConversationSummary) => c.kind === "group" && !c.parentId;

/** The project a conversation belongs to: itself for a project's own thread, its parent for a discussion. */
export function projectOf(c: ConversationSummary | undefined, byId: Map<string, ConversationSummary>) {
  if (!c) return null;
  if (c.parentId) return byId.get(c.parentId) ?? null;
  return isProject(c) ? c : null;
}

/** Its sessions still under way: working, or waiting for an answer. */
export const isUnderWay = (s: CodeSession) => {
  const state = codeSessionState(s);
  return state === "running" || state === "waiting";
};

export type AgentWork = {
  agent: AgentSummary;
  /** The last activity of a conversation it is in, null when it is in none. */
  lastAt: string | null;
  /** Your conversations with it, the last active first. */
  conversations: ConversationSummary[];
  /** The projects it is in, the one it last worked in first. */
  projects: ConversationSummary[];
};

/**
 * What each bot does, read from your conversations: where it is, when it last moved. The bots whose
 * conversations moved last come first, the ones never met last (by name).
 */
export function agentsByActivity(agents: AgentSummary[], conversations: ConversationSummary[]): AgentWork[] {
  const sorted = [...conversations].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  const byId = new Map(conversations.map((c) => [c.id, c]));
  return agents
    .map((agent) => {
      const mine = sorted.filter((c) => c.agents.some((a) => a.id === agent.id));
      // A project moves with its discussions: the one where it last worked first.
      const projects = [...new Set(mine.map((c) => projectOf(c, byId)))].filter((p): p is ConversationSummary => !!p && p.agents.some((a) => a.id === agent.id));
      return { agent, lastAt: mine[0]?.lastAt ?? null, conversations: mine, projects };
    })
    .sort((a, b) => (a.lastAt && b.lastAt ? b.lastAt.localeCompare(a.lastAt) : a.lastAt ? -1 : b.lastAt ? 1 : a.agent.name.localeCompare(b.agent.name)));
}
