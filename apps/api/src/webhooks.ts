import { and, desc, eq, lt, lte } from "drizzle-orm";
import type { BotWebhookStatus } from "@agora/core";
import { enqueueTurn } from "./bot-runner";
import { accessibleAgentIds, openDirectWithAgent } from "./conversations";
import { db, schema } from "./db";
import { env } from "./env";
import { newChain } from "./group";
import { postEvent } from "./messages";
import { getOrg } from "./org";
import { checkSchedule, nextRunOf } from "./trigger-schedule";
import { hashWebhookToken, newWebhookToken, webhookDedupeKey } from "./webhook-payload";

/**
 * Webhooks: how the outside starts a bot. Any service that can call an address (PostHog, a CI, a
 * form) gets one, per bot; what it sends and what the bot does with it are settings, nothing here
 * knows a service. A call posts a line in the owner's direct conversation with the bot and starts a
 * turn as that owner, which is what lets the bot use their code sessions.
 *
 * A call can come as often as the service likes, and a turn or a session costs: the same event only
 * counts once over DEDUPE_MS, and a webhook starts at most MAX_PER_HOUR turns.
 *
 * A trigger can also have a schedule (trigger-schedule.ts): then Agora starts it itself at those times,
 * the same way as a call. Admins set triggers up in the agent's settings, and agents their own, from a
 * conversation (trigger-tools.ts).
 */
const DEDUPE_MS = 24 * 3_600_000;
const MAX_PER_HOUR = 6;
/** Deliveries older than this can no longer match an event: they go. */
const KEEP_MS = 7 * 24 * 3_600_000;

const { botWebhook, botWebhookDelivery } = schema;

/** Turns started per webhook over the last hour; checked and taken before any await, so a burst can't pass. */
const recent = new Map<string, number[]>();

function takeSlot(id: string) {
  const now = Date.now();
  const times = (recent.get(id) ?? []).filter((t) => now - t < 3_600_000);
  recent.set(id, times);
  if (times.length >= MAX_PER_HOUR) return null;
  times.push(now);
  // The list as it is by then: a later call may have replaced it.
  return () => {
    const current = recent.get(id) ?? [];
    const i = current.indexOf(now);
    if (i >= 0) current.splice(i, 1);
  };
}

/** Null: no such address (or turned off), and the caller learns nothing more. */
export async function receiveWebhook(token: string, body: string): Promise<BotWebhookStatus | null> {
  const [hook] = await db.select().from(botWebhook).where(eq(botWebhook.tokenHash, hashWebhookToken(token)));
  if (!hook?.enabled) return null;
  // PostgreSQL text can't hold a NUL.
  const status = await deliver(hook, body.replaceAll("\0", ""));
  await db.update(botWebhook).set({ lastReceivedAt: new Date(), lastStatus: status }).where(eq(botWebhook.id, hook.id));
  return status;
}

async function deliver(hook: typeof botWebhook.$inferSelect, body: string): Promise<BotWebhookStatus> {
  if (!(await accessibleAgentIds(hook.ownerId)).has(hook.agentId)) return "no_access";
  const release = takeSlot(hook.id);
  if (!release) return "rate_limited";
  const now = new Date();
  // Atomic: of two calls for the same event, only one gets a row back.
  const [delivery] = await db
    .insert(botWebhookDelivery)
    .values({ id: crypto.randomUUID(), webhookId: hook.id, dedupeKey: webhookDedupeKey(body, hook.dedupeField), payload: body, receivedAt: now })
    .onConflictDoUpdate({
      target: [botWebhookDelivery.webhookId, botWebhookDelivery.dedupeKey],
      set: { payload: body, receivedAt: now },
      where: lt(botWebhookDelivery.receivedAt, new Date(now.getTime() - DEDUPE_MS)),
    })
    .returning({ id: botWebhookDelivery.id });
  if (!delivery) {
    release();
    return "duplicate";
  }
  await db.delete(botWebhookDelivery).where(and(eq(botWebhookDelivery.webhookId, hook.id), lt(botWebhookDelivery.receivedAt, new Date(now.getTime() - KEEP_MS))));
  const [bot] = await db.select({ name: schema.agent.name }).from(schema.agent).where(eq(schema.agent.id, hook.agentId));
  const line = await postEvent(hook.conversationId, { type: "webhook.received", bot: bot?.name ?? "?", name: hook.name });
  enqueueTurn({ conversationId: hook.conversationId, agentId: hook.agentId, triggerId: line.id, requestedBy: hook.ownerId, chain: newChain(), webhook: delivery.id });
  return "accepted";
}

/** A scheduled start missed by more than this (the API was down) is skipped: the next one comes. */
const LATE_MS = 10 * 60_000;
const TICK_MS = 30_000;

