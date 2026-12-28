# Install Lifebase on Kubernetes

Use the Helm chart to run the Lifebase API and background worker on your cluster. You bring the PostgreSQL server. Pods hold no persistent data: records, attachments, sessions and jobs all live in your database.

To run everything on one machine, database included, [install with Docker](https://www.lifebase.dev/docs/install/) instead.

## Before you start

| You need | Details |
| --- | --- |
| **PostgreSQL 17** | A server you manage or rent, with `vector` (pgvector) and `pg_trgm`. See [below](#postgresql-is-not-included). |
| **Kubernetes 1.27 or later** | Linux amd64 or arm64 nodes that can pull from `ghcr.io` |
| **Helm 3.8 or later and `kubectl`** | With permission to create a namespace, Secrets and workloads |
| **A final HTTPS address** | A hostname, a TLS certificate and an ingress controller or Gateway. You cannot change the address by editing a setting later. |
| **An S3-compatible bucket** | Recommended for encrypted backups. Snapshots written inside a pod are lost with it. |

You do not need a persistent volume, Redis or sticky sessions.

### PostgreSQL is not included

**Creating and running PostgreSQL is outside the scope of this project.** The chart does not install, upgrade, tune, monitor or back up a database server. Use a managed service or a PostgreSQL operator, and follow its documentation for high availability, storage, patching and server backups.

Whichever you choose, it must provide:

- **PostgreSQL 17.** Backups use the PostgreSQL 17 tools in the image.
- **The `vector` and `pg_trgm` extensions.** Some services make you allow them first.
- **A direct connection to the primary.** Transaction poolers, such as PgBouncer in transaction mode, do not work. Neither do read replicas.
- **An administrator account** for the one-time setup below. It does not need to be a superuser.
- **At least 40 free connections** for one API and one worker, including upgrades. See [capacity](https://github.com/dillonbrowne/lifebase/blob/main/docs/CLUSTER.md#capacity-and-work-ownership) before adding replicas.
- **Network access** from the cluster to the database port.

These services list PostgreSQL 17 and both extensions:

| Service | Before you create the extensions | Connection notes |
| --- | --- | --- |
| [Amazon RDS](https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-extensions.html) | Nothing extra | Requires TLS by default. Mount the [RDS CA bundle](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html). |
| [Google Cloud SQL](https://docs.cloud.google.com/sql/docs/postgres/extensions) | Use an account in `cloudsqlsuperuser`, such as `postgres` | [TLS is optional by default](https://docs.cloud.google.com/sql/docs/postgres/configure-ssl-instance) |
| [Azure Database, flexible server](https://learn.microsoft.com/en-us/azure/postgresql/extensions/concepts-extensions-versions) | [Add both to `azure.extensions`](https://learn.microsoft.com/en-us/azure/postgresql/extensions/how-to-allow-extensions) | Requires [TLS](https://learn.microsoft.com/en-us/azure/postgresql/security/security-tls). Use port 5432, not the PgBouncer port 6432. |
| [DigitalOcean](https://docs.digitalocean.com/products/databases/postgresql/details/supported-extensions/) | Nothing extra | Use the database connection details, not a connection pool |
| [Neon](https://neon.com/docs/extensions/pg-extensions) | Nothing extra | Use the [direct hostname](https://neon.com/docs/connect/connection-pooling), without `-pooler` |

This comes from each provider's documentation, checked in December 2026. Lifebase has not been tested on every service. On your own cluster, an operator such as [CloudNativePG](https://cloudnative-pg.io/) works too if you choose an image that includes pgvector.

## Install

### 1. Prepare the database

Connect to the server's default database with `psql` as the administrator, then run:

```sql
create role lifebase_runtime nologin noinherit;
create role lifebase login createdb password 'URL_SAFE_PASSWORD';
grant lifebase_runtime to lifebase with set true, inherit false;
grant lifebase to current_user;
create database lifebase owner lifebase;
\connect lifebase
create extension vector;
create extension pg_trgm;
```

Use letters and numbers in the password so that it works in a URL. `grant lifebase to current_user` lets an administrator who is not a superuser create a database for the new account. Managed services usually give you that kind of administrator.

Now connect as `lifebase` and check the result:

```sql
select current_setting('server_version') as version,
  pg_has_role('lifebase_runtime', 'SET') as runtime_role,
  (select count(*) from pg_extension where extname in ('vector', 'pg_trgm')) as extensions;
```

Expect version 17, `t` and `2`. Keep `lifebase_runtime` separate from the table owner, and never give it login, superuser or row-security bypass privileges.

**Restore drills and Restore copy** create a new database and its extensions using the `lifebase` account. Creating backups does not. pgvector normally needs a superuser, although some services allow other accounts to create it. Run a restore drill soon after installing to find out.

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

Replace the host and password first. If your server uses TLS, also follow [Connect with TLS](#connect-with-tls) before installing. Run this once in a fresh shell. `set -C` prevents overwriting an existing file. Keep an offline copy of `lifebase.env` in encrypted storage. Store secrets and local overrides outside the checkout, with directory permissions `0700` and file permissions `0600`.

> **These values are permanent.** The first migration binds `url`, `LIFEBASE_PASSWORD`, `BETTER_AUTH_SECRET` and `LIFEBASE_WRAPPING_KEY` together. If any of them changes later, Lifebase refuses to start. Choose the final hostname before installing.

Every key in the shared Secret reaches the application. Add optional credentials such as `LIFEBASE_SMTP_URL`, `OPENROUTER_API_KEY` or `AWS_SECRET_ACCESS_KEY` there. For authentication changes, run the migration job with matching inputs before replacing the API pods.

Charts after RC5 support dedicated read-only authentication mounts on the migration and API containers. Create a ConfigMap containing the version 1 configuration with `clientSecretFile: /run/lifebase-auth/work` and a separate Secret containing the client secret. Reference them in your values:

```yaml
authentication:
  configMap: {name: lifebase-auth, key: config.yaml}
  secrets:
    - {name: work, existingSecret: lifebase-oidc, key: client-secret}
```

This sets `LIFEBASE_CONFIG_FILE` automatically. Keep secret values out of Helm values, ConfigMaps and the database readiness container. Use new resource names on rotation so the pod template changes. Environment fields override the file and both take precedence over Studio.

If a database operator already provides a connection URL, point `database.existingSecret` and `database.key` at it and leave `DATABASE_URL` out. For CloudNativePG the key is `uri` in the `<cluster>-app` Secret; the database preparation above still applies.

### 3. Install the chart

Save your settings as `~/.config/lifebase/values.local.yaml`. This example uses the NGINX ingress controller and an existing TLS Secret:

```yaml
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

Install a [published version](https://github.com/dillonbrowne/lifebase/releases). Use the exact chart version without the leading `v`, including the `-rc.N` suffix. The published chart pins the API, worker and Jobs to the same signed image digest. Leave `image` out of your local values.

```sh
helm install lifebase oci://ghcr.io/dillonbrowne/charts/lifebase --version 2026.12.0-rc.5 -n lifebase -f "$HOME/.config/lifebase/values.local.yaml" --wait
```

The migration waits a few minutes for PostgreSQL to accept connections, so you can install while an operator is still creating the server.

To install from a source checkout, use an image your cluster can pull:

```sh
helm install lifebase deploy/helm/lifebase -n lifebase -f "$HOME/.config/lifebase/values.local.yaml" --wait \
  --set image.repository=registry.example.org/lifebase --set image.tag=TAG
```

### 4. Check it and sign in

```sh
kubectl -n lifebase get pods
helm -n lifebase test lifebase
```

One API pod and one worker pod should be running. Then:

1. Open your URL, choose **Set up owner account** and enter `LIFEBASE_PASSWORD`. To print it, run `kubectl -n lifebase get secret lifebase -o jsonpath='{.data.LIFEBASE_PASSWORD}' | base64 -d`.
2. Set up encrypted S3 backups in **Settings → Backups**, then run a restore drill. Your provider's server backups do not include your Lifebase secrets.

## Connect with TLS

Use TLS whenever the database is outside your cluster. Many managed services require it.

**Private CA, such as Amazon RDS.** Download your provider's CA file, then store it in the cluster:

```sh
kubectl -n lifebase create configmap database-ca --from-file=ca.pem
```

Name it in your values file:

```yaml
database:
  ca:
    configMap: database-ca
```

That is all. Leave TLS options out of `DATABASE_URL`: Lifebase then encrypts every database connection and checks the server's certificate and hostname, including during backups. If an operator keeps the CA in a Secret, set `database.ca.secret` and `database.ca.key` instead.

When switching from the RC2 workaround, keep the same CA and remove its manual `extraVolumes` and `extraVolumeMounts` entries. Remove `NODE_EXTRA_CA_CERTS` if you set it only for this database. Keep the same database host, name and credentials.

**Publicly trusted certificate.** Use the CA list in the image:

```yaml
config:
  LIFEBASE_DATABASE_CA: /etc/ssl/certs/ca-certificates.crt
```

Connect with a hostname that the certificate covers, not an IP address.

## Troubleshooting

Start with the migration log: `kubectl -n lifebase logs job/lifebase-migrate --all-containers`.

A failed start logs `process.failed`. Known causes also have a `code` and a `hint`:

| What you see | What to do |
| --- | --- |
| `Waiting for PostgreSQL` until it times out | Check the host, port, firewall and network policy |
| `must be able to SET ROLE` while preparing the database | Run `grant lifebase to current_user`, then create the database again |
| `UNABLE_TO_VERIFY_LEAF_SIGNATURE` or `SELF_SIGNED_CERT_IN_CHAIN` | [Set the database CA](#connect-with-tls) |
| `ERR_TLS_CERT_ALTNAME_INVALID` | Use a hostname that the certificate covers |
| `28P01` or `28000` | Check the account and password, and whether the server requires TLS |
| `42501` | Run the `grant lifebase_runtime` line above, and create both extensions as the administrator |
| `DEPLOYMENT_SETTINGS_CHANGED` | Restore the original `url` and secrets. They are bound together. |
| Uploads or long requests fail | Check the body size and timeout limits on your ingress |

After a failed first installation, run `helm uninstall lifebase -n lifebase`, fix the cause and install again. Your database and Secret stay.

## Settings

[values.yaml](values.yaml) documents every value. The common ones:

| Value | Default | Purpose |
| --- | --- | --- |
| `url` | required | Public origin, without a trailing slash. Ingress and HTTPRoute take their hostname from it. |
| `existingSecret` | required | Secret with credentials |
| `database.existingSecret`, `database.key` | none, `DATABASE_URL` | Separate Secret for the connection URL |
| `database.ca.configMap`, `database.ca.secret`, `database.ca.key` | none, none, `ca.pem` | CA for a [verified TLS connection](#connect-with-tls) |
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

Read the release notes and take a verified recovery point. Use your existing release name, namespace, values file and Secret. Keep the original URL, database and keys. Remove old `image` overrides from your file and avoid `--reuse-values`, which can carry the previous digest forward. To install or upgrade, specify the exact published chart version:

```sh
helm upgrade --install lifebase oci://ghcr.io/dillonbrowne/charts/lifebase --version 2026.12.0-rc.5 \
  -n lifebase -f "$HOME/.config/lifebase/values.local.yaml" --wait --timeout 10m
helm test lifebase -n lifebase
```

The migration runs before any pod is replaced. If it fails, the upgrade stops and the current pods keep running. Old pods briefly serve on the new schema during a normal upgrade; for a release marked incompatible, stop both Deployments first.

**`helm rollback` does not undo a schema migration**, and an older version refuses to start on a newer schema. To go back, restore the pre-upgrade recovery point as well.

**Argo CD and Flux.** Argo CD runs the migration as a PreSync hook; Flux uses Helm directly. Create the Secret before the first sync. With autoscaling enabled the chart leaves `spec.replicas` unset.

## Offline maintenance

Activating a restored copy, rolling back to the previous database and converting an old installation all require every pod to be stopped. Render the Job with `helm template`; the chart rejects `maintenance.action` in an upgrade.

```sh
chart=oci://ghcr.io/dillonbrowne/charts/lifebase   # or deploy/helm/lifebase, without --version
values="$HOME/.config/lifebase/values.local.yaml"
helm upgrade lifebase $chart --version 2026.12.0-rc.5 -n lifebase -f "$values" \
  --set api.replicas=0 --set worker.replicas=0
kubectl -n lifebase wait --for=delete pod --timeout=90s \
  -l 'app.kubernetes.io/instance=lifebase,app.kubernetes.io/component in (api,worker)'

helm template lifebase $chart --version 2026.12.0-rc.5 -n lifebase -f "$values" \
  --show-only templates/maintenance.yaml \
  --set maintenance.action=activate --set maintenance.targetDatabase=EXACT_DATABASE_NAME |
  kubectl create -f -
kubectl -n lifebase wait --for=condition=complete --timeout=300s job \
  -l app.kubernetes.io/component=maintenance

# Migrates the selected database and starts the pods again.
helm upgrade lifebase $chart --version 2026.12.0-rc.5 -n lifebase -f "$values" --wait
```

Actions are `activate`, `rollback`, `backup`, `attachments` and `import-settings`. The last two are for legacy data. [Upgrade in place before scaling](https://github.com/dillonbrowne/lifebase/blob/main/docs/CLUSTER.md#scale-an-installation). Delete finished maintenance Jobs before starting another.

## Uninstall

`helm uninstall` removes the workloads. Your database, bucket and Secret stay. Delete the leftover migration Job with `kubectl -n lifebase delete job lifebase-migrate`.

## License

[AGPL-3.0-only](https://github.com/dillonbrowne/lifebase/blob/main/LICENSE). If you run a modified version for other people, offer them its source and set `config.LIFEBASE_SOURCE_URL` to it.
