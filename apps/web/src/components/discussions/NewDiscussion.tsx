import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouteContext } from "@tanstack/react-router";
import { common } from "@agora/core/i18n";
import { useMemo, useState } from "react";
import { AgentAvatar } from "@/components/AgentAvatar";
import { AgentComposer } from "@/components/agents/AgentComposer";
import { activityTime, agentsByActivity, type AgentWork } from "@/components/agents/agent-data";
import { ParticipantAvatar, PersonAvatar } from "@/components/ConversationAvatar";
import { ChevronDownIcon, PlusIcon, WarningIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroupButton } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { defineMessages, useT } from "@/i18n";
import type { Person } from "@/lib/api";
import { useOpenParam } from "@/lib/open-param";
import type { Participant } from "@/lib/participants";
import { agentsQuery, conversationsQuery, usersQuery } from "@/lib/queries";
import { openSettings } from "@/lib/settings";

const messages = defineMessages({
  en: {
    title: "New discussion",
    placeholder: "Describe what you want…",
    to: "To",
    search: "Search…",
    agents: "Agents",
    colleagues: "Colleagues",
    noMatch: "No one matches.",
    newAgent: "New agent",
    yesterday: "Yesterday",
    errorTitle: "Recipients unavailable",
    error: "The agents and colleagues can't be reached right now.",
  },
  fr: {
    title: "Nouvelle discussion",
    placeholder: "Décris ce que tu veux…",
    to: "À",
    search: "Rechercher…",
    agents: "Agents",
    colleagues: "Collègues",
    noMatch: "Personne ne correspond.",
    newAgent: "Nouvel agent",
    yesterday: "Hier",
    errorTitle: "Destinataires indisponibles",
    error: "Les agents et collègues sont injoignables pour le moment.",
  },
});

const keyOf = (p: Participant) => (p.kind === "agent" ? `a:${p.agent.id}` : `u:${p.person.id}`);

/**
 * Figma « Agora v3 · nouvelle discussion » (A1 857:6050, A2 857:6301): an empty discussion on the right of
 * the Discussions page. Its composer carries who it is for (Master by default) and where it opens; the
 * first message creates it.
 */
export function NewDiscussion({ projectId }: { projectId?: string | null }) {
  const { user } = useRouteContext({ from: "/app" });
  const t = useT(messages);
  const c = useT(common);
  const agentsList = useQuery(agentsQuery);
  const peopleList = useQuery(usersQuery);
  const { data: conversations = [] } = useQuery(conversationsQuery);
  const agents = useMemo(() => agentsByActivity(agentsList.data ?? [], conversations), [agentsList.data, conversations]);
  const people = useMemo(() => (peopleList.data ?? []).filter((p) => p.id !== user.id), [peopleList.data, user.id]);
  const [picked, setPicked] = useState<string | null>(null);
  const navigate = useNavigate();

  const candidates: Participant[] = [
    ...agents.map(({ agent }) => ({ kind: "agent" as const, agent })),
    ...people.map((person) => ({ kind: "user" as const, person })),
  ];
  // The master answers when nobody is picked; without one, the bot you last worked with.
  const fallback = candidates.find((p) => p.kind === "agent" && p.agent.master) ?? candidates[0];
  const to = candidates.find((p) => keyOf(p) === picked) ?? fallback;
  const projects = to?.kind === "agent" ? (agents.find((w) => w.agent.id === to.agent.id)?.projects ?? []) : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-11.5 shrink-0 items-center border-b px-5">
        <h2 className="truncate text-ui font-medium">{t.title}</h2>
      </header>
      <div className="flex-1" />
      <div className="mx-auto w-full max-w-178 shrink-0 px-4 pb-5">
        {to ? (
          <AgentComposer
            to={to}
            projects={projects}
            defaultProjectId={projectId}
            placeholder={t.placeholder}
            // Created: it tops the list and opens on the right, as any discussion.
            onStarted={(id) => void navigate({ to: "/discussions", search: { open: id } as never })}
            recipient={<RecipientPicker value={to} agents={agents} people={people} onChange={setPicked} admin={user.role === "admin"} />}
          />
        ) : agentsList.isPending || peopleList.isPending ? (
          <Skeleton className="h-27 w-full rounded-xl" />
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <WarningIcon />
              </EmptyMedia>
              <EmptyTitle>{t.errorTitle}</EmptyTitle>
              <EmptyDescription>{t.error}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                variant="secondary"
                onClick={() => {
                  void agentsList.refetch();
                  void peopleList.refetch();
                }}
              >
                {c.retry}
              </Button>
            </EmptyContent>
          </Empty>
        )}
      </div>
    </div>
  );
}

/**
 * The recipient's chip, its menu above it (A2): a search, the agents by last activity, the colleagues,
 * and for admins « Nouvel agent », which opens the agents' settings on a new one.
 */
function RecipientPicker({
  value,
  agents,
  people,
  onChange,
  admin,
}: {
  value: Participant;
  agents: AgentWork[];
  people: Person[];
  onChange: (key: string) => void;
  admin: boolean;
}) {
  const t = useT(messages);
  const c = useT(common);
  const [open, setOpen] = useState(false);
  const [, setOpenParam] = useOpenParam();
  const current = keyOf(value);
  const pick = (key: string) => {
    onChange(key);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<InputGroupButton size="sm" aria-label={t.to} className="min-w-0 shrink-0 font-normal" />}>
        <ParticipantAvatar p={value} className="size-4" />
        <span className="truncate">{value.kind === "agent" ? value.agent.name : value.person.name}</span>
        <ChevronDownIcon className="text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" sideOffset={8} className="w-64 p-0">
        {/* Matched on the names only, not on the ids the rows are keyed by. */}
        <Command filter={(_, search, keywords) => (keywords?.join(" ").toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0)}>
          <CommandInput placeholder={t.search} />
          <CommandList className="max-h-96">
            <CommandEmpty>{t.noMatch}</CommandEmpty>
            {agents.length > 0 && (
              <CommandGroup heading={t.agents}>
                {agents.map(({ agent, lastAt }) => {
                  const key = `a:${agent.id}`;
                  return (
                    <CommandItem key={key} value={key} keywords={[agent.name]} data-checked={key === current ? "true" : undefined} onSelect={() => pick(key)}>
                      <AgentAvatar agent={agent} className="size-4" />
                      <span className="min-w-0 flex-1 truncate">{agent.name}</span>
                      {key !== current && (
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{lastAt ? activityTime(new Date(lastAt), t.yesterday) : c.never}</span>
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
            {people.length > 0 && (
              <CommandGroup heading={t.colleagues}>
                {people.map((person) => {
                  const key = `u:${person.id}`;
                  return (
                    <CommandItem key={key} value={key} keywords={[person.name]} data-checked={key === current ? "true" : undefined} onSelect={() => pick(key)}>
                      <PersonAvatar person={person} className="size-4" />
                      <span className="min-w-0 flex-1 truncate">{person.name}</span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
            {admin && (
              <>
                <CommandSeparator alwaysRender />
                <CommandGroup forceMount>
                  <CommandItem
                    value="new-agent"
                    forceMount
                    onSelect={() => {
                      setOpen(false);
                      // The agents' settings, on an empty agent page (admin/Agents reads `?open=new`).
                      setOpenParam("new");
                      openSettings("agents");
                    }}
                  >
                    <PlusIcon />
                    {t.newAgent}
                  </CommandItem>
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
