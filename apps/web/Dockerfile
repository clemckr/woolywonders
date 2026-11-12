# Build from the repo root: docker build -f apps/web/Dockerfile .
# Serves the built SPA and proxies /api to the api service, with automatic HTTPS.
FROM node:26-slim AS build

RUN npm install --global pnpm@12.9.1

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
RUN pnpm install --frozen-lockfile --ignore-scripts --filter @woolywonders/web...

COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY apps/web apps/web

# CI already typechecks, so skip the `tsc -b` half of the build script.
RUN pnpm --filter @woolywonders/web exec vite build

FROM caddy:2.10-alpine
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
