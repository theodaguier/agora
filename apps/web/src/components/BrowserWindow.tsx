import { createContext, useContext, useState } from "react";
import { useRouteContext } from "@tanstack/react-router";
import { AgentOrb } from "@/components/AgentOrb";
import { ScreenDialog, ScreenView, useAgentScreen } from "@/components/AgentScreen";
import { BrowserIcon, ChevronRightIcon, GlobeIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { BlockCard, BlockFooter, BlockHeader, StatusLine } from "@/components/views/block";
import { defineMessages, useT } from "@/i18n";
import { cn } from "@/lib/utils";

const messages = defineMessages({
  en: {
    show: "Show",
    takeControl: "Take control",
    done: "Done",
    finished: "Finished",
    closed: "Window closed",
    blank: "Blank page",
    live: "Live",
    handsOver: (bot: string) => `${bot} hands it over to you.`,
    windowOf: (bot: string, host: string) => (host ? `${bot}'s window on ${host}` : `${bot}'s window`),
    inBrowser: "In the browser",
    browser: "Browser",
  },
  fr: {
    show: "Afficher",
    takeControl: "Prendre la main",
    done: "C'est fait",
    finished: "Terminé",
    closed: "Fenêtre fermée",
    blank: "Page vide",
    live: "En direct",
    handsOver: (bot: string) => `${bot} te laisse la main.`,
    windowOf: (bot: string, host: string) => (host ? `Fenêtre de ${bot} sur ${host}` : `Fenêtre de ${bot}`),
    inBrowser: "Dans le navigateur",
    browser: "Navigateur",
  },
});

export type BrowserPage = { url: string; title?: string; handoff?: string };

export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** The site's favicon (served by the API), else the browser icon. */
export function SiteIcon({ url }: { url: string }) {
  const host = hostOf(url);
  const src = `/api/integrations/favicon?domain=${encodeURIComponent(host)}`;
  const [failed, setFailed] = useState<string | null>(null);
  if (!host || failed === src) return <BrowserIcon className="size-4 text-muted-foreground" />;
  return <img src={src} alt="" draggable={false} onError={() => setFailed(src)} className="size-4 shrink-0 rounded-sm object-contain" />;
}

/**
 * Opens the conversation's browser pane beside the thread (Conversation.tsx), when there is room for it:
 * the windows in the thread are then one line pointing at it.
 */
export const BrowserPaneOpener = createContext<(() => void) | null>(null);

/** A window in the thread while the browser pane can show it: the site, and a way to the pane. */
function BrowserLink({ url, onOpen }: { url: string; onOpen: () => void }) {
  const t = useT(messages);
  const host = url && url !== "about:blank" ? hostOf(url) : "";
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-2 rounded-xl border bg-card px-3 py-2.5 text-left text-ui transition-colors outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {host ? <SiteIcon url={url} /> : <GlobeIcon className="size-4 shrink-0 text-muted-foreground" />}
      <span className="min-w-0 flex-1 truncate font-medium">{host || t.browser}</span>
      <span className="shrink-0 text-muted-foreground">{t.inBrowser}</span>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

/**
 * The page a bot left open in its browser, in its message: live while it is the conversation's
 * current window (the screen streams), its header alone once another took over. « Afficher » shows it
 * enlarged, « Prendre la main » lets an admin drive it (the browser reaches the server's network, as
 * the API checks). `handoff` + `pending`: the bot asked the person to act in it, and « C'est fait »
 * (in the window and on the enlarged view's banner) tells it, as their next message.
 */
export function BrowserWindow({
  conversationId,
  bot,
  page,
  live,
  pending,
  onDone,
}: {
  conversationId: string;
  bot: { name: string; color: string };
  page: BrowserPage | null;
  live: boolean;
  pending?: boolean;
  onDone?: () => void;
}) {
  const t = useT(messages);
  const { user } = useRouteContext({ from: "/app" });
  const openPane = useContext(BrowserPaneOpener);
  const { frame } = useAgentScreen(conversationId, live && !openPane);
  const [open, setOpen] = useState<null | "show" | "control">(null);
  const url = frame?.url || page?.url || "";
  // about:blank and the like have no site: say what the window shows rather than nothing.
  const host = hostOf(url) || t.blank;
  const handoff = pending ? page?.handoff : undefined;
  const done = () => {
    setOpen(null);
    onDone?.();
  };

  // Beside the thread, the page is in the browser pane (its hand-off too): here, one line to it.
  if (openPane) return <BrowserLink url={page?.url ?? ""} onOpen={openPane} />;

  if (!live || !frame) {
    // Its header alone, without a hairline over nothing: over (another window took over), or the
    // current window whose screen stopped (the browser closed).
    if (!url) return null;
    return (
      <BlockCard>
        <BlockHeader
          divider={false}
          icon={<SiteIcon url={url} />}
          title={host}
          action={live ? <StatusLine tone="neutral">{t.closed}</StatusLine> : <StatusLine tone="success">{t.finished}</StatusLine>}
        />
      </BlockCard>
    );
  }

  return (
    <>
      <BlockCard>
        <BlockHeader
          icon={<SiteIcon url={url} />}
          title={host}
          description={
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-1.5 rounded-full bg-destructive" />
              {t.live}
            </span>
          }
          action={
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setOpen("show")}>
                {t.show}
              </Button>
              {user.role === "admin" && (
                <Button size="sm" onClick={() => setOpen("control")}>
                  {t.takeControl}
                </Button>
              )}
            </div>
          }
        />
        {/* Edge to edge, against the header's line (and the card's bottom without a footer). */}
        <div className={cn("-mt-(--card-spacing)", !handoff && "-mb-(--card-spacing)")}>
          <ScreenView conversationId={conversationId} frame={frame} onEnlarge={() => setOpen("show")} className="rounded-none border-0" />
        </div>
        {handoff && (
          <BlockFooter className="justify-between">
            <span className="min-w-0 text-sm text-muted-foreground">{handoff}</span>
            <Button size="sm" onClick={done}>
              {t.done}
            </Button>
          </BlockFooter>
        )}
      </BlockCard>
      <ScreenDialog
        conversationId={conversationId}
        open={open !== null}
        onOpenChange={(o) => !o && setOpen(null)}
        control={open === "control"}
        title={t.windowOf(bot.name, hostOf(url))}
        banner={
          handoff && (
            <div className="flex items-center gap-2.5 border-b bg-card px-4 py-2.5">
              <AgentOrb color={bot.color} className="size-[18px]" />
              <p className="min-w-0 flex-1 truncate text-sm">
                <span className="font-medium">{t.handsOver(bot.name)}</span> <span className="text-muted-foreground">{handoff}</span>
              </p>
              <Button size="sm" onClick={done}>
                {t.done}
              </Button>
            </div>
          )
        }
      />
    </>
  );
}
