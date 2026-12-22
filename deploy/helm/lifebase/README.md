# Lifebase Helm chart

Runs the Lifebase API and background worker as separate Deployments on Kubernetes 1.27 or later. Pods hold no persistent data: records, attachments, sessions and jobs live in **your PostgreSQL 17 server**, which this chart does not install.

## Install

### 1. Prepare the database

Lifebase needs the `vector` (pgvector) and `pg_trgm` extensions and a direct connection to the writer. Transaction poolers such as PgBouncer in transaction mode do not work.

Run this as a database administrator. The application account does not need to be a superuser:

```sql
create role lifebase_runtime nologin noinherit;
create role lifebase login createdb password 'URL_SAFE_PASSWORD';
grant lifebase_runtime to lifebase with set true, inherit false;
create database lifebase owner lifebase;
\connect lifebase
create extension vector;
create extension pg_trgm;
```

On PostgreSQL 16 or later, membership alone does not guarantee `SET ROLE`. Migration checks this permission and can repair a creator's grant if it has the required authority. If it reports missing privileges, ask the administrator to run the grant above for the actual application login, then rerun migration. Keep the runtime role separate from the table owner and never grant it login, superuser or row-security bypass privileges.

Restore drills and **Restore copy** create a new database and its extensions. pgvector normally requires a superuser for that, so those features need a superuser connection or a server that lets the account create `vector`. Creating backups does not.

### 2. Create the Secret

```sh
kubectl create namespace lifebase
umask 077
config="$HOME/.config/lifebase"
mkdir -p "$config"
chmod 700 "$config"
set -C
cat > "$config/lifebase.env" <<EOF
DATABASE_URL=postgres://lifebase:URL_SAFE_PASSWORD@db.example.org/lifebase
LIFEBASE_PASSWORD=$(openssl rand -hex 32)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
LIFEBASE_WRAPPING_KEY=$(openssl rand -hex 32)
EOF
kubectl -n lifebase create secret generic lifebase --from-env-file="$config/lifebase.env"
```

Run this once in a fresh shell. `set -C` prevents overwriting an existing file. Keep an offline copy of `lifebase.env` in encrypted storage. Store secrets and local overrides outside the checkout, with directory permissions `0700` and file permissions `0600`.

> **These values are permanent.** The first migration binds `url`, `LIFEBASE_PASSWORD`, `BETTER_AUTH_SECRET` and `LIFEBASE_WRAPPING_KEY` together. If any of them changes later, Lifebase refuses to start. Choose the final hostname before installing.

Every key in the Secret reaches the application, so add optional credentials there too, such as `LIFEBASE_SMTP_URL`, `LIFEBASE_OIDC_CLIENT_SECRET`, `OPENROUTER_API_KEY` or `AWS_SECRET_ACCESS_KEY`. After editing it, restart the pods with `kubectl -n lifebase rollout restart deployment/lifebase-api deployment/lifebase-worker`.

If a database operator already provides a connection URL, point `database.existingSecret` and `database.key` at it and leave `DATABASE_URL` out. For CloudNativePG the key is `uri` in the `<cluster>-app` Secret; the database preparation above still applies.

### 3. Install the chart

```yaml
# Save as ~/.config/lifebase/values.local.yaml
url: https://life.example.org
existingSecret: lifebase
config:
  TZ: America/New_York
ingress:
  enabled: true
  className: nginx
  tlsSecretName: lifebase-tls
  annotations:
    nginx.ingress.kubernetes.io/proxy-body-size: 100m
    nginx.ingress.kubernetes.io/proxy-read-timeout: '600'
    nginx.ingress.kubernetes.io/proxy-buffering: 'off'
```

From a release. Use the exact version, because Helm ignores release candidates otherwise:

```sh
helm install lifebase oci://ghcr.io/dillonbrowne/charts/lifebase --version VERSION -n lifebase -f "$HOME/.config/lifebase/values.local.yaml" --wait
```

From a source checkout, using an image your cluster can pull:

```sh
helm install lifebase deploy/helm/lifebase -n lifebase -f "$HOME/.config/lifebase/values.local.yaml" --wait \
  --set image.repository=registry.example.org/lifebase --set image.tag=TAG
```

Then run `helm -n lifebase test lifebase`, open the URL, sign in with `LIFEBASE_PASSWORD`, claim the owner account and set up encrypted S3 backups in **Settings → Backups**. Snapshots written inside a pod are lost with it.

The migration waits a few minutes for PostgreSQL to accept connections, so the chart can be installed while a database operator is still creating the server. If installation fails, read the migration log: `kubectl -n lifebase logs job/lifebase-migrate --all-containers`. Failures there are usually a database connection, a missing extension or a changed bound value.

## Settings

[values.yaml](values.yaml) documents every value. The common ones:

