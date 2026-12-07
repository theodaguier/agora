# API container = Agora app image layered on the Hermes image (which provides the
# `hermes` CLI used by the API). Rebuilt in place in a few seconds when the app
# or Hermes changes version.
ARG APP_IMAGE
ARG HERMES_IMAGE

FROM ${APP_IMAGE} AS app
FROM oven/bun:1.3.9-slim AS bun

FROM ${HERMES_IMAGE}
ARG HERMES_VERSION=""
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
# Claude Code CLI: the Claude Code engine and the sessions bots start (code-sessions.ts), on
# accounts signed in from Settings › Models. `claude update` (Admin › Host) installs newer
# versions under $HOME/.local on the data volume, which comes first in PATH.
RUN npm install -g @anthropic-ai/claude-code && npm cache clean --force && claude --version
# GitHub CLI for the sessions: Claude Code uses it (pull requests, issues) with the vault's GitHub
# token, which code-git.ts hands it in GH_TOKEN.
ARG GH_VERSION=2.101.0
RUN arch="$(dpkg --print-architecture)" \
 && curl -fsSL "https://github.com/cli/cli/releases/download/v${GH_VERSION}/gh_${GH_VERSION}_linux_${arch}.tar.gz" \
    | tar -xz -C /tmp \
 && install -m 0755 "/tmp/gh_${GH_VERSION}_linux_${arch}/bin/gh" /usr/local/bin/gh \
 && rm -rf "/tmp/gh_${GH_VERSION}_linux_${arch}" \
 && gh --version
# Orca's Linux server (orca.dev, apps/api server-orca.ts): the API runs `orca serve` beside itself; the
# sessions that run here get their worktrees from it, and people pair their own Orca with it to see them.
ARG ORCA_VERSION=1.4.295
RUN arch="$(dpkg --print-architecture | sed 's/amd64/x64/')" \
 && curl -fsSL "https://github.com/stablyai/orca/releases/download/v${ORCA_VERSION}/orca-server-linux-${arch}.tar.gz" | tar -xz -C /opt \
 && ln -s "/opt/orca-server-${ORCA_VERSION}-linux-${arch}/bin/orca-ide" /usr/local/bin/orca \
 && orca --help > /dev/null
# Machines SSH (apps/api ssh.ts): ssh, ssh-agent, ssh-keygen and ssh-keyscan for the API, and ssh, scp,
# sftp and rsync for the code sessions.
RUN (command -v ssh-agent && command -v rsync) >/dev/null \
 || (apt-get update && apt-get install -y --no-install-recommends openssh-client rsync && rm -rf /var/lib/apt/lists/*)
# Browsers for the sessions' Playwright, with their system libraries: a session downloading one
# hangs, and cannot write to PLAYWRIGHT_BROWSERS_PATH (inherited from Hermes, owned by root).
# Full Chromium and the headless shell; /usr/local/bin/chromium is the path given to Claude Code
# for a project whose Playwright wants another revision (code-sessions.ts).
ARG PLAYWRIGHT_VERSION=1.63.0
RUN npx -y "playwright@${PLAYWRIGHT_VERSION}" install --with-deps chromium chromium-headless-shell \
 && npm cache clean --force \
 && chmod -R a+rX "$PLAYWRIGHT_BROWSERS_PATH" \
 && ln -s "$(ls -d "$PLAYWRIGHT_BROWSERS_PATH"/chromium-*/chrome-linux*/chrome | tail -1)" /usr/local/bin/chromium \
 && chromium --headless=new --no-sandbox --dump-dom about:blank > /dev/null
# Each of these browsers shows itself on its conversation's screen when a session launches it
# (infra/chromium-screen.sh stands in for it, the binary becomes <name>.real), and agora-browser
# gives a session a browser that outlives its replies.
# Before the app's copy: moving the browsers rewrites ~500 MB, and this layer stays cached from one
# app version to the next as long as these two scripts don't change.
COPY --from=app /app/infra/chromium-screen.sh /app/infra/agora-browser.sh /opt/agora-browser/
RUN browsers="$(find "$PLAYWRIGHT_BROWSERS_PATH" -mindepth 3 -maxdepth 3 -type f \( -name chrome -o -name chrome-headless-shell -o -name headless_shell \))" \
 && [ -n "$browsers" ] \
 && for b in $browsers; do mv "$b" "$b.real" && install -m 0755 /opt/agora-browser/chromium-screen.sh "$b"; done \
 && chromium --headless=new --no-sandbox --dump-dom about:blank > /dev/null \
 && install -m 0755 /opt/agora-browser/agora-browser.sh /usr/local/bin/agora-browser
# Playwright MCP: the web browser of the bots on Claude Code and Codex, connected over CDP to their
# conversation's Chromium above (apps/api engine-browser.ts, same version as PLAYWRIGHT_MCP_VERSION there).
# It drives an existing browser: none to download.
ARG PLAYWRIGHT_MCP_VERSION=0.0.86
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install -g "@playwright/mcp@${PLAYWRIGHT_MCP_VERSION}" && npm cache clean --force \
 && playwright-mcp --version
# Whisper for voice messages (apps/api transcribe.ts): faster-whisper in a venv of its own, on Hermes's
# Python, apart from Hermes's packages. The model is downloaded on the data volume at first start.
ARG FASTER_WHISPER_VERSION=1.2.1
RUN uv venv /opt/whisper --python /opt/hermes/.venv/bin/python3 \
 && uv pip install --no-cache --python /opt/whisper/bin/python "faster-whisper==${FASTER_WHISPER_VERSION}" \
 && /opt/whisper/bin/python -c "import faster_whisper"
COPY --from=app /app /app
ENV NODE_ENV=production \
    HOME=/opt/data \
    HERMES_HOME=/opt/data \
    HERMES_BIN=/opt/hermes/.venv/bin/hermes \
    HERMES_VERSION=${HERMES_VERSION} \
    PORT=3001 \
    CHROMIUM_PATH=/usr/local/bin/chromium \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    PUPPETEER_SKIP_DOWNLOAD=1 \
    PUPPETEER_EXECUTABLE_PATH=/usr/local/bin/chromium \
    WHISPER_PYTHON=/opt/whisper/bin/python
WORKDIR /app/apps/api
ENTRYPOINT []
CMD ["sh", "-c", "bun x drizzle-kit migrate && exec bun src/index.ts"]
