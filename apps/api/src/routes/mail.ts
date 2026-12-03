import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { defineMessages, tr } from "../i18n";
import { agentMailState, decideMail, inboundMailConfig, mailRequestDto, pendingMails, receiveMailEvent, removeMailSender, signatureMatches } from "../mail-inbound";
import { requireAdmin, requireUser, type AppEnv } from "../middleware";

const messages = defineMessages({
  en: { unreachable: "The mail couldn't be fetched from the mail service. Try again in a moment." },
  fr: { unreachable: "Impossible de récupérer le mail auprès du service de messagerie. Réessaie dans un instant." },
});

/** What Resend calls for each mail the agents' domain receives (public: its signature is the credential). */
export const mailInbound = new Hono().post(
  "/inbound",
  bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: "body_too_large" }, 413) }),
  async (c) => {
    const cfg = await inboundMailConfig();
    if (!cfg) return c.json({ error: "not_found" }, 404);
    // Verified on the bytes as sent: parsing first would change them.
    const body = await c.req.text();
    const signed = signatureMatches(cfg.secret, { id: c.req.header("svix-id"), timestamp: c.req.header("svix-timestamp"), signature: c.req.header("svix-signature") }, body);
    if (!signed) return c.json({ error: "bad_signature" }, 401);
    let payload: unknown = null;
    try {
      payload = JSON.parse(body);
    } catch {
      return c.json({ error: "invalid_body" }, 400);
    }
    receiveMailEvent(payload);
    // Answered before the work: Resend doesn't wait for the agent.
    return c.json({ ok: true });
  },
);

/** A card for a mail that waits (mail-inbound.ts): what it shows, and its decision. */
export const mailRequests = new Hono<AppEnv>()
  .use(requireUser)
  /** The ones that wait for a decision (the Accueil). */
  .get("/", async (c) => c.json(await pendingMails(c.get("user").id)))
  .get("/:id", async (c) => {
    const dto = await mailRequestDto(c.req.param("id"), c.get("user").id);
    return dto ? c.json(dto) : c.json({ error: "not_found" }, 404);
  })
  .post("/:id", async (c) => {
    const body = z.object({ decision: z.enum(["accept", "refuse"]), always: z.boolean().optional() }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    try {
      const dto = await decideMail(c.req.param("id"), c.get("user").id, body.data.decision, body.data.always);
      return dto ? c.json(dto) : c.json({ error: "not_found" }, 404);
    } catch (err) {
      console.error("mail: decision", err instanceof Error ? err.message : err);
      return c.json({ error: tr(messages).unreachable }, 502);
    }
  });

/** Settings › Agents › the agent › Mails (admins): accepted senders and what waits. */
export const agentMailSettings = new Hono<AppEnv>()
  .use(requireUser, requireAdmin)
  .get("/", async (c) => c.json(await agentMailState(c.req.param("agentId")!)))
  .delete("/senders/:address", async (c) => {
    await removeMailSender(c.req.param("agentId")!, decodeURIComponent(c.req.param("address")));
    return c.json(await agentMailState(c.req.param("agentId")!));
  });
