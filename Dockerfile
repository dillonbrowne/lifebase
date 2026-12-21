FROM node:24-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS node
FROM node AS base
RUN npm install -g pnpm@10.33.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --parents apps/*/package.json packages/*/package.json ./
FROM base AS build
RUN --mount=type=cache,id=lifebase-pnpm,target=/store pnpm install --store-dir=/store --frozen-lockfile
COPY . .
RUN pnpm build
FROM base AS production
RUN --mount=type=cache,id=lifebase-pnpm,target=/store pnpm install --store-dir=/store --frozen-lockfile --prod
FROM node
WORKDIR /app
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
ARG REVISION=dev
ARG VERSION=dev
LABEL org.opencontainers.image.source="https://github.com/dillonbrowne/lifebase" org.opencontainers.image.revision=$REVISION org.opencontainers.image.version=$VERSION org.opencontainers.image.licenses="AGPL-3.0-only"
ENV LIFEBASE_REVISION=$REVISION
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client-17 && rm -rf /var/lib/apt/lists/*
COPY --from=production /app/ ./
COPY --from=build /app/dist dist
COPY apps/api apps/api
COPY apps/sandbox apps/sandbox
COPY packages packages
COPY tsconfig.json LICENSE LICENSE-APACHE NOTICE ./
RUN mkdir -p /app/.lifebase/files /app/.lifebase/backups /app/.lifebase/secrets /run/lifebase && chown -R node:node /app/.lifebase /run/lifebase
USER node
EXPOSE 4310
CMD ["node","--import","tsx","apps/api/server.ts"]
