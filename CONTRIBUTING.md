# Contributing to Lifebase

Start with a reproducible issue or a short proposal for the behavior you want to change. Use synthetic data. Report security issues through [SECURITY.md](SECURITY.md). The whole project uses [AGPL-3.0-only](LICENSE); third-party components keep the licenses described in [NOTICE](NOTICE).

Link at least one existing Lifebase issue in your pull request description. Use `Closes #123` or `Fixes #123` to close it on merge, or `Refs #123` to keep it open. For multiple issues, write `Closes #123, fixes #456`. Links to other PRs don’t count. The **Linked issue** check runs again when you edit the description. It applies to maintainers too; only Dependabot is exempt.

## Contribution agreement 1.0

Read this before submitting a pull request. You retain copyright in your original contributions. By checking the agreement box and submitting your contribution, you confirm that you have the authority to grant the following rights, including any required employer authorization:

- You grant Dillon Browne a perpetual, worldwide, irrevocable, nonexclusive, transferable, sublicensable, royalty-free license to use, reproduce, modify, create derivative works of, publicly display, perform, distribute and otherwise commercialize your contribution under any terms, including proprietary licensing and operation of a hosted service.
- You grant Dillon Browne a worldwide, perpetual, royalty-free, sublicensable patent license to make, use, sell, offer for sale and import the contribution, covering claims you can license necessarily infringed by the contribution alone or in combination with Lifebase as submitted.
- You also license your contribution to recipients under AGPL-3.0-only. Identify any third-party material, its source and its terms in the pull request. Do not submit material you lack permission to include.

This agreement covers your intentional contributions to Lifebase, not your other projects or private data. If you cannot agree, please discuss the issue without submitting code.

## Development

For the Astro site, canonical Markdown sources and browser checks, see [Website and docs](docs/SITE.md).

Install Node 26 LTS, pnpm 10.33, Docker Compose and Chrome. Follow the local database setup in the [development guide](docs/DEVELOPMENT.md), then run `pnpm install --frozen-lockfile` and `pnpm dev`. Studio runs at `http://127.0.0.1:5173`; `/api/docs` on the API server serves the generated Scalar reference.

- Define data contracts in `packages/contracts`. Add API operations in `apps/api`, classify them explicitly in `packages/operations/registry.ts` and update `packages/sdk`. Run `pnpm sdk:generate` and check in the declarations. Studio calls the SDK and uses controls from `packages/ui`.
- Run `pnpm client:check` after changing the client, contracts, module SDK or CLI. The [standalone kit](packages/sdk/README.md) must work without application imports. Keep shared site and Studio text processing in `packages/content` and the built-in inventory in `packages/core/catalog.ts`.
- `pnpm test:unit` discovers new `tests/*.test.ts` files automatically. Database suites (`api` and `sessions`) run separately via `tools/integration.mjs`. Register any new database suite there and exclude it from the unit command.
- Enforce permissions at the data boundary. Test both denial and immediate revocation, including restricted fields, hidden parents, classic MCP, Code Mode and sync where applicable. A UI visibility check is not authorization.
- Make migrations additive and safe to retry. Preserve records, revisions, attachments, user-defined schema, custom views and grants. Include a fixture that proves the previous configuration still works.
- Use typed operational events with bounded labels. Keep user input, URLs, secrets, database statements and identifiers out of logs and metrics. Extend the privacy probe for new telemetry paths.

Run `pnpm check`, `pnpm lint`, `pnpm format:check`, `pnpm sdk:check`, `pnpm test:unit` and `pnpm build`. For database changes run `node tools/ci-suite.mjs integration` with a disposable loopback `TEST_DATABASE_URL` ending in `_integration`. For UI changes include the affected browser and accessibility suites. Use `pnpm test:telemetry` for collector changes. See [release verification](docs/RELEASE.md) for the full rehearsal.

Use a focused branch and conventional commits (`feat:`, `fix:`, `docs:`, `chore:`; `!` for a breaking change). Explain deployment impact and include test evidence in the pull request. Review visual baseline changes rather than automatically accepting them.
