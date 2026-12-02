/**
 * Signed links to the app, for someone reading Agora outside it (iMessage). Safari on their phone has no
 * Agora session: a plain link to /c/<id> lands on the sign-in page. This one says who it is for, where it
 * goes and until when, signed with the server's secret. The web page /o/<token> opens the session at once
 * with a POST from its script, never on a plain GET: a crawler or link preview reading the HTML signs nobody in.
 *
 * What proves it's them is the iMessage address they linked: unlinking it voids every link sent to it,
 * and a link only opens a conversation they are still a member of.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, isNotNull } from "drizzle-orm";
import { db, schema } from "./db";
import { env } from "./env";

/** A link read the next morning still works; one found in the thread a week later asks to sign in. */
export const APP_LINK_TTL_MS = 24 * 3_600_000;
/** A sign-in link someone asked for is used right away: it soon stops working if it lingers in the thread. */
export const SIGN_IN_LINK_TTL_MS = 15 * 60_000;

export type AppLink = { userId: string; path: string; expiresAt: number };

/** Where a link may lead: the home page (a sign-in link), a conversation or its browser screen. Nothing else, so it can't redirect elsewhere. */
const PATH = /^\/(?:c\/[\w-]+(?:\/screen)?)?$/;

const key = () => createHmac("sha256", env.BETTER_AUTH_SECRET).update("agora:app-link").digest();
const sign = (payload: string) => createHmac("sha256", key()).update(payload).digest("base64url");

export function appLinkToken(userId: string, path: string, now = Date.now(), ttl = APP_LINK_TTL_MS) {
  if (!PATH.test(path)) throw new Error(`app link: unexpected path ${path}`);
  const payload = Buffer.from(JSON.stringify({ u: userId, p: path, e: Math.ceil((now + ttl) / 1000) })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/** The link a token carries, when its signature holds and it hasn't expired. */
export function readAppLinkToken(token: string, now = Date.now()): AppLink | null {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const { u, p, e } = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (typeof u !== "string" || typeof p !== "string" || !PATH.test(p) || typeof e !== "number" || e * 1000 <= now) return null;
    return { userId: u, path: p, expiresAt: e * 1000 };
  } catch {
    return null;
  }
}

export const appLink = (userId: string, path: string, ttl = APP_LINK_TTL_MS) =>
  `${env.WEB_ORIGIN.replace(/\/$/, "")}/o/${appLinkToken(userId, path, Date.now(), ttl)}`;

/**
 * The text with its links to this conversation (the bot gives the browser screen's) signed for the person
 * it goes to.
 */
export function signAppLinks(text: string, conversationId: string, toApp: (path: string) => string, origin = env.WEB_ORIGIN) {
  const base = origin.replace(/\/$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const id = conversationId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`${base}(/c/${id}(?:/screen)?)(?![\\w/-])`, "g"), (_, path: string) => toApp(path));
}

/** Still theirs to open: the iMessage address it was sent to is linked, and they are in the conversation (if it leads to one). */
export async function appLinkAllowed(link: AppLink) {
  const conversationId = link.path.split("/")[2];
  const [linked] = await db
    .select({ userId: schema.imessageLink.userId })
    .from(schema.imessageLink)
    .where(and(eq(schema.imessageLink.userId, link.userId), isNotNull(schema.imessageLink.linkedAt)));
  if (!linked) return false;
  if (!conversationId) return true;
  const [member] = await db
    .select({ userId: schema.conversationMember.userId })
    .from(schema.conversationMember)
    .where(and(eq(schema.conversationMember.conversationId, conversationId), eq(schema.conversationMember.userId, link.userId)));
  return !!member;
}
