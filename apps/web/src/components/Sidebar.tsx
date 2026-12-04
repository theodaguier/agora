import { defineMessages, useT } from "@/i18n";
import { codeSessionState, plainPreview } from "@agora/core";
import { auth, common, conversations } from "@agora/core/i18n";
import { useEventText } from "@/i18n/events";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams, useRouteContext } from "@tanstack/react-router";
import { BotIcon, BrainIcon, CalendarClockIcon, ChartIcon, ChatsIcon, PlugIcon, TerminalIcon, ChevronDownIcon, ClockIcon, CloseIcon, SplitIcon, FileCodeIcon, FileTextIcon, KeyboardIcon, HomeIcon, TaskListIcon, LogOutIcon, MoonIcon, PlusIcon, SearchIcon, SettingsIcon, SparklesIcon, UserIcon } from "@/components/icons";
import { useState, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { OrgLogo } from "@/components/OrgLogo";
import { BrandLogo } from "@/components/BrandLogo";
import { mcpCatalogQuery, mcpServersQuery } from "@/components/marketplace/data";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { CodeEnginesLogo, IntegrationsFolder, KnownIntegrationsLogo } from "@/components/ProviderLogo";
import { useOrgName } from "@/lib/org";
import type { AgentSummary, ConversationSummary } from "@/lib/api";
import { listTime } from "@/lib/dates";
import { useWorkingAgents } from "@/lib/realtime";
import { cn } from "@/lib/utils";
import { ConversationAvatar, PersonAvatar } from "@/components/ConversationAvatar";
import { AgentAvatar } from "@/components/AgentAvatar";
import { NewProjectDialog } from "@/components/NewProjectDialog";
import { activeDiscussions, ProjectItem, ProjectMark, ProjectMenu, useOpenProjects } from "@/components/ProjectTree";
import { CodeStateIcon } from "@/components/CodeSessionMarks";
import { QuotaRow } from "@/components/QuotaCard";
import { conversationTitle } from "@/lib/participants";
import { Marketplace } from "@/components/marketplace/Marketplace";
import { usePlans } from "@/components/PlanLimits";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  useSidebar,
} from "@/components/ui/sidebar";
import { authClient } from "@/lib/auth";
import { openProfile } from "@/lib/profile";
import { allCodeSessionsQuery } from "@/lib/code-sessions";
import { useWaitingCount } from "@/lib/home";
import { agentsQuery, brandsQuery, conversationsQuery, digestQuery, tasksQuery } from "@/lib/queries";
import { setDigestOpen } from "@/lib/digest";
import { openSettings } from "@/lib/settings";
import { availabilityLabel, dndPresets, isAway, scheduleSettingsQuery, setDnd, useAvailability } from "@/lib/availability";
import { presenceQuery } from "@/lib/presence";
import { setOverlay, shortcuts } from "@/lib/shortcuts";
import { setWhatsNewOpen } from "@/lib/whats-new";
import { ShortcutKeys, ShortcutTooltip } from "@/components/Shortcuts";
import { openBeside, openHere, startTabDrag, tabPath, writeSize } from "@/lib/workspace";
import { LIGHTS_WIDTH } from "@/lib/native";

