# Deploying Agora on a server

The stack lives in `infra/docker-compose.yml`:

| Service | Purpose | Exposed |
|---|---|---|
| `web` | Caddy: automatic HTTPS, web app, `/api` proxy | 80, 443 |
| `api` | Agora server (Bun), built on the Hermes image | no (`hermes` network) |
| `hermes` | Hermes instance: multi-profile API server + internal dashboard | no (127.0.0.1 only) |
| `postgres` | Database | no |
| `updater` | Automatic updates (app and Hermes), backups, rollback | no |

Hermes is never reachable from the Internet: only the `api` container can access it.

## Prerequisites

- A Linux VPS (2 vCPU / 4 GB RAM recommended) with Docker and the Compose plugin.
- A domain name whose A record (and AAAA if IPv6) points to the VPS.
- Firewall: open only 22, 80 and 443 (`sudo ./harden-host.sh`, see Security).

## First install

```sh
git clone <repo> agora && cd agora/infra
cp .env.example .env
# Fill in DOMAIN and each secret with: openssl rand -hex 32
./agora build     # app / web / updater images at the repo version
./agora up
```

Open `https://<DOMAIN>`: the first-run wizard asks for the language and
time zone, creates the organization and the admin account, configures the
AI provider (key checked live, model picked from Hermes's list)
and the first agent.

Creating the admin account requires the **installation code**, printed in the
API logs at startup while no account exists:

```sh
./agora setup-code
```

Someone who reaches the address before you can't take the instance without
access to the server. The code is drawn again on each API restart (until the
admin exists), or fixed with `AGORA_SETUP_TOKEN` in `.env`.

OAuth-based providers (Nous Portal, Codex…): configure them from the command
line, `docker compose -p agora exec -it --user hermes hermes hermes model`.


## Versions and updates

- **One version = one `vX.Y.Z` tag** (semver), created by `pnpm release` from
  conventional commits (`feat:` → minor, `fix:` → patch,
  `feat!:` / `BREAKING CHANGE` → major), along with the CHANGELOG. Once the repo
  is on GitHub, each tag publishes the images to ghcr.io
  (`.github/workflows/release.yml`): then set in `.env`
  `AGORA_IMAGE_PREFIX=ghcr.io/<user>/agora` and a `REGISTRY_TOKEN`
  (GitHub token with package read access).
- **The `updater` service** checks every hour and, between 3 and 5 a.m.
  (configurable in Settings › Updates):
  - **Hermes**: pulls the new image, backs up the database and data, starts
    a *canary* Hermes on a copy of the data (routines and messaging tokens
    removed), checks the whole contract the app depends on (routes,
    formats, SSE, CLI, wiki plugin, a real agent reply), then switches
    production over and checks again. On any failure: rollback to the previous
    version with data restore.
  - **App**: patches and minors applied automatically, majors on click;
    database backup (a rollback only restores the database, so the Hermes
    volume is archived before a Hermes update only), switchover (migrations
    on API startup), health and contract
    checks, otherwise rollback with database restore.
  - A rejected version is no longer retried automatically ("Allow a new
    attempt" button in the admin).
  - **Disk**: after each update (and when it starts), the updater removes the
    app and Hermes images of every version but the running one and the one
    before it, and the build cache beyond 6 GB, least recently used first: the
    layers every api build shares (Claude Code, Playwright, the browsers) stay,
    so an app update only copies the app, however long since the last one.
    Every hour, past 85% of the disk used, it drops the whole build cache too. Without it each update
    left a few GB behind until the disk filled up and Postgres stopped writing.
  - **Bots' dependencies**: at startup and once a day, the updater removes from
    the Hermes volume (bots' folders and the Claude Code sessions' worktrees in
    `.agora/claude-code`) the `node_modules`, `.turbo`, `.next`, `.nuxt`,
    `.svelte-kit` and `.expo` folders not reinstalled for 2 days, in the bots'
    folders only (Hermes's own `lazy-packages`, `plugins`, `profiles`… stay).
    Sources and git history stay; a `pnpm install` brings them back. Six
    installs of one monorepo, one per git worktree, held 55 GB on 2026-10-29.
- **The server's checkout follows**: on each app update (and rollback), the
  updater moves the git checkout to the version's tag (`vX.Y.Z`), since
  `docker-compose.yml`, the api image's Dockerfile, the Hermes plugins and the
  `agora` script are read from it. Keep it a clean clone (no local edits to
  tracked files, or the update stops before switching). Installs from before
  this: `git fetch --tags && git checkout v<running version>` once, then `./agora up`.
- **Without a registry** (before GitHub): `git pull && ./agora build` on the server,
  then apply the version from Settings › Updates.
- **Status and versions**: `./agora status`; Hermes contract: `./agora contract`.

## Common operations
- **Authorize an OAuth MCP connector** (Notion, Airtable…):
  `docker compose exec -it --user hermes hermes hermes mcp login <name>`.
- **Logs**: `./agora logs api hermes updater`.

## Hermes compatibility

Validated with Hermes v2026.8.31 and v2026.9.21 (automatic upgrade from one
to the other tested by the canary). Known caveats:

- the gateway is started natively (`gateway run`) and supervised by s6 in
  the image: a restart requested from the admin brings it back in ~10 s;
- multi-profile mode is declared explicitly in `config.yaml`
  (`gateway.multiplex_profiles: true`, set on API startup): 9.x versions no
  longer enable it on their own under s6;
- the API server's `/v1/skills` has been broken since v2026.9.14: the app reads
  skills through the dashboard (`/api/skills?profile=`).

## Backups

The updater backs up automatically before each update (volume
`agora_backups`, last 2 kept). Two volumes hold all the state:

- `agora_pgdata`: accounts, agents, conversations;
- `agora_hermes-data`: Hermes profiles, memories, wiki, skills (`shared-skills/`: written by the bots, read by all of them), attachments, provider keys.

Local rollback archives are limited by `KEEP_BACKUPS` (default 2) and
`BACKUP_BUDGET_PERCENT` (default 20% of the backup filesystem capacity). Cleanup
runs before a new backup, after success, at startup and hourly. It retains the
newest consecutive archives within both limits and always keeps the most recent
complete archive, even if that archive exceeds the size budget. A budget of 0
disables the size limit. With the budget enabled, older archives are also removed
when needed to leave room for an archive the size of the latest one plus a 1 GiB
reserve; actual free space is checked again after each deletion. This local policy
is independent of off-site retention.

```sh
docker compose exec postgres pg_dump -U agora agora | gzip > agora-$(date +%F).sql.gz
docker run --rm -v agora_hermes-data:/data -v "$PWD":/out alpine \
  tar czf /out/hermes-$(date +%F).tgz -C /data .
```

These archives contain secrets: store them encrypted.

### Off-site backups

The copies above stay on the server: a lost disk or a compromised machine takes
them along. `./agora backup-offsite` sends an encrypted copy (restic, run from
its Docker image, nothing to install) to another place: S3-compatible storage,
Backblaze B2 or an SFTP server.

1. In `infra/.env`: `RESTIC_REPOSITORY`, `RESTIC_PASSWORD` (`openssl rand -hex 32`,
   **stored outside the server too**: without it the backups can't be read) and the
   storage credentials (see `.env.example`). Use credentials that can write to
   the bucket but not delete from it when the provider allows it (B2 application
   key without `deleteFiles`, S3 Object Lock).
2. `./agora backup-offsite`: the database (fresh dump), the `hermes-data` volume
   and `.env`. The repository is created on the first run; the snapshots of the
   last 3 days are kept (`RETENTION` in `agora`).
   Hermes data is streamed into restic as an uncompressed `hermes-data.tar` (tag
   `hermes`): restic chunks it by content and compresses it, so a night only uploads
   what changed (`data_added` in the summary line of the log). Rebuildable
   dependency/cache directories are excluded, and so are the code sessions' worktrees
   and shared clones (`.agora/{claude-code,codex}/{worktrees,repos}`: GitHub has them)
   Claude Code's subagent worktrees (`.claude/worktrees`), its downloaded versions and
   the browser profiles' caches. Sessions without a repository (`projects/`)
   and their uploads are kept. Source files, lockfiles and Git history
   are preserved. The updater's rollback archives stay local: they are the same data,
   gzipped, and would not deduplicate.
   Runtime SQLite databases (including extensionless browser databases) use
   SQLite's online backup API; their live journals are omitted. Coding worktrees,
   repositories, uploads, attachments and Git objects retain their original bytes.
   Hermes keeps running during the copy. The archive streams files with one CPU and
   512 MiB of memory; only the SQLite snapshots touch the disk, capped below the
   available space with a 1 GiB reserve. A copy that fails midway has its partial
   snapshot discarded.
   Each database is consistent at its own capture time; other files use normal
   streaming backup semantics and there is no transaction spanning all files.
   Retention also runs after a failed file backup.
   Earlier snapshots (tags `files` and `local-archives`) held the Hermes data as a gzip
   archive, plus the updater's archives: each one was a full copy. The first successful
   run in the new format deletes them. Each run ends with the repository size, recorded
   with its date in `offsite.json` of the `backups` volume.
   **Watch.** Admin › Status shows the last successful copy. When it is more than
   48 hours old (a stopped timer, failing nights) or the repository is above
   `OFFSITE_MAX_GB` (20 by default: the purge isn't working), the check turns red or
   orange and every admin gets an email and a phone notification, repeated daily until
   it is fixed.
   **Backstop.** The timer below is not the only runner: when no copy has succeeded for
   26 hours (a stopped timer, a missed night), the update service runs
   `agora backup-offsite` itself, then retries every 6 hours while it fails. The script's
   lock keeps the two runs apart, and no update starts while the updater's run is going.
3. `./agora restore-check`: lists the snapshots, checks part of the data, and
   restores the latest dump into a throwaway Postgres (prints the account count).
   It also reads the complete Hermes archive (and the gzip checksum of older
   snapshots), restores its SQLite databases to temporary storage and
   checks their integrity. No production database or volume is overwritten.
   Run it once after setting things up, then from time to time: an untested
   backup is not a backup.

Every night at 2:30, with cron (`crontab -e` as the user that runs Docker):

```cron
30 2 * * * /path/to/agora/infra/agora backup-offsite >> /var/log/agora-backup.log 2>&1
```

Or a systemd timer, `/etc/systemd/system/agora-backup.{service,timer}`:

```ini
# agora-backup.service
[Service]
Type=oneshot
ExecStart=/path/to/agora/infra/agora backup-offsite

# agora-backup.timer
[Timer]
OnCalendar=*-*-* 02:30
Persistent=true
[Install]
WantedBy=timers.target
```

then `systemctl enable --now agora-backup.timer`.

**Full restore** on a new server: install Agora (`git clone`), then

```sh
restic() { docker run --rm -i -e RESTIC_REPOSITORY -e RESTIC_PASSWORD -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY \
  -e AWS_DEFAULT_REGION restic/restic:0.18.0 "$@"; }
restic dump --host agora --tag env latest /data/env/.env > infra/.env   # same secrets as before
cd infra && docker compose -p agora up -d postgres
restic dump --host agora --tag hermes latest /hermes-data.tar \
  | docker run --rm -i -v agora_hermes-data:/data alpine tar -xf - -C /data
restic dump --host agora --tag db latest /agora-db.sql \
  | docker compose -p agora exec -T postgres psql -U agora -d agora -v ON_ERROR_STOP=1 -q
./agora up
```

## Security

What the stack does on its own: HTTPS with HSTS, a strict Content-Security-Policy
on the web app (`Caddyfile`), Hermes and Postgres unreachable from the Internet
(Postgres sits on an internal network that only Hermes and the API join), the
`web` container stripped of every capability but binding 80/443, no open sign-up
(invitations only), rate-limited sign-in, installation code for the first admin.
Images from other sites in agents' replies load only on a click: a reply steered
by a trapped web page could otherwise send the conversation out in an image
address. What's left to you:

**Admin accounts: turn on two-factor authentication** (Settings › Account › Two-step verification). An
admin can re-enable an agent's terminal and drive the update service, which
controls Docker: an admin password is as good as root on the server.

**The server.** `sudo ./harden-host.sh` sets up the firewall (ufw: SSH, 80, 443
only), fail2ban on SSH and automatic security updates. Once your SSH key works,
`sudo ./harden-host.sh --ssh-keys-only` refuses password logins (the script
refuses to do it if your account has no authorized key). Caveat: **Docker
bypasses ufw** for the ports it publishes; only the `web` container publishes
any (80/443). Never add `ports:` to another service (Postgres, Hermes, updater):
it would be open to the Internet whatever ufw says.

**Without Cloudflare: CrowdSec.** It bans IPs that scan or brute-force, and
applies a community blocklist. Caddy writes its access logs as JSON to stdout
(`Caddyfile`); CrowdSec reads them through the Docker API:

```sh
curl -fsSL https://install.crowdsec.net | sudo sh
sudo apt-get install -y crowdsec crowdsec-firewall-bouncer-iptables
sudo cscli collections install crowdsecurity/caddy crowdsecurity/base-http-scenarios crowdsecurity/http-cve
printf 'source: docker\ncontainer_name:\n  - agora-web-1\nlabels:\n  type: caddy\n' \
  | sudo tee /etc/crowdsec/acquis.d/agora-caddy.yaml
```

In `/etc/crowdsec/bouncers/crowdsec-firewall-bouncer.yaml`, add `DOCKER-USER`
to `iptables_chains` (next to `INPUT`): Docker's published ports skip `INPUT`,
bans wouldn't reach them otherwise. Then
`sudo systemctl restart crowdsec crowdsec-firewall-bouncer`.

Opening a conversation with many images downloads one `/api/attachments/<id>`
per image: `http-crawl-non_statics` takes it for a crawl and bans the user (seen
on 2026-10-15, Agora unreachable for 4 hours). Successful attachment downloads
are left out of the scenarios; probes and brute force still count:

```sh
sudo tee /etc/crowdsec/parsers/s02-enrich/agora-attachments-whitelist.yaml <<'EOF'
name: agora/attachments-whitelist
description: "Agora: successful attachment downloads are app traffic, not crawling"
whitelist:
  reason: "Agora attachments (a conversation with many images looks like a crawl)"
  expression:
    - "evt.Meta.http_verb == 'GET' && evt.Meta.http_path startsWith '/api/attachments/' && evt.Meta.http_status in ['200', '206', '304']"
EOF
sudo systemctl reload crowdsec
```

The app itself also calls dozens of distinct `/api/...` paths on load and while it
runs (sessions, pull requests, files): the same scenario banned the admin on
2026-11-04. Successful API calls are left out too; unknown paths (404) and
failed logins (401, 429) still count:

```sh
sudo tee /etc/crowdsec/parsers/s02-enrich/agora-api-whitelist.yaml <<'EOF'
name: agora/api-whitelist
description: "Agora: the web app's successful API calls are app traffic, not crawling"
whitelist:
  reason: "Agora API (the app calls dozens of distinct /api paths on load and while it runs: looks like a crawl)"
  expression:
    - "evt.Meta.http_path startsWith '/api/' && evt.Meta.http_status in ['200', '201', '202', '204', '206', '304']"
EOF
sudo systemctl reload crowdsec
```

A user banned anyway: `sudo cscli decisions delete --ip <ip>`.

**SSH through Tailscale only.** Once `tailscale up` works and you can
connect through the tailnet IP: `sudo ufw allow in on tailscale0 to any port 22 proto tcp`,
then `sudo ufw delete allow 22/tcp`. Every device of the tailnet can then reach
port 22: restrict it to your own machines with an ACL in the Tailscale console,
and remove the devices you no longer use. Disable key expiry for the server in the
Tailscale admin console, or SSH closes on you after 180 days; the host's web
console (VPS panel) remains the way back in.

**Secrets.** Generate each one with `openssl rand -hex 32`; `infra/.env` is
kept in mode 600 by `./agora`. Never commit it. If one leaks, change it and
restart (`./agora up`); `BETTER_AUTH_SECRET` also signs sessions: changing it
signs everyone out.

**In front of the server, two options:**

- *Public instance*: put the domain behind **Cloudflare** (proxied DNS record,
  SSL mode "Full (strict)"). It absorbs DDoS attacks, hides the server's IP and
  adds a WAF. Then uncomment the `trusted_proxies` block at the top of
  `Caddyfile` so that the API, and its rate limiting, sees each visitor's IP
  rather than Cloudflare's (otherwise every visitor shares the same quota).
  Visitors can still bypass Cloudflare if they find the server's IP; ufw can't
  prevent it (Docker ports), a Cloudflare Tunnel can (no port open at all).
- *Team-only instance*: don't expose it at all. **Tailscale** (the server and
  the team's devices on the same private network, then `DOMAIN` on the tailnet
  name) or **Cloudflare Access** (sign-in with the company's Google/Microsoft
  account before reaching Agora). This is the safest option.

**AI spending.** Set a monthly **spending limit** with each AI provider
(OpenAI, Anthropic, OpenRouter…) and a usage alert: a stolen account or an
agent in a loop can otherwise burn the budget in a night. Settings › Usage
shows consumption per person and per agent.

**Monitoring.** An external uptime probe (UptimeRobot, Better Stack, Healthchecks…)
on `https://<DOMAIN>/api/health`, which answers `{"ok":true}`. Check the logs
from time to time (`./agora logs api`): repeated sign-in failures, 401/403.

**Claude Code and Codex engines.** They run on personal Claude and ChatGPT
subscriptions logged in on the machine, for their owner only: set
`CLAUDE_CODE_OWNER_EMAIL` in `.env` to the owner's Agora email to turn them on
(empty: off). The API image ships the `claude` CLI; sign an account in from
Settings › Models. Accounts live in `~/.agora/claude-accounts` and
`~/.agora/codex-accounts` of the API's user, on the data volume.

**Claude Code sessions.** A bot can delegate coding to Claude Code agents that
the conversation watches live (every file read or edited, every command and its
output), and that their owner can write to, approve and stop from the
session's card. An admin turns the `agora_code` toolset on for that bot (Admin
› Agents › Tools); it only works in replies to the subscription's owner. Each
session works in `~/.agora/claude-code/projects/<project>` on the data volume;
Claude Code runs there with `--dangerously-skip-permissions` (no approval asked:
files, commands, network), so only turn the toolset on for bots whose owner
accepts that. When an account hits its subscription limit, the panel offers the
owner's other signed-in Claude accounts (Settings › Models); switching makes it
the active one and the session resumes. A bot that passes `repo` gets a GitHub clone on a working
branch of its own; the owner commits, pushes, opens and merges the pull request
from the session's panel, and Claude Code can use git and `gh` itself. GitHub
access comes from the vault: `GH_TOKEN` (or `GITHUB_TOKEN`), else the GitHub
connector's `MCP_GITHUB_API_KEY`. A fine-grained token needs Contents and Pull
requests (read and write) on the repositories. It is handed to git and `gh`
through the environment only, never written in a clone. What happens in a
session (the owner's instructions from the panel, git actions, last answer) is
given to every bot of the conversation at each of its turns.

**Agents' tools.** Whoever writes to an agent steers its tools, and so does text
planted in a web page it reads or a file it's given. Some Hermes tools give the
server to them: the terminal, code execution, file operations (they can write
anywhere, e.g. another profile's config), the local browser (it reaches the
Hermes dashboard on 127.0.0.1) and computer use. Every agent therefore starts
without them, in the app's conversations and in the scheduled jobs it creates.
Attachments stay readable through a read-only tool limited to the current
conversation (`hermes-plugins/agora_files`). An admin can turn one of these
tools back on for a given agent (Admin › Agent › Tools, after a warning): do
it only for an agent reserved for people you trust. The API also hides its own
secrets from the other processes of the container (non-dumpable process,
children started without them).