/** Its scheduled starts that are due: each one is taken by moving its next start first, then delivered like a call. */
export async function runScheduledTriggers(now = new Date()) {
  const due = await db.select().from(botWebhook).where(and(eq(botWebhook.enabled, true), lte(botWebhook.nextRunAt, now)));
  for (const hook of due) {
    if (!hook.schedule || !hook.nextRunAt) continue;
    let next: Date | null = null;
    try {
      next = nextRunOf(hook.schedule, hook.timezone ?? (await getOrg()).timezone, now);
    } catch (err) {
      console.error(`triggers: schedule of ${hook.id}`, err);
    }
    const [taken] = await db
      .update(botWebhook)
      .set({ nextRunAt: next })
      .where(and(eq(botWebhook.id, hook.id), eq(botWebhook.nextRunAt, hook.nextRunAt)))
      .returning({ id: botWebhook.id });
    if (!taken || now.getTime() - hook.nextRunAt.getTime() > LATE_MS) continue;
    const status = await deliver(hook, JSON.stringify({ scheduled_for: hook.nextRunAt.toISOString() }));
    await db.update(botWebhook).set({ lastReceivedAt: now, lastStatus: status }).where(eq(botWebhook.id, hook.id));
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startTriggerSchedule() {
  if (timer) return;
  let busy = false;
  timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await runScheduledTriggers();
    } catch (err) {
      console.error("triggers: schedule", err);
    } finally {
      busy = false;
    }
  }, TICK_MS);
}

const columns = {
  id: botWebhook.id,
  name: botWebhook.name,
  instructions: botWebhook.instructions,
  dedupeField: botWebhook.dedupeField,
  autoMerge: botWebhook.autoMerge,
  enabled: botWebhook.enabled,
  schedule: botWebhook.schedule,
  timezone: botWebhook.timezone,
  nextRunAt: botWebhook.nextRunAt,
  lastReceivedAt: botWebhook.lastReceivedAt,
  lastStatus: botWebhook.lastStatus,
  owner: schema.user.name,
};

/** An agent's triggers; `ownerId`: only that person's. */
export const listWebhooks = (agentId: string, ownerId?: string) =>
  db
    .select(columns)
    .from(botWebhook)
    .innerJoin(schema.user, eq(schema.user.id, botWebhook.ownerId))
    .where(and(eq(botWebhook.agentId, agentId), ownerId ? eq(botWebhook.ownerId, ownerId) : undefined))
    .orderBy(desc(botWebhook.createdAt));

export type WebhookFields = {
  name: string;
  instructions: string;
  dedupeField?: string | null;
  autoMerge?: boolean;
  /** Cron expression; null = started by its address only. */
  schedule?: string | null;
  /** IANA time zone of the schedule; null = its owner's. */
  timezone?: string | null;
};

/** The time zone a person's schedules are read in: theirs, else the organization's. */
export async function timezoneOf(userId: string) {
  const [row] = await db.select({ timezone: schema.user.timezone }).from(schema.user).where(eq(schema.user.id, userId));
  return row?.timezone ?? (await getOrg()).timezone;
}

/** Schedule, time zone and next start as stored; throws a ScheduleError on a schedule that can't be. */
async function scheduled(ownerId: string, schedule: string | null | undefined, timezone: string | null | undefined) {
  const expr = schedule?.trim() || null;
  if (!expr) return { schedule: null, timezone: null, nextRunAt: null };
  const tz = timezone?.trim() || (await timezoneOf(ownerId));
  return { schedule: expr, timezone: tz, nextRunAt: checkSchedule(expr, tz)[0]! };
}

/** The address is only ever returned here: the database keeps its hash. Null: the owner can't use this bot. */
export async function createWebhook(agentId: string, ownerId: string, { schedule, timezone, ...fields }: WebhookFields) {
  if (!(await accessibleAgentIds(ownerId)).has(agentId)) return null;
  const when = await scheduled(ownerId, schedule, timezone);
  const token = newWebhookToken();
  const id = crypto.randomUUID();
  const conversationId = await openDirectWithAgent(ownerId, agentId);
  await db.insert(botWebhook).values({ id, agentId, ownerId, conversationId, tokenHash: hashWebhookToken(token), ...fields, ...when });
  return { id, url: `${env.WEB_ORIGIN.replace(/\/$/, "")}/api/hooks/${token}`, nextRunAt: when.nextRunAt };
}

/**
 * A changed schedule, time zone, or a trigger switched back on starts counting from now: a trigger
 * that was off doesn't catch up on what it missed. False: no such trigger for this agent (and owner).
 */
export async function updateWebhook(agentId: string, id: string, patch: Partial<WebhookFields> & { enabled?: boolean }, ownerId?: string) {
  const where = and(eq(botWebhook.id, id), eq(botWebhook.agentId, agentId), ownerId ? eq(botWebhook.ownerId, ownerId) : undefined);
  const [hook] = await db.select().from(botWebhook).where(where);
  if (!hook) return false;
  const { schedule, timezone, ...rest } = patch;
  const reschedule = schedule !== undefined || timezone !== undefined || (patch.enabled === true && !hook.enabled);
  const when = reschedule
    ? await scheduled(hook.ownerId, schedule === undefined ? hook.schedule : schedule, timezone === undefined ? hook.timezone : timezone)
    : {};
  await db.update(botWebhook).set({ ...rest, ...when }).where(where);
  return true;
}

/** True when a trigger of this agent (and owner) was deleted. */
export async function deleteWebhook(agentId: string, id: string, ownerId?: string) {
  const gone = await db
    .delete(botWebhook)
    .where(and(eq(botWebhook.id, id), eq(botWebhook.agentId, agentId), ownerId ? eq(botWebhook.ownerId, ownerId) : undefined))
    .returning({ id: botWebhook.id });
  return gone.length > 0;
}
