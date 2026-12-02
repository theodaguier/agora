import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { clearAgentConnectorValues, saveAgentConnectorValues } from "./agent-mcp-env";
import { ownValuesOfProfile, ownVariables } from "./connector-values";
import { db, schema } from "./db";
import { engineMcp, toEngineServer } from "./engine-mcp";
import { env } from "./env";
import { refreshAgentMcp, setAgentMcp } from "./hermes-admin";
import { isManaged, parseEnv } from "./vault";

// env is parsed once for the whole run: point it at a scratch instance, never the real one.
const home = mkdtempSync(join(tmpdir(), "agora-connector-values-"));
const realHome = env.HERMES_HOME;
env.HERMES_HOME = home;
afterAll(() => {
  env.HERMES_HOME = realHome;
});

// A local connector that only starts with an account and a password other than "wrong".
const sdk = (path: string) => fileURLToPath(import.meta.resolve(`@modelcontextprotocol/sdk/${path}`));
const script = join(home, "acme-server.mjs");
writeFileSync(
  script,
  `import { McpServer } from ${JSON.stringify(sdk("server/mcp.js"))};
import { StdioServerTransport } from ${JSON.stringify(sdk("server/stdio.js"))};
if (!process.env.ACME_USER || process.env.ACME_PASSWORD === "wrong") {
  console.error("login refused for " + process.env.ACME_USER);
  process.exit(1);
}
const server = new McpServer({ name: "acme", version: "1" });
server.tool("ping", async () => ({ content: [{ type: "text", text: "ok" }] }));
await server.connect(new StdioServerTransport());
`,
);

const instance = (host: string, password: string) => {
  writeFileSync(
    join(home, "config.yaml"),
    `mcp_servers:\n  acme:\n    command: ${JSON.stringify(process.execPath)}\n    args: [${JSON.stringify(script)}]\n    env:\n      ACME_HOST: ${host}\n      ACME_USER: shared@example.com\n      ACME_PASSWORD: \${ACME_PASSWORD}\n`,
  );
  writeFileSync(join(home, ".env"), `ACME_PASSWORD=${password}\n`);
};

const profile = (name: string) => {
  const dir = join(home, "profiles", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "config.yaml"), "");
  writeFileSync(join(dir, ".env"), "API_SERVER_KEY=k\n");
  return dir;
};

const envOf = (dir: string) => new Map(parseEnv(readFileSync(join(dir, ".env"), "utf8")).entries.map((e) => [e.key, e.value]));
const declarationOf = async (dir: string) => {
  const { parse } = await import("yaml");
  return parse(readFileSync(join(dir, "config.yaml"), "utf8")).mcp_servers?.acme;
};

const password = 'p@ss "w#rd\\';

describe("a bot's own connector values on Hermes", () => {
  test("its copy of the declaration points at its own values, without the instance's password", async () => {
    instance("acme.example", "instance-secret");
    const dir = profile("bot-hermes");
    await setAgentMcp("bot-hermes", "acme", true, { ACME_USER: "alice@example.com", ACME_PASSWORD: password });
    const values = envOf(dir);
    expect(values.get("AGORA_OWN_ACME__ACME_USER")).toBe("alice@example.com");
    expect(values.get("AGORA_OWN_ACME__ACME_PASSWORD")).toBe(password);
    expect(values.get("API_SERVER_KEY")).toBe("k");
    expect(values.has("ACME_PASSWORD")).toBe(false);
    expect(await declarationOf(dir)).toMatchObject({
      enabled: true,
      env: { ACME_HOST: "acme.example", ACME_USER: "${AGORA_OWN_ACME__ACME_USER}", ACME_PASSWORD: "${AGORA_OWN_ACME__ACME_PASSWORD}" },
    });
  });

  test("they survive a reconfiguration of the instance's connector", async () => {
    instance("acme.new.example", "rotated");
    await refreshAgentMcp("acme", new Map([["bot-hermes", { ACME_USER: "alice@example.com", ACME_PASSWORD: password }]]));
    const dir = join(home, "profiles", "bot-hermes");
    expect(envOf(dir).get("AGORA_OWN_ACME__ACME_PASSWORD")).toBe(password);
    expect(envOf(dir).has("ACME_PASSWORD")).toBe(false);
    expect((await declarationOf(dir)).env).toEqual({
      ACME_HOST: "acme.new.example",
      ACME_USER: "${AGORA_OWN_ACME__ACME_USER}",
      ACME_PASSWORD: "${AGORA_OWN_ACME__ACME_PASSWORD}",
    });
  });

  test("without them, the bot is back on the instance's values and its copies are gone", async () => {
    await setAgentMcp("bot-hermes", "acme", true, {});
    const dir = join(home, "profiles", "bot-hermes");
    const values = envOf(dir);
    expect([...values.keys()].some((k) => k.startsWith("AGORA_OWN_"))).toBe(false);
    expect(values.get("ACME_PASSWORD")).toBe("rotated");
    expect((await declarationOf(dir)).env).toEqual({ ACME_HOST: "acme.new.example", ACME_USER: "shared@example.com", ACME_PASSWORD: "${ACME_PASSWORD}" });
  });

  test("the instance's vault leaves the copies alone", () => {
    expect(isManaged("AGORA_OWN_ACME__ACME_PASSWORD")).toBe(true);
    expect(isManaged("ACME_PASSWORD")).toBe(false);
  });
});

