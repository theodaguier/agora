import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouteContext } from "@tanstack/react-router";
import { useState, type DragEvent, type ReactNode } from "react";
import {
  CODE_STATES,
  codeSessionState,
  groupCodeSessions,
  type CodePriority,
  type CodeSession,
  type CodeSessionGrouping,
  type CodeSessionOrdering,
  type CodeSessionState,
  type CodeSessionView,
  CODE_ENGINE_NAMES,
} from "@agora/core";
import { codeSessions, common } from "@agora/core/i18n";
import { AgentAvatar } from "@/components/AgentAvatar";
import { BrandLogo } from "@/components/BrandLogo";
import { CodePriorityIcon, CodeStateIcon } from "@/components/CodeSessionMarks";
import { PriorityIcon } from "@/components/Marks";
import { CodeSessionActionsMenu, CodePriorityMenu, priorityOfKey, useSetCodePriority, useSetCodePriorityOf } from "@/components/CodePriorityMenu";
import { CodeSessionPage, LiveSessionCard, NEW_CODE_SESSION } from "@/components/CodeSession";
import { CodeEnginesLogo, ModelLogo } from "@/components/ProviderLogo";
import { PaneBody, PaneGroup, PaneHeader, paneRow, TwoPane } from "@/components/TwoPane";
import {
  BranchIcon,
  ChatsIcon,
  ChevronRightIcon,
  ClockIcon,
  FolderIcon,
  HistoryIcon,
  LayersIcon,
  ListIcon,
  ListOrderedIcon,
  MoreIcon,
  PlusIcon,
  WarningIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { defineMessages, useT } from "@/i18n";
import { allCodeSessionsQuery } from "@/lib/code-sessions";
import { listTime } from "@/lib/dates";
import { useOpenParam } from "@/lib/open-param";
import { useOrgTitle } from "@/lib/org";
import { conversationTitle } from "@/lib/participants";
import { conversationsQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

const messages = defineMessages({
  en: {
    emptyView: "Switch to another view, or show stopped sessions in Display.",
    errorTitle: "Sessions unavailable",
    error: "Code sessions can't be reached right now.",
    newIn: "Start it in",
    searchConversation: "Search a conversation",
    noConversation: "No conversation.",
    noSelection: "Pick a session",
    noSelectionHelp: "Its progress shows here, and you can answer it.",
  },
  fr: {
    emptyView: "Passe à une autre vue, ou affiche les sessions arrêtées dans Affichage.",
    errorTitle: "Sessions indisponibles",
    error: "Les sessions de code sont injoignables pour le moment.",
    newIn: "La lancer dans",
    searchConversation: "Chercher une conversation",
    noConversation: "Aucune conversation.",
    noSelection: "Choisis une session",
    noSelectionHelp: "Son avancement s'affiche ici, et tu peux lui répondre.",
  },
});

type Display = { view: CodeSessionView; group: CodeSessionGrouping; order: CodeSessionOrdering; showStopped: boolean };

const DISPLAY_KEY = "agora.sessions.display";
const DEFAULT_DISPLAY: Display = { view: "all", group: "state", order: "priority", showStopped: true };

/** How the list is shown, kept in this browser as Linear keeps a view's display options. */
function loadDisplay(): Display {
  try {
    return { ...DEFAULT_DISPLAY, ...(JSON.parse(localStorage.getItem(DISPLAY_KEY) ?? "{}") as Partial<Display>) };
  } catch {
    return DEFAULT_DISPLAY;
  }
}

function useDisplay() {
  const [display, setDisplay] = useState(loadDisplay);
  const update = (patch: Partial<Display>) =>
    setDisplay((d) => {
      const next = { ...d, ...patch };
      try {
        localStorage.setItem(DISPLAY_KEY, JSON.stringify(next));
      } catch {
        // Blocked storage: kept for this page only.
      }
      return next;
    });
  return [display, update] as const;
}

const VIEWS: CodeSessionView[] = ["active", "parked", "finished", "all"];

/** By state, what moves and what waits for you stay open on top (Figma: « En cours », then « Attend ta réponse »); the others fold below. */
const OPEN_STATES: CodeSessionState[] = ["running", "waiting", "idle"];
const STATE_ORDER: CodeSessionState[] = [...OPEN_STATES, ...CODE_STATES.filter((s) => !OPEN_STATES.includes(s))];

type ListGroup = { key: string; sessions: CodeSession[]; folded: boolean };

/** The list's groups, as the display options say; by state, in the page's order, the ended ones folded. */
function listGroups(sessions: CodeSession[], display: Display): ListGroup[] {
  const groups = groupCodeSessions(sessions, display);
  if (display.group !== "state") return groups.map((g) => ({ ...g, folded: false }));
  return STATE_ORDER.flatMap((state) => {
    const g = groups.find((x) => x.key === state);
    return g ? [{ ...g, folded: !OPEN_STATES.includes(state) }] : [];
  });
}

/**
 * Figma « V3 · Sessions de code » (749:927): every code session of your conversations in a 380 px list,
 * grouped by state (what works, what waits for your answer; the ended ones folded lower, only when there
 * are some), each row its title and when; the one open on the right, its progress and its field. « + »
 * starts one in a conversation; « … » holds the display options (view, grouping, order). On a row: 1 to 4
 * and 0 set its priority, as in Linear; grouped by priority, dragging it into another group too.
 */
export function Sessions() {
  const t = useT(codeSessions);
  const c = useT(common);
  const m = useT(messages);
  useOrgTitle(t.page.title);
  const [display, setDisplay] = useDisplay();
  const { data: sessions = [], isPending, isError, error, refetch } = useQuery(allCodeSessionsQuery);
  // The one open, in the URL (`?open=`): a reload or a link lands on it.
  const [openId, setOpenId] = useOpenParam();
  // A new session, not started yet: the conversation it starts in.
  const [draft, setDraft] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState<Record<string, boolean>>({});
  const groups = listGroups(sessions, display);
  const count = (view: CodeSessionView) => groupCodeSessions(sessions, { ...display, view }).reduce((n, g) => n + g.sessions.length, 0);
  // The one picked, else the first of the list (an unknown id, or gone: the first again).
  const selected = sessions.find((s) => s.id === openId) ?? groups[0]?.sessions[0] ?? null;
  const open = (id: string) => {
    setDraft(null);
    setOpenId(id);
  };
  const back = () => {
    setDraft(null);
    setOpenId(undefined);
  };

  const list = (
    <>
      <PaneHeader
        title={t.sessions}
        action={
          <div className="flex items-center gap-1">
            {sessions.length > 0 && <DisplayMenu display={display} onChange={setDisplay} count={count} />}
            <NewSessionButton onPick={setDraft} />
          </div>
        }
      />
      <PaneBody>
        {isPending ? (
          <div className="flex flex-col gap-2 px-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : isError && !sessions.length ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <WarningIcon />
              </EmptyMedia>
              <EmptyTitle>{m.errorTitle}</EmptyTitle>
              <EmptyDescription title={error.message}>{m.error}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="secondary" onClick={() => void refetch()}>
                {c.retry}
              </Button>
            </EmptyContent>
          </Empty>
        ) : !groups.length ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CodeEnginesLogo />
              </EmptyMedia>
              <EmptyTitle>{sessions.length ? t.board.empty : t.page.emptyTitle}</EmptyTitle>
              <EmptyDescription>{sessions.length ? m.emptyView : t.page.empty}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          groups.map((g) => (
            <ListGroupView
              key={g.key}
              grouping={display.group}
              group={g}
              open={!g.folded || (unfolded[g.key] ?? (!!selected && g.sessions.includes(selected)))}
              onOpenChange={(o) => setUnfolded((u) => ({ ...u, [g.key]: o }))}
              selectedId={draft ? null : (selected?.id ?? null)}
              onSelect={open}
            />
          ))
        )}
      </PaneBody>
    </>
  );

  return (
    // On a phone, one pane at a time: the session once one is opened (or a new one), the list otherwise.
    <TwoPane list={list} className="bg-background" detailOpen={!!openId || !!draft} onBack={back}>
      {draft ? (
        <CodeSessionPage key={`new:${draft}`} conversationId={draft} sessionId={NEW_CODE_SESSION} embedded onClose={() => setDraft(null)} onStarted={open} />
      ) : selected ? (
        <CodeSessionPage key={selected.id} conversationId={selected.conversationId} sessionId={selected.id} embedded onClose={() => setOpenId(undefined)} onStarted={open} />
      ) : (
        !isPending && (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CodeEnginesLogo />
              </EmptyMedia>
              <EmptyTitle>{m.noSelection}</EmptyTitle>
              <EmptyDescription>{sessions.length ? m.noSelectionHelp : t.page.empty}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )
      )}
    </TwoPane>
  );
}

/** A group's mark: its state, its priority, or its repository (GitHub's logo). */
function groupMark(grouping: CodeSessionGrouping, key: string) {
  if (grouping === "state") return <CodeStateIcon state={key as CodeSessionState} className="size-3.5" />;
  if (grouping === "priority") return <PriorityIcon priority={key as CodePriority} />;
  return <BrandLogo domain="github.com" fallback={<BranchIcon className="size-3.5" />} className="size-3.5 dark:invert" />;
}

/**
 * A group of the list: its mark, its name, how many. A folded one (an ended state) opens from its name.
 * Grouped by priority, a row dropped here takes the group's priority.
 */
function ListGroupView({
  grouping,
  group,
  open,
  onOpenChange,
  selectedId,
  onSelect,
}: {
  grouping: CodeSessionGrouping;
  group: ListGroup;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const t = useT(codeSessions);
  const [over, setOver] = useState(false);
  const priority = grouping === "priority" ? (group.key as CodePriority) : null;
  const drop = useDropPriority(priority);
  // A project by its repository's name (« e-do-bots »).
  const label =
    grouping === "state"
      ? t.stateGroups[group.key as CodeSessionState]
      : grouping === "priority"
        ? t.priorities[group.key as CodePriority]
        : (group.key.split("/")[1] ?? group.key) || t.board.noProject;
  const rows = group.sessions.map((s) => <ListRow key={s.id} session={s} grouping={grouping} active={s.id === selectedId} onSelect={() => onSelect(s.id)} />);
  return (
    <div
      className={cn("rounded-lg", over && "ring-2 ring-ring")}
      onDragOver={(e) => {
        if (!priority || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        drop(e);
      }}
    >
      {group.folded ? (
        <Collapsible open={open} onOpenChange={onOpenChange}>
          <PaneGroup
            mark={groupMark(grouping, group.key)}
            label={
              <CollapsibleTrigger className="flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50">
                {label}
                <ChevronRightIcon className={cn("size-3 transition-transform", open && "rotate-90")} />
              </CollapsibleTrigger>
            }
            count={group.sessions.length}
          >
            <CollapsibleContent className="flex flex-col gap-px">{rows}</CollapsibleContent>
          </PaneGroup>
        </Collapsible>
      ) : (
        <PaneGroup mark={groupMark(grouping, group.key)} label={label} count={group.sessions.length}>
          {rows}
        </PaneGroup>
      )}
    </div>
  );
}

/**
 * Figma: a row is its title and when it last moved, nothing else; its state when the groups don't say
 * it. Its owner sets its priority with 1 to 4 and 0, and drags it into a priority group.
 */
function ListRow({ session: s, grouping, active, onSelect }: { session: CodeSession; grouping: CodeSessionGrouping; active: boolean; onSelect: () => void }) {
  const { user } = useRouteContext({ from: "/app" });
  const owner = s.requestedBy === user.id;
  const setPriority = useSetCodePriority(s);
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      draggable={owner}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ id: s.id, conversationId: s.conversationId, from: s.priority }));
        e.dataTransfer.effectAllowed = "move";
      }}
      onClick={onSelect}
      onKeyDown={(e) => {
        const p = owner ? priorityOfKey(e) : null;
        if (!p || p === s.priority) return;
        e.preventDefault();
        setPriority.mutate(p);
      }}
      className={paneRow(active)}
    >
      {grouping !== "state" && <CodeStateIcon state={codeSessionState(s)} className="size-3.5" />}
      <span className="min-w-0 flex-1 truncate">{s.title}</span>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{listTime(new Date(s.updatedAt))}</span>
    </button>
  );
}

