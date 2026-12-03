/**
 * Credentials vault: the variables of the Hermes .env files, edited through
 * the dashboard (/api/env), which also reconciles the copies Hermes keeps
 * elsewhere (config.yaml, credential pool) when a key rotates.
 *
 * The instance .env is the master copy: new agents are cloned from it. Under
 * the multiplexed gateway each agent only reads its OWN .env, so granting a
 * credential to an agent = writing it into its profile too. Who has what is
 * read back from the files.
 *
 * Each variable belongs to the person who created it (`technical_secret`), admin
 * or not: only they see its value and change it. Shared with everyone, or with
 * chosen people, those see it exists and give it to the agents they use, never
 * seeing its value. An admin's secret also goes in the instance .env; a member's
 * never does (see saveSecret). A variable nobody owns yet (written before owners
 * existed, or by Hermes) goes to the admin who installed the instance.
 */
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { db, schema } from "./db";
import { env } from "./env";
import { dashboard, HermesError, OWN_ENV_PREFIX } from "./hermes-admin";
import { isDefaultProfile } from "./hermes";
import { defineMessages, tr } from "./i18n";
import { seal, unseal } from "./sealed";

const messages = defineMessages({
  en: {
    managed: "This variable is managed by the app.",
    notFound: "Unknown credential",
    badLine: (n: number) => `Line ${n}: expected NAME=value.`,
    managedLine: (n: number, key: string) => `Line ${n}: ${key} is managed by the app.`,
    duplicate: (n: number, key: string) => `Line ${n}: ${key} is already defined above.`,
    emptyValue: (n: number, key: string) => `Line ${n}: ${key} has no value.`,
    notYours: (owner: string) => `This secret belongs to ${owner}: only they can change its value.`,
    notYoursLine: (n: number, key: string) => `Line ${n}: ${key} belongs to someone else.`,
    taken: "Another secret already has this name.",
    reserved: "This name changes how agents reach their model or the network: only an admin can add it.",
  },
  fr: {
    managed: "Cette variable est gérée par l'app.",
    notFound: "Credential inconnu",
    badLine: (n: number) => `Ligne ${n} : NOM=valeur attendu.`,
    managedLine: (n: number, key: string) => `Ligne ${n} : ${key} est gérée par l'app.`,
    duplicate: (n: number, key: string) => `Ligne ${n} : ${key} est déjà définie plus haut.`,
    emptyValue: (n: number, key: string) => `Ligne ${n} : ${key} n'a pas de valeur.`,
    notYours: (owner: string) => `Ce secret appartient à ${owner} : seul·e cette personne peut changer sa valeur.`,
    notYoursLine: (n: number, key: string) => `Ligne ${n} : ${key} appartient à quelqu'un d'autre.`,
    taken: "Un autre secret porte déjà ce nom.",
    reserved: "Ce nom change la façon dont les agents joignent leur modèle ou le réseau : seul un admin peut l'ajouter.",
  },
});

export const KEY = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

/**
 * Written by the app: a profile's API server settings, and an agent's own connector values (set on
 * the agent's page, hermes-admin.ts ownEnvVar).
 */
export const isManaged = (key: string) => /^API_SERVER_/.test(key) || key.startsWith(OWN_ENV_PREFIX);

type EnvRow = {
  is_set: boolean;
  redacted_value: string | null;
  description: string;
  category: string;
  channel_managed?: boolean;
};

export type VaultSecret = {
  key: string;
  /** Redacted value, as Hermes shows it (start…end). */
  preview: string | null;
  description: string;
  /** In the instance .env (and so in every agent created from now on): an admin's secret. */
  instance: boolean;
  /** Agents whose profile has it (for a member, only the agents they use). */
  agents: string[];
  /** The viewer's own: they see its preview, change its value, share or delete it. */
  mine: boolean;
  /**
   * Mine: everyone else may give it to the agents they use, never seeing its value. Someone else's:
   * always true, it is shared with the viewer (with everyone or by name).
   */
  shared: boolean;
  /** Mine and not shared with everyone: the people it is shared with by name. */
  sharedWith: string[];
  /** Someone else's shared secret: who owns it. */
  owner?: { id: string; name: string };
};

