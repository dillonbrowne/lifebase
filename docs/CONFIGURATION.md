# Configuration

Compose reads `.env`; [`.env.example`](../.env.example) lists the settings with comments. Related guides: [sign-in and proxies](ACCOUNTS.md), [storage and backups](BACKUPS.md), [AI models](AI.md) and [replicas](CLUSTER.md).

## Docker installation

Use recent Docker Compose and BuildKit (Dockerfile 1.20 or later for `COPY --parents`). Follow the [quick start](../README.md#quick-start) for the commands.

Set `LIFEBASE_PASSWORD` to a private bootstrap password and `POSTGRES_PASSWORD` to a separate URL-safe database password. Set `TZ` to your timezone and `LIFEBASE_URL` to the exact external origin for a proxy or custom hostname. `LIFEBASE_SAMPLE=true` adds an example workspace **on first initialization only**; the default Compose workspace is empty.

Open **http://127.0.0.1:4310**. The application port binds to loopback. PostgreSQL has no published port. `docker compose down` preserves the `data`, `attachments`, `secrets` and `backups` volumes. `/health` checks liveness; `/ready` checks the workspace database and pgvector. Versioned migrations run at startup. Changing a Postgres container's environment does not change an already-initialized password.

## Replicas and Kubernetes

The default `all` role runs migrations and starts both the API and background jobs. Every role uses the same PostgreSQL database selection, deployment lock, sign-in limits and job coordination. The first migration binds the original public origin, bootstrap password, account secret and wrapping key. Keep these values stable. Compose can generate the two keys in the secrets volume. For replaceable containers inject `BETTER_AUTH_SECRET` and `LIFEBASE_WRAPPING_KEY` on every process.

For 1–5 API replicas and separately scaled workers, use the [cluster deployment guide](CLUSTER.md) or, on Kubernetes, the [Helm chart](../deploy/helm/lifebase/README.md) with your own PostgreSQL server. With PostgreSQL attachment storage, all durable application data is in PostgreSQL. Application containers can start with read-only filesystems and disposable scratch space. No sticky sessions or cache service are required. Keep deployment keys and disaster recovery copies independently.

## Optional cache

Lifebase runs without a cache by default. If you repeat semantic searches or use a metered embedding provider, Valkey can reuse the query vector for five minutes. Provider model lists are cached for one minute. PostgreSQL still evaluates every search against current records and permissions. Text-only searches don't use Valkey.

For a bounded local cache alone, set `LIFEBASE_CACHE_MODE=memory` (32 MiB per process by default). `hybrid` combines local reuse with shared Valkey for remote computations. `off` explicitly disables caching even with a URL configured. See [cache modes](CLUSTER.md#cache-modes).

For a source installation, generate a separate password with `openssl rand -hex 32`, set `LIFEBASE_CACHE_PASSWORD` in `.env`, then run:

```sh
docker compose -f compose.yaml -f deploy/valkey.compose.yaml up -d --build
```

Keep both `-f` flags on subsequent deployments. The overlay exposes no host port and limits Valkey to 128 MiB of evictable data with persistence disabled. For an existing Valkey server instead, use the base Compose file and set `LIFEBASE_CACHE_URL` to `rediss://username:password@host:6379/0` (URL-encode credentials; use `redis://` only on a trusted private network). See [installation and removal](UPGRADES.md#optional-valkey) and [cache monitoring](OBSERVABILITY.md#check-the-cache).

## Monitoring

The original instance owner can open **Settings → System health** for backup freshness, restore drill outcomes, indexing, jobs, database connections, API latency and telemetry configuration. This works without a collector. To send metrics, traces and logs to Grafana Alloy or another OpenTelemetry collector, follow the [monitoring guide](OBSERVABILITY.md). External export and browser measurements are off by default.

## Optional server settings

| Variable | Use |
| --- | --- |
| `LIFEBASE_UPDATE_CHECK` | Set to `false` to disable [update notices](UPGRADES.md#update-notices) and the server’s GitHub release check. In Helm, set `config.LIFEBASE_UPDATE_CHECK` to `"false"`. |
| `LIFEBASE_SOURCE_URL` | For modified builds, link **Help & feedback → Source code** to the complete corresponding source for that version. Use an accessible HTTPS URL without credentials, query or fragment. Verify it from a regular user account. |
| `LIFEBASE_CHAT_URL`, `LIFEBASE_CHAT_MODEL`, `LIFEBASE_CHAT_KEY` | OpenAI-compatible base URL including `/v1`, model with JSON response support, and optional key. Ollama example: `http://host.docker.internal:11434/v1` with an installed `llama3.2`. Asking sends the question, instructions, schemas and matching pages to that model. |
| `LIFEBASE_VISION_MODEL` | Optional model for reading [inventory photos](INVENTORY.md#fill-in-from-a-photo). On its own it uses the server's chat provider, URL and key, so those must be set. Leave it empty to use the chat model. |
| `LIFEBASE_VISION_PROVIDER`, `LIFEBASE_VISION_URL`, `LIFEBASE_VISION_KEY` | Set these to read photos with a different provider from chat. |
| `LIFEBASE_CHAT_PROVIDER`, `LIFEBASE_EMBED_PROVIDER` | `local`, `openrouter`, `openai`, `ollama` or `custom`. A base URL by itself still enables a compatible endpoint. For OpenRouter set the provider to `openrouter` and use a `vendor/model` ID. |
| `OPENROUTER_API_KEY`, `OPENAI_API_KEY` | Shared credentials for the matching preset only. Setting a key alone does not enable external calls. Purpose-specific keys take precedence at their configured endpoint. |
| `LIFEBASE_EMBED_URL`, `LIFEBASE_EMBED_MODEL`, `LIFEBASE_EMBED_KEY`, `LIFEBASE_EMBED_DIMENSIONS` | Optional base URL, model ID, key and requested size. Older deployments that requested 384 dimensions should set `LIFEBASE_EMBED_DIMENSIONS=384` to keep that size. The upgrade reindexes external vectors to establish provider identity. |
| `LIFEBASE_PRODUCT_LOOKUP` | Off by default. `upcitemdb` sends new UPC and EAN numbers from [Home inventory](INVENTORY.md#look-up-products-online) to that service. |
| `LIFEBASE_SNAPSHOT_DAYS` | Days to keep [rollback snapshots](ROLLBACK.md), from 1 to 90. Default: 7. |
| `LIFEBASE_NOTION_TOKEN` | Read pages shared with a Notion integration by ID from Import & export. |
| `LIFEBASE_CALENDAR_URL`, `LIFEBASE_CONTACTS_URL` | Inbound ICS and vCard feeds checked at startup and every 30 minutes. Matching source IDs update existing entries; missing upstream items are not deleted. Recurring ICS events import as their base event. |
| `LIFEBASE_WEBHOOK_URL`, `LIFEBASE_WEBHOOK_SECRET` | POST revision events with stable delivery IDs, retried via a transactional outbox. Optional `X-Lifebase-Signature` is the hex HMAC-SHA256 of the raw body. Deduplicate delivery IDs. |
| `LIFEBASE_CLOUDFLARE_ACCESS_TEAM`, `LIFEBASE_CLOUDFLARE_ACCESS_AUD` | Require a [Cloudflare Access](CLOUDFLARE-ACCESS.md) login before Studio opens. Set both or neither. |
| `LIFEBASE_ORIGIN` | Browser origin if a reverse proxy changes the `Host` header. |
