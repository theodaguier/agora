import { join } from "node:path";
import { config } from "./config";
import { readEnv } from "./envfile";

/** Default ceiling of the off-site repository: a few days of deduplicated snapshots fit well under it. */
const DEFAULT_MAX_GB = 20;

export type Offsite = {
  /** RESTIC_REPOSITORY is set in infra/.env: the instance is meant to have off-site backups. */
  configured: boolean;
  /** End of the last successful `agora backup-offsite`, null when none was recorded. */
  at: string | null;
  /** Size of the repository after that run's purge. */
  repoBytes: number | null;
  /** Above it, the purge isn't doing its job (OFFSITE_MAX_GB in infra/.env). */
  maxBytes: number;
};

/** What `agora backup-offsite` wrote at the end of its last successful run (infra/agora). */
export async function readOffsite(): Promise<Offsite> {
  const env = await readEnv().catch(() => ({}) as Record<string, string>);
  const gb = Number(env.OFFSITE_MAX_GB);
  const maxBytes = (Number.isFinite(gb) && gb > 0 ? gb : DEFAULT_MAX_GB) * 1e9;
  const last = await Bun.file(join(config.backupsDir, "offsite.json"))
    .json()
    .catch(() => null) as { at?: unknown; repoBytes?: unknown } | null;
  return {
    configured: !!env.RESTIC_REPOSITORY,
    at: typeof last?.at === "string" && !Number.isNaN(Date.parse(last.at)) ? last.at : null,
    repoBytes: typeof last?.repoBytes === "number" ? last.repoBytes : null,
    maxBytes,
  };
}

/** A night's run ends around 3 am: past 26 hours without a success, a night was missed. */
const MISSED_MS = 26 * 60 * 60_000;
/** A failing run is retried, but not in a loop. */
const RETRY_MS = 6 * 60 * 60_000;
/** Upper bound of one run (a first full upload included). */
const RUN_TIMEOUT_MS = 4 * 60 * 60_000;

let offsiteRunning = false;
let lastAttempt = 0;

export const offsiteBusy = () => offsiteRunning;

/** Whether the backup is overdue: configured, and no success within MISSED_MS (or ever). */
export function offsiteOverdue(o: Offsite, now: number, attemptedAt: number) {
  if (!o.configured || now - attemptedAt < RETRY_MS) return false;
  const at = o.at ? Date.parse(o.at) : NaN;
  return Number.isNaN(at) || now - at > MISSED_MS;
}

/**
 * Backstop of the host's agora-backup.timer: when it didn't run (stopped by hand, failing
 * nights), the update service, always up, runs `agora backup-offsite` itself, so the
 * snapshots are taken and the old ones purged anyway. The script's lock keeps the two apart.
 */
export async function ensureOffsite(run: (cmd: string[], opts: { timeoutMs: number }) => Promise<{ code: number; stdout: string; stderr: string }>) {
  if (offsiteRunning || !offsiteOverdue(await readOffsite(), Date.now(), lastAttempt)) return;
  offsiteRunning = true;
  lastAttempt = Date.now();
  try {
    console.log("offsite backup overdue: running agora backup-offsite");
    const r = await run(["bash", join(config.projectDir, "agora"), "backup-offsite"], { timeoutMs: RUN_TIMEOUT_MS });
    const tail = (r.stderr || r.stdout).trim().split("\n").slice(-4).join("\n");
    // 75: the host's run holds the lock, nothing to do.
    if (r.code === 0 || r.code === 75) console.log(`offsite backup: exit ${r.code}`);
    else console.error(`offsite backup failed (${r.code}): ${tail}`);
  } finally {
    offsiteRunning = false;
  }
}