/** The person acting; null for the app itself (a provider's key removed from Models). */
export type SecretViewer = { id: string } | null;

/** Variables actually set in a profile's .env, minus what other screens own. */
export async function profileSecrets(profile: string) {
  const rows = await dashboard<Record<string, EnvRow>>("/api/env", { profile });
  return Object.entries(rows).filter(([key, r]) => r.is_set && !r.channel_managed && !isManaged(key));
}

async function agents() {
  return db.select({ id: schema.agent.id, profile: schema.agent.hermesProfile }).from(schema.agent);
}

type Agents = Awaited<ReturnType<typeof agents>>;

/** Agent profiles other than the instance's, each once. */
const agentProfiles = (all: Agents) => [...new Set(all.map((a) => a.profile).filter((p) => !isDefaultProfile(p)))];

const { agentAccess, technicalSecret, user } = schema;

/** Hermes's way of masking a value: its first and last four characters. */
const redact = (v: string) => (v.length > 12 ? `${v.slice(0, 4)}...${v.slice(-4)}` : "•".repeat(8));

/** A member's secret kept in the database (see `technical_secret.value`), in clear; null if none or unreadable. */
function storedValue(sealed: string | null) {
  if (!sealed) return null;
  try {
    return unseal(sealed);
  } catch {
    return null;
  }
}

/**
 * Every technical secret: the variables of the .env files, and the members' secrets given to no
 * agent yet, which only the database holds.
 */
async function buildVault(all: Agents): Promise<VaultSecret[]> {
  const profiles = ["default", ...agentProfiles(all)];
  const [found, stored] = await Promise.all([
    Promise.all(profiles.map(async (p) => [p, await profileSecrets(p)] as const)),
    db.select({ key: technicalSecret.key, value: technicalSecret.value }).from(technicalSecret).where(isNotNull(technicalSecret.value)),
  ]);

  const secrets = new Map<string, VaultSecret>();
  const blank = (key: string, preview: string | null, description = ""): VaultSecret => ({ key, preview, description, instance: false, agents: [], mine: false, shared: false, sharedWith: [] });
  for (const [profile, rows] of found) {
    for (const [key, r] of rows) {
      const s = secrets.get(key) ?? blank(key, r.redacted_value, r.description);
      if (isDefaultProfile(profile)) {
        s.instance = true;
        s.preview = r.redacted_value;
      }
      s.agents.push(...all.filter((a) => a.profile === profile).map((a) => a.id));
      secrets.set(key, s);
    }
  }
  for (const r of stored) {
    const value = storedValue(r.value);
    if (!secrets.has(r.key) && !isManaged(r.key)) secrets.set(r.key, blank(r.key, value === null ? null : redact(value)));
  }
  return [...secrets.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/* ---------- owners ---------- */

type Owner = { ownerId: string; ownerName: string; shared: boolean; sharedWith: string[]; value: string | null };

/** Someone else's secret the viewer may see and give to agents: shared with everyone, or with them. */
const sharedTo = (o: Owner, viewerId: string) => o.shared || o.sharedWith.includes(viewerId);

async function isAdmin(userId: string) {
  const [row] = await db.select({ role: user.role }).from(user).where(eq(user.id, userId));
  return row?.role === "admin";
}

/** The agents the person may give a secret to: every agent for an admin, the ones they use otherwise. */
async function allowedAgents(userId: string, admin: boolean, all: Agents) {
  if (admin) return new Set(all.map((a) => a.id));
  const rows = await db.select({ id: agentAccess.agentId }).from(agentAccess).where(eq(agentAccess.userId, userId));
  return new Set(rows.map((r) => r.id));
}

/** The people among `ids`, other than the owner: who a secret can be shared with by name. */
async function otherPeople(ownerId: string, ids: string[]) {
  const wanted = [...new Set(ids)].filter((id) => id !== ownerId);
  if (!wanted.length) return [];
  const rows = await db.select({ id: user.id }).from(user).where(inArray(user.id, wanted));
  return wanted.filter((id) => rows.some((r) => r.id === id));
}

/**
 * Names a member can't create: the model providers' variables Hermes knows (a base URL or a key there
 * would reroute an agent's model calls, other people's included), proxies, and what changes how the
 * agent's processes start.
 */
const RESERVED = /PROXY|BASE_URL|^(HERMES_|PATH$|HOME$|SHELL$|LD_|DYLD_|NODE_OPTIONS$|NODE_PATH$|PYTHONPATH$|PYTHONHOME$|PYTHONSTARTUP$|SSL_CERT|REQUESTS_CA_BUNDLE$|CURL_CA_BUNDLE$|NODE_EXTRA_CA_CERTS$)/;

async function reservedForAdmins(key: string) {
  if (RESERVED.test(key.toUpperCase())) return true;
  const known = await dashboard<Record<string, EnvRow>>("/api/env");
  return known[key]?.category === "provider";
}

/**
 * The owner of the variables nobody owns yet: the admin who installed the instance (who finished the
 * setup wizard, and so set its first keys), else the oldest admin.
 */
async function firstAdmin() {
  const [installer] = await db
    .select({ id: user.id })
    .from(schema.setting)
    .innerJoin(user, eq(user.id, schema.setting.updatedBy))
    .where(and(eq(schema.setting.key, "setup_completed"), eq(user.role, "admin")));
  if (installer) return installer.id;
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.role, "admin")).orderBy(asc(user.createdAt)).limit(1);
  return row?.id ?? null;
}

