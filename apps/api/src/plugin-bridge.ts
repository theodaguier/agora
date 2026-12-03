import type { Hono } from "hono";

/**
 * A Hermes plugin's internal route (routes/code-sessions.ts internalCode, routes/ssh.ts internalSsh…),
 * called in process for a bot on Claude Code or Codex, exactly as the plugin calls it: same token, same
 * checks, the run's session key in place of a Hermes session. Throws the route's message on an error.
 */
export async function pluginRoute(app: Hono<any>, token: string | null, method: "GET" | "POST", path: string, body?: Record<string, unknown>) {
  if (!token) throw new Error("This tool is not set up on this server.");
  const res = await app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    ...(body && { body: JSON.stringify(body) }),
  });
  const payload = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok) throw new Error(payload.message || payload.detail || payload.error || `HTTP ${res.status}`);
  return payload;
}
