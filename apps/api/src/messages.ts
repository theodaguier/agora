import { unlink } from "node:fs/promises";
import { and, desc, eq, getTableColumns, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { renderEvent, type ConversationEvent } from "@agora/core";
import { publishToConversation, publishToUser } from "./events";
import { orgLocale } from "./i18n";
import { notifyMessage, quietly } from "./inbox";
import { pushDirectMessage } from "./push";
import { relayToImessage } from "./imessage";

const { agent, attachment, message, notification, user } = schema;

type MessageRow = typeof message.$inferSelect;
type AgentRow = typeof agent.$inferSelect;

export type Author =
  | { kind: "user"; id: string; name: string; image: string | null }
  | { kind: "agent"; id: string; name: string; avatar: { shape: AgentRow["avatarShape"]; color: string } }
  | null;

export const userAuthor = (u: { id: string; name: string; image?: string | null }): Author => ({
  kind: "user",
  id: u.id,
  name: u.name,
  image: u.image ?? null,
});

export const agentAuthor = (a: AgentRow): Author => ({
  kind: "agent",
  id: a.id,
  name: a.name,
  avatar: { shape: a.avatarShape, color: a.avatarColor },
});

export const toDto = (m: MessageRow, author: Author, createdAt = m.createdAt.toISOString()) => ({
  id: m.id,
  kind: m.kind,
  text: m.text,
  data: m.data,
  createdAt,
  author,
});

export type MessageDto = ReturnType<typeof toDto>;

// A JS Date truncates microseconds: REST and SSE must carry the same ordering precision.
const preciseTimestamp = sql<string>`to_char(${message.createdAt}, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const authorColumns = {
  message,
  timestamp: preciseTimestamp,
  userName: user.name,
  userImage: user.image,
  agent,
};

function withAuthor(r: { message: MessageRow; timestamp: string; userName: string | null; userImage: string | null; agent: AgentRow | null }) {
  const m = r.message;
  if (m.authorUserId && r.userName) return toDto(m, userAuthor({ id: m.authorUserId, name: r.userName, image: r.userImage }), r.timestamp);
  if (m.authorAgentId && r.agent) return toDto(m, agentAuthor(r.agent), r.timestamp);
  return toDto(m, null, r.timestamp);
}

/** The latest messages of a conversation, oldest to newest, with their authors. */
export async function listMessages(conversationId: string, limit = 500) {
  const rows = await db
    .select(authorColumns)
    .from(message)
    .leftJoin(user, eq(user.id, message.authorUserId))
    .leftJoin(agent, eq(agent.id, message.authorAgentId))
    .where(eq(message.conversationId, conversationId))
    .orderBy(desc(message.createdAt), desc(message.id))
    .limit(limit);
  return rows.reverse().map(withAuthor);
}

/**
 * What a group bot hasn't seen yet: messages after its `seenUntil`, up to and
 * including the triggering message. Bounds are compared in SQL: Postgres keeps
 * microseconds, which a JS Date would truncate.
 */
export async function unseenMessages(conversationId: string, agentId: string, triggerId: string, limit = 50) {
  const until = sql`(select ${message.createdAt} from ${message} where ${message.id} = ${triggerId})`;
  const after = sql`coalesce((select ${schema.conversationAgent.seenUntil} from ${schema.conversationAgent} where ${schema.conversationAgent.conversationId} = ${conversationId} and ${schema.conversationAgent.agentId} = ${agentId}), '-infinity'::timestamp)`;
  const rows = await db
    .select(authorColumns)
    .from(message)
    .leftJoin(user, eq(user.id, message.authorUserId))
    .leftJoin(agent, eq(agent.id, message.authorAgentId))
    .where(and(eq(message.conversationId, conversationId), sql`${message.createdAt} <= ${until}`, sql`${message.createdAt} > ${after}`))
    .orderBy(desc(message.createdAt), desc(message.id))
    .limit(limit);
  return rows.reverse().map(withAuthor);
}

/** One message of a conversation, with its author. */
export async function getMessage(conversationId: string, id: string) {
  const [row] = await db
    .select(authorColumns)
    .from(message)
    .leftJoin(user, eq(user.id, message.authorUserId))
    .leftJoin(agent, eq(agent.id, message.authorAgentId))
    .where(and(eq(message.conversationId, conversationId), eq(message.id, id)));
  return row ? withAuthor(row) : null;
}

/** Several messages of a conversation, with their authors, oldest to newest. */
export async function getMessages(conversationId: string, ids: string[]) {
  if (!ids.length) return [];
  const rows = await db
    .select(authorColumns)
    .from(message)
    .leftJoin(user, eq(user.id, message.authorUserId))
    .leftJoin(agent, eq(agent.id, message.authorAgentId))
    .where(and(eq(message.conversationId, conversationId), inArray(message.id, ids)))
    .orderBy(message.createdAt, message.id);
  return rows.map(withAuthor);
}

/** Saves a message and pushes it to the conversation's members. */
export async function postMessage(values: typeof message.$inferInsert, author: Author) {
  const [row] = await db.insert(message).values(values).returning({ ...getTableColumns(message), timestamp: preciseTimestamp });
  const dto = toDto(row!, author, row!.timestamp);
  await db.update(schema.conversation).set({ updatedAt: new Date() }).where(eq(schema.conversation.id, row!.conversationId));
  await publishToConversation(row!.conversationId, { type: "message.created", conversationId: row!.conversationId, message: dto });
  await quietly(notifyMessage(row!));
  // A reply that went to the person's phone by iMessage isn't notified a second time by the app.
  void quietly(relayToImessage(row!).then((sent) => (sent ? undefined : pushDirectMessage(row!))));
  return dto;
}

/**
 * System message ("Théo added Legal"). The event is kept in `data` so each member
 * reads it in their language; `text` is its rendering in the organization's.
 */
export const postEvent = async (conversationId: string, event: ConversationEvent) => {
  // The stored text is what the bots of a group read (formatGroupContext): it keeps a PR's link, the app shows the PR without it.
  const text = renderEvent(event, await orgLocale()) + (event.type === "code.pr" ? ` : ${event.url}` : "");
  return postMessage({ id: crypto.randomUUID(), conversationId, kind: "event", text, data: { event } }, null);
};

/**
 * Deletes a message for everyone: the row (its pins and inbox entries go with it), its files unless
 * another message still shows them, and the excerpt the replies quoting it kept of it.
 */
export async function deleteMessage(m: MessageDto, conversationId: string) {
  const fileIds = ((m.data as { attachments?: { id: string }[] } | null)?.attachments ?? []).map((a) => a.id);
  const notified = await db.selectDistinct({ userId: notification.userId }).from(notification).where(eq(notification.messageId, m.id));
  const files = await db.transaction(async (tx) => {
    await tx.delete(message).where(and(eq(message.conversationId, conversationId), eq(message.id, m.id)));
    await tx
      .update(message)
      .set({ data: sql`${message.data} - 'replyTo'` })
      .where(and(eq(message.conversationId, conversationId), sql`${message.data}->'replyTo'->>'id' = ${m.id}`));
    if (!fileIds.length) return [];
    // A forward copies its files: an id is only shared when another message was saved with the same upload.
    const shared = await tx
      .select({ data: message.data })
      .from(message)
      .where(and(eq(message.conversationId, conversationId), ne(message.id, m.id), sql`${message.data}->'attachments' is not null`));
    const kept = new Set(shared.flatMap((r) => ((r.data as { attachments?: { id: string }[] }).attachments ?? []).map((a) => a.id)));
    const gone = fileIds.filter((id) => !kept.has(id));
    if (!gone.length) return [];
    return tx.delete(attachment).where(and(eq(attachment.conversationId, conversationId), inArray(attachment.id, gone))).returning({ path: attachment.path });
  });
  for (const f of files) await unlink(f.path).catch(() => {});
  await publishToConversation(conversationId, { type: "message.deleted", conversationId, messageId: m.id });
  for (const { userId } of notified) publishToUser(userId, { type: "inbox.changed" });
}
