import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { plainPreview, type CodeSession, type HomeWait } from "@agora/core";
import { CodeSessionPage } from "@/components/CodeSession";
import { CodeStateIcon } from "@/components/CodeSessionMarks";
import { ProjectMark, inboxTime, usePlaces, type Place } from "@/components/discussions/places";
import { ArrowLeftIcon, ChartIcon, ChatsIcon, CloseIcon, FileTextIcon, GaugeIcon, PullRequestIcon, SlidersIcon } from "@/components/icons";
import { QuotaCard } from "@/components/QuotaCard";
import { usePlans } from "@/components/PlanLimits";
import { PaneScope } from "@/components/TwoPane";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useIsMobile } from "@/hooks/use-mobile";
import { defineMessages, getLocale, useT } from "@/i18n";
import { api, type InboxItem } from "@/lib/api";
import { setDigestOpen } from "@/lib/digest";
import { HOME_LEFT, HOME_WIDGETS, useHome, useHomeWidgets, type HomeItem, type HomeList, type HomeWidget } from "@/lib/home";
import { MentionText } from "@/lib/mentions";
import { useOpenParam } from "@/lib/open-param";
import { useOrgTitle } from "@/lib/org";
import { useMentionables } from "@/lib/people";
import { digestQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { ConversationView } from "@/screens/Conversation";
import { TaskItemView } from "@/screens/InboxTask";

const DigestActivity = lazy(() => import("@/components/DigestActivity").then((m) => ({ default: m.DigestActivity })));

const messages = defineMessages({
  en: {
    title: "Home",
    addWidget: "Customize the home page",
    widget: {
      waiting: "Waiting for your decision",
      replies: "Agents’ replies",
      running: "Running",
      digest: "Daily recap",
      activity: "Activity",
      plans: "Subscriptions",
      pulls: "Pull requests",
    } as Record<HomeWidget, string>,
    empty: {
      waiting: "Nothing waits for your decision.",
      replies: "No reply left unread.",
      running: "No session is running.",
      pulls: "No pull request is open.",
    } as Record<"waiting" | "replies" | "running" | "pulls", string>,
    weeklyRecap: "Weekly recap",
    writtenAt: (time: string) => `Written by AI at ${time}`,
    why: {
      question: "A question for you",
      approval: "Waits for your approval",
      failed: "Failed",
      merge: (n: number) => `PR #${n} to merge`,
    },
    mailFrom: (who: string) => `Mail from ${who}`,
    mailWaits: "Waits for your approval",
    said: (who: string, text: string) => `${who}: ${text}`,
    task: (who: string) => `Task from ${who}`,
    someone: "Someone",
    close: "Close",
    back: "Back",
    readFailed: "Couldn't update the inbox.",
  },
  fr: {
    title: "Accueil",
    addWidget: "Personnaliser l’accueil",
    widget: {
      waiting: "Attend ta décision",
      replies: "Réponses des agents",
      running: "En cours",
      digest: "Récap du jour",
      activity: "Activité",
      plans: "Abonnements",
      pulls: "Pull requests",
    },
    empty: {
      waiting: "Rien n’attend ta décision.",
      replies: "Aucune réponse à lire.",
      running: "Aucune session ne tourne.",
      pulls: "Aucune pull request ouverte.",
    },
    weeklyRecap: "Récap de la semaine",
    writtenAt: (time: string) => `Rédigé par l’IA à ${time}`,
    why: {
      question: "Une question pour toi",
      approval: "Attend ton accord",
      failed: "A échoué",
      merge: (n: number) => `PR #${n} à merger`,
    },
    mailFrom: (who: string) => `Mail de ${who}`,
    mailWaits: "Attend ton accord",
    said: (who: string, text: string) => `${who} : ${text}`,
    task: (who: string) => `Tâche de ${who}`,
    someone: "Quelqu’un",
    close: "Fermer",
    back: "Retour",
    readFailed: "Mise à jour impossible.",
  },
});

type T = ReturnType<typeof useHomeT>;
const useHomeT = () => useT(messages);

const WIDGET_ICON: Record<HomeWidget, ReactNode> = {
  waiting: <CodeStateIcon state="waiting" />,
  replies: <ChatsIcon />,
  running: <CodeStateIcon state="running" />,
  digest: <FileTextIcon />,
  activity: <ChartIcon />,
  plans: <GaugeIcon />,
  pulls: <PullRequestIcon />,
};

/**
 * Figma « Agora v3 · Accueil (validé) »: everything there is to know, in widgets. On the left what is going
 * on (what runs, the agents' replies, the open pull requests), on the right what waits for your decision
 * (rarer), the daily recap, the activity and the subscriptions. What ended isn't listed. The customize menu
 * adds or removes a widget. A row opens its
 * item in a panel beside the widgets (`?open=`); an answer given there takes it out of « Attend ta
 * décision » by itself.
 */
export function Home() {
  const t = useHomeT();
  useOrgTitle(t.title);
  const mobile = useIsMobile();
  const [open, setOpen] = useOpenParam();
  // Opened here: kept in its list while open, so the row doesn't jump away from under the pointer.
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set());
  // The list the open item came from: it stays there while open (lib/home.ts).
  const [from, setFrom] = useState<{ item: HomeItem; list: HomeList }>();
  const home = useHome(kept, open && from?.item.key === open ? from : undefined);
  const { shown, toggle } = useHomeWidgets();
  const all = [...home.waiting, ...home.replies, ...home.running, ...home.pulls];
  const selected = open ? all.find((i) => i.key === open) : undefined;
  const pick = (item: HomeItem, list: HomeList) => {
    setKept((s) => new Set(s).add(item.key));
    setFrom({ item, list });
    setOpen(item.key);
  };
  const close = () => setOpen(undefined);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const panelOpen = !!selected;
  if (mobile && selected)
    return (
      <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
        <div className="flex h-11 shrink-0 items-center border-b px-2">
          <Button variant="ghost" size="icon-sm" aria-label={t.back} onClick={close}>
            <ArrowLeftIcon />
          </Button>
        </div>
        <PaneScope>
          <Detail item={selected} onClose={close} />
        </PaneScope>
      </section>
    );

  const widget = (w: HomeWidget) => <Widget key={w} widget={w} home={home} active={open} onPick={pick} />;
  const left = shown.filter((w) => HOME_LEFT.includes(w));
  const right = shown.filter((w) => !HOME_LEFT.includes(w));
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 bg-background">
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        <div className={cn("mx-auto flex w-full flex-col gap-5 px-4 pt-6 pb-10 md:px-10 md:pt-8", !panelOpen && "max-w-6xl")}>
          <header className="flex items-center gap-2">
            <h1 className="min-w-0 flex-1 truncate text-lg font-semibold first-letter:uppercase">{today()}</h1>
            <WidgetMenu shown={shown} onToggle={toggle} />
          </header>
          {/* With the panel open, one column: the widgets that ask for an action, then the others. */}
          <div className={cn("flex flex-col gap-4", !panelOpen && "lg:flex-row lg:items-start")}>
            {left.length > 0 && <div className="flex min-w-0 flex-1 flex-col gap-4">{left.map(widget)}</div>}
            {right.length > 0 && <div className={cn("flex min-w-0 flex-col gap-4", !panelOpen && "lg:w-100 lg:shrink-0", !left.length && "flex-1")}>{right.map(widget)}</div>}
          </div>
        </div>
      </div>
      {selected && (
        <aside className="flex w-150 max-w-[55%] shrink-0 flex-col overflow-hidden border-l">
          <PaneScope>
            <Detail item={selected} onClose={close} />
          </PaneScope>
        </aside>
      )}
    </div>
  );
}

