# Install, upgrade and recover Lifebase

Use Docker with Compose v2 or newer on Linux amd64 or arm64, including Docker Desktop. Standard Compose runs the API and jobs together. For Kubernetes use the [Helm chart](../deploy/helm/lifebase/README.md). For separate workers and multiple API replicas with Compose follow [the scaling guide](CLUSTER.md#scale-an-installation). PostgreSQL 17, pgvector, the local model and Studio are included in the deployment. Allow room for the database, a second database during recovery, attachments and local snapshots.

## Install a published release

Download all assets for one tag into a new directory. Set `TAG` below to the exact release you are installing, including any `-rc.N` suffix. This example uses GitHub CLI, cosign and GNU coreutils:

```sh
repo=dillonbrowne/lifebase
TAG=v2026.12.0-rc.5
gh release verify "$TAG" --repo "$repo"
gh release download "$TAG" --repo "$repo"
gh attestation verify SHA256SUMS --repo "$repo"
sha256sum -c SHA256SUMS
image=$(cat image.txt)
gh attestation verify "oci://$image" --repo "$repo"
cosign verify --certificate-identity-regexp '^https://github\.com/dillonbrowne/lifebase/\.github/workflows/(ci|publish)\.yml@refs/heads/main$' --certificate-oidc-issuer https://token.actions.githubusercontent.com "$image"
cp -n env.example .env
chmod 600 .env
```

Set different `LIFEBASE_PASSWORD` and URL-safe `POSTGRES_PASSWORD` values in `.env`. Set `TZ` and, behind an HTTPS proxy, the exact external `LIFEBASE_URL`. Leave `LIFEBASE_IMAGE` unset to use the verified digest for the app and optional sandbox. Leave `LIFEBASE_SAMPLE=false` for an empty workspace. To enable Code Mode set both `COMPOSE_PROFILES=code` and `LIFEBASE_SANDBOX=/run/lifebase/code.sock`.

```sh
docker compose config -q
docker compose pull
docker compose up -d --wait
curl -fsS http://127.0.0.1:4310/ready
```

Sign in at the configured origin, claim the instance owner and save recovery codes. Keep the environment file and `secrets` volume backed up separately. Set a backup schedule and verify a restore in Settings → Backups. For the optional monitoring stack extract `observability.tar.gz` and see `OBSERVABILITY.md`.

## Optional Valkey

The default deployment has no cache dependency. For the bundled service, set `LIFEBASE_CACHE_PASSWORD` in `.env` to a new `openssl rand -hex 32` value. With release assets use:

```sh
docker compose -f compose.yaml -f valkey.compose.yaml up -d
```

In a source checkout the second path is `deploy/valkey.compose.yaml`. Include the same overlay on each upgrade. Alternatively, leave out the overlay and configure `LIFEBASE_CACHE_URL=rediss://username:password@host:6379/0` for an existing server. Percent-encode credentials. Use `redis://` only on a trusted private network. Allow `GETRANGE` and `SET` for `lb:v1:*` and authentication and database selection as applicable. `INFO` enables server memory and eviction reporting.

Check **Settings → System health**. Lifebase bypasses unavailable caches and reconnects automatically. Only encrypted query vectors (five minutes) and model catalogs (one minute) are stored. Keys are scoped to the deployment, workspace, user, credential and relevant provider inputs. A rollback or database switch starts cold. No cache backup or data migration is needed.

To disable, remove the bundled container with `docker compose -f compose.yaml -f valkey.compose.yaml rm -sf valkey` if used. Clear `LIFEBASE_CACHE_URL`, omit the overlay and run `docker compose up -d` with your usual project name and other options. Existing external entries expire automatically.

## Update notices

When a newer release is available, the instance owner sees **Update available** in the Studio sidebar. On a phone, open **Menu**. Select the notice to open the [upgrade steps](#upgrade-an-installation) in a new tab. Dismiss it to hide that version in this browser. The next release can appear again. Lifebase never installs updates automatically.

While the owner uses Studio, each API process checks public releases at `api.github.com` at most once every six hours. It sends no workspace data, credentials or installed version. Stable installations only suggest stable releases. Preview installations also show releases at the same or a later stage (alpha, beta, RC, stable). If GitHub is unreachable, Studio continues without the notice. Set `LIFEBASE_UPDATE_CHECK=false` to turn off these requests.

## Upgrade an installation

**Declarative sign-in (after RC5):** schema 37 preserves existing login defaults, provider IDs, encrypted credentials and lower-priority Studio settings. Back up the database, deployment keys, authentication file and referenced secrets before upgrading. Remove any unwanted explicit `true` values from older Compose templates so they do not override Studio. Run migration with the same authentication inputs as the APIs. Verify `/ready`, then sign in as the original owner in a separate browser. To return to RC5, restore the pre-upgrade database, original configuration and matching image together.

**Rollback (RC5):** the migration adds a snapshots table and records which credential made each change. Existing pages are not rewritten. Finish rolling out every API and worker before letting agents make changes, because earlier versions do not take [rollback snapshots](https://www.lifebase.dev/docs/rollback/). Changes made before the upgrade cannot be undone with Rollback. RC4 and earlier cannot start on the migrated database. To go back, restore the matching pre-upgrade database and application together.

**Macro tracking (RC4):** upgrading from RC3 keeps the existing PostgreSQL schema and module selections. Finish rolling out every API and worker before installing **Macro tracking** from **Settings → Modules** or adding a nutrition property to a custom collection. Earlier versions cannot read these definitions, even if you disable the module. To roll back, restore the matching pre-upgrade database and application together.

Save open edits and reload Studio on each device after the rollout. When upgrading from RC3, an older browser tab can still show an `invalid_value` error listing property types after a successful passkey sign-in. Reload once to fetch the new Studio. Keep your site data and passkeys.

From RC5, Studio fetches a fresh interface after sign-in. If the workspace format is incompatible on startup, Studio tries one refresh on a normal online launch. If the message persists, check that all replicas have finished upgrading, then choose **Retry**. A background update won’t reload an open editor. Queued offline edits stay on the device.

**Collection recipes (RC3):** the migration adds a daily-date projection and replaces the journal-only uniqueness index. PostgreSQL checks the owner, workspace, collection and mapped date, including writes outside Studio. Existing definition JSON, field IDs and module selections stay in place. The runtime reads older bindings until you save a recipe. Complete the application and worker rollout before creating recipes. To roll back, restore the matching pre-upgrade database and application together.

**First upgrade to the shared runtime:** stop the old application before starting the new image. Use the original database host, port and database name, the same public origin and bootstrap password, and retain the original secrets, attachments and backup volumes. Native installations should set `LIFEBASE_BACKUPS_DIR` to their existing snapshot directory (previous default `.lifebase/backups`). Keep `LIFEBASE_FILES_DIR` and `LIFEBASE_BACKUP_CONFIG_DIR` pointing at their previous locations. Allow enough PostgreSQL and WAL space for the imported files.

The first migration imports the original recovery selection, encrypted backup settings and health history into PostgreSQL. It copies disk attachments into PostgreSQL, checking each checksum before changing references. If a file is missing or damaged, restore it and restart to resume. Source files stay intact. Existing PostgreSQL control settings take precedence on later starts. Verify the active database, attachment downloads, a previous session, device sync and the backup schedule before detaching old volumes. Keep the secrets volume unless both original keys are injected. `LIFEBASE_CLUSTER` no longer selects a runtime.

The custom sync migration adds mapping and client state without rewriting existing passwords or collection IDs. Run the migration once and finish rolling out the matching API and worker version before configuring custom connections. Existing Exchange selections convert on first save. A client may request a new folder listing. For a downgrade use the matching pre-upgrade database and application together; older binaries cannot read the new schema. A backup restore follows the usual credential revocation rules.

1. Read migration and breaking-change notes for every intervening release. Keep the old Compose file, project name (`docker compose ls`), image digest, database selection, `.env`, secrets, attachment storage and encryption keys. A different project name can make existing volumes look empty. Never use `down -v` for upgrades.
2. Pause edits and external writes. Create a snapshot in Settings → Backups. Run **Verify restore** for the local snapshot and the encrypted S3 copy if enabled. Save the snapshot name, copy the completed folder off-host and record counts for records, revisions and attachments. A successful upload alone does not prove recovery.
3. Verify the new assets in a separate directory. Replace the installation's Compose file, retain the project name and merge new environment options without replacing secrets. Remove stale image overrides. Keep the PostgreSQL major version fixed. For a source deployment rebuild with `docker compose up -d --build --wait` instead of pulling the application image.
4. Run the install commands above from `docker compose config -q` onward. The application migrates on startup. Confirm readiness and the expected version in System health. Check customized objects, hierarchy, views, permissions using a restricted account, revisions, file downloads, search and a reversible test edit. Verify another snapshot before resuming writes.

## Recover

For a data error on the same release, **Restore copy** stages a separate database and takes a safety snapshot. Follow the [offline activation or rollback steps](BACKUPS.md#activate-or-roll-back). Changes made on either branch stay there; they are not merged.

For an incompatible upgrade, stop writes and save any new data separately. Stop the application and optional sandbox, restore the previous Compose file and image, preserve the database service and use the **pre-upgrade** snapshot with the previous image:

```sh
docker compose stop lifebase sandbox
docker compose run --rm --no-deps lifebase node --import tsx apps/api/backup.ts restore "$B" lifebase_recovered
# Set LIFEBASE_DATABASE=lifebase_recovered in .env, then:
docker compose up -d --wait
```

Use a fresh database name. For S3 use `restore-s3` and the original key and prefix. On a replacement host start PostgreSQL and initialize a fresh matching Lifebase instance first, restore the trusted snapshot folder to the backups volume and ensure it is readable by the container's `node` user. Keep the old database intact until validation. Do not start an older build on a newer schema.

Recovery copies external files into PostgreSQL, clears sessions, invitations, recovery codes, device and OAuth grants, links and pending deliveries, suspends API keys and disables scheduled agents. Reissue access deliberately. Test recovery periodically and after storage, key or database changes.
