/**
 * Agora's own OAuth apps, for MCP providers that refuse dynamic client registration
 * (Dropbox only lets "trusted partners" register, 403 for everyone else).
 *
 * One app per provider serves every Agora instance, so the admin never creates one:
 * - it's a public PKCE client: only its client_id ships, there is no secret to keep;
 * - the provider knows a single redirect address, the relay below, run by e-do. Each instance
 *   wraps its own callback into the OAuth `state`; the relay unwraps it and sends the browser
 *   back to that instance with the provider's original state, which Hermes then checks.
 */

import { Hono } from "hono";
import { env } from "./env";

/** Public client: never a secret. `params`: extra authorization parameters the provider needs. */
export type BuiltinOAuthClient = { client_id: string; client_secret?: undefined; scope?: string; params?: Record<string, string> };

/** By MCP server host. Add a provider: create its app once, redirect address = RELAY_CALLBACK. */
const BUILTIN: Record<string, BuiltinOAuthClient> = {
  // App « Agora » on the e-do Dropbox account. Scopes = mcp.dropbox.com's resource metadata, all enabled on the app.
  "mcp.dropbox.com": {
    client_id: "enln86eh58zhlwf",
    scope: [
      "account_info.read",
      "files.metadata.read",
      "files.metadata.write",
      "files.content.read",
      "files.content.write",
      "sharing.read",
      "sharing.write",
      "file_requests.read",
      "file_requests.write",
    ].join(" "),
    // Without it Dropbox gives a 4-hour token and no refresh token: the connector would drop by itself.
    params: { token_access_type: "offline" },
  },
};

/** The provider-facing redirect address of every built-in client (hermes.e-do.studio runs the relay). */
export const RELAY_CALLBACK = env.OAUTH_RELAY_URL || "https://hermes.e-do.studio/api/oauth-relay/callback";

export function builtinOAuthClient(url: string | null | undefined, clients: Record<string, BuiltinOAuthClient> = BUILTIN) {
  if (!url) return undefined;
  try {
    return clients[new URL(url).host.toLowerCase()];
  } catch {
    return undefined;
  }
}

const PREFIX = "agora1.";
const NAME = /^[a-z0-9][a-z0-9_-]{0,59}$/;

type Wrapped = { o: string; n: string; s: string };

/** The instance's callback (origin + server name) and the provider's state, as one state. */
export function wrapState(origin: string, name: string, state: string) {
  const wrapped: Wrapped = { o: origin.replace(/\/$/, ""), n: name, s: state };
  return PREFIX + Buffer.from(JSON.stringify(wrapped)).toString("base64url");
}

/** Where the relay sends the browser, or null for anything it didn't wrap. */
export function unwrapState(state: string | null | undefined): Wrapped | null {
  if (!state?.startsWith(PREFIX)) return null;
  try {
    const w = JSON.parse(Buffer.from(state.slice(PREFIX.length), "base64url").toString()) as Partial<Wrapped>;
    if (typeof w.o !== "string" || typeof w.n !== "string" || typeof w.s !== "string" || !NAME.test(w.n)) return null;
    const origin = new URL(w.o);
    // An instance's own origin, nothing more: https, or a local dev server.
    const local = origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname);
    if ((origin.protocol !== "https:" && !local) || origin.origin !== w.o) return null;
    return { o: w.o, n: w.n, s: w.s };
  } catch {
    return null;
  }
}

/**
 * Authorization URL from Hermes, sent through the relay: its state now also says which
 * instance to come back to. Untouched when it doesn't use the relay's address.
 */
export function viaRelay(authorizationUrl: string, name: string, origin = env.WEB_ORIGIN, client?: BuiltinOAuthClient) {
  const url = new URL(authorizationUrl);
  const state = url.searchParams.get("state");
  if (url.searchParams.get("redirect_uri") !== RELAY_CALLBACK || !state) return authorizationUrl;
  url.searchParams.set("state", wrapState(origin, name, state));
  for (const [key, value] of Object.entries(client?.params ?? {})) url.searchParams.set(key, value);
  return url.toString();
}

/** The relay (public): back to the instance's /api/mcp-oauth/callback/:name, original state restored. */
export const oauthRelay = new Hono().get("/callback", (c) => {
  const query = new URL(c.req.url).searchParams;
  const target = unwrapState(query.get("state"));
  // Only a provider's answer: a code or an error, never a bare redirect.
  if (!target || !(query.get("code") || query.get("error"))) return c.text("Invalid OAuth callback.", 400);
  query.set("state", target.s);
  return c.redirect(`${target.o}/api/mcp-oauth/callback/${encodeURIComponent(target.n)}?${query}`, 302);
});
