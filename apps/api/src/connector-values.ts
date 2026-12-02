/**
 * A bot's own values for a local connector the instance shares (its own account), in place of the
 * instance's. Agora keeps them, sealed, whatever engine runs the bot; each engine gets them its own
 * way when it runs the connector: Hermes in the profile's files (hermes-admin.ts withOwnEnv), the
 * others through the MCP gateway (engine-mcp.ts).
 */
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "./db";
import { seal, unseal } from "./sealed";

const { agent, agentConnectorValue: value } = schema;

/** server → variable → value. */
export type OwnValues = Map<string, Record<string, string>>;

const group = (rows: { server: string; variable: string; secret: string }[]): OwnValues => {
  const out: OwnValues = new Map();
  for (const r of rows) {
    let plain: string;
    try {
      plain = unseal(r.secret);
    } catch {
      // Sealed under another BETTER_AUTH_SECRET: the instance's value applies until it's entered again.
      console.error(`connector values: ${r.server}.${r.variable} can't be read`);
      continue;
    }
    out.set(r.server, { ...out.get(r.server), [r.variable]: plain });
  }
  return out;
};

/** A bot's own values, by its profile (the key engines and Hermes know it by). */
export async function ownValuesOfProfile(profile: string): Promise<OwnValues> {
  const rows = await db
    .select({ server: value.server, variable: value.variable, secret: value.secret })
    .from(value)
    .innerJoin(agent, eq(agent.id, value.agentId))
    .where(eq(agent.hermesProfile, profile));
  return group(rows);
}

/** Which variables each bot has values of its own for (names only, nothing unsealed). */
export async function ownVariables(agentId: string) {
  const rows = await db.select({ server: value.server, variable: value.variable }).from(value).where(eq(value.agentId, agentId));
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.server, [...(out.get(r.server) ?? []), r.variable]);
  return out;
}

/** Every bot's own values for one connector, by profile. */
export async function ownValuesOfServer(server: string) {
  const rows = await db
    .select({ profile: agent.hermesProfile, server: value.server, variable: value.variable, secret: value.secret })
    .from(value)
    .innerJoin(agent, eq(agent.id, value.agentId))
    .where(eq(value.server, server));
  const out = new Map<string, Record<string, string>>();
  for (const profile of new Set(rows.map((r) => r.profile))) {
    out.set(profile, group(rows.filter((r) => r.profile === profile)).get(server) ?? {});
  }
  return out;
}

/** Sets some of a bot's own values for a connector; the others it has stay. */
export async function setOwnValues(agentId: string, server: string, values: Record<string, string>) {
  const now = new Date();
  for (const [variable, plain] of Object.entries(values)) {
    await db
      .insert(value)
      .values({ agentId, server, variable, secret: seal(plain) })
      .onConflictDoUpdate({ target: [value.agentId, value.server, value.variable], set: { secret: seal(plain), updatedAt: now } });
  }
}

/** The bot goes back to the instance's values for a connector; `variables`: only those. */
export async function clearOwnValues(agentId: string, server: string, variables?: string[]) {
  await db
    .delete(value)
    .where(and(eq(value.agentId, agentId), eq(value.server, server), ...(variables?.length ? [inArray(value.variable, variables)] : [])));
}

/** A connector removed from the instance: no bot keeps values for it. */
export async function forgetServerValues(server: string) {
  await db.delete(value).where(eq(value.server, server));
}