describe("a bot's own connector values on the other engines", () => {
  test("replace the instance's for the variables the connector declares, even one the instance lacks", () => {
    const cfg = { command: "npx", env: { ACME_USER: "shared@example.com", ACME_PASSWORD: "${MISSING}" } };
    expect(toEngineServer("acme", cfg, new Map(), { ACME_PASSWORD: "mine", OTHER: "ignored" })?.env).toEqual({ ACME_USER: "shared@example.com", ACME_PASSWORD: "mine" });
    // Without them, a variable missing on the instance leaves the connector out.
    expect(toEngineServer("acme", cfg, new Map())).toBeNull();
  });
});

describe.skipIf(process.env.AGORA_DB_TESTS !== "1")("a bot's own connector values kept by Agora", () => {
  const p = crypto.randomUUID().slice(0, 8);
  const bot = `${p}-bot`;
  const botProfile = `bot-${p}`;
  let dir = "";

  beforeAll(async () => {
    const result = await db.execute<{ name: string }>(sql`select current_database() as name`);
    if (result[0]?.name !== "agora_test") throw new Error("Database tests require an isolated database named agora_test");
    await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await db.insert(schema.agent).values({ id: bot, name: "Bot", hermesProfile: botProfile, avatarShape: "circle" as never, avatarColor: "blue" });
    instance("acme.example", "instance-secret");
    dir = profile(botProfile);
  }, 60_000);

  afterAll(async () => {
    await db.delete(schema.agent).where(eq(schema.agent.id, bot));
  });

  test("refuses values the connector can't start with, and keeps nothing", async () => {
    await expect(saveAgentConnectorValues(bot, "acme", { ACME_USER: "alice@example.com", ACME_PASSWORD: "wrong" })).rejects.toThrow("login refused");
    expect((await ownVariables(bot)).size).toBe(0);
    expect(readFileSync(join(dir, "config.yaml"), "utf8")).toBe("");
  }, 30_000);

  test("refuses a variable the connector doesn't declare", async () => {
    await expect(saveAgentConnectorValues(bot, "acme", { OTHER: "x" })).rejects.toThrow("OTHER");
  });

  test("keeps them sealed, turns the connector on, and every engine gets them", async () => {
    await saveAgentConnectorValues(bot, "acme", { ACME_USER: "alice@example.com", ACME_PASSWORD: password, ACME_HOST: "" });
    const rows = await db.select().from(schema.agentConnectorValue).where(eq(schema.agentConnectorValue.agentId, bot));
    expect(rows.map((r) => r.variable).sort()).toEqual(["ACME_PASSWORD", "ACME_USER"]);
    expect(rows.some((r) => r.secret.includes("alice") || r.secret.includes("p@ss"))).toBe(false);
    expect((await ownValuesOfProfile(botProfile)).get("acme")).toEqual({ ACME_USER: "alice@example.com", ACME_PASSWORD: password });
    // Hermes: the profile's files.
    expect(envOf(dir).get("AGORA_OWN_ACME__ACME_PASSWORD")).toBe(password);
    // Claude Code, Codex, Cursor: the gateway's servers.
    const [server] = (await engineMcp(botProfile)).servers;
    expect(server?.env).toEqual({ ACME_HOST: "acme.example", ACME_USER: "alice@example.com", ACME_PASSWORD: password });
  }, 30_000);

  test("goes back to the instance's values", async () => {
    await clearAgentConnectorValues(bot, "acme");
    expect((await ownVariables(bot)).size).toBe(0);
    expect([...envOf(dir).keys()].some((k) => k.startsWith("AGORA_OWN_"))).toBe(false);
    expect((await declarationOf(dir)).env.ACME_USER).toBe("shared@example.com");
  });
});
