import { useQuery } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { common } from "@agora/core/i18n";
import { useMemo } from "react";
import { AgentListPane, agentListMessages } from "@/components/agents/AgentListPane";
import { AgentProfile } from "@/components/agents/AgentProfile";
import { agentsByActivity, isUnderWay } from "@/components/agents/agent-data";
import { BotIcon, WarningIcon } from "@/components/icons";
import { TwoPane } from "@/components/TwoPane";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { defineMessages, useT } from "@/i18n";
import { allCodeSessionsQuery } from "@/lib/code-sessions";
import { useOpenParam } from "@/lib/open-param";
import { useOrgTitle } from "@/lib/org";
import { presenceQuery } from "@/lib/presence";
import { agentsQuery, conversationsQuery } from "@/lib/queries";

const messages = defineMessages({
  en: {
    errorTitle: "Agents unavailable",
    error: "The agents can't be reached right now.",
    emptyTitle: "No agent yet",
    emptyText: "The agents you can talk to will show here.",
  },
  fr: {
    errorTitle: "Agents indisponibles",
    error: "Les agents sont injoignables pour le moment.",
    emptyTitle: "Aucun agent pour l'instant",
    emptyText: "Les agents à qui tu peux parler apparaîtront ici.",
  },
});

/**
 * Figma « V3 · Agents » (749:1120): the bots you can reach by last activity on the left, the opened
 * one's profile on the right (where it works, its sessions under way, its recent discussions, a
 * composer to start a new discussion with it). Its activity is read from your conversations.
 */
export function Agents() {
  const { user } = useRouteContext({ from: "/app" });
  const t = useT(messages);
  const l = useT(agentListMessages);
  const c = useT(common);
  useOrgTitle(l.title);
  const admin = user.role === "admin";

  const agentsList = useQuery(agentsQuery);
  const { data: conversations = [] } = useQuery(conversationsQuery);
  const { data: sessions = [] } = useQuery(allCodeSessionsQuery);
  const { data: presence } = useQuery(presenceQuery);
  const working = useMemo(() => new Set(presence?.workingAgents ?? []), [presence]);

  const rows = useMemo(() => agentsByActivity(agentsList.data ?? [], conversations), [agentsList.data, conversations]);
  const byId = useMemo(() => new Map(conversations.map((x) => [x.id, x])), [conversations]);
  const [open, setOpen] = useOpenParam();
  const selected = rows.find((r) => r.agent.id === open) ?? rows[0] ?? null;
  const underWay = useMemo(
    () => (selected ? sessions.filter((s) => s.agentId === selected.agent.id && isUnderWay(s)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : []),
    [sessions, selected],
  );

  const state = agentsList.isPending ? (
    <div className="flex flex-col gap-1 px-2 pt-2">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-7 w-full" />
      ))}
    </div>
  ) : agentsList.isError && !rows.length ? (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <WarningIcon />
        </EmptyMedia>
        <EmptyTitle>{t.errorTitle}</EmptyTitle>
        <EmptyDescription title={agentsList.error.message}>{t.error}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="secondary" onClick={() => void agentsList.refetch()}>
          {c.retry}
        </Button>
      </EmptyContent>
    </Empty>
  ) : !rows.length ? (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <BotIcon />
        </EmptyMedia>
        <EmptyTitle>{t.emptyTitle}</EmptyTitle>
        <EmptyDescription>{t.emptyText}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  ) : undefined;

  return (
    <TwoPane
      detailOpen={!!open}
      onBack={() => setOpen(undefined)}
      list={
        <AgentListPane rows={rows} working={working} selectedId={selected?.agent.id ?? null} onSelect={setOpen} admin={admin}>
          {state}
        </AgentListPane>
      }
    >
      {selected && <AgentProfile work={selected} sessions={underWay} byId={byId} me={user.id} admin={admin} />}
    </TwoPane>
  );
}
