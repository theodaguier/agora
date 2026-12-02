import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouteContext } from "@tanstack/react-router";
import { plainPreview } from "@agora/core";
import { useRef, useState, type ReactNode } from "react";
import { AgentAvatar } from "@/components/AgentAvatar";
import { PersonAvatar } from "@/components/ConversationAvatar";
import { TaskStatusIcon } from "@/components/Marks";
import { MessageText } from "@/components/MessageText";
import { ProjectMark, inboxTime, usePlaces, type Place } from "@/components/discussions/places";
import { ArrowUpIcon, CheckIcon, CloseIcon, InboxIcon, MailIcon, MoreIcon, PanelRightIcon, PaperclipIcon, ReplyIcon, TerminalIcon, WarningIcon } from "@/components/icons";
import { useOpenParam } from "@/lib/open-param";
import { DetailHeader, PaneBody, PaneGroup, PaneHeader, paneRow, TwoPane } from "@/components/TwoPane";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { defineMessages, useT } from "@/i18n";
import { common } from "@agora/core/i18n";
import { useOrgTitle } from "@/lib/org";
import { api, sendMessage, uploadAttachment, type Attachment, type InboxItem, type InboxKind, type Message, type TaskStatus } from "@/lib/api";
import { ageLabel } from "@/lib/dates";
import { inboxQuery, messagesQuery, tasksQuery } from "@/lib/queries";
import { codeSessionsQuery } from "@/lib/code-sessions";
import { ModelLogo } from "@/components/ProviderLogo";
import { ConversationView } from "@/screens/Conversation";
import { cn } from "@/lib/utils";

const messages = defineMessages({
  en: {
    title: "Inbox",
    unreadGroup: "Unread",
    earlier: "Earlier",
    markAllRead: "Mark all read",
    unread: "Unread",
    tasks: "My tasks",
    markRead: "Mark as read",
    markUnread: "Mark as unread",
    markFailed: "Couldn't update the inbox.",
    actions: "Actions",
    someone: "Someone",
    /** What the actor did, after their name. */
    verb: {
      mention: "mentioned you",
      reply: "replied to you",
      "task.assigned": "assigned you the task",
      "task.done": "completed the task",
    } as Record<InboxKind, string>,
    /** Where it happened: the project, then the discussion in it. */
    place: (project: string, discussion: string) => `${project}, ${discussion}`,
    activity: "Activity",
    created: (assigned: boolean): string => (assigned ? "created the task and assigned it to you" : "created the task"),
    properties: "Properties",
    status: "Status",
    assignees: "Assigned to",
    conversation: "Conversation",
    session: "Session",
    toggleProperties: "Show or hide the properties",
    comment: "Leave a comment…",
    removeFile: (name: string) => `Remove ${name}`,
    uploadFailed: "Couldn't attach the file.",
    statusLabel: { todo: "To do", in_progress: "In progress", done: "Done" } as Record<TaskStatus, string>,
    attach: "Attach a file",
    send: "Send",
    sendFailed: "Couldn't send the reply.",
    emptyTitle: "Nothing yet",
    empty: "Mentions, replies and tasks that concern you land here.",
    errorTitle: "Inbox unavailable",
    error: "Your inbox can't be reached right now.",
    openConversation: "Open the conversation",
    openTasks: "Open my tasks",
    pick: "Pick an item to see it here.",
  },
  fr: {
    title: "Boîte de réception",
    unreadGroup: "Non lus",
    earlier: "Plus tôt",
    markAllRead: "Tout marquer lu",
    unread: "Non lu",
    tasks: "Mes tâches",
    markRead: "Marquer comme lu",
    markUnread: "Marquer comme non lu",
    markFailed: "Mise à jour impossible.",
    actions: "Actions",
    someone: "Quelqu’un",
    verb: {
      mention: "t’a mentionné",
      reply: "t’a répondu",
      "task.assigned": "t’a assigné la tâche",
      "task.done": "a terminé la tâche",
    },
    place: (project: string, discussion: string) => `${project}, ${discussion}`,
    activity: "Activité",
    created: (assigned: boolean) => (assigned ? "a créé la tâche et te l’a assignée" : "a créé la tâche"),
    properties: "Propriétés",
    status: "Statut",
    assignees: "Assignée à",
    conversation: "Conversation",
    session: "Session",
    toggleProperties: "Afficher ou masquer les propriétés",
    comment: "Laisser un commentaire…",
    removeFile: (name: string) => `Retirer ${name}`,
    uploadFailed: "Fichier non joint.",
    statusLabel: { todo: "À faire", in_progress: "En cours", done: "Terminée" },
    attach: "Joindre un fichier",
    send: "Envoyer",
    sendFailed: "Réponse non envoyée.",
    emptyTitle: "Rien pour l’instant",
    empty: "Les mentions, réponses et tâches qui te concernent arrivent ici.",
    errorTitle: "Boîte indisponible",
    error: "Ta boîte de réception est injoignable pour le moment.",
    openConversation: "Ouvrir la conversation",
    openTasks: "Ouvrir les tâches",
    pick: "Choisis un élément pour le voir ici.",
  },
});

