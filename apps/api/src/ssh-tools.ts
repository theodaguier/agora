import { pluginRoute } from "./plugin-bridge";
import { sshInternalToken } from "./ssh-plugin";

/**
 * The SSH tools of a bot on Claude Code or Codex: the same as the agora_ssh Hermes plugin's
 * (infra/hermes-plugins/agora_ssh), served by the `agora` MCP server (engine-tools.ts) through the
 * plugin's own routes (routes/ssh.ts internalSsh), in process: which machines a bot reaches is still
 * decided per machine there. Keep these schemas in step with the plugin's (ssh-tools.test.ts).
 */

export const SSH_TOOL_NAMES = ["ssh_hosts", "ssh_run", "ssh_add_host", "ssh_test_host"];
const MAX_TIMEOUT = 600;

export const SSH_TOOLS = [
  {
    name: "ssh_hosts",
    description: "List the remote machines you may reach over SSH: name, user@address and what each one is for.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "ssh_run",
    description:
      "Run one shell command on a remote machine over SSH (non-interactive) and get its exit code, stdout and stderr (the last 60,000 characters of each). Chain steps with && or a script; to write a file, pass its content in stdin with e.g. `cat > /path/file`. Every command is logged in Agora.",
    inputSchema: {
      type: "object",
      properties: {
        host: { type: "string", description: "The machine's name, from ssh_hosts." },
        command: { type: "string", description: "The command, run by the machine user's shell." },
        timeout_seconds: { type: "integer", description: "Stop it after this long (default 120, at most 600)." },
        stdin: { type: "string", description: "Text given to the command on its standard input." },
      },
      required: ["host", "command"],
      additionalProperties: false,
    },
  },
  {
    name: "ssh_add_host",
    description:
      "Declare a new remote machine in Agora, reachable over SSH by every agent and code session once tested. Agora makes a key for it and returns its public key and a command that installs it in ~/.ssh/authorized_keys: run that command on the machine with any access you already have, or give it to the person. Then call ssh_test_host. Check ssh_hosts first: never add a machine twice.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Short name agents will use: lowercase letters, digits and dashes (e.g. prod-web)." },
        host: { type: "string", description: "Host name or IP address, without user or port." },
        username: { type: "string", description: "The account to log in as on the machine." },
        port: { type: "integer", description: "SSH port (default 22)." },
        description: { type: "string", description: "What runs there and what agents may do on it, in one or two sentences." },
      },
      required: ["name", "host", "username"],
      additionalProperties: false,
    },
  },
  {
    name: "ssh_test_host",
    description:
      "Connect to a machine with Agora's key. The first success pins the machine's host key: from then on, it is usable with ssh_run. On failure, the error says what to fix (key not installed, port closed…).",
    inputSchema: { type: "object", properties: { host: { type: "string", description: "The machine's name." } }, required: ["host"], additionalProperties: false },
  },
];

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Runs one SSH tool for the run whose session key is `session`. */
export async function sshToolCall(session: string, name: string, args: Record<string, unknown>): Promise<string> {
  const { internalSsh } = await import("./routes/ssh");
  const call = (path: string, body: Record<string, unknown>) => pluginRoute(internalSsh, sshInternalToken(), "POST", path, { hermes_session: session, ...body });
  switch (name) {
    case "ssh_hosts": {
      const result = await call("/hosts", {});
      if (!result.hosts?.length) result.note = "No machine yet. Add one with ssh_add_host (or an admin does it in Agora's Settings › SSH machines), install its public key there, then ssh_test_host.";
      return JSON.stringify(result);
    }
    case "ssh_run": {
      const host = str(args.host);
      const command = typeof args.command === "string" ? args.command : "";
      if (!host || !command.trim()) throw new Error("host and command are required");
      const timeout = Number(args.timeout_seconds);
      return JSON.stringify(
        await call("/run", {
          host,
          command,
          ...(Number.isFinite(timeout) && timeout > 0 && { timeout_seconds: Math.max(1, Math.min(Math.trunc(timeout), MAX_TIMEOUT)) }),
          ...(args.stdin != null && { stdin: String(args.stdin) }),
        }),
      );
    }
    case "ssh_add_host": {
      const body: Record<string, unknown> = {};
      for (const key of ["name", "host", "username", "description"]) if (args[key] != null) body[key] = String(args[key]).trim();
      if (args.port != null) {
        if (!Number.isInteger(Number(args.port))) throw new Error("port must be a number");
        body.port = Number(args.port);
      }
      if (!body.name || !body.host || !body.username) throw new Error("name, host and username are required");
      return JSON.stringify(await call("/add", body));
    }
    case "ssh_test_host": {
      if (!str(args.host)) throw new Error("host is required");
      return JSON.stringify(await call("/test", { host: str(args.host) }));
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