/** Each key's owner; those without one (or whose owner left) are given to the first admin. */
async function ownersOf(keys: string[]): Promise<Map<string, Owner>> {
  if (!keys.length) return new Map();
  const read = () =>
    db
      .select({
        key: technicalSecret.key,
        ownerId: technicalSecret.ownerId,
        shared: technicalSecret.shared,
        sharedWith: technicalSecret.sharedWith,
        value: technicalSecret.value,
        ownerName: user.name,
      })
      .from(technicalSecret)
      .innerJoin(user, eq(user.id, technicalSecret.ownerId))
      .where(and(inArray(technicalSecret.key, keys), isNotNull(technicalSecret.ownerId)));
  let rows = await read();
  const orphans = keys.filter((k) => !rows.some((r) => r.key === k));
  const admin = orphans.length ? await firstAdmin() : null;
  if (admin) {
    await db
      .insert(technicalSecret)
      .values(orphans.map((key) => ({ key, ownerId: admin })))
      .onConflictDoUpdate({ target: technicalSecret.key, set: { ownerId: admin, updatedAt: new Date() } });
    rows = await read();
  }
  return new Map(rows.map((r) => [r.key, { ownerId: r.ownerId!, ownerName: r.ownerName, shared: r.shared, sharedWith: r.shared ? [] : r.sharedWith, value: r.value }]));
}

/**
 * What a person sees: their own secrets, and the others' shared with them, without any part of their
 * value. A member only sees the agents they use among those that have it.
 */
export async function listVault(viewer: { id: string }): Promise<VaultSecret[]> {
  const all = await agents();
  const vault = await buildVault(all);
  const owners = await ownersOf(vault.map((s) => s.key));
  const allowed = await allowedAgents(viewer.id, await isAdmin(viewer.id), all);
  return vault.flatMap((s): VaultSecret[] => {
    const o = owners.get(s.key);
    const agentIds = s.agents.filter((id) => allowed.has(id));
    if (!o || o.ownerId === viewer.id) return [{ ...s, agents: agentIds, mine: true, shared: o?.shared ?? false, sharedWith: o?.sharedWith ?? [] }];
    if (!sharedTo(o, viewer.id)) return [];
    return [{ ...s, agents: agentIds, preview: null, mine: false, shared: true, sharedWith: [], owner: { id: o.ownerId, name: o.ownerName } }];
  });
}

