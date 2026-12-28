# Lifebase replicas

One image and one PostgreSQL-backed runtime serve every installation. Standard Compose runs `all`. Set `LIFEBASE_ROLE` to distribute the same work across processes. Start with one API and one worker if you need independent scaling. Scale APIs to five and workers to three based on measured demand. More replicas do not increase PostgreSQL capacity.

| Role | Responsibility |
| --- | --- |
| `all` (default) | Run migrations, then serve HTTP and process jobs together. |
| `migrate` | Initialize the shared control schema, migrate the selected database and Better Auth, then exit. |
| `api` | Studio, REST, SDK, MCP, DAV and optional direct IMAP. No scheduler. |
| `worker` | pg-boss schedules, retries, indexing, backups and maintenance jobs. Only `/ready` and `/health` listen for HTTP. |
| `maintenance` | Exclusive offline operation. Requires all serving, migration and backup processes to stop first. |

## Shared configuration

Provision PostgreSQL 17 with pgvector and pg_trgm, and use a direct **session** connection to the writer. Transaction pooling cannot retain the maintenance fence. The database user needs the normal Lifebase migration privileges and `CREATEDB` for recovery; see [database accounts](../deploy/helm/lifebase/README.md#1-prepare-the-database) for a setup without a superuser. Keep the original database available after cutover: `lb_control` there holds the active/previous/candidate pointers, cache epoch, wrapped backup configuration, health, heartbeats and device throttles. Treat it as part of your PostgreSQL backup/PITR plan. A lost control connection terminates the affected process so it will re-read the pointer on restart.

If the server uses TLS, set `LIFEBASE_DATABASE_CA` to its CA file inside every container. Lifebase then verifies the certificate and hostname on every connection. For a publicly trusted certificate use `/etc/ssl/certs/ca-certificates.crt`.

Use the same database login for migration and serving. It needs permission to `SET ROLE lifebase_runtime`. Give all roles the same protected environment file (mode `0600`, outside the checkout) or injected secrets. For a new installation generate separate random values with `openssl rand -hex 32` for each secret below. For existing installations follow the conversion procedure first.

```dotenv
DATABASE_URL=postgres://lifebase:URL_ENCODED_PASSWORD@db.internal/lifebase
LIFEBASE_URL=https://life.example.org
LIFEBASE_PASSWORD=REPLACE_WITH_BOOTSTRAP_SECRET
BETTER_AUTH_SECRET=REPLACE_WITH_IDENTITY_SECRET
# Set to 64 hexadecimal characters before starting.
LIFEBASE_WRAPPING_KEY=
LIFEBASE_STORAGE=postgres
LIFEBASE_SAMPLE=false
LIFEBASE_CACHE_MODE=off
```

Use an origin without a trailing slash, and keep `PORT` at 4310 for these examples. The initial migration binds the origin, bootstrap password and identity and wrapping keys together. Changing any of them independently prevents startup. Keep an offline copy. Preserve matching login, OIDC, SMTP, push, model, integration, timezone and telemetry settings on each instance. Restrict any trusted proxies to actual ingress addresses. Route HTTPS traffic to API pods only, preserving Host, Origin, DAV methods and request bodies. Sticky sessions are unnecessary. Direct Notes sync remains preview and requires separate TCP routing and injected TLS files. Code Mode requires the isolated, network-disabled sandbox and a shared Unix socket as in the standard Compose `code` profile; leave `LIFEBASE_SANDBOX` unset without that isolation.

Records, revisions, device state, cursors, grants, sessions, job queues, vectors and PostgreSQL attachments survive a complete application restart. Optional `LIFEBASE_STORAGE=s3` needs the same bucket and credentials on every role. Scratch space in `/tmp` must accommodate a full backup or restore; size it explicitly for large archives. The local embedding model ships in the image.

## Compose

Build or select the same tested image for every role. Use a reachable database host, not the host loopback address inside a container.

```sh
export LIFEBASE_IMAGE=lifebase:release
export LIFEBASE_CLUSTER_ENV=/absolute/path/to/cluster.env
docker compose -f deploy/cluster.compose.yaml up -d --scale api=2 --scale worker=1
docker compose -f deploy/cluster.compose.yaml up -d --scale api=5 --scale worker=2
```

The migration service must exit successfully. The loopback gateway listens on `LIFEBASE_PORT` (4310 by default) and refreshes Docker DNS. Terminate TLS at your ingress. Allow DNS to settle after scaling. To release resources use `docker compose -f deploy/cluster.compose.yaml down`. The database runs independently.

For Code Mode on a single Docker host, append `-f deploy/cluster-code.compose.yaml` after `-f deploy/cluster.compose.yaml` on every command. The isolated runner receives neither the shared environment nor network access. The only shared volume holds a disposable Unix socket. A PostgreSQL transaction holds one of three execution slots per credential across API replicas. Losing the API connection releases its slots. Do not attach a sandbox to the API network.

For post-RC5 declarative sign-in, copy `config.example.yaml` from the cluster archive to a private location, edit it, and mount it with the referenced secrets. Set `LIFEBASE_AUTH_CONFIG` and `LIFEBASE_AUTH_DIRECTORY` to absolute host paths in the Compose shell. Add `-f cluster-auth.compose.yaml` after `-f cluster.compose.yaml` for both migration and service startup. The overlay mounts only on `migrate` and `api`. Shared environment settings override individual file fields. Roll out new files by recreating the migration job and APIs together.

## Kubernetes

Use the [Helm chart](../deploy/helm/lifebase/README.md). It runs the migration as a pre-install and pre-upgrade hook, then starts the API and worker Deployments from the same settings. Supply an external PostgreSQL server and an existing Secret with the credentials above. Code Mode and direct IMAP Notes sync are unavailable: the sandbox needs a pod without network access, and Notes needs separate TCP routing.

`/health` checks liveness. `/ready` checks the active database and vector support. SIGTERM stops admissions and allows up to 30 seconds for HTTP drain; allow at least 45 seconds before forced termination. Use surge rollouts only for schema-compatible versions. For incompatible migrations, drain first and take a verified recovery point. Keep the previous image and database until validation finishes.

## Capacity and work ownership

Default pool ceilings: `LIFEBASE_DB_POOL=6`, `LIFEBASE_AUTH_POOL=2`, `LIFEBASE_JOB_POOL=3`. Each process holds one additional control connection. Allow 12 connections for `all`, 45 for five APIs and 30 for three workers (identity pool unused on workers). Include surge pods, migrations, backup subprocesses, restore targets, operators and other clients in the PostgreSQL budget. HTTP admission reserves three application connections for nested work, queues up to four requests per remaining slot for one second, then returns 503 with `Retry-After: 1`. Retry safe reads; use idempotency keys or check write results before replaying.

pg-boss coordinates recurring singleton jobs and retries. Workers claim stale indexing rows with transaction-scoped advisory locks. A dead worker releases claims on disconnect; writes check record versions and model generation. External calls may repeat after a crash. Deduplicate webhook deliveries by `Idempotency-Key`. Owner health shows recent worker heartbeats; allow up to 45 seconds for an abruptly killed pod to disappear.

When PostgreSQL restarts or fails over, every replica exits, so that none keeps working against the old server. The orchestrator restarts them, and each waits up to 35 seconds for a writable server before it exits again. Requests fail until the new primary accepts connections and the replicas are ready.

## Scale an installation

1. If upgrading an older installation, [upgrade in place first](UPGRADES.md#upgrade-an-installation). Verify a backup and record the active database name in Settings → Backups.
2. Keep `DATABASE_URL` pointed at the **original** database even after a restore. Keep `LIFEBASE_PASSWORD`, origin and both keys unchanged. To replace a secrets volume with injected secrets, use the exact text of `accounts.key` as `BETTER_AUTH_SECRET` and the 64-character hex encoding of the binary `ai.key` as `LIFEBASE_WRAPPING_KEY`. Transfer them privately.
3. Use the same S3 configuration on all roles. If using a backup directory, mount the same durable directory on all processes and set `LIFEBASE_BACKUPS_DIR`. For ephemeral containers, configure encrypted S3 instead.
4. Start the desired roles with the same image. The split Compose file and Helm chart run `migrate` before serving. Verify sign-in, a file download, device sync and a restore drill. Scaling does not require exporting or restoring data.

## Backup, activation and rollback

PostgreSQL alone suffices for live data. For application-managed snapshots configure an independent encrypted S3-compatible destination in Settings → Backups or use server settings. Keep the recovery key, bucket credentials and deployment secrets separately. The archive excludes `lb_control`; a new installation can configure the original destination to read its snapshots. Schedule changes propagate to workers within 30 seconds. Test restores regularly.

**Restore copy** takes a safety snapshot, verifies integrity and stages a new database. Confirm its exact name in Settings. For standard Compose see [recovery](BACKUPS.md#activate-or-roll-back). For split Compose, stop all roles, then run:

```sh
docker compose -f deploy/cluster.compose.yaml down
docker compose -f deploy/cluster.compose.yaml run --rm --no-deps \
  -e LIFEBASE_ROLE=maintenance -e LIFEBASE_MAINTENANCE=activate \
  -e LIFEBASE_TARGET_DATABASE="$CANDIDATE" migrate
docker compose -f deploy/cluster.compose.yaml up -d
```

For Kubernetes follow [offline maintenance](../deploy/helm/lifebase/README.md#offline-maintenance) in the chart guide. Use `rollback` with the exact previous database name to switch back. Both operations reset sessions and change the cache epoch. Neither merges later edits. A failed target check leaves the active pointer unchanged.

## Cache modes

`off` is the default unless `LIFEBASE_CACHE_URL` is set. Explicit `off` wins. `memory` uses only a bounded per-process LRU (`LIFEBASE_CACHE_MAX_MEMORY_MB`, default 32, range 1–1024). `valkey` uses the configured server. `hybrid` checks memory first and shares remote query vectors and provider catalogs; local-model vectors stay in memory. Use a `rediss://` URL. The shared cache key is derived from the wrapping key unless you supply `LIFEBASE_CACHE_KEY` (64 random hex characters). Rotate the cache key to start cold; the cache is disposable.

Keys incorporate the deployment epoch, tenant, principal, credential, client and provider inputs. Authenticated encrypted entries expire after five minutes for query vectors and one minute for catalogs. Only identical in-flight reads on the same pod coalesce. Sessions, grants, records, balances, search rankings and projected views are never served from this cache. A Valkey outage falls back to the provider or local tier. Flushing Valkey does not flush unexpired per-pod entries. Relationship indexes are built only over the current permission-filtered rows.

## Verification

`node tools/ci-suite.mjs replicas` uses a disposable loopback `TEST_DATABASE_URL` ending in `_integration`, matching PostgreSQL 17 tools (or `TEST_PG_CONTAINER`), Docker, and test-only `TEST_S3_ENDPOINT`, `TEST_S3_ACCESS` and `TEST_S3_SECRET`. It creates a separate database and bucket. Run `pnpm test:relationships` for the in-process rollup comparison. The replica read timings exercise two concurrent readers and are smoke measurements, not saturation or capacity estimates.
