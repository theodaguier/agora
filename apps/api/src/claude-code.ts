import type { Subprocess } from "bun";
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { env } from "./env";
import type { HermesEvent, ModelInfo, Reasoning } from "./hermes";
import { anthropicModels, newestFirst, type CatalogModel } from "./model-catalog";
import type { EngineUsage } from "./usage";
import { activeClaudeAccountId, claudeCodeEnv } from "./claude-accounts";
import { readLines } from "./lines";
import { claudeMcpConfig, noMcp, type EngineMcp } from "./engine-mcp";
import { BROWSER_SERVER, type EngineBrowser } from "./engine-browser";
import { AGORA_SERVER } from "./engine-tools";

/** Claude Code's built-in schedulers, refused to the bots. */
const ENGINE_SCHEDULERS = ["CronCreate", "CronDelete", "CronList", "RemoteTrigger", "ScheduleWakeup"];

/**
 * Claude Code engine: the official `claude -p` binary, on its owner's Claude
 * subscription: the machine's login or one of the accounts added in
 * Settings › Models (claude-accounts.ts).
 *
 * A subscription is personal: the engine is only offered to its owner
 * (CLAUDE_CODE_OWNER_EMAIL), in their private conversations. Other
 * employees and groups stay on Hermes.
 */
export const CLAUDE_CODE_PROVIDER = "claude-code";
export const CLAUDE_CODE_LABEL = "Claude Code (abonnement personnel)";

const MODELS_TTL = 10 * 60_000;
/** Per account (the plan decides the models), "" for the machine's login. */
const modelsCache = new Map<string, { at: number; models: Promise<ModelInfo[]> }>();
/** Last list built per account: served when a refresh fails, so one bad spawn doesn't hide the section. */
const lastModels = new Map<string, ModelInfo[]>();
/** Claude Code aliases ("opus[1m]", "sonnet"…) and the model each one points to today. */
let aliases = new Map<string, string>();

/**
 * Claude models the subscription can use, by exact version: the ones Claude Code
 * offers in its `/model` menu (the `initialize` control request, the one the Agent
 * SDK uses), completed with the Anthropic models of the public models.dev registry,
 * which `--model` accepts too. Both lists are fetched, not written here. Cached for
 * a few minutes, for the active account.
 */
export async function claudeCodeModels(): Promise<ModelInfo[]> {
  const account = (await activeClaudeAccountId()) ?? "";
  const cached = modelsCache.get(account);
  if (cached && Date.now() - cached.at <= MODELS_TTL) return cached.models;
  const models = fetchModels().then(
    (list) => (lastModels.set(account, list), list),
    (err) => {
      // Failure: no cache, retry on the next call; meanwhile the last known list, if any.
      modelsCache.delete(account);
      const last = lastModels.get(account);
      if (last) {
        console.error("claude code: models refresh failed, serving the last list", err);
        return last;
      }
      throw err;
    },
  );
  modelsCache.set(account, { at: Date.now(), models });
  return models;
}

/** Exact model behind a Claude Code alias stored by an older thread ("opus[1m]" → "claude-opus-5-5[1m]"). */
export const resolveClaudeCodeModel = (id: string) => aliases.get(id) ?? id;

type MenuModel = {
  value: string;
  resolvedModel?: string;
  displayName?: string;
  description?: string;
  supportsAdaptiveThinking?: boolean;
  supportsEffort?: boolean;
  supportedEffortLevels?: string[];
  supportsFastMode?: boolean;
};

const ONE_M = "[1m]";
const baseId = (id: string) => (id.endsWith(ONE_M) ? id.slice(0, -ONE_M.length) : id);

