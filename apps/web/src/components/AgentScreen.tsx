import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import type { ScreenViewport } from "@agora/core";
import { common } from "@agora/core/i18n";
import { BrowserIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon, RefreshIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, conversationPath } from "@/lib/api";
import { cn } from "@/lib/utils";
import { AgentOrb } from "@/components/AgentOrb";
import { useTabPlace } from "@/lib/workspace";
import { defineMessages, useT } from "@/i18n";

const messages = defineMessages({
  en: {
    noScreen: "The agent isn't using a screen right now",
    asleep: "The computer is asleep",
    wake: "Click to wake it up",
    waking: "Waking up…",
    noBrowser: "No browser on this server to wake up.",
    screen: "Screen",
    screenOf: (name: string) => `${name}'s screen`,
    enlarge: "Enlarge",
    live: "Live view of the browser the agent drives.",
    back: "Back",
    forward: "Forward",
    reload: "Reload",
    address: "Address",
  },
  fr: {
    noScreen: "L'agent n'utilise pas d'écran pour le moment",
    asleep: "L'ordinateur est en veille",
    wake: "Clique pour le réveiller",
    waking: "Réveil en cours…",
    noBrowser: "Aucun navigateur sur ce serveur pour le réveiller.",
    screen: "Écran",
    screenOf: (name: string) => `Écran de ${name}`,
    enlarge: "Agrandir",
    live: "Vue en direct du navigateur piloté par l'agent.",
    back: "Précédente",
    forward: "Suivante",
    reload: "Recharger",
    address: "Adresse",
  },
});

export type Frame = { data: string; url: string; width: number; height: number };
/** One of the browser's tabs (apps/api screen.ts); `active`: the one on display. */
export type ScreenTab = { id: string; url: string; title: string; active: boolean };

export type ScreenInput =
  | { type: "click"; x: number; y: number }
  | { type: "wheel"; x: number; y: number; dx: number; dy: number }
  | { type: "key"; key: string; code: string; keyCode: number; modifiers: number }
  | { type: "text"; text: string }
  | { type: "navigate"; url: string }
  | { type: "back" | "forward" | "reload" }
  | { type: "viewport"; viewport: ScreenViewport }
  | { type: "tab" | "closeTab"; id: string }
  | { type: "newTab"; url?: string }
  | { type: "fit"; width: number; height: number; scale: number };

const visible = () => document.visibilityState === "visible";

/** Sends what the member does to the browser (ignored when it closed in between). */
export const act = (conversationId: string, input: ScreenInput) =>
  void api(conversationPath(conversationId, "/screen/input"), { method: "POST", body: JSON.stringify(input) }).catch(() => {});

/**
 * The agent's browser, live, and the size its viewers chose. The stream is only open while this
 * component is on screen (its workspace tab in front, the browser tab visible): that is what makes
 * the API watch the browser.
 */
