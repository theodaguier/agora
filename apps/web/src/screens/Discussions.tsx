import { Link, useNavigate, useRouteContext } from "@tanstack/react-router";
import { plainPreview } from "@agora/core";
import { common } from "@agora/core/i18n";
import { useState } from "react";
import { useOpenParam } from "@/lib/open-param";
import { ConversationAvatar } from "@/components/ConversationAvatar";
import { NewDiscussion } from "@/components/discussions/NewDiscussion";
import { isProject, ProjectMark, groupByDate, rowTime, shortName, usePlaces, type Place } from "@/components/discussions/places";
import { ChatsIcon, PlusIcon, WarningIcon } from "@/components/icons";
import { PaneBody, PaneGroup, PaneHeader, paneRow, RowText, TwoPane } from "@/components/TwoPane";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { defineMessages, useT } from "@/i18n";
import { useEventText } from "@/i18n/events";
import { useOrgTitle } from "@/lib/org";
import { ConversationView } from "@/screens/Conversation";
import { useConversationSide } from "@/lib/conversation-side";

const messages = defineMessages({
  en: {
    title: "Discussions",
    newDiscussion: "New discussion",
    all: "All",
    filter: "Filter by project",
    unread: "Unread",
    emptyTitle: "No discussion yet",
    empty: "Your projects' discussions and your conversations with the bots and your colleagues land here.",
    noneHere: "This project has no discussion yet.",
    errorTitle: "Discussions unavailable",
    error: "Your discussions can't be reached right now.",
    pick: "Pick a discussion to see it here.",
  },
  fr: {
    title: "Discussions",
    newDiscussion: "Nouvelle discussion",
    all: "Toutes",
    filter: "Filtrer par projet",
    unread: "Non lue",
    emptyTitle: "Aucune discussion",
    empty: "Les discussions de tes projets et tes conversations avec les bots et tes collègues arrivent ici.",
    noneHere: "Ce projet n’a pas encore de discussion.",
    errorTitle: "Discussions indisponibles",
    error: "Tes discussions sont injoignables pour le moment.",
    pick: "Choisis une discussion pour la voir ici.",
  },
});

const ALL = "all";

/**
 * Figma « Agora v3 · pages › Discussions »: every discussion, all projects together, the most recent
 * first under its day, with its project's emoji; a chip per project narrows it. The one picked is open on
 * the right (the most recent by default), kept in the URL as `?open=`. A phone shows one pane at a time.
 * `compose` (/new, its « + »): a new discussion on the right instead (Figma « nouvelle discussion »).
 */
export function Discussions({ compose = false }: { compose?: boolean }) {
  const t = useT(messages);
  const c = useT(common);
  useOrgTitle(t.title);
  const { places, me, isPending, isError, error, refetch } = usePlaces();
  const [filter, setFilter] = useState(ALL);
  const [open, setOpen] = useOpenParam();
  const navigate = useNavigate();
  // Out of a new discussion, a row opens on the Discussions page itself.
  const pick = (id: string | undefined) =>
    compose ? void navigate({ to: "/discussions", search: (id ? { open: id } : {}) as never }) : setOpen(id);

  const all = [...places.values()].filter((p) => !p.conversation.archived && !p.project?.archived);
  const projects = all.filter((p) => isProject(p.conversation)).map((p) => p.conversation);
  const project = filter === ALL ? undefined : projects.find((p) => p.id === filter);
  const shown = all
    .filter((p) => !project || p.project?.id === project.id)
    .sort((a, b) => new Date(b.conversation.lastAt).getTime() - new Date(a.conversation.lastAt).getTime());
  const selected = compose ? undefined : (shown.find((p) => p.conversation.id === open) ?? shown[0]);
  const groups = groupByDate(shown, (p) => new Date(p.conversation.lastAt));
  // Its browser open beside the thread: the list folds away for the page's room, as in Cursor.
  const { user } = useRouteContext({ from: "/app" });
  const side = useConversationSide(user.id, selected?.conversation.id ?? "");

  const list = (
    <>
      <PaneHeader
        title={t.title}
        action={<Button variant="secondary" size="icon-sm" nativeButton={false} render={<Link to="/new" aria-label={t.newDiscussion} />}><PlusIcon /></Button>}
      />
      {projects.length > 0 && (
        <div className="shrink-0 overflow-x-auto px-4 pb-3">
          <ToggleGroup aria-label={t.filter} value={[project ? project.id : ALL]} onValueChange={(v) => v[0] && setFilter(v[0])} size="sm" spacing={1}>
            <ToggleGroupItem value={ALL}>{t.all}</ToggleGroupItem>
            {projects.map((p) => {
              const name = places.get(p.id)?.projectName ?? "";
              return (
                <ToggleGroupItem key={p.id} value={p.id} aria-label={name} title={name}>
                  <ProjectMark project={p} />
                  {shortName(name)}
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>
        </div>
      )}
      <PaneBody>
        {isPending ? (
          <div className="flex flex-col gap-2 px-2 pt-1">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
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
        ) : !shown.length ? (
          <Empty className="mt-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ChatsIcon />
              </EmptyMedia>
              <EmptyTitle>{t.emptyTitle}</EmptyTitle>
              <EmptyDescription>{project ? t.noneHere : t.empty}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          groups.map((g) => (
            <PaneGroup key={g.bucket} label={g.label}>
              {g.rows.map((p) => (
                <DiscussionRow key={p.conversation.id} place={p} me={me} active={selected?.conversation.id === p.conversation.id} onPick={() => pick(p.conversation.id)} />
              ))}
            </PaneGroup>
          ))
        )}
      </PaneBody>
    </>
  );

  return (
    <TwoPane list={list} className="bg-background" detailOpen={compose || !!open} onBack={() => pick(undefined)} listHidden={!!selected && side.panel === "screen"}>
      {compose ? (
        <NewDiscussion projectId={project?.id} />
      ) : selected ? (
        <ConversationView key={selected.conversation.id} conversationId={selected.conversation.id} />
      ) : (
        !isPending && (
          <Empty className="flex-1">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ChatsIcon />
              </EmptyMedia>
              <EmptyDescription>{t.pick}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )
      )}
    </TwoPane>
  );
}

/**
 * A discussion: its name and time, then where it is (the project's emoji and name, or the face of the
 * bot or colleague of a direct conversation, whose name is the title) and its last message.
 */
function DiscussionRow({ place, me, active, onPick }: { place: Place; me: string; active: boolean; onPick: () => void }) {
  const t = useT(messages);
  const eventText = useEventText();
  const conv = place.conversation;
  const preview = conv.preview ? plainPreview(eventText(conv.preview.text, conv.preview.event)) : null;
  const before = place.project ? (
    <span className="flex max-w-1/2 shrink-0 items-center gap-1">
      <ProjectMark project={place.project} />
      <span className="truncate">{place.projectName}</span>
    </span>
  ) : (
    <ConversationAvatar conversation={conv} me={me} className="size-3.5" />
  );
  const time = (
    <span className="flex items-center gap-1.5">
      {rowTime(new Date(conv.lastAt))}
      {conv.unread && <span role="img" aria-label={t.unread} className="size-1.5 rounded-full bg-brand" />}
    </span>
  );
  const content = <RowText title={place.name} time={time} before={before} preview={preview} />;
  return (
    <button type="button" onClick={onPick} aria-current={active || undefined} className={paneRow(active)}>
      {content}
    </button>
  );
}