/**
 * The agents the person can give a secret to, to tick on its page: every agent for an admin, the ones
 * they use otherwise. `main`: the instance's own agent, which only reads the instance .env, so only
 * gets an admin's secrets.
 */
export async function secretAgents(viewer: { id: string }) {
  const rows = await db
    .select({ id: schema.agent.id, name: schema.agent.name, avatarShape: schema.agent.avatarShape, avatarColor: schema.agent.avatarColor, profile: schema.agent.hermesProfile })
    .from(schema.agent)
    .orderBy(asc(schema.agent.name));
  const allowed = await allowedAgents(viewer.id, await isAdmin(viewer.id), rows.map((r) => ({ id: r.id, profile: r.profile })));
  return rows.filter((r) => allowed.has(r.id)).map(({ profile, ...a }) => ({ ...a, main: isDefaultProfile(profile) }));
}

/** Keys the viewer may not touch, with their owner's name: someone else's (shared or not). */
async function othersKeys(viewer: { id: string }, keys: string[]) {
  const owners = await ownersOf(keys);
  return new Map([...owners].filter(([, o]) => o.ownerId !== viewer.id));
}

const put = (profile: string, key: string, value: string) =>
  dashboard("/api/env", { method: "PUT", profile, body: JSON.stringify({ key, value, profile }) });

async function remove(profile: string, key: string) {
  try {
    await dashboard("/api/env", { method: "DELETE", profile, body: JSON.stringify({ key, profile }) });
  } catch (err) {
    if (!(err instanceof HermesError && err.status === 404)) throw err;
  }
}

/**
 * Writes `value` (known) to the agents in `agentIds` and removes it from the others; `instance`: to
 * the instance .env too (only an admin's secret, every new agent gets it).
 */
async function apply(all: Agents, current: VaultSecret | undefined, key: string, value: string, agentIds: string[], rewrite: boolean, instance: boolean) {
  const wanted = new Set(agentIds);
  // A profile can back several agents (legacy): it keeps the key if any of them wants it.
  const had = new Set(all.filter((a) => current?.agents.includes(a.id)).map((a) => a.profile));

  if (instance && (rewrite || !current?.instance)) await put("default", key, value);
  for (const p of agentProfiles(all)) {
    if (all.some((a) => a.profile === p && wanted.has(a.id))) {
      // Unchanged value: only profiles that don't have it yet need a write.
      if (rewrite || !had.has(p)) await put(p, key, value);
    } else if (had.has(p)) {
      await remove(p, key);
    }
  }
}

/** The current value, to copy it to more agents: kept by the app (a member's), else read from a .env. */
async function currentValue(all: Agents, current: VaultSecret, owner: Owner | undefined) {
  const stored = storedValue(owner?.value ?? null);
  if (stored !== null) return stored;
  const profile = current.instance ? "default" : all.find((a) => current.agents.includes(a.id))?.profile;
  if (!profile) throw new HermesError(tr(messages).notFound, 404);
  return (await dashboard<{ value: string }>("/api/env/reveal", { method: "POST", profile, body: JSON.stringify({ key: current.key, profile }) })).value;
}

/**
 * Creates or updates a credential and gives it to the chosen agents, removing it from the others.
 * Without `value`, only the agents change. A new key is the viewer's; someone else's shared one only
 * changes agents. Shared with everyone, or with chosen people (`sharedWith`): one or the other.
 *
 * Anyone may have technical secrets. An admin's also go in the instance .env (every new agent gets
 * them, the main agent included); a member's never do: the app keeps a sealed copy instead, they
 * only reach the agents the member uses, and some names are left to admins (`reservedForAdmins`).
 * Giving someone else's secret to agents only touches the agents the viewer uses.
 */