const messages = defineMessages({
  en: {
    ...conversations.en,
    signOut: auth.en.signOut,
    searchConversation: "Search conversations",
    noMatch: "No conversation matches.",
    listError: "Conversations can't be reached right now.",
    openTasks: (n: number) => `${n} open task${n > 1 ? "s" : ""}`,
    home: "Home",
    discussionsNav: "Discussions",
    memoryNav: "Memory",
    runningSessions: (n: number) => `${n} running`,
    projectActions: (name: string) => `${name}: actions`,
    tasksShort: "Tasks",
    sessionsShort: "Sessions",
    sessionsNav: "Code sessions",
    artifactsNav: "Artifacts",
    search: "Search",
    usageNav: "Usage",
    waitingSessions: (n: number) => `${n} waiting for you`,
    waitingHome: (n: number) => `${n} waiting for your decision`,
    profile: "My profile",
    settings: "Settings",
    dnd: "Do not disturb",
    dndOff: "Turn off",
    dndTurnedOn: "Do not disturb is on.",
    dndTurnedOff: "Do not disturb is off.",
    schedule: "Hours and absences…",
    shortcuts: "Keyboard shortcuts",
    whatsNew: "What's new",
    digest: "Morning recap",
    toggleSidebar: "Show or hide the sidebar",
    openInTab: "Open in a new tab",
    openBeside: "Open beside",
    resize: "Resize the sidebar",
    conversations: "Conversations",
    agents: "Agents",
    projects: "Projects",
    recentBots: "Recent agents",
    newProject: "New project",
    directMessages: "Messages",
    subscriptions: "Subscriptions",
    working: "Working",
    waiting: "Waits for your answer",
  },
  fr: {
    ...conversations.fr,
    signOut: auth.fr.signOut,
    searchConversation: "Rechercher une conversation",
    noMatch: "Aucune conversation ne correspond.",
    listError: "Les conversations sont injoignables pour le moment.",
    openTasks: (n: number) => `${n} tâche${n > 1 ? "s" : ""} en cours`,
    home: "Accueil",
    discussionsNav: "Discussions",
    memoryNav: "Mémoire",
    runningSessions: (n: number) => `${n} en cours`,
    projectActions: (name: string) => `${name} : actions`,
    tasksShort: "Tâches",
    sessionsShort: "Sessions",
    sessionsNav: "Sessions de code",
    artifactsNav: "Artefacts",
    search: "Rechercher",
    usageNav: "Consommation",
    waitingSessions: (n: number) => `${n} t'attend${n > 1 ? "ent" : ""}`,
    waitingHome: (n: number) => `${n} attend${n > 1 ? "ent" : ""} ta décision`,
    profile: "Mon profil",
    settings: "Paramètres",
    dnd: "Ne pas déranger",
    dndOff: "Désactiver",
    dndTurnedOn: "Ne pas déranger activé.",
    dndTurnedOff: "Ne pas déranger désactivé.",
    schedule: "Horaires et absences…",
    shortcuts: "Raccourcis clavier",
    whatsNew: "Nouveautés",
    digest: "Récap du matin",
    toggleSidebar: "Afficher ou masquer la barre latérale",
    openInTab: "Ouvrir dans un nouvel onglet",
    openBeside: "Ouvrir à côté",
    resize: "Redimensionner la barre latérale",
    conversations: "Conversations",
    agents: "Agents",
    projects: "Projets",
    recentBots: "Agents récents",
    newProject: "Nouveau projet",
    directMessages: "Messages",
    subscriptions: "Abonnements",
    working: "Au travail",
    waiting: "Attend ta réponse",
  },
});

/** The list's width until dragged, and how far it can be dragged (px). */
export const SIDEBAR_WIDTH = 240 + LIGHTS_WIDTH;
const SIDEBAR_MIN = 240 + LIGHTS_WIDTH;
const SIDEBAR_MAX = 480;
const clampWidth = (px: number) => Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(px)));

/**
 * Desktop: the conversation list, a panel on the grey chrome beside the workspace (hidden with ⌘B
 * or outside the Conversations zone of the rail), its edge dragged to widen it.
 * Mobile: the list is the home screen, full width, and hides as soon as a thread is open.
 */
export function AppSidebar({ width, onWidthChange }: { width: number; onWidthChange: (px: number) => void }) {
  const { isMobile, open } = useSidebar();
  const atRoot = useLocation({ select: (l) => l.pathname === "/" });
  if (!isMobile) {
    if (!open) return null;
    return (
      <Sidebar collapsible="none" style={{ "--sidebar-width": `${width}px` } as CSSProperties} className="relative shrink-0">
        <DesktopSidebar />
        <SidebarResizer width={width} onWidthChange={onWidthChange} />
      </Sidebar>
    );
  }
  return atRoot ? (
    <Sidebar collapsible="none" className="h-dvh w-full">
      <DesktopSidebar />
    </Sidebar>
  ) : null;
}

/**
 * The sidebar's right edge: dragged (or moved with the arrow keys) to change its width, double
 * clicked to reset it; dragged well past its narrowest, it folds to the icon rail.
 */