| Value | Default | Purpose |
| --- | --- | --- |
| `url` | required | Public origin, without a trailing slash. Ingress and HTTPRoute take their hostname from it. |
| `existingSecret` | required | Secret with credentials |
| `database.existingSecret`, `database.key` | none, `DATABASE_URL` | Separate Secret for the connection URL |
| `storage` | `postgres` | `s3` stores new attachments in a bucket; set `LIFEBASE_S3_*` and `AWS_*` |
| `config` | no sample data, UTC | Any other non-secret variable from [.env.example](https://github.com/dillonbrowne/lifebase/blob/main/.env.example) |
| `api.replicas`, `worker.replicas` | `1`, `1` | Up to 5 and 3 |
| `api.autoscaling`, `api.podDisruptionBudget` | off | CPU scaling needs a metrics server |
| `ingress`, `httpRoute` | off | Traffic goes to API pods only |
| `metrics.enabled`, `metrics.podMonitor.enabled` | off | Prometheus endpoint on port 9464 |
| `tmp.sizeLimit` | none | Scratch space; must hold a full backup or restore |

**Proxies.** Allow 100 MB bodies and long responses, and pass `Host`, `Origin` and DAV methods through unchanged. Sticky sessions are unnecessary. Set `config.LIFEBASE_TRUSTED_PROXIES` to the ingress pod addresses or CIDR so rate limits apply per client.

**Connections.** Each API uses up to 9 database connections and each worker up to 10. Allow for one extra API pod during upgrades. See [capacity](https://github.com/dillonbrowne/lifebase/blob/main/docs/CLUSTER.md#capacity-and-work-ownership).

**Dashboards.** The PodMonitor adds the unit suffixes that the [bundled dashboards and alerts](https://github.com/dillonbrowne/lifebase/tree/main/deploy/observability) query, such as `lifebase_memory_bytes`. If you scrape port 9464 another way, copy its `metricRelabelings`.

**Not available.** Code Mode needs a sandbox without network access, which containers in one pod cannot have. Direct IMAP Notes sync needs separate TCP routing.

## Upgrade

Read the release notes and take a verified recovery point, then:

```sh
helm upgrade lifebase oci://ghcr.io/dillonbrowne/charts/lifebase --version VERSION -n lifebase -f "$HOME/.config/lifebase/values.local.yaml" --wait
```

The migration runs before any pod is replaced. If it fails, the upgrade stops and the current pods keep running. Old pods briefly serve on the new schema during a normal upgrade; for a release marked incompatible, stop both Deployments first.

**`helm rollback` does not undo a schema migration**, and an older version refuses to start on a newer schema. To go back, restore the pre-upgrade recovery point as well.

**Argo CD and Flux.** Argo CD runs the migration as a PreSync hook; Flux uses Helm directly. Create the Secret before the first sync. With autoscaling enabled the chart leaves `spec.replicas` unset.

## Offline maintenance

Activating a restored copy, rolling back to the previous database and converting an old installation all require every pod to be stopped. Render the Job with `helm template`; the chart rejects `maintenance.action` in an upgrade.

```sh
chart=oci://ghcr.io/dillonbrowne/charts/lifebase   # or deploy/helm/lifebase, without --version
values="$HOME/.config/lifebase/values.local.yaml"
helm upgrade lifebase $chart --version VERSION -n lifebase -f "$values" \
  --set api.replicas=0 --set worker.replicas=0
kubectl -n lifebase wait --for=delete pod --timeout=90s \
  -l 'app.kubernetes.io/instance=lifebase,app.kubernetes.io/component in (api,worker)'

helm template lifebase $chart --version VERSION -n lifebase -f "$values" \
  --show-only templates/maintenance.yaml \
  --set maintenance.action=activate --set maintenance.targetDatabase=EXACT_DATABASE_NAME |
  kubectl create -f -
kubectl -n lifebase wait --for=condition=complete --timeout=300s job \
  -l app.kubernetes.io/component=maintenance

# Migrates the selected database and starts the pods again.
helm upgrade lifebase $chart --version VERSION -n lifebase -f "$values" --wait
```

Actions are `activate`, `rollback`, `backup`, `attachments` and `import-settings`. The last two convert a Compose installation; mount its old volumes with `maintenance.extraVolumes` and `maintenance.extraVolumeMounts`, and follow the [conversion steps](https://github.com/dillonbrowne/lifebase/blob/main/docs/CLUSTER.md#convert-an-installation). Delete finished maintenance Jobs before starting another.

## Uninstall

`helm uninstall` removes the workloads. Your database, bucket and Secret stay. Delete the leftover migration Job with `kubectl -n lifebase delete job lifebase-migrate`.

## License

[AGPL-3.0-only](https://github.com/dillonbrowne/lifebase/blob/main/LICENSE). If you run a modified version for other people, offer them its source and set `config.LIFEBASE_SOURCE_URL` to it.
