import type { Subprocess } from "bun";
import { childEnv } from "./harden";
import { orca, serverTarget } from "./code-machine";

/**
 * Orca on Agora's own server (infra/api-runtime.Dockerfile installs its Linux server build): the API
 * runs `orca serve` beside itself and keeps it running. The sessions that run here get their worktrees
 * from it, as on any machine, and a person pairs their own Orca with it (the pairing link Settings ›
 * Machines shows) to see those sessions there, with their terminals and files.
 *
 * ORCA_PAIRING_ADDRESS: the address their Orca reaches (a Tailscale IP, a host name); unset, Orca
 * advertises what it finds. ORCA_PORT: its port (6768), published by compose on ORCA_BIND only.
 * ORCA_SERVE=off: no Orca here (the sessions' worktrees are made by git, as before).
 */

type State = { proc: Subprocess | null; pairingUrl: string | null; endpoint: string | null; startedAt: number; restarts: number };
const state: State = { proc: null, pairingUrl: null, endpoint: null, startedAt: 0, restarts: 0 };

const RESTART_MS = 15_000;
let readyCache: { at: number; ok: boolean } | null = null;

/**
 * Orca's binary here, when installed and wanted: in the API's container (Linux), unless ORCA_SERVE=off.
 * Never on a developer's Mac, whose own `orca` is their desktop app's (ORCA_SERVE=on to force it).
 */
const enabled = () => process.env.ORCA_SERVE === "on" || (process.platform === "linux" && process.env.ORCA_SERVE !== "off");
const orcaBin = () => (enabled() ? Bun.which("orca") : null);

function start() {
  const bin = orcaBin();
  if (!bin) return;
  const address = process.env.ORCA_PAIRING_ADDRESS?.trim();
  const args = [bin, "serve", "--port", process.env.ORCA_PORT || "6768", ...(address ? ["--pairing-address", address] : [])];
  state.startedAt = Date.now();
  state.pairingUrl = null;
  const proc = Bun.spawn(args, { env: childEnv(), stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  state.proc = proc;
  const read = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of stream) {
      buffer += decoder.decode(chunk, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        const pairing = /Pairing URL:\s*(orca:\/\/pair\?\S+)/.exec(line);
        if (pairing) state.pairingUrl = pairing[1]!;
        const endpoint = /Advertised endpoint:\s*(\S+)/.exec(line);
        if (endpoint) state.endpoint = endpoint[1]!;
      }
    }
  };
  void read(proc.stdout as ReadableStream<Uint8Array>).catch(() => {});
  void read(proc.stderr as ReadableStream<Uint8Array>).catch(() => {});
  void proc.exited.then((code) => {
    if (state.proc !== proc) return;
    state.proc = null;
    readyCache = null;
    console.error(`server orca: exited (${code}), restarting`);
    state.restarts++;
    setTimeout(start, Math.min(RESTART_MS * state.restarts, 5 * 60_000)).unref?.();
  });
}

export function startServerOrca() {
  try {
    start();
  } catch (err) {
    console.error("server orca: start", err);
  }
}

/** Orca answers here: the server's sessions get their worktrees from it. Checked at most once a minute. */
export async function serverOrcaReady(): Promise<boolean> {
  if (!orcaBin()) return false;
  if (readyCache && Date.now() - readyCache.at < 60_000) return readyCache.ok;
  const ok = await orca<{ runtime?: { reachable?: boolean } }>(serverTarget, ["status"], 20_000)
    .then((r) => !!r.runtime?.reachable)
    .catch(() => false);
  readyCache = { at: Date.now(), ok };
  return ok;
}

/** For Settings › Machines: whether it runs, and the link that pairs one's own Orca with it. */
export async function serverOrcaInfo() {
  const installed = !!orcaBin();
  return { installed, ready: installed && (await serverOrcaReady()), endpoint: state.endpoint, pairingUrl: state.pairingUrl };
}
