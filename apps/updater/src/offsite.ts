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
