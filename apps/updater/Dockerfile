# Update service: Bun + Docker/Compose CLI (drives the host's daemon).
# Build context: repo root.
FROM oven/bun:1.3.9-alpine
ARG APP_VERSION=0.0.0
# git + su-exec: keeps the server's checkout on the running version's tag (src/repo.ts).
# bash + flock: runs infra/agora backup-offsite when the host's timer missed it (src/offsite.ts).
RUN apk add --no-cache docker-cli docker-cli-compose git su-exec bash flock
WORKDIR /app
COPY apps/updater/package.json apps/updater/tsconfig.json ./
COPY apps/updater/src src
COPY apps/updater/hermes-archive.py ./
LABEL org.opencontainers.image.title="Agora updater" org.opencontainers.image.version="${APP_VERSION}"
# Absolute path: compose sets working_dir to the host's infra directory.
CMD ["bun", "/app/src/main.ts"]
