import { eq } from "drizzle-orm";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { Subprocess } from "bun";
import type { CodeMachineChoice, CodeMachineTools } from "@agora/core";
import { branchBusyError, githubEnv, githubToken, type GitPlace } from "./code-git";
import { db, schema } from "./db";
import { deviceConnected } from "./local-browser";
import { childEnv } from "./harden";
import { workspace } from "./claude-code";
import { openSsh, SshError, type SshAccess } from "./ssh";

/**
 * Code sessions on a machine of Settings › Machines instead of the server (`code_session.host_id`).
 *
 * Agora still drives the agent: the same `claude -p` (or Codex, Cursor) and the same stream-json
 * protocol, only started through `ssh` in a directory of the machine. What the session does on its
 * files (git, the credentials, the files joined to its instructions) goes through ssh as well.
 *
 * The machine's Orca (orca.dev) holds the worktrees: each session on a repository gets one with
 * `orca worktree create`, so it shows in Orca's sidebar on that machine, with a card whose status and
 * comment Agora keeps up to date (in progress while it runs, in review once it answered, completed
 * once its pull request is merged). The agents run on the machine's own logins (`claude`, `codex`).
 *
 * One ssh-agent and one multiplexed connection per machine (ControlMaster), kept a few minutes after
 * its last use: a git state is read in a dozen commands, each one would open its own connection.
 * The runs get a connection of their own, so that a run outlives a master that was let go.
 */

export type HostRow = typeof schema.sshHost.$inferSelect;

export class MachineError extends Error {}

/* ---------- connections ---------- */

const IDLE_MS = 5 * 60_000;

type Held = { access: Promise<SshAccess>; timer: ReturnType<typeof setTimeout> | null; uses: number };
const held = new Map<string, Held>();

/** The machine's ssh access, opened once and let go IDLE_MS after its last use. */
async function withAccess<T>(h: HostRow, fn: (access: SshAccess) => Promise<T>): Promise<T> {
  if (!h.hostKeys) throw new MachineError(`${h.name} was never tested: its host key isn't pinned.`);
  // Keyed by its address too: a Mac's tunnel (code-device.ts) gets another port at each connection.
  const key = `${h.id}@${h.host}:${h.port}`;
  let entry = held.get(key);
  if (!entry) {
    entry = { access: openSsh([h]), timer: null, uses: 0 };
    held.set(key, entry);
    // It failed to open: the next use tries again.
    entry.access.catch(() => held.get(key) === entry && held.delete(key));
  }
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = null;
  entry.uses++;
  const e = entry;
  try {
    return await fn(await e.access);
  } finally {
    e.uses--;
    if (!e.uses) {
      e.timer = setTimeout(() => {
        if (held.get(key) !== e || e.uses) return;
        held.delete(key);
        void e.access.then((a) => a.dispose()).catch(() => {});
      }, IDLE_MS);
      e.timer.unref?.();
    }
  }
}

const sshBin = () => Bun.which("ssh") ?? "/usr/bin/ssh";

/** Common options: never a prompt, the master kept a minute after its last channel. */
const sshArgs = (access: SshAccess, h: HostRow, mux: boolean, extra: string[] = []) => [
  sshBin(),
  ...extra,
  "-F",
  access.config,
  "-T",
  "-o",
  "BatchMode=yes",
  "-o",
  "ConnectTimeout=15",
  ...(mux ? ["-o", "ControlMaster=auto", "-o", `ControlPath=${access.config.replace(/config$/, "cm-%C")}`, "-o", "ControlPersist=60"] : ["-o", "ControlPath=none"]),
  "--",
  h.name,
];

/** A string as one word of a POSIX shell. */
export const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

/**
 * What the machine runs: the user's login shell (its .zprofile puts Homebrew on PATH), with the
 * usual install directories first (a non-interactive login shell skips .zshrc, where ~/.local/bin
 * often is).
 */
export const remoteCommand = (script: string) =>
  `exec "\${SHELL:-/bin/sh}" -lc ${q(`PATH="${USER_BINS}:$PATH"; export PATH; ${script}`)}`;

/**
 * Where agent CLIs get installed for a user, which an interactive shell's .zshrc often adds (npm's
 * prefix, bun, volta, cargo): never run interactively, its output would mix with the agent's.
 */
const USER_BINS = ["$HOME/.local/bin", "$HOME/.npm-global/bin", "$HOME/.bun/bin", "$HOME/.volta/bin", "$HOME/.cargo/bin", "/opt/homebrew/bin", "/usr/local/bin"].join(":");