function SidebarResizer({ width, onWidthChange }: { width: number; onWidthChange: (px: number) => void }) {
  const t = useT(messages);
  const { setOpen } = useSidebar();
  const resize = (px: number) => {
    onWidthChange(px);
    writeSize("sidebar", px);
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    const startX = e.clientX;
    let last = width;
    el.setPointerCapture(e.pointerId);
    document.body.dataset.resizing = "";
    const move = (ev: globalThis.PointerEvent) => {
      const raw = width + ev.clientX - startX;
      if (raw < SIDEBAR_MIN - 80) {
        end();
        setOpen(false);
        return;
      }
      last = clampWidth(raw);
      onWidthChange(last);
    };
    const end = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      delete document.body.dataset.resizing;
      writeSize("sidebar", last);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 48 : 16;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      resize(clampWidth(width + (e.key === "ArrowRight" ? step : -step)));
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      resize(e.key === "Home" ? SIDEBAR_MIN : SIDEBAR_MAX);
    }
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t.resize}
      aria-valuenow={width}
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onDoubleClick={() => resize(SIDEBAR_WIDTH)}
      onKeyDown={onKeyDown}
      className="absolute inset-y-0 right-0 z-20 w-2 cursor-col-resize outline-none after:absolute after:inset-y-0 after:right-0 after:w-0.5 after:transition-colors hover:after:bg-ring/50 focus-visible:after:bg-ring"
    />
  );
}

/**
 * Desktop links of the sidebar: ⌘/Ctrl-click or a middle click opens in a new tab, and they can be
 * dragged onto a pane (its edges open a new pane).
 */
function tabLink(path: string, desktop: boolean) {
  if (!desktop) return {};
  return {
    onClick: (e: MouseEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      e.preventDefault();
      openHere(path, true);
    },
    onAuxClick: (e: MouseEvent) => {
      if (e.button !== 1) return;
      e.preventDefault();
      openHere(path, true);
    },
    onDragStart: (e: DragEvent) => startTabDrag(e, path),
  };
}

/**
 * Desktop (Figma « Agora v3 · pages », its sidebar): the organisation (its menu) and search; four
 * places — the inbox (unread in a blue pill), every discussion, the code sessions (what runs, with
 * its mark) and the agents; then the projects, each with its emoji and the mark of a session at work
 * in it; then the bots that spoke last, each opening its thread. At the bottom, the coding
 * subscriptions (share used, details on hover), memory, artifacts, the marketplace and your account.
 */