const onTaskKind = (kind: InboxKind) => kind === "task.assigned" || kind === "task.done";

/**
 * Figma « Agora v3 · pages › Boîte de réception »: what concerns you, the unread first, beside the item
 * it opens — a message in its thread (on that message), a task in its detail — kept in the URL as
 * `?open=<item id>`. A phone shows one pane at a time.
 */
export function Inbox() {
  const t = useT(messages);
  useOrgTitle(t.title);
  const qc = useQueryClient();
  const c = useT(common);
  const { data, isPending, isError, error, refetch } = useQuery(inboxQuery());
  const items = data?.items ?? [];
  const { places } = usePlaces();
  // Read here: kept under « Unread » (without its dot) while the page is open, so a row doesn't jump away from under the pointer.
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set());
  const unread = items.filter((i) => !i.read || kept.has(i.id));
  const earlier = items.filter((i) => i.read && !kept.has(i.id));
  const [open, setOpen] = useOpenParam();
  const selected = items.find((i) => i.id === open) ?? unread[0] ?? earlier[0];
  const markAll = useMutation({
    mutationFn: () => api("/inbox/read", { method: "POST", body: JSON.stringify({}) }),
    onSuccess: () => setKept(new Set()),
    onSettled: () => qc.invalidateQueries({ queryKey: ["inbox"] }),
    meta: { error: t.markFailed },
  });
  const pick = (item: InboxItem) => {
    setOpen(item.id);
    if (!item.read) setKept((s) => new Set(s).add(item.id));
  };
  const row = (item: InboxItem) => <InboxRow key={item.id} item={item} places={places} active={selected?.id === item.id} onPick={() => pick(item)} />;

  const list = (
    <>
      <PaneHeader
        title={t.title}
        action={
          <Button variant="secondary" size="xs" disabled={!data?.unread || markAll.isPending} onClick={() => markAll.mutate()}>
            {t.markAllRead}
          </Button>
        }
      />
      <PaneBody>
        {isPending ? (
          <div className="flex flex-col gap-2 px-2 pt-1">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : isError ? (
          <Empty className="mt-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <WarningIcon />
              </EmptyMedia>
              <EmptyTitle>{t.errorTitle}</EmptyTitle>
              <EmptyDescription title={error.message}>{t.error}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="secondary" onClick={() => void refetch()}>
                {c.retry}
              </Button>
            </EmptyContent>
          </Empty>
        ) : !items.length ? (
          <Empty className="mt-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <InboxIcon />
              </EmptyMedia>
              <EmptyTitle>{t.emptyTitle}</EmptyTitle>
              <EmptyDescription>{t.empty}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            {unread.length > 0 && (
              <PaneGroup label={t.unreadGroup} count={unread.filter((i) => !i.read).length || undefined}>
                {unread.map(row)}
              </PaneGroup>
            )}
            {earlier.length > 0 && <PaneGroup label={t.earlier}>{earlier.map(row)}</PaneGroup>}
          </>
        )}
      </PaneBody>
    </>
  );

  return (
    <TwoPane list={list} className="bg-background" detailOpen={!!open} onBack={() => setOpen(undefined)}>
      {selected && onTaskKind(selected.kind) ? (
        <TaskItemView key={selected.id} item={selected} places={places} />
      ) : selected?.conversationId ? (
        <ConversationView key={selected.id} conversationId={selected.conversationId} focus={selected.messageId ?? undefined} />
      ) : (
        !isPending && (
          <Empty className="flex-1">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <InboxIcon />
              </EmptyMedia>
              <EmptyDescription>{t.pick}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )
      )}
    </TwoPane>
  );
}

