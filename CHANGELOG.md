# Changelog

## 0.1.0-rc.1 (unreleased)

- Self-hosted Studio and API with personal and shared workspaces, configurable object types, rich documents, attachments, revisions, local semantic search and optional remote AI providers.
- Per-object view selection, optional hierarchy and virtual folders. Personal color themes default to Forest, with custom accents and Monochrome.
- Scoped REST, SDK, classic MCP, isolated Code Mode and DAV connections. Account security includes passwordless and OIDC sign-in.
- Local and encrypted S3 backups, restore drills, staged recovery and rollback. Owner-only System health and opt-in OpenTelemetry export with example Grafana dashboards.
- Reviewable GitHub issue drafts and opt-in technical details. Container release workflow with native platform tests and signed, digest-pinned installation assets.
- Helm chart for Kubernetes with an external PostgreSQL server, ordered migrations and separate API and worker Deployments. It replaces the example manifests in `deploy/kubernetes`.

**Operator note:** the production image no longer contains package managers. Use `node --import tsx apps/api/backup.ts` in place of `pnpm backup` inside the container. See [upgrade instructions](docs/UPGRADES.md).
