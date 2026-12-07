import type { BrowserSettingsDto } from "@agora/core";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { browserExitStatus, browserProxy, closeTunnel, testBrowserExit } from "../browser-exit";
import { browserSettings, saveBrowserSettings } from "../browser-settings";
import { db, schema } from "../db";
import { localBrowserTicket } from "../local-browser";
import { requireAdmin, requireUser, type AppEnv } from "../middleware";

const dto = async (): Promise<BrowserSettingsDto> => ({ ...(await browserSettings()), status: await browserExitStatus() });

/** Settings › Browser, for the admins (browser-exit.ts). */
export const browserAdmin = new Hono<AppEnv>()
  .use(requireUser, requireAdmin)
  .get("/", async (c) => c.json(await dto()))
  .put("/", async (c) => {
    const body = z.object({ exitHostId: z.string().min(1).nullable() }).safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: "invalid" }, 400);
    const { exitHostId } = body.data;
    if (exitHostId) {
      const [h] = await db.select({ hostKeys: schema.sshHost.hostKeys }).from(schema.sshHost).where(eq(schema.sshHost.id, exitHostId));
      if (!h) return c.json({ error: "Machine not found", message: "Machine not found" }, 404);
      if (!h.hostKeys) return c.json({ error: "Test this machine's connection first (Settings › Machines).", message: "Test this machine's connection first (Settings › Machines)." }, 409);
    }
    await saveBrowserSettings({ exitHostId }, c.get("user").id);
    // The browsers take it at their next start (agora-browser restarts one started another way).
    await closeTunnel();
    if (exitHostId) await browserProxy();
    return c.json(await dto());
  })
  /** The public address sites see from the browsers, now. */
  .post("/test", async (c) => c.json(await testBrowserExit()));

/**
 * The desktop app lends its Mac's browser (local-browser.ts): a one-minute ticket for its socket,
 * asked by the web app it shows (signed in), handed to the app, which opens /api/local-browser/connect.
 */
export const localBrowserRoute = new Hono<AppEnv>().use(requireUser).post("/ticket", (c) => c.json({ ticket: localBrowserTicket(c.get("user").id) }));
