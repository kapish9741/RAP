# syntax=docker/dockerfile:1.7
# One image for every server role (ADR-0001). Cloud Run runs `main`; the migration job runs `migrate`.
# Build: docker build -t roadside-server .   (multi-arch base: works on arm64 Macs and amd64 Cloud Run)

ARG NODE_VERSION=22.22.1

FROM node:${NODE_VERSION}-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
RUN pnpm --filter @roadside/server build
# Production node_modules for the server only (workspace packages are already bundled into dist/).
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter @roadside/server deploy --prod --legacy /out \
 && cp -r apps/server/dist /out/dist \
 && cp -r packages/database/migrations /out/migrations

FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=build --chown=node:node /out/package.json ./package.json
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
COPY --from=build --chown=node:node /out/migrations ./migrations
USER node
EXPOSE 8080
# Cloud Run sends SIGTERM and waits; the server drains sockets and jobs before exiting.
CMD ["node", "--enable-source-maps", "dist/main.mjs"]
