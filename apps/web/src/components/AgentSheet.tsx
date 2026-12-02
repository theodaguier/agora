import { useQuery } from "@tanstack/react-query";
import { AgentAvatar } from "@/components/AgentAvatar";
import { AgentEditor } from "@/components/admin/AgentDetail";
import { Loading, RestartProvider } from "@/components/admin/ui";
import { BotIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { adminAgentsQuery } from "@/lib/queries";
import { useAgentMark } from "@/lib/agent-marks";
import { defineMessages, useT } from "@/i18n";
import { common } from "@agora/core/i18n";

const messages = defineMessages({
  en: {
    editAgent: (name: string) => `Edit ${name}`,
    editBot: "Edit bot",
    hermesProfile: (profile: string) => `Hermes profile: ${profile}`,
    botSettings: "Bot settings",
    unavailable: "Settings unavailable",
    unavailableText: "The bot's settings can't be reached for now. Try again in a moment.",
    gone: "This bot no longer exists.",
    masterLine: "Default agent: it answers when nobody picked an agent",
    proactiveLine: "Proactive: a trigger wakes it without anybody writing to it",
  },
  fr: {
    editAgent: (name: string) => `Modifier ${name}`,
    editBot: "Modifier le bot",
    hermesProfile: (profile: string) => `profil Hermes : ${profile}`,
    botSettings: "Réglages du bot",
    unavailable: "Réglages indisponibles",
    unavailableText: "Les réglages du bot sont injoignables pour le moment. Réessaie dans un instant.",
    gone: "Ce bot n'existe plus.",
    masterLine: "Agent par défaut : il répond quand personne n'a choisi d'agent",
    proactiveLine: "Proactif : un déclencheur le réveille sans qu'on lui écrive",
  },
});

/** Side panel for editing a bot, opened from the thread (admins only). */
export function AgentSheet({ agentId, open, onOpenChange }: { agentId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data: agents, error, refetch } = useQuery({ ...adminAgentsQuery, enabled: open });
  const agent = agents?.find((a) => a.id === agentId);
  const mark = useAgentMark(agent?.id);
  const t = useT(messages);
  const c = useT(common);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full data-[side=right]:sm:max-w-xl">
        <SheetHeader className="flex-row items-center gap-3">
          {agent && <AgentAvatar agent={{ id: agent.id, avatar: { shape: agent.avatarShape, color: agent.avatarColor } }} className="size-10" />}
          <div className="min-w-0">
            <SheetTitle className="truncate">{agent ? t.editAgent(agent.name) : t.editBot}</SheetTitle>
            <SheetDescription className="truncate">
              {agent ? (mark === "master" ? t.masterLine : mark === "proactive" ? t.proactiveLine : t.hermesProfile(agent.hermesProfile)) : t.botSettings}
            </SheetDescription>
          </div>
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-8 px-4 pb-6">
            <RestartProvider>
              {agent ? (
                <AgentEditor key={agent.id} agent={agent} embedded />
              ) : error ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <BotIcon />
                    </EmptyMedia>
                    <EmptyTitle>{t.unavailable}</EmptyTitle>
                    <EmptyDescription title={error.message}>{t.unavailableText}</EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button variant="secondary" onClick={() => void refetch()}>
                      {c.retry}
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : agents ? (
                <p className="text-sm text-muted-foreground">{t.gone}</p>
              ) : (
                <Loading />
              )}
            </RestartProvider>
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
