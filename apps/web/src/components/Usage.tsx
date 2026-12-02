import { modelName } from "@agora/core";
import { confirmAction } from "@/lib/confirm";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { useId, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { AgentAvatar } from "@/components/AgentAvatar";
import { agentAccent, type AvatarShape } from "@/lib/agent-avatar";
import { PersonAvatar } from "@/components/ConversationAvatar";
import { Loading } from "@/components/admin/ui";
import {
  BotIcon,
  CalendarClockIcon,
  CalendarIcon,
  CalendarWeekIcon,
  ChartIcon,
  ChatsIcon,
  ChevronRightIcon,
  ClockIcon,
  LayersIcon,
  MonitorIcon,
  ServerIcon,
  UsersIcon,
  WarningIcon,
} from "@/components/icons";
import { OptionSelect } from "@/components/Pickers";
import { ModelLogo } from "@/components/ProviderLogo";
import { QuotaCard } from "@/components/QuotaCard";
import { usePlans } from "@/components/PlanLimits";
import { PageTitle, SettingsCard, SettingsSection } from "@/components/settings/parts";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { common } from "@agora/core/i18n";
import { defineMessages, useT } from "@/i18n";
import { useFormat } from "@/lib/usage-format";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

type Range = "24h" | "7d" | "30d" | "90d" | "12m";
type Source = "chat" | "cron" | "system" | "code";
type Bucket = "hour" | "day" | "week" | "month";

/** A day is hours, a week its row of days, longer periods the whole calendar. */
const rangeIcon: Record<Range, ReactNode> = {
  "24h": <ClockIcon />,
  "7d": <CalendarWeekIcon />,
  "30d": <CalendarIcon />,
  "90d": <CalendarIcon />,
  "12m": <CalendarIcon />,
};

/** Figma 774:1941 « Par source »: code sessions on a screen, conversations as speech, the system as a server, schedules as a clock. */
const sourceIcon: Record<Source, ReactNode> = {
  chat: <ChatsIcon />,
  cron: <CalendarClockIcon />,
  system: <ServerIcon />,
  code: <MonitorIcon />,
};
type Summary = { tokens: number; inputTokens: number; outputTokens: number; cacheTokens: number; apiCalls: number; cost: number };

type UsageReport = {
  range: Range;
  bucket: Bucket;
  scope: "all" | "self";
  totals: Summary;
  /** `costByAgent`: the bucket's cost per bot id ("" = no bot). */
  series: (Summary & { t: string; costByAgent?: Record<string, number> })[];
  byUser: (Summary & { id: string | null; name: string | null; image: string | null })[];
  byAgent: (Summary & { id: string | null; name: string | null; avatarShape: AvatarShape | null; avatarColor: string | null })[];
  byTask: (Summary & { id: string; taskId: string | null; name: string | null; source: Source })[];
  byModel: (Summary & { provider: string; model: string; priced: PriceSource })[];
  options: { users: { id: string; name: string; image: string | null }[]; agents: { id: string; name: string; avatarShape: string; avatarColor: string }[] } | null;
};

type PriceSource = "admin" | "models.dev" | "engine";
type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };
type ModelPriceRow = { provider: string; model: string; price: Price | null; source: PriceSource; catalogue: Price | null };

const ALL = "all";