/** « mercredi 3 décembre », the page's title. */
const today = () => new Date().toLocaleDateString(getLocale(), { weekday: "long", day: "numeric", month: "long" });

/** The « + » of the header: every widget, ticked when shown. */
function WidgetMenu({ shown, onToggle }: { shown: HomeWidget[]; onToggle: (w: HomeWidget, on: boolean) => void }) {
  const t = useHomeT();
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon-sm" aria-label={t.addWidget}>
                  <SlidersIcon />
                </Button>
              }
            />
          }
        />
        <TooltipContent>{t.addWidget}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          {HOME_WIDGETS.map((w) => (
            <DropdownMenuCheckboxItem key={w} checked={shown.includes(w)} onCheckedChange={(on) => onToggle(w, on)}>
              {WIDGET_ICON[w]}
              {t.widget[w]}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type Home = ReturnType<typeof useHome>;

function Widget({ widget, home, active, onPick }: { widget: HomeWidget; home: Home; active: string | undefined; onPick: (item: HomeItem, list: HomeList) => void }) {
  const t = useHomeT();
  const { places } = usePlaces();
  switch (widget) {
    case "waiting":
    case "replies":
    case "running":
    case "pulls": {
      const items = home[widget];
      return (
        <WidgetCard widget={widget} count={home.isPending ? undefined : items.length}>
          {home.isPending ? (
            <div className="flex flex-col gap-2 px-2 pb-1">
              {[0, 1].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : items.length ? (
            <div className="flex flex-col gap-px">
              {items.map((item) => (
                <Row key={item.key} item={item} list={widget} places={places} active={active === item.key} onPick={() => onPick(item, widget)} />
              ))}
            </div>
          ) : (
            <p className="px-2 pb-1.5 text-sm text-muted-foreground">{t.empty[widget]}</p>
          )}
        </WidgetCard>
      );
    }
    case "digest":
      return <DigestWidget />;
    case "activity":
      return <ActivityWidget />;
    case "plans":
      return <PlansWidget />;
  }
}

/** A widget: a card, its mark, its name and its count in grey, then its content. */
function WidgetCard({ widget, count, children, className }: { widget: HomeWidget; count?: number; children: ReactNode; className?: string }) {
  const t = useHomeT();
  return (
    <Card size="sm" className={cn("gap-1.5 px-2", className)}>
      <h2 className="flex items-center gap-2 px-2 text-xs font-medium [&_svg]:size-4">
        {WIDGET_ICON[widget]}
        {t.widget[widget]}
        {count !== undefined && <span className="font-normal text-muted-foreground tabular-nums">{count}</span>}
      </h2>
      {children}
    </Card>
  );
}

/** A row (Figma): its name and time, then its project and what it asks or says. */
function Row({ item, list, places, active, onPick }: { item: HomeItem; list: HomeList; places: Map<string, Place>; active: boolean; onPick: () => void }) {
  const t = useHomeT();
  const { title, what, place } = describe(item, list, t, places);
  return (
    <button
      type="button"
      aria-current={active || undefined}
      onClick={onPick}
      className={cn(
        "flex w-full min-w-0 flex-col gap-0.5 rounded-lg px-2 py-2 text-left text-sm outline-none transition-colors duration-100 hover:bg-accent/60 focus-visible:ring-[3px] focus-visible:ring-ring/50",
        active && "bg-accent hover:bg-accent",
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{inboxTime(new Date(item.at))}</span>
      </span>
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        {place && (
          <span className="flex max-w-1/2 shrink-0 items-center gap-1">
            {place.mark}
            <span className="truncate">{place.name}</span>
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{what}</span>
      </span>
    </button>
  );
}

const firstLine = (text: string | null | undefined) => (text ? plainPreview(text).split("\n", 1)[0]!.trim() : "");

/** What a row says: its name, its place (the project's emoji and name), and what it asks or says. */
function describe(item: HomeItem, list: string, t: T, places: Map<string, Place>) {
  const projectOf = (conversationId: string | null | undefined) => {
    const at = conversationId ? places.get(conversationId) : undefined;
    return at?.project && at.projectName ? { mark: <ProjectMark project={at.project} />, name: at.projectName } : null;
  };
  switch (item.kind) {
    case "session": {
      const s = item.session;
      return { title: s.title, place: projectOf(s.conversationId), what: sessionWhat(s, item.why, list, t) };
    }
    case "notification": {
      const n = item.item;
      const who = n.actor?.name ?? t.someone;
      const onTask = n.kind === "task.assigned" || n.kind === "task.done";
      const at = n.conversationId ? places.get(n.conversationId) : undefined;
      if (onTask) return { title: n.task?.title ?? n.text, place: projectOf(n.conversationId), what: t.task(who) };
      return { title: at?.name ?? who, place: projectOf(n.conversationId), what: t.said(who, plainPreview(n.text)) };
    }
    case "mail": {
      const m = item.mail;
      return { title: t.mailFrom(m.senderName ?? m.sender), place: { mark: null, name: m.agentName }, what: m.subject || t.mailWaits };
    }
    case "reply": {
      const c = item.conversation;
      const at = places.get(c.id);
      const said = c.preview ? plainPreview(c.preview.text) : "";
      // A direct conversation is titled by the agent already: its words alone.
      const what = c.kind !== "direct" && c.preview?.author ? t.said(c.preview.author, said) : said;
      return { title: at?.name ?? c.title ?? "", place: projectOf(c.id), what };
    }
  }
}

function sessionWhat(s: CodeSession, why: HomeWait | undefined, list: string, t: T) {
  const pr = s.git?.pr;
  if (list === "pulls" && pr) return `#${pr.number} ${pr.title}`;
  switch (why) {
    case "question":
      return firstLine(s.question?.text) || t.why.question;
    case "approval":
      return firstLine(s.approval?.title) || t.why.approval;
    case "failed":
      return t.why.failed;
    case "merge":
      return t.why.merge(pr!.number);
  }
  return firstLine(s.activity) || firstLine(s.instruction?.text);
}

/** The panel's item: a session as on its own page, a message in its thread, a task in its detail, a held mail in the conversation where its card is. */
function Detail({ item, onClose }: { item: HomeItem; onClose: () => void }) {
  const t = useHomeT();
  const qc = useQueryClient();
  const { places } = usePlaces();
  const unread = item.kind === "notification" && !item.item.read ? item.item.id : null;
  const read = useMutation({
    mutationFn: (id: string) => api("/inbox/read", { method: "POST", body: JSON.stringify({ ids: [id], read: true }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["inbox"] }),
    meta: { error: t.readFailed },
  });
  // Opened: read (it leaves « Attend ta décision » once closed).
  useEffect(() => {
    if (unread) read.mutate(unread);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread]);

  if (item.kind === "session")
    return <CodeSessionPage key={item.key} conversationId={item.session.conversationId} sessionId={item.session.id} embedded onClose={onClose} onDismiss={onClose} onStarted={() => {}} />;
  const closeBar = (
    <div className="pointer-events-none absolute top-3 right-3 z-10">
      <Button variant="ghost" size="icon-sm" aria-label={t.close} onClick={onClose} className="pointer-events-auto bg-background">
        <CloseIcon />
      </Button>
    </div>
  );
  if (item.kind === "notification") {
    const n: InboxItem = item.item;
    if (n.kind === "task.assigned" || n.kind === "task.done") return <TaskItemView key={item.key} item={n} places={places} />;
    return n.conversationId ? (
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ConversationView key={item.key} conversationId={n.conversationId} focus={n.messageId ?? undefined} />
        {closeBar}
      </div>
    ) : null;
  }
  const conversationId = item.kind === "reply" ? item.conversation.id : item.mail.conversationId;
  return conversationId ? (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ConversationView key={item.key} conversationId={conversationId} />
      {closeBar}
    </div>
  ) : null;
}

/* ---------- widgets that inform ---------- */

const NO_AGENTS: never[] = [];

/** The morning recap's headline; opens the whole recap. */
function DigestWidget() {
  const t = useHomeT();
  const { data: digest } = useQuery(digestQuery);
  const mentionables = useMentionables(digest?.agents ?? NO_AGENTS);
  if (!digest) return null;
  const headline = digest.personal?.headline ?? digest.team.headline;
  const time = new Date(digest.createdAt).toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit" });
  return (
    <Card size="sm" className="gap-2">
      <button type="button" onClick={() => setDigestOpen(true)} className="flex flex-col gap-2 px-(--card-spacing) text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <h2 className="text-xs font-medium">{digest.kind === "weekly" ? t.weeklyRecap : t.widget.digest}</h2>
        <p className="text-sm leading-relaxed">
          <MentionText text={headline} mentionables={mentionables} />
        </p>
        <p className="text-xs text-muted-foreground">{t.writtenAt(time)}</p>
      </button>
    </Card>
  );
}

/** Messages (or tokens) of the recap's period, hour by hour. */
function ActivityWidget() {
  const { data: digest } = useQuery(digestQuery);
  const raw = digest?.personal?.stats ?? digest?.stats;
  const stats = raw && "tasks" in raw ? raw : null;
  // Nothing said in the period: no chart (DigestActivity draws nothing either).
  if (!digest || !stats?.series.some((p) => p.messages || p.tokens)) return null;
  return (
    <Card size="sm" className="px-(--card-spacing)">
      <Suspense fallback={<Skeleton className="h-32 w-full" />}>
        <DigestActivity stats={stats} byDay={digest.periodStart !== digest.periodEnd} />
      </Suspense>
    </Card>
  );
}

/** Each coding subscription's share used, as its hover card in the sidebar shows it. */
function PlansWidget() {
  const plans = usePlans();
  if (!plans.length) return null;
  return (
    <Card size="sm" className="gap-4 px-(--card-spacing)">
      {plans.map((p) => (
        <QuotaCard key={p.id} plan={p} />
      ))}
    </Card>
  );
}
