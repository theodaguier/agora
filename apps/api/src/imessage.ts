/**
 * iMessage: colleagues talk to their assistant from Messages, without opening the app.
 *
 * A Mac kept on, with Messages signed in to the organization's Apple ID, runs BlueBubbles Server (the
 * bridge). It calls `/api/imessage/<IMESSAGE_WEBHOOK_SECRET>` with each message it receives, and Agora
 * sends the replies through its REST API (reached over Tailscale). Nothing else runs on the Mac: who
 * someone is, which bot answers and what is said back are all decided here.
 *
 * Someone links their address by sending the code Settings › Mobile app shows them to IMESSAGE_ADDRESS:
 * whoever sends it owns that address, and only the account that asked for the code can see it. From then
 * on their messages go to a direct chat of its own with their assistant (the first bot they can use, as
 * in the simple interface), titled « iMessage » in the app, and every reply posted there goes back to
 * their phone as plain text. One to one only: group chats on the bridge are ignored.
 */
import { timingSafeEqual } from "node:crypto";
import { renderEvent, type ConversationEvent, type DraftView, type ViewAction } from "@agora/core";
import { and, desc, eq, gt, isNotNull, isNull, ne, or } from "drizzle-orm";
import { z } from "zod";
import { appLink, SIGN_IN_LINK_TTL_MS, signAppLinks } from "./app-links";
import { MAX_FILE, storeAttachment } from "./attachments";
import { enqueueTurn, onConversationIdle } from "./bot-runner";
import { accessibleAgentIds } from "./conversations";
import { db, schema } from "./db";
import { env } from "./env";
import { newChain } from "./group";
import { defineMessages, orgLocale, tr, type Locale } from "./i18n";
import { viewImage } from "./imessage-images";
import { actualType, newLinkCode, normalizeHandle, readLinkCode } from "./imessage-text";
import { formAnswer, imessageParts, pickedOptions, questionText, saysNo, saysSkip, saysYes, viewName, type Part } from "./imessage-views";
import { assistantOf } from "./inbox";
import { postMessage, userAuthor } from "./messages";
import type { Choices } from "./onboarding";
import { userLocale } from "./org";
import type { Questions } from "./questions";
import { parseDraft } from "./views";

const { attachment, conversation, conversationAgent, conversationMember, imessageLink, message, setting, user } = schema;

const messages = defineMessages({
  en: {
    linked: (bot: string) => `You're connected: write here and ${bot} answers.`,
    unknown: (address: string) => `This number isn't linked to an account yet. In the app, open Settings › Mobile app › iMessage and send the code shown to ${address}.`,
    badCode: "This code is unknown or has expired. Ask for a new one in Settings › Mobile app › iMessage.",
    noBot: "You don't have access to any bot yet: ask an admin.",
    tooMany: "That's a lot of messages at once: wait a few minutes before the next one.",
    newChat: "New conversation: what can I do for you?",
    more: "More in the app:",
    signIn: "Your link to sign in, valid for 15 minutes. Don't pass it on:",
    retry: "Try again in a few minutes.",
    chatTitle: "iMessage",
  },
  fr: {
    linked: (bot: string) => `C'est connecté : écris ici et ${bot} te répond.`,
    unknown: (address: string) => `Ce numéro n'est lié à aucun compte. Dans l'app, ouvre Paramètres › App mobile › iMessage et envoie le code affiché à ${address}.`,
    badCode: "Ce code est inconnu ou a expiré. Demandes-en un nouveau dans Paramètres › App mobile › iMessage.",
    noBot: "Tu n'as encore accès à aucun bot : demande à un admin.",
    tooMany: "Beaucoup de messages d'un coup : attends quelques minutes avant le suivant.",
    newChat: "Nouvelle conversation : qu'est-ce que je peux faire pour toi ?",
    more: "La suite dans l'app :",
    signIn: "Ton lien pour te connecter, valable 15 minutes. Ne le transfère à personne :",
    retry: "Réessaie dans quelques minutes.",
    chatTitle: "iMessage",
  },
});