export async function saveSecret(viewer: { id: string }, key: string, input: { value?: string; agentIds: string[]; shared?: boolean; sharedWith?: string[] }) {
  if (isManaged(key)) throw new HermesError(tr(messages).managed, 400);
  const all = await agents();
  const current = (await buildVault(all)).find((s) => s.key === key);
  const owner = current ? (await ownersOf([key])).get(key) : undefined;
  const mine = !owner || owner.ownerId === viewer.id;
  if (!mine) {
    // Someone else's: hidden unless shared with the viewer, and then only given to more or fewer agents.
    if (!sharedTo(owner, viewer.id)) throw new HermesError(tr(messages).taken, 409);
    if (input.value !== undefined || input.shared !== undefined || input.sharedWith !== undefined) throw new HermesError(tr(messages).notYours(owner.ownerName), 403);
  }
  const admin = await isAdmin(viewer.id);
  if (!current && !admin && (await reservedForAdmins(key))) throw new HermesError(tr(messages).reserved, 403);

  const instance = !!current?.instance || (mine && admin);
  const value = input.value ?? (current ? await currentValue(all, current, owner) : undefined);
  if (value === undefined) throw new HermesError(tr(messages).notFound, 404);

  // The agents the viewer doesn't use keep it as they are; outside the instance .env, the main agent can't have it.
  const allowed = await allowedAgents(viewer.id, admin, all);
  const kept = (current?.agents ?? []).filter((id) => !allowed.has(id));
  const wanted = [...kept, ...input.agentIds.filter((id) => allowed.has(id))].filter((id) => instance || !all.some((a) => a.id === id && isDefaultProfile(a.profile)));
  await apply(all, current, key, value, wanted, input.value !== undefined, instance);

  if (mine) {
    const shared = input.shared ?? owner?.shared ?? false;
    const sharedWith = shared ? [] : input.sharedWith !== undefined ? await otherPeople(viewer.id, input.sharedWith) : (owner?.sharedWith ?? []);
    const sealed = instance ? null : input.value !== undefined ? seal(value) : (owner?.value ?? seal(value));
    await db
      .insert(technicalSecret)
      .values({ key, ownerId: viewer.id, shared, sharedWith, value: sealed })
      .onConflictDoUpdate({ target: technicalSecret.key, set: { ownerId: viewer.id, shared, sharedWith, value: sealed, updatedAt: new Date() } });
  }
}

async function deleteEverywhere(all: Agents, key: string) {
  for (const p of ["default", ...agentProfiles(all)]) await remove(p, key);
}

/** Removes the credential from the instance and from every agent: its owner only (or the app itself). */
export async function deleteSecret(viewer: SecretViewer, key: string) {
  if (isManaged(key)) throw new HermesError(tr(messages).managed, 400);
  if (viewer) {
    const owner = (await othersKeys(viewer, [key])).get(key);
    if (owner) {
      const visible = sharedTo(owner, viewer.id);
      throw new HermesError(visible ? tr(messages).notYours(owner.ownerName) : tr(messages).notFound, visible ? 403 : 404);
    }
  }
  await deleteEverywhere(await agents(), key);
  await db.delete(technicalSecret).where(eq(technicalSecret.key, key));
}

/* ---------- developer view: the instance .env as text ---------- */

