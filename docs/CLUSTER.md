# Lifebase replicas

Use the standard Compose setup for a single server. Use this deployment for replaceable API containers, independent background work and no persistent application volumes. Start with one API and one worker. Scale APIs to five and workers to three based on measured demand. More replicas do not increase PostgreSQL capacity.

| Role | Responsibility |
| --- | --- |
| `all` (default) | Existing single-server migration, HTTP, jobs and local recovery. `LIFEBASE_CLUSTER=true` selects shared state and requires the migration job first. |
| `migrate` | Initialize the shared control schema, migrate the selected database and Better Auth, then exit. |
| `api` | Studio, REST, SDK, MCP, DAV and optional direct IMAP. No scheduler. |
| `worker` | pg-boss schedules, retries, indexing, backups and maintenance jobs. Only `/ready` and `/health` listen for HTTP. |
| `maintenance` | Exclusive offline operation. Fails if any clustered API, worker or migration session holds the deployment lock. |

## Shared configuration

Provision PostgreSQL 17 with pgvector and pg_trgm, and use a direct **session** connection to the writer. Transaction pooling cannot retain the maintenance fence. The database user needs the normal Lifebase migration privileges and `CREATEDB` for recovery; see [database accounts](../deploy/helm/lifebase/README.md#1-prepare-the-database) for a setup without a superuser. Keep the original database available after cutover: `lb_control` there holds the active/previous/candidate pointers, cache epoch, wrapped backup configuration, health, heartbeats and device throttles. Treat it as part of your PostgreSQL backup/PITR plan. A lost control connection terminates the affected process so it will re-read the pointer on restart.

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

## Kubernetes

Use the [Helm chart](../deploy/helm/lifebase/README.md). It runs the migration as a pre-install and pre-upgrade hook, then starts the API and worker Deployments from the same settings. Supply an external PostgreSQL server and an existing Secret with the credentials above. Code Mode and direct IMAP Notes sync are unavailable: the sandbox needs a pod without network access, and Notes needs separate TCP routing.

`/health` checks liveness. `/ready` checks the active database and vector support. SIGTERM stops admissions and allows up to 30 seconds for HTTP drain; allow at least 45 seconds before forced termination. Use surge rollouts only for schema-compatible versions. For incompatible migrations, drain first and take a verified recovery point. Keep the previous image and database until validation finishes.

## Capacity and work ownership

Default cluster pool ceilings: `LIFEBASE_DB_POOL=6`, `LIFEBASE_AUTH_POOL=2`, `LIFEBASE_JOB_POOL=3`. Each process holds one additional control connection. Five APIs need at most 45 connections and three workers up to 30 (identity pool unused on workers). Include surge pods, migrations, backup subprocesses, restore targets, operators and other clients in the PostgreSQL budget. Single-server defaults are 16/6/3. Cluster HTTP admission reserves three application connections for nested work, queues up to four requests per remaining slot for one second, then returns 503 with `Retry-After: 1`. Retry safe reads; use idempotency keys or check write results before replaying.

pg-boss coordinates recurring singleton jobs and retries. Workers claim stale indexing rows with transaction-scoped advisory locks. A dead worker releases claims on disconnect; writes check record versions and model generation. External calls may repeat after a crash. Deduplicate webhook deliveries by `Idempotency-Key`. Owner health shows recent worker heartbeats; allow up to 45 seconds for an abruptly killed pod to disappear.

When PostgreSQL restarts or fails over, every replica exits, so that none keeps working against the old server. The orchestrator restarts them, and each waits up to 35 seconds for a writable server before it exits again. Requests fail until the new primary accepts connections and the replicas are ready.

## Convert an installation

1. Verify a backup and record the **active** database name in Settings → Backups. Stop the old application and sandbox. Never run a legacy server concurrently with a cluster. Keep the old volumes, image and environment for rollback.
2. Point `DATABASE_URL` at that active database, even if a single-server restore previously changed it. Keep `LIFEBASE_PASSWORD`, origin and `BETTER_AUTH_SECRET` unchanged. If identity used `accounts.key`, supply its exact text. Convert the existing binary `ai.key` to 64 hex characters for `LIFEBASE_WRAPPING_KEY` (e.g. `xxd -p -c 32 ai.key` in a private shell). Generate new keys only when the installation has no corresponding key or encrypted data.
3. Run `docker compose -f deploy/cluster.compose.yaml run --rm migrate`. For local attachments, mount the old files directory read-only and run:

   ```sh
   docker compose -f deploy/cluster.compose.yaml run --rm --no-deps \
     -v "$OLD_FILES:/app/.lifebase/files:ro" \
     -e LIFEBASE_ROLE=maintenance -e LIFEBASE_MAINTENANCE=attachments migrate
   ```

   Use the existing volume name or absolute directory for `OLD_FILES`. Each checksum is verified before and after insertion. References switch per checksum in one transaction; repeat after fixing any damaged source. Source files are retained. Pods refuse to start with local references. For existing S3 references keep the bucket accessible even if new uploads use PostgreSQL.
4. For previously saved encrypted S3 settings use the same command with `-v "$OLD_CONFIG:/app/.lifebase/secrets:ro"` and `LIFEBASE_MAINTENANCE=import-settings` instead. Environment-managed settings go in the shared environment. Local-only archives and previous recovery pointers remain with the old installation; retain them separately. Set up an independent encrypted destination for new cluster snapshots.
5. Start replicas, verify counts, sign-in, a file download and device sync, then test an encrypted restore. Conversion retains sessions and device credentials. Restoring from a snapshot intentionally invalidates them.

## Backup, activation and rollback

PostgreSQL alone suffices for live data. For application-managed snapshots configure an independent encrypted S3-compatible destination in Settings → Backups or use server settings. Keep the recovery key, bucket credentials and deployment secrets separately. The archive excludes `lb_control`; a new installation can configure the original destination to read its snapshots. Schedule changes propagate to workers within 30 seconds. Test restores regularly.

**Restore copy** takes a safety snapshot, verifies integrity and stages a new database. Confirm its exact name in Settings. Stop all clustered roles, then run:

```sh
docker compose -f deploy/cluster.compose.yaml down
docker compose -f deploy/cluster.compose.yaml run --rm --no-deps \
  -e LIFEBASE_ROLE=maintenance -e LIFEBASE_MAINTENANCE=activate \
  -e LIFEBASE_TARGET_DATABASE="$CANDIDATE" migrate
docker compose -f deploy/cluster.compose.yaml up -d
```

For Kubernetes follow [offline maintenance](../deploy/helm/lifebase/README.md#offline-maintenance) in the chart guide. Use `rollback` with the exact previous database name to switch back. Both operations reset sessions and change the cache epoch. Neither merges later edits. A failed target check leaves the active pointer unchanged.

## Cache modes

`off` is the default unless `LIFEBASE_CACHE_URL` is set, which preserves existing Valkey opt-in. Explicit `off` wins. `memory` uses only a bounded per-process LRU (`LIFEBASE_CACHE_MAX_MEMORY_MB`, default 32, range 1–1024). `valkey` uses the configured server. `hybrid` checks memory first and shares remote query vectors and provider catalogs; local-model vectors stay in memory. For shared modes supply a dedicated `LIFEBASE_CACHE_KEY` (64 random hex characters) and a `rediss://` URL. Rotate the cache key to start cold; the cache is disposable.

Keys incorporate the deployment epoch, tenant, principal, credential, client and provider inputs. Authenticated encrypted entries expire after five minutes for query vectors and one minute for catalogs. Only identical in-flight reads on the same pod coalesce. Sessions, grants, records, balances, search rankings and projected views are never served from this cache. A Valkey outage falls back to the provider or local tier. Flushing Valkey does not flush unexpired per-pod entries. Relationship indexes are built only over the current permission-filtered rows.

## Verification

`node tools/ci-suite.mjs replicas` uses a disposable loopback `TEST_DATABASE_URL` ending in `_integration`, matching PostgreSQL 17 tools (or `TEST_PG_CONTAINER`), Docker, and test-only `TEST_S3_ENDPOINT`, `TEST_S3_ACCESS` and `TEST_S3_SECRET`. It creates a separate database and bucket. Run `pnpm test:relationships` for the in-process rollup comparison. The replica read timings exercise two concurrent readers and are smoke measurements, not saturation or capacity estimates.
