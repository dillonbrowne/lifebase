FROM node:24-trixie-slim AS base
RUN npm install -g pnpm@10.33.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --parents apps/*/package.json packages/*/package.json ./
FROM base AS build
RUN --mount=type=cache,id=lifebase-pnpm,target=/store pnpm install --store-dir=/store --frozen-lockfile
COPY . .
RUN pnpm build
FROM base
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client-17 && rm -rf /var/lib/apt/lists/*
RUN --mount=type=cache,id=lifebase-pnpm,target=/store pnpm install --store-dir=/store --frozen-lockfile --prod
COPY --from=build /app/dist dist
COPY apps/api apps/api
COPY apps/sandbox apps/sandbox
COPY packages packages
COPY tsconfig.json .
RUN mkdir -p /app/.lifebase/files /app/.lifebase/backups /app/.lifebase/secrets /run/lifebase && chown -R node:node /app/.lifebase /run/lifebase
USER node
EXPOSE 4310
CMD ["node","--import","tsx","apps/api/server.ts"]
