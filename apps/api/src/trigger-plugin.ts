import { randomBytes } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { env } from "./env";
import { installHermesPlugin, restartGateway } from "./hermes-admin";
import { TRIGGER_TOOLS } from "./trigger-tools";

/**
 * The agora_triggers Hermes plugin (infra/hermes-plugins/agora_triggers): a bot on Hermes creates and
 * changes its own triggers (trigger-tools.ts), as the `agora` MCP server lets it on Claude Code and Codex.
 *
 * Same scheme as agora_vault (vault-plugin.ts): it calls this API on 127.0.0.1 with a token written,
 * at each start of the API, next to the profiles, readable by the gateway's user only. The tools'
 * schemas are written there too, so the plugin declares exactly the ones the API serves.
 * Installed and on in every profile: an agent setting itself up is never a choice to make.
 */
const PLUGIN = "agora_triggers";

let token: string | null = null;
export const triggerInternalToken = () => token;

async function writeFiles() {
  token = randomBytes(32).toString("hex");
  const dir = join(env.HERMES_HOME, "agora-triggers");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const write = async (name: string, content: unknown) => {
    const tmp = join(dir, `.${name}.tmp`);
    await writeFile(tmp, JSON.stringify(content), { mode: 0o600 });
    await rename(tmp, join(dir, name));
  };
  await write("tools.json", TRIGGER_TOOLS);
  await write("api.json", { url: `http://127.0.0.1:${env.PORT}/api/internal/triggers`, token });
}

/** Symlink + `plugins.enabled`. True when the gateway must reload plugins. */
export const installTriggerPlugin = (profile: string) => installHermesPlugin(profile, PLUGIN);

export async function setupTriggerPlugin() {
  if (!env.HERMES_HOME) return;
  await writeFiles();
  const { profiles } = await import("./memory");
  let restart = false;
  for (const p of await profiles()) {
    restart = (await installTriggerPlugin(p).catch((err) => console.error(`trigger plugin: ${p}`, err))) || restart;
  }
  if (restart) await restartGateway().catch((err) => console.error("trigger plugin: gateway restart", err));
}
