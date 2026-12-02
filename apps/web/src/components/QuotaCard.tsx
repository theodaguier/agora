import { useRef } from "react";
import { defineMessages, useLocale, useT } from "@/i18n";
import { ModelLogo } from "@/components/ProviderLogo";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import type { PlanLimits, PlanWindow } from "@/lib/api";
import { cn } from "@/lib/utils";

const WEEK = 7 * 24 * 60;
const DAY = 24 * 60 * 60_000;

const messages = defineMessages({
  en: {
    names: { "claude-code": "Claude Code", codex: "Codex" } as Record<PlanLimits["id"], string>,
    thisWeek: "This week",
    thisSession: "This session",
    used: "used",
    other: (w: PlanWindow) => (w.model ? `${w.model}, week` : w.windowMins >= WEEK ? "Week" : `Session (${Math.round(w.windowMins / 60)} h)`),
    onPace: (elapsed: number) => `On pace, ${elapsed} % of the window has passed.`,
    ahead: (elapsed: number) => `Ahead of pace, only ${elapsed} % of the window has passed.`,
    limit: "Close to the limit.",
    resets: (when: string, inHow: string) => `Resets ${when}, ${inHow}.`,
    inDays: (n: number) => (n <= 1 ? "tomorrow" : `in ${n} days`),
    inHours: (n: number) => (n <= 1 ? "within the hour" : `in ${n} hours`),
  },
  fr: {
    names: { "claude-code": "Claude Code", codex: "Codex" } as Record<PlanLimits["id"], string>,
    thisWeek: "Cette semaine",
    thisSession: "Cette session",
    used: "utilisés",
    other: (w: PlanWindow) => (w.model ? `${w.model}, semaine` : w.windowMins >= WEEK ? "Semaine" : `Session (${Math.round(w.windowMins / 60)} h)`),
    onPace: (elapsed: number) => `Dans le rythme, ${elapsed} % de la période est passée.`,
    ahead: (elapsed: number) => `En avance sur le rythme, seulement ${elapsed} % de la période est passée.`,
    limit: "Bientôt à la limite.",
    resets: (when: string, inHow: string) => `Repart ${when}, ${inHow}.`,
    inDays: (n: number) => (n <= 1 ? "demain" : `dans ${n} jours`),
    inHours: (n: number) => (n <= 1 ? "dans l’heure" : `dans ${n} heures`),
  },
});

/** The window a subscription is judged by: its longest general one (the week), else its only one. */
export function mainWindow(plan: PlanLimits): PlanWindow | undefined {
  return plan.windows.filter((w) => !w.model).sort((a, b) => b.windowMins - a.windowMins)[0] ?? plan.windows[0];
}

/** How much of the window has gone by, 0–100; null when the provider didn't say when it resets. */
function elapsedPct(w: PlanWindow, now = Date.now()) {
  if (!w.resetsAt) return null;
  const end = new Date(w.resetsAt).getTime();
  const start = end - w.windowMins * 60_000;
  return Math.round(Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100)));
}

/** Green while usage keeps up with time, amber ahead of it, red near the limit: colour says the state. */
function tone(used: number, elapsed: number | null) {
  if (used >= 90) return "destructive" as const;
  if (elapsed !== null && used > elapsed + 5) return "warning" as const;
  return "success" as const;
}

const toneBg = { success: "bg-success", warning: "bg-warning", destructive: "bg-destructive" };
const toneText = { success: "text-success", warning: "text-warning", destructive: "text-destructive" };

/**
 * Figma « Agora v3 · réglages › Consommation » and the sidebar's hover card: how much of a coding
 * subscription is used — the figure large, a gauge with a marker where time stands in the window
 * (usage left of it: on pace), one sentence saying so, then when it starts over.
 */
