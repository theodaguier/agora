import type { ComponentProps, ReactNode } from "react";
import { ChevronRightIcon } from "@/components/icons";
import { ListCard, ListCardRows } from "@/components/list-card";
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item";
import { useIsMobile } from "@/hooks/use-mobile";
import { useOpenParam } from "@/lib/open-param";
import { cn } from "@/lib/utils";

/**
 * Figma « Agora v3 · réglages »: a single settings page is a centred column of cards, 660 px wide
 * (760 px for the usage report), scrolling inside the main panel.
 */
export function SettingsPage({ wide, children }: { wide?: boolean; children: ReactNode }) {
  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className={cn("mx-auto flex w-full flex-col gap-8 px-4 pt-6 pb-16 sm:px-10 sm:pt-12", wide ? "max-w-190" : "max-w-165")}>{children}</div>
    </div>
  );
}

/** A section of a page: its name (a muted note after it, an action on the right), then its card. */
export function SettingsSection({ title, aside, action, children }: { title?: ReactNode; aside?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      {(title || action) && (
        <div className="flex min-h-6 items-center gap-2 px-1">
          {title && <h3 className="text-ui font-medium">{title}</h3>}
          {aside && <span className="truncate text-ui text-muted-foreground">{aside}</span>}
          <span className="flex-1" />
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** A card of rows split by hairlines. */
export function SettingsCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <ListCard className={className}>
      <ListCardRows>{children}</ListCardRows>
    </ListCard>
  );
}

/**
 * One row of a card: label, value, chevron. A button when it opens something (an editor, a menu: it
 * then takes the trigger's props); a red label for a destructive action, a green value for a state that is on.
 */
export function SettingsItem({
  label,
  value,
  media,
  tone,
  valueTone,
  chevron,
  interactive,
  children,
  className,
  ...button
}: {
  label: ReactNode;
  value?: ReactNode;
  media?: ReactNode;
  tone?: "destructive";
  valueTone?: "success" | "warning";
  /** Defaults to whether the row opens something. */
  chevron?: boolean;
  /** A button even without onClick: the trigger of a menu or dialog renders it. */
  interactive?: boolean;
  children?: ReactNode;
} & Omit<ComponentProps<"button">, "children" | "value">) {
  const clickable = interactive || !!button.onClick;
  // A menu or popover trigger renders this row and hands it its own data-slot: dropped, so the card
  // still sees an item (its rows' padding and separators key on data-slot="item").
  const { "data-slot": _slot, ...rest } = button as typeof button & { "data-slot"?: string };
  const showChevron = chevron ?? (clickable && tone !== "destructive");
  return (
    <Item
      size="xs"
      role={clickable ? undefined : "listitem"}
      title={button.title}
      render={clickable ? <button type="button" {...rest} /> : undefined}
      className={cn("min-h-10.5 flex-nowrap text-left", clickable && "cursor-pointer hover:bg-muted/50 disabled:cursor-default disabled:opacity-50", className)}
    >
      {media && <ItemMedia>{media}</ItemMedia>}
      <ItemContent className="min-w-0">
        <ItemTitle className={cn("text-ui font-normal", tone === "destructive" && "text-destructive")}>{label}</ItemTitle>
      </ItemContent>
      {(value !== undefined || children || showChevron) && (
        <ItemActions className="min-w-0 text-ui">
          {value !== undefined && <span className={cn("min-w-0 truncate", valueTone === "success" ? "text-success" : valueTone === "warning" ? "text-warning-foreground" : "text-muted-foreground")}>{value}</span>}
          {children}
          {showChevron && <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />}
        </ItemActions>
      )}
    </Item>
  );
}

/** The head of a page about one person or bot: a 56 px avatar, the name, who they are, one action. */
export function IdentityHeader({ media, name, line, action }: { media: ReactNode; name: ReactNode; line?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex items-center gap-4">
      {media}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="truncate text-title font-semibold">{name}</h2>
        {line && <p className="truncate text-ui text-muted-foreground">{line}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </header>
  );
}

/** A page's title and intro, its control (a period, a create button) on the right. */
export function PageTitle({ title, text, action }: { title: ReactNode; text?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-title font-semibold">{title}</h2>
        {text && <p className="text-ui text-muted-foreground">{text}</p>}
      </div>
      {action}
    </header>
  );
}

/**
 * List pages (users, agents, integrations, machines, secrets): the list on the left, the item open in
 * `?open=` on the right (TwoPane, which shows one pane at a time on a phone). On a wider screen,
 * `fallback` (the first item) fills the right pane until one is picked.
 */
export function useSettingsSelection(fallback?: string): { open: string | undefined; selected: string | undefined; select: (id: string | undefined) => void } {
  const [open, select] = useOpenParam();
  const mobile = useIsMobile();
  return { open, selected: open ?? (mobile ? undefined : fallback), select };
}

/**
 * A row that is the field itself (Figma « Agora v3 · connexion, premiers pas, nouvel agent »): the label on
 * the left, a bare input filling the rest, its text left-aligned (or at the end, beside value rows).
 * `multiline` turns it into a few lines of text.
 */
export function SettingsField({
  label,
  id,
  multiline,
  align,
  rows = 3,
  className,
  ...input
}: { label: ReactNode; id: string; multiline?: boolean; align?: "end"; rows?: number } & Omit<ComponentProps<"input">, "id">) {
  const control = cn(
    "min-w-0 flex-1 bg-transparent text-ui outline-none placeholder:text-muted-foreground disabled:text-muted-foreground aria-invalid:text-destructive",
    align === "end" && "text-right",
    className,
  );
  return (
    <Item size="xs" className={cn("min-h-10.5 flex-nowrap", multiline && "items-start")}>
      <label htmlFor={id} className="w-36 shrink-0 text-ui">
        {label}
      </label>
      {multiline ? (
        <textarea id={id} rows={rows} className={cn(control, "resize-none")} {...(input as ComponentProps<"textarea">)} />
      ) : (
        <input id={id} className={control} {...input} />
      )}
    </Item>
  );
}