const messages = defineMessages({
  en: {
    title: "Usage",
    intro: { all: "Tokens used by the organization's bots, and their estimated cost.", self: "Tokens you used with the bots, and their estimated cost." },
    ranges: { "24h": "24 h", "7d": "7 days", "30d": "30 days", "90d": "90 days", "12m": "12 months" } as Record<Range, string>,
    period: "Period",
    allUsers: "All members",
    allAgents: "All bots",
    allSources: "All sources",
    member: "Member",
    bot: "Bot",
    source: "Source",
    sources: { chat: "Conversations", cron: "Scheduled tasks", system: "System", code: "Code sessions" } as Record<Source, string>,
    subscription: "Subscription",
    tokens: "tokens",
    cost: "estimated cost",
    calls: "model calls",
    totalsNote: (cache: string) => `Of which ${cache} read from cache. Estimated at the models' public prices: on a subscription, this isn't what is billed.`,
    rangeLabels: { "24h": "Last 24 hours", "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", "12m": "Last 12 months" } as Record<Range, string>,
    overTime: "Over time",
    per: {
      cost: { hour: "estimated cost per hour", day: "estimated cost per day", week: "estimated cost per week", month: "estimated cost per month" } as Record<Bucket, string>,
      tokens: { hour: "tokens per hour", day: "tokens per day", week: "tokens per week", month: "tokens per month" } as Record<Bucket, string>,
    },
    metric: "Chart",
    metrics: { cost: "Cost", tokens: "Tokens" },
    costLabel: "Estimated cost",
    kinds: { input: "Input", output: "Output", cache: "Cache" },
    empty: "No usage over this period",
    emptyHint: "Tokens show up here once the bots are used.",
    by: { user: "By member", agent: "By bot", source: "By source", task: "By task", model: "By model" },
    noUser: "No member",
    deletedUser: "Deleted account",
    noAgent: "No bot",
    deletedAgent: "Deleted bot",
    tasks: { curator: "Memory curation", contract: "Update checks", otherHermes: "Other Hermes sessions" },
    cronTask: "Scheduled task",
    prices: "Model prices",
    pricesUnit: "in $ per million tokens",
    pricesIntro: "In USD per million tokens. By default, the public models.dev price; enter your own (e.g. a subscription billed at a flat rate) to correct estimates, past ones included.",
    model: "Model",
    input: "Input",
    output: "Output",
    cacheRead: "Cache read",
    cacheWrite: "Cache write",
    priceSource: { admin: "Custom", "models.dev": "models.dev", engine: "No price" } as Record<PriceSource, string>,
    engineNote: "Without a price, the engine's own estimate is used, if any.",
    save: "Save",
    saving: "Saving…",
    reset: "Reset",
    resetTitle: (model: string) => `Reset the price of ${modelName(model)}?`,
    resetBody: "Your price will be deleted; costs will use the models.dev price again.",
    noModels: "No model used yet.",
    edit: (model: string) => `Edit the price of ${modelName(model)}`,
    editTitle: (model: string) => `Price of ${modelName(model)}`,
    loadError: "Usage unreachable for now",
    loadErrorHint: "The figures couldn't be fetched. Try again in a moment.",
    pricesError: "Prices unreachable for now.",
  },
  fr: {
    title: "Consommation",
    intro: { all: "Tokens utilisés par les bots de l'organisation, et leur coût estimé.", self: "Tes tokens utilisés avec les bots, et leur coût estimé." },
    ranges: { "24h": "24 h", "7d": "7 jours", "30d": "30 jours", "90d": "90 jours", "12m": "12 mois" },
    period: "Période",
    allUsers: "Tous les membres",
    allAgents: "Tous les bots",
    allSources: "Toutes les sources",
    member: "Membre",
    bot: "Bot",
    source: "Source",
    sources: { chat: "Conversations", cron: "Tâches planifiées", system: "Système", code: "Sessions de code" },
    subscription: "Abonnement",
    tokens: "tokens",
    cost: "coût estimé",
    calls: "appels au modèle",
    totalsNote: (cache: string) => `Dont ${cache} lus depuis le cache. Estimation aux prix publics des modèles : sur abonnement, ce n'est pas ce qui est facturé.`,
    rangeLabels: { "24h": "Dernières 24 heures", "7d": "7 derniers jours", "30d": "30 derniers jours", "90d": "90 derniers jours", "12m": "12 derniers mois" },
    overTime: "Dans le temps",
    per: {
      cost: { hour: "coût estimé par heure", day: "coût estimé par jour", week: "coût estimé par semaine", month: "coût estimé par mois" },
      tokens: { hour: "tokens par heure", day: "tokens par jour", week: "tokens par semaine", month: "tokens par mois" },
    },
    metric: "Graphique",
    metrics: { cost: "Coût", tokens: "Tokens" },
    costLabel: "Coût estimé",
    kinds: { input: "Entrée", output: "Sortie", cache: "Cache" },
    empty: "Aucune consommation sur cette période",
    emptyHint: "Les tokens apparaissent ici dès que les bots sont utilisés.",
    by: { user: "Par membre", agent: "Par bot", source: "Par source", task: "Par tâche", model: "Par modèle" },
    noUser: "Sans membre",
    deletedUser: "Compte supprimé",
    noAgent: "Sans bot",
    deletedAgent: "Bot supprimé",
    tasks: { curator: "Curation de la mémoire", contract: "Vérification des mises à jour", otherHermes: "Autres sessions Hermes" },
    cronTask: "Tâche planifiée",
    prices: "Prix des modèles",
    pricesUnit: "en $ par million de tokens",
    pricesIntro:
      "En dollars par million de tokens. Par défaut, le prix public de models.dev ; saisis le tien (un abonnement au forfait, par exemple) pour corriger les estimations, passées comprises.",
    model: "Modèle",
    input: "Entrée",
    output: "Sortie",
    cacheRead: "Lecture cache",
    cacheWrite: "Écriture cache",
    priceSource: { admin: "Saisi", "models.dev": "models.dev", engine: "Sans prix" },
    engineNote: "Sans prix, c'est l'estimation du moteur qui compte, s'il en donne une.",
    save: "Enregistrer",
    saving: "Enregistrement…",
    reset: "Rétablir",
    resetTitle: (model: string) => `Rétablir le prix de ${modelName(model)} ?`,
    resetBody: "Ton prix sera supprimé ; les coûts reprendront le prix de models.dev.",
    noModels: "Aucun modèle utilisé pour l'instant.",
    edit: (model: string) => `Modifier le prix de ${modelName(model)}`,
    editTitle: (model: string) => `Prix de ${modelName(model)}`,
    loadError: "Consommation injoignable pour l'instant",
    loadErrorHint: "Les chiffres n'ont pas pu être récupérés. Réessaie dans un instant.",
    pricesError: "Prix injoignables pour l'instant.",
  },
});