/**
 * « + »: a new session, in the conversation picked here (the latest active first). It opens on the
 * right, empty with its field, as from a conversation; its first instruction starts it.
 */
function NewSessionButton({ onPick }: { onPick: (conversationId: string) => void }) {
  const t = useT(codeSessions);
  const m = useT(messages);
  const { user } = useRouteContext({ from: "/app" });
  const { data: conversations = [] } = useQuery(conversationsQuery);
  const [open, setOpen] = useState(false);
  const list = conversations
    .filter((c) => !c.archived)
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt))
    .map((c) => ({ id: c.id, name: conversationTitle(c, user.id), emoji: c.emoji, project: c.kind === "group" && !c.parentId }));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger render={<PopoverTrigger render={<Button variant="secondary" size="icon-sm" aria-label={t.newSession} />} />}>
          <PlusIcon />
        </TooltipTrigger>
        <TooltipContent>{t.newSession}</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-72 p-0">
        <Command filter={(_, search, keywords) => (keywords?.some((k) => k.toLowerCase().includes(search.trim().toLowerCase())) ? 1 : 0)}>
          <CommandInput placeholder={m.searchConversation} />
          <CommandList>
            <CommandEmpty>{m.noConversation}</CommandEmpty>
            <CommandGroup heading={m.newIn}>
              {list.map((c) => (
                <CommandItem
                  key={c.id}
                  value={c.id}
                  keywords={[c.name]}
                  onSelect={() => {
                    setOpen(false);
                    onPick(c.id);
                  }}
                >
                  {c.emoji ? <span className="w-4 shrink-0 text-center leading-none">{c.emoji}</span> : c.project ? <FolderIcon /> : <ChatsIcon />}
                  <span className="min-w-0 truncate">{c.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Leading marks of the grouping and ordering options: the session marks themselves, a folder for the project. */
const displayIcon = {
  state: <CodeStateIcon state="idle" />,
  priority: <CodePriorityIcon priority="high" />,
  project: <FolderIcon />,
  updated: <HistoryIcon />,
  created: <ClockIcon />,
};

/** « … » of the list: its view, how it is grouped and sorted, and whether stopped sessions show. */
function DisplayMenu({ display, onChange, count }: { display: Display; onChange: (patch: Partial<Display>) => void; count: (view: CodeSessionView) => number }) {
  const b = useT(codeSessions).board;
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger render={<DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={b.display} />} />}>
          <MoreIcon />
        </TooltipTrigger>
        <TooltipContent>{b.display}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DisplaySub icon={<ListIcon />} label={b.view} value={b.views[display.view]}>
            <DropdownMenuRadioGroup value={display.view} onValueChange={(v) => onChange({ view: v as CodeSessionView })}>
              {VIEWS.map((v) => (
                <DropdownMenuRadioItem key={v} value={v}>
                  {b.views[v]}
                  <span className="ml-auto text-muted-foreground tabular-nums">{count(v)}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DisplaySub>
          <DisplaySub icon={<LayersIcon />} label={b.groupBy} value={b.groupings[display.group]}>
            <DropdownMenuRadioGroup value={display.group} onValueChange={(v) => onChange({ group: v as CodeSessionGrouping })}>
              {(["state", "priority", "project"] as const).map((v) => (
                <DropdownMenuRadioItem key={v} value={v}>
                  {displayIcon[v]}
                  {b.groupings[v]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DisplaySub>
          <DisplaySub icon={<ListOrderedIcon />} label={b.orderBy} value={b.orderings[display.order]}>
            <DropdownMenuRadioGroup value={display.order} onValueChange={(v) => onChange({ order: v as CodeSessionOrdering })}>
              {(["priority", "updated", "created"] as const).map((v) => (
                <DropdownMenuRadioItem key={v} value={v}>
                  {displayIcon[v]}
                  {b.orderings[v]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DisplaySub>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked={display.showStopped} onCheckedChange={(v) => onChange({ showStopped: v })}>
          <CodeStateIcon state="stopped" />
          {b.showStopped}
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One display option: its mark, its name, its current value, its choices beside. */
function DisplaySub({ icon, label, value, children }: { icon: ReactNode; label: string; value: string; children: ReactNode }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        {icon}
        {label}
        <span className="ml-auto truncate text-muted-foreground">{value}</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-52">{children}</DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/* ---------- a project's Sessions tab (ProjectPage) ---------- */

/**
 * The sessions waiting for an answer as cards you decide in, then the groups of rows: the Sessions
 * screen's list, also a project's Sessions tab.
 */
export function SessionGroups({ toDecide, groups, grouping }: { toDecide: CodeSession[]; groups: { key: string; sessions: CodeSession[] }[]; grouping: CodeSessionGrouping }) {
  const t = useT(codeSessions);
  const navigate = useNavigate();
  return (
    <>
            {toDecide.length > 0 && (
              <section aria-label={t.stateGroups.waiting}>
                <GroupHeader mark={<CodeStateIcon state="waiting" />} label={t.stateGroups.waiting} count={toDecide.length} />
                <div className="flex flex-col gap-3 border-b px-5 py-3">
                  {toDecide.map((s) => (
                    <LiveSessionCard
                      key={s.id}
                      session={s}
                      onOpen={() => void navigate({ to: "/c/$conversationId/code/$sessionId", params: { conversationId: s.conversationId, sessionId: s.id } })}
                    />
                  ))}
                </div>
              </section>
            )}
            {groups.map((g) => (
              <Group key={g.key} group={grouping} groupKey={g.key} sessions={g.sessions} />
            ))}
    </>
  );
}

/** A project's sessions, as the Sessions screen shows them by default: what waits for you first, then by state. */
export function projectSessionGroups(sessions: CodeSession[]) {
  const toDecide = sessions.filter((s) => codeSessionState(s) === "waiting" && !s.parked);
  return { toDecide, groups: groupCodeSessions(sessions.filter((s) => !toDecide.includes(s)), DEFAULT_DISPLAY) };
}


/** A group's band (Figma): its mark, its name, its count in grey. */
function GroupHeader({ mark, label, count, title }: { mark: React.ReactNode; label: string; count: number; title?: string }) {
  return (
    <h2 title={title} className="flex h-9 items-center gap-2 border-b bg-card pr-4 pl-5 text-ui font-medium">
      {mark}
      {label}
      <span className="font-normal text-subtle-foreground tabular-nums">{count}</span>
    </h2>
  );
}

/** A group: its band, then its rows. Grouped by priority, a row dropped here takes the group's priority. */
function Group({ group, groupKey, sessions }: { group: CodeSessionGrouping; groupKey: string; sessions: CodeSession[] }) {
  const t = useT(codeSessions);
  const [over, setOver] = useState(false);
  const priority = group === "priority" ? (groupKey as CodePriority) : null;
  const drop = useDropPriority(priority);
  const mark =
    group === "state" ? (
      <CodeStateIcon state={groupKey as CodeSessionState} />
    ) : group === "priority" ? (
      <PriorityIcon priority={groupKey as CodePriority} />
    ) : (
      <BrandLogo domain="github.com" fallback={<BranchIcon className="size-3.5" />} className="size-3.5 dark:invert" />
    );
  // A project by its repository's name (« e-do-bots »), its owner on hover.
  const label = group === "state" ? t.stateGroups[groupKey as CodeSessionState] : group === "priority" ? t.priorities[groupKey as CodePriority] : (groupKey.split("/")[1] ?? groupKey) || t.board.noProject;
  return (
    <section
      aria-label={label}
      className={cn(over && "ring-2 ring-ring ring-inset")}
      onDragOver={(e) => {
        if (!priority || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        drop(e);
      }}
    >
      <GroupHeader mark={mark} label={label} count={sessions.length} title={group === "project" ? groupKey : undefined} />
      <div role="list">
        {sessions.map((s) => (
          <SessionRow key={s.id} session={s} grouping={group} />
        ))}
      </div>
    </section>
  );
}

const DRAG_TYPE = "application/x-agora-session";

/** A row dropped into a priority group: the session and its conversation travel in the drag. */
function useDropPriority(priority: CodePriority | null) {
  const set = useSetCodePriorityOf();
  return (e: DragEvent) => {
    const data = priority && e.dataTransfer.getData(DRAG_TYPE);
    if (!data) return;
    e.preventDefault();
    const { id, conversationId, from } = JSON.parse(data) as { id: string; conversationId: string; from: CodePriority };
    if (from !== priority) set.mutate({ conversationId, id, priority });
  };
}

/**
 * Figma « Sessions de code · 1440 »: one 40 px line per session: its priority (a menu, for its owner),
 * its state (unless the group says it), the title, where its work is (repository · branch, in mono),
 * the agent that started it, the engine, when, then its « … » (its owner's actions). The line opens it beside its conversation.
 */
export function SessionRow({ session: s, grouping }: { session: CodeSession; grouping: CodeSessionGrouping }) {
  const t = useT(codeSessions);
  const navigate = useNavigate();
  const { user } = useRouteContext({ from: "/app" });
  const { data: conversations = [] } = useQuery(conversationsQuery);
  const conv = conversations.find((c) => c.id === s.conversationId);
  const agent = s.agentId ? conv?.agents.find((a) => a.id === s.agentId) : undefined;
  const owner = s.requestedBy === user.id;
  const setPriority = useSetCodePriority(s);
  const state = codeSessionState(s);
  const branch = s.git?.branch ?? s.worktree?.branch;
  const open = () => {
    void navigate({ to: "/c/$conversationId/code/$sessionId", params: { conversationId: s.conversationId, sessionId: s.id } });
  };
  return (
    <div
      role="listitem"
      tabIndex={0}
      draggable={owner}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ id: s.id, conversationId: s.conversationId, from: s.priority }));
        e.dataTransfer.effectAllowed = "move";
      }}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter") return open();
        const p = owner ? priorityOfKey(e) : null;
        if (!p || p === s.priority) return;
        e.preventDefault();
        setPriority.mutate(p);
      }}
      // Its columns by the row's own width (a pane beside a conversation is narrow): the title always stays.
      className="@container flex h-10 cursor-pointer items-center gap-3 border-b px-5 outline-none hover:bg-muted/40 focus-visible:bg-muted/40"
    >
      {owner ? (
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <CodePriorityMenu
            session={s}
            align="start"
            trigger={
              <Button variant="ghost" size="icon-xs" className="-mx-1" aria-label={`${t.priority} ${t.priorities[s.priority]}`}>
                <PriorityIcon priority={s.priority} />
              </Button>
            }
          />
        </span>
      ) : (
        <span className="flex size-3.5 items-center justify-center" title={t.priorities[s.priority]}>
          <PriorityIcon priority={s.priority} />
        </span>
      )}
      {grouping !== "state" && <CodeStateIcon state={state} />}
      <span className="min-w-0 flex-1 truncate text-ui">{s.title}</span>
      {/* Where it works, in words: the repository's name (its owner on hover), then its branch with its mark. */}
      <span className="hidden w-74 shrink-0 items-center gap-2.5 text-xs text-muted-foreground @4xl:flex" title={[s.repo, branch].filter(Boolean).join(" · ")}>
        {s.repo ? (
          <>
            <span className="shrink-0">{s.repo.split("/").pop()}</span>
            {branch && (
              <span className="flex min-w-0 items-center gap-1 text-subtle-foreground">
                <BranchIcon className="size-3 shrink-0" />
                <span className="truncate">{branch}</span>
              </span>
            )}
          </>
        ) : (
          <span className="text-subtle-foreground">{t.noRepo}</span>
        )}
      </span>
      <span className="hidden w-25 shrink-0 items-center gap-1.5 text-xs text-muted-foreground @xl:flex">
        {agent && (
          <>
            <AgentAvatar agent={agent} className="size-3.5" />
            <span className="truncate">{agent.name}</span>
          </>
        )}
      </span>
      <span title={CODE_ENGINE_NAMES[s.engine]} className="flex shrink-0">
        <ModelLogo provider={s.engine} className="size-3.5" />
      </span>
      <span className="w-12 shrink-0 text-right text-xs text-subtle-foreground tabular-nums">{listTime(new Date(s.updatedAt))}</span>
      {owner && (
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} className="flex shrink-0">
          <CodeSessionActionsMenu session={s} />
        </span>
      )}
    </div>
  );
}
