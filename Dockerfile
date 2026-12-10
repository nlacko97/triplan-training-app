# Production image: the Nuxt/Nitro node-server build, plus a tiny migration runner.
# Build:  docker build --platform linux/amd64 -t triplan .
# Run:    docker run --env-file .env.prod -p 3000:3000 triplan
# On start it applies pending Drizzle migrations, then serves on $PORT (default 3000).
# Scheduled tasks (nuxt.config scheduledTasks) run inside this one process, so run
# exactly ONE instance.

FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NUXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
# `npm install`, not `npm ci`: the lock omits the @emnapi/* deps of an optional
# wasm32 rolldown binding (npm bug), so `npm ci` refuses it. The lock still pins
# every version that is in it.
# Skip lifecycle scripts here: postinstall runs `nuxt prepare`, which needs the source.
RUN npm install --ignore-scripts --no-audit --no-fund
COPY . .
RUN npx nuxt prepare && NODE_OPTIONS=--max-old-space-size=4096 npx nuxt build

# Migration runner deps, pinned to the app's versions (the Nitro bundle doesn't ship the migrator).
FROM node:24-bookworm-slim AS migrate-deps
WORKDIR /migrate
RUN npm init -y >/dev/null && npm install --omit=dev --no-audit --no-fund drizzle-orm@0.45.4 pg@8.23.1

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    NUXT_TELEMETRY_DISABLED=1 \
    HOST=0.0.0.0 \
    PORT=3000 \
    NODE_OPTIONS=--max-old-space-size=384
COPY --from=build /app/.output ./.output
COPY --from=migrate-deps /migrate/node_modules ./migrate/node_modules
COPY server/db/migrations ./migrate/migrations
COPY docker/migrate.mjs ./migrate/migrate.mjs
COPY docker/entrypoint.sh ./entrypoint.sh
RUN chmod +x ./entrypoint.sh && chown -R node:node /app
USER node
EXPOSE 3000
CMD ["./entrypoint.sh"]
