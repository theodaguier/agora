import type { BrowserExitStatus, BrowserExitTest } from "@agora/core";
import { eq } from "drizzle-orm";
import { browserSettings } from "./browser-settings";
import { db, schema } from "./db";
import { env } from "./env";
import { childEnv } from "./harden";
import { openTunnel, type SshTunnel } from "./ssh";

/**
 * Where the agents' browsers (the conversations' Chromium, screen.ts) leave for the internet: straight
 * from the server, or through the SSH machine an admin chose in Settings › Browser, for the sites that
 * refuse the server's address. Nothing here knows what that machine is: any machine of Settings › Machines.
 *
 * The way through is a SOCKS tunnel (`ssh -N -D`) on a local port of this API, opened when a browser
 * starts and reopened at the next start if it fell. A machine chosen but out of reach is not bypassed:
 * the pages fail rather than leave from the server's address against the admin's choice.
 */

/** Its local port, one per API next to its own (3001 → 13001): the browsers keep it across reopenings. */
export const tunnelPort = () => env.PORT + 10_000;

let current: { key: string; tunnel: SshTunnel } | null = null;
let opening: Promise<string | null> | null = null;
let lastError: string | null = null;

type Host = typeof schema.sshHost.$inferSelect;
/** Another address, user or host key is another tunnel. */
const keyOf = (h: Host) => [h.id, h.host, h.port, h.username, h.hostKeyFingerprint ?? ""].join("|");

async function exitHost(): Promise<Host | null> {
  const { exitHostId } = await browserSettings();
  if (!exitHostId) return null;
  const [h] = await db.select().from(schema.sshHost).where(eq(schema.sshHost.id, exitHostId));
  return h ?? null;
}

export async function closeTunnel() {
  const t = current;
  current = null;
  await t?.tunnel.close();
}

/**
 * The proxy the browsers start with (`socks5://127.0.0.1:<port>`), its tunnel opened if needed; null
 * when they go straight out (no machine chosen, or the chosen one was deleted).
 */
export function browserProxy(): Promise<string | null> {
  opening ??= (async () => {
    const h = await exitHost();
    if (!h) {
      await closeTunnel();
      lastError = null;
      return null;
    }
    const proxy = `socks5://127.0.0.1:${tunnelPort()}`;
    if (current?.key === keyOf(h)) return proxy;
    await closeTunnel();
    try {
      const tunnel = await openTunnel(h, tunnelPort(), "# navigateur des agents");
      current = { key: keyOf(h), tunnel };
      lastError = null;
      void tunnel.exited.then(() => {
        if (current?.tunnel === tunnel) current = null;
      });
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      console.error("browser exit: tunnel", lastError);
    }
    return proxy;
  })().finally(() => (opening = null));
  return opening;
}

export async function browserExitStatus(): Promise<BrowserExitStatus> {
  const h = await exitHost();
  if (!h) return { state: "direct" };
  if (current?.key === keyOf(h)) return { state: "open" };
  if (lastError) return { state: "error", error: lastError };
  return { state: "idle" };
}

/** The public address the browsers show to sites, through the tunnel when there is one. */
export async function testBrowserExit(): Promise<BrowserExitTest> {
  const proxy = await browserProxy();
  if (proxy && !current) return { ok: false, error: lastError ?? "The tunnel did not open." };
  const proc = Bun.spawn(["curl", "-fsS", "-m", "15", ...(proxy ? ["--socks5-hostname", proxy.replace("socks5://", "")] : []), "https://api.ipify.org"], {
    env: childEnv(),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  const ip = out.trim();
  if (code !== 0 || !/^[0-9a-f.:]{3,45}$/i.test(ip)) return { ok: false, error: err.trim().split("\n").pop() || `curl exited with ${code}` };
  return { ok: true, ip, via: proxy ? "machine" : "server" };
}
