import { createContext, useContext, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, MenuIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { defineMessages, useT } from "@/i18n";
import { cn } from "@/lib/utils";

const messages = defineMessages({ en: { back: "Back", home: "Menu" }, fr: { back: "Retour", home: "Menu" } });

/** True inside a two-pane page's item: what it shows doesn't need its own way back (the pane has one). */
const InPane = createContext(false);
export const useInPane = () => useContext(InPane);
/** An item shown in a pane of a page that isn't a TwoPane (the Accueil's side panel). */
export const PaneScope = ({ children }: { children: ReactNode }) => <InPane.Provider value>{children}</InPane.Provider>;

/**
 * Figma « Agora v3 · pages »: every page of the workspace is the same two panes — a 380 px list on
 * the left (its header, then groups of rows), the item it opens on the right. The project, the inbox,
 * the discussions, the sessions and the agents all use it, so they read as one app.
 */
export function TwoPane({
  list,
  children,
  className,
  detailOpen,
  onBack,
  listHidden,
}: {
  list: ReactNode;
  children: ReactNode;
  className?: string;
  /** On a phone, one pane at a time: the item when something is open, the list otherwise. */
  detailOpen?: boolean;
  /** Back from the item to the list, on a phone (usually clearing `?open=`). */
  onBack?: () => void;
  /** The list folded away, for the item's room (its browser pane open beside the thread). */
  listHidden?: boolean;
}) {
  const t = useT(messages);
  const mobile = useIsMobile();
  if (mobile)
    return detailOpen ? (
      <section className={cn("flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden", className)}>
        {onBack && (
          <div className="flex h-11 shrink-0 items-center border-b px-2">
            <Button variant="ghost" size="icon-sm" aria-label={t.back} onClick={onBack}>
              <ArrowLeftIcon />
            </Button>
          </div>
        )}
        <InPane.Provider value>{children}</InPane.Provider>
      </section>
    ) : (
      <div className={cn("flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden", className)}>{list}</div>
    );
  return (
    <div className={cn("flex h-full min-h-0 min-w-0 flex-1", className)}>
      {!listHidden && <aside className="flex w-95 shrink-0 flex-col overflow-hidden border-r">{list}</aside>}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <InPane.Provider value>{children}</InPane.Provider>
      </section>
    </div>
  );
}

/** The list's header: what it is (an emoji first for a project), how many, and its one action (an icon). */
export function PaneHeader({ title, count, lead, action }: { title: ReactNode; count?: number; lead?: ReactNode; action?: ReactNode }) {
  const t = useT(messages);
  const mobile = useIsMobile();
  return (
    <header className={cn("flex h-14 shrink-0 items-center gap-2 pr-3", mobile ? "pl-2" : "pl-5")}>
      {/* On a phone the sidebar is the home screen: the way back to it. */}
      {mobile && (
        <Button variant="ghost" size="icon-sm" aria-label={t.home} nativeButton={false} render={<Link to="/" />}>
          <MenuIcon />
        </Button>
      )}
      {lead}
      <h1 className="min-w-0 truncate text-base font-semibold">{title}</h1>
      {count !== undefined && <span className="text-sm text-muted-foreground tabular-nums">{count}</span>}
      <span className="flex-1" />
      {action}
    </header>
  );
}

/** The list's scrolling body. */
export function PaneBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-4", className)}>{children}</div>;
}

/** A group of rows under its label (a state mark before it, its count after). */
export function PaneGroup({ label, count, mark, children }: { label: ReactNode; count?: number; mark?: ReactNode; children: ReactNode }) {
  return (
    <div role="group" className="flex flex-col gap-px">
      <div className="flex items-center gap-2 px-2 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">
        {mark}
        <span>{label}</span>
        {count !== undefined && <span className="font-normal tabular-nums">{count}</span>}
      </div>
      {children}
    </div>
  );
}

/** The classes of a row of the list: a link or a button, highlighted when it is the one open. */
export const paneRow = (active?: boolean, className?: string) =>
  cn(
    "flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm outline-none transition-colors duration-100 hover:bg-accent/60 focus-visible:ring-[3px] focus-visible:ring-ring/50",
    active && "bg-accent hover:bg-accent",
    className,
  );

/** A row's two lines: its name and time on top, a preview under it (one line, cut). */
export function RowText({ title, time, preview, before }: { title: ReactNode; time?: ReactNode; preview?: ReactNode; before?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
        {time && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{time}</span>}
      </span>
      {(preview || before) && (
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          {before}
          <span className="min-w-0 flex-1 truncate">{preview}</span>
        </span>
      )}
    </span>
  );
}

/** The right pane's header: a mark, the title, who or where, and its actions. */
export function DetailHeader({ mark, title, aside, actions }: { mark?: ReactNode; title: ReactNode; aside?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2.5 border-b px-6">
      {mark}
      <h2 className="min-w-0 truncate text-[15px] font-semibold">{title}</h2>
      <span className="flex-1" />
      {aside && <span className="shrink-0 text-sm text-muted-foreground">{aside}</span>}
      {actions}
    </header>
  );
}
