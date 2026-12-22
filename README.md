# Lifebase

A self-hosted personal database and knowledge workspace with private accounts, shared pages and scoped AI access. **Studio** is the React client; the Hono API, MCP tools, scheduled work and local embedding model run in one Node process. PostgreSQL stores accounts, workspaces, objects, rich documents, attachment metadata, revisions, vectors and the job queue.

![Studio showing a sample Lifebase workspace](docs/images/studio.webp)

**Release candidate.** Use the source installation below until a signed [release](https://github.com/dillonbrowne/lifebase/releases) is available. For published releases, follow the [image installation and upgrade guide](docs/UPGRADES.md).

**License:** Lifebase is open source under [AGPL-3.0-only](LICENSE), including the server, Studio, [standalone client kit](packages/sdk/README.md) and Helm chart. You may use, modify, share and host it, including commercially. If people use your modified version over a network, prominently offer them its complete corresponding source at no charge under AGPL section 13. Set `LIFEBASE_SOURCE_URL` to the exact source for your build and verify **Help & feedback → Source code**. See [NOTICE](NOTICE) for third-party components.

**Studio guides:** [Plan a first project](docs/first-project.md) · [Import and organize](docs/organize.md) · [Set up modules](docs/modules.md) · [Share a page](docs/sharing.md) · [Connect an iPhone](docs/apple-sync.md).

## Run in Docker

Get the [Lifebase source](https://github.com/dillonbrowne/lifebase) and open the repository root in a terminal. Use recent Docker Compose and BuildKit (Dockerfile 1.20 or later for `COPY --parents`).

```sh
cp -n .env.example .env
chmod 600 .env
```

Set `LIFEBASE_PASSWORD` to a private bootstrap password and `POSTGRES_PASSWORD` to a separate URL-safe database password. Set `TZ` to your timezone and `LIFEBASE_URL` to the exact external origin for a proxy or custom hostname. `LIFEBASE_SAMPLE=true` adds an example workspace **on first initialization only**; the default Compose workspace is empty.

```sh
docker compose up -d --build --wait
docker compose ps
```

Open **http://127.0.0.1:4310**. The application port binds to loopback. PostgreSQL has no published port. `docker compose down` preserves the `data`, `attachments`, `secrets` and `backups` volumes. `/health` checks liveness; `/ready` checks the workspace database and pgvector. Versioned migrations run at startup. Changing a Postgres container's environment does not change an already-initialized password.

### Accounts, upgrades and sharing

1. Back up existing installations before upgrading. The migration attaches existing records, files, historical revisions, keys, preferences and stars to the original personal workspace. Compose prepares the database automatically. For managed PostgreSQL, [prepare the runtime role](deploy/helm/lifebase/README.md#1-prepare-the-database) before starting. The migration user must be able to `SET ROLE lifebase_runtime`, or create and grant the role during migration. Requests use that non-owner role with row-level security.
2. Choose **Set up owner account** or visit `/setup`. Enter the bootstrap password, your name and email. Create a passkey, confirm an email link if SMTP is configured, or choose a password of at least 12 characters if enabled. This claims the original workspace once and invalidates legacy browser sessions. Changing `LIFEBASE_PASSWORD` afterward does not reset the account. Keep the `secrets` volume: `accounts.key` secures Better Auth and `ai.key` protects saved provider credentials. If setting `BETTER_AUTH_SECRET` yourself, use a persistent random secret of at least 32 characters.
3. In **Settings → Members**, create a workspace, group, space or invitation. Send the generated seven-day invitation link privately to the matching address. Registration defaults to `LIFEBASE_REGISTRATION=invite`; `open` allows self-registration and `disabled` blocks new sign-ups and invitations. New users have their own empty personal workspace. The sidebar switcher sets the account's active workspace; stale tabs must reload.
4. Pages start private. **Share and discuss** grants view, comment, edit or manage access to individuals, groups or all non-guests. Page ownership can be transferred to a writer. Owners and admins manage membership and schemas, editors can write, viewers and guests cannot edit canonical records. A workspace role alone does not expose private pages. Guests are excluded from workspace-wide grants and external references. A comment grant allows discussion without editing. Mentions and assignments appear in **Shared with me** for recipients with access.
5. Opt into descendant access or move a page into a primary space to inherit its grants. Turn off inheritance for a restricted page. Additional placements organize a single record without granting access or duplicating history, files or vectors. Links do not grant access to linked records. Expiring public links expose read-only page text. An external workspace grant is available when the sender administers the destination. It defaults to read-only. Only the page owner can explicitly map a source object to a destination type to let destination writers update the original title and Markdown. Removing the source grant revokes access. Favorites, reminders, views, display preferences, recent pages and unsaved drafts are personal.

**Authentication.** Use HTTPS or `localhost` and the same hostname in `LIFEBASE_URL` for WebAuthn. `LIFEBASE_PASSWORD_LOGIN=false` disables password login, including the legacy form. `LIFEBASE_PASSKEY_LOGIN` and `LIFEBASE_MAGIC_LINK` default to true. Email sign-in requires `LIFEBASE_SMTP_URL` and a deliverable `LIFEBASE_MAIL_FROM`; users confirm a single-use link within ten minutes. Invitations bind enrollment to an address. In **Settings → Security**, add a second passkey and generate eight single-use recovery codes. Keep them offline; generating a set invalidates the previous one. Redeeming a code signs out earlier sessions. Managed OIDC and authenticator-protected accounts use their own recovery methods.

**OIDC.** The original owner can add providers under **Security → Single sign-on**, including Authentik, Keycloak, Authelia, Pocket ID, Zitadel, Microsoft Entra, Google and custom issuers. Register the callback `<LIFEBASE_URL>/api/auth/callback/<provider_id>` at the issuer. Supply the issuer URL, client ID and secret. Discovery must expose a JWKS URI and the provider must return a verified email. Restrict sign-in domains and optionally map `groups` claims to roles in the original workspace. Membership managed by a mapping is reconciled on sign-in. For an environment-managed provider use `LIFEBASE_OIDC_ISSUER`, `LIFEBASE_OIDC_CLIENT_ID`, `LIFEBASE_OIDC_CLIENT_SECRET`, optional `LIFEBASE_OIDC_NAME` and comma-separated `LIFEBASE_OIDC_DOMAINS`; its provider ID is `oidc`. Link an existing account explicitly while signed in. Test the linked owner in a separate browser before setting `LIFEBASE_PASSWORD_LOGIN=false`. Restore password login in the deployment configuration to recover from an issuer outage.

Each provider ID is bound to one issuer URL, including after removal. Use a different ID when moving to a different issuer. Removing a provider from Studio removes its encrypted client secret and the memberships provisioned by its group mapping. Manually invited members and personal workspaces remain. Make sure users have another way to sign in first. Disabling the environment-managed issuer with `LIFEBASE_OIDC_ENABLED=false` leaves the binding available for re-enabling that issuer.

For a fresh OIDC-only install, set `LIFEBASE_SSO_ONLY=true` and `LIFEBASE_OIDC_OWNER_EMAIL` to the exact verified address expected from the environment-managed `oidc` issuer. Only that identity can bootstrap the unclaimed original workspace through SSO. Remove the owner email variable after setup and keep SSO-only enabled. Existing `LIFEBASE_PASSWORD_LOGIN=false` deployments with an OIDC owner address also default to SSO-only. Link an existing owner and test sign-in before making this change.

Better Auth rate limits by socket peer. Behind a reverse proxy, set `LIFEBASE_TRUSTED_PROXIES` to a comma-separated list of trusted proxy IPs or CIDRs and configure the proxy to append the actual client address to `X-Forwarded-For`. Without this setting, forwarded addresses are ignored.

### Storage and recovery

The original instance owner can use **Settings → Backups** to test storage, schedule and create snapshots, verify them by restoring a temporary database, or **Restore copy**. This takes a pre-restore recovery point and builds a separate database. **Activate restored copy** drains the application and restarts on that database. Sign in again and use **Roll back** to return to the previous database. Each database retains its own later edits. Use a single application replica for switching. The active database selection is persisted under `.lifebase/secrets` per database host and original database name. Keep this volume and the Compose environment separately. The backup CLI follows the same selection.

Keep the staged and previous databases available until they are replaced. Attachment cleanup checks both before removing shared files or S3 objects. If either database cannot be checked, cleanup leaves the files in place. Keep a verified snapshot for longer-term recovery.

For encrypted S3 copies, select **Local + encrypted S3** and enter a dedicated bucket/prefix, endpoint (blank for AWS), region, access credentials and a separate 64-hex-character recovery key (`openssl rand -hex 32`). Keep the key independently; changing it does not re-encrypt older snapshots. Each object is authenticated with AES-256-GCM and the manifest is published last. Local snapshots are unencrypted. Storage tests require list, write, read and delete access. In Compose, `LIFEBASE_BACKUP_PROVIDER`, `LIFEBASE_BACKUP_S3_BUCKET` or `LIFEBASE_BACKUP_CRON` select server-managed configuration. See `.env.example` for credentials, encryption and newest/daily/weekly/monthly retention. These settings are independent of attachment storage.

`LIFEBASE_STORAGE=local` stores new uploads by SHA-256 in `.lifebase/files` (the Compose `attachments` volume). For native runs set `LIFEBASE_FILES_DIR` to change the path. `postgres` stores bytes in the database. `s3` uses `LIFEBASE_S3_BUCKET`, `AWS_REGION` and AWS credentials, optionally `LIFEBASE_S3_ENDPOINT` for path-style compatible servers. Objects use the `lifebase/` prefix. Keep previous volumes and credentials available after switching. Uploads share one physical blob per checksum and backend while each attachment ID has independent permissions. The daily collector rechecks all workspaces before removing registered blobs older than seven days with no attachment references. Keep a dedicated file root and S3 prefix per installation. Embeddings are reused by content hash and compatible provider/model settings within a workspace.

For operational backups, set `LIFEBASE_BACKUP_CRON="0 3 * * *"` and `TZ` to run at 03:00 daily; omit the schedule for manual backups only. `LIFEBASE_BACKUP_KEEP` retains the newest successful backups (default 7, including manual ones). Each folder contains a PostgreSQL custom dump, one verified copy of each external blob in that snapshot and a checksum manifest. A database dump alone omits external bytes. Keep a separate copy of `.env` and move completed backups off the deployment host.

```sh
docker compose exec -T lifebase node --import tsx apps/api/backup.ts create
# Set B to the printed folder name.
B=lifebase-YYYY-MM-DDTHH-MM-SS-mmmZ
docker compose exec -T lifebase node --import tsx apps/api/backup.ts verify "$B"
umask 077
dest="$HOME/lifebase-backups"
mkdir -p "$dest"
chmod 700 "$dest"
docker compose cp "lifebase:/app/.lifebase/backups/$B" "$dest/"
```

Choose a destination outside any source checkout. The entire directory is sensitive: even without `workspace.dump`, files named by their checksums can contain unencrypted attachments. Keep an encrypted off-host copy, and store `.env`, the secrets volume and any S3 recovery key separately in protected storage.

`verify` checks the manifest, restores to a temporary database, checks record, revision and file counts and file checksums, then drops the temporary database. Backup, verification and recovery take an exclusive maintenance lock for the source database, so retention cannot remove a folder during a drill. Normal record edits can continue. To recover, place the trusted folder in `/app/.lifebase/backups` on the destination, then run:

```sh
docker compose exec -T lifebase node --import tsx apps/api/backup.ts restore "$B" lifebase_recovered
# Set LIFEBASE_DATABASE=lifebase_recovered in .env, then:
docker compose up -d --wait
```

Use `verify-s3` or `restore-s3` for a remote snapshot. Restores create a **new** database, retain history and vectors, and materialize external files in the local attachment volume. They clear sessions, pending deliveries, invitations, share links, device and OAuth grants, and passwordless recovery codes. API keys are suspended and scheduled agents disabled. Reissue links, codes and connections after checking the restored instance. Native backup commands require matching `pg_dump` and `pg_restore`, a database role with `CREATEDB` for restore drills and recovery, and an optional `LIFEBASE_BACKUPS_DIR`. The image includes PostgreSQL 17 tools.

### Interchangeable application replicas

For 1–5 API replicas and separately scaled workers, use the [cluster deployment guide](docs/CLUSTER.md) or, on Kubernetes, the [Helm chart](deploy/helm/lifebase/README.md) with your own PostgreSQL server. With PostgreSQL attachment storage, all durable application data is in PostgreSQL. Application containers can start with read-only filesystems and disposable scratch space. No sticky sessions or cache service are required. Keep deployment keys and disaster recovery copies independently.

### Optional cache

Lifebase runs without a cache by default. If you repeat semantic searches or use a metered embedding provider, Valkey can reuse the query vector for five minutes. Provider model lists are cached for one minute. PostgreSQL still evaluates every search against current records and permissions. Text-only searches don't use Valkey.

For a bounded local cache alone, set `LIFEBASE_CACHE_MODE=memory` (32 MiB per process by default). `hybrid` combines local reuse with shared Valkey for remote computations. `off` explicitly disables caching even with a URL configured. See [cache modes](docs/CLUSTER.md#cache-modes).

For a source installation, generate a separate password with `openssl rand -hex 32`, set `LIFEBASE_CACHE_PASSWORD` in `.env`, then run:

```sh
docker compose -f compose.yaml -f deploy/valkey.compose.yaml up -d --build
```

Keep both `-f` flags on subsequent deployments. The overlay exposes no host port and limits Valkey to 128 MiB of evictable data with persistence disabled. For an existing Valkey server instead, use the base Compose file and set `LIFEBASE_CACHE_URL` to `rediss://username:password@host:6379/0` (URL-encode credentials; use `redis://` only on a trusted private network). See [installation and removal](docs/UPGRADES.md#optional-valkey) and [cache monitoring](docs/OBSERVABILITY.md#check-the-cache).

### Monitoring and feedback

The original instance owner can open **Settings → System health** for backup freshness, restore drill outcomes, indexing, jobs, database connections, API latency and telemetry configuration. This works without a collector. To send metrics, traces and logs to Grafana Alloy or another OpenTelemetry collector, follow the [monitoring guide](docs/OBSERVABILITY.md). External export and browser measurements are off by default.

**Help & feedback** opens a reviewable GitHub draft. Technical details are optional. For sensitive reports use [private reporting](SECURITY.md). See [support](SUPPORT.md), [contributing](CONTRIBUTING.md), [changes](CHANGELOG.md) and the [release runbook](docs/RELEASE.md).

### Personal modules and device sync

See [Direct iPhone sync and mobile access](docs/apple-sync.md) for the single-account Exchange preview, separate service passwords, one-time QR pairing, the optional IMAP preview, Shortcuts, Home Screen installation and push delivery.

Install modules under **Settings → Modules**. Administrators can attach Contacts to People, Calendar to Meetings and Trips to an existing travel collection. Map compatible properties in the preview. Updates are additive and version checked. **Customize object** controls the ordered set of enabled layouts and the default separately for each object. Hiding a layout preserves saved views for later. Definitions predating layout selection keep all eight layouts.

**Customize object → Enable hierarchy** controls folders and nesting independently for each collection. Books, Recipes, People (Contacts), Notes, Tasks and Projects are among those enabled by default. Select **Hierarchy** to browse, expand branches or save a filtered tree as a view. **New folder** takes a path such as `Dinner/Weeknight` and a first record. Folders exist while they contain visible records. To return a record to the root, choose **Move → Top level** and **No parent**. Turning hierarchy off preserves paths, parent links and saved views.

Folders are labels within one object, so moving a record between folders does not change its sharing or move other records. Parent pages can affect inherited access. The tree nests a record beneath its parent when both are visible in the same folder and collection. The API uses optional `hierarchy` booleans on definitions and views, `folderPath` on records (`""` for the root) and `parent` for page IDs. Paths follow the `$parent` field permission. Changing a record's location requires Manage access, full field visibility, `records.update`, `records.move` and write access to `$parent`.

- **Settings → Device sync** issues a separate collection-bound username and app password for each CalDAV or CardDAV device. Use the public HTTPS server URL, forward `/.well-known/caldav`, `/.well-known/carddav`, `/dav/` and `/calendar/`, and allow `OPTIONS`, `PROPFIND`, `REPORT`, `GET`, `HEAD`, `PUT` and `DELETE`. Enable writes only when needed. On iPhone use **Settings → Apps → Calendar or Contacts → Accounts → Add Account → Other**. Full collection export and unrestricted property visibility are required, and photos require file access. Download ICS or VCF in the same panel. Import through **Import & export**.
- CalDAV `calendar-query` and `calendar-multiget` reports support `calendar-data` component and property selection, `novalue`, `expand` and `limit-recurrence-set` for events. Expansion uses an inclusive UTC start and exclusive UTC end. GET, ETag and content length refer to the full resource, even when a report returns just selected fields or occurrences.
- `calendar-query` supports nested component filters, including `VALARM` under `VEVENT`. Alarm time ranges check absolute triggers, offsets from the event start or end, and repeats. Use `is-not-defined` inside an alarm component filter to find events without alarms. Conditions inside a single alarm filter must match the same alarm.
- Use `REPORT` with `Depth: 1` and `free-busy-query` on a calendar collection to retrieve availability. The response contains a single `VFREEBUSY` with UTC intervals from events the device can read. Tentative time is marked separately; transparent and cancelled events are skipped. No event titles, identifiers or attendees are returned. As specified by CalDAV, omitting `Depth` selects only the collection itself and returns no busy intervals.
- For read-only sharing, create a **Subscription link** and open **Subscribe in Calendar**, or paste the HTTPS link into **Add Subscribed Calendar**. Anyone with the URL can see event titles, times and locations for non-private events you manage. Notes, attendees, attachments and alarms are excluded. Revoke the link in Device sync to stop future downloads; subscribers control their cached copies.
- **Checklists** starts independent runs from versioned templates, including conditional packing items. **Trips** shows stops in chronological order with local departure and arrival zones. **Recipes** scales ingredient fractions without rounding, creates shopping lists and provides step timers. **Habits** records daily check-ins. Enable Timeline, Renewals or Checklists in **Customize home**. In **Share and discuss**, set personal one-time or recurring reminders; snooze or dismiss them in **Shared with me**.
- While Studio is open, **Quick capture → Save on device** stores a personal draft in this browser. In **Inbox**, send or discard it after reconnecting. Sending rechecks permissions. Finance captures require a connection. This does not cache a complete workspace for offline use.
- **Codex** resolves approved standards by repository, language, framework, directory and file glob. Use **Resolve coding standards**, `POST /api/v1/codex/resolve`, MCP `resolve_codex` or Code Mode `codex.resolve`. `codex.approve` governs approved records. `POST /api/v1/modules/run` creates a checklist or scaled shopping list from a source ID and version.
- **Personal finance** uses explicit amounts such as `USD 25.00` and only the last four card digits. Set an opening balance before posting. Transfers require two different, editable accounts with the same currency. Posted records are immutable; use a reversal to correct a posting. Balances and budgets use visible postings. Delegated posting needs `finance.post`. External chat context and remote embeddings exclude finance records by default; `LIFEBASE_FINANCE_EXTERNAL_AI=true` opts in.

## Develop

Use Node 26 LTS and pnpm 10.33. From the root, point `DATABASE_URL` at a database with the `vector` and `pg_trgm` extensions available, or use this disposable local setup:

```sh
docker run --name lifebase-dev-pg -d -p 127.0.0.1:55439:5432 \
  -e POSTGRES_DB=lifebase -e POSTGRES_PASSWORD=lifebase-dev pgvector/pgvector:pg17
pnpm install --frozen-lockfile
pnpm dev
```

Vite serves Studio on http://127.0.0.1:5173, proxying the API on port 4310. Without `LIFEBASE_PASSWORD`, the API only listens on loopback. Local requests have implicit owner access only on an unclaimed installation with no `LIFEBASE_URL` and password login enabled. For account development through Vite, set `LIFEBASE_PASSWORD` and `LIFEBASE_URL=http://127.0.0.1:5173`. For full discovery and callback testing, run `pnpm build` and `pnpm start` and use the API server's origin. Development defaults to examples. The Node scripts use exported environment variables; Compose reads `.env`.

## Workflows

- **Capture:** ⌘/Ctrl+J sends a thought or task to Inbox. ⌘/Ctrl+K finds pages by text, properties, tags and meaning. Start with `>` to run commands. ⌘/Ctrl+\\ toggles navigation. Shortcuts, appearance and owner name are in Settings.
- **Write:** Every record has a document. Start a paragraph with `/` for insertions, `[[` to link pages, or open Markdown source. Use `[[Page#Heading]]`, `[[Page|alias]]`, or Copy block link. `{{view:tasks}}` embeds a collection. Search for saved views and pages under **Insert view or page**. Parent and relation pickers support typing, arrows and Enter.
- **Recover edits:** Studio autosaves after a short pause and keeps pending edits in this browser’s IndexedDB. Reopen the page in the same browser to recover a draft. On a conflicting edit, compare the saved page, then use **Save as a copy** to preserve both versions or **Discard draft** to load the latest server version. History is in the page menu; restoring adds a new revision.
- **Organize:** Make a child page or a named relation with optional start and end dates. Convert a note using its type menu. Trash is reversible. The global graph includes links, field relationships and hierarchy. Click nodes to open them or drag to rearrange.
- **Customize:** Use the Workspace `+` to create an object, or the collection gear to change the schema, default content, page sections and layout. Keys remain stable across renames. Changes invalidating existing records are rejected. Formula examples: `price * quantity`, `(revenue - cost) / revenue * 100`. Rollups use `count`, `sum price`, `average rating`, or `lookup email`; append a target slug to narrow a rollup, e.g. `sum cost repairs`. They read directly linked records.
- **Views:** Choose Table, List, Board, Calendar, Gallery, Timeline, Graph or Canvas. Resize table columns, move between cells with Alt + arrows, and select up to 100 rows for atomic changes. Group boards by a select or status field. Drag cards or use their menus to move them. Calendar offers month, week, day and agenda modes. Timeline supports one-, two- and four-week ranges and rescheduling by drag or date picker. Filter with `@today` for a rolling date. Save a view to pin it in navigation, embed it or add it to Home. Graph and Canvas lay out up to 350 matching records.
- **Home:** Choose **Customize home** to arrange widgets, change widths and show or hide the cover. Resize the sidebar and split pane by dragging their separators or using the arrow keys.
- **Appearance:** In **Settings → Appearance**, choose Color (Forest green by default) or Monochrome. Both support Light, Dark and System. Pick one of seven accents, use the color picker or enter a six-digit HEX value. Studio adjusts shades for contrast, and Monochrome remembers your accent and icon preference. **Reset** returns to Forest. **Save appearance** applies your personal preferences across devices; leaving the panel discards unsaved previews.
- **Modules:** Settings → Modules installs built-ins and JSON manifests such as [the reading club example](examples/reading-club.json). Change sidebar visibility and order there. TypeScript modules use `defineModule`, `object` and `property` from `@lifebase/module-sdk`. Installation validates the complete manifest in one transaction. Modules are declarative data, not downloaded code.
- **Automations:** Configure create, update or daily triggers and a condition. Actions can set a property, tag a record or create a linked task. `{{title}}` interpolates the record title. Automated tasks do not recursively trigger rules. Recurrence creates the next task on completion.
- **Portable data:** Settings → Import & export handles Markdown, ZIP vaults, CSV, vCard, iCalendar and Notion Markdown exports. A Lifebase ZIP includes typed JSON, attachments, Markdown with frontmatter, CSV and an HTML reading copy. Restoring a Lifebase snapshot replaces objects, records, settings, rules and views and starts fresh revision history. API keys remain server-local. Other imports merge into the workspace. Uploads allow 20 MiB per attachment and 60 MiB per request. ZIP expansion is limited to 128 MiB and 10,000 entries. Use operational backups for large workspaces and revision history.

## AI and integrations

Search works offline. A versioned queue indexes changed records and overlapping text chunks in PostgreSQL. The bundled quantized `all-MiniLM-L6-v2` model produces 384-dimensional vectors locally. Its Apache-2.0 notices are in `node_modules/@ryanstark24/sfgraph-models/THIRD_PARTY_LICENSES`. Search combines substring matches, Postgres full text, trigram similarity and cosine distance. With no chat model, Ask AI retrieves excerpts and extracts checklist or `Todo:` lines. Generated answers and natural-language schema/view suggestions require a chat endpoint.

### Choosing models

**Settings → AI & search** configures embeddings and chat independently. For example, keep embeddings offline and use OpenRouter for chat, or use two different providers.

1. Choose **OpenRouter** under Embeddings or Chat. **Browse** searches the live, purpose-specific [embedding](https://openrouter.ai/api/v1/embeddings/models) or [chat](https://openrouter.ai/api/v1/models) catalog. You can also paste a model ID, e.g. `openai/text-embedding-3-small`.
2. Enter an [OpenRouter key](https://openrouter.ai/settings/keys) or set `OPENROUTER_API_KEY` on the server. To use a saved key for both purposes, save one first, then select **Use the saved … key** in the other. This copies the key; rotating one copy leaves the other unchanged.
3. Leave **Dimensions** empty for the model’s native size (1–16,000). Specify a smaller size only if the model supports the `dimensions` parameter. **Test connection** sends synthetic text and reports the returned size or verifies a JSON chat answer.
4. Save to activate. Saving also tests the remote model; a failed check leaves the current model active. Provider calls can incur charges. Embedding providers receive indexed page text and semantic queries. Chat providers receive the question, instructions, schemas and relevant pages when you ask. Changing embedding provider, endpoint, model or size queues a rebuild. Text search remains available and semantic results include only compatible, current vectors. Chat changes do not rebuild the index.

**OpenAI**, **Ollama** and **OpenAI-compatible** use the official OpenAI TypeScript SDK, as does OpenRouter inference. Supply a versioned base URL for custom services, not a full `/embeddings` or `/chat/completions` path. **Load models** uses `/models` where available; some services return all model types. For Ollama on the Docker host use `http://host.docker.internal:11434/v1` and an installed model. The bundled model uses a 384-dimensional HNSW index; other dimensions use exact cosine search.

Studio settings override the environment per purpose. **Use server defaults** deletes that override and its stored credential. **Built-in · offline** and **Off** explicitly disable external embeddings and chat respectively. Saved keys are encrypted in PostgreSQL and excluded from portable exports. Back up `.lifebase/secrets/ai.key` (Compose `secrets` volume) separately from database backups, or re-enter provider keys after moving hosts. Server environment keys remain outside PostgreSQL.

Provider settings apply to the workspace. The embedding worker indexes **all** its pages, including private pages; interactive search and chat only retrieve pages visible to the caller. Environment-based model settings and credentials apply to the original workspace. Other workspaces start with local embeddings and chat off.

Workspace owners and admins can use `GET /api/v1/ai/providers`, `POST /api/v1/ai/providers/models`, `POST /api/v1/ai/providers/test`, `PUT /api/v1/ai/providers`, and `DELETE /api/v1/ai/providers/{purpose}`. For example, with a server key, test `{"purpose":"embedding","provider":"openrouter","model":"openai/text-embedding-3-small"}`. Omit `apiKey` to retain a saved key for the same purpose, provider and endpoint. Read responses report `keySource`, never the key.

### Optional server settings

| Variable | Use |
| --- | --- |
| `LIFEBASE_CHAT_URL`, `LIFEBASE_CHAT_MODEL`, `LIFEBASE_CHAT_KEY` | OpenAI-compatible base URL including `/v1`, model with JSON response support, and optional key. Ollama example: `http://host.docker.internal:11434/v1` with an installed `llama3.2`. Asking sends the question, instructions, schemas and matching pages to that model. |
| `LIFEBASE_CHAT_PROVIDER`, `LIFEBASE_EMBED_PROVIDER` | `local`, `openrouter`, `openai`, `ollama` or `custom`. A base URL by itself still enables a compatible endpoint. For OpenRouter set the provider to `openrouter` and use a `vendor/model` ID. |
| `OPENROUTER_API_KEY`, `OPENAI_API_KEY` | Shared credentials for the matching preset only. Setting a key alone does not enable external calls. Purpose-specific keys take precedence at their configured endpoint. |
| `LIFEBASE_EMBED_URL`, `LIFEBASE_EMBED_MODEL`, `LIFEBASE_EMBED_KEY`, `LIFEBASE_EMBED_DIMENSIONS` | Optional base URL, model ID, key and requested size. Older deployments that requested 384 dimensions should set `LIFEBASE_EMBED_DIMENSIONS=384` to keep that size. The upgrade reindexes external vectors to establish provider identity. |
| `LIFEBASE_NOTION_TOKEN` | Read pages shared with a Notion integration by ID from Import & export. |
| `LIFEBASE_CALENDAR_URL`, `LIFEBASE_CONTACTS_URL` | Inbound ICS and vCard feeds checked at startup and every 30 minutes. Matching source IDs update existing entries; missing upstream items are not deleted. Recurring ICS events import as their base event. |
| `LIFEBASE_WEBHOOK_URL`, `LIFEBASE_WEBHOOK_SECRET` | POST revision events with stable delivery IDs, retried via a transactional outbox. Optional `X-Lifebase-Signature` is the hex HMAC-SHA256 of the raw body. Deduplicate delivery IDs. |
| `LIFEBASE_ORIGIN` | Browser origin if a reverse proxy changes the `Host` header. |

## Permissions and programmable workspaces

In **Settings → Permissions**, owners and administrators can create named, versioned profiles. Start with a preset or select individual cells in **Data**, **Structure** and **Views**. Expand an object to limit readable and writable properties independently, or to set explicit denials. `$title`, `$body` (including the rich document), `$tags`, `$links`, `$parent` and `$cover` are built-in properties. An omitted field list means all properties; `[]` means none.

- **Assignments** applies profiles to members and groups. Grants combine, explicit denials win, and space, record and field restrictions narrow the result. Profiles do not grant access to private pages: the member still needs ownership or a sharing path. A space restriction checks primary space, not secondary placements. Removing the last assignment leaves access closed; use **Restore role access** to return to the standard membership role. Owners and administrators retain administrative access through their sessions.
- **Clients** sets a workspace ceiling or blocks an OAuth client. **Inspector** checks an operation against a member or custom key, optionally for a property and a record. **Audit** lists recent decisions, actors, credential IDs and request references.
- For `records.convert`, select a different **Destination object** in Inspector or pass its slug as `destination` to `POST /api/v1/permissions/inspect`. Conversion requires read, update and convert on the source, read and create on the destination, unrestricted readable and writable fields on both, and Manage access to the record. Omitting the destination returns a denied decision.
- **Service account** creates a separate integration identity with a key. Share pages with that member or one of its groups. Suspending the service stops its key. The instance owner can map identity-provider group claims to workspace groups under **OIDC groups**; managed memberships are reconciled on sign-in.
- **New object types** are excluded until explicitly granted unless you opt into future permissions. Object and property grants bind to stable IDs. Recreating a deleted property with the same key does not recover an earlier field allowlist. Field-limited searches use only projected text so hidden content cannot influence vector ranking. Attachment reads require a visible reference with `files.read` and full field visibility on its object.

**Settings → Agents & review** lets you create an agent with instructions, a profile, an optional model override and a manual, daily or weekly schedule. The agent uses the workspace chat provider and only its permitted context. Review proposals in Ask AI or the run history. Applying one sends the stored run ID, section and index; the server rechecks the grant and source visibility and applies that item at most once. Scheduled runs do not automatically publish proposals.

**Settings → Automations** supports profile limits for workspace rules. A rule can narrow the triggering identity’s access. Changing a rule’s enabled state does not expand its grant. Delegated `automations.manage` rules are personal to the installing session identity or credential and run on its create/update requests. Workspace-wide and daily rules require an administrator. Module installation requires `modules.install`, object creation permission for new types and the relevant view permissions.

### Schema review and upgrades

Use **Customize object → Submit for review** or `POST /api/v1/changes` with `{name, objects, views?, migrations?}`. Each migration specifies `{id, version, data}` for an existing record and supplies its complete proposed properties. Include the target definition and update file and relationship references separately. Reviewers can compare the current and proposed definitions in **Agents & review**. Approval rechecks the requester, baseline, dependencies and record versions in a transaction. Stale proposals need a new preview. Personal views must be installed by the originating account.

To revert a definition, load a version from **Definition history**, then save or submit it. This creates a new revision. If existing records no longer fit, include compatible record migrations. Loading an older definition does not rewind record history.

Before upgrading, create and verify an operational backup as described above. Migrations 23–26 add account recovery, DAV connections and metadata, posting guards and reminder scheduling. Existing records stay in place. Existing legacy keys keep their scopes and can be converted in **Settings → API**. For a server downgrade, restore the pre-upgrade backup into a new database and use the matching application version.

## API and agents

In **Settings → API**, choose a profile or custom permissions, interfaces, expiry and limits. Copy the secret at creation and send `Authorization: Bearer lb_…`. Each grant is bound to its issuing workspace. Current member, profile and client access are checked against the original ceiling. Reductions take effect immediately; increasing a profile alone does not upgrade an existing key. Replace permissions explicitly to expand a grant. Rotation invalidates the old secret; suspension is reversible. Studio uses HTTP-only session cookies. Manage your sessions under **Settings → Security**.

Example body for a signed-in `POST /api/v1/keys` request:

```json
{
  "label": "Note titles",
  "scope": "custom",
  "permissions": {
    "interfaces": ["rest", "mcp"],
    "policy": {
      "objects": [
        {"kind":"notes","allow":["records.read","search.read"],"readFields":["$title"]}
      ]
    }
  }
}
```

**Delegated collaboration.** Custom REST keys can use `GET /api/v1/collaboration/{id}` to read permitted discussion or sharing information for a visible page. `POST` to the same path to act on that page. For example, `{"action":"comment","body":"Ready for review","mentions":[],"assigned":null}` needs `comments.create` and comment access to the page. Reading the thread needs `comments.read` separately. Managing grants, creating guest links, moving a page and transferring ownership each require their own capability, sufficient page access and full property visibility. Restricted grants cannot share descendants. Personal reminders and workspace membership management require a session.

**MCP OAuth.** Copy the URL in **Settings → Connected apps**. An unauthenticated `POST /api/v1/mcp` challenges clients with `/.well-known/oauth-protected-resource/api/v1/mcp`. The issuer is `<LIFEBASE_URL>/api/auth`; metadata is at `/.well-known/oauth-authorization-server/api/auth`. Use a public HTTPS Client ID Metadata Document or RFC 7591 `POST /api/auth/oauth2/register`. Set `LIFEBASE_MCP_DCR=false` to require authenticated registration. The signed-in instance owner can pre-register a native client at `POST /api/auth/oauth2/create-client`, for example:

```json
{"client_name":"Desktop","application_type":"native","redirect_uris":["http://127.0.0.1:35100/callback"],"token_endpoint_auth_method":"none","grant_types":["authorization_code","refresh_token"],"response_types":["code"],"scope":"records:read search:read offline_access"}
```

Use authorization code with PKCE S256 and the full MCP URL as `resource` on authorization, exchange and refresh. Consent limits scopes and can narrow access to a primary space or specific object types. Deleting a space invalidates connections restricted to that space. Each client has one active workspace grant per account. `offline_access` enables rotating refresh tokens. Access tokens expire after ten minutes and are accepted only at MCP. Revoke tokens at `/api/auth/oauth2/revoke` or disconnect an application in Studio to remove consent and invalidate its access.

Consent requires explicit object permissions. Offline access starts unchecked. Reconsent replaces the grant binding, so neither older access tokens nor tokens obtained via an older refresh grant can use the replacement.

### Optional MCP Code Mode

Set both `COMPOSE_PROFILES=code` and `LIFEBASE_SANDBOX=/run/lifebase/code.sock` in `.env`, then run `docker compose up -d --build --wait`. The runner uses a fresh QuickJS WASM context per execution, a read-only root filesystem, no network and a private Unix socket. The API holds credentials and performs database operations. For local development, run `LIFEBASE_SANDBOX="$PWD/.lifebase/code.sock" node apps/sandbox/runner.mjs` and start the API with the same socket setting.

Grant `mcp.code` and the `code` interface; OAuth clients also require the `mcp:code` scope. Keep `mcp` enabled if the client needs classic tools too. `search` discovers permitted methods; `{"name":"records.query"}` returns the exact input schema. Example `execute` code with `records.read` on notes:

```js
async () => {
  const notes = await lifebase.records.query({ kind: 'notes', filters: [], sort: '', desc: false, limit: 10 })
  return notes.map(({ id, title }) => ({ id, title }))
}
```

Await every call. Limits per execution: 10 seconds, 64 MiB guest memory, 50 method calls, 256 KiB output, 2 MiB per host response and 8 MiB of total host responses. The API permits three concurrent executions per credential. Failed calls, cancellation and grant changes roll back the execution. Use `changes.stage` for approval: the reviewer applies frozen input, never generated JavaScript.

### API reference

- **Scalar:** Sign in to Studio, then open [the local API reference](http://127.0.0.1:4310/api/docs). The UI and OpenAPI 3.1 contract at `/api/v1/openapi.json` are served locally. `pnpm api:generate` writes `openapi.json` and regenerates `packages/sdk/generated.d.ts`. `pnpm sdk:check` checks Hono route coverage, validates the document and detects client drift. `createLifebaseClient({baseUrl, token})` exposes the generated `openapi-fetch` client; `Lifebase` adds runtime validation and convenience methods.
- **Workspace selection:** `GET /api/v1/collaboration` lists the signed-in account's memberships and active tenant. Switch with `POST /api/v1/collaboration` and `{"action":"switch","tenant":"<workspace UUID>"}`. On later requests echo the workspace response's `X-Lifebase-Workspace` and `X-Lifebase-Principal` headers so a session change returns 409 instead of applying an edit in another workspace. The Studio SDK sets both automatically. Bearer keys and MCP grants remain bound to the issuing workspace.
- **Sharing:** inspect `GET /api/v1/collaboration/{id}` for effective level and grant paths. In a browser session, `POST` to the same path with `{"action":"grant","targets":["user:<principal ID>","group:<group UUID>"],"level":"comment","children":false,"expires":null}`. Revoke with `{"action":"revoke","id":"<grant UUID>"}`. A recipient with additional access paths retains the highest remaining level, capped by workspace role.
- Discover writable property types with `GET /api/v1/objects/{slug}/schema`. Page through `GET /api/v1/records?kind=tasks&limit=50` using the `next` ID as `after`. Use `POST /api/v1/query` for filtered results. Computed filtering and sorting require at most 5,000 candidate records.
- Send an `Idempotency-Key` on `POST /api/v1/records` for retry-safe creation within 24 hours. `POST /api/v1/records/bulk` accepts an array of `{id,patch}`. Send `POST /api/v1/daily` with `{"date":"2026-12-20"}` to get or create a journal entry. Preview multipart `files` at `/api/v1/import/archive?mode=preview` before choosing `merge` or `replace`.
- Errors include `error.code`, `message`, field `details` and `requestId`. Set `LIFEBASE_LOG_REQUESTS=true` for structured request timing logs. Settings → AI & search shows indexing backlog, failures and reindex controls.
- MCP: streamable HTTP `POST /api/v1/mcp`. Discovery exposes `list_objects`, `get_record`, `query_records`, `search_records` plus write/schema tools according to scope.
- Each OpenAPI operation includes `x-lifebase` capability, effect and interface metadata. `tool` and `method` identify classic MCP and Code Mode mappings where available. Administrative operations remain session-only.
- Record updates accept `version` for conflict detection. Omitted properties are preserved; `data`, `links` and `tags` each replace the supplied collection. Write Markdown with `body` to regenerate the rich document on the next edit. Studio loads an initial workspace snapshot, then checks `/api/v1/workspace/changes?since=<ETag UUID>` every five seconds while visible. This returns changed records, including trash. A `reset` requests a fresh snapshot after schema or settings changes, imports or a gap over 100 changes. The snapshot endpoint also accepts `If-None-Match`.
- Connect a mail forwarder with `POST /api/v1/email` using a write token and JSON `{ "from": "name@example.com", "subject": "Notes", "text": "...", "messageId": "unique-id" }`. Messages are deduplicated and added to Inbox.

```sh
export LIFEBASE_URL=http://127.0.0.1:4310
export LIFEBASE_TOKEN=lb_...
pnpm cli objects
pnpm cli create '{"kind":"notes","title":"Garden plan","body":"Plant basil in March."}'
pnpm cli search 'herbs'
```

`pnpm cli ask 'What am I growing?'` is available on a local owner instance without `LIFEBASE_TOKEN`. A scoped token can retrieve matching context with `search` instead.

## Checks

```sh
pnpm check
pnpm lint
pnpm exec oxfmt --check apps packages tests tools
pnpm build
pnpm test
```

The database suite runs only with a separate database whose name ends in `_integration`. Use a test database role with `CREATEDB`: the account suite creates and drops isolated databases for account and OIDC-only runs. It uses a signed loopback OIDC issuer, SMTP capture and a fixture for the CIMD network response. The browser suite edits and restores a **disposable seeded workspace**. It uses installed Google Chrome through Playwright.

```sh
docker exec lifebase-dev-pg createdb -U postgres lifebase_integration
export TEST_DATABASE_URL=postgres://postgres:lifebase-dev@127.0.0.1:55439/lifebase_integration
# For Code Mode coverage, start the local runner first and set LIFEBASE_SANDBOX to its socket.
pnpm verify
pnpm storybook
# For the full rehearsal, pull or build the baseline image first.
pnpm exec playwright install firefox webkit
PREVIOUS_IMAGE=lifebase:previous pnpm verify:release
```

`pnpm verify:release` creates disposable PostgreSQL 17, S3-compatible storage, sandbox and Studio fixtures. It includes permissions and revocation checks, local and encrypted S3 restore drills, cross-browser feedback, OTLP delivery through Alloy and image installation, upgrade and rollback checks. It requires Docker, Compose, Chrome, Firefox and WebKit. The image named by `PREVIOUS_IMAGE` is used with new volumes.

Run one fixture with `node tools/ci-suite.mjs integration` (or `passwordless`, `modules`, `dav`, `productivity`, `feedback`, `permissions`, `a11y`, `browser`, `browsers`, `cache`, `performance`) after `pnpm build`, with a loopback `TEST_DATABASE_URL` as above. Integration and productivity start their own sandbox. The cache and performance suites run a throwaway Valkey container with Docker Compose. The standalone `pnpm test:performance` uses PostgreSQL alone unless `TEST_CACHE_BENCHMARK=true`.

Run `pnpm test:backups` separately against a fresh, seeded, loopback-only test server with no login configured. Give it dedicated empty configuration, local file and backup directories, matching PostgreSQL clients and a database ending in `_backup`. Set `LIFEBASE_TEST_URL` and `TEST_DATABASE_URL` to that instance, plus `TEST_S3_ENDPOINT`, `TEST_S3_BUCKET`, `TEST_S3_ACCESS` and `TEST_S3_SECRET` for a disposable S3-compatible bucket. This drill changes backup settings, uploads files, simulates corruption, switches databases and tests rollback. Discard the fixture and bucket afterward.

`pnpm verify` runs strict TypeScript, Studio architecture checks, Oxlint, Oxfmt, SDK validation, unit and PostgreSQL tests, and the production build. `pnpm verify:release` adds Storybook interaction and image comparisons, Playwright accessibility and layout checks, browser workflows and scale checks. `pnpm test:scale` serves the production build with 10,000 synthetic records and checks list paging, table virtualization and search without accessing a database. `pnpm test:performance` creates and drops its own database on the test server, requires `CREATEDB`, and embeds 120 of 100,000 notes. `pnpm test:visual` runs the component and accessibility checks separately. Review screenshots and `axe.json` in `test-results/`. Regenerate component baselines intentionally with `UPDATE_VISUALS=1 pnpm test:components`.

The intended deployment is one instance, one database, one application process. Initial Studio load reads all records visible to the current member. Portable archives include only permitted content, not account or sharing configuration. Replacement imports require a single-member workspace. Use operational backups for whole-instance recovery and copy `.lifebase/secrets` separately. Restoring to a new database clears sessions, invitations, external app connections and public links. Native JSON snapshots preserve the rich document tree but omit file bytes.