export function QuotaCard({ plan, className }: { plan: PlanLimits; className?: string }) {
  const t = useT(messages);
  const locale = useLocale();
  const w = mainWindow(plan);
  if (!w) return null;
  const used = Math.round(w.usedPercent);
  const elapsed = elapsedPct(w);
  const state = tone(used, elapsed);
  const others = plan.windows.filter((x) => x !== w);
  const reset = w.resetsAt ? new Date(w.resetsAt) : null;
  const left = reset ? reset.getTime() - Date.now() : 0;
  const when = reset?.toLocaleString(locale, { weekday: "long", hour: "2-digit", minute: "2-digit" }).replace(" ", locale.startsWith("fr") ? " à " : " at ");
  return (
    <div className={cn("flex flex-col", className)}>
      <div className="flex items-center gap-2 text-xs">
        <ModelLogo provider={plan.id} className="size-3.5" />
        <span className="min-w-0 flex-1 truncate font-medium text-muted-foreground">{t.names[plan.id]}</span>
        <span className="text-muted-foreground">{w.windowMins >= WEEK ? t.thisWeek : t.thisSession}</span>
      </div>
      <p className="mt-3 flex items-baseline gap-1.5">
        <span className="text-3xl font-semibold tabular-nums">{used} %</span>
        <span className="text-sm text-muted-foreground">{t.used}</span>
      </p>
      <div className="relative mt-3 h-3.5" aria-hidden>
        <span className="absolute inset-x-0 top-1 h-1.5 rounded-full bg-foreground/10" />
        <span className={cn("absolute top-1 left-0 h-1.5 rounded-full", toneBg[state])} style={{ width: `${Math.min(100, used)}%` }} />
        {elapsed !== null && <span className="absolute top-0 h-3.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground" style={{ left: `${elapsed}%` }} />}
      </div>
      {elapsed !== null && (
        <p className="mt-2.5 flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className={cn("size-1.5 shrink-0 rounded-full", toneBg[state])} />
          <span className={cn(state !== "success" && toneText[state])}>{state === "destructive" ? t.limit : state === "warning" ? t.ahead(elapsed) : t.onPace(elapsed)}</span>
        </p>
      )}
      {reset && when && (
        <p className="mt-1 text-xs text-muted-foreground">{t.resets(when, left >= DAY ? t.inDays(Math.floor(left / DAY)) : t.inHours(Math.ceil(left / 3_600_000)))}</p>
      )}
      {others.length > 0 && (
        <div className="mt-3 flex flex-col gap-1 border-t pt-3 text-xs">
          {others.map((o) => (
            <div key={`${o.windowMins}-${o.model}`} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{t.other(o)}</span>
              <span className="tabular-nums">{Math.round(o.usedPercent)} %</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The sidebar's row for a coding subscription (Figma « Agora v3 · pages », bottom of the sidebar): its
 * logo, its name and the share used, no accordion; hovering it opens the QuotaCard to the right.
 */
export function QuotaRow({ plan }: { plan: PlanLimits }) {
  const t = useT(messages);
  const { isMobile } = useSidebar();
  const trigger = useRef<HTMLLIElement>(null);
  const pastSidebar = () => {
    const el = trigger.current;
    const bar = el?.closest('[data-slot="sidebar-inner"], [data-slot="sidebar"]');
    return el && bar ? bar.getBoundingClientRect().right - el.getBoundingClientRect().right + 8 : 8;
  };
  const w = mainWindow(plan);
  const used = w ? Math.round(w.usedPercent) : null;
  const state = w ? tone(used ?? 0, elapsedPct(w)) : "success";
  return (
    <HoverCard>
      <HoverCardTrigger render={<SidebarMenuItem ref={trigger} />}>
        <SidebarMenuButton className="h-7.5 gap-2.5 text-ui" render={<div />}>
          <ModelLogo provider={plan.id} className="size-4" />
          <span className="min-w-0 flex-1 truncate">{t.names[plan.id]}</span>
          {used !== null && <span className={cn("shrink-0 text-xs tabular-nums", state === "success" ? "text-muted-foreground" : toneText[state])}>{used} %</span>}
        </SidebarMenuButton>
      </HoverCardTrigger>
      <HoverCardContent side={isMobile ? "top" : "right"} align="end" sideOffset={isMobile ? 4 : pastSidebar} className="w-72">
        <QuotaCard plan={plan} />
      </HoverCardContent>
    </HoverCard>
  );
}
