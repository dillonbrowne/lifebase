# Changelog

Versions are `YYYY.M.N`: the year, the month and a count of releases that month. A new number does not say whether an upgrade is breaking, so read the upgrade notes.

## 2026.12.0-rc.5

### Changes

- **Undo what an agent changed.** Lifebase takes a snapshot before an API key, connected app or agent makes changes, then hourly while it keeps working. In **Settings → Rollback**, an owner or administrator can review and undo only that agent's work, or everything since the snapshot. [How rollback works](https://www.lifebase.dev/docs/rollback/).
- **Optional Cloudflare Access login.** Require an Access login before Studio opens, and use Access to sign in to Lifebase. MCP apps, phone sync and API keys keep their own credentials, but API keys used through the public address also need a Cloudflare service token. It is off unless you set it up. [Setup guide](https://www.lifebase.dev/docs/cloudflare-access/).
- **Plan and log workouts.** The new Training module has a workout builder, 10 starter programs, guided sessions with rest timers, and progress charts. You can save one encrypted workout on a device to use offline. [Training guide](https://www.lifebase.dev/docs/training/).
- Studio keeps working when browser storage is full or blocked. A page says **Saved on this device** only after the draft is stored. If it could not be stored, **Not saved · Retry** appears and closing the tab gives a warning.
- After an upgrade, signing in opens the current Studio. If the servers are still updating, Studio offers **Retry**. It never reloads a page you are editing.
- Failed CalDAV, CardDAV and Exchange passwords now count per client address behind a trusted proxy, as account sign-in already did.
- Buttons in messages, such as **Report bug**, work while a dialog is open.

### Upgrade from RC4

- [Verify the release](docs/UPGRADES.md#install-a-published-release) and [take a recovery point](docs/UPGRADES.md#upgrade-an-installation). Keep the same database, attachments, public URL and secrets. For earlier versions, also read the intervening upgrade notes.
- **RC5 adds a database migration,** which runs automatically. It adds a snapshots table and records which credential made each change, without rewriting existing pages. RC4 cannot start on the migrated database. To go back, restore the pre-upgrade database and RC4 together.
- For Kubernetes, use `oci://ghcr.io/dillonbrowne/charts/lifebase --version 2026.12.0-rc.5` with your existing values. Remove old image overrides so the chart selects the signed image by digest.
- Finish updating every API and worker before letting agents make changes. RC4 replicas do not take snapshots. Changes made before the upgrade cannot be undone with Rollback.
- New workspaces include Training. Existing workspaces keep their selections. Finish updating every API and worker before installing it in **Settings → Modules**, because RC4 cannot read its new property types.
- Snapshots are kept for 7 days. Set `LIFEBASE_SNAPSHOT_DAYS` to keep them for 1 to 90 days.
- Behind a reverse proxy, set [`LIFEBASE_TRUSTED_PROXIES`](https://www.lifebase.dev/docs/accounts/#behind-a-reverse-proxy). Otherwise everyone shares one sign-in limit, and someone guessing passwords can block sync for your own devices.

### Known limitations

- Snapshots are not backups. They are stored in the same database, so keep [scheduled backups](docs/BACKUPS.md) too. Rollback cannot undo posted transactions, sent email or webhooks, or changes to sharing and permissions.
- Cloudflare Access is tested against a simulated service that follows its documentation, not yet a live Cloudflare account.
- Training's offline mode, timers and cues are tested in Chrome, not on physical phones. Workouts not yet synced from a device are not in server backups.
- Custom sync folders, additional native iPhone folders, IMAP Notes and Android Exchange ActiveSync remain Preview. Helm does not provide Code Mode or direct IMAP.

## 2026.12.0-rc.4

### Changes

- In **Food log**, enter portions and nutrition from a label, reuse recent ingredients and see calories, protein, carbs and fat by meal or day. Daily totals follow the filters in your view. You can also map Macro tracking to your own collection.
- Manual logging works without AI. **Estimate ingredients** sends the selected, resized photo to your configured model. Review, correct or discard the estimates. Lifebase does not store the photo.
- Studio on phones and tablets has larger touch targets, a bottom navigation bar and dialogs that adjust to the keyboard. Back returns to your place in a list. Interrupted drafts and offline page edits are easier to recover.
- Studio loads less code on first use. Live updates now work behind proxies that return weak version tags.

### Upgrade from RC3

- [Verify the release](docs/UPGRADES.md#install-a-published-release) and [take a recovery point](docs/UPGRADES.md#upgrade-an-installation). Keep the same database, attachments, public URL and secrets. RC4 adds no database migration over RC3. For earlier versions, also read the intervening upgrade notes.
- For Kubernetes, use `oci://ghcr.io/dillonbrowne/charts/lifebase --version 2026.12.0-rc.4` with your existing values. Remove old image overrides so the chart selects the signed image by digest.
- New workspaces enable all 14 modules. Existing workspaces keep their selections. Finish updating every API and worker before installing **Macro tracking** in **Settings → Modules** or adding a nutrition property. Older versions cannot read those definitions. To roll back, restore the pre-upgrade database and matching application together.

### Known limitations

- Photo estimates can miss ingredients or misjudge portions. Check them against the label or a measured weight.
- Custom sync folders, additional native iPhone folders, IMAP Notes and Android Exchange ActiveSync remain Preview. Helm does not provide Code Mode or direct IMAP.

## 2026.12.0-rc.3

### Changes

- All 33 collections use configurable recipes. In Studio, reuse features, save versioned components, remap properties and duplicate a module without copying records or credentials. The same permissions, posting rules and approval checks apply to custom collections.
- New workspaces start with all 13 modules enabled. Disable individual modules in **Settings → Modules**. Upgrades keep your existing selections, records and saved views.
- Home inventory handles scan boundaries and photo review more reliably.
- In Helm, use `database.ca.configMap` or `database.ca.secret` to verify the PostgreSQL certificate and hostname, including for backups. Startup failures now include troubleshooting hints for common database and configuration errors.

### Upgrade from RC1 or RC2

- [Verify the release](docs/UPGRADES.md#install-a-published-release) and [take a recovery point](docs/UPGRADES.md#upgrade-an-installation). Keep your PostgreSQL database, attachment storage, public URL and secrets. The application migrates financial posting guards and per-owner daily record uniqueness automatically. Finish rolling out the API and worker before saving recipes.
- For Kubernetes, use `oci://ghcr.io/dillonbrowne/charts/lifebase --version 2026.12.0-rc.3` with your existing settings. Remove stale image overrides so the chart selects the signed image by digest. To roll back, restore the previous database snapshot and matching application together. Helm rollback alone does not undo migrations.

### Known limitations

- Custom sync folders, additional native iPhone folders, IMAP Notes and Android Exchange ActiveSync remain Preview. The Helm chart does not provide Code Mode or direct IMAP. Use encrypted S3 backups for ephemeral deployments.

## 2026.12.0-rc.2

### Security

- Updated `domutils` from 3.2.2 to 4.1.0 to address five denial-of-service advisories affecting DOM traversal. Both RC1 image inventories include the older dependency. Review found no calls to the affected helpers in the Exchange and IMAP Notes conversion paths.

### Changes

- Home inventory supports barcode scanning, printable QR labels and optional photo entry. Review suggestions before saving. Photo entry sends the selected image to the configured photo or chat provider. Online product lookup is off by default.
- The publisher can recover a missing Helm version tag from the verified OCI manifest after an interrupted upload.

### Upgrade from RC1

- [Verify the release files](docs/UPGRADES.md#install-a-published-release) and follow the [upgrade guide](docs/UPGRADES.md#upgrade-an-installation). Keep the same PostgreSQL database, volumes, origin and secrets. No manual schema change is required. To roll back, use the previous image and matching pre-upgrade snapshot.
- To enable the new inventory fields on an existing collection, update Home inventory in **Settings → Modules**. Existing items and views are retained.

### Known limitations

- Custom sync folders, additional native iPhone folders, IMAP Notes and Android Exchange ActiveSync remain Preview. The Helm chart does not provide Code Mode or direct IMAP. Use encrypted S3 backups for ephemeral deployments.

## 2026.12.0-rc.1

This first release candidate is for self-hosters testing installation, upgrades and everyday use. [Verify the checksums and signed image](docs/UPGRADES.md#install-a-published-release) before starting. Use the exact candidate version for Helm. The Compose bundle and chart select the same image by digest.

### Known limitations

- Lifebase has a responsive web app, not a native mobile app. Custom sync folders and IMAP Notes are Preview. Additional iPhone calendars, contact lists, reminder lists and note folders still need physical-device validation. See [iPhone setup](docs/apple-sync.md).
- Android Exchange ActiveSync is Preview and depends on the client. For calendars and contacts use a compatible CalDAV and CardDAV client such as DAVx⁵.
- The Kubernetes chart does not provide Code Mode or direct IMAP. Use the Compose sandbox for Code Mode. Configure encrypted S3 backups for ephemeral deployments.

### Added

- One PostgreSQL-backed runtime for every deployment size. `all` runs migration, API and jobs together. The first upgrade imports existing recovery state and disk attachments. Keep the original volumes mounted and follow the [upgrade instructions](docs/UPGRADES.md#upgrade-an-installation). Database activation and rollback now require offline maintenance.

- Custom sync folders (preview): map objects to Exchange folders with selected fields, saved views, filters and separate create, edit and trash permissions. Optional read-only projections use DAV, subscriptions or IMAP. Finish the database migration and replica rollout before configuring custom folders.

- Self-hosted Studio and API with personal and shared workspaces, configurable object types, rich documents, attachments, revisions, local semantic search and optional remote AI providers.
- Per-object view selection, optional hierarchy and virtual folders. Personal color themes default to Forest, with custom accents and Monochrome.
- Scoped REST, SDK, classic MCP, isolated Code Mode and DAV connections. Account security includes passwordless and OIDC sign-in.
- Local and encrypted S3 backups, restore drills, staged recovery and rollback. Owner-only System health and opt-in OpenTelemetry export with example Grafana dashboards.
- Reviewable GitHub issue drafts and opt-in technical details. Container release workflow with native platform tests and signed, digest-pinned installation assets.
- Stateless API and worker roles, PostgreSQL attachment storage, shared database controls and recovery fencing, and a Compose example for one to five API replicas.
- Helm chart for Kubernetes with an external PostgreSQL server, ordered migrations and separate API and worker Deployments.
- Optional bounded memory and Valkey caching. Caching defaults to off; application data and access controls remain in PostgreSQL.
- One iPhone account for Notes, Reminders, Calendar and Contacts through a built-in Exchange ActiveSync server. Separate DAV passwords, QR pairing, Apple profiles and an IMAP Notes preview are also available. IMAP Notes still needs device validation.
- Searchable documentation and a product tour built from the repository guides and built-in collection definitions.
- Standalone AGPL-3.0-only client archive with the TypeScript SDK, module SDK, contracts, CLI and OpenAPI specification.

### Changed

- Studio uses shared record previews, responsive forms and media controls across built-in objects. Project summaries omit Markdown syntax without altering stored documents.
- Lifebase is licensed under AGPL-3.0-only, including the SDKs, shared contracts, CLI and OpenAPI document. Network users of a modified version must be offered its source.

### Security

- The runtime uses Wolfi packages and includes `pg_dump`, `pg_restore` and `pg_isready` from PostgreSQL 17.12. The application still runs as `node` (UID 1000). Use the database container or a separate client for interactive `psql` sessions.
- Bound processing of malformed wiki links, slugs and empty task markers. Empty tasks no longer consume the next line.
- Derive bootstrap session keys and new deployment bindings with PBKDF2. Existing sessions and cluster configuration remain readable. Provider cache lookups now use isolated credential namespaces.

### Upgrade notes

**Operator note:** the production image no longer contains package managers. Use `node --import tsx apps/api/backup.ts` in place of `pnpm backup` inside the container. See [upgrade instructions](docs/UPGRADES.md).

Back up the database, files and keys first. Single-server installations can keep the combined role. Follow the [cluster conversion guide](docs/CLUSTER.md) before switching to replicas. Roll back with the prior image and matching pre-upgrade snapshot.
