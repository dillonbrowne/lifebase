# Operating Lifebase with OpenTelemetry

Start in **Settings → System health** as the original owner. The view refreshes every 30 seconds. It includes connection use, queued work, indexing retries, attachment bytes, memory, recent HTTP and search p95 (up to 512 observations per worker), backup state and configured exporters. API keys and other accounts cannot read the instance summary. `/health` and `/ready` are lightweight probes.

Lifebase writes structured JSON to stdout. No external telemetry is enabled by default. Authentication and permission audit records remain in the database independently. Studio never receives collector credentials.

## Run the bundled stack

**Upgrading Grafana 12 and Tempo 2:** pause incoming telemetry, flush pending traces (`POST /flush` on the internal Tempo HTTP port 3200), confirm blocks are written, stop the stack and snapshot its volumes and configuration. Upgrade the entire directory together. Grafana 13 migrates dashboard storage. The monolithic Tempo 3 configuration uses `overrides.defaults.compaction.block_retention` for the 72-hour limit. Verify existing dashboards and query an earlier trace before resuming traffic. To roll back, restore the pre-upgrade volumes and configuration together; do not run the older images against migrated data.

From a checkout use `deploy/observability`; with release assets use the extracted `observability` directory. Set a private `GRAFANA_PASSWORD` in that directory's `.env`, then run `docker compose up -d` there. Sign in as `admin` at http://127.0.0.1:3000. The stack provisions Grafana, Alloy, Prometheus, Loki, Tempo, nine dashboards and Prometheus alert rules. Grafana and Alloy's OTLP ports bind to loopback. The receivers have no authentication; keep them on trusted networks.

For a native API process export `OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318`. For the Compose application, create `compose.override.yaml` alongside the application Compose file:

```yaml
services:
  lifebase:
    networks: [default, monitoring]
networks:
  monitoring:
    external: true
    name: lifebase-monitor_default
```

Use the following in the application's `.env`, then run `docker compose up -d --wait` in the application directory. The network name assumes the default monitoring project. `LIFEBASE_GRAFANA_URL` is opened in the owner's browser; choose a reachable URL with no credentials.

```dotenv
OTEL_EXPORTER_OTLP_ENDPOINT=http://alloy:4318
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
OTEL_SERVICE_NAME=lifebase
OTEL_RESOURCE_ATTRIBUTES=deployment.environment.name=production
LIFEBASE_GRAFANA_URL=http://127.0.0.1:3000
```

For gRPC use `http://alloy:4317` and `OTEL_EXPORTER_OTLP_PROTOCOL=grpc`. An existing Alloy or OpenTelemetry Collector works with the same settings. For a remote receiver use HTTPS, set `OTEL_EXPORTER_OTLP_HEADERS` on the server only and mount the CA file at `OTEL_EXPORTER_OTLP_CERTIFICATE` if needed. Use a unique service namespace when aggregating installations; the bundled dashboards and thresholds assume one instance.

## Configure individual signals

- A general endpoint enables all three signals. Override any with `OTEL_TRACES_EXPORTER=none`, `OTEL_LOGS_EXPORTER=none` or `OTEL_METRICS_EXPORTER=none`. With no general endpoint, a signal-specific endpoint enables only that signal, e.g. `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT=http://alloy:4318/v1/metrics`. For HTTP use the full path for signal-specific endpoints. `TRACES`, `METRICS` and `LOGS` also accept separate protocol and headers. Explicit `otlp` uses SDK defaults when no endpoint is supplied.
- For direct Prometheus scraping use `OTEL_METRICS_EXPORTER=prometheus`, `OTEL_EXPORTER_PROMETHEUS_HOST=127.0.0.1` and `OTEL_EXPORTER_PROMETHEUS_PORT=9464`. Scrape `/metrics`. For another container, bind to `0.0.0.0` on a private network and scrape `lifebase:9464`. The app's public port does not expose this endpoint.
- Compose exports metrics every 30 seconds by default. Adjust `OTEL_METRIC_EXPORT_INTERVAL` and `OTEL_METRIC_EXPORT_TIMEOUT` in milliseconds. For 10% head sampling set `OTEL_TRACES_SAMPLER=parentbased_traceidratio` and `OTEL_TRACES_SAMPLER_ARG=0.1`. Sampling can omit individual backup traces. Metrics and durable status are independent.
- `LIFEBASE_LOG_LEVEL=info` is the default. `LIFEBASE_LOG_REQUESTS=true` adds routine request logs. Request IDs are generated server-side. W3C `traceparent` connects inbound calls and configured webhook deliveries. In-process indexing uses bounded, best-effort links to recent writes. No record IDs are exported as labels.
- `LIFEBASE_BROWSER_TELEMETRY=true` separately enables bounded counts and timings via `/api/v1/studio-metrics` (Web Vitals, navigation, API, autosave, sync and failures). The schema accepts only event and value, at most 32 per batch. No exception text, URLs, record contents, prompts, query text, cookies or tokens are required. Keep operator-provided resource attributes free of secrets.
- `OTEL_SDK_DISABLED=true` switches off all exports and Studio measurements. Restart after configuration changes. Logs on stdout and local System health remain available.

