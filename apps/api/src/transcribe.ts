import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { env } from "./env";
import { childEnv } from "./harden";

/**
 * Voice messages become text before the bot reads them (prompt.ts): Whisper « small » through
 * faster-whisper, on this machine's CPU, so the audio never leaves it. About 9 s for 20 s of speech
 * on the 2 CPUs of production. Off when the image has no Whisper (WHISPER_PYTHON empty, in dev).
 *
 * The text is kept next to the file (`<file>.transcript.txt`): a retry or a later turn doesn't
 * transcribe it again.
 */

const SCRIPT = join(import.meta.dir, "..", "scripts", "transcribe.py");
const TIMEOUT_MS = 5 * 60_000;
/** Names Whisper would otherwise mishear (« et touche » for etouch). */
const VOCABULARY = "etouch, Agora, Hermès, Claude, e-do studio";

export const isVoice = (mime: string) => mime.startsWith("audio/");
export const transcriptionEnabled = () => !!env.WHISPER_PYTHON;

/** Where the model is downloaded: on the data volume, once. */
const modelsDir = () => join(env.HERMES_HOME || homedir(), "cache", "whisper");

/** One at a time: two would share the same two CPUs and both take twice as long. */
let queue: Promise<unknown> = Promise.resolve();
const oneAtATime = <T>(job: () => Promise<T>) => {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
};

async function run(args: string[]) {
  const proc = Bun.spawn([env.WHISPER_PYTHON, SCRIPT, env.WHISPER_MODEL, ...args], {
    env: childEnv({ HF_HOME: modelsDir(), HF_HUB_DISABLE_TELEMETRY: "1" }),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: TIMEOUT_MS,
  });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`whisper exited ${code}: ${err.trim().split("\n").at(-1)?.slice(0, 300) ?? ""}`);
  return out.trim();
}

/** The words of a voice file; null when off, or when it fails (the bot then gets the file itself). */
export async function transcribe(path: string): Promise<string | null> {
  if (!transcriptionEnabled()) return null;
  const cached = `${path}.transcript.txt`;
  if (existsSync(cached)) return readFile(cached, "utf8");
  try {
    const text = await oneAtATime(() => run([path, VOCABULARY]));
    await writeFile(cached, text).catch((err) => console.error("transcribe: cache", err));
    return text;
  } catch (err) {
    console.error("transcribe:", err instanceof Error ? err.message : err);
    return null;
  }
}

/** At startup: downloads the model in the background, so the first voice message doesn't wait for it. */
export function warmTranscription() {
  if (!transcriptionEnabled()) return;
  void oneAtATime(() => run(["--warm"])).catch((err) => console.error("transcribe: warm-up", err instanceof Error ? err.message : err));
}
