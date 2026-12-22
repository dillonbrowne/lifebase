# Lifebase

**A self-hosted workspace for your notes, tasks and everything else you keep track of.** Write documents, build your own databases, share pages with people you choose, and give AI tools only the access you allow.

[Quick start](#quick-start) · [Features](#features) · [Documentation](#documentation) · [Development](#development) · [License](#license)

![Studio showing a sample Lifebase workspace](docs/images/studio.webp)

> **Release candidate:** Install from source as shown below until a signed [release](https://github.com/dillonbrowne/lifebase/releases) is available.

## Features

- **Write and organize.** Rich documents, Markdown, page links, folders and full revision history.
- **Build your own databases.** Custom objects, relations and formulas, shown as a table, list, board, calendar, gallery, timeline, graph or canvas.
- **Start with modules.** Add contacts, calendar, trips, recipes, habits, checklists and personal finance when you need them.
- **Search by meaning, offline.** A bundled local model powers semantic search. Chat is optional and works with OpenRouter, OpenAI, Ollama or a compatible service.
- **Share safely.** Pages start private. Share them with people or groups, and sign in with passkeys, email links, passwords or OIDC.
- **Connect your tools.** REST API, TypeScript SDK, CLI, MCP, CalDAV, CardDAV and an iPhone sync preview.
- **Keep your data.** Export to Markdown, CSV and JSON. Schedule backups, test them and restore into a separate copy.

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