/** Unquotes a .env value the way python-dotenv (Hermes) reads it, for the common cases. */
function unquote(raw: string) {
  const v = raw.trim();
  const q = v[0];
  if ((q === '"' || q === "'") && v.length >= 2 && v.endsWith(q)) {
    const inner = v.slice(1, -1);
    return q === '"' ? inner.replace(/\\(["\\])/g, "$1").replace(/\\n/g, "\n") : inner;
  }
  // Unquoted: an inline comment starts at " #".
  return v.replace(/\s+#.*$/, "");
}

export type EnvLine = { line: number; key: string; value: string };

/** Parses a .env text; `errors` lists the lines that aren't NAME=value. */
export function parseEnv(text: string) {
  const entries: EnvLine[] = [];
  const errors: { line: number; text: string }[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const l = raw.trim();
    if (!l || l.startsWith("#")) return;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(l);
    if (!m) errors.push({ line: i + 1, text: l });
    else entries.push({ line: i + 1, key: m[1]!, value: unquote(m[2]!) });
  });
  return { entries, errors };
}

/** Quotes a value only when a .env reader would otherwise misread it. */
export const quote = (v: string) => (/^[^\s"'#\\]*$/.test(v) ? v : `"${v.replace(/(["\\])/g, "\\$1")}"`);

/** The first of `keys` set in the instance .env, in clear, for the API's own use (never sent to a client). */
export async function instanceSecret(...keys: string[]) {
  const file = await readFile(join(env.HERMES_HOME, ".env"), "utf8").catch(() => "");
  const values = new Map(parseEnv(file).entries.map((e) => [e.key, e.value]));
  for (const key of keys) {
    const value = values.get(key)?.trim();
    if (value) return value;
  }
  return null;
}

/** The viewer's own credentials of the instance .env, in clear: NAME=value per line. */
export async function rawVault(viewer: { id: string }) {
  const visible = (await listVault(viewer)).filter((s) => s.instance && s.mine).map((s) => s.key);
  const file = await readFile(join(env.HERMES_HOME, ".env"), "utf8").catch(() => "");
  const values = new Map(parseEnv(file).entries.map((e) => [e.key, e.value]));
  return visible
    .filter((k) => values.has(k))
    .map((k) => `${k}=${quote(values.get(k)!)}`)
    .join("\n");
}

/**
 * Applies the viewer's edited .env text: new names go to every agent (and are
 * theirs), changed values are rewritten where the credential already is,
 * missing names are deleted everywhere. Someone else's names are refused, and
 * only the viewer's own can go missing. Returns what changed.
 */
export async function saveRaw(viewer: { id: string }, text: string) {
  const { entries, errors } = parseEnv(text);
  const t = tr(messages);
  if (errors.length) throw new HermesError(t.badLine(errors[0]!.line), 400);
  const seen = new Set<string>();
  for (const e of entries) {
    if (isManaged(e.key)) throw new HermesError(t.managedLine(e.line, e.key), 400);
    if (seen.has(e.key)) throw new HermesError(t.duplicate(e.line, e.key), 400);
    if (!e.value) throw new HermesError(t.emptyValue(e.line, e.key), 400);
    seen.add(e.key);
  }

  const all = await agents();
  const vault = await buildVault(all);
  const others = await othersKeys(viewer, vault.map((s) => s.key));
  const taken = entries.find((e) => others.has(e.key));
  if (taken) throw new HermesError(t.notYoursLine(taken.line, taken.key), 400);
  const file = await readFile(join(env.HERMES_HOME, ".env"), "utf8").catch(() => "");
  const values = new Map(parseEnv(file).entries.map((e) => [e.key, e.value]));
  const byKey = new Map(vault.map((s) => [s.key, s]));
  const changes = { added: [] as string[], updated: [] as string[], removed: [] as string[] };

  for (const e of entries) {
    const current = byKey.get(e.key);
    if (!current) {
      await apply(all, undefined, e.key, e.value, all.map((a) => a.id), true, true);
      await db
        .insert(technicalSecret)
        .values({ key: e.key, ownerId: viewer.id })
        .onConflictDoUpdate({ target: technicalSecret.key, set: { ownerId: viewer.id, shared: false, sharedWith: [], value: null, updatedAt: new Date() } });
      changes.added.push(e.key);
    } else if (!current.instance || values.get(e.key) !== e.value) {
      await apply(all, current, e.key, e.value, current.agents, true, true);
      changes.updated.push(e.key);
    }
  }
  // Only what the developer view showed (the viewer's own) can be removed from it.
  for (const s of vault) {
    if (s.instance && values.has(s.key) && !seen.has(s.key) && !others.has(s.key)) {
      await deleteEverywhere(all, s.key);
      await db.delete(technicalSecret).where(eq(technicalSecret.key, s.key));
      changes.removed.push(s.key);
    }
  }
  return changes;
}