export function useAgentScreen(conversationId: string, enabled = true) {
  const [frame, setFrame] = useState<Frame | null>(null);
  const [viewport, setViewport] = useState<ScreenViewport>("auto");
  const [tabs, setTabs] = useState<ScreenTab[]>([]);
  /** The browser runs on its member's Mac: every member may drive it (on the server, admins only). */
  const [local, setLocal] = useState(false);
  /** Whether the API said yet if a browser runs (false until the first state). */
  const [known, setKnown] = useState(false);
  const [pageShown, setShown] = useState(visible);
  const place = useTabPlace();
  const shown = enabled && pageShown && place.visible;

  useEffect(() => {
    const onChange = () => setShown(visible());
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  useEffect(() => {
    if (!shown) return;
    const source = new EventSource(`/api/conversations/${conversationId}/screen`, { withCredentials: true });
    const read = (e: Event) => {
      try {
        return JSON.parse((e as MessageEvent<string>).data);
      } catch {
        return null;
      }
    };
    source.addEventListener("frame", (e) => {
      const frame = read(e);
      if (frame) setFrame(frame);
    });
    source.addEventListener("state", (e) => {
      const state = read(e);
      if (!state) return;
      setKnown(true);
      if (!state.live) setFrame(null);
      if (state.viewport) setViewport(state.viewport);
      setTabs(Array.isArray(state.tabs) ? state.tabs : []);
      setLocal(!!state.local);
    });
    return () => {
      source.close();
      setFrame(null);
      setTabs([]);
      setKnown(false);
    };
  }, [conversationId, shown]);

  return { frame, viewport, tabs, local, known };
}

/** What was typed in the address field: a scheme is added (http for this machine, https otherwise). */
export const toUrl = (typed: string) => {
  const value = typed.trim();
  if (/^https?:\/\//i.test(value)) return value;
  return /^(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(value) ? `http://${value}` : `https://${value}`;
};

/** Modifier bits of the DevTools protocol: Alt 1, Ctrl 2, Meta 4, Shift 8. */
const modifiers = (e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) =>
  (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);

/** Where a point of the image falls on the page, as fractions; the image is contained (letterboxed) in its box. */
function pagePoint(img: HTMLImageElement, frame: Frame, clientX: number, clientY: number) {
  const box = img.getBoundingClientRect();
  const ratio = frame.width && frame.height ? frame.width / frame.height : box.width / box.height;
  const width = Math.min(box.width, box.height * ratio);
  const height = width / ratio;
  const x = (clientX - box.left - (box.width - width) / 2) / width;
  const y = (clientY - box.top - (box.height - height) / 2) / height;
  return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x, y };
}

function IconAction({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label={label} onClick={onClick} />}>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The live image. As a thumbnail (`onEnlarge`), only the picture: a click opens it. Full size, the page
 * fitted in all the space given; with `control` (admins, as the API checks), clicks, scrolling, keys and
 * pastes on the image go to the page, with the address and the history above it. `banner`: a strip on
 * top of the page (the bot handing it over).
 */
export function ScreenView({
  conversationId,
  frame,
  control = false,
  banner,
  address = true,
  autoFocus = true,
  onEnlarge,
  className,
}: {
  conversationId: string;
  frame: Frame;
  control?: boolean;
  banner?: ReactNode;
  /** Its own address and history above the page (off when the browser pane has its own toolbar). */
  address?: boolean;
  /** Takes the keyboard as it opens (not in the browser pane, beside the composer). */
  autoFocus?: boolean;
  onEnlarge?: () => void;
  /** The thumbnail's box, edge to edge in a card. */
  className?: string;
}) {
  const t = useT(messages);
  const full = !onEnlarge;
  const controlling = full && control;
  const [draft, setDraft] = useState<string | null>(null);
  const img = useRef<HTMLImageElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const frameRef = useRef(frame);
  frameRef.current = frame;

  const send = (input: ScreenInput) => act(conversationId, input);

  // Scrolling: native listener (React's is passive, the panel would scroll too), deltas sent at most every 60 ms.
  useEffect(() => {
    const el = surface.current;
    if (!controlling || !el) return;
    let pending: { x: number; y: number; dx: number; dy: number } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onWheel = (e: WheelEvent) => {
      if (!img.current) return;
      const point = pagePoint(img.current, frameRef.current, e.clientX, e.clientY);
      if (!point) return;
      e.preventDefault();
      const scale = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;
      pending = { ...point, dx: (pending?.dx ?? 0) + e.deltaX * scale, dy: (pending?.dy ?? 0) + e.deltaY * scale };
      timer ??= setTimeout(() => {
        timer = null;
        if (pending) act(conversationId, { type: "wheel", ...pending });
        pending = null;
      }, 60);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      if (timer) clearTimeout(timer);
    };
  }, [controlling, conversationId]);

  useEffect(() => {
    if (controlling && autoFocus) surface.current?.focus();
  }, [controlling, autoFocus]);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!controlling) return onEnlarge?.();
    if (!img.current) return;
    const point = pagePoint(img.current, frame, e.clientX, e.clientY);
    if (point) send({ type: "click", ...point });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!controlling) {
      if ((e.key === "Enter" || e.key === " ") && onEnlarge) {
        e.preventDefault();
        onEnlarge();
      }
      return;
    }
    if (e.nativeEvent.isComposing) return;
    // Pasting goes through the paste event, with the clipboard's text.
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "v") return;
    if (e.key === "Escape") return;
    e.preventDefault();
    send({ type: "key", key: e.key, code: e.code, keyCode: e.keyCode, modifiers: modifiers(e) });
  };

  const surfaceView = (
    <div
      ref={surface}
      role={controlling ? "application" : onEnlarge ? "button" : undefined}
      tabIndex={controlling || onEnlarge ? 0 : undefined}
      aria-label={onEnlarge ? t.enlarge : undefined}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onPaste={(e) => {
        if (!controlling) return;
        const text = e.clipboardData.getData("text");
        e.preventDefault();
        if (text) send({ type: "text", text });
      }}
      className={cn(
        "outline-none",
        full ? "relative min-h-0 flex-1" : "cursor-zoom-in overflow-hidden rounded-xl border focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
    >
      <img
        ref={img}
        src={`data:image/jpeg;base64,${frame.data}`}
        alt=""
        draggable={false}
        width={frame.width || undefined}
        height={frame.height || undefined}
        className={cn("block select-none", full ? "absolute inset-0 size-full object-contain" : "h-auto w-full")}
      />
    </div>
  );
  if (!full) return surfaceView;

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", address && "gap-3")}>
      {controlling && address && (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft?.trim()) send({ type: "navigate", url: toUrl(draft) });
            setDraft(null);
            (document.activeElement as HTMLElement | null)?.blur();
          }}
        >
          <IconAction label={t.back} onClick={() => send({ type: "back" })}>
            <ChevronLeftIcon />
          </IconAction>
          <IconAction label={t.forward} onClick={() => send({ type: "forward" })}>
            <ChevronRightIcon />
          </IconAction>
          <IconAction label={t.reload} onClick={() => send({ type: "reload" })}>
            <RefreshIcon />
          </IconAction>
          <Input
            aria-label={t.address}
            value={draft ?? frame.url}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => {
              setDraft(frame.url);
              e.currentTarget.select();
            }}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
            className="min-w-0 flex-1"
          />
        </form>
      )}
      {banner ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border">
          {banner}
          {surfaceView}
        </div>
      ) : (
        surfaceView
      )}
    </div>
  );
}

