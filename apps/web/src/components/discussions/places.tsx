import { useQuery } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { useMemo } from "react";
import { FolderIcon } from "@/components/icons";
import { defineMessages, tr, useT } from "@/i18n";
import type { ConversationSummary } from "@/lib/api";
import { dateFormat } from "@/lib/intl";
import { conversationTitle } from "@/lib/participants";
import { conversationsQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

const messages = defineMessages({
  en: {
    general: "General",
    yesterdayAt: (time: string) => `Yesterday, ${time}`,
    bucket: { today: "Today", yesterday: "Yesterday", week: "Previous 7 days", month: "Previous 30 days", older: "Earlier" } as Record<Bucket, string>,
  },
  fr: {
    general: "Général",
    yesterdayAt: (time: string) => `Hier, ${time}`,
    bucket: { today: "Aujourd'hui", yesterday: "Hier", week: "La semaine dernière", month: "Le mois dernier", older: "Plus tôt" },
  },
});

/** A project: a group no other conversation holds (its discussions point to it with `parentId`). */
export const isProject = (c: Pick<ConversationSummary, "kind" | "parentId">) => c.kind === "group" && !c.parentId;

/**
 * Where a conversation is: its own name (« General » for a project's own thread, the other side for a
 * direct one) and the project it belongs to, if any.
 */
export type Place = { conversation: ConversationSummary; name: string; project: ConversationSummary | null; projectName: string | null };

/** Every conversation of the user with its place, by id; `list` keeps the API's order. */
export function usePlaces() {
  const t = useT(messages);
  const { user } = useRouteContext({ from: "/app" });
  const query = useQuery(conversationsQuery);
  const data = query.data;
  const general = t.general;
  const places = useMemo(() => {
    const list = data ?? [];
    const byId = new Map(list.map((c) => [c.id, c]));
    return new Map<string, Place>(
      list.map((c) => {
        const project = isProject(c) ? c : c.parentId ? (byId.get(c.parentId) ?? null) : null;
        return [
          c.id,
          { conversation: c, name: isProject(c) ? general : conversationTitle(c, user.id), project, projectName: project ? conversationTitle(project, user.id) : null },
        ];
      }),
    );
  }, [data, general, user.id]);
  return { ...query, places, me: user.id };
}

/** A project's emoji, or a folder when it has none. */
export function ProjectMark({ project, className }: { project: Pick<ConversationSummary, "emoji">; className?: string }) {
  return project.emoji ? (
    <span aria-hidden className={cn("mr-1 shrink-0 leading-none", className)}>
      {project.emoji}
    </span>
  ) : (
    <FolderIcon aria-hidden className={cn("mr-1 size-3.5 shrink-0", className)} />
  );
}

/** A project's name in a chip: its first word (« SEO » for « SEO E-Do Studio »). */
export const shortName = (name: string) => name.split(/\s+/)[0] || name;

const startOfDay = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
/** Whole days between a date and today (0 today, 1 yesterday). */
const daysAgo = (date: Date) => Math.round((startOfDay(new Date()).getTime() - startOfDay(date).getTime()) / 86_400_000);

export type Bucket = "today" | "yesterday" | "week" | "month" | "older";
const BUCKETS: Bucket[] = ["today", "yesterday", "week", "month", "older"];

const bucketOf = (date: Date): Bucket => {
  const d = daysAgo(date);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 7 ? "week" : d < 30 ? "month" : "older";
};

/** Rows grouped by day as the Figma list: « Today », « Yesterday », the last week, the last month, earlier. Empty groups left out. */
export function groupByDate<T>(rows: T[], dateOf: (row: T) => Date) {
  const labels = tr(messages).bucket;
  return BUCKETS.map((bucket) => ({ bucket, label: labels[bucket], rows: rows.filter((r) => bucketOf(dateOf(r)) === bucket) })).filter((g) => g.rows.length > 0);
}

const clock = (date: Date) => dateFormat({ hour: "2-digit", minute: "2-digit" }).format(date);
const day = (date: Date) =>
  dateFormat({ day: "numeric", month: "short", ...(date.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) }).format(date);

/** A row's time under its day's heading: the hour today and yesterday (the heading says which), the date before. */
export const rowTime = (date: Date) => (daysAgo(date) <= 1 ? clock(date) : day(date));

/** An inbox row's time, with no heading to say the day: « 22:50 », « Yesterday, 22:50 », then the date. */
export function inboxTime(date: Date) {
  const d = daysAgo(date);
  return d <= 0 ? clock(date) : d === 1 ? tr(messages).yesterdayAt(clock(date)) : day(date);
}
