import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requireUser, type AppEnv } from "../middleware";
import { bridgeSecretMatches, imessageState, newImessageCode, receiveBridgeEvent, unlinkImessage } from "../imessage";

/** Settings › Mobile app › iMessage: the signed-in person's link (imessage.ts). */
export const imessageMe = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", async (c) => c.json(await imessageState(c.get("user").id)))
  .post("/code", async (c) => {
    if (!(await imessageState(c.get("user").id)).available) return c.json({ error: "not_found" }, 404);
    return c.json(await newImessageCode(c.get("user").id));
  })
  .delete("/", async (c) => {
    await unlinkImessage(c.get("user").id);
    return c.body(null, 204);
  });

/** What the bridge calls (public: the secret in the path is its credential, kept out of the logs). */
export const imessageBridge = new Hono().post(
  "/:secret",
  bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ error: "body_too_large" }, 413) }),
  async (c) => {
    if (!bridgeSecretMatches(c.req.param("secret"))) return c.json({ error: "not_found" }, 404);
    receiveBridgeEvent(await c.req.json().catch(() => null));
    // Answered before the work: the bridge doesn't wait for the bot.
    return c.json({ ok: true });
  },
);
