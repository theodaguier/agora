import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Context } from "hono";
import { z } from "zod";
import { turnOfHermesSession } from "../bot-runner";
import { requireAdmin, requireUser, type AppEnv } from "../middleware";
import { createWebhook, deleteWebhook, listWebhooks, receiveWebhook, updateWebhook } from "../webhooks";
import { WEBHOOK_BODY_MAX, WEBHOOK_TOKEN } from "../webhook-payload";
import { errors } from "../errors.messages";
import { defineMessages, tr } from "../i18n";
import { triggerInternalToken } from "../trigger-plugin";
import { ScheduleError, type ScheduleProblem } from "../trigger-schedule";
import { triggerToolCall } from "../trigger-tools";

const scheduleErrors = defineMessages({
  en: {
    fields: "A schedule is a cron expression in 5 fields: minute hour day month weekday (e.g. 0 7 * * 1-5).",
    timezone: "Unknown time zone.",
    invalid: "This cron expression isn't valid.",
    never: "This schedule never fires again.",
    tooOften: "A trigger can't start more than once every 15 minutes.",
  } as Record<ScheduleProblem, string>,
  fr: {
    fields: "Une planification est une expression cron en 5 champs : minute heure jour mois jour de la semaine (ex. 0 7 * * 1-5).",
    timezone: "Fuseau horaire inconnu.",
    invalid: "Cette expression cron n'est pas valide.",
    never: "Cette planification ne se déclenche plus jamais.",
    tooOften: "Un déclencheur ne peut pas se lancer plus d'une fois par quart d'heure.",
  },
});

/** A schedule the settings refused, in the viewer's language. */
const scheduleError = (c: Context, err: unknown) => {
  if (err instanceof ScheduleError) return c.json({ error: tr(scheduleErrors)[err.problem] }, 400);
  throw err;
};

const fields = z.object({
  name: z.string().trim().min(1).max(120),
  instructions: z.string().trim().min(1).max(4000),
  dedupeField: z
    .string()
    .trim()
    .max(200)
    .regex(/^[\w$-]*(\.[\w$-]+)*$/)
    .transform((v) => v || null)
    .nullable()
    .optional(),
  autoMerge: z.boolean().optional(),
  /** Cron expression; empty: started by its address only. */
  schedule: z.string().trim().max(200).nullable().optional(),
  timezone: z.string().trim().max(100).nullable().optional(),
});

/** A bot's webhooks, in its settings. */
export const agentWebhooks = new Hono<AppEnv>()
  .use(requireUser, requireAdmin)
  .get("/", async (c) => c.json(await listWebhooks(c.req.param("agentId")!)))

  .post("/", async (c) => {
    const body = fields.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: tr(errors).invalidRequest }, 400);
    const created = await createWebhook(c.req.param("agentId")!, c.get("user").id, body.data).catch((err) => scheduleError(c, err));
    if (created instanceof Response) return created;
    return created ? c.json(created, 201) : c.json({ error: tr(errors).notAllowed }, 403);
  })

  .patch("/:id", async (c) => {
    const body = fields.partial().extend({ enabled: z.boolean().optional() }).safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: tr(errors).invalidRequest }, 400);
    const done = await updateWebhook(c.req.param("agentId")!, c.req.param("id"), body.data).catch((err) => scheduleError(c, err));
    return done instanceof Response ? done : c.body(null, 204);
  })

  .delete("/:id", async (c) => {
    await deleteWebhook(c.req.param("agentId")!, c.req.param("id"));
    return c.body(null, 204);
  });

/** The address an outside service calls (public: the token in the path is the secret). */
export const publicHooks = new Hono().post(
  "/:token",
  bodyLimit({ maxSize: WEBHOOK_BODY_MAX, onError: (c) => c.json({ error: "body_too_large" }, 413) }),
  async (c) => {
    const token = c.req.param("token");
    const status = WEBHOOK_TOKEN.test(token) ? await receiveWebhook(token, await c.req.text()) : null;
    // A refused call answers 200: a service would retry on an error, and each retry is refused the same way.
    return status ? c.json({ status }) : c.json({ error: "not_found" }, 404);
  },
);

/**
 * Called by the agora_triggers plugin from the Hermes gateway, on 127.0.0.1, with the token the API
 * wrote for it (trigger-plugin.ts). Never through the public proxy: a request Caddy forwarded carries
 * X-Forwarded-For. `text` (or `message`, refused) is what the bot reads.
 */
export const internalTriggers = new Hono()
  .use(async (c, next) => {
    const token = triggerInternalToken();
    if (c.req.header("x-forwarded-for") || !token || c.req.header("authorization") !== `Bearer ${token}`) return c.json({ error: "forbidden" }, 403);
    await next();
  })
  .post("/call", async (c) => {
    const body = z
      .object({ hermes_session: z.string().min(1).max(300), name: z.string().min(1).max(100), arguments: z.record(z.string(), z.unknown()).default({}) })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid", message: "hermes_session and name are required" }, 400);
    const turn = turnOfHermesSession(body.data.hermes_session);
    // A routine's run (a Hermes cron session) or a turn nobody started: no person to act for.
    if (!turn?.requestedBy) return c.json({ error: "no_turn", message: "Triggers can only be set up while replying to a person who asked for it." }, 403);
    return triggerToolCall({ ...turn, requestedBy: turn.requestedBy }, body.data.name, body.data.arguments).then(
      (text) => c.json({ text }),
      (err) => c.json({ error: "refused", message: err instanceof Error ? err.message : String(err) }, 400),
    );
  });