export type RemoteOut = { code: number | null; stdout: string; stderr: string };

/**
 * Agora's own server as a target of the Orca helpers below (server-orca.ts): its Orca makes the
 * worktrees of the sessions that run here, the rest of those sessions stays as it always was.
 */
export const SERVER_ID = "server";
export const serverTarget = { id: SERVER_ID, name: "Agora", host: "127.0.0.1", port: 0, username: "", hostKeys: "local", codeTools: null, deviceUserId: null } as unknown as HostRow;

/** Runs a shell script on the machine and waits for it. `stdin`: written to it, then closed. */
export async function runOn(h: HostRow, script: string, opts: { stdin?: string | Uint8Array<ArrayBuffer>; timeoutMs?: number } = {}): Promise<RemoteOut> {
  if (h.id === SERVER_ID) {
    const proc = Bun.spawn(["/bin/sh", "-c", script], {
      env: childEnv(),
      stdin: opts.stdin !== undefined ? new Blob([opts.stdin]) : "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: opts.timeoutMs ?? 120_000,
    });
    const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    return { code: proc.signalCode ? null : code, stdout, stderr };
  }
  return withAccess(h, async (access) => {
    const proc = Bun.spawn([...sshArgs(access, h, true), remoteCommand(script)], {
      env: access.env(childEnv()),
      stdin: opts.stdin !== undefined ? new Blob([opts.stdin]) : "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: opts.timeoutMs ?? 120_000,
    });
    const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    return { code: proc.signalCode ? null : code, stdout, stderr };
  });
}

/** Same, failing with the script's own words. */
export async function mustOn(h: HostRow, script: string, opts: { stdin?: string | Uint8Array<ArrayBuffer>; timeoutMs?: number } = {}) {
  const out = await runOn(h, script, opts);
  if (out.code !== 0) throw new MachineError(`${h.name}: ${lastLines(out.stderr || out.stdout) || (out.code === null ? "timed out" : `exit ${out.code}`)}`);
  return out.stdout;
}

const lastLines = (s: string) => s.trim().split("\n").filter(Boolean).slice(-3).join(" ").slice(0, 500);

/**
 * A long-lived process on the machine (a session's run), on a connection of its own, with its
 * stdin and stdout piped. Its shell writes its pid to `pidFile` before becoming the command: it
 * leads its process group (sshd starts it in a session of its own), so `killOn` stops it with
 * everything it started.
 */
