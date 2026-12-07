import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { AgentOrb } from "@/components/AgentOrb";
import { act, ScreenView, toUrl, useAgentScreen, type ScreenTab } from "@/components/AgentScreen";
import { hostOf, SiteIcon } from "@/components/BrowserWindow";
import { BrowserIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon, GlobeIcon, PlusIcon, RefreshIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, conversationPath } from "@/lib/api";
import { cn } from "@/lib/utils";
import { defineMessages, useT } from "@/i18n";

const messages = defineMessages({
  en: {
    newTab: "New tab",
    closeTab: "Close tab",
    close: "Close the browser",
    back: "Back",
    forward: "Forward",
    reload: "Reload",
    address: "Address",
    placeholder: "Search or type an address",
    opening: "Opening the browser…",
    unavailable: "No browser available",
    unavailableHint: "This server has no browser to open.",
    handsOver: (bot: string) => `${bot} hands it over to you:`,
    done: "Done",
    using: (bot: string) => `${bot} is using the browser…`,
    viewOnly: "Only admins can use the server's browser.",
  },
  fr: {
    newTab: "Nouvel onglet",
    closeTab: "Fermer l'onglet",
    close: "Fermer le navigateur",
    back: "Précédente",
    forward: "Suivante",
    reload: "Recharger",
    address: "Adresse",
    placeholder: "Rechercher ou saisir une adresse",
    opening: "Ouverture du navigateur…",
    unavailable: "Aucun navigateur disponible",
    unavailableHint: "Ce serveur n'a pas de navigateur à ouvrir.",
    handsOver: (bot: string) => `${bot} te laisse la main :`,
    done: "C'est fait",
    using: (bot: string) => `${bot} utilise le navigateur…`,
    viewOnly: "Seuls les admins peuvent utiliser le navigateur du serveur.",
  },
});

const isBlank = (url: string) => !url || url === "about:blank" || url.startsWith("chrome://newtab");

/** An address, or words to search for. */
const destination = (typed: string) => {
  const value = typed.trim();
  if (/^[a-z]+:\/\//i.test(value) || (/^\S+\.\S+$/.test(value) && !value.includes(" ")) || /^localhost(:\d+)?(\/|$)/i.test(value)) return toUrl(value);
  return `https://www.google.com/search?q=${encodeURIComponent(value)}`;
};

function ToolButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} disabled={disabled} onClick={onClick} />}>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function Tab({ tab, title, canClose, onSelect, onClose }: { tab: ScreenTab; title: string; canClose: boolean; onSelect: () => void; onClose: () => void }) {
  const t = useT(messages);
  return (
    <div
      className={cn(
        "group/tab flex h-7 max-w-44 min-w-0 shrink items-center gap-1.5 rounded-lg pr-1 pl-2.5 text-ui transition-colors",
        tab.active ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
      )}
    >
      <button type="button" onClick={onSelect} className="flex min-w-0 flex-1 items-center gap-1.5 outline-none" title={title}>
        {isBlank(tab.url) ? <GlobeIcon className="size-4 shrink-0 text-muted-foreground" /> : <SiteIcon url={tab.url} />}
        <span className="truncate">{title}</span>
      </button>
      {canClose && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t.closeTab}
          onClick={onClose}
          className={cn("shrink-0", !tab.active && "opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100")}
        >
          <CloseIcon />
        </Button>
      )}
    </div>
  );
}

/**
 * The conversation's browser in the side panel, as an embedded browser (Cursor, Claude desktop): its tabs,
 * back / forward / reload and the address, then the page live, used right there (the agent and its members
 * share it). Driving it: admins when it runs on the server (it reaches the server's network), everyone when
 * it runs on their Mac (local-browser.ts). Opened with nothing running, it starts the conversation's browser.
 * `handoff`: the bot waits for the person to act in it (« C'est fait » tells it); `working`: a turn uses it.
 */
