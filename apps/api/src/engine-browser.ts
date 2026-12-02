import { randomBytes } from "node:crypto";
import { Hono, type Context } from "hono";
import { env } from "./env";
import { deniedToolsets } from "./sandbox";
import { conversationBrowser, keepBrowser } from "./screen";

/**
 * The web browser of a bot on an engine other than Hermes (Claude Code, Codex), as Hermes's `browser`
 * toolset gives one to its own: the conversation's Chromium (screen.ts `conversationBrowser`), the one its
 * members watch live on its screen and can drive themselves, so a page the bot opens is in front of them
 * and a site they sign into stays signed in for the bot.
 *
 * The engine gets it as a local MCP server, Playwright MCP, connected over CDP. Its endpoint is an
 * address of this API, valid for the run only: Chromium only starts when the bot first uses a browser
 * tool (Playwright asks the address for the browser's socket then), not at every turn.
 *
 * Same switch as Hermes's: a profile denying the `browser` toolset (Admin › Agent › Tools) gets none.
 */

/** Its name among the run's MCP servers: tools `mcp__browser__*` (Claude Code), `browser.*` (Codex). */
export const BROWSER_SERVER = "browser";
/** Playwright MCP, pinned: installed in the API image (api-runtime.Dockerfile), downloaded by npx elsewhere. */
export const PLAYWRIGHT_MCP_VERSION = "0.0.86";

export type EngineBrowser = { command: string; args: string[] };

/** Runs allowed to start the browser of a conversation: token → conversation. */
const grants = new Map<string, string>();

const cdpUrl = (token: string) => `http://127.0.0.1:${env.PORT}/api/internal/browser/${token}`;

/** The command that serves Playwright MCP on this machine. */
const playwrightMcp = () => {
  const bin = Bun.which("playwright-mcp");
  return bin ? [bin] : ["npx", "-y", `@playwright/mcp@${PLAYWRIGHT_MCP_VERSION}`];
};

/**
 * The browser of a run of the bot (`profile`) in a conversation, until `dispose`; none when its profile
 * denies the browser toolset.
 */
export async function engineBrowser(profile: string, conversationId: string): Promise<{ server: EngineBrowser | null; dispose: () => void }> {
  const denied = await deniedToolsets(profile).catch((err) => (console.error("engine browser: toolsets", err), new Set(["browser"])));
  if (denied.has("browser")) return { server: null, dispose: () => {} };
  const token = randomBytes(32).toString("hex");
  grants.set(token, conversationId);
  const [command, ...args] = playwrightMcp();
  return {
    server: {
      command: command!,
      // Screenshots and saved files stay out of the workspace the engine reads its attachments from.
      args: [...args, "--cdp-endpoint", cdpUrl(token), "--output-dir", `${process.env.TMPDIR ?? "/tmp"}/agora-browser-output`],
    },
    dispose: () => void grants.delete(token),
  };
}

/** Playwright's discovery of the browser (`<endpoint>/json/version/`): starts it, then hands over its own answer and socket. */
const discover = async (c: Context) => {
  const conversationId = grants.get(c.req.param("token") ?? "");
  // Only the engines on this machine: nothing that came through the proxy, and a live run.
  if (c.req.header("x-forwarded-for") || !conversationId) return c.json({ error: "forbidden" }, 403);
  const endpoint = await conversationBrowser(conversationId).catch((err) => (console.error("engine browser: start", err), null));
  if (!endpoint) return c.json({ error: "no_browser" }, 503);
  keepBrowser(conversationId);
  const version = await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(5_000) }).then((r) => (r.ok ? r.json() : null), () => null);
  return version ? c.json(version) : c.json({ error: "no_browser" }, 503);
};
export const internalBrowser = new Hono().get("/:token/json/version", discover).get("/:token/json/version/", discover);

/** One of its tools as Hermes names its own (`browser_navigate`): `mcp__browser__browser_navigate` (Claude Code), `browser.browser_navigate` (Codex). */
export const browserToolName = (name: string) => name.replace(new RegExp(`^(?:mcp__${BROWSER_SERVER}__|${BROWSER_SERVER}\\.)(?=browser_)`), "");

/** What the bot is told about its browser, on every engine (Hermes's own browser tools included). */
export function browserPrompt(engine: "hermes" | "claude-code" | "codex", conversationId: string) {
  const tools =
    engine === "codex" ? `the tools of the \`${BROWSER_SERVER}\` MCP server` : engine === "claude-code" ? `the \`mcp__${BROWSER_SERVER}__*\` tools` : "your `browser_*` tools";
  const screen = `${env.WEB_ORIGIN}/c/${conversationId}/screen`;
  return [
    "# Your web browser",
    `You have a real web browser: ${tools}. It is this conversation's own Chromium: the page you leave open shows as a live window in your message, and the conversation's members can watch it and take control of it themselves.`,
    "- It stays open between your messages, on the last page, with its cookies: a site someone signed into stays signed in.",
    "- Use it whenever a task needs a website rather than saying you can't: reading a page that needs JavaScript, filling in a form, checking an account. `browser_snapshot` gives you the page's content.",
    "- Signing in: with the vault tools, get the login through them and fill the form yourself. No stored login: ask for it on the card at once (the person types it there, it is kept in their vault), even before the site's page loads. Never ask for a password in the conversation.",
    "- A site that refuses the browser (error 403 or 429, a blank page with a « Reload » button): try once more, then say so in one sentence and stop. Don't try other pages of it.",
    "- Asked to sign in somewhere, sign in: don't offer other routes instead (an official API, a connector, waiting a few hours) unless the person asks for them.",
    "- When the person must act in the browser themselves (sign in without a stored login, a captcha, a code sent to their phone), leave the page open on that step, end your reply with this block and stop:",
    "```browser",
    '{"handoff": "<what they have to do, one short sentence in their language>"}',
    "```",
    "  They act in the window and press « C'est fait »: their next message says so, then you carry on from the page as they left it.",
    `- Someone writing from iMessage does not see the window: give them the screen's link, ${screen}.`,
  ].join("\n");
}