export async function spawnOn(h: HostRow, script: string, pidFile: string): Promise<{ proc: Subprocess<"pipe", "pipe", "pipe">; dispose: () => Promise<void> }> {
  if (!h.hostKeys) throw new MachineError(`${h.name} was never tested: its host key isn't pinned.`);
  const access = await openSsh([h]);
  try {
    const proc = Bun.spawn([...sshArgs(access, h, false, ["-o", "ServerAliveCountMax=4"]), remoteCommand(`echo $$ > ${q(pidFile)}; ${script}`)], {
      env: access.env(childEnv()),
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    return { proc, dispose: () => access.dispose() };
  } catch (err) {
    await access.dispose();
    throw err;
  }
}

/** Stops a process `spawnOn` started, and what it started (its process group), then forgets its pid file. */
export async function killOn(h: HostRow, pidFile: string) {
  await runOn(h, `p=$(cat ${q(pidFile)} 2>/dev/null) && [ -n "$p" ] && { kill -TERM -- "-$p" 2>/dev/null || kill -TERM "$p" 2>/dev/null; }; rm -f ${q(pidFile)}`, { timeoutMs: 20_000 }).catch(
    (err) => console.error("machine: kill", err),
  );
}

/* ---------- files ---------- */

/** Writes a file of the machine, only its user may read it, its folder made first. */
export async function writeOn(h: HostRow, path: string, content: string | Uint8Array<ArrayBuffer>, mode = "600") {
  await mustOn(h, `umask 077; mkdir -p "$(dirname ${q(path)})" && cat > ${q(path)}.tmp && chmod ${mode} ${q(path)}.tmp && mv -f ${q(path)}.tmp ${q(path)}`, { stdin: content });
}

const TRANSFER_MS = 60 * 60_000;

/**
 * A large file of the server copied to the machine (a session's conversation can weigh a gigabyte):
 * compressed on the way, streamed, never held in memory, written under a temporary name then renamed.
 */
export async function sendFileTo(h: HostRow, local: string, remote: string) {
  const gzip = Bun.spawn(["gzip", "-c", local], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const script = `umask 077; mkdir -p "$(dirname ${q(remote)})" && gzip -dc > ${q(remote)}.tmp && mv -f ${q(remote)}.tmp ${q(remote)}`;
  const run = (argv: string[], env: Record<string, string | undefined>) =>
    Bun.spawn(argv, { env, stdin: gzip.stdout, stdout: "ignore", stderr: "pipe", timeout: TRANSFER_MS });
  const finish = async (proc: Subprocess<ReadableStream<Uint8Array>, "ignore", "pipe">) => {
    const [code, zipped, err] = await Promise.all([proc.exited, gzip.exited, new Response(proc.stderr).text()]);
    if (zipped !== 0) throw new MachineError(`${h.name}: ${local} could not be read.`);
    if (code !== 0) throw new MachineError(`${h.name}: ${lastLines(err) || `exit ${code}`}`);
  };
  if (h.id === SERVER_ID) return finish(run(["/bin/sh", "-c", script], childEnv()));
  return withAccess(h, (access) => finish(run([...sshArgs(access, h, true), remoteCommand(script)], access.env(childEnv()))));
}

/** The other way: a large file of the machine copied to the server, compressed and streamed. */
export async function fetchFileFrom(h: HostRow, remote: string, local: string) {
  await mkdir(dirname(local), { recursive: true });
  const read = `gzip -c ${q(remote)}`;
  const take = async (source: Subprocess<"ignore", "pipe", "pipe">) => {
    const write = Bun.spawn(["/bin/sh", "-c", `umask 077; gzip -dc > "$0.tmp" && mv -f "$0.tmp" "$0"`, local], { stdin: source.stdout, stdout: "ignore", stderr: "pipe", timeout: TRANSFER_MS });
    const [code, written, err] = await Promise.all([source.exited, write.exited, new Response(source.stderr).text()]);
    if (code !== 0) throw new MachineError(`${h.name}: ${lastLines(err) || `exit ${code}`}`);
    if (written !== 0) throw new MachineError(`${local} could not be written.`);
  };
  if (h.id === SERVER_ID) return take(Bun.spawn(["/bin/sh", "-c", read], { env: childEnv(), stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: TRANSFER_MS }));
  return withAccess(h, (access) =>
    take(Bun.spawn([...sshArgs(access, h, true), remoteCommand(read)], { env: access.env(childEnv()), stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: TRANSFER_MS })),
  );
}

/** A text file of the machine; null when it can't be read. */
export async function readOn(h: HostRow, path: string): Promise<string | null> {
  const out = await runOn(h, `cat ${q(path)}`);
  return out.code === 0 ? out.stdout : null;
}

const homes = new Map<string, string>();

/** The user's home on the machine. */
export async function homeOf(h: HostRow) {
  const known = homes.get(h.id);
  if (known) return known;
  const home = (await mustOn(h, 'printf %s "$HOME"')).trim();
  if (!home.startsWith("/")) throw new MachineError(`${h.name}: no home directory.`);
  homes.set(h.id, home);
  return home;
}

/** Where Agora keeps its sessions' files on the machine (on the server: its sessions' workspace, where their clones already are). */
export const machineRoot = async (h: HostRow) => (h.id === SERVER_ID ? workspace() : `${await homeOf(h)}/.agora`);

/* ---------- which machines ---------- */

export async function machineOf(id: string | null | undefined): Promise<HostRow | null> {
  if (!id) return null;
  const [h] = await db.select().from(schema.sshHost).where(eq(schema.sshHost.id, id));
  return h ?? null;
}

/**
 * A machine sessions may run on: tested (host key pinned) and given to code sessions. `local`: the
 * person's own Mac (code-device.ts), only theirs and only while their app is open.
 */
export async function codeMachine(selector: { id?: string | null; name?: string | null; local?: boolean }, userId?: string | null): Promise<HostRow> {
  const where = selector.local && userId
    ? eq(schema.sshHost.deviceUserId, userId)
    : selector.id
      ? eq(schema.sshHost.id, selector.id)
      : selector.name
        ? eq(schema.sshHost.name, selector.name.trim().toLowerCase())
        : null;
  if (!where) throw new MachineError("No machine given.");
  const [h] = await db.select().from(schema.sshHost).where(where);
  if (!h && selector.local) throw new MachineError("Your Mac isn't connected: open the Agora desktop app on it (Remote Login on).");
  if (!h) throw new MachineError(`No machine named "${selector.name ?? selector.id}".`);
  if (h.deviceUserId && h.deviceUserId !== userId) throw new MachineError(`No machine named "${selector.name ?? selector.id}".`);
  if (h.deviceUserId && !deviceConnected(h.deviceUserId)) throw new MachineError("Your Mac isn't connected: open the Agora desktop app on it.");
  if (!h.codeSessions) throw new MachineError(`${h.name} doesn't take code sessions (Settings › Machines).`);
  if (!h.hostKeys) throw new MachineError(`${h.name} was never tested.`);
  return h;
}

/* ---------- what the machine has ---------- */

const VERSION = /(\d+\.\d+(?:\.\d+)?)/;

/**
 * The agent CLIs and Orca on the machine, and whether Orca's runtime answers (a session's worktree
 * needs it). Saved on the machine: the pickers offer only the engines it has.
 */
export async function probeCodeMachine(h: HostRow): Promise<CodeMachineTools> {
  const script = [
    'v() { command -v "$1" >/dev/null 2>&1 && { "$1" --version 2>/dev/null | head -1; true; } || echo "-"; }',
    'echo "git=$(v git)"',
    'echo "claude=$(v claude)"',
    'echo "codex=$(v codex)"',
    'c=-; for b in cursor-agent agent; do command -v $b >/dev/null 2>&1 && c=$($b --version 2>/dev/null | head -1) && break; done; echo "cursor=$c"',
    'echo "orca=$(v orca)"',
    'command -v orca >/dev/null 2>&1 && orca status --json 2>/dev/null | tr -d "\\n" | sed "s/^/status=/"; echo',
  ].join("; ");
  const out = await runOn(h, script, { timeoutMs: 60_000 });
  if (out.code !== 0 && !out.stdout) throw new MachineError(lastLines(out.stderr) || `${h.name} didn't answer.`);
  const fields = new Map(out.stdout.split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()] as const));
  const version = (key: string) => {
    const v = fields.get(key);
    return v && v !== "-" ? (VERSION.exec(v)?.[1] ?? v.slice(0, 40)) : null;
  };
  let orcaReady = false;
  try {
    const status = JSON.parse(fields.get("status") || "null");
    orcaReady = !!status?.ok && !!status.result?.runtime?.reachable;
  } catch {
    // No status: Orca isn't installed, or its runtime isn't running.
  }
  const tools: CodeMachineTools = {
    git: version("git"),
    claude: version("claude"),
    codex: version("codex"),
    cursor: version("cursor"),
    orca: version("orca"),
    orcaReady,
    checkedAt: new Date().toISOString(),
  };
  await db.update(schema.sshHost).set({ codeTools: tools }).where(eq(schema.sshHost.id, h.id));
  return tools;
}

/** The engine's binary on a machine, as the first word of a shell command (Cursor's CLI has two names). */
export const remoteEngineBin = (engine: "claude" | "codex" | "cursor") => (engine === "cursor" ? '"$(command -v cursor-agent || command -v agent)"' : engine);

/** The engines a machine has, as last probed. */
export const machineEngines = (h: HostRow) => (["claude", "codex", "cursor"] as const).filter((e) => !!h.codeTools?.[e]);

/* ---------- Orca ---------- */

type OrcaWorktree = { id: string; path: string; branch: string; displayName?: string; comment?: string };

/** One Orca CLI call on the machine, its JSON result; fails with Orca's own message. */
export async function orca<T = any>(h: HostRow, args: string[], timeoutMs = 120_000): Promise<T> {
  try {
    return await orcaOnce<T>(h, args, timeoutMs);
  } catch (err) {
    // The server's Orca is supervised by the API (server-orca.ts): nothing to open there.
    if (!(err instanceof OrcaNotRunning) || h.id === SERVER_ID) throw err;
    // Not running (someone's Mac where the app is closed): opened, then asked again.
    await runOn(h, "orca open --json", { timeoutMs: 90_000 });
    return orcaOnce<T>(h, args, timeoutMs);
  }
}

class OrcaNotRunning extends MachineError {}

async function orcaOnce<T>(h: HostRow, args: string[], timeoutMs: number): Promise<T> {
  const out = await runOn(h, `orca ${args.map(q).join(" ")} --json`, { timeoutMs });
  let parsed: any = null;
  try {
    parsed = JSON.parse(out.stdout);
  } catch {
    // Reported below.
  }
  if (!parsed?.ok) {
    const why = parsed?.error?.message ?? parsed?.error?.code ?? (lastLines(out.stderr || out.stdout) || `exit ${out.code}`);
    if (/command not found|orca: not found/i.test(out.stderr)) throw new MachineError(`Orca isn't installed on ${h.name}.`);
    if (/runtime_unavailable|Start the Orca app|not reachable|runtime metadata/i.test(`${parsed?.error?.code ?? ""} ${why}`)) throw new OrcaNotRunning(`Orca isn't running on ${h.name}: start it (orca open, or orca serve as a service).`);
    throw new MachineError(`Orca on ${h.name}: ${why}`);
  }
  return parsed.result as T;
}

/** The repository's clone on the machine, registered in Orca; cloned when missing, fetched otherwise. */
async function orcaRepo(h: HostRow, repo: string, token: string | null, helper: string) {
  const root = await machineRoot(h);
  const clone = `${root}/repos/${repo.toLowerCase()}`;
  // The token comes on stdin, never in the arguments (the machine's process list shows them).
  const auth = `IFS= read -r t || true; if [ -n "$t" ]; then export GH_TOKEN="$t" GITHUB_TOKEN="$t"; fi; unset t; export GIT_TERMINAL_PROMPT=0`;
  const cred = `-c credential.https://github.com.helper= -c ${q(`credential.https://github.com.helper=${helper}`)}`;
  await mustOn(
    h,
    [
      auth,
      `if [ -d ${q(`${clone}/.git`)} ]; then git -C ${q(clone)} ${cred} fetch origin --prune --quiet;`,
      `else rm -rf ${q(clone)} && mkdir -p ${q(clone)} && git ${cred} clone --quiet https://github.com/${repo}.git ${q(clone)}; fi`,
      // Shared by its worktrees: the token for github.com, read at each call from the run's environment.
      `git -C ${q(clone)} config --unset-all credential.https://github.com.helper 2>/dev/null; git -C ${q(clone)} config --add credential.https://github.com.helper '' && git -C ${q(clone)} config --add credential.https://github.com.helper ${q(helper)}`,
    ].join("\n"),
    { stdin: `${token ?? ""}\n`, timeoutMs: 10 * 60_000 },
  );
  const { repos } = await orca<{ repos: { id: string; path: string }[] }>(h, ["repo", "list"]);
  const known = repos.find((r) => r.path.replace(/\/+$/, "") === clone);
  if (!known) await orca(h, ["repo", "add", "--path", clone]);
  return clone;
}

/**
 * The session's worktree, made by the machine's Orca from the repository's clone there, on `branch`:
 * the clone's own or GitHub's when it has it (a worktree deleted before, a branch given), a new one
 * from the default branch otherwise. Orca may prefix a new branch (its branch prefix setting): the
 * branch returned is the one the worktree is on. Shows in Orca's sidebar as `title`.
 */
export async function orcaWorktree(
  h: HostRow,
  o: {
    repo: string;
    branch: string;
    title: string;
    token: string | null;
    helper: string;
    author: { name: string; email: string };
    /**
     * The branch is checked out in another worktree of the clone (`holder`, a session that was on it: a
     * bot reviewing a PR another session opened): true when that session is not working and gives the
     * branch up. Its worktree is then detached on the same commit (files untouched) and gets its branch
     * back at its next run (reattachBranch), as prepareWorktree does on the server.
     */
    release?: (holder: string) => Promise<boolean> | boolean;
  },
): Promise<{ path: string; branch: string; clone: string }> {
  const clone = await orcaRepo(h, o.repo, o.token, o.helper);
  const has = async (ref: string) => (await runOn(h, `git -C ${q(clone)} rev-parse --verify --quiet ${q(ref)}`)).code === 0;
  const existing = (await has(`refs/heads/${o.branch}`)) ? "local" : (await has(`refs/remotes/origin/${o.branch}`)) ? "remote" : null;
  // Only one worktree can have a branch checked out: taken from its holder before Orca makes one.
  if (existing === "local") {
    const holder = await orcaBranchHolder(h, clone, o.branch);
    if (holder) {
      if (!(await o.release?.(holder))) throw branchBusyError(o.branch, holder);
      await mustOn(h, `git -C ${q(holder)} switch --quiet --detach`);
    }
  }
  // An existing branch: the worktree is made on a branch of its own, then switched to it.
  const name = existing ? `agora-${crypto.randomUUID().slice(0, 8)}` : o.branch;
  const made = await orca<{ worktree: OrcaWorktree }>(h, ["worktree", "create", "--repo", `path:${clone}`, "--name", name, "--no-parent", "--comment", o.title.slice(0, 200)], 5 * 60_000);
  const wt = made.worktree;
  if (!wt?.path) throw new MachineError(`Orca on ${h.name} made no worktree.`);
  const git = (args: string) => mustOn(h, `cd ${q(wt.path)} && git ${args}`);
  await git(`config user.name ${q(o.author.name)} && git config user.email ${q(o.author.email)}`);
  let branch = (wt.branch || name).replace(/^refs\/heads\//, "");
  if (existing) {
    await git(existing === "local" ? `switch --quiet ${q(o.branch)}` : `switch --quiet --track -c ${q(o.branch)} ${q(`origin/${o.branch}`)}`);
    await git(`branch -D ${q(branch)}`).catch(() => {});
    branch = o.branch;
  }
  await orca(h, ["worktree", "set", "--worktree", `path:${wt.path}`, "--display-name", o.title.slice(0, 120)]).catch((err) => console.error("machine: orca name", err));
  return { path: wt.path, branch, clone };
}

/** The worktree of the machine's clone where `branch` is checked out; null when it is free. */
export async function orcaBranchHolder(h: HostRow, clone: string, branch: string) {
  const list = await runOn(h, `git -C ${q(clone)} worktree list --porcelain`);
  if (list.code !== 0) return null;
  let path: string | null = null;
  for (const line of list.stdout.split("\n")) {
    if (line.startsWith("worktree ")) path = line.slice("worktree ".length);
    else if (line === `branch refs/heads/${branch}` && path) return path;
  }
  return null;
}

/** The session's worktree removed, by Orca (it keeps the branch unless it is merged). */
export async function removeOrcaWorktree(h: HostRow, path: string) {
  try {
    await orca(h, ["worktree", "rm", "--worktree", `path:${path}`, "--force"], 5 * 60_000);
  } catch (err) {
    // Orca doesn't know it anymore (removed from its sidebar): the directory goes anyway.
    console.error("machine: orca rm", err);
    // Never a folder near the top of the machine's tree.
    if (path.startsWith("/") && path.split("/").filter(Boolean).length >= 4) await mustOn(h, `rm -rf ${q(path)}`);
  }
}

export type OrcaCardStatus = "in-progress" | "in-review" | "completed";

/** The worktree's card in Orca's sidebar: its status, and a comment saying where the session stands. */
export function setOrcaCard(h: HostRow, path: string, status: OrcaCardStatus, comment?: string) {
  // One after the other: a run that fails at once must not end « in progress ».
  const key = `${h.id}:${path}`;
  const next = (cards.get(key) ?? Promise.resolve())
    .then(() => orca(h, ["worktree", "set", "--worktree", `path:${path}`, "--workspace-status", status, ...(comment ? ["--comment", comment.slice(0, 200)] : [])]))
    .catch((err) => console.error("machine: orca card", err instanceof Error ? err.message : err));
  cards.set(key, next);
  void next.then(() => cards.get(key) === next && cards.delete(key));
}

const cards = new Map<string, Promise<unknown>>();

/* ---------- the agent, seen by Orca ---------- */

/** Orca's data folder on the machine, where its agent hooks are (their endpoint, and its Claude plugin); null without them. */
const orcaData = new Map<string, Promise<string | null>>();
function orcaDataDir(h: HostRow) {
  let known = orcaData.get(h.id);
  if (!known) {
    known = runOn(
      h,
      // Linux (the server, XDG), macOS (the app's Application Support), or where it was moved to.
      `for d in "\${ORCA_USER_DATA_PATH:-}" "\${XDG_CONFIG_HOME:-$HOME/.config}/orca" "$HOME/Library/Application Support/orca"; do if [ -n "$d" ] && [ -r "$d/agent-hooks/endpoint.env" ] && [ -d "$d/claude-hook-plugin/orca-status-hooks" ]; then printf %s "$d"; exit 0; fi; done; exit 1`,
      { timeoutMs: 20_000 },
    )
      .then((out) => (out.code === 0 && out.stdout.startsWith("/") ? out.stdout : null))
      .catch(() => null);
    orcaData.set(h.id, known);
    // Looked for again later when not found (Orca installed, or its hooks turned on, meanwhile).
    void known.then((dir) => dir || setTimeout(() => orcaData.get(h.id) === known && orcaData.delete(h.id), 10 * 60_000).unref?.());
  }
  return known;
}

type OrcaTerminal = { handle: string; tabId: string; leafId?: string; paneKey?: string; worktreeId: string; worktreePath?: string; title?: string };

/**
 * The session's Claude Code as Orca shows it. Agora runs it outside Orca's terminals: Orca knows an
 * agent only by the terminal pane its status hooks report to, so without this it shows nothing of
 * it (or the state of another agent of the worktree). The run reports to a terminal of the worktree
 * named after the session, made once and found again by that name: its row in Orca says working,
 * waiting, done, with the last prompt and answer. Returns the hooks' environment and Orca's Claude
 * plugin that carries them (the runs load no user settings, where Orca also puts them); null when
 * the machine's Orca has no agent hooks.
 */
export async function orcaAgentPane(h: HostRow, cwd: string, title: string): Promise<{ env: Record<string, string>; plugin: string } | null> {
  const dir = await orcaDataDir(h);
  if (!dir) return null;
  const name = title.replace(/\s+/g, " ").trim().slice(0, 60) || "Agent";
  const { terminals } = await orca<{ terminals: OrcaTerminal[] }>(h, ["terminal", "list", "--worktree", `path:${cwd}`]);
  let pane = terminals.find((t) => t.title === name && (!t.worktreePath || t.worktreePath === cwd));
  if (!pane) pane = (await orca<{ terminal: OrcaTerminal }>(h, ["terminal", "create", "--worktree", `path:${cwd}`, "--title", name])).terminal;
  const paneKey = pane?.paneKey ?? (pane?.leafId ? `${pane.tabId}:${pane.leafId}` : null);
  if (!pane || !paneKey) return null;
  return {
    env: {
      ORCA_PANE_KEY: paneKey,
      ORCA_TAB_ID: pane.tabId,
      ORCA_WORKTREE_ID: pane.worktreeId,
      ORCA_AGENT_HOOK_ENDPOINT: `${dir}/agent-hooks/endpoint.env`,
      // Its permissions stay Agora's: Orca never answers them in the agent's place.
      ORCA_HOOK_ASYNC: "1",
    },
    plugin: `${dir}/claude-hook-plugin/orca-status-hooks`,
  };
}

/* ---------- the gateway, seen from the machine ---------- */

/**
 * The connectors' gateway (mcp-gateway.ts) listens on the API's 127.0.0.1: a run on the machine
 * reaches it through a reverse tunnel, on a port of the machine's loopback picked at random (another
 * one when it is taken). Returns that port, and closes the tunnel with the run.
 */
export async function reverseTunnel(h: HostRow, localPort: number): Promise<{ port: number; close: () => Promise<void> }> {
  if (!h.hostKeys) throw new SshError(`${h.name} was never tested: its host key isn't pinned.`, 409);
  for (let attempt = 0; attempt < 4; attempt++) {
    const port = 41_000 + Math.floor(Math.random() * 8_000);
    const access = await openSsh([h]);
    const proc = Bun.spawn(
      [sshBin(), "-F", access.config, "-N", "-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveCountMax=3", "-o", "ControlPath=none", "-R", `127.0.0.1:${port}:127.0.0.1:${localPort}`, "--", h.name],
      { env: access.env(childEnv()), stdin: "ignore", stdout: "ignore", stderr: "pipe" },
    );
    const exited = proc.exited.finally(() => access.dispose());
    // ssh exits at once when the port is taken (ExitOnForwardFailure); still there after this, the tunnel is up.
    const gone = await Promise.race([exited.then(() => true), Bun.sleep(2_500).then(() => false)]);
    if (!gone)
      return {
        port,
        close: async () => {
          proc.kill();
          await exited.catch(() => {});
        },
      };
    const stderr = await new Response(proc.stderr).text().catch(() => "");
    if (!/forwarding failed|address already in use|cannot listen/i.test(stderr)) throw new MachineError(`${h.name}: ${lastLines(stderr) || "the tunnel didn't open"}`);
  }
  throw new MachineError(`${h.name}: no free port for the connectors.`);
}

/* ---------- git and files of a session on the machine ---------- */

/**
 * The machine as the place of a session's git commands and files (code-git.ts onPlace). The token
 * comes on stdin: the machine's process list never shows it.
 */
export function machinePlace(h: HostRow): GitPlace {
  return {
    git: (cwd, args, token, timeoutMs) =>
      runOn(
        h,
        `IFS= read -r t || true; if [ -n "$t" ]; then export GH_TOKEN="$t" GITHUB_TOKEN="$t"; fi; unset t; cd ${q(cwd)} && GIT_OPTIONAL_LOCKS=0 GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never git ${args.map(q).join(" ")}`,
        { stdin: `${token ?? ""}\n`, timeoutMs },
      ),
    read: (path) => readOn(h, path),
    write: (path, text) => writeOn(h, path, text),
  };
}

/**
 * GitHub access of a run on the machine, as githubAccess gives one on the server: the token in a
 * file of the machine that Agora renews while the run lives, read by the clone's helper and
 * exported by Claude Code before each command (CLAUDE_ENV_FILE). Removed with the run.
 */
export async function machineGithubAccess(h: HostRow, dir: string, repo: string | null) {
  const file = `${dir}/token`;
  const script = `${dir}/env.sh`;
  let stopped = false;
  const renew = async () => {
    const token = await githubToken(repo);
    if (token && !stopped) await writeOn(h, file, token);
    return token;
  };
  const token = await renew().catch((err) => (console.error("machine: github token", err), null));
  await writeOn(h, script, `t=$(cat ${q(file)} 2>/dev/null); if [ -n "$t" ]; then export GH_TOKEN="$t" GITHUB_TOKEN="$t"; fi; unset t\n`);
  const timer = setInterval(() => void renew().catch((err) => console.error("machine: github renew", err)), 5 * 60_000);
  timer.unref?.();
  return {
    token,
    env: { ...githubEnv(null), AGORA_GH_TOKEN_FILE: file, CLAUDE_ENV_FILE: script },
    dispose: async () => {
      stopped = true;
      clearInterval(timer);
      await runOn(h, `rm -rf ${q(dir)}`).catch(() => {});
    },
  };
}

/* ---------- where new sessions go ---------- */

const SETTING = "code-machines";

/** Settings › Machines: the machine new sessions start on when none is asked for (null: the server). */
export async function codeMachineSettings(): Promise<{ defaultHostId: string | null }> {
  const [row] = await db.select({ value: schema.setting.value }).from(schema.setting).where(eq(schema.setting.key, SETTING));
  try {
    const v = row ? JSON.parse(row.value) : {};
    return { defaultHostId: typeof v.defaultHostId === "string" ? v.defaultHostId : null };
  } catch {
    return { defaultHostId: null };
  }
}

export async function saveCodeMachineSettings(next: { defaultHostId: string | null }, userId: string | null) {
  const value = JSON.stringify(next);
  await db.insert(schema.setting).values({ key: SETTING, value, updatedBy: userId }).onConflictDoUpdate({ target: schema.setting.key, set: { value, updatedBy: userId } });
}

/**
 * The machines a new session of this person can start on, with the engines each one has: the
 * organization's, and their own Mac (first) while their desktop app is open.
 */
export async function listCodeMachines(userId: string): Promise<CodeMachineChoice[]> {
  const [rows, { defaultHostId }] = await Promise.all([db.select().from(schema.sshHost).where(eq(schema.sshHost.codeSessions, true)).orderBy(schema.sshHost.name), codeMachineSettings()]);
  return rows
    .filter((h) => !h.deviceUserId || h.deviceUserId === userId)
    .map((h) => ({
      id: h.id,
      name: h.name,
      device: !!h.deviceUserId,
      engines: [...machineEngines(h)],
      default: h.id === defaultHostId,
      // Its Orca opens when a session needs it (orca()): installed is enough on one's own Mac.
      ready: !!h.hostKeys && (h.deviceUserId ? deviceConnected(h.deviceUserId) && !!h.codeTools?.orca : !!h.codeTools?.orcaReady),
    }))
    .sort((a, b) => Number(b.device) - Number(a.device));
}

/** The machine a session starts on: the one asked for, else the default one (null: the server). */
export async function sessionMachine(asked: { id?: string | null; name?: string | null; local?: boolean } | null, userId: string | null): Promise<HostRow | null> {
  if (asked?.id || asked?.name || asked?.local) return codeMachine(asked, userId);
  const { defaultHostId } = await codeMachineSettings();
  if (!defaultHostId) return null;
  return codeMachine({ id: defaultHostId }, userId).catch(() => null);
}
