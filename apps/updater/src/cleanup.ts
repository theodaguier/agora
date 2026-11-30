import { statfs } from "node:fs/promises";
import { config } from "./config";
import { readEnv } from "./envfile";
import { must, run, volumeName } from "./exec";
import { loadState } from "./state";

/** Share of the disk used beyond which the hourly round also drops the whole build cache. */
export const DISK_ALERT = 0.85;

/** Used share of the host disk (the checkout is a bind mount of it). */
export async function diskUsage() {
  const s = await statfs(config.projectDir);
  return 1 - s.bavail / s.blocks;
}

/**
 * Every update leaves the replaced version's images behind (three pulled, the api
 * rebuilt on the server) and adds the api build to Docker's build cache: a few GB
 * each time, until the disk is full and Postgres can no longer write (2026-10-01:
 * the whole API answering 500). Removes the images of every version but the
 * running one and the one before it (kept for a rollback by hand), then the build
 * cache beyond BUILD_CACHE_KEEP, least recently used first: the layers on the current
 * Hermes (Claude Code, Playwright and the browsers, ~3 GB) are used by every build and
 * stay, so the next app update only copies the app. A limit by age (unused for 3 days)
 * dropped them whenever two updates were further apart (2026-11-30: 2 min 45 rebuilding
 * everything on the server).
 * Never during an update: the version being installed isn't in .env yet.
 */
/** Build cache kept: the layers on the current Hermes plus a few app versions. */
const BUILD_CACHE_KEEP = "6GB";

export async function reclaimDisk({ allBuildCache = false, dependencies = false } = {}) {
  if (dependencies) await purgeStaleDependencies().catch((err) => console.error("disk: dependencies", err));
  const env = await readEnv();
  const { history } = await loadState();
  const previous = (target: "app" | "hermes") => history.findLast((r) => r.target === target && r.status === "succeeded")?.from;
  const apps = [env.APP_VERSION, previous("app")].filter((v): v is string => !!v);
  const hermes = [env.HERMES_VERSION, previous("hermes")].filter((v): v is string => !!v);

  const keep: Record<string, string[]> = {
    [`${config.imagePrefix}-app`]: apps,
    [`${config.imagePrefix}-web`]: apps,
    [`${config.imagePrefix}-updater`]: apps,
    [config.hermesRepo]: hermes,
    // Name fixed in docker-compose.yml: agora-api:<app>-<hermes>.
    "agora-api": apps.flatMap((a) => hermes.map((h) => `${a}-${h}`)),
  };
  const removed: string[] = [];
  for (const [repo, tags] of Object.entries(keep)) {
    // Without a version to keep (.env unreadable…), touch nothing.
    if (!tags.length) continue;
    const r = await run(["docker", "image", "ls", repo, "--format", "{{.Tag}}"]);
    for (const tag of r.stdout.split("\n").filter((t) => t && t !== "<none>" && !tags.includes(t))) {
      // No -f: an image a container still uses stays.
      if ((await run(["docker", "image", "rm", `${repo}:${tag}`])).code === 0) removed.push(`${repo}:${tag}`);
    }
  }
  await run(["docker", "image", "prune", "-f"]);
  await run(["docker", "builder", "prune", "-a", "-f", ...(allBuildCache ? [] : ["--keep-storage", BUILD_CACHE_KEEP])], { timeoutMs: 10 * 60_000 });
  console.log(`disk: ${removed.length ? `removed ${removed.join(", ")}` : "no old image"}; ${Math.round((await diskUsage()) * 100)}% used`);
}

/** Installed dependencies and build outputs, rebuilt by the next install and left out of backups. */
const DEPENDENCY_DIRS = ["node_modules", ".turbo", ".next", ".nuxt", ".svelte-kit", ".expo"];

/** Top-level folders of the Hermes volume that belong to Hermes itself (its packages, plugins, profiles…). */
const HERMES_OWN = ["bin", "cache", "cron", "home", "hooks", "lazy-packages", "logs", "memories", "plugins", "profiles", "sandboxes", "sessions", "shared-skills", "skills", "skins", "state", "wiki"];

/**
 * The bots clone projects onto the Hermes volume and install them, once per git worktree: six
 * installs of one monorepo, left behind for weeks, held 55 GB on 2026-10-29 (the disk at 97 %).
 * Removes, in the bots' folders and the Claude Code sessions' worktrees, the dependency
 * directories not reinstalled for 2 days; the sources and the git history stay, a
 * `pnpm install` brings them back. Hermes's hidden caches (.bun, .npm, .cache) are left alone.
 */
export async function purgeStaleDependencies() {
  const r = await must(["docker", "run", "--rm", "--network=none", "-v", `${volumeName("hermes-data")}:/data`, "alpine", "sh", "-c", STALE_DEPENDENCIES_SCRIPT, "sh", "/data"], { timeoutMs: 30 * 60_000 });
  console.log(`disk: ${r.stdout.trim()} stale dependency folders removed from the Hermes volume`);
}

/** Run with the volume's root as $1; prints the number of folders removed. */
export const STALE_DEPENDENCIES_SCRIPT = [
  'cd "$1" || exit 1',
  // .agora/claude-code holds the Claude Code sessions' worktrees (138 on 2026-10-29), each installed.
  "for dir in */ .agora/*/; do",
  '  [ -d "$dir" ] || continue',
  '  dir="${dir%/}"',
  `  case " ${HERMES_OWN.join(" ")} " in *" $dir "*) continue ;; esac`,
  `  find "$dir" -type d \\( ${DEPENDENCY_DIRS.map((name) => `-name ${name}`).join(" -o ")} \\) -prune -mtime +1 -print -exec rm -rf {} +`,
  "done | wc -l",
].join("\n");