async function fetchModels(): Promise<ModelInfo[]> {
  const [menu, catalog] = await Promise.all([
    menuModels(),
    anthropicModels().catch((err) => (console.error("claude code: models.dev catalog", err), [] as CatalogModel[])),
  ]);
  const byId = new Map(catalog.map((m) => [m.id, m]));
  // "default" is Claude Code's default choice, not a model.
  const offered = menu.filter((m) => m.value && m.value !== "default");
  aliases = new Map(offered.filter((m) => m.resolvedModel && m.resolvedModel !== m.value).map((m) => [m.value, m.resolvedModel!]));

  const effortsOf = (m: MenuModel | undefined) => (m?.supportsEffort && m.supportedEffortLevels?.length ? m.supportedEffortLevels : undefined);
  // The model "default" stands for, and the levels `--effort` takes on the models the menu doesn't list.
  const fallback = menu.find((m) => m.value === "default");
  const ladder = effortsOf(fallback) ?? effortsOf(offered.find((m) => effortsOf(m)));

  const models = new Map<string, ModelInfo & { released?: string }>();
  for (const m of offered) {
    const id = m.resolvedModel ?? m.value;
    const known = byId.get(baseId(id));
    const efforts = effortsOf(m);
    models.set(id, {
      id,
      reasoning: !!m.supportsAdaptiveThinking,
      ...(efforts && { efforts }),
      ...(m.supportsFastMode && { fast: true }),
      ...(fallback?.resolvedModel === id && { default: true }),
      label: label(id, known?.name ?? m.displayName ?? id),
      description: m.description,
      released: known?.release_date,
    });
  }
  const bases = new Set([...models.keys()].map(baseId));
  for (const m of catalog) {
    // "(latest)" entries are undated aliases of a dated one listed too.
    if (bases.has(m.id) || /\(latest\)/i.test(m.name)) continue;
    // Outside the menu, nothing says which levels it takes: the menu's, when it thinks.
    models.set(m.id, { id: m.id, reasoning: !!m.reasoning, ...(m.reasoning && ladder && { efforts: ladder }), label: label(m.id, m.name), released: m.release_date });
  }
  return (await newestFirst([...models.values()], (m) => m.released)).map(({ released: _, ...m }) => m);
}

/** "Claude Opus 5.5" + "[1m]" → "Opus 5.5, 1M". */
const label = (id: string, name: string) => `${name.replace(/^Claude\s+/i, "")}${id.endsWith(ONE_M) ? ", 1M" : ""}`;