export function BrowserPane({
  conversationId,
  bot,
  handoff,
  working,
  onClose,
}: {
  conversationId: string;
  bot: { name: string; color: string } | null;
  handoff?: { text: string; onDone: () => void } | null;
  working?: boolean;
  onClose: () => void;
}) {
  const t = useT(messages);
  const { user } = useRouteContext({ from: "/app" });
  const { frame, tabs, local, known } = useAgentScreen(conversationId);
  const control = user.role === "admin" || local;
  const [draft, setDraft] = useState<string | null>(null);
  const address = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const send = (input: Parameters<typeof act>[1]) => act(conversationId, input);

  // Opened with no browser running: the conversation's own starts (once per opening).
  const wake = useMutation({
    mutationFn: () => api(conversationPath(conversationId, "/screen/wake"), { method: "POST" }),
    meta: { error: false },
  });
  const woke = useRef(false);
  useEffect(() => {
    if (!known || frame || tabs.length || woke.current) return;
    woke.current = true;
    wake.mutate();
  }, [known, frame, tabs.length]);

  // The page laid out at the pane's size, crisp on this screen.
  useEffect(() => {
    const el = page.current;
    if (!el || !control || !frame) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last = "";
    const fit = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width < 200 || height < 200) return;
      const size = { width: Math.round(width), height: Math.round(height), scale: Math.min(2, Math.max(1, window.devicePixelRatio || 1)) };
      const key = JSON.stringify(size);
      if (key === last) return;
      last = key;
      send({ type: "fit", ...size });
    };
    const observer = new ResizeObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(fit, 150);
    });
    observer.observe(el);
    fit();
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [control, !!frame, conversationId]);

  const active = tabs.find((x) => x.active);
  const url = frame?.url ?? active?.url ?? "";
  const shownUrl = isBlank(url) ? "" : url;
  // A tab the person opened: straight to the address field.
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current || !frame || !isBlank(url)) return;
    opened.current = false;
    address.current?.focus();
  }, [!!frame, active?.id]);

  const titleOf = (tab: ScreenTab) => (isBlank(tab.url) ? t.newTab : tab.title || hostOf(tab.url));

  return (
    <aside className="flex h-full w-full flex-col bg-background">
      <div className="flex h-11 shrink-0 items-center gap-1 px-2">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
          {tabs.map((tab) => (
            <Tab
              key={tab.id}
              tab={tab}
              title={titleOf(tab)}
              canClose={control && tabs.length > 1}
              onSelect={() => control && send({ type: "tab", id: tab.id })}
              onClose={() => send({ type: "closeTab", id: tab.id })}
            />
          ))}
          {control && frame && (
            <ToolButton
              label={t.newTab}
              onClick={() => {
                opened.current = true;
                send({ type: "newTab" });
              }}
            >
              <PlusIcon />
            </ToolButton>
          )}
        </div>
        <ToolButton label={t.close} onClick={onClose}>
          <CloseIcon />
        </ToolButton>
      </div>
      <form
        className="flex shrink-0 items-center gap-0.5 px-2 pb-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft?.trim()) send({ type: "navigate", url: destination(draft) });
          setDraft(null);
          address.current?.blur();
        }}
      >
        <ToolButton label={t.back} disabled={!control || !frame} onClick={() => send({ type: "back" })}>
          <ChevronLeftIcon />
        </ToolButton>
        <ToolButton label={t.forward} disabled={!control || !frame} onClick={() => send({ type: "forward" })}>
          <ChevronRightIcon />
        </ToolButton>
        <ToolButton label={t.reload} disabled={!control || !frame} onClick={() => send({ type: "reload" })}>
          <RefreshIcon />
        </ToolButton>
        <Input
          ref={address}
          aria-label={t.address}
          placeholder={t.placeholder}
          readOnly={!control || !frame}
          title={control ? undefined : t.viewOnly}
          value={draft ?? shownUrl}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => {
            if (!control) return;
            setDraft(shownUrl);
            e.currentTarget.select();
          }}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
          className="ml-1 h-7 min-w-0 flex-1"
        />
      </form>
      <div ref={page} className="relative flex min-h-0 flex-1 flex-col border-t bg-white">
        {frame ? (
          <ScreenView conversationId={conversationId} frame={frame} control={control} address={false} autoFocus={false} />
        ) : (
          <Empty className="flex-1 bg-background">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <BrowserIcon />
              </EmptyMedia>
              {wake.isError ? (
                <>
                  <EmptyTitle>{t.unavailable}</EmptyTitle>
                  <EmptyDescription>{t.unavailableHint}</EmptyDescription>
                </>
              ) : (
                <Shimmer as="p" className="text-sm">
                  {t.opening}
                </Shimmer>
              )}
            </EmptyHeader>
          </Empty>
        )}
      </div>
      {bot && handoff ? (
        <div className="flex shrink-0 items-center gap-2.5 border-t px-3 py-2">
          <AgentOrb color={bot.color} className="size-4 shrink-0" />
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">
            {t.handsOver(bot.name)} {handoff.text}
          </p>
          <Button size="sm" onClick={handoff.onDone}>
            {t.done}
          </Button>
        </div>
      ) : bot && working ? (
        <div className="flex shrink-0 items-center gap-2.5 border-t px-3 py-2.5">
          <AgentOrb color={bot.color} className="size-4 shrink-0" />
          <Shimmer as="p" className="min-w-0 flex-1 truncate text-sm">
            {t.using(bot.name)}
          </Shimmer>
        </div>
      ) : null}
    </aside>
  );
}