/** Monochrome: data is ink, each kind a step lighter (--chart-1…5). */
const chartConfig = {
  inputTokens: { color: "var(--chart-1)" },
  outputTokens: { color: "var(--chart-3)" },
  cacheTokens: { color: "var(--chart-5)" },
  cost: { color: "var(--chart-1)" },
} satisfies ChartConfig;

/**
 * Figma 774:1941 « Consommation »: the period and filters, the coding subscriptions' quota, the
 * totals, the timeline, the breakdowns two by two, then the model prices (admins).
 */
export function Usage() {
  const t = useT(messages);
  const c = useT(common);
  const f = useFormat();
  const plans = usePlans();
  const { user } = useRouteContext({ from: "/app" });
  const isAdmin = user.role === "admin";
  const [range, setRange] = useState<Range>("30d");
  const [userId, setUserId] = useState(ALL);
  const [agentId, setAgentId] = useState(ALL);
  const [source, setSource] = useState(ALL);

  const params = new URLSearchParams({ range });
  if (isAdmin) {
    if (userId !== ALL) params.set("userId", userId);
    if (agentId !== ALL) params.set("agentId", agentId);
    if (source !== ALL) params.set("source", source);
  }
  const { data, isPending, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["usage", params.toString()],
    queryFn: () => api<UsageReport>(`/usage?${params}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const totals = data?.totals;

  return (
    <>
      <div className="flex flex-col gap-6">
        <PageTitle
          title={t.title}
          text={t.intro[isAdmin ? "all" : "self"]}
          action={
            <OptionSelect
              aria-label={t.period}
              value={range}
              onValueChange={(v) => setRange(v as Range)}
              options={(Object.keys(t.ranges) as Range[]).map((r) => ({ value: r, label: t.rangeLabels[r], icon: rangeIcon[r] }))}
              className="w-auto shrink-0"
            />
          }
        />
        {/* Admins narrow the whole report down to one member, bot or source. */}
        {isAdmin && data?.options && (
          <div className="flex flex-wrap gap-2">
            <OptionSelect
              aria-label={t.member}
              value={userId}
              onValueChange={setUserId}
              options={[{ value: ALL, label: t.allUsers, icon: <UsersIcon /> }, ...data.options.users.map((u) => ({ value: u.id, label: u.name, icon: <PersonAvatar person={u} className="size-4" /> }))]}
              className="w-auto"
            />
            <OptionSelect
              aria-label={t.bot}
              value={agentId}
              onValueChange={setAgentId}
              options={[{ value: ALL, label: t.allAgents, icon: <BotIcon /> }, ...data.options.agents.map((a) => ({ value: a.id, label: a.name, icon: <AgentAvatar agent={{ avatar: { shape: a.avatarShape, color: a.avatarColor } }} className="size-4" /> }))]}
              className="w-auto"
            />
            <OptionSelect
              aria-label={t.source}
              value={source}
              onValueChange={setSource}
              options={[{ value: ALL, label: t.allSources, icon: <LayersIcon /> }, ...(Object.keys(t.sources) as Source[]).map((s) => ({ value: s, label: t.sources[s], icon: sourceIcon[s] }))]}
              className="w-auto"
            />
          </div>
        )}
      </div>

      {/* The coding subscriptions installed here (owner only): how much of the week is used, against how much of it has passed. */}
      {plans.length > 0 && (
        <SettingsSection title={t.subscription}>
          {plans.map((plan) => (
            <Card key={plan.id}>
              <CardContent>
                <QuotaCard plan={plan} />
              </CardContent>
            </Card>
          ))}
        </SettingsSection>
      )}

      {isPending ? (
        <Card>
          <CardContent className="flex flex-col gap-2">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-96 max-w-full" />
          </CardContent>
        </Card>
      ) : isError || !totals ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <WarningIcon />
            </EmptyMedia>
            <EmptyTitle>{t.loadError}</EmptyTitle>
            <EmptyDescription title={error instanceof Error ? error.message : undefined}>{t.loadErrorHint}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>
              {c.retry}
            </Button>
          </EmptyContent>
        </Empty>
      ) : totals.tokens === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ChartIcon />
            </EmptyMedia>
            <EmptyTitle>{t.empty}</EmptyTitle>
            <EmptyDescription>{t.emptyHint}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Card>
          <CardContent className="flex flex-col gap-2">
            {/* Each figure, then what it counts in grey (Linear's agent spend). */}
            <div className="flex flex-wrap items-baseline gap-x-10 gap-y-2">
              <Figure value={f.cost(totals.cost)} label={t.cost} />
              <Figure value={f.compact(totals.tokens)} label={t.tokens} title={f.whole(totals.tokens)} />
              <Figure value={f.compact(totals.apiCalls)} label={t.calls} title={f.whole(totals.apiCalls)} />
            </div>
            <p className="text-xs text-muted-foreground">{t.totalsNote(f.compact(totals.cacheTokens))}</p>
          </CardContent>
        </Card>
      )}

      {data && totals && totals.tokens > 0 && (
        <>
          <Timeline report={data} />
          <Breakdown report={data} />
        </>
      )}

      {isAdmin && <Prices />}
    </>
  );
}

function Figure({ value, label, title }: { value: string; label: string; title?: string }) {
  return (
    <p className="flex items-baseline gap-2" title={title}>
      <span className="text-2xl font-semibold tabular-nums">{value}</span>
      <span className="text-ui text-muted-foreground">{label}</span>
    </p>
  );
}

function Timeline({ report }: { report: UsageReport }) {
  const t = useT(messages);
  const f = useFormat();
  const [metric, setMetric] = useState<"cost" | "tokens">("cost");
  const kinds = ["inputTokens", "outputTokens", "cacheTokens"] as const;
  const kindLabel = { inputTokens: t.kinds.input, outputTokens: t.kinds.output, cacheTokens: t.kinds.cache };
  // Cost, stacked by bot: each bot in its own colour, « No bot » in grey; biggest at the bottom.
  const bots = report.byAgent.filter((a) => report.series.some((p) => (p.costByAgent?.[a.id ?? ""] ?? 0) > 0));
  const botKey = (i: number) => `bot${i}`;
  const stacked = bots.length > 0 && report.series.some((p) => p.costByAgent);
  const data = stacked ? report.series.map((p) => ({ ...p, ...Object.fromEntries(bots.map((a, i) => [botKey(i), p.costByAgent?.[a.id ?? ""] ?? 0])) })) : report.series;
  const config = {
    ...Object.fromEntries(Object.entries(chartConfig).map(([k, v]) => [k, { ...v, label: k === "cost" ? t.costLabel : kindLabel[k as keyof typeof kindLabel] }])),
    ...Object.fromEntries(
      bots.map((a, i) => [botKey(i), { label: a.id ? (a.name ?? t.deletedAgent) : t.noAgent, color: a.avatarColor ? agentAccent(a.avatarColor) : "var(--muted-foreground)" }]),
    ),
  } as ChartConfig;

  return (
    <SettingsSection
      title={t.overTime}
      aside={t.per[metric][report.bucket]}
      action={
        <ToggleGroup aria-label={t.metric} value={[metric]} onValueChange={(v) => v[0] && setMetric(v[0] as "cost" | "tokens")} variant="outline" size="sm">
          <ToggleGroupItem value="cost">{t.metrics.cost}</ToggleGroupItem>
          <ToggleGroupItem value="tokens">{t.metrics.tokens}</ToggleGroupItem>
        </ToggleGroup>
      }
    >
      <Card>
        <CardContent>
          <ChartContainer config={config} className="aspect-auto h-56 w-full">
            <BarChart data={data} margin={{ left: 4, right: 4, top: 8 }} barCategoryGap="20%">
              <CartesianGrid vertical={false} strokeDasharray="3 4" />
              <XAxis dataKey="t" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={(v: string) => f.bucket(v, report.bucket)} />
              <YAxis tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => (metric === "cost" ? f.cost(v) : f.compact(v))} />
              <ChartTooltip
                cursor={{ fill: "var(--muted)", opacity: 0.5 }}
                content={
                  <ChartTooltipContent
                    labelFormatter={(label) => f.bucket(String(label), report.bucket)}
                    formatter={
                      metric === "cost"
                        ? (value, name) => (
                            <>
                              <span className="text-muted-foreground">{config[name as keyof typeof config]?.label ?? t.costLabel}</span>
                              <span className="ml-auto font-mono font-medium text-foreground tabular-nums">{f.cost(Number(value))}</span>
                            </>
                          )
                        : undefined
                    }
                  />
                }
              />
              {metric === "tokens" ? (
                <>
                  {kinds.map((k, i) => (
                    <Bar
                      key={k}
                      dataKey={k}
                      name={kindLabel[k]}
                      stackId="tokens"
                      fill={`var(--color-${k})`}
                      stroke="var(--card)"
                      strokeWidth={1}
                      maxBarSize={24}
                      radius={i === kinds.length - 1 ? [4, 4, 0, 0] : 0}
                    />
                  ))}
                  <ChartLegend content={<ChartLegendContent />} itemSorter={(item) => kinds.indexOf(item.dataKey as (typeof kinds)[number])} />
                </>
              ) : stacked ? (
                <>
                  {bots.map((_, i) => (
                    <Bar
                      key={botKey(i)}
                      dataKey={botKey(i)}
                      stackId="cost"
                      fill={`var(--color-${botKey(i)})`}
                      stroke="var(--card)"
                      strokeWidth={1}
                      maxBarSize={40}
                      radius={i === bots.length - 1 ? [4, 4, 0, 0] : 0}
                    />
                  ))}
                  <ChartLegend content={<ChartLegendContent />} />
                </>
              ) : (
                <Bar dataKey="cost" fill="var(--color-cost)" maxBarSize={24} radius={[4, 4, 0, 0]} />
              )}
            </BarChart>
          </ChartContainer>
        </CardContent>
      </Card>
    </SettingsSection>
  );
}

type Line = Summary & { key: string; label: string; icon: ReactNode; hint?: string };

/** No member, no bot, a deleted one: an empty dashed disc where the avatar would be. */
const Nobody = () => <span aria-hidden className="size-4 shrink-0 rounded-full border border-dashed border-muted-foreground/60" />;

function Breakdown({ report }: { report: UsageReport }) {
  const t = useT(messages);
  const admin = report.scope === "all";

  const users: Line[] = report.byUser.map((u) => ({
    ...u,
    key: u.id ?? "none",
    label: u.name ?? (u.id ? t.deletedUser : t.noUser),
    icon: u.id && u.name ? <PersonAvatar person={{ id: u.id, name: u.name, image: u.image }} className="size-4" /> : <Nobody />,
  }));
  const agents: Line[] = report.byAgent.map((a) => ({
    ...a,
    key: a.id ?? "none",
    label: a.name ?? (a.id ? t.deletedAgent : t.noAgent),
    icon: a.avatarShape && a.avatarColor ? <AgentAvatar agent={{ id: a.id ?? undefined, avatar: { shape: a.avatarShape, color: a.avatarColor } }} className="size-4" /> : <Nobody />,
  }));
  // The sources: the tasks added up by where they come from.
  const bySource = new Map<Source, Line>();
  for (const task of report.byTask) {
    const line = bySource.get(task.source) ?? { tokens: 0, inputTokens: 0, outputTokens: 0, cacheTokens: 0, apiCalls: 0, cost: 0, key: task.source, label: t.sources[task.source], icon: sourceIcon[task.source] };
    for (const k of ["tokens", "inputTokens", "outputTokens", "cacheTokens", "apiCalls", "cost"] as const) line[k] += task[k];
    bySource.set(task.source, line);
  }
  const sources = [...bySource.values()].sort((a, b) => b.tokens - a.tokens);
  const taskLabel = (task: UsageReport["byTask"][number]) => {
    if (task.taskId === "curator") return t.tasks.curator;
    if (task.taskId === "contract") return t.tasks.contract;
    if (task.taskId?.startsWith("hermes:")) return `${t.tasks.otherHermes} (${task.taskId.slice(7)})`;
    return task.name ?? task.taskId ?? t.cronTask;
  };
  // Conversations are one source and one task: the tasks card only lists the others, each under its source.
  const tasks: Line[] = report.byTask
    .filter((task) => task.source !== "chat")
    .map((task) => ({ ...task, key: task.id, label: taskLabel(task), hint: t.sources[task.source], icon: sourceIcon[task.source] }));
  const models: Line[] = report.byModel.map((m) => ({
    ...m,
    key: `${m.provider}::${m.model}`,
    label: modelName(m.model),
    icon: <ModelLogo provider={m.provider} model={m.model} className="size-4" />,
  }));

  // Figma: two by two, bots beside sources, models beside members.
  const sections = [
    { id: "agent", label: t.by.agent, lines: agents },
    ...(admin ? [{ id: "source", label: t.by.source, lines: sources }] : []),
    { id: "model", label: t.by.model, lines: models },
    ...(admin ? [{ id: "user", label: t.by.user, lines: users }] : []),
  ].filter((section) => section.lines.length > 0);

  return (
    <>
      <div className="grid items-start gap-x-4 gap-y-8 sm:grid-cols-2">
        {sections.map((section) => (
          <SettingsSection key={section.id} title={section.label}>
            <BreakdownRows lines={section.lines} total={report.totals.tokens} />
          </SettingsSection>
        ))}
      </div>
      {admin && tasks.length > 0 && (
        <SettingsSection title={t.by.task}>
          <BreakdownRows lines={tasks} total={report.totals.tokens} />
        </SettingsSection>
      )}
    </>
  );
}

/** One breakdown line: avatar or logo, the name (its hint under it), its share of the tokens, its cost. */
function BreakdownRows({ lines, total }: { lines: Line[]; total: number }) {
  const f = useFormat();
  const share = (n: number) => (n > 0 && n < 0.001 ? `< ${f.percent(0.001)}` : f.percent(n));
  return (
    <SettingsCard>
      {lines.map((l) => (
        <Item size="xs" key={l.key} role="listitem" className="min-h-9.5 flex-nowrap">
          <ItemMedia className="text-muted-foreground [&_svg:not([class*='size-'])]:size-4">{l.icon}</ItemMedia>
          <ItemContent className="min-w-0">
            <ItemTitle className="block truncate text-ui font-normal">{l.label}</ItemTitle>
            {l.hint && <ItemDescription className="truncate">{l.hint}</ItemDescription>}
          </ItemContent>
          <ItemActions className="shrink-0 text-ui tabular-nums">
            <span className="text-xs text-muted-foreground" title={`${f.whole(l.tokens)} tokens`}>
              {share(total ? l.tokens / total : 0)}
            </span>
            <span className="w-16 text-right">{f.cost(l.cost)}</span>
          </ItemActions>
        </Item>
      ))}
    </SettingsCard>
  );
}

/* ---------- prices (admin) ---------- */

const FIELDS = ["input", "output", "cacheRead", "cacheWrite"] as const;

/** Figma « Prix des modèles »: one row per model, its four prices and where they come from; a row opens its price. */
function Prices() {
  const t = useT(messages);
  const f = useFormat();
  const { data, isPending, isError } = useQuery({ queryKey: ["usage", "prices"], queryFn: () => api<ModelPriceRow[]>("/usage/prices") });
  const [editing, setEditing] = useState<ModelPriceRow | null>(null);
  const amount = (n: number | undefined) => (n ? f.whole(n) : "–");

  return (
    <SettingsSection title={t.prices} aside={t.pricesUnit}>
      {isPending ? (
        <Loading />
      ) : !data?.length ? (
        <p className="px-1 text-ui text-muted-foreground">{isError ? t.pricesError : t.noModels}</p>
      ) : (
        <Card className="py-0">
          <Table className="text-ui">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4 font-normal text-muted-foreground">{t.model}</TableHead>
                {FIELDS.map((k) => (
                  <TableHead key={k} className="text-right font-normal text-muted-foreground">
                    {t[k]}
                  </TableHead>
                ))}
                <TableHead className="text-right font-normal text-muted-foreground">{t.source}</TableHead>
                <TableHead className="w-10 pr-3" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((row) => {
                const price = row.price ?? row.catalogue;
                return (
                  <TableRow key={`${row.provider}::${row.model}::${row.source}`} className="cursor-pointer" onClick={() => setEditing(row)}>
                    <TableCell className="pl-4">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <ModelLogo provider={row.provider} model={row.model} />
                        <span className="truncate">{modelName(row.model)}</span>
                      </span>
                    </TableCell>
                    {FIELDS.map((k) => (
                      <TableCell key={k} className="text-right tabular-nums">
                        {amount(price?.[k])}
                      </TableCell>
                    ))}
                    <TableCell className="text-right text-muted-foreground">{t.priceSource[row.source]}</TableCell>
                    <TableCell className="pr-3">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t.edit(row.model)}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditing(row);
                        }}
                      >
                        <ChevronRightIcon className="text-muted-foreground" />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
      {data?.some((r) => r.source === "engine") && <p className="px-1 text-xs text-muted-foreground">{t.engineNote}</p>}
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing && <PriceDialog key={`${editing.provider}::${editing.model}`} row={editing} onDone={() => setEditing(null)} />}
      </Dialog>
    </SettingsSection>
  );
}

/** A model's price per million tokens, edited in a dialog; a price you entered can be reset to the public one. */
function PriceDialog({ row, onDone }: { row: ModelPriceRow; onDone: () => void }) {
  const t = useT(messages);
  const c = useT(common);
  const id = useId();
  const qc = useQueryClient();
  const initial = Object.fromEntries(FIELDS.map((k) => [k, row.price ? String(row.price[k]) : ""])) as Record<(typeof FIELDS)[number], string>;
  const [draft, setDraft] = useState(initial);
  const dirty = FIELDS.some((k) => draft[k] !== initial[k]);
  const parsed = Object.fromEntries(FIELDS.map((k) => [k, Number(draft[k].replace(",", ".") || "0")])) as Price;
  const valid = FIELDS.every((k) => Number.isFinite(parsed[k]) && parsed[k] >= 0);

  const save = useMutation({
    mutationFn: () => api("/usage/prices", { method: "PUT", body: JSON.stringify({ provider: row.provider, model: row.model, ...parsed }) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["usage"] });
      onDone();
    },
  });
  const reset = useMutation({
    mutationFn: () => api(`/usage/prices?${new URLSearchParams({ provider: row.provider, model: row.model })}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["usage"] });
      onDone();
    },
  });

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{t.editTitle(row.model)}</DialogTitle>
        <DialogDescription>{t.pricesIntro}</DialogDescription>
      </DialogHeader>
      <form
        id={`${id}-price`}
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty && valid) save.mutate();
        }}
      >
        <FieldGroup className="grid grid-cols-2 gap-4">
          {FIELDS.map((k) => (
            <Field key={k}>
              <FieldLabel htmlFor={`${id}-${k}`}>{t[k]}</FieldLabel>
              <Input
                id={`${id}-${k}`}
                inputMode="decimal"
                value={draft[k]}
                placeholder={row.catalogue ? String(row.catalogue[k]) : "0"}
                onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
                aria-invalid={!Number.isFinite(parsed[k]) || parsed[k] < 0}
              />
            </Field>
          ))}
        </FieldGroup>
      </form>
      <DialogFooter className={cn(row.source === "admin" && "sm:justify-between")}>
        {row.source === "admin" && (
          <Button
            variant="ghost"
            disabled={reset.isPending || save.isPending}
            onClick={async () => (await confirmAction({ title: t.resetTitle(row.model), description: t.resetBody, action: t.reset })) && reset.mutate()}
          >
            {t.reset}
          </Button>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <DialogClose render={<Button variant="outline" />}>{c.cancel}</DialogClose>
          <Button type="submit" form={`${id}-price`} disabled={!dirty || !valid || save.isPending}>
            {save.isPending ? t.saving : t.save}
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  );
}
