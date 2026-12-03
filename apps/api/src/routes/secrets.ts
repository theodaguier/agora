import { Hono } from "hono";
import { z } from "zod";
import { HermesError, scheduleGatewayRestart } from "../hermes-admin";
import { requireUser, type AppEnv } from "../middleware";
import { deleteSecret, KEY, listVault, saveSecret, secretAgents } from "../vault";
import { errors } from "../errors.messages";
import { tr } from "../i18n";

const secretBody = z.object({
  value: z
    .string()
    .min(1)
    .max(8000)
    .refine((v) => !/[\r\n]/.test(v))
    .optional(),
  agentIds: z.array(z.string()).max(500),
  shared: z.boolean().optional(),
  sharedWith: z.array(z.string().min(1).max(100)).max(200).optional(),
});

/**
 * Everyone's technical secrets (vault.ts): their own, and those shared with them. An admin restarts the
 * gateway from the banner when it suits them; a member can't, so their changes restart it on their own.
 */
export const secrets = new Hono<AppEnv>()
  .use(requireUser)
  .onError((err, c) => {
    if (err instanceof HermesError) return c.json({ error: err.message }, err.status as 400);
    if (err instanceof z.ZodError) return c.json({ error: tr(errors).invalidRequest }, 400);
    console.error("secrets", err);
    return c.json({ error: tr(errors).hermesUnreachable }, 502);
  })

  /** The secrets, and the agents the person can give them to. */
  .get("/", async (c) => {
    const [list, agents] = await Promise.all([listVault(c.get("user")), secretAgents(c.get("user"))]);
    return c.json({ secrets: list, agents });
  })

  /** Creates or updates a secret; without `value`, only changes which agents get it. `sharedWith`: people, by id. */
  .put("/:key", async (c) => {
    const key = z.string().regex(KEY).parse(c.req.param("key"));
    const body = secretBody.parse(await c.req.json().catch(() => null));
    await saveSecret(c.get("user"), key, body);
    if (c.get("user").role !== "admin") scheduleGatewayRestart();
    return c.body(null, 204);
  })

  .delete("/:key", async (c) => {
    await deleteSecret(c.get("user"), z.string().regex(KEY).parse(c.req.param("key")));
    if (c.get("user").role !== "admin") scheduleGatewayRestart();
    return c.body(null, 204);
  });
