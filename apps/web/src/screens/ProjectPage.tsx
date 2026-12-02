import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useRouteContext, useSearch } from "@tanstack/react-router";
import type { ConversationEvent } from "@agora/core";
import { useRef, useState, type ReactNode } from "react";
import { AgentAvatar } from "@/components/AgentAvatar";
import { PersonAvatar } from "@/components/ConversationAvatar";
import { ProjectListPane, projectThreads, runningSessions } from "@/components/project/ProjectListPane";
import { ProjectSettings } from "@/components/project/ProjectSettings";
import { DetailHeader, TwoPane } from "@/components/TwoPane";
import { ChatsIcon, FileIcon, FilesIcon, FileTextIcon, HistoryIcon, MoreIcon, PlusIcon, SearchIcon, SettingsIcon, TerminalIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
import { defineMessages, useLocale, useT } from "@/i18n";
import { useEventText } from "@/i18n/events";
import { api, attachmentUrl, conversationPath, uploadAttachment, type ConversationSummary } from "@/lib/api";
import { allCodeSessionsQuery } from "@/lib/code-sessions";
import { dayLabel, listTime } from "@/lib/dates";
import { useOpenParam } from "@/lib/open-param";
import { useOrgTitle } from "@/lib/org";
import { conversationTitle } from "@/lib/participants";
import { conversationsQuery } from "@/lib/queries";
import type { ProjectTab } from "@/router";
import { ConversationView } from "@/screens/Conversation";
import { ProjectDiscussionList } from "@/screens/ProjectDiscussions";
import { projectSessionGroups, SessionGroups } from "@/screens/Sessions";

const messages = defineMessages({
  en: {
    projects: "Projects",
    tabs: {
      overview: "Overview",
      settings: "Project settings",
      discussions: "Discussions",
      sessions: "Sessions",
      data: "Data",
      activity: "Activity",
    } satisfies Record<ProjectTab, string>,
    notFound: "This project doesn't exist, or you're not in it anymore.",
    add: "Add",
    noSessions: "No code session in this project yet.",
    activity: "Activity",
    noActivity: "Nothing yet.",
    data: "Data",
    dataIntro: "The project's files and pages: the bots and code sessions read them, and put what they make here.",
    search: "Search",
    pages: "Pages",
    files: "Files",
    version: (n: number) => `Version ${n}`,
    noData: "No file or page yet. Add one, or ask a bot for a page.",
    noMatch: "Nothing matches.",
    uploadFailed: "The file couldn't be added.",
    inDiscussion: (name: string) => `in ${name}`,
    general: "General",
    newDiscussion: "New discussion",
    createFailed: "Couldn't create the discussion.",
    views: "Project views",
  },
  fr: {
    projects: "Projets",
    tabs: {
      overview: "Vue d'ensemble",
      settings: "Réglages du projet",
      discussions: "Discussions",
      sessions: "Sessions",
      data: "Données",
      activity: "Activité",
    },
    notFound: "Ce projet n'existe pas, ou tu n'en fais plus partie.",
    add: "Ajouter",
    noSessions: "Aucune session de code dans ce projet pour l'instant.",
    activity: "Activité",
    noActivity: "Rien pour l'instant.",
    data: "Données",
    dataIntro: "Les fichiers et pages du projet : les bots et les sessions de code les lisent, et y déposent ce qu'ils produisent.",
    search: "Rechercher",
    pages: "Pages",
    files: "Fichiers",
    version: (n: number) => `Version ${n}`,
    noData: "Aucun fichier ni page pour l'instant. Ajoutes-en un, ou demande une page à un bot.",
    noMatch: "Rien ne correspond.",
    uploadFailed: "Le fichier n'a pas pu être ajouté.",
    inDiscussion: (name: string) => `dans ${name}`,
    general: "Général",
    newDiscussion: "Nouvelle discussion",
    createFailed: "Impossible de créer la discussion.",
    views: "Vues du projet",
  },
});

type Named = ConversationSummary & { name: string };
type ProjectData = {
  files: { id: string; conversationId: string; name: string; mime: string; size: number; createdAt: string; discussion: string | null; author: { kind: "user" | "agent"; id: string } | null }[];
  pages: { id: string; conversationId: string; title: string; version: number; updatedAt: string; discussion: string | null }[];
};
type ActivityRow = { id: string; conversationId: string; discussion: string | null; event: ConversationEvent | null; text: string; createdAt: string };

const activityQuery = (id: string) => ({ queryKey: ["project-activity", id], queryFn: () => api<ActivityRow[]>(conversationPath(id, "/project/activity")) });
const dataQuery = (id: string) => ({ queryKey: ["project-data", id], queryFn: () => api<ProjectData>(conversationPath(id, "/project/data")) });

/** A project's page (Figma « Agora v3 », 749:348): its list and the open discussion, see ProjectView. */
export function ProjectPage() {
  const { projectId } = useParams({ from: "/app/p/$projectId" });
  const { tab = "overview" } = useSearch({ from: "/app/p/$projectId" });
  return <ProjectView projectId={projectId} tab={tab} />;
}

/**
 * The page itself: a route on a phone, a workspace tab on desktop. Figma « V3 · Projet » (749:348): its
 * list on the left (code sessions under way, discussions), the open discussion's thread on the right, the
 * last active one by default. Its panels (overview, discussions and archive, sessions, data, activity)
 * open in the right pane from the list's « ⋯ » menu, or from the URL's `?tab=`; the discussion open is `?open=`.
 * On a phone, the list alone, or what it opened alone.
 */
export function ProjectView({ projectId, tab }: { projectId: string; tab: ProjectTab }) {
  const { user } = useRouteContext({ from: "/app" });
  const t = useT(messages);
  const { data: list, isPending } = useQuery(conversationsQuery);
  const named: Named[] = (list ?? []).map((x) => ({ ...x, name: conversationTitle(x, user.id) }));
  const project = named.find((x) => x.id === projectId && !x.parentId && x.kind === "group");
  useOrgTitle(project?.name ?? t.projects);

  if (isPending)
    return (
      <section className="grid h-full min-w-0 flex-1 place-items-center bg-background">
        <Spinner />
      </section>
    );
  if (!project)
    return (
      <section className="flex h-full min-w-0 flex-1 flex-col bg-background">
        <Empty className="mt-10">
          <EmptyHeader>
            <EmptyDescription>{t.notFound}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </section>
    );
  // Another project starts on its own last active discussion.
  return <ProjectPanes key={projectId} project={project} named={named} tab={tab} />;
}

/** The « ⋯ » menu: the project's settings first, then its panels (the URL's default, « overview », is the thread). */
const MENU_TABS: { tab: ProjectTab; icon: ReactNode }[] = [
  { tab: "settings", icon: <SettingsIcon /> },
  { tab: "discussions", icon: <ChatsIcon /> },
  { tab: "sessions", icon: <TerminalIcon /> },
  { tab: "data", icon: <FilesIcon /> },
  { tab: "activity", icon: <HistoryIcon /> },
];

function ProjectPanes({ project, named, tab }: { project: Named; named: Named[]; tab: ProjectTab }) {
  const t = useT(messages);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const projectId = project.id;
  const { data: allSessions = [] } = useQuery(allCodeSessionsQuery);
  const discussions = named.filter((x) => x.parentId === projectId && !x.archived);
  const ids = new Set([projectId, ...named.filter((x) => x.parentId === projectId).map((x) => x.id)]);
  const sessions = allSessions.filter((s) => ids.has(s.conversationId));
  const threads = projectThreads(project, discussions, t.general);

  // The panel open, from `?tab=` (its default, « overview », shows the thread).
  const panel: ProjectTab | null = tab !== "overview" ? tab : null;
  // `?open=`: the discussion open, while it is still one of the project's (else the last active one).
  const [open, setOpen] = useOpenParam();
  const threadId = (threads.find((x) => x.id === open) ?? threads[0])!.id;
  /** Both params in one navigation: two in a row would each start from the same old URL. */
  const go = (next: { open?: string; tab?: ProjectTab }) =>
    void navigate({ to: ".", search: ((prev: Record<string, unknown>) => ({ ...prev, open: next.open, tab: next.tab })) as never, replace: true });
  const openPanel = (next: ProjectTab) => go({ tab: next });
  const openThread = (id: string) => (panel ? go({ open: id }) : setOpen(id));
  const back = () => (panel ? go({}) : setOpen(undefined));

  // A new discussion opens here, beside the list, rather than on a page of its own.
  const create = useMutation({
    mutationFn: () => api<{ id: string }>(conversationPath(projectId, "/discussions"), { method: "POST", body: JSON.stringify({}) }),
    onSuccess: async ({ id }) => {
      await qc.invalidateQueries({ queryKey: conversationsQuery.queryKey });
      openThread(id);
    },
    meta: { error: t.createFailed },
  });

  const actions = (
    <>
      <Button variant="secondary" size="icon-sm" aria-label={t.newDiscussion} disabled={create.isPending} onClick={() => create.mutate()}>
        <PlusIcon />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={t.tabs.settings} aria-pressed={panel === "settings"} onClick={() => openPanel("settings")}>
        <SettingsIcon />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.views} />}>
          <MoreIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuGroup>
            {MENU_TABS.map(({ tab: k, icon }) => (
              <DropdownMenuItem key={k} onClick={() => openPanel(k)}>
                {icon}
                {t.tabs[k]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );

  return (
    <TwoPane
      className="bg-background"
      detailOpen={!!open || !!panel}
      onBack={back}
      list={
        <ProjectListPane
          project={project}
          threads={threads}
          sessions={runningSessions(sessions)}
          selectedId={panel ? null : threadId}
          onSelect={openThread}
          actions={actions}
        />
      }
    >
      {!panel ? (
        <ConversationView key={threadId} conversationId={threadId} />
      ) : (
        <ProjectPanel project={project} named={named} tab={panel} sessions={sessions} onCreate={() => create.mutate()} />
      )}
    </TwoPane>
  );
}

/** One of the project's panels in the right pane, under its name. */
function ProjectPanel({
  project,
  named,
  tab,
  sessions,
  onCreate,
}: {
  project: Named;
  named: Named[];
  tab: ProjectTab;
  sessions: ReturnType<typeof projectSessionGroups>["toDecide"];
  onCreate: () => void;
}) {
  const t = useT(messages);
  return (
    <>
      <DetailHeader title={t.tabs[tab]} />
      {tab === "settings" || tab === "overview" ? (
        <ProjectSettings project={project} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {tab === "sessions" ? (
            <SessionsTab sessions={sessions} />
          ) : (
            <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-8 px-4 pt-8 pb-16 md:px-8">
              {tab === "discussions" && <ProjectDiscussionList project={project} named={named} onCreate={onCreate} />}
              {tab === "data" && <DataTab projectId={project.id} named={named} />}
              {tab === "activity" && <ActivityList projectId={project.id} />}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/* ---------- sessions ---------- */

function SessionsTab({ sessions }: { sessions: ReturnType<typeof projectSessionGroups>["toDecide"] }) {
  const t = useT(messages);
  const { toDecide, groups } = projectSessionGroups(sessions);
  if (!sessions.length)
    return (
      <Empty className="mt-10">
        <EmptyHeader>
          <EmptyTitle>{t.noSessions}</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  return <SessionGroups toDecide={toDecide} groups={groups} grouping="state" />;
}

/* ---------- data ---------- */

const size = (n: number) => (n < 1024 ? `${n} o` : n < 1024 ** 2 ? `${Math.round(n / 1024)} Ko` : `${(n / 1024 ** 2).toFixed(1).replace(".", ",")} Mo`);

function DataTab({ projectId, named }: { projectId: string; named: Named[] }) {
  const t = useT(messages);
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const { data, isPending } = useQuery(dataQuery(projectId));
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      for (const f of files) await uploadAttachment(projectId, f);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["project-data", projectId] }),
    meta: { error: t.uploadFailed },
  });
  const query = q.trim().toLowerCase();
  const pages = (data?.pages ?? []).filter((p) => p.title.toLowerCase().includes(query));
  const files = (data?.files ?? []).filter((f) => f.name.toLowerCase().includes(query));
  const author = (a: ProjectData["files"][number]["author"]) => {
    if (!a) return null;
    for (const c of named) {
      if (a.kind === "agent") {
        const bot = c.agents.find((x) => x.id === a.id);
        if (bot) return { name: bot.name, mark: <AgentAvatar agent={bot} className="size-4" /> };
      } else {
        const m = c.members.find((x) => x.id === a.id);
        if (m) return { name: m.name, mark: <PersonAvatar person={m} className="size-4" /> };
      }
    }
    return null;
  };
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <h2 className="text-xl font-medium">{t.data}</h2>
          <span className="flex-1" />
          <InputGroup className="w-48">
            <InputGroupInput value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search} aria-label={t.search} />
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
          </InputGroup>
          <Button disabled={upload.isPending} onClick={() => input.current?.click()}>
            {t.add}
          </Button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])];
              e.target.value = "";
              if (picked.length) upload.mutate(picked);
            }}
          />
        </div>
        <p className="text-ui text-muted-foreground">{t.dataIntro}</p>
      </div>
      {isPending ? (
        <Spinner />
      ) : !pages.length && !files.length ? (
        <p className="text-ui text-muted-foreground">{query ? t.noMatch : t.noData}</p>
      ) : (
        <>
          {pages.length > 0 && (
            <section className="flex flex-col gap-1">
              <h3 className="px-2 text-xs font-medium text-muted-foreground">{t.pages}</h3>
              <ItemGroup>
                {pages.map((p) => (
                  <Item key={p.id} size="sm" render={<Link to="/artifacts/$artifactId" params={{ artifactId: p.id }} />}>
                    <ItemMedia>
                      <FileTextIcon className="size-4 text-muted-foreground" />
                    </ItemMedia>
                    <ItemContent className="flex-row items-center gap-2">
                      <ItemTitle>{p.title}</ItemTitle>
                      <ItemDescription>{t.version(p.version)}</ItemDescription>
                    </ItemContent>
                    <ItemActions className="text-xs text-muted-foreground">
                      {p.discussion && <span className="max-w-48 truncate">{t.inDiscussion(p.discussion)}</span>}
                      <span className="tabular-nums">{listTime(new Date(p.updatedAt))}</span>
                    </ItemActions>
                  </Item>
                ))}
              </ItemGroup>
            </section>
          )}
          {files.length > 0 && (
            <section className="flex flex-col gap-1">
              <h3 className="px-2 text-xs font-medium text-muted-foreground">{t.files}</h3>
              <ItemGroup>
                {files.map((f) => {
                  const by = author(f.author);
                  return (
                    <Item key={f.id} size="sm" render={<a href={attachmentUrl(f.id)} target="_blank" rel="noreferrer" />}>
                      <ItemMedia>
                        <FileIcon className="size-4 text-muted-foreground" />
                      </ItemMedia>
                      <ItemContent className="flex-row items-center gap-2">
                        <ItemTitle className="truncate">{f.name}</ItemTitle>
                        <ItemDescription>{size(f.size)}</ItemDescription>
                      </ItemContent>
                      <ItemActions className="text-xs text-muted-foreground">
                        {by && (
                          <span className="flex items-center gap-1.5">
                            {by.mark}
                            {by.name}
                          </span>
                        )}
                        <span className="tabular-nums">{listTime(new Date(f.createdAt))}</span>
                      </ItemActions>
                    </Item>
                  );
                })}
              </ItemGroup>
            </section>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- activity ---------- */

/** The project's events, grouped by day. */
function ActivityList({ projectId }: { projectId: string }) {
  const t = useT(messages);
  const locale = useLocale();
  const eventText = useEventText();
  const { data = [], isPending } = useQuery(activityQuery(projectId));
  if (isPending) return <Spinner />;
  if (!data.length) return <p className="text-ui text-muted-foreground">{t.noActivity}</p>;
  const row = (a: ActivityRow) => {
    const text = eventText(a.text, a.event);
    const actor = a.event && "actor" in a.event ? (a.event.actor as string) : null;
    const lead = actor && text.startsWith(actor) ? actor : null;
    return (
      <Link
        key={a.id}
        to="/c/$conversationId"
        params={{ conversationId: a.conversationId }}
        search={{ m: a.id }}
        className="flex gap-3 rounded-md px-2 py-2 text-ui hover:bg-muted/50"
      >
        <span className="min-w-0 flex-1 text-muted-foreground">
          {lead ? (
            <>
              <span className="font-medium text-foreground">{lead}</span>
              {text.slice(lead.length)}
            </>
          ) : (
            text
          )}
          {a.discussion && <span className="text-muted-foreground/70"> {t.inDiscussion(a.discussion)}</span>}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {new Date(a.createdAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
        </span>
      </Link>
    );
  };
  const days = new Map<string, ActivityRow[]>();
  for (const a of data) {
    const key = dayLabel(new Date(a.createdAt));
    days.set(key, [...(days.get(key) ?? []), a]);
  }
  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-xl font-medium">{t.activity}</h2>
      {[...days].map(([day, rows]) => (
        <section key={day} className="flex flex-col gap-1">
          <h3 className="px-2 text-xs font-medium text-muted-foreground">{day}</h3>
          {rows.map(row)}
        </section>
      ))}
    </div>
  );
}