/** What an item is about and where it leads: who did what, its place, its words, and opening it (read on the way). */
function useInboxItem(item: InboxItem, places: Map<string, Place>) {
  const t = useT(messages);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const at = item.conversationId ? places.get(item.conversationId) : undefined;
  const onTask = onTaskKind(item.kind);
  const who = item.actor?.name ?? t.someone;
  // A project's discussion by its project and its name; a direct conversation says nothing more than who wrote.
  const place = at?.project && at.projectName ? { project: at.project, label: t.place(at.projectName, at.name) } : null;
  const preview = onTask ? (item.task?.title ?? item.text) : plainPreview(item.text);
  const setRead = useMutation({
    mutationFn: ({ read }: { read: boolean }) => api("/inbox/read", { method: "POST", body: JSON.stringify({ ids: [item.id], read }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["inbox"] }),
    meta: { error: t.markFailed },
  });
  const open = () => {
    if (!item.read) setRead.mutate({ read: true });
    if (onTask) navigate({ to: "/tasks" });
    else if (item.conversationId)
      navigate({ to: "/c/$conversationId", params: { conversationId: item.conversationId }, search: item.messageId ? { m: item.messageId } : {} });
  };
  return { onTask, who, place, preview, setRead, open };
}

/** Who did it: a bot's face, a colleague's, or an empty one. */
function Face({ author, className }: { author: Message["author"] | InboxItem["actor"]; className: string }) {
  if (!author)
    return (
      <Avatar className={className}>
        <AvatarFallback />
      </Avatar>
    );
  return author.kind === "agent" ? <AgentAvatar agent={author} className={className} /> : <PersonAvatar person={author} className={className} />;
}

/**
 * A row (Figma): the actor's face, « <who> replied to you » with the time and the unread dot, the
 * place (project's emoji, project, discussion), then the words. A right click opens it in its own tab
 * or marks it read or unread.
 */
function InboxRow({ item, places, active, onPick }: { item: InboxItem; places: Map<string, Place>; active: boolean; onPick: () => void }) {
  const t = useT(messages);
  const { onTask, who, place, preview, setRead, open } = useInboxItem(item, places);
  const row = (
    <button
      type="button"
      aria-current={active || undefined}
      onClick={() => {
        onPick();
        if (!item.read) setRead.mutate({ read: true });
      }}
      className={paneRow(active, "items-start")}
    >
      <Face author={item.actor} className="mt-px size-5" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate">
            <span className="font-medium">{who}</span> <span className="text-muted-foreground">{t.verb[item.kind]}</span>
          </span>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{inboxTime(new Date(item.createdAt))}</span>
          {!item.read && <span role="img" aria-label={t.unread} className="size-1.5 shrink-0 rounded-full bg-brand" />}
        </span>
        {place && (
          <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <ProjectMark project={place.project} />
            <span className="truncate">{place.label}</span>
          </span>
        )}
        {preview && <span className="truncate text-xs">{preview}</span>}
      </span>
    </button>
  );
  return (
    <ContextMenu>
      <ContextMenuTrigger render={row} />
      <ContextMenuContent className="w-52">
        <ContextMenuGroup>
          <ContextMenuItem onClick={open}>
            {onTask ? <CheckIcon /> : <ReplyIcon />}
            {onTask ? t.openTasks : t.openConversation}
          </ContextMenuItem>
          <ContextMenuItem onClick={() => setRead.mutate({ read: !item.read })}>
            {item.read ? <MailIcon /> : <CheckIcon />}
            {item.read ? t.markUnread : t.markRead}
          </ContextMenuItem>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** A task opened beside the list: its title, the activity (who gave it, what they said, a comment), then its properties. */
function TaskItemView({ item, places }: { item: InboxItem; places: Map<string, Place> }) {
  const t = useT(messages);
  const { user } = useRouteContext({ from: "/app" });
  const { setRead, open } = useInboxItem(item, places);
  const { data: tasks } = useQuery(tasksQuery(user.id));
  const task = item.task ? tasks?.find((x) => x.id === item.task!.id) : undefined;
  // A task's notification may not say where it came from; the task does.
  const conversationId = item.conversationId ?? task?.conversationId ?? null;
  const at = conversationId ? places.get(conversationId) : undefined;
  const convName = at ? (at.projectName ? t.place(at.projectName, at.name) : at.name) : null;
  const { data: thread = [] } = useQuery({ ...messagesQuery(conversationId ?? ""), enabled: !!conversationId });
  // The words behind the task: the message itself, or the last thing its author said there.
  const said: Message | undefined = item.messageId
    ? thread.find((m) => m.id === item.messageId)
    : [...thread].reverse().find((m) => m.kind === "bot" && m.author?.id === item.actor?.id && m.text);
  // The code session it is about: the last one its author started in that conversation.
  const session = [...thread].reverse().find((m) => m.author?.id === item.actor?.id && m.data?.codeSessions?.length)?.data?.codeSessions?.at(-1);
  // Who codes it (Claude Code, Codex): its logo beside its title, as everywhere a session shows.
  const { data: sessions } = useQuery({ ...codeSessionsQuery(conversationId ?? ""), enabled: !!session && !!conversationId });
  const engine = session ? sessions?.find((x) => x.id === session.id)?.engine : undefined;
  const [properties, setProperties] = useState(true);
  const showConversation = !!convName && !!conversationId;
  const hasProperties = !!item.task || (!!task && task.assignees.length > 0) || (!!session && !!conversationId) || showConversation;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <DetailHeader
        title={
          <button type="button" onClick={open} className="hover:underline">
            {t.tasks}
          </button>
        }
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.actions} className="text-muted-foreground" />}>
                <MoreIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuGroup>
                  <DropdownMenuItem onClick={open}>
                    <CheckIcon /> {t.openTasks}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setRead.mutate({ read: !item.read })}>
                    {item.read ? <MailIcon /> : <CheckIcon />} {item.read ? t.markUnread : t.markRead}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {hasProperties && (
              <Button variant="ghost" size="icon-sm" aria-label={t.toggleProperties} aria-pressed={properties} onClick={() => setProperties((v) => !v)} className="hidden text-muted-foreground xl:inline-flex">
                <PanelRightIcon />
              </Button>
            )}
          </>
        }
      />
      <div className="flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-12 pt-11 pb-10">
          <div className="flex max-w-2xl flex-col gap-7">
            <h2 className="max-w-xs text-title font-semibold tracking-tight">{item.task?.title ?? item.text}</h2>
            <section className="flex flex-col gap-3.5" aria-label={t.activity}>
              <h3 className="text-ui font-medium">{t.activity}</h3>
              <p className="flex items-center gap-1.5 text-ui">
                <Face author={item.actor} className="size-4" />
                <span className="font-medium">{item.actor?.name ?? t.someone}</span>
                <span className="text-muted-foreground">{t.created(item.kind === "task.assigned")}</span>
                <span className="ml-1.5 text-subtle-foreground">{ageLabel(new Date(item.createdAt))}</span>
              </p>
              {said && (
                <article className="flex flex-col gap-3 rounded-lg border bg-card px-4 pt-3.5 pb-4">
                  <p className="flex items-center gap-2 text-ui">
                    <Face author={said.author} className="size-4" />
                    <span className="font-medium">{said.author?.name ?? t.someone}</span>
                    <span className="text-subtle-foreground">{ageLabel(new Date(said.createdAt))}</span>
                  </p>
                  <MessageText text={said.text} plain={said.kind === "user"} className="text-sm" />
                </article>
              )}
              {conversationId && <Reply conversationId={conversationId} mention={item.actor?.kind === "agent" ? item.actor.id : undefined} />}
            </section>
          </div>
        </div>
        {hasProperties && (
          <aside className={cn("hidden w-68 shrink-0 flex-col border-l px-5 pt-11.5", properties && "xl:flex")} aria-label={t.properties}>
            <h3 className="pb-2 text-xs font-medium text-subtle-foreground">{t.properties}</h3>
            {item.task && (
              <Property label={t.status}>
                <Mark>
                  <TaskStatusIcon status={item.task.status} />
                </Mark>
                <span className="truncate">{t.statusLabel[item.task.status]}</span>
              </Property>
            )}
            {task && task.assignees.length > 0 && (
              <Property label={t.assignees}>
                <span className="flex min-w-0 flex-col">
                  {task.assignees.map((a) => (
                    <span key={a.id} className="flex h-8 min-w-0 items-center gap-2">
                      <Mark>
                        <PersonAvatar person={{ id: a.id, name: a.name, image: a.image }} className="size-4" />
                      </Mark>
                      <span className="truncate">{a.name}</span>
                    </span>
                  ))}
                </span>
              </Property>
            )}
            {session && conversationId ? (
              <Property label={t.session}>
                <Mark>{engine ? <ModelLogo provider={engine} className="size-3.5" /> : <TerminalIcon className="size-3.5 text-muted-foreground" />}</Mark>
                <Link to="/c/$conversationId/code/$sessionId" params={{ conversationId, sessionId: session.id }} title={session.title} className="truncate hover:underline">
                  {session.title}
                </Link>
              </Property>
            ) : (
              showConversation && (
                <Property label={t.conversation}>
                  <Link to="/c/$conversationId" params={{ conversationId: conversationId! }} className="truncate hover:underline">
                    {convName}
                  </Link>
                </Property>
              )
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

/** A property on one line, as Linear's: its name in grey, then its value after a 16 px mark, cut if long. */
function Property({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-start text-ui">
      <span className="flex h-8 w-23 shrink-0 items-center text-muted-foreground">{label}</span>
      <span className="flex min-h-8 min-w-0 flex-1 items-center gap-2">{children}</span>
    </div>
  );
}

/** The slot of a value's mark: 16 px, whatever it holds (a state, a face, a logo), so the words line up. */
function Mark({ children }: { children: ReactNode }) {
  return <span className="flex size-4 shrink-0 items-center justify-center">{children}</span>;
}

/** Answering where it was said, from here: the conversation gets the reply (files too), the bot is called when it's one. */
function Reply({ conversationId, mention }: { conversationId: string; mention?: string }) {
  const t = useT(messages);
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const upload = useMutation({
    mutationFn: (list: File[]) => Promise.all(list.map((f) => uploadAttachment(conversationId, f))),
    onSuccess: (added) => setFiles((prev) => [...prev, ...added]),
    meta: { error: t.uploadFailed },
  });
  const send = useMutation({
    mutationFn: () => sendMessage(conversationId, { text: text.trim(), attachmentIds: files.map((f) => f.id), invocations: [], mentions: mention ? [mention] : [] }),
    onSuccess: () => {
      setText("");
      setFiles([]);
      void qc.invalidateQueries({ queryKey: messagesQuery(conversationId).queryKey });
    },
    meta: { error: t.sendFailed },
  });
  const ready = (text.trim() || files.length > 0) && !upload.isPending && !send.isPending;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) send.mutate();
      }}
    >
      <InputGroup className="rounded-lg bg-transparent dark:bg-transparent">
        {files.length > 0 && (
          <InputGroupAddon align="block-start" className="flex-wrap gap-1.5">
            {files.map((f) => (
              <span key={f.id} className="flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs">
                <span className="max-w-40 truncate">{f.name}</span>
                <InputGroupButton size="icon-xs" aria-label={t.removeFile(f.name)} onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}>
                  <CloseIcon />
                </InputGroupButton>
              </span>
            ))}
          </InputGroupAddon>
        )}
        <InputGroupTextarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (ready) send.mutate();
            }
          }}
          placeholder={t.comment}
          rows={1}
          className="min-h-11 py-3 pl-4"
        />
        <InputGroupAddon align="inline-end" className="gap-2.5 self-center pr-2">
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const list = [...(e.target.files ?? [])];
              e.target.value = "";
              if (list.length) upload.mutate(list);
            }}
          />
          <InputGroupButton size="icon-xs" aria-label={t.attach} onClick={() => picker.current?.click()} className="text-muted-foreground">
            <PaperclipIcon />
          </InputGroupButton>
          <InputGroupButton type="submit" variant={ready ? "default" : "secondary"} size="icon-sm" className="rounded-full aria-disabled:text-subtle-foreground" aria-label={t.send} aria-disabled={!ready}>
            <ArrowUpIcon />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}