## Check the cache

System health reports the API and worker counts from PostgreSQL heartbeats (15 s interval, 45 s expiry). One `all` process counts as both an API and a worker. The Overview dashboard uses the maximum of these counts by role; do not sum them across emitters. Resources carry `lifebase.role` and `service.instance.id`. Compare per-instance HTTP rates, RSS, local cache bytes and `lifebase_http_overload_total` with database utilization before [scaling](CLUSTER.md). Look for worker loss alongside pending jobs, failed indexing and backup age. API readiness and worker availability are independent.

**Settings → System health** shows Disabled, Connected or Degraded plus hits, misses and bypasses since worker startup. **Lifebase · Cache** shows the read hit rate, fallbacks, command p95, memory and evictions. Server memory and cumulative evictions cover the whole Valkey instance and require `INFO` access. The cache dashboard is empty when disabled.

`lifebase_cache_operations_total` uses `workload` (`embedding` or `catalog`), `operation` and `outcome`. `invalid` means an unusable value was treated as a miss; `bypass` and read `error` use the original provider. Write errors leave the live result available. Cache commands time out after 50 ms. After a failure the worker bypasses the cache for one second or until it reconnects, so later searches can proceed immediately. Check server reachability, password and TLS if degraded. `/ready` depends on PostgreSQL, independently of Valkey. [Enable or disable Valkey](UPGRADES.md#optional-valkey).

## Check device synchronization

Use **Lifebase · Device sync** for throughput, direction, latency, conflicts and login failures. `lifebase_device_operations_total` uses only protocol, operation, direction and outcome. `lifebase_sync_auth_failures_total` counts failed DAV and IMAP logins by protocol, and `lifebase_push_deliveries_total` counts push attempts by outcome. For an individual connection, check **Settings → Device sync** in the owning account. See [device setup and troubleshooting](apple-sync.md).

## Verify a backup end to end

![Grafana showing a verified local restore, a failed S3 drill and a rollback](images/recovery.webp)

In this rehearsal the last backup completed, then an intentionally damaged S3 object failed verification. The last successful drill timestamp stays visible. After correcting the object, run **Verify restore** again to clear the failure.

Create a snapshot, then verify it under Settings → Backups. Check **Lifebase · Storage and backups** after two export intervals. In Grafana Explore try:

| Source | Query |
| --- | --- |
| Prometheus | `time() - (lifebase_backup_last_success_seconds{destination="local"} > 0)` |
| Prometheus | `lifebase_backup_last_verified_seconds{destination="s3"} > 0` |
| Prometheus | `lifebase_backup_verification_failed == 1` |
| Loki | `{service_name="lifebase"} \|= "backup.verify"` |
| Tempo | `{ name = "backup.verify" }` |

`last_success` is publication time per destination. The snapshot size counts dump and external bytes before encryption. A local publication can succeed even if S3 fails. The complete run also includes retention. A drill restores to a temporary database and checks counts and checksums. A zero timestamp means no recorded success. A successful drill for that destination clears its failure gauge. Results are stored in `.health.json` in the backups volume across restarts and database switches. Changing S3 target clears the displayed remote publication and drill state. These are historical events, not a live inventory of objects.

Overdue means the configured destination has no successful publication since the latest cron occurrence outside a 15-minute grace period, using `TZ` (default UTC). Manual-only schedules never show overdue. Check `backup.dump`, `backup.integrity`, `backup.publish`, `backup.retention`, `backup.download`, `backup.pg_restore` and `backup.verify` before retrying. For database switches inspect `recovery.activated`, `recovery.fallback` and `recovery.rollback`. The incoming worker records the latest outcome in `.recovery.json`; `lifebase_recovery_last_switch_seconds` exposes the timestamp by event. A fallback triggers an alert for 24 hours or until a successful switch. See [recovery instructions](UPGRADES.md).

Missing metrics can mean the app, collector or storage backend is down. Check `/ready`, the SDK error count, stdout, `docker compose logs alloy` and Prometheus's `up{job="alloy"}`. Export is asynchronous and best effort; shutdown waits up to three seconds. Configuration alone does not imply delivery. Prometheus evaluates the rules in `alerts.yml`; configure Alertmanager or Grafana notification routing separately. Tune thresholds and retention for your workload. Protect and back up monitoring volumes separately from Lifebase. Remove the application network override and recreate the app before stopping the stack with `docker compose down`.
