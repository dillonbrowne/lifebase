FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS node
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
# Keep the same Node binary and glibc ABI as the build. Install signed OS
# packages into a separate root, without a package manager or setuid helpers.
FROM cgr.dev/chainguard/wolfi-base@sha256:2784fca8e78c1f0625487a63bc01b0c86c5fe66c1f3f67ed6bbed48aa6f16200 AS wolfi
FROM wolfi AS filesystem
RUN apk --root /runtime --initdb --no-cache --keys-dir /etc/apk/keys --repositories-file /etc/apk/repositories add \
    wolfi-baselayout busybox glibc libstdc++ libatomic tzdata ca-certificates-bundle \
    zlib liblz4-1 libzstd1 openssl-3.6-libssl krb5-libs libldap-2.7 && \
    chroot /runtime /bin/sh -ec 'addgroup -g 1000 node; adduser -D -u 1000 -G node node'

# Wolfi's packaged 17 client lags upstream. Build the three utilities and
# libpq from the same verified patch release, including TLS and dump codecs.
FROM wolfi AS pgtools
RUN apk add --no-cache build-base bison flex perl openssl-3.6-dev zlib-dev lz4-dev zstd-dev krb5-dev openldap-dev
ADD --checksum=sha256:9cf136a703d8ee2f83465c43be4e9e8e7930c82b0bfba13be7e2537be769ac55 https://ftp.postgresql.org/pub/source/v17.12/postgresql-17.12.tar.bz2 /tmp/postgres.tar.bz2
WORKDIR /src
# The client subdirectories recurse into the same library targets. Parallel
# submakes can run multiple writers on libpgport.a during a clean build.
RUN tar -xjf /tmp/postgres.tar.bz2 --strip-components=1 && \
    ./configure --prefix=/usr/local --without-icu --without-readline --with-ssl=openssl --with-lz4 --with-zstd --with-gssapi --with-ldap && \
    make -C src/backend generated-headers && \
    make -j1 -C src/bin/pg_dump && make -j1 -C src/bin/scripts pg_isready && \
    mkdir -p /tools/bin /tools/lib /tools/share/doc/postgresql && \
    cp src/bin/pg_dump/pg_dump src/bin/pg_dump/pg_restore src/bin/scripts/pg_isready /tools/bin/ && \
    cp -L src/interfaces/libpq/libpq.so.5 /tools/lib/ && \
    cp COPYRIGHT /tools/share/doc/postgresql/

FROM scratch AS runtime
COPY --from=filesystem /runtime/ /
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/LICENSE /usr/local/share/doc/node/LICENSE
COPY --from=pgtools /tools/ /usr/local/
WORKDIR /app
ENV NODE_ENV=production
RUN node --version && pg_dump --version && pg_restore --version && pg_isready --version
COPY --from=production /app/ ./
COPY --from=build /app/dist dist
COPY apps/api apps/api
COPY apps/sandbox apps/sandbox
COPY packages packages
COPY tsconfig.json LICENSE NOTICE ./
RUN mkdir -p /app/.lifebase/files /app/.lifebase/backups /app/.lifebase/secrets /run/lifebase && chown -R node:node /app/.lifebase /run/lifebase
ARG REVISION=dev
ARG VERSION=dev
LABEL org.opencontainers.image.source="https://github.com/dillonbrowne/lifebase" org.opencontainers.image.revision=$REVISION org.opencontainers.image.version=$VERSION org.opencontainers.image.licenses="AGPL-3.0-only"
ENV LIFEBASE_REVISION=$REVISION
USER node
EXPOSE 4310
CMD ["node","--import","tsx","apps/api/server.ts"]