/** The live page and what goes around it, in the enlarged view (only mounted while it is open). */
function DialogScreen({ conversationId, control, banner, onGone }: { conversationId: string; control: boolean; banner?: ReactNode; onGone: () => void }) {
  const { frame } = useAgentScreen(conversationId);
  const seen = useRef(false);
  if (frame) seen.current = true;
  // The browser closed while enlarged: nothing left to show.
  useEffect(() => {
    if (!frame && seen.current) onGone();
  }, [frame, onGone]);
  return frame ? <ScreenView conversationId={conversationId} frame={frame} control={control} banner={banner} /> : null;
}

/**
 * The whole window for the screen alone, as on a remote desktop: « Afficher » (`control` false) or
 * « Prendre la main » (`control`, admins only: the browser reaches the server's own network).
 */
export function ScreenDialog({
  conversationId,
  open,
  onOpenChange,
  control,
  title,
  banner,
}: {
  conversationId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  control: boolean;
  title?: string;
  banner?: ReactNode;
}) {
  const t = useT(messages);
  const { user } = useRouteContext({ from: "/app" });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent finalFocus={false} className="flex h-dvh w-screen max-w-none flex-col rounded-none p-4 pt-12 sm:max-w-none">
        <DialogTitle className="sr-only">{title ?? t.screen}</DialogTitle>
        <DialogDescription className="sr-only">{t.live}</DialogDescription>
        {open && <DialogScreen conversationId={conversationId} control={control && user.role === "admin"} banner={banner} onGone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The conversation's screen as a thumbnail. `agentName`: the bot of a direct conversation; without it,
 * the conversation's screen (any of its bots or sessions). `mascotColor` / `waking`: no screen yet, a
 * framed space with the bot's orb, asleep or waking up (as it works); without them, one grey line.
 * `frame` / `onEnlarge`: given by a parent that shows more around it (the bot's panel); otherwise it
 * watches the screen itself and a click opens it, in control for an admin.
 */
export function AgentScreen({
  conversationId,
  agentName,
  mascotColor,
  waking,
  frame: given,
  onEnlarge,
}: {
  conversationId: string;
  agentName?: string;
  mascotColor?: string;
  waking?: boolean;
  frame?: Frame | null;
  onEnlarge?: () => void;
}) {
  const t = useT(messages);
  const own = useAgentScreen(conversationId, given === undefined);
  const frame = given === undefined ? own.frame : given;
  const [enlarged, setEnlarged] = useState(false);
  const wake = useMutation({
    mutationFn: () => api(conversationPath(conversationId, "/screen/wake"), { method: "POST" }),
    meta: { error: false },
  });

  return (
    <>
      {frame ? (
        <ScreenView conversationId={conversationId} frame={frame} onEnlarge={onEnlarge ?? (() => setEnlarged(true))} />
      ) : mascotColor ? (
        <div className="flex flex-col gap-2">
          {/* Asleep: a click wakes it (a blank browser of the conversation), then the screen shows as soon as it runs. */}
          <button
            type="button"
            disabled={waking || wake.isPending || wake.isSuccess}
            onClick={() => wake.mutate()}
            className="flex aspect-[16/10] flex-col items-center justify-center gap-1 rounded-xl border bg-muted transition-colors outline-none enabled:hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <AgentOrb color={mascotColor} mood={waking || wake.isPending || wake.isSuccess ? "surprised" : "sleepy"} className={cn("mb-1 size-12", !(waking || wake.isPending || wake.isSuccess) && "opacity-60 grayscale")} />
            {waking || wake.isPending || wake.isSuccess ? (
              <span className="text-sm text-muted-foreground">{t.waking}</span>
            ) : (
              <>
                <span className="text-sm font-medium">{t.asleep}</span>
                <span className="text-sm text-muted-foreground">{wake.isError ? t.noBrowser : t.wake}</span>
              </>
            )}
          </button>
        </div>
      ) : (
        // No screen: one line, not an empty frame reserving the space.
        <p className="text-sm text-muted-foreground">{t.noScreen}.</p>
      )}
      {!onEnlarge && <ScreenDialog conversationId={conversationId} open={enlarged} onOpenChange={setEnlarged} control title={agentName ? t.screenOf(agentName) : t.screen} />}
    </>
  );
}

/** The screen as a workspace tab: the whole pane for the page, at the size chosen. */
export function ScreenPage({ conversationId, title, onClose }: { conversationId: string; title: string; onClose?: () => void }) {
  const t = useT(messages);
  const c = useT(common);
  const { user } = useRouteContext({ from: "/app" });
  const { frame } = useAgentScreen(conversationId);
  return (
    <section className="flex h-full min-w-0 flex-1 flex-col bg-background">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
        <h2 className="shrink-0 text-sm font-medium">{t.screen}</h2>
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{title}</span>
        {onClose && (
          <Button variant="ghost" size="icon" aria-label={c.close} onClick={onClose}>
            <CloseIcon />
          </Button>
        )}
      </header>
      <div className="flex min-h-0 flex-1 flex-col p-3">
        {frame ? (
          <ScreenView conversationId={conversationId} frame={frame} control={user.role === "admin"} />
        ) : (
          <Empty className="flex-1">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <BrowserIcon />
              </EmptyMedia>
              <EmptyTitle>{t.noScreen}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        )}
      </div>
    </section>
  );
}
