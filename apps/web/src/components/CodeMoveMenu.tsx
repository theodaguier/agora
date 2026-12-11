import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CodeSession } from "@agora/core";
import { codeSessions } from "@agora/core/i18n";
import { MonitorIcon, ServerIcon } from "@/components/icons";
import { DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n";
import { confirmAction } from "@/lib/confirm";
import { applyCodeSession, codeMachinesQuery, moveCodeSession } from "@/lib/code-sessions";

/** The server, as a radio value (a radio value can't be null). */
const SERVER = "server";

/**
 * « Move to », in a session's « … » menu: Agora's server or a machine (the person's Mac, Settings ›
 * Machines), the current one checked. Only a Claude Code session on a repository, with a worktree, moves.
 */
export function CodeMoveSub({ session }: { session: Pick<CodeSession, "id" | "conversationId" | "engine" | "repo" | "worktree" | "machine"> }) {
  const t = useT(codeSessions);
  const qc = useQueryClient();
  const movable = session.engine === "claude" && !!session.repo && !!session.worktree && !session.worktree.removedAt;
  const { data: machines = [] } = useQuery({ ...codeMachinesQuery(session.conversationId), retry: false, enabled: movable });
  const move = useMutation({
    mutationFn: (hostId: string | null) => moveCodeSession(session.conversationId, session.id, hostId),
    onSuccess: (s) => applyCodeSession(qc, s),
    meta: { loading: t.moving },
  });
  const places = machines.filter((m) => m.engines.includes("claude"));
  if (!movable || !places.length) return null;
  const nameOf = (id: string | null) => {
    const m = places.find((x) => x.id === id);
    return m ? (m.device ? t.myMac : m.name) : t.server;
  };
  const current = session.machine?.id ?? SERVER;
  const pick = async (value: string) => {
    if (value === current) return;
    const hostId = value === SERVER ? null : value;
    if (await confirmAction({ title: t.moveTitle(nameOf(hostId)), description: t.moveHelp, action: t.move })) move.mutate(hostId);
  };
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={move.isPending}>
        {session.machine ? <MonitorIcon /> : <ServerIcon />}
        {move.isPending ? t.moving : t.moveTo}
        <span className="ml-auto max-w-36 truncate text-muted-foreground">{nameOf(session.machine?.id ?? null)}</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-56">
        <DropdownMenuRadioGroup value={current} onValueChange={(v) => void pick(String(v))}>
          <DropdownMenuRadioItem value={SERVER}>
            <ServerIcon />
            {t.server}
          </DropdownMenuRadioItem>
          {places.map((m) => (
            <DropdownMenuRadioItem key={m.id} value={m.id} disabled={!m.ready && m.id !== current}>
              <MonitorIcon />
              <span className="flex-1 truncate">{m.device ? t.myMac : m.name}</span>
              {!m.ready && <span className="text-muted-foreground">{t.machineOff}</span>}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
