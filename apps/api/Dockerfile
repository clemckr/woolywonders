# Build from the repo root: docker build -f apps/api/Dockerfile .
FROM node:26-slim

RUN npm install --global pnpm@12.9.1

WORKDIR /app

# Manifests first so the install layer is cached until dependencies change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter @woolywonders/api...

# Node runs the TypeScript sources directly, there is no build step.
COPY packages/core packages/core
COPY apps/api apps/api

WORKDIR /app/apps/api
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["node", "src/index.ts"]
