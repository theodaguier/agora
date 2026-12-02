import { common } from "@agora/core/i18n";
import { AgentAvatar } from "@/components/AgentAvatar";
import { PlusIcon } from "@/components/icons";
import { PaneBody, PaneGroup, PaneHeader, paneRow } from "@/components/TwoPane";
import { Button } from "@/components/ui/button";
import { defineMessages, useT } from "@/i18n";
import { openSettings } from "@/lib/settings";
import { activityTime, type AgentWork } from "./agent-data";

export const agentListMessages = defineMessages({
  en: { title: "Agents", byActivity: "By last activity", newAgent: "New agent", working: "working", yesterday: "Yesterday" },
  fr: { title: "Agents", byActivity: "Par dernière activité", newAgent: "Nouvel agent", working: "travaille", yesterday: "Hier" },
});

/**
 * Figma « V3 · Agents » (749:1120), the list pane: the bots you can reach, the last active first, each
 * with its orb, « travaille » while it works, and when it last moved. « + » (admins) opens the agents'
 * settings, where one is created.
 */
export function AgentListPane({
  rows,
  working,
  selectedId,
  onSelect,
  admin,
  children,
}: {
  rows: AgentWork[];
  working: Set<string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  admin: boolean;
  /** Shown instead of the rows: loading, unreachable, nobody. */
  children?: React.ReactNode;
}) {
  const t = useT(agentListMessages);
  const c = useT(common);
  return (
    <>
      <PaneHeader
        title={t.title}
        action={
          admin && (
            <Button variant="secondary" size="icon-sm" aria-label={t.newAgent} title={t.newAgent} onClick={() => openSettings("agents")}>
              <PlusIcon />
            </Button>
          )
        }
      />
      <PaneBody>
        {children ?? (
          <PaneGroup label={t.byActivity} count={rows.length}>
            {rows.map(({ agent, lastAt }) => (
              <button
                key={agent.id}
                type="button"
                aria-current={agent.id === selectedId ? "page" : undefined}
                className={paneRow(agent.id === selectedId)}
                onClick={() => onSelect(agent.id)}
              >
                <AgentAvatar agent={agent} className="size-4.5" />
                <span className="min-w-0 flex-1 truncate">{agent.name}</span>
                {working.has(agent.id) && <span className="shrink-0 text-xs text-state-running">{t.working}</span>}
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{lastAt ? activityTime(new Date(lastAt), t.yesterday) : c.never}</span>
              </button>
            ))}
          </PaneGroup>
        )}
      </PaneBody>
    </>
  );
}
