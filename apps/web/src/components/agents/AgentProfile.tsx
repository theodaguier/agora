import { Link } from "@tanstack/react-router";
import { codeSessionState, codeStatusText, type CodeSession } from "@agora/core";
import { codeSessions } from "@agora/core/i18n";
import { useState, type ReactNode } from "react";
import { AgentAvatar } from "@/components/AgentAvatar";
import { AgentSheet } from "@/components/AgentSheet";
import { STATE_TONE } from "@/components/CodeSessionMarks";
import { FolderIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Item, ItemActions, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item";
import { defineMessages, useT } from "@/i18n";
import type { ConversationSummary } from "@/lib/api";
import { numberFormat } from "@/lib/intl";
import { conversationTitle } from "@/lib/participants";
import { cn } from "@/lib/utils";
import { activityTime, daysAgo, projectOf, shortDay, type AgentWork } from "./agent-data";
import { AgentComposer } from "./AgentComposer";

const messages = defineMessages({
  en: {
    settings: "Settings",
    worksIn: "Works in",
    underWay: "In progress",
    recent: "Recent discussions",
    general: "General",
    direct: "Direct messages",
    yesterday: "Yesterday",
    activeToday: "active today",
    activeYesterday: "active yesterday",
    activeOn: (day: string) => `active on ${day}`,
    inProjects: (n: number) => (n === 1 ? "in 1 project" : `in ${n} projects`),
    messageCount: (n: string, one: boolean) => (one ? `${n} message` : `${n} messages`),
    where: (project: string, when: string) => `${project}, ${when}`,
  },
  fr: {
    settings: "Réglages",
    worksIn: "Travaille dans",
    underWay: "En cours",
    recent: "Discussions récentes",
    general: "Général",
    direct: "Messages directs",
    yesterday: "Hier",
    activeToday: "actif aujourd'hui",
    activeYesterday: "actif hier",
    activeOn: (day: string) => `actif le ${day}`,
    inProjects: (n: number) => (n === 1 ? "dans 1 projet" : `dans ${n} projets`),
    messageCount: (n: string, one: boolean) => (one ? `${n} message` : `${n} messages`),
    where: (project: string, when: string) => `${project}, ${when}`,
  },
});

const RECENT = 5;

/** A project's mark: its emoji, a folder without one. */
function ProjectMark({ project, className }: { project: ConversationSummary; className?: string }) {
  return project.emoji ? <span className={cn("mr-1 leading-none", className)}>{project.emoji}</span> : <FolderIcon className={cn("mr-1 size-3.5 text-muted-foreground", className)} />;
}

/** A section of the profile: its label (and count), then its content. */
function Section({ label, count, children }: { label: string; count?: number; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 px-1 text-sm font-medium">
        {label}
        {count !== undefined && <span className="font-normal text-muted-foreground tabular-nums">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

/** Rows in a card, as the Figma's « En cours » and « Discussions récentes ». */
function RowsCard({ children }: { children: ReactNode }) {
  return (
    <Card className="gap-0 p-1">
      <ItemGroup className="gap-0 has-data-[size=sm]:gap-0">{children}</ItemGroup>
    </Card>
  );
}

/**
 * Figma « V3 · Agents » (749:1120), the right pane: the bot's orb, name and what it has been doing
 * (from your conversations), the projects it works in, its code sessions under way, its recent
 * discussions, then a composer that starts a new discussion with it.
 */
export function AgentProfile({
  work,
  sessions,
  byId,
  me,
  admin,
}: {
  work: AgentWork;
  /** Its code sessions under way. */
  sessions: CodeSession[];
  byId: Map<string, ConversationSummary>;
  me: string;
  admin: boolean;
}) {
  const t = useT(messages);
  const cs = useT(codeSessions);
  const { agent, lastAt, projects, conversations } = work;
  const [editing, setEditing] = useState(false);

  const activeLine = (() => {
    if (!lastAt) return null;
    const date = new Date(lastAt);
    const diff = daysAgo(date);
    return diff <= 0 ? t.activeToday : diff === 1 ? t.activeYesterday : t.activeOn(shortDay(date));
  })();
  const written = agent.messageCount ? t.messageCount(numberFormat().format(agent.messageCount), agent.messageCount === 1) : null;
  const facts = [written, activeLine, projects.length ? t.inProjects(projects.length) : null].filter(Boolean).join(", ");
  const summary = facts ? facts.charAt(0).toUpperCase() + facts.slice(1) : agent.role;

  /** « etouch, hier » after a row: its project, then when; just when outside a project. */
  const where = (conversationId: string, at: string) => {
    const when = activityTime(new Date(at), t.yesterday);
    const project = projectOf(byId.get(conversationId), byId);
    if (!project) return when;
    return (
      <>
        <ProjectMark project={project} />
        {t.where(conversationTitle(project, me), when.charAt(0).toLowerCase() + when.slice(1))}
      </>
    );
  };

  const recent = conversations.slice(0, RECENT);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-6">
        <div className="mx-auto flex w-full max-w-165 flex-col gap-7 pt-10 pb-6">
          <header className="flex items-center gap-4">
            <AgentAvatar agent={agent} className="size-13" lively />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h2 className="truncate text-[22px] leading-tight font-semibold">{agent.name}</h2>
              {summary && <p className="truncate text-sm text-muted-foreground">{summary}</p>}
            </div>
            {admin && (
              <>
                <Button variant="secondary" className="self-start" onClick={() => setEditing(true)}>
                  {t.settings}
                </Button>
                <AgentSheet agentId={agent.id} open={editing} onOpenChange={setEditing} />
              </>
            )}
          </header>

          {projects.length > 0 && (
            <Section label={t.worksIn}>
              <div className="flex flex-wrap gap-1.5">
                {projects.map((p) => (
                  <Button key={p.id} variant="secondary" size="sm" nativeButton={false} render={<Link to="/p/$projectId" params={{ projectId: p.id }} />} className="font-normal">
                    <ProjectMark project={p} />
                    {conversationTitle(p, me)}
                  </Button>
                ))}
              </div>
            </Section>
          )}

          {sessions.length > 0 && (
            <Section label={t.underWay} count={sessions.length}>
              <RowsCard>
                {sessions.map((s) => {
                  const state = codeSessionState(s);
                  const doing = state === "running" ? (s.activity ?? cs.states.running) : codeStatusText(cs, s);
                  const project = projectOf(byId.get(s.conversationId), byId);
                  return (
                    <Item
                      key={s.id}
                      size="sm"
                      render={<Link to="/c/$conversationId/code/$sessionId" params={{ conversationId: s.conversationId, sessionId: s.id }} />}
                    >
                      <ItemContent className="min-w-0">
                        <ItemTitle className="w-full truncate font-normal">{s.title}</ItemTitle>
                      </ItemContent>
                      <ItemActions className="min-w-0 gap-2.5 text-xs text-muted-foreground">
                        <span className={cn("max-w-40 truncate", STATE_TONE[state])}>{doing}</span>
                        {project && (
                          <span className="flex shrink-0 items-center gap-1">
                            <ProjectMark project={project} />
                            {project.title}
                          </span>
                        )}
                      </ItemActions>
                    </Item>
                  );
                })}
              </RowsCard>
            </Section>
          )}

          {recent.length > 0 && (
            <Section label={t.recent}>
              <RowsCard>
                {recent.map((c) => {
                  const name = projectOf(c, byId)?.id === c.id ? t.general : c.kind === "direct" && !c.title ? t.direct : conversationTitle(c, me);
                  return (
                    <Item key={c.id} size="sm" render={<Link to="/c/$conversationId" params={{ conversationId: c.id }} />}>
                      <ItemContent className="min-w-0">
                        <ItemTitle className="w-full truncate font-normal">{name}</ItemTitle>
                      </ItemContent>
                      <ItemActions className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums">{where(c.id, c.lastAt)}</ItemActions>
                    </Item>
                  );
                })}
              </RowsCard>
            </Section>
          )}
        </div>
      </div>
      <div className="shrink-0 px-6 pb-4">
        <AgentComposer key={agent.id} to={{ kind: "agent", agent }} projects={projects} className="mx-auto w-full max-w-165" />
      </div>
    </div>
  );
}