/** The `/model` menu of the Claude Code signed in on this machine. */
async function menuModels(): Promise<MenuModel[]> {
  const cwd = await workspace();
  const proc = Bun.spawn(
    [env.CLAUDE_CODE_BIN, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--setting-sources", "project", "--strict-mcp-config"],
    { cwd, env: await claudeCodeEnv(), stdin: "pipe", stdout: "pipe", stderr: "ignore" },
  );
  const timer = setTimeout(() => proc.kill(), 30_000);
  try {
    proc.stdin.write(`${JSON.stringify({ type: "control_request", request_id: "agora-models", request: { subtype: "initialize" } })}\n`);
    proc.stdin.flush();
    for await (const line of readLines(proc.stdout)) {
      let ev: any;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (ev.type !== "control_response" || ev.response?.request_id !== "agora-models") continue;
      if (ev.response.subtype !== "success") throw new Error(`Claude Code: ${ev.response.error ?? "initialize refused"}`);
      return ev.response.response?.models ?? [];
    }
    throw new Error("Claude Code did not return the model list");
  } finally {
    clearTimeout(timer);
    proc.kill();
  }
}

/**
 * `--effort`, and the fast mode: `-p` only turns it on when the flag settings ask for it
 * (otherwise "sdk_opt_in_required"), which `--setting-sources project` leaves in force.
 */
export const reasoningArgs = (r: Reasoning | undefined) => [...(r?.effort ? ["--effort", r.effort] : []), ...(r?.fast ? ["--settings", JSON.stringify({ fastMode: true })] : [])];

export async function workspace() {
  const cwd = env.CLAUDE_CODE_CWD || join(homedir(), ".agora", "claude-code");
  await mkdir(cwd, { recursive: true });
  return cwd;
}

/**
 * Claude Code runs on the host's `claude` login, the owner's own subscription: offered to the owner in
 * every conversation (direct or group), and only turns the owner starts use it — anyone else's turn in a
 * group goes to the bot's Hermes model, so the subscription is never used on someone else's behalf.
 */
export function canUseClaudeCode(user: { email: string } | null | undefined) {
  const owner = env.CLAUDE_CODE_OWNER_EMAIL.trim().toLowerCase();
  return !!owner && user?.email.toLowerCase() === owner;
}

export const isClaudeCodeModel = (model: string | null | undefined) => !!model?.startsWith(`${CLAUDE_CODE_PROVIDER}::`);

/** Claude Code requires a session UUID: derived deterministically from the Agora session id. */
function sessionUuid(key: string) {
  const h = createHash("sha256").update(`agora-claude-code:${key}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Where Claude Code keeps its conversations on the server, one folder per working directory. */
export const claudeProjectsDir = () => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects");

/** The file of a Claude Code conversation on the server; null when it has none. */
export async function sessionLog(id: string) {
  const projects = claudeProjectsDir();
  for await (const log of new Bun.Glob(`*/${id}.jsonl`).scan({ cwd: projects, onlyFiles: true })) return join(projects, log);
  return null;
}

/** An existing session is resumed (--resume); otherwise it is created under this id (--session-id). */
export async function sessionExists(id: string) {
  return !!(await sessionLog(id));
}

/** The folder of a working directory's conversations: its real path, every other character than a letter or digit a dash. */
export const projectSlug = (realCwd: string) => realCwd.replace(/[^a-zA-Z0-9]/g, "-");

/**
 * Where Claude Code writes what a tool returned as a file (an image from a connector):
 * `projects/<workspace>/<session>/tool-results/`, for this conversation's session only.
 */
export async function claudeToolResultDirs(sessionKey: string) {
  const projects = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects");
  const dirs: string[] = [];
  for await (const log of new Bun.Glob(`*/${sessionUuid(sessionKey)}.jsonl`).scan({ cwd: projects, onlyFiles: true })) {
    dirs.push(join(projects, log.replace(/\.jsonl$/, ""), "tool-results"));
  }
  return dirs;
}

type ContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

function imageBlock(dataUrl: string): ContentBlock | null {
  const m = dataUrl.match(/^data:(image\/[\w.+-]+);base64,(.+)$/);
  return m ? { type: "image", source: { type: "base64", media_type: m[1]!, data: m[2]! } } : null;
}

export async function* claudeCodeChat(opts: {
  /** Agora session id (the same as for Hermes): one Claude Code session per conversation. */
  sessionKey: string;
  text: string;
  images?: string[];
  model: string;
  /** Its effort (`--effort`) and fast mode, as chosen for the thread. */
  reasoning?: Reasoning;
  system?: string;
  /** Directories the agent works in besides its workspace (attachments, the conversation's outbox). */
  readDirs?: string[];
  /** The bot's connectors (engine-mcp.ts). */
  mcp?: EngineMcp;
  /** Its web browser (engine-browser.ts). */
  browser?: EngineBrowser | null;
  /** Agora's own tools: its triggers, the vault (engine-tools.ts). */
  tools?: { url: string; token: string } | null;
  signal?: AbortSignal;
}): AsyncGenerator<HermesEvent> {
  const cwd = await workspace();
  const sessionId = sessionUuid(opts.sessionKey);
  const mcp = await claudeMcpConfig(opts.mcp ?? noMcp(), {
    ...(opts.browser && { [BROWSER_SERVER]: { type: "stdio", ...opts.browser } }),
    // In the config file, never in the arguments: its token would show in the process list.
    ...(opts.tools && { [AGORA_SERVER]: { type: "http", url: opts.tools.url, headers: { Authorization: `Bearer ${opts.tools.token}` } } }),
  });
  // Pre-approved anyway in bypass mode; kept so a run switched back to a stricter mode still has them.
  const allowed = [...env.CLAUDE_CODE_ALLOWED_TOOLS.split(/[\s,]+/).filter(Boolean), ...mcp.allowed, ...(opts.browser ? [`mcp__${BROWSER_SERVER}`] : []), ...(opts.tools ? [`mcp__${AGORA_SERVER}`] : [])];
  const args = [
    env.CLAUDE_CODE_BIN,
    "-p",
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--model", opts.model,
    ...reasoningArgs(opts.reasoning),
    // It acts on its own, as the code sessions do: in -p nothing can be confirmed, so anything asked is refused.
    "--allow-dangerously-skip-permissions",
    "--permission-mode", "bypassPermissions",
    // None of the owner's hooks, CLAUDE.md or personal MCP servers: only what the app provides.
    "--setting-sources", "project",
    "--strict-mcp-config",
    ...mcp.args,
    ...((await sessionExists(sessionId)) ? ["--resume", sessionId] : ["--session-id", sessionId]),
    ...(opts.system ? ["--append-system-prompt", opts.system] : []),
    ...(allowed.length ? ["--allowedTools", ...allowed] : []),
    // Claude Code's own schedulers live in this process or the owner's cloud account, not in Agora: the bot wakes itself with its triggers (trigger-tools.ts).
    "--disallowedTools", ...ENGINE_SCHEDULERS,
    ...[...new Set(opts.readDirs ?? [])].flatMap((d) => ["--add-dir", d]),
  ];

  let proc: Subprocess<"pipe", "pipe", "pipe">;
  try {
    proc = Bun.spawn(args, { cwd, env: await claudeCodeEnv(), stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  } catch (err) {
    await mcp.dispose();
    throw err;
  }
  const abort = () => proc.kill();
  opts.signal?.addEventListener("abort", abort, { once: true });

  const content: ContentBlock[] = [
    { type: "text", text: opts.text },
    ...(opts.images ?? []).map(imageBlock).filter((b): b is ContentBlock => !!b),
  ];
  proc.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`);
  proc.stdin.end();

  let result: ClaudeResult | null = null;
  const text = replyText();
  try {
    for await (const line of readLines(proc.stdout)) {
      let ev: any;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (ev.type === "stream_event") {
        const e = ev.event;
        const delta = text(e);
        if (delta) {
          yield { type: "delta", text: delta };
        } else if (e?.type === "content_block_start" && e.content_block?.type === "tool_use") {
          yield { type: "tool", name: String(e.content_block.name ?? "outil"), status: "running" };
        }
      } else if (ev.type === "result") {
        result = ev;
      }
    }
    const code = await proc.exited;
    // Even when interrupted: tokens spent until then were billed.
    if (result) yield { type: "usage", usage: resultUsage(result, opts.model) };
    if (opts.signal?.aborted) return;
    if (result?.is_error) throw new Error(`Claude Code: ${result.result ?? "error"}`);
    if (code !== 0) throw new Error(`Claude Code (code ${code}): ${(await new Response(proc.stderr).text()).slice(0, 500)}`);
  } finally {
    opts.signal?.removeEventListener("abort", abort);
    if (proc.exitCode === null) proc.kill();
    await mcp.dispose();
  }
}

/**
 * The reply's text from the stream's events. Each text block is a message of its own, written between
 * two tool calls ("I look for… ", then "Nothing found…"): a new one after some text starts a paragraph,
 * as Codex's messages do (codex.ts), instead of running on from the last sentence ("navigateur.Aucun").
 */
export function replyText() {
  let wrote = false;
  let fresh = false;
  return (e: any): string | null => {
    if (e?.type === "content_block_start" && e.content_block?.type === "text") fresh = true;
    if (e?.type !== "content_block_delta" || e.delta?.type !== "text_delta" || !e.delta.text) return null;
    const text = `${fresh && wrote ? "\n\n" : ""}${e.delta.text}`;
    fresh = false;
    wrote = true;
    return text;
  };
}

export type ClaudeResult = {
  is_error?: boolean;
  result?: string;
  usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
  total_cost_usd?: number;
  modelUsage?: Record<string, { inputTokens?: number; outputTokens?: number; cacheReadInputTokens?: number; cacheCreationInputTokens?: number; costUSD?: number }>;
};

/**
 * This run's usage, from the `result` event. Only `usage` is the run's own: `modelUsage` and
 * `total_cost_usd` add up the whole Claude Code session, restored on `--resume`, so recording them
 * on every run counted the session again and again. The run goes to the session's main model
 * (most tokens in `modelUsage`); its cost is the session's, prorated to the run's tokens (only
 * used when no price is known for the model).
 */
export function resultUsage(result: ClaudeResult, model: string): EngineUsage[] {
  const u = result.usage ?? {};
  const run = {
    inputTokens: u.input_tokens ?? 0,
    outputTokens: u.output_tokens ?? 0,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
  };
  const sum = (t: { inputTokens?: number; outputTokens?: number; cacheReadInputTokens?: number; cacheCreationInputTokens?: number }) =>
    (t.inputTokens ?? 0) + (t.outputTokens ?? 0) + (t.cacheReadInputTokens ?? 0) + (t.cacheCreationInputTokens ?? 0);
  const perModel = Object.entries(result.modelUsage ?? {});
  const session = perModel.reduce((a, [, t]) => a + sum(t), 0);
  const main = perModel.sort(([, a], [, b]) => sum(b) - sum(a))[0]?.[0] ?? model;
  const runTokens = run.inputTokens + run.outputTokens + run.cacheReadTokens + run.cacheWriteTokens;
  const costUsd = session > 0 ? ((result.total_cost_usd ?? 0) * Math.min(runTokens, session)) / session : (result.total_cost_usd ?? 0);
  return [{ model: main, ...run, costUsd }];
}
