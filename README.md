# Lifebase

**Your notes, tasks, people, calendar and money in one private workspace you host yourself.** Lifebase combines a document editor like Notion, linked notes like Obsidian and a personal CRM, then syncs with the calendar, reminder and contact apps on your phone.

[Why Lifebase](#why-lifebase) · [Features](#features) · [Compare](#how-it-compares) · [Quick start](#quick-start) · [Documentation](#documentation) · [Development](#development) · [License](#license)

![Studio showing a sample Lifebase workspace](docs/images/studio.webp)

> **Release candidate:** Install from source as shown below until a signed [release](https://github.com/dillonbrowne/lifebase/releases) is available.

## Why Lifebase

- **Everything connects.** A person links to their company, meetings, trips and the notes behind them. Every record is also a full document.
- **It works with the apps you already use.** Built-in CalDAV and CardDAV servers sync calendars, reminders and contacts. A Microsoft Exchange ActiveSync preview puts notes, reminders, calendar and contacts on an iPhone through one account.
- **It's a CRM for your own life.** Remember birthdays, when you last spoke and who to follow up with, without sales pipelines or per-seat pricing.
- **AI stays under your control.** Semantic search runs on your server with no API key. Connect a chat model only if you want one, and limit what each AI tool can read or change.
- **You own it.** Open source, self-hosted, exportable and backed by PostgreSQL.

## Features

### Personal CRM

- **Rich contacts:** photos, several emails, phones and addresses, birthday, job title, company and website.
- **Stay in touch:** record when you last spoke, set follow-up dates and see what's due in the next 30 days on Home.
- **Full context:** link people to organizations, meetings, trips and projects, and keep notes on every person.
- **On your phone:** sync contacts over CardDAV, or import and export vCard files.
- **Make it yours:** add your own fields, relationships and views, such as a board of people by how you know them.

### Calendar, contacts and phone sync

| Connection | What syncs |
| --- | --- |
| **CalDAV** | Calendars with recurring events, alarms and free/busy, plus tasks as reminder lists |
| **CardDAV** | Contacts, including photos |
| **Exchange ActiveSync** (preview) | Notes, reminders, calendar and contacts through one iPhone account |
| **IMAP Notes** (preview) | Plain-text notes |
| **Subscription links** | A read-only calendar anyone with the link can follow |
| **Siri and Shortcuts** | Ready-made recipes to capture notes, add tasks, dictate, save web pages, search and check in habits |

Each device gets its own password that you can limit, pause or revoke. Pair an iPhone with a QR code. Add Studio to your Home Screen for push reminders and encrypted offline copies of the collections you choose.

> The Exchange and IMAP previews still need testing on physical iPhones. Exchange sync has no email, recurring events or device management; use CalDAV for recurring events and alarms.

### Notes and documents

- **Write your way:** a rich editor with slash commands, Markdown source, attachments and covers.
- **Link your thinking:** `[[wiki links]]`, backlinks, links to headings and blocks, named relationships and a graph of everything.
- **Capture fast:** a keyboard shortcut, Inbox, daily journal, camera, voice memos and incoming mail through a forwarder.
- **Never lose work:** autosave, local drafts, conflict comparison, full revision history and reversible trash.

### Databases, tasks and projects

- **Eight layouts:** table, list, board, calendar, gallery, timeline, graph and canvas.
- **Build any collection:** 35 field types, including relations, formulas, rollups, money, locations, photos and checklists.
- **Plan work:** projects, goals, repeating tasks, priorities and drag-to-reschedule.
- **Automate:** set fields, add tags or create linked tasks when a record is created or changed, or once a day.
- **Personalize:** arrange Home widgets, pin saved views, and choose colors, themes and shortcuts.

### Modules for everyday life

Turn on what you need. Everything links together.

| Module | What it does |
| --- | --- |
| **Contacts** | Photos, labeled details and follow-ups for people |
| **Calendar** | Meetings with attendees, locations and time zones |
| **Personal finance** | Accounts, credit cards, transactions, transfers and budgets |
| **Trips** | Itineraries, reservations, packing lists and local arrival times |
| **Recipes** | Scaled ingredients, step timers, meal plans and shopping lists |
| **Habits** | Weekly targets, daily check-ins and measurements |
| **Checklists** | Reusable templates with a fresh copy for each run |
| **Subscriptions** | Prices and renewal dates |
| **Home inventory** | Belongings, receipts, serial numbers and warranties |
| **Vehicles** | Make, year and mileage |
| **Books** | Reading status, ratings and who recommended them |
| **Homelab** | Hosts, services, domains and renewals |
| **Codex** | Coding standards, snippets and decisions your AI tools can look up |

You can also [build your own module](docs/STUDIO.md#modules) with JSON or TypeScript.

### AI and search

- **Private search by meaning:** a bundled model combines semantic and full-text search, with no outside service.
- **Ask your workspace:** connect Ollama, OpenAI, OpenRouter or a compatible service for written answers.
- **Agents you supervise:** run them by hand, daily or weekly, then approve each proposed change.
- **MCP server:** connect AI assistants with OAuth and per-collection, per-field permissions. An optional sandbox lets them run code against your data.
- **Finance stays out:** financial records are kept from external AI providers unless you opt in.

### Sharing and security

- **Private by default:** share a page with people, groups or guests, or with an expiring public link.
- **Work together:** shared workspaces, comments, mentions and assignments.
- **Sign in safely:** passkeys, email links, recovery codes and single sign-on through OIDC providers such as Authentik, Keycloak, Google and Entra.
- **Fine-grained control:** permission profiles down to individual fields, an access inspector and an audit log.

### Your data and your server

- **Bring it in:** Notion exports, Obsidian vaults, Markdown, CSV, vCard and iCalendar.
- **Take it out:** a ZIP with Markdown, CSV, JSON, attachments and a readable HTML copy.
- **Back it up:** scheduled snapshots, encrypted S3 copies, test restores and rollback.
- **Run it anywhere:** Docker Compose or Kubernetes with Helm, from one app server to five API replicas.
- **Watch it:** built-in system health, OpenTelemetry and Grafana dashboards.
- **Build on it:** a documented REST API, TypeScript SDK, CLI and webhooks.

## How it compares

| | Lifebase | Notion | Obsidian | Salesforce |
| --- | --- | --- | --- | --- |
| **Made for** | Your whole life in one place | Team docs and projects | Personal notes in files | Company sales teams |
| **Where it runs** | Your server | Notion's cloud | Your devices | Salesforce's cloud |
| **Open source** | Yes, AGPL-3.0 | No | No | No |
| **Personal CRM** | Built in | Build it yourself | Build it or use plugins | Built for business sales |
| **Phone calendar and contacts** | Built-in CalDAV and CardDAV servers | Separate calendar app or third-party tools | Community plugins | Business email and calendar integrations |
| **Exchange ActiveSync server** | Preview | No | No | No |
| **AI search on your own server** | Built in | No | Community plugins | No |
| **Field-level permissions** | Yes | Business and Enterprise plans | No | Yes |

**Another tool may suit you better:**
- **Notion** if you want a polished hosted service with native apps and no server to run.
- **Obsidian** if you want your notes to be plain files that work fully offline.
- **Salesforce** if you run a sales team and need pipelines, forecasting and email tracking.

Lifebase asks more of you: you run the server, keep it updated and look after backups. It's also a release candidate and has no native mobile app. Comparison last checked in December 2026.

## Quick start

You need Git and a recent version of Docker with Compose and BuildKit.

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

- **Kubernetes:** use the [Helm chart](deploy/helm/lifebase/README.md) with your own PostgreSQL server.
- **Several replicas with Compose:** follow the [cluster guide](docs/CLUSTER.md).
- **Published image:** follow the [installation and upgrade guide](docs/UPGRADES.md) once a release is available.

## Documentation

| Use Lifebase | |
| --- | --- |
| [Your first project](docs/first-project.md) | Create a project, capture tasks and process your Inbox |
| [Import and organize](docs/organize.md) | Saved views, dashboards, automations and recovery |
| [Personal modules](docs/modules.md) | Install and customize collections |
| [Share a page](docs/sharing.md) | Invite collaborators and check access |
| [Using Studio](docs/STUDIO.md) | Capture, writing, views, modules, automations, import and export |
| [Accounts and sharing](docs/ACCOUNTS.md) | Owner setup, invitations, page sharing, passkeys and single sign-on |
| [AI and search](docs/AI.md) | Choosing models and what each provider can see |
| [iPhone sync](docs/apple-sync.md) | Exchange preview, Shortcuts and Home Screen setup |
| [Calendar and contact sync](docs/DEVICE-SYNC.md) | CalDAV, CardDAV and calendar subscription links |

| Run a server | |
| --- | --- |
| [Configuration](docs/CONFIGURATION.md) | Docker, caching and optional server settings |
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

Studio is a React app. By default, the Hono API, MCP tools, scheduled work and local embedding model run in one Node process. PostgreSQL with pgvector stores accounts, documents, revisions, search vectors and the job queue. Attachments can live on disk, in PostgreSQL or in S3-compatible storage.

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