function DesktopSidebar() {
  const { conversationId } = useParams({ strict: false }) as { conversationId?: string };
  const { user } = useRouteContext({ from: "/app" });
  const pathname = useLocation({ select: (l) => l.pathname });
  const t = useT(messages);
  const org = useOrgName();
  const [market, setMarket] = useState(false);
  const [newProject, setNewProject] = useState(false);
  const conversationList = useQuery(conversationsQuery);
  const { data: conversations = [], isPending } = conversationList;
  const { data: digest } = useQuery(digestQuery);
  // What waits for your decision (the Accueil): a session, a mention, a task, a held mail.
  const waiting = useWaitingCount();
  // The conversations a session is running in, picked out so a session's every step does not redraw the sidebar.
  const { data: runningIn = [] } = useQuery({
    ...allCodeSessionsQuery,
    select: (list) => list.filter((s) => codeSessionState(s) === "running").map((s) => s.conversationId),
  });
  const list = conversations.map((c) => ({ ...c, name: conversationTitle(c, user.id) }));
  const [folded, toggleFold] = useFoldedGroups();
  const topProjects = list.filter((c) => c.kind === "group" && !c.parentId);
  const projectOf = (id: string) => {
    const c = conversations.find((x) => x.id === id);
    return c?.parentId ?? id;
  };
  const busyProjects = new Set(runningIn.map(projectOf));
  const activeProject = conversationId ? projectOf(conversationId) : undefined;
  const plans = usePlans();
  const isAdmin = user.role === "admin";
  const navRow = "h-7.5 gap-2.5 text-ui data-active:font-normal";

  return (
    <>
      <SidebarHeader className="px-3 pt-3.5 pb-0 desktop-app:pt-2 desktop-app:pl-23">
        <div className="flex h-9 items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="-ml-1 min-w-0 shrink gap-2 px-2 text-ui font-medium" />}>
              <OrgLogo className="size-4.5" />
              <span className="truncate">{org}</span>
              <ChevronDownIcon className="size-3 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuGroup>
                <DropdownMenuItem render={<Link to="/new" />}>
                  <PlusIcon /> {t.newConversation}
                </DropdownMenuItem>
                {digest && (
                  <DropdownMenuItem onClick={() => setDigestOpen(true)}>
                    <FileTextIcon /> {t.digest}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem render={<Link to="/tasks" />}>
                  <TaskListIcon /> {t.tasks}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => openSettings("usage")}>
                  <ChartIcon /> {t.usageNav}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="flex-1" />
          <ShortcutTooltip label={t.search} shortcut={shortcuts.palette}>
            <Button variant="ghost" size="icon-sm" aria-label={t.search} onClick={() => setOverlay("palette")}>
              <SearchIcon />
            </Button>
          </ShortcutTooltip>
        </div>
      </SidebarHeader>

      <SidebarContent role="navigation" aria-label={t.conversations} className="gap-0 px-1">
        <SidebarGroup className="pt-5.5">
          <SidebarMenu className="gap-px">
            <SidebarMenuItem>
              <SidebarMenuButton isActive={pathname.startsWith("/home")} className={navRow} render={<Link to="/home" {...tabLink("/home", true)} />}>
                <HomeIcon />
                <span>{t.home}</span>
              </SidebarMenuButton>
              {waiting > 0 && (
                <SidebarMenuBadge aria-label={t.waitingHome(waiting)} className="rounded-full bg-brand px-1.5 font-medium text-white peer-hover/menu-button:text-white peer-data-active/menu-button:text-white">
                  {waiting}
                </SidebarMenuBadge>
              )}
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton isActive={pathname.startsWith("/discussions") || pathname === "/new"} className={navRow} render={<Link to="/discussions" {...tabLink("/discussions", true)} />}>
                <ChatsIcon />
                <span>{t.discussionsNav}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton isActive={pathname.startsWith("/sessions")} className={navRow} render={<Link to="/sessions" {...tabLink("/sessions", true)} />}>
                <TerminalIcon />
                <span>{t.sessionsNav}</span>
              </SidebarMenuButton>
              {runningIn.length > 0 && (
                <SidebarMenuBadge aria-label={t.runningSessions(runningIn.length)} className="gap-1 font-normal text-muted-foreground">
                  <CodeStateIcon state="running" className="size-3" />
                  {runningIn.length}
                </SidebarMenuBadge>
              )}
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton isActive={pathname.startsWith("/agents")} className={navRow} render={<Link to="/agents" {...tabLink("/agents", true)} />}>
                <BotIcon />
                <span>{t.agents}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        {isPending && <ListSkeleton />}
        {!isPending && conversationList.error && !list.length && <EmptyList query={false} list={conversationList} />}
        {/* Linear's group: the name folds the list away; the chevron shows on hover, and stays when folded. */}
        <Collapsible open={!folded.has("projects")} onOpenChange={() => toggleFold("projects")} render={<SidebarGroup className="group/fold pt-3.5" />}>
          <SidebarGroupAction aria-label={t.newProject} title={t.newProject} onClick={() => setNewProject(true)} className="top-3">
            <PlusIcon />
          </SidebarGroupAction>
          <SidebarGroupLabel render={<CollapsibleTrigger />} className="h-auto w-fit cursor-pointer gap-1 pb-1 leading-4.25 font-normal text-muted-foreground hover:text-foreground">
            {t.projects}
            <ChevronDownIcon className={cn("size-3! transition-[rotate] duration-150", folded.has("projects") && "-rotate-90")} />
          </SidebarGroupLabel>
          <CollapsibleContent>
            <SidebarGroupContent>
              <SidebarMenu className="gap-px">
                {topProjects.map((p) => (
                  <ProjectRow
                    key={p.id}
                    project={p}
                    active={pathname === `/p/${p.id}` || activeProject === p.id}
                    busy={busyProjects.has(p.id)}
                    unread={list.some((c) => (c.id === p.id || c.parentId === p.id) && c.unread && c.id !== conversationId)}
                  />
                ))}
                {!topProjects.length && <NewProjectRow onClick={() => setNewProject(true)} label={t.newProject} desktop />}
              </SidebarMenu>
            </SidebarGroupContent>
          </CollapsibleContent>
        </Collapsible>
        <RecentBots conversations={conversations} activeId={conversationId} folded={folded.has("bots")} onFold={() => toggleFold("bots")} />
      </SidebarContent>

      <SidebarFooter className="px-3 pb-1.5">
        <SidebarMenu className="gap-px">
          {plans.map((plan) => (
            <QuotaRow key={plan.id} plan={plan} />
          ))}
          {isAdmin && (
            <SidebarMenuItem>
              <SidebarMenuButton className={navRow} onClick={() => openSettings("memory")}>
                <BrainIcon />
                <span>{t.memoryNav}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
          <SidebarMenuItem>
            <SidebarMenuButton isActive={pathname.startsWith("/artifacts")} className={navRow} render={<Link to="/artifacts" {...tabLink("/artifacts", true)} />}>
              <FileCodeIcon />
              <span>{t.artifactsNav}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {isAdmin && (
            <SidebarMenuItem>
              <SidebarMenuButton className={navRow} onClick={() => setMarket(true)}>
                <PlugIcon />
                <span>{t.marketplace}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
          <SidebarMenuItem className="pt-2">
            <UserMenu user={user} />
          </SidebarMenuItem>
        </SidebarMenu>
        {isAdmin && market && <Marketplace onClose={() => setMarket(false)} />}
      </SidebarFooter>
      <NewProjectDialog open={newProject} onOpenChange={setNewProject} />
    </>
  );
}

/**
 * A project in the sidebar: its emoji (or a folder), its name, the running mark while a session works
 * in it, a blue dot for unread inside; its menu on hover. Its discussions live on its page.
 */
function ProjectRow({ project, active, busy, unread }: { project: ConversationSummary & { name: string }; active: boolean; busy: boolean; unread: boolean }) {
  const t = useT(messages);
  const path = `/p/${project.id}`;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={active}
        className="h-7.5 gap-2.5 text-ui data-active:font-normal"
        render={<Link to="/p/$projectId" params={{ projectId: project.id }} aria-current={active ? "page" : undefined} {...tabLink(path, true)} />}
      >
        <ProjectMark project={project} />
        <span className="min-w-0 flex-1 truncate">{project.name}</span>
        {busy && <CodeStateIcon state="running" className="size-3 shrink-0 group-hover/menu-item:hidden" />}
        {unread && !busy && <span className="size-1.5 shrink-0 rounded-full bg-brand group-hover/menu-item:hidden" />}
      </SidebarMenuButton>
      <ProjectMenu project={project} trigger={<SidebarMenuAction showOnHover aria-label={t.projectActions(project.name)} />} />
    </SidebarMenuItem>
  );
}

/** How many bots « Agents récents » lists. */
const RECENT_BOTS = 5;

/**
 * « Agents récents »: the bots that wrote last in your conversations, each opening its thread with you,
 * with the running mark while it replies somewhere and a blue dot when that thread is unread.
 */
function RecentBots({ conversations, activeId, folded, onFold }: { conversations: ConversationSummary[]; activeId?: string; folded: boolean; onFold: () => void }) {
  const t = useT(messages);
  const { data: bots = [] } = useQuery(agentsQuery);
  const working = useWorkingAgents().split(",");
  const recent = bots
    .filter((b): b is AgentSummary & { lastMessageAt: string } => !b.onboarding && !!b.lastMessageAt && !!b.name.trim())
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
    .slice(0, RECENT_BOTS);
  if (!recent.length) return null;
  const threadOf = (id: string) => conversations.find((c) => c.kind === "direct" && c.agents.length === 1 && c.agents[0]!.id === id);
  return (
    <Collapsible open={!folded} onOpenChange={onFold} render={<SidebarGroup className="group/fold pt-3.5" />}>
      <SidebarGroupLabel render={<CollapsibleTrigger />} className="h-auto w-fit cursor-pointer gap-1 pb-1 leading-4.25 font-normal text-muted-foreground hover:text-foreground">
        {t.recentBots}
        <ChevronDownIcon className={cn("size-3! transition-[rotate] duration-150", folded && "-rotate-90")} />
      </SidebarGroupLabel>
      <CollapsibleContent>
        <SidebarGroupContent>
          <SidebarMenu className="gap-px">
            {recent.map((bot) => {
              const thread = threadOf(bot.id);
              const active = !!thread && thread.id === activeId;
              const busy = working.includes(bot.id);
              const unread = !!thread?.unread && !active;
              return (
                <SidebarMenuItem key={bot.id}>
                  <SidebarMenuButton
                    isActive={active}
                    className="h-7.5 gap-2.5 text-ui data-active:font-normal"
                    render={
                      thread ? (
                        <Link to="/c/$conversationId" params={{ conversationId: thread.id }} aria-current={active ? "page" : undefined} {...tabLink(`/c/${thread.id}`, true)} />
                      ) : (
                        <Link to="/a/$agentId" params={{ agentId: bot.id }} />
                      )
                    }
                  >
                    <AgentAvatar agent={bot} className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{bot.name}</span>
                    {busy && (
                      <span role="img" aria-label={t.working} className="flex shrink-0">
                        <CodeStateIcon state="running" className="size-3" />
                      </span>
                    )}
                    {unread && !busy && <span className="size-1.5 shrink-0 rounded-full bg-brand" />}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroupContent>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** The last row of « Projets »: creates one (the group's « + » does the same, this one can't be missed). */
function NewProjectRow({ onClick, label, desktop }: { onClick: () => void; label: string; desktop: boolean }) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton size={desktop ? "default" : "lg"} className={cn("text-muted-foreground", desktop && "h-7.5 gap-2.5 text-ui")} onClick={onClick}>
        <PlusIcon className={desktop ? "size-4" : undefined} />
        <span>{label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function ListSkeleton() {
  return (
    <SidebarGroup>
      <SidebarMenu>
        {[0, 1, 2].map((i) => (
          <SidebarMenuItem key={i}>
            <SidebarMenuSkeleton showIcon />
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}

/** Nothing in the list: none yet, none matching the search (`query`), or the list couldn't be fetched. */
function EmptyList({ query, list }: { query: boolean; list: { error: Error | null; refetch: () => unknown } }) {
  const t = useT(messages);
  const tc = useT(common);
  if (list.error && !query)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyDescription title={list.error.message}>{t.listError}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="secondary" size="sm" onClick={() => void list.refetch()}>
            {tc.retry}
          </Button>
        </EmptyContent>
      </Empty>
    );
  return (
    <Empty>
      <EmptyHeader>
        <EmptyDescription>{query ? t.noMatch : t.empty}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

const FOLDED_KEY = "sidebar:folded";

/** The sidebar groups folded away, remembered in this browser (a convenience: nothing breaks without it). */
function useFoldedGroups(): [Set<string>, (key: string) => void] {
  const [folded, setFolded] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  const toggle = (key: string) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      try {
        localStorage.setItem(FOLDED_KEY, JSON.stringify([...next]));
      } catch {
        // Storage blocked: the fold lasts until the page reloads.
      }
      return next;
    });
  return [folded, toggle];
}

export function UserMenu({ user }: { user: { id: string; name: string; image?: string | null } }) {
  const navigate = useNavigate();
  const t = useT(messages);
  const me = useAvailability(user.id);
  const away = isAway(me);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<SidebarMenuButton tooltip={user.name} className="gap-2.5 text-ui" />}>
        <PersonAvatar person={{ id: user.id, name: user.name, image: user.image ?? null }} className="-mx-0.5 size-5" />
        <span className="min-w-0 flex-1 truncate">{user.name}</span>
        {away && <MoonIcon role="img" aria-label={availabilityLabel(me) ?? t.dnd} className="text-destructive" />}
      </DropdownMenuTrigger>
      {/* Three short groups, as Linear's: you, help, leave. The recap lives in the workspace menu. */}
      <DropdownMenuContent side="top" align="start" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => openProfile(user.id)}>
            <UserIcon /> {t.profile}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openSettings()}>
            <SettingsIcon /> {t.settings}
          </DropdownMenuItem>
          <DndMenu userId={user.id} />
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => setOverlay("help")}>
            <KeyboardIcon /> {t.shortcuts}
            <DropdownMenuShortcut>?</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setWhatsNewOpen(true)}>
            <SparklesIcon /> {t.whatsNew}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={async () => {
              await authClient.signOut();
              navigate({ to: "/login" });
            }}
          >
            <LogOutIcon /> {t.signOut}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "Do not disturb" for a while, or off; the full schedule lives in Settings. */
function DndMenu({ userId }: { userId: string }) {
  const t = useT(messages);
  const schedule = useQuery({ ...presenceQuery, select: (s) => s.schedules?.[userId] }).data;
  const status = useAvailability(userId);
  const qc = useQueryClient();
  const change = useMutation({
    mutationFn: (until: string | null) => setDnd(userId, until),
    // The live "availability" event does the same; this covers a disconnected stream.
    onSettled: () => qc.invalidateQueries({ queryKey: scheduleSettingsQuery(userId).queryKey }),
  });
  const on = status.state === "dnd";
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <MoonIcon className={cn(on && "text-destructive")} /> {t.dnd}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-56">
        {on ? (
          <DropdownMenuGroup>
            <DropdownMenuLabel>{availabilityLabel(status)}</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => change.mutate(null)}>
              <CloseIcon />
              {t.dndOff}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        ) : (
          schedule &&
          dndPresets(schedule).map((p) => (
            <DropdownMenuItem key={p.label} onClick={() => change.mutate(p.until)}>
              <ClockIcon />
              {p.label}
            </DropdownMenuItem>
          ))
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => openSettings("availability")}>
          <CalendarClockIcon />
          {t.schedule}
        </DropdownMenuItem>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
