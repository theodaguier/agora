import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { env } from "./env";
import { TRIGGER_TOOL_NAMES, TRIGGER_TOOLS, triggerNote, triggerToolCall, type TriggerTurn } from "./trigger-tools";
import { VAULT_TOOL_NAMES, VAULT_TOOLS, vaultNote, vaultToolCall } from "./vault-tools";
import { hasReadableVault } from "./vaults";

/**
 * Agora's own tools for a bot on an engine other than Hermes (Claude Code, Codex), where Hermes's
 * plugins don't reach: its own triggers (trigger-tools.ts, the agora_triggers plugin on Hermes), and
 * its person's Coffre-fort when it may read one of their vaults (vault-tools.ts, as the agora_vault
 * plugin gives it to a Hermes bot). One MCP server (`agora`) served by this API on 127.0.0.1, in
 * streamable HTTP, under a token valid for the run only: the turn it acts for comes from the token,
 * never from the engine.
 */

export const AGORA_SERVER = "agora";

type Grant = { turn: TriggerTurn; open: boolean; vault: boolean };
const grants = new Map<string, Grant>();

export type EngineTools = { url: string; token: string; prompt: string; dispose: () => void };

/** Its tools for one run, until `dispose`; none for a turn nobody started (no one to act for). */
export async function engineTools(engine: "claude-code" | "codex", turn: TriggerTurn | null): Promise<EngineTools | null> {
  if (!turn) return null;
  const vault = await hasReadableVault(turn.agentId, turn.requestedBy).catch(() => false);
  const token = randomBytes(32).toString("hex");
  const grant: Grant = { turn, open: true, vault };
  grants.set(token, grant);
  const tool = (name: string) => (engine === "codex" ? `the \`${name}\` tool of the \`${AGORA_SERVER}\` MCP server` : `mcp__${AGORA_SERVER}__${name}`);
  // The vault's note is still in French.
  const outil = (name: string) => (engine === "codex" ? `l'outil ${name} du serveur MCP \`${AGORA_SERVER}\`` : `mcp__${AGORA_SERVER}__${name}`);
  return {
    url: `http://127.0.0.1:${env.PORT}/api/internal/agora-mcp`,
    token,
    prompt: [triggerNote(tool), vault && `# Coffre-fort\n${vaultNote(outil)}`].filter(Boolean).join("\n\n"),
    dispose: () => {
      grant.open = false;
      grants.delete(token);
    },
  };
}

type Json = Record<string, any>;

const result = (id: unknown, body: Json) => ({ jsonrpc: "2.0", id: id ?? null, result: body });
const error = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** A tool call can wait minutes on a card: answered as an event stream, kept alive by comments. */
function streamed(work: Promise<Json>) {
  const enc = new TextEncoder();
  let ping: ReturnType<typeof setInterval> | undefined;
  return new Response(
    new ReadableStream({
      start(controller) {
        ping = setInterval(() => controller.enqueue(enc.encode(": ping\n\n")), 20_000);
        void work.then((msg) => {
          clearInterval(ping);
          controller.enqueue(enc.encode(`event: message\ndata: ${JSON.stringify(msg)}\n\n`));
          controller.close();
        });
      },
      cancel() {
        clearInterval(ping);
      },
    }),
    { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } },
  );
}

export const internalAgoraMcp = new Hono<{ Variables: { grant: Grant } }>()
  .use(async (c, next) => {
    // Only the engines on this machine: nothing that came through the proxy, and a live run.
    const token = /^Bearer (.+)$/.exec(c.req.header("authorization") ?? "")?.[1];
    const grant = token ? grants.get(token) : undefined;
    if (c.req.header("x-forwarded-for") || !grant) return c.json({ error: "forbidden" }, 403);
    c.set("grant", grant);
    await next();
  })
  // No server-initiated messages, no session to end.
  .get("/", (c) => c.body(null, 405))
  .delete("/", (c) => c.body(null, 200))
  .post("/", async (c) => {
    const grant = c.get("grant");
    const body = await c.req.json().catch(() => null);
    const msg: Json | null = body && typeof body === "object" && !Array.isArray(body) ? body : null;
    if (!msg) return c.json(error(null, -32700, "Parse error"), 400);
    // Notifications (initialized, cancelled): nothing to answer.
    if (msg.id === undefined) return c.body(null, 202);
    switch (msg.method) {
      case "initialize":
        return c.json(result(msg.id, { protocolVersion: msg.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: AGORA_SERVER, version: "1" } }));
      case "ping":
        return c.json(result(msg.id, {}));
      case "tools/list":
        return c.json(result(msg.id, { tools: [...TRIGGER_TOOLS, ...(grant.vault ? VAULT_TOOLS : [])] }));
      case "tools/call": {
        const name = String(msg.params?.name ?? "");
        const args = msg.params?.arguments && typeof msg.params.arguments === "object" ? msg.params.arguments : {};
        const call = TRIGGER_TOOL_NAMES.includes(name)
          ? triggerToolCall(grant.turn, name, args)
          : grant.vault && VAULT_TOOL_NAMES.includes(name)
            ? vaultToolCall(grant.turn, name, args, { alive: () => grant.open })
            : null;
        if (!call) return c.json(result(msg.id, { content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true }));
        return streamed(
          call.then(
            (text) => result(msg.id, { content: [{ type: "text", text }] }),
            (err) => result(msg.id, { content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }], isError: true }),
          ),
        );
      }
      default:
        return c.json(error(msg.id, -32601, `Method not found: ${String(msg.method)}`));
    }
  });
