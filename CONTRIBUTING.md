# Contributing to Lifebase

Start with a reproducible issue or a short proposal for the behavior you want to change. Use synthetic data. Report security issues through [SECURITY.md](SECURITY.md). Submit only work you have the right to contribute under the license of the affected component: [AGPL-3.0-only](LICENSE) for the application and [Apache-2.0](LICENSE-APACHE) for the SDKs, shared contracts, OpenAPI output and standalone CLI. See [NOTICE](NOTICE) for exact paths.

## Development

Install Node 26 LTS, pnpm 10.33, Docker Compose and Chrome. Follow the local database setup in [README.md](README.md), then run `pnpm install --frozen-lockfile` and `pnpm dev`. Studio runs at `http://127.0.0.1:5173`; `/api/docs` on the API server serves the generated Scalar reference.

- Define data contracts in `packages/contracts`. Add API operations in `apps/api`, classify them explicitly in `packages/operations/registry.ts` and update `packages/sdk`. Run `pnpm sdk:generate` and check in the declarations. Studio calls the SDK and uses controls from `packages/ui`.
- Enforce permissions at the data boundary. Test both denial and immediate revocation, including restricted fields, hidden parents, classic MCP, Code Mode and sync where applicable. A UI visibility check is not authorization.
- Make migrations additive and safe to retry. Preserve records, revisions, attachments, user-defined schema, custom views and grants. Include a fixture that proves the previous configuration still works.
- Use typed operational events with bounded labels. Keep user input, URLs, secrets, database statements and identifiers out of logs and metrics. Extend the privacy probe for new telemetry paths.

Run `pnpm check`, `pnpm lint`, `pnpm format:check`, `pnpm sdk:check`, `pnpm test:unit` and `pnpm build`. For database changes run `node tools/ci-suite.mjs integration` with a disposable loopback `TEST_DATABASE_URL` ending in `_integration`. For UI changes include the affected browser and accessibility suites. Use `pnpm test:telemetry` for collector changes. See [release verification](docs/RELEASE.md) for the full rehearsal.

Use a focused branch and conventional commits (`feat:`, `fix:`, `docs:`, `chore:`; `!` for a breaking change). Explain deployment impact and include test evidence in the pull request. Review visual baseline changes rather than automatically accepting them.
