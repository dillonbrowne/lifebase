# Lifebase

**An AI-native second brain for your life, on your own server.** Keep your notes, tasks, people, calendar and money in one place that you and your AI agents can search by meaning. Use it yourself, give it to your agents, or share it with them.

[Why Lifebase](#why-lifebase) · [Features](#features) · [Compare](#how-it-compares) · [Quick start](#quick-start) · [Documentation](#documentation) · [Development](#development) · [License](#license)

![Studio showing a sample Lifebase workspace](docs/images/studio.webp)

> **Release candidate:** [Download Lifebase 2026.12.0-rc.4](https://github.com/dillonbrowne/lifebase/releases/tag/v2026.12.0-rc.4). Read the [known limitations](CHANGELOG.md) before deploying.

## Why Lifebase

- **It finds what you mean.** A bundled model and pgvector search by meaning inside PostgreSQL. There is no API key and no separate vector database.
- **It's memory for your agents too.** AI assistants connect over MCP to search, read and save typed, linked records.
- **For you, your agents, or both.** Work in Studio without any AI account, run it only for agents, or share the same records.
- **Everything connects.** A person links to their company, meetings, trips and the notes behind them. Every record is also a full document.
- **One account syncs your phone.** Lifebase includes its own Microsoft Exchange ActiveSync server. On iPhone, Notes, Reminders, Calendar and Contacts sync both ways with no extra app. Android support is a preview. [See how it works](#one-account-for-your-phone-with-exchange-activesync).
- **It works with other devices too.** Built-in CalDAV and CardDAV servers sync calendars, reminders and contacts with any compatible app.
- **It's a CRM for your own life.** Remember birthdays, when you last spoke and who to follow up with.
- **AI stays under your control.** Limit what each agent can read or change, approve proposals and check the audit log. Connect a chat model only if you want one.
- **You own it.** Open source, self-hosted, exportable and backed by PostgreSQL.

## Features

### AI search with pgvector

Find anything by what it means, on your own server.

| Feature | What you get |
| --- | --- |
| **Search by meaning** | A bundled model and pgvector find the right page even when no words match. It runs on your server with no API key. |
| **Hybrid ranking** | Combines meaning, full text and close spelling with tags and property filters. |
| **One database** | Vectors sit beside your records in PostgreSQL, with an HNSW index and no separate vector service. |
| **Always current** | Changes are indexed in the background. Switch models and the index rebuilds while text search keeps working. |
| **Ask AI** | Get matching excerpts locally, or connect a chat model for written answers. |
| **Photo to inventory** | Photograph an open box and review a list of what is inside before saving. Use your chat model or a separate one for photos. |
| **Your choice of model** | OpenRouter, OpenAI, Ollama or a compatible service, chosen separately for search, chat and photos. |
| **Financial privacy** | Finance records are not sent to outside AI providers unless you opt in. |

Read [how search works](docs/AI.md#how-search-works).

### Memory for AI agents

Let agents use the same second brain, or give them one of their own.

| Feature | What you get |
| --- | --- |
| **MCP server** | AI assistants can search, read, create and update records over OAuth or an API key. |
| **Structured memory** | Agents save typed, linked records instead of loose text, and can define new collections if you allow it. |
| **Access for each agent** | Limit an agent by collection, field, action, expiry and usage. |
| **Service accounts** | Give an agent its own identity, so it can work without a person signing in. |
| **Supervised agents** | Run by hand, daily or weekly with limited access. Approve each proposed change. |
| **Audit trail** | See which operations an agent ran and which calls were refused. |
| **Code Mode** | An optional sandbox with no network lets an assistant run code against permitted data. |
| **Codex for coding agents** | Serve approved coding standards by repository, language, framework and file. |

[Connect an MCP client](docs/API.md#connect-an-mcp-client) or [set permissions for an agent](docs/PERMISSIONS.md#agents).

### One account for your phone with Exchange ActiveSync

Sync the apps already on your phone with your server through a single account. Android support is a preview.

| Feature | What you get |
| --- | --- |
| **One account, four apps** | Add Lifebase as an Exchange account on iPhone and use Notes, Reminders, Calendar and Contacts. |
| **Android over Exchange (preview)** | Use the same account in an Android app that supports Exchange ActiveSync, such as Gmail or Samsung Email. Which data syncs depends on the app, and many don’t sync notes. |
| **Two-way sync** | Create, edit, complete and delete on the phone or in Studio. The other side updates on its next sync. |
| **Nothing extra to install** | Uses the Exchange support built into iOS and many Android phones. You need no Microsoft account, mailbox or mail server. |
| **Access for each app** | Set each app to off, read only, edit, or edit and move to trash. |
| **Custom sync folders (preview)** | Choose objects, fields and filters for each calendar, contact list, reminder list or notes folder. Start read-only and preview matching records. |
| **Quick setup** | Pair with a QR code, install an Apple profile, use automatic discovery or enter the details yourself. |
| **Safe edits** | An outdated phone edit is reported as a conflict instead of overwriting newer work. Retries don’t create duplicates. |
| **Revocable password** | The account has its own app password. Set an expiry, pause it or revoke it without touching your sign-in. |

It carries plain-text notes, basic contact details and single events. Add CalDAV or CardDAV for recurring events, alarms and contact photos. [Set up your iPhone](docs/apple-sync.md#one-iphone-account-exchange-activesync) or [Android phone](docs/DEVICE-SYNC.md#android).

### Personal CRM

Keep track of the people in your life and what you know about them.

| Feature | What you get |
| --- | --- |
| **Rich contacts** | Photos, multiple emails, phones and addresses, birthday, job title, company and website. |
| **Staying in touch** | Record when you last spoke and set a follow-up date. Home lists follow-ups due in the next 30 days. |
| **Connected people** | Link people to organizations, meetings, trips, projects and books they recommended. |
| **Notes on everyone** | Every person is also a full document with attachments, comments and history. |
| **Personal reminders** | Set one-time or recurring reminders on any person or record. Snooze or dismiss them. |
| **Custom relationships** | Add your own fields and named relationships with start and end dates. |
| **Contacts on your phone** | Sync over CardDAV, including photos, or import and export vCard files. |

### Phone, calendar and contact sync

Open standards for every other device, and for recurring events, alarms and contact photos.

| Feature | What you get |
| --- | --- |
| **CalDAV calendars** | Two-way events with recurrence, alarms, time zones and free/busy. |
| **CalDAV reminders** | Share tasks as reminder lists with due dates, times, priority and completion. One list can cover a single folder. |
| **CardDAV contacts** | Two-way contacts with photos, labeled numbers and addresses. |
| **IMAP Notes (preview)** | Plain-text notes over an encrypted connection, or capture only. |
| **Calendar subscriptions** | A private link to a read-only calendar that you can revoke. |
| **Calendar and contact feeds** | Pull in outside ICS and vCard feeds every 30 minutes. |
| **iPhone setup** | QR pairing, Apple profiles without passwords and automatic discovery. |
| **Android with CalDAV and CardDAV** | Use CalDAV and CardDAV through a sync app such as DAVx⁵ for calendars, tasks and contacts. |
| **Siri and Shortcuts** | Recipes to capture and dictate notes, add tasks, save web pages, upload files, search, ask, check in habits and draft expenses. |
| **Device control** | A separate password per connection. Make it read-only, set an expiry, pause, rotate or revoke it. |
| **Home Screen app** | Install Studio on your phone, with push reminders. |
| **Encrypted offline copy** | Save chosen collections in the browser under a passphrase, edit offline and sync later. |

**What each connection syncs**

| | Calendar | Reminders | Contacts | Notes |
| --- | --- | --- | --- | --- |
| **Exchange ActiveSync** | Single events | Due dates, priority and completion | Name, email, phone, job title and birthday | Plain text |
| **CalDAV** | Events, recurrence, alarms and free/busy | Tasks, due times and completion | | |
| **CardDAV** | | | Details and photos | |
| **IMAP (preview)** | | | | Plain text |
| **Subscription link** | Read-only | | | |
| **File import and export** | ICS | | VCF | Markdown |

> IMAP Notes is a preview and still needs testing on a physical iPhone.

### Notes and writing

Write first and organize later.

| Feature | What you get |
| --- | --- |
| **Quick capture** | Send a thought or task to Inbox from anywhere in Studio with a keyboard shortcut. |
| **Photos and voice memos** | Capture from your camera or record up to three minutes of audio. |
| **Barcode scanning** | Add belongings with a phone camera or USB reader, then print QR labels for your boxes. |
| **Email to Inbox** | Turn forwarded messages into notes with a mail forwarder. |
| **Daily journal** | Open or create today's entry in one step. |
| **Rich documents** | Slash commands, Markdown source, attachments, covers, nested pages and embedded views. |
| **Wiki links** | Link pages, headings and blocks, with aliases and backlinks. |
| **Knowledge graph** | Explore links, relationships and hierarchy across the workspace. |
| **Conflict handling** | Compare versions when two edits collide and keep both if you need to. |
| **History and recovery** | Autosave, local drafts, revision restore and reversible trash. |

### Databases and views

Give anything its own collection.

| Feature | What you get |
| --- | --- |
| **Custom collections** | Create your own record types, default content, page sections and layout. |
| **36 field types** | Text, dates, money, ratings, people, files, photos, locations, coordinates, checklists, ingredients, nutrition, measurements and more. |
| **Relations, formulas and rollups** | Link records, calculate values, and count, sum or average linked records. |
| **Eight layouts** | Table, list, board, calendar, gallery, timeline, graph and canvas. |
| **Saved views** | Filter, sort and group, use rolling dates, then pin or embed the result. |
| **Folders and hierarchy** | Nest records and browse folder paths in the collections you choose. |
| **Bulk editing** | Change up to 100 table rows together, with keyboard navigation. |
| **Schema history** | Preview, review and revert changes to a collection's structure. |

### Tasks, projects and automation

See what needs doing and let rules handle the routine.

| Feature | What you get |
| --- | --- |
| **Tasks** | Status, priority, due date and time, time zone and project. |
| **Repeating tasks** | Completing a daily, weekly or monthly task creates the next one. |
| **Projects and goals** | Track progress and deadlines, and connect projects to goals. |
| **Drag to plan** | Move cards between columns and reschedule on the calendar or timeline. |
| **Automation rules** | Act when a record is created or changed, or once a day. Set fields, add tags or create linked tasks. |
| **Home dashboard** | Arrange widgets for tasks, agenda, projects, goals, timeline, checklists, renewals and saved views. |
| **Themes and shortcuts** | Light and dark modes, seven accents or your own color, density and keyboard shortcuts. |

### Modules for everyday life

New workspaces start with all 14 modules enabled. In **Settings → Modules**, disable any you don’t need. Your records and saved views are kept. Upgrades preserve your existing selections.

| Module | What it does |
| --- | --- |
| **Contacts** | Photos, labeled details and follow-ups for people |
| **Calendar** | Meetings with attendees, locations and time zones |
| **Personal finance** | Accounts, credit cards, transactions, transfers and budgets |
| **Trips** | Itineraries, reservations, packing lists and local arrival times |
| **Recipes** | Scaled ingredients, step timers, meal plans and shopping lists |
| **Macro tracking** | [Log ingredients](docs/modules.md#track-macros) manually or review photo estimates. See calories, protein, carbs and fat per meal and day. |
| **Habits** | Weekly targets, daily check-ins and measurements |
| **Checklists** | Reusable templates with a fresh copy for each run |
| **Subscriptions** | Prices and renewal dates |
| **Home inventory** | Barcode scanning, what is inside each box, QR labels, receipts and warranties |
| **Vehicles** | Make, year and mileage |
| **Books** | Reading status, ratings and who recommended them |
| **Homelab** | Hosts, services, domains and renewals |
| **Codex** | Coding standards, snippets and decisions your AI tools can look up |

[Build a collection from reusable features](docs/modules.md#build-a-collection-from-reusable-features) in Studio. For example, reuse the cooking timer in a vehicle inspection, or duplicate an entire module without copying its records. You can also [build your own module](docs/STUDIO.md#modules) with JSON or TypeScript.

### Sharing and sign-in

Private until you decide otherwise.

| Feature | What you get |
| --- | --- |
| **Workspaces** | A personal workspace for each account, plus shared ones for family or a team. |
| **Page sharing** | Give people or groups view, comment, edit or manage access. |
| **Guests and public links** | Invite guests to single pages or create read-only links that expire. |
| **Spaces** | Pages can inherit access from a space or a parent page. |
| **Comments and assignments** | Discuss a page, mention people and assign follow-ups. |
| **Cross-workspace sharing** | Share a page into another workspace, read-only by default. |
| **Passkeys and email links** | Sign in without a password. Passwords are optional. |
| **Single sign-on** | OpenID Connect with Authentik, Keycloak, Authelia, Pocket ID, Zitadel, Entra, Google and others. |
| **Cloudflare Access** | Optionally require an Access login before Studio opens. MCP apps, phone sync and API keys keep their own sign-in (after RC4). |
| **Recovery codes** | Eight single-use codes for when you lose a passkey. |

### Permissions and audit

Give each person and tool only what it needs.

| Feature | What you get |
| --- | --- |
| **Permission profiles** | Reusable, versioned rules for members, groups, keys and agents. |
| **Field-level access** | Choose which fields can be read or changed, with explicit denials. |
| **Service accounts** | Separate identities for integrations. |
| **Access inspector** | Check what a member or key can do, down to a record and field. |
| **Audit log** | Review recent decisions, who made them and with which credential. |
| **Live revocation** | Reduced or revoked access applies to the next request. |
| **Agent rollback** | Automatic snapshots before an agent makes changes. Preview and undo only its work, or go back to an earlier point (after RC4). |

### Import, export and backup

Bring your data in and take it with you.

| Feature | What you get |
| --- | --- |
| **Import** | Notion exports, Obsidian vaults, Markdown, CSV, vCard, iCalendar and single pages from the Notion API. |
| **Export** | One ZIP with Markdown, CSV, JSON, attachments and a readable HTML copy. |
| **Attachment storage** | Keep files in PostgreSQL or S3-compatible storage. Identical files are stored once. |
| **Scheduled backups** | Automatic snapshots with daily, weekly and monthly retention. |
| **Encrypted S3 copies** | Off-site backups encrypted with your own recovery key. |
| **Restore drills** | Prove a backup works by restoring it to a temporary database. |
| **Safe recovery** | Restore into a separate copy, switch to it and roll back if needed. |

### Developer tools

Build on the same API that Studio uses.

| Feature | What you get |
| --- | --- |
| **REST API** | Every operation Studio uses, with an OpenAPI 3.1 contract and a built-in reference. |
| **TypeScript SDK and CLI** | Typed client, runtime validation and a command-line tool. |
| **Scoped API keys** | Limit a key by collection, field, interface, expiry and usage. |
| **Webhooks** | Signed change events with automatic retries. |
| **Module SDK** | Define your own modules in JSON or TypeScript. |

### Hosting and operations

Start on one machine and grow when you need to.

| Feature | What you get |
| --- | --- |
| **Docker Compose** | Run the app and database on one machine. |
| **Kubernetes** | A Helm chart with ordered migrations and separate API and worker deployments. |
| **Replicas** | One to five API replicas with independent workers and no sticky sessions. |
| **PostgreSQL core** | Records, search, permissions and the job queue live in one database. |
| **Optional cache** | In-memory or Valkey caching. Everything works without it. |
| **System health** | See backups, indexing, jobs, database and API latency in Studio. |
| **OpenTelemetry** | Optional metrics, traces and logs with nine Grafana dashboards. |

## How it compares

| | Lifebase | Notion | Obsidian | Baserow | Khoj | Mem0 |
| --- | --- | --- | --- | --- | --- | --- |
| **Made for** | Your whole life in one place | Team documents and projects | Personal notes in files | Database tools and apps | Questions across files and the web | Memory inside AI apps |
| **Hosting** | Your server | Notion’s cloud | Your devices | Cloud or self-hosted | Your server | Mem0’s cloud or your server |
| **Open source** | Yes, AGPL-3.0 | No | No | Yes, MIT, with paid features | Yes, AGPL-3.0 | Yes, Apache-2.0, with a commercial platform |
| **Primary record** | A document with typed fields and relations | A page with blocks and properties | A Markdown file with properties | A row with typed fields | An indexed file or page | A short memory extracted from text |
| **Organizing work** | Eight layouts, including board, calendar, timeline, graph and canvas | Database views including board, calendar and timeline | Bases over note properties, plus graph view | Grid, gallery, forms, Kanban and calendar | Not its purpose | Not its purpose |
| **Personal CRM** | Built in | Build it yourself | Build it or use plugins | Build it yourself | Not its purpose | Not its purpose |
| **Barcode scanning** | Built in, by camera or USB reader | Third-party tools | Community plugin, from images | Not built in | Not its purpose | Not its purpose |
| **Calendar and contacts on your phone** | Built-in CalDAV and CardDAV servers | Separate calendar app or third-party tools | Community plugins | Not built in | No | No |
| **Exchange ActiveSync server** | Built in | No | No | No | No | No |
| **Search by meaning on your server** | Built in, no API key | No | Community plugins | Not built in | Built in, runs locally by default | Self-hosted. Uses OpenAI by default |
| **Field-level permissions** | Yes | Business and Enterprise plans | No | Edit limits on Advanced and Enterprise plans | Not listed | Not listed |
| **Across devices** | Browser, installable web app and phone sync | Web, desktop and mobile apps with offline pages | Local apps with optional sync | Browser | Browser, Obsidian and Emacs | API, libraries and a web dashboard |
| **Moving data out** | Markdown, CSV, JSON, HTML and attachments in a ZIP | HTML, Markdown and CSV | Copy the folder | Table and view exports including CSV | Your original files stay in place | API, or structured export on its platform |

**Another tool may suit you better:**
- **Notion** if you want a polished hosted service with native apps and no server to run.
- **Obsidian** if you want your notes to be plain files that work fully offline.
- **Baserow** if you want to build forms and apps around relational tables.
- **Khoj** if you want an AI assistant that researches your files and the web. It is now in maintenance mode.
- **Mem0** if you are a developer adding memory to your own AI product.

Lifebase asks more of you: you run the server, keep it updated and look after backups. It's also a release candidate and has no native mobile app. Comparison last checked in December 2026.

See what you can do with it: [sync an iPhone](https://www.lifebase.dev/use-cases/iphone-sync/), [give AI agents a memory](https://www.lifebase.dev/use-cases/ai-memory/), [keep a personal CRM](https://www.lifebase.dev/use-cases/personal-crm/), [track your belongings](https://www.lifebase.dev/use-cases/home-inventory/), [replace several apps with one](https://www.lifebase.dev/use-cases/all-in-one/) or [build your own modules](https://www.lifebase.dev/use-cases/build-your-own/).

Read more about using Lifebase as an alternative to [Notion](https://www.lifebase.dev/alternatives/notion/), [Obsidian](https://www.lifebase.dev/alternatives/obsidian/), [Airtable](https://www.lifebase.dev/alternatives/airtable/), [Monica](https://www.lifebase.dev/alternatives/monica/), [Anytype](https://www.lifebase.dev/alternatives/anytype/), [Baserow](https://www.lifebase.dev/alternatives/baserow/), [Khoj](https://www.lifebase.dev/alternatives/khoj/), [Mem0](https://www.lifebase.dev/alternatives/mem0/), [AppFlowy](https://www.lifebase.dev/alternatives/appflowy/), [Capacities](https://www.lifebase.dev/alternatives/capacities/), [Dex](https://www.lifebase.dev/alternatives/dex/), [AFFiNE](https://www.lifebase.dev/alternatives/affine/), [Memos](https://www.lifebase.dev/alternatives/memos/), [Plane](https://www.lifebase.dev/alternatives/plane/), [Joplin](https://www.lifebase.dev/alternatives/joplin/), [SiYuan](https://www.lifebase.dev/alternatives/siyuan/), [Logseq](https://www.lifebase.dev/alternatives/logseq/), [Outline](https://www.lifebase.dev/alternatives/outline/), [Trilium](https://www.lifebase.dev/alternatives/trilium/) or [Nextcloud](https://www.lifebase.dev/alternatives/nextcloud/), including when to stay with each.

## Quick start

[Download the RC4 release files](https://github.com/dillonbrowne/lifebase/releases/tag/v2026.12.0-rc.4), then [verify and install the signed Compose bundle](docs/UPGRADES.md#install-a-published-release). The bundle includes PostgreSQL 17 and needs Docker Compose v2 on Linux amd64 or arm64, including Docker Desktop. Reserve disk space for your attachments, snapshots and a second database during recovery. Kubernetes operators need [Helm and an external PostgreSQL server](deploy/helm/lifebase/README.md).

Already running RC1, RC2 or RC3? [Upgrade with Compose](docs/UPGRADES.md#upgrade-an-installation) or [use the signed RC4 Helm chart](deploy/helm/lifebase/README.md#upgrade). Take a recovery point first. Keep your database, volumes, public URL and secrets. After all APIs and workers are on RC4, you can install **Macro tracking** in **Settings → Modules**.

### Build from source

The guides on `main` describe the current source build. For a published version, use the guides in its release download.

To build a development checkout, use Git and a recent version of Docker with Compose and BuildKit.

**1. Get the source and create your settings file.**

```sh
git clone https://github.com/dillonbrowne/lifebase.git
cd lifebase
cp -n .env.example .env
chmod 600 .env
```

**2. Edit `.env`.**

| Setting | Value |
| --- | --- |
| `LIFEBASE_PASSWORD` | A private password for first-time setup |
| `POSTGRES_PASSWORD` | A different, URL-safe database password |
| `TZ` | Your timezone |
| `LIFEBASE_URL` | The exact external address, if you use a proxy or custom hostname |
| `LIFEBASE_SAMPLE` | `true` to start with an example workspace; only applies on first start |

**3. Start Lifebase.**

```sh
docker compose up -d --build --wait
```

**4. Open <http://127.0.0.1:4310>** and choose **Set up owner account**. Enter the `LIFEBASE_PASSWORD` you chose, then create your account.

`docker compose down` stops Lifebase and keeps your data. Before you rely on it, [set up backups](docs/BACKUPS.md) and keep a separate copy of `.env`.

### Other ways to run it

- **Kubernetes:** follow the [Helm installation guide](deploy/helm/lifebase/README.md). You need your own PostgreSQL 17 server, such as a managed service.
- **Several replicas with Compose:** follow the [cluster guide](docs/CLUSTER.md).
- **Other versions:** choose an exact tag from [GitHub Releases](https://github.com/dillonbrowne/lifebase/releases) and use that version’s installation and upgrade guide.

## Documentation

| Use Lifebase | |
| --- | --- |
| [Your first project](docs/first-project.md) | Create a project, capture tasks and process your Inbox |
| [Import and organize](docs/organize.md) | Saved views, dashboards, automations and recovery |
| [Personal modules](docs/modules.md) | Enable, disable and customize collections |
| [Home inventory](docs/INVENTORY.md) | Scan barcodes, fill boxes from photos and print labels |
| [Share a page](docs/sharing.md) | Invite collaborators and check access |
| [Using Studio](docs/STUDIO.md) | Capture, writing, views, modules, automations, import and export |
| [Accounts and sharing](docs/ACCOUNTS.md) | Owner setup, invitations, page sharing, passkeys and single sign-on |
| [AI and search](docs/AI.md) | Choosing models and what each provider can see |
| [iPhone sync](docs/apple-sync.md) | One-account Exchange sync, CalDAV, Shortcuts and Home Screen setup |
| [Calendar and contact sync](docs/DEVICE-SYNC.md) | CalDAV, CardDAV and calendar subscription links |

| Run a server | |
| --- | --- |
| [Configuration](docs/CONFIGURATION.md) | Docker, caching and optional server settings |
| [Cloudflare Access](docs/CLOUDFLARE-ACCESS.md) | Publish through a tunnel and require a login first |
| [Roll back changes](docs/ROLLBACK.md) | Undo what an agent changed, or go back to an earlier point |
| [Backups and recovery](docs/BACKUPS.md) | Storage, schedules, encrypted S3 copies and restores |
| [Install and upgrade](docs/UPGRADES.md) | Published images, upgrades and rollback |
| [Replicas](docs/CLUSTER.md) | Separate API and worker processes |
| [Monitoring](docs/OBSERVABILITY.md) | System health and OpenTelemetry |

| Build on it | |
| --- | --- |
| [API, CLI and MCP](docs/API.md) | Keys, OAuth, Code Mode and examples |
| [Standalone client kit](packages/sdk/README.md) | TypeScript SDK, contracts and CLI |
| [Permissions and agents](docs/PERMISSIONS.md) | Access profiles, service accounts, agents and schema review |
| [Development](docs/DEVELOPMENT.md) | Local setup and the full test suite |
| [Release runbook](docs/RELEASE.md) | How maintainers publish a version |

## How it works

Studio is a React app. Lifebase runs the same image and PostgreSQL-backed runtime at every size. The default `all` role runs migrations, the Hono API, MCP tools and background jobs in one process. You can split API and worker roles without moving data. PostgreSQL with pgvector stores accounts, documents, revisions, attachments, search vectors and the job queue. S3-compatible attachment storage and Valkey caching are optional.

## Development

Use Node 26 LTS, pnpm 10.33 and Docker.

```sh
docker run --name lifebase-dev-pg -d -p 127.0.0.1:55439:5432 \
  -e POSTGRES_DB=lifebase -e POSTGRES_PASSWORD=lifebase-dev pgvector/pgvector:pg17
pnpm install --frozen-lockfile
pnpm dev
```

Open <http://127.0.0.1:5173>. See the [development guide](docs/DEVELOPMENT.md) for tests and account setup, and read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## Help

- **Questions and bugs:** see [support](SUPPORT.md), or use **Help & feedback** in Studio.
- **Security issues:** [report them privately](SECURITY.md).
- **What changed:** see the [changelog](CHANGELOG.md).

## License

Lifebase is open source under [AGPL-3.0-only](LICENSE), including the SDKs, CLI and Helm chart. You can use, modify, share and host it, including commercially. If people use your modified version over a network, prominently offer them its complete corresponding source at no charge. Set `LIFEBASE_SOURCE_URL` to the exact source for your build and verify **Help & feedback → Source code**. Third-party components are listed in [NOTICE](NOTICE).
