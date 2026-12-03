import { join } from "node:path";
import { soulRole } from "@agora/core";
import { and, asc, count, eq, isNotNull, max } from "drizzle-orm";
import { Hono } from "hono";
import { agentTurns } from "../bot-runner";
import { accessibleAgentIds, agentDto } from "../conversations";
import { db, schema } from "../db";
import { directKey } from "../group";
import { env } from "../env";
import { profileHome } from "../hermes";
import { createProfileInBackground } from "../hermes-admin";
import { requireAdmin, requireUser, type AppEnv } from "../middleware";
import { greeting, newBotName, newBotIdentity } from "../onboarding";
import { errors } from "../errors.messages";
import { tr } from "../i18n";
import { userLocale } from "../org";
import { hasActiveRoutine, listAgentRoutines } from "../routines";

const { agent, agentAccess, botWebhook, conversation, conversationAgent, conversationMember, message } = schema;

/** Messaging goes through /conversations; this is only the bot directory and bot creation. */
export const agents = new Hono<AppEnv>()
  .use(requireUser)

  /** Bots the employee can access (NewChat, marketplace). */
  .get("/", async (c) => {
    const rows = await db
      .select({ agent })
      .from(agentAccess)
      .innerJoin(agent, eq(agent.id, agentAccess.agentId))
      .where(eq(agentAccess.userId, c.get("user").id))
      .orderBy(asc(agent.name));
    // What each one is for (its SOUL.md's role), for the simple interface's assistant menu.
    const roles = await Promise.all(rows.map((r) => agentRole(r.agent.hermesProfile)));
    // How many messages each one wrote in the employee's conversations (the Agents page) and when it last spoke
    // (the sidebar's recent bots), one grouped query.
    const counts = await db
      .select({ agentId: message.authorAgentId, n: count(), last: max(message.createdAt) })
      .from(message)
      .innerJoin(conversationMember, and(eq(conversationMember.conversationId, message.conversationId), eq(conversationMember.userId, c.get("user").id)))
      .where(and(eq(message.kind, "bot"), isNotNull(message.authorAgentId)))
      .groupBy(message.authorAgentId);
    const written = new Map(counts.map((r) => [r.agentId, r]));
    return c.json(
      rows.map((r, i) => {
        const w = written.get(r.agent.id);
        return { ...agentDto(r.agent), role: roles[i], messageCount: w?.n ?? 0, lastMessageAt: w?.last ?? null };
      }),
    );
  })

  /**
   * The agents whose orb says what they are: the master (the default agent) and the proactive ones,
   * which an enabled trigger (an address or a schedule) or a Hermes routine wakes without anybody
   * writing to them. Ids only, for every agent.
   */
  .get("/marks", async (c) => {
    const [master] = await db.select({ id: agent.id }).from(agent).where(eq(agent.master, true));
    const triggered = await db.selectDistinct({ id: botWebhook.agentId }).from(botWebhook).where(eq(botWebhook.enabled, true));
    const proactive = new Set(triggered.map((r) => r.id));
    const agents = await db.select({ id: agent.id, profile: agent.hermesProfile }).from(agent);
    const routined = await Promise.all(agents.map((a) => (proactive.has(a.id) ? false : hasActiveRoutine(a.profile).catch(() => false))));
    agents.forEach((a, i) => routined[i] && proactive.add(a.id));
    return c.json({ master: master?.id ?? null, proactive: [...proactive] });
  })

  /** A bot's profile, visible to everyone like a colleague's; `access`: the employee may write to it. */
  .get("/:id", async (c) => {
    const [row] = await db.select().from(agent).where(eq(agent.id, c.req.param("id")));
    if (!row) return c.json({ error: tr(errors).botNotFound }, 404);
    const access = await accessibleAgentIds(c.get("user").id);
    return c.json({ ...agentDto(row), createdAt: row.createdAt, access: access.has(row.id) });
  })

  /**
   * What the bot is doing right now and its routines. Only what happens in the
   * employee's own conversations is detailed: another employee's work (and
   * routines) stays theirs; `elsewhere` counts the turns underway in the others.
   */
  .get("/:id/activity", async (c) => {
    const [row] = await db.select().from(agent).where(eq(agent.id, c.req.param("id")));
    if (!row) return c.json({ error: tr(errors).botNotFound }, 404);
    const mine = new Set(
      (
        await db.select({ id: conversationMember.conversationId }).from(conversationMember).where(eq(conversationMember.userId, c.get("user").id))
      ).map((r) => r.id),
    );
    const turns = agentTurns(row.id);
    const routines = await listAgentRoutines(row.hermesProfile);
    return c.json({
      turns: turns.filter((t) => mine.has(t.conversationId)),
      elsewhere: turns.filter((t) => !mine.has(t.conversationId)).length,
      routines: routines.filter((r) => r.conversationId && mine.has(r.conversationId)),
    });
  })

  /**
   * Creates a "New Bot" (Hermes profile cloned from the default profile) and
   * opens its conversation on the greeting message: it then configures itself through chat.
   * The profile is set up in the background: the greeting needs nothing from Hermes.
   */
  .post("/", requireAdmin, async (c) => {
    const user = c.get("user");
    const identity = newBotIdentity();
    // Greeting and temporary name in the language of the admin who creates the bot (their conversation).
    const locale = await userLocale(user.locale);
    const name = newBotName(locale);
    if (!env.HERMES_HOME) return c.json({ error: tr(errors).hermesHomeNotConfigured }, 503);
    const id = crypto.randomUUID();
    const conversationId = crypto.randomUUID();
    const hello = greeting(user.name, locale);
    await db.transaction(async (tx) => {
      await tx.insert(agent).values({ id, name, onboarding: true, ...identity });
      await tx.insert(agentAccess).values({ userId: user.id, agentId: id });
      await tx.insert(conversation).values({
        id: conversationId,
        kind: "direct",
        directKey: directKey({ kind: "user", id: user.id }, { kind: "agent", id }),
        createdBy: user.id,
      });
      await tx.insert(conversationMember).values({ conversationId, userId: user.id });
      await tx.insert(conversationAgent).values({ conversationId, agentId: id, addedBy: user.id });
      await tx.insert(message).values({
        id: crypto.randomUUID(),
        conversationId,
        kind: "bot",
        authorAgentId: id,
        text: hello.text,
        data: { choices: hello.choices },
      });
    });
    // The admin reads the greeting meanwhile; their first reply waits for it (profileReady).
    createProfileInBackground(identity.hermesProfile, `Agent « ${name} »`);
    return c.json({ id, conversationId }, 201);
  });

/** The first sentence of the bot's role in its SOUL.md; null when unreadable from here or not written yet. */
async function agentRole(profile: string) {
  try {
    return soulRole(await Bun.file(join(profileHome(profile), "SOUL.md")).text());
  } catch {
    return null;
  }
}
