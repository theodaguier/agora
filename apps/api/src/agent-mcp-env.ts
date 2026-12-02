/**
 * An admin gives a bot its own values for a local connector the instance shares (its own account),
 * on the bot's page. The connector is tested with them, Agora keeps them (connector-values.ts), and
 * the bot gets the connector with them whatever engine runs it.
 */
import { eq } from "drizzle-orm";
import { clearOwnValues, ownValuesOfProfile, setOwnValues } from "./connector-values";
import { db, schema } from "./db";
import { env } from "./env";
import { errors } from "./errors.messages";
import { agentMcpServers, HermesError, mcpEnvVariables, setAgentMcp, snapshotMcpServer } from "./hermes-admin";
import { isDefaultProfile } from "./hermes";
import { defineMessages, tr } from "./i18n";
import { probeStdio } from "./mcp-probe";
import { previousMcpSecrets } from "./mcp-secrets";

const messages = defineMessages({
  en: {
    unknownAgent: "Unknown agent",
    defaultProfile: "This bot uses the instance's values: change them by reconfiguring the connector.",
    noVariables: "This connector has no values to enter.",
    unknownVariables: (names: string) => `Unknown variables for this connector: ${names}`,
    nothingEntered: "Enter at least one value.",
    cannotConnect: (error: string) => `Can't connect with these values: ${error}`,
  },
  fr: {
    unknownAgent: "Agent inconnu",
    defaultProfile: "Ce bot utilise les valeurs de l'instance : change-les en reconfigurant le connecteur.",
    noVariables: "Ce connecteur n'a pas de valeur à saisir.",
    unknownVariables: (names: string) => `Variables inconnues pour ce connecteur : ${names}`,
    nothingEntered: "Saisis au moins une valeur.",
    cannotConnect: (error: string) => `Connexion impossible avec ces valeurs : ${error}`,
  },
});

/** The bot, and the instance's declaration of a local connector with its variables. */
async function localConnector(agentId: string, server: string) {
  const [bot] = await db.select({ profile: schema.agent.hermesProfile }).from(schema.agent).where(eq(schema.agent.id, agentId));
  if (!bot) throw new HermesError(tr(messages).unknownAgent, 404);
  // The instance's own bot runs on the instance's declaration itself: it has no copy to point elsewhere.
  if (isDefaultProfile(bot.profile)) throw new HermesError(tr(messages).defaultProfile, 400);
  const snapshot = await snapshotMcpServer(server);
  if (!snapshot) throw new HermesError(tr(errors).unknownMcpServer, 404);
  const variables = mcpEnvVariables(snapshot.cfg);
  if (!variables.length) throw new HermesError(tr(messages).noVariables, 400);
  return { profile: bot.profile, snapshot, variables };
}

/**
 * Gives the bot values of its own for `server` and turns the connector on for it. A variable left
 * empty keeps the bot's current value, or the instance's when it has none. The connector is tested
 * with the values the bot would run with before anything is kept.
 */
export async function saveAgentConnectorValues(agentId: string, server: string, values: Record<string, string>) {
  const { profile, snapshot, variables } = await localConnector(agentId, server);
  const unknown = Object.keys(values).filter((v) => !variables.includes(v));
  if (unknown.length) throw new HermesError(tr(messages).unknownVariables(unknown.join(", ")), 400);
  const entered = Object.fromEntries(Object.entries(values).filter(([, value]) => value));
  if (!Object.keys(entered).length) throw new HermesError(tr(messages).nothingEntered, 400);

  const current = (await ownValuesOfProfile(profile)).get(server) ?? {};
  const cfg = snapshot.cfg;
  const args = Array.isArray(cfg.args) ? cfg.args.filter((a): a is string => typeof a === "string") : [];
  const test = await probeStdio({ command: cfg.command as string, args, env: { ...previousMcpSecrets(snapshot).env, ...current, ...entered } }, env.HERMES_HOME || undefined);
  if (!test.ok) throw new HermesError(tr(messages).cannotConnect(test.error ?? ""), 400);

  await setOwnValues(agentId, server, entered);
  await setAgentMcp(profile, server, true);
}

/** The bot goes back to the instance's values for `server`. */
export async function clearAgentConnectorValues(agentId: string, server: string) {
  const { profile } = await localConnector(agentId, server);
  await clearOwnValues(agentId, server);
  const enabled = !!(await agentMcpServers(profile)).find((s) => s.name === server)?.enabled;
  await setAgentMcp(profile, server, enabled);
}