/** Long enough to unlock a phone and send it, short enough that a code seen on a screen is soon useless. */
const CODE_TTL_MS = 15 * 60_000;
/** A code an admin passes on (email, chat) waits for the colleague to read it: a week. */
export const SHARED_CODE_TTL_MS = 7 * 24 * 3_600_000;
/** Turns one person can start from iMessage per hour: a loop between two automated senders stops there. */
const MAX_TURNS_PER_HOUR = 30;
/** Codes an unlinked address may try per hour: a code can't be guessed by sending many. */
const MAX_CODE_TRIES_PER_HOUR = 5;
/** An unknown address is told how to link at most this often. */
const UNKNOWN_REPLY_MS = 24 * 3_600_000;
/** Attachments larger than this stay on the phone: the bridge sends them whole, in memory. */
const MAX_INBOUND_FILE = Math.min(MAX_FILE, 50 * 1024 * 1024);

export const imessageEnabled = () => !!(env.IMESSAGE_BRIDGE_URL && env.IMESSAGE_BRIDGE_PASSWORD && env.IMESSAGE_WEBHOOK_SECRET && env.IMESSAGE_ADDRESS);

/** The bridge's call carries the secret in its path: compared in constant time. */
export function bridgeSecretMatches(secret: string) {
  if (!imessageEnabled()) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(env.IMESSAGE_WEBHOOK_SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}

const hash = (code: string) => new Bun.CryptoHasher("sha256").update(code).digest("hex");

/* ---------- Settings: link, state, unlink ---------- */

/** What Settings shows: off, linked (to which address), or not yet. */
export async function imessageState(userId: string) {
  if (!imessageEnabled()) return { available: false as const };
  const [row] = await db.select({ handle: imessageLink.handle, linkedAt: imessageLink.linkedAt }).from(imessageLink).where(eq(imessageLink.userId, userId));
  const linked = row?.handle && row.linkedAt ? { handle: row.handle, linkedAt: row.linkedAt.toISOString() } : null;
  return { available: true as const, address: env.IMESSAGE_ADDRESS, linked };
}

/** A new code to send from the phone; the previous one stops working. Only its hash is kept. */
export async function newImessageCode(userId: string, ttlMs = CODE_TTL_MS) {
  const code = newLinkCode();
  const expiresAt = new Date(Date.now() + ttlMs);
  await db
    .insert(imessageLink)
    .values({ userId, codeHash: hash(code), codeExpiresAt: expiresAt })
    .onConflictDoUpdate({ target: imessageLink.userId, set: { codeHash: hash(code), codeExpiresAt: expiresAt } });
  return { code, address: env.IMESSAGE_ADDRESS, expiresAt: expiresAt.toISOString() };
}

/** Whether `code` is still the person's pending one (an admin emails the code they were just shown). */
export async function isPendingCode(userId: string, code: string) {
  const [row] = await db
    .select({ userId: imessageLink.userId })
    .from(imessageLink)
    .where(and(eq(imessageLink.userId, userId), eq(imessageLink.codeHash, hash(code)), gt(imessageLink.codeExpiresAt, new Date())));
  return !!row;
}

/**
 * The page a colleague opens to link their iPhone (web /imessage): QR code and « Open Messages ».
 * Address and code ride in the fragment, which never reaches a server or its logs.
 */
export const imessageShareLink = (code: string) =>
  `${env.WEB_ORIGIN.replace(/\/$/, "")}/imessage#${new URLSearchParams({ to: env.IMESSAGE_ADDRESS, code })}`;

/** Unlinked: the phone's messages are no longer read, nothing more goes to it. The chat stays in the app. */
export const unlinkImessage = (userId: string) => db.delete(imessageLink).where(eq(imessageLink.userId, userId));

/* ---------- The bridge (BlueBubbles Server) ---------- */

const bridgeUrl = (path: string) => {
  const url = new URL(path, env.IMESSAGE_BRIDGE_URL.replace(/\/?$/, "/"));
  url.searchParams.set("password", env.IMESSAGE_BRIDGE_PASSWORD);
  return url;
};

/**
 * A call to the bridge. Its password travels in the address, which a failed fetch puts in its error:
 * the error is replaced by one that only says what failed, so that nothing logs the password.
 */
async function bridgeFetch(path: string, init: RequestInit & { signal: AbortSignal }) {
  try {
    return await fetch(bridgeUrl(path), init);
  } catch (err) {
    const reason = err instanceof Error ? ((err as { code?: string }).code ?? err.name) : "error";
    throw new Error(`imessage: bridge unreachable (${reason})`);
  }
}

/** Sends a text into a chat the bridge already knows (the one the person wrote from). */
export async function sendImessage(chatGuid: string, text: string) {
  const res = await bridgeFetch("api/v1/message/text", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // AppleScript: works without the bridge's Private API, which needs SIP off on the Mac.
    body: JSON.stringify({ chatGuid, tempGuid: crypto.randomUUID(), message: text, method: "apple-script" }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`imessage: bridge answered ${res.status} to a send`);
}

/** Sends a file into the chat (an image, a video): Messages shows it as a photo or a video, not a link. */
export async function sendImessageFile(chatGuid: string, name: string, mime: string, content: Blob) {
  const form = new FormData();
  form.set("chatGuid", chatGuid);
  form.set("tempGuid", crypto.randomUUID());
  form.set("name", name);
  form.set("method", "apple-script");
  form.set("attachment", new File([content], name, { type: mime }));
  const res = await bridgeFetch("api/v1/message/attachment", { method: "POST", body: form, signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`imessage: bridge answered ${res.status} to a file`);
}

/* ---------- Typing and read receipts (the bridge's Private API) ---------- */

/** How long the answer to « is the Private API on? » is kept. */
const PRIVATE_API_CHECK_MS = 60_000;
/** While the bot works, the « … » is sent again this often, so that the phone doesn't drop it. */
const TYPING_REFRESH_MS = 30_000;
/** A turn that never ends doesn't leave the « … » on forever. */
const TYPING_MAX_MS = 15 * 60_000;

const privateApi = { on: false, checkedAt: 0 };

/**
 * Typing and read receipts need the bridge's Private API (SIP off on the Mac, its helper loaded in
 * Messages). Without it, or with the helper gone after a macOS update, both are skipped and replies
 * still go out through AppleScript.
 */
async function privateApiOn() {
  if (Date.now() - privateApi.checkedAt < PRIVATE_API_CHECK_MS) return privateApi.on;
  privateApi.checkedAt = Date.now();
  try {
    const res = await bridgeFetch("api/v1/server/info", { signal: AbortSignal.timeout(5_000) });
    const info = res.ok ? ((await res.json()) as { data?: { private_api?: boolean; helper_connected?: boolean } }).data : undefined;
    privateApi.on = !!(info?.private_api && info.helper_connected);
  } catch {
    privateApi.on = false;
  }
  return privateApi.on;
}

/** « … » on or off, or the chat marked read. Best effort: the conversation goes on without it. */
async function chatSignal(chatGuid: string, action: "typing" | "read", method: "POST" | "DELETE") {
  try {
    if (!(await privateApiOn())) return;
    const res = await bridgeFetch(`api/v1/chat/${encodeURIComponent(chatGuid)}/${action}`, { method, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) console.error(`imessage: bridge answered ${res.status} to ${action}`);
  } catch (err) {
    console.error("imessage:", action, err instanceof Error ? err.message : err);
  }
}

/** Chats showing « … », by conversation. */
const typing = new Map<string, { chatGuid: string; timer: ReturnType<typeof setInterval>; until: number }>();

/** The bot got the message: « … » on the phone until its reply, or until it stops working. */
function startTyping(conversationId: string, chatGuid: string) {
  const current = typing.get(conversationId);
  if (current?.chatGuid === chatGuid) {
    current.until = Date.now() + TYPING_MAX_MS;
    return;
  }
  if (current) stopTyping(conversationId);
  const entry = {
    chatGuid,
    until: Date.now() + TYPING_MAX_MS,
    timer: setInterval(() => {
      if (Date.now() > entry.until) stopTyping(conversationId);
      else void chatSignal(chatGuid, "typing", "POST");
    }, TYPING_REFRESH_MS),
  };
  typing.set(conversationId, entry);
  void chatSignal(chatGuid, "typing", "POST");
}

function stopTyping(conversationId: string) {
  const entry = typing.get(conversationId);
  if (!entry) return Promise.resolve();
  clearInterval(entry.timer);
  typing.delete(conversationId);
  return chatSignal(entry.chatGuid, "typing", "DELETE");
}

async function downloadAttachment(guid: string) {
  const res = await bridgeFetch(`api/v1/attachment/${encodeURIComponent(guid)}/download`, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`imessage: bridge answered ${res.status} to an attachment`);
  return res.blob();
}

/** A message as the bridge describes it (webhook and query alike), as far as Agora reads it. */
const bridgeMessage = z
  .object({
    guid: z.string(),
    /** Milliseconds since 1970. */
    dateCreated: z.number().nullish(),
    text: z.string().nullish(),
    isFromMe: z.boolean().nullish(),
    handle: z.object({ address: z.string() }).nullish(),
    chats: z.array(z.object({ guid: z.string() })).nullish(),
    // A tapback or an edit points to the message it changes: not something to answer.
    associatedMessageGuid: z.string().nullish(),
    attachments: z
      .array(z.object({ guid: z.string(), mimeType: z.string().nullish(), transferName: z.string().nullish(), totalBytes: z.number().nullish() }))
      .nullish(),
  })
  .passthrough();

/** What a BlueBubbles « new-message » webhook carries. */
const bridgeEvent = z.object({ type: z.string(), data: bridgeMessage });

/** Message guids already handled: the bridge may call twice for one message. */
const seen = new Set<string>();
const remember = (guid: string) => {
  if (seen.has(guid)) return false;
  seen.add(guid);
  if (seen.size > 1000) seen.delete(seen.values().next().value!);
  return true;
};

/** Times per key over the last hour (code tries per address, turns per person). */
const windows = new Map<string, number[]>();
function take(key: string, max: number) {
  const now = Date.now();
  const times = (windows.get(key) ?? []).filter((t) => now - t < 3_600_000);
  windows.set(key, times);
  if (times.length >= max) return false;
  times.push(now);
  return true;
}
const toldUnknown = new Map<string, number>();

/** One call from the bridge. Answered at once; the work goes on after. */
export function receiveBridgeEvent(body: unknown) {
  const parsed = bridgeEvent.safeParse(body);
  if (!parsed.success || parsed.data.type !== "new-message") return;
  void handleMessage(parsed.data.data).catch((err) => console.error("imessage: inbound", err instanceof Error ? err.message : err));
}

/** How often the bridge is asked for new messages. */
const POLL_MS = 5_000;
/** Date of the last message read from the bridge (`setting` row). */
const CURSOR_KEY = "imessage-cursor";

const saveCursor = (at: number) =>
  db
    .insert(setting)
    .values({ key: CURSOR_KEY, value: String(at) })
    .onConflictDoUpdate({ target: setting.key, set: { value: String(at) } });

/**
 * The webhook comes from the bridge's listener on Messages' database, which on a Mac nobody uses
 * fires late or not at all although the message is there. So Agora also asks the bridge, every few
 * seconds, for what arrived since the last message it read; one the webhook already brought is
 * skipped (`seen`). The cursor is kept in the database: a restart neither misses nor replays, and
 * the first run starts from now.
 */
export function startImessagePolling() {
  if (!imessageEnabled()) return;
  // A turn can end without a reply (a bot that chose to stay silent): the « … » stops all the same.
  onConversationIdle((conversationId) => void stopTyping(conversationId));
  let busy = false;
  setInterval(() => {
    if (busy) return;
    busy = true;
    pollBridge()
      .catch((err) => console.error("imessage: poll", err instanceof Error ? err.message : err))
      .finally(() => (busy = false));
  }, POLL_MS);
}

async function pollBridge() {
  const [row] = await db.select({ value: setting.value }).from(setting).where(eq(setting.key, CURSOR_KEY));
  const start = row ? Number(row.value) : Date.now();
  if (!row) await saveCursor(start);
  const res = await bridgeFetch("api/v1/message/query", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ limit: 100, sort: "ASC", after: start, with: ["chat", "handle", "attachment"] }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`imessage: bridge answered ${res.status} to a query`);
  const list = z.array(bridgeMessage).safeParse(((await res.json()) as { data?: unknown }).data);
  if (!list.success) throw new Error("imessage: unexpected query answer");
  let last = start;
  for (const m of list.data) {
    last = Math.max(last, m.dateCreated ?? last);
    await handleMessage(m).catch((err) => console.error("imessage: inbound", err instanceof Error ? err.message : err));
  }
  if (last > start) await saveCursor(last);
}

type Incoming = z.infer<typeof bridgeMessage>;

async function handleMessage(m: Incoming) {
  // What this Mac sends (the replies) comes back as events too.
  if (m.isFromMe || m.associatedMessageGuid || !m.handle?.address) return;
  const chatGuid = m.chats?.[0]?.guid;
  // « iMessage;+;chat… » is a group chat: one to one only.
  if (!chatGuid || chatGuid.includes(";+;")) return;
  if (!remember(m.guid)) return;
  const handle = normalizeHandle(m.handle.address);
  const text = (m.text ?? "").replace(/￼/g, "").trim();

  const [link] = await db
    .select({ link: imessageLink, user })
    .from(imessageLink)
    .innerJoin(user, eq(user.id, imessageLink.userId))
    .where(and(eq(imessageLink.handle, handle), isNotNull(imessageLink.linkedAt)));
  if (!link) return linkOrExplain(handle, chatGuid, text);
  if (link.user.banned) return;
  void chatSignal(chatGuid, "read", "POST");
  const locale = await userLocale(link.user.locale);
  const t = tr(messages, locale);
  if (link.link.chatGuid !== chatGuid) await db.update(imessageLink).set({ chatGuid }).where(eq(imessageLink.userId, link.user.id));
  if (!take(`turn:${link.user.id}`, MAX_TURNS_PER_HOUR)) return sendImessage(chatGuid, t.tooMany);

  const fresh = text.toLowerCase() === "/new";
  const target = await chatOf(link.user.id, link.link, t.chatTitle, fresh);
  if (!target) return sendImessage(chatGuid, t.noBot);
  if (fresh) return sendImessage(chatGuid, t.newChat);

  const files = [];
  for (const a of m.attachments ?? []) {
    if ((a.totalBytes ?? 0) > MAX_INBOUND_FILE) continue;
    try {
      const blob = await downloadAttachment(a.guid);
      if (blob.size > MAX_INBOUND_FILE) continue;
      const said = { name: a.transferName || "piece-jointe", mime: a.mimeType || blob.type || "application/octet-stream" };
      const { name, mime } = actualType(new Uint8Array(await blob.slice(0, 16).arrayBuffer()), said.name, said.mime);
      const row = await storeAttachment(target.conversationId, target.bot.hermesProfile, name, mime, blob);
      files.push({ id: row.id, name: row.name, mime: row.mime, size: row.size });
    } catch (err) {
      console.error("imessage: attachment", err);
    }
  }
  if (!text && !files.length) return;

  // An answer to what the bot waits for: a draft, a choice, a form's question.
  const answer = text && !files.length ? await answerWaiting(target.conversationId, text, locale) : null;
  if (answer && "next" in answer) return sendImessage(chatGuid, answer.next);

  const msg = await postMessage(
    {
      id: crypto.randomUUID(),
      conversationId: target.conversationId,
      kind: "user",
      authorUserId: link.user.id,
      text: answer?.text ?? text,
      data: { via: "imessage", ...(files.length && { attachments: files }), ...(answer?.viewAction && { viewAction: answer.viewAction }) },
    },
    userAuthor(link.user),
  );
  // Written from the phone: nothing unread in the app.
  await db
    .update(conversationMember)
    .set({ lastReadAt: new Date() })
    .where(and(eq(conversationMember.conversationId, target.conversationId), eq(conversationMember.userId, link.user.id)));
  enqueueTurn({ conversationId: target.conversationId, agentId: target.bot.id, triggerId: msg.id, requestedBy: link.user.id, chain: newChain() });
  startTyping(target.conversationId, chatGuid);
}

/* ---------- Answers: what the bot waits for ---------- */

/** A form being answered from the phone, question by question (`setting` row per chat). */
const formKey = (conversationId: string) => `imessage-form:${conversationId}`;
const formState = z.object({ messageId: z.string(), answers: z.array(z.array(z.string())) });

async function readForm(conversationId: string) {
  const [row] = await db.select({ value: setting.value }).from(setting).where(eq(setting.key, formKey(conversationId)));
  try {
    const parsed = formState.safeParse(row ? JSON.parse(row.value) : null);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const saveForm = (conversationId: string, state: z.infer<typeof formState>) =>
  db
    .insert(setting)
    .values({ key: formKey(conversationId), value: JSON.stringify(state) })
    .onConflictDoUpdate({ target: setting.key, set: { value: JSON.stringify(state) } });

const clearForm = (conversationId: string) => db.delete(setting).where(eq(setting.key, formKey(conversationId)));

type Answer = { text: string; viewAction?: ViewAction } | { next: string };

/**
 * The bot's last message waits for an answer, and this reply gives it, as the app's buttons would:
 * « oui » confirms a draft (« non » drops it, anything else asks for a change), a number picks an
 * option, and a form is asked one question at a time, its answers going back together. Null: an
 * ordinary message.
 */
async function answerWaiting(conversationId: string, text: string, locale: Locale): Promise<Answer | null> {
  const [last] = await db
    .select({ id: message.id, kind: message.kind, data: message.data })
    .from(message)
    .where(and(eq(message.conversationId, conversationId), ne(message.kind, "event")))
    .orderBy(desc(message.createdAt))
    .limit(1);
  if (last?.kind !== "bot" || !last.data) return null;
  const data = last.data as { views?: { kind: string }[]; choices?: Choices; questions?: Questions };

  const index = (data.views ?? []).findLastIndex((v) => v.kind === "draft");
  if (index >= 0) {
    const view = data.views![index] as DraftView;
    const action = saysYes(text) ? "confirm" : saysNo(text) ? "cancel" : "revise";
    const values = action === "cancel" ? undefined : parseDraft(view.type, view.draft);
    if (values === null) return null;
    return { text, viewAction: { messageId: last.id, index, action, type: view.type, ...(values && { draft: values }), ...(action === "revise" && { note: text }) } };
  }
  if (data.choices) {
    const picked = pickedOptions(text, data.choices.options, false);
    return picked ? { text: picked[0]! } : null;
  }
  if (data.questions?.questions.length) {
    const form = data.questions;
    const state = await readForm(conversationId);
    const answers = state?.messageId === last.id ? state.answers : [];
    const q = form.questions[answers.length];
    if (!q) return null;
    // A number picks options; anything else is the person's own answer, as the form's « other ».
    answers.push(!q.required && saysSkip(text) ? [] : q.type === "text" ? [text] : (pickedOptions(text, q.options, q.type === "multi") ?? [text]));
    if (answers.length < form.questions.length) {
      await saveForm(conversationId, { messageId: last.id, answers });
      return { next: questionText(form, answers.length, locale) };
    }
    await clearForm(conversationId);
    return { text: formAnswer(form, answers) || text };
  }
  return null;
}

/** An address not linked yet: a code links it, anything else gets told how (once a day). */
async function linkOrExplain(handle: string, chatGuid: string, text: string) {
  const code = readLinkCode(text);
  const t = tr(messages, await orgLocale());
  if (!code) {
    const last = toldUnknown.get(handle) ?? 0;
    if (Date.now() - last < UNKNOWN_REPLY_MS) return;
    toldUnknown.set(handle, Date.now());
    return sendImessage(chatGuid, t.unknown(env.IMESSAGE_ADDRESS));
  }
  if (!take(`code:${handle}`, MAX_CODE_TRIES_PER_HOUR)) return;
  const [pending] = await db
    .select({ link: imessageLink, user })
    .from(imessageLink)
    .innerJoin(user, eq(user.id, imessageLink.userId))
    .where(and(eq(imessageLink.codeHash, hash(code)), gt(imessageLink.codeExpiresAt, new Date())));
  if (!pending || pending.user.banned) return sendImessage(chatGuid, t.badCode);
  const tu = tr(messages, await userLocale(pending.user.locale));
  await db.transaction(async (tx) => {
    // The address moves to whoever proves it last (a phone handed over to a colleague).
    await tx.update(imessageLink).set({ handle: null, linkedAt: null, chatGuid: null }).where(eq(imessageLink.handle, handle));
    await tx
      .update(imessageLink)
      .set({ handle, chatGuid, linkedAt: new Date(), codeHash: null, codeExpiresAt: null })
      .where(eq(imessageLink.userId, pending.user.id));
  });
  const target = await chatOf(pending.user.id, pending.link, tu.chatTitle);
  await sendImessage(chatGuid, target ? tu.linked(target.bot.name) : tu.noBot);
}

type LinkRow = typeof imessageLink.$inferSelect;

/**
 * The chat iMessage writes into: the one already used while its bot is still theirs, otherwise a new
 * one with their assistant (`fresh`: always a new one, « /new »). A new chat with the same bot keeps
 * the model picked in the previous one (Claude Code, say). Null: no bot to talk to.
 */
async function chatOf(userId: string, previous: LinkRow | null, title: string, fresh = false) {
  const keep =
    previous?.conversationId && previous.agentId && (await accessibleAgentIds(userId)).has(previous.agentId)
      ? await db.select({ agent: schema.agent }).from(schema.agent).where(eq(schema.agent.id, previous.agentId))
      : [];
  if (keep[0] && previous?.conversationId && !fresh) return { conversationId: previous.conversationId, bot: keep[0].agent };
  const bot = keep[0]?.agent ?? (await assistantOf(userId));
  if (!bot) return null;
  const [carry] = previous?.conversationId
    ? await db
        .select({ model: conversationAgent.model, effort: conversationAgent.effort, fast: conversationAgent.fast })
        .from(conversationAgent)
        .where(and(eq(conversationAgent.conversationId, previous.conversationId), eq(conversationAgent.agentId, bot.id)))
    : [];
  const conversationId = crypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(conversation).values({ id: conversationId, kind: "direct", title, createdBy: userId });
    await tx.insert(conversationMember).values({ conversationId, userId });
    await tx.insert(conversationAgent).values({ conversationId, agentId: bot.id, addedBy: userId, ...carry });
    await tx.update(imessageLink).set({ conversationId, agentId: bot.id }).where(eq(imessageLink.userId, userId));
  });
  return { conversationId, bot };
}

/* ---------- Sign-in link ---------- */

/** True when this conversation is the person's own iMessage chat: what is sent there reaches their verified phone. */
export async function isImessageChat(conversationId: string, userId: string) {
  if (!imessageEnabled()) return false;
  const [row] = await db
    .select({ userId: imessageLink.userId })
    .from(imessageLink)
    .where(and(eq(imessageLink.userId, userId), eq(imessageLink.conversationId, conversationId), isNotNull(imessageLink.linkedAt)));
  return !!row;
}

/** Given to the bot in someone's iMessage chat: it asks for the link, the relay makes it and sends it (the bot never sees it). */
export const IMESSAGE_SIGN_IN_PROMPT = [
  "# Sign-in link",
  "This person writes from iMessage. When they ask for a link or a QR code to sign in to the app (on their computer, in their phone's browser), end your reply with this block: Agora sends them a sign-in link valid for 15 minutes, to their phone only.",
  "```sign-in",
  "{}",
  "```",
  "Say in one short sentence that the link follows; never write a link yourself. A QR code isn't needed: Messages on their Mac shows the same link.",
].join("\n");

/* ---------- Replies ---------- */

type Posted = { id: string; conversationId: string; kind: string; text: string; authorAgentId?: string | null; data?: unknown };

/** Events that end a turn without a reply: without them the phone would only get silence. */
const TURN_FAILURES = new Set<ConversationEvent["type"]>(["bot.failed", "bot.interrupted", "bot.noAllowedModel"]);

const turnFailure = (m: Posted) => {
  if (m.kind !== "event") return null;
  const event = (m.data as { event?: ConversationEvent } | null)?.event;
  return event && TURN_FAILURES.has(event.type) ? event : null;
};

/**
 * A bot's message in a chat linked to iMessage goes to the phone too (messages.ts calls this for every
 * message posted), and so does a turn that failed. True when it was sent: the app's own notification is
 * then left out.
 */
export async function relayToImessage(m: Posted) {
  const failure = turnFailure(m);
  if (!imessageEnabled() || !(failure || (m.kind === "bot" && m.authorAgentId))) return false;
  const [row] = await db
    .select({ chatGuid: imessageLink.chatGuid, userId: imessageLink.userId, locale: user.locale })
    .from(imessageLink)
    .innerJoin(user, eq(user.id, imessageLink.userId))
    .where(and(eq(imessageLink.conversationId, m.conversationId), isNotNull(imessageLink.linkedAt), or(isNull(user.banned), eq(user.banned, false))));
  if (!row?.chatGuid) return false;
  const locale: Locale = await userLocale(row.locale);
  const t = tr(messages, locale);
  // Safari on the phone has no Agora session: the app's links are signed for them (app-links.ts).
  const toApp = (path: string) => appLink(row.userId, path);
  const link = toApp(`/c/${m.conversationId}`);
  const parts: Part[] = failure
    ? // The other two already say what to do.
      [{ kind: "text", text: renderEvent(failure, locale) + (failure.type === "bot.failed" ? ` ${t.retry}` : "") }]
    : imessageParts(signAppLinks(m.text, m.conversationId, toApp), m.data as Record<string, unknown> | null, { link, more: t.more, locale });
  // ```sign-in```: a link that signs them in, made here, so the bot never has it.
  if (!failure && (m.data as { signIn?: boolean } | null)?.signIn) parts.push({ kind: "text", text: `${t.signIn} ${appLink(row.userId, "/", SIGN_IN_LINK_TTL_MS)}` });
  if (!parts.length) return false;
  await stopTyping(m.conversationId);
  let missed = false;
  for (const part of parts) {
    try {
      await sendPart(row.chatGuid, m.conversationId, part, locale);
    } catch (err) {
      // One bubble that doesn't go doesn't hold back the others; the app has it all.
      console.error("imessage: relay", part.kind, err instanceof Error ? err.message : err);
      missed = true;
    }
  }
  if (missed && !parts.some((p) => p.kind === "text" && p.text.endsWith(link))) await sendImessage(row.chatGuid, `${t.more} ${link}`).catch(() => {});
  return true;
}

async function sendPart(chatGuid: string, conversationId: string, part: Part, locale: Locale) {
  if (part.kind === "text") return sendImessage(chatGuid, part.text);
  if (part.kind === "image") {
    const png = await viewImage(part.view, locale);
    if (!png) throw new Error("imessage: view not drawn");
    return sendImessageFile(chatGuid, `${viewName(part.view)}.png`, "image/png", new Blob([new Uint8Array(png)], { type: "image/png" }));
  }
  const [file] = await db
    .select({ path: attachment.path, name: attachment.name, mime: attachment.mime })
    .from(attachment)
    .where(and(eq(attachment.id, part.id), eq(attachment.conversationId, conversationId)));
  if (!file) throw new Error("imessage: file gone");
  return sendImessageFile(chatGuid, file.name, file.mime, Bun.file(file.path));
}

