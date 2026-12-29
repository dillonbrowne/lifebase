# Development

See [contributing](../CONTRIBUTING.md) for the contribution agreement and conventions.

## Run locally

Use Node 26 LTS and pnpm 10.33. From the root, point `DATABASE_URL` at a database with the `vector` and `pg_trgm` extensions available, or use this disposable local setup:

```sh
docker run --name lifebase-dev-pg -d -p 127.0.0.1:55439:5432 \
  -e POSTGRES_DB=lifebase -e POSTGRES_PASSWORD=lifebase-dev pgvector/pgvector:pg17
pnpm install --frozen-lockfile
pnpm dev
```

Vite serves Studio at http://localhost:5173, proxying the API on port 4310. Without `LIFEBASE_PASSWORD`, the API only listens on loopback. Local requests have implicit owner access only on an unclaimed installation with no `LIFEBASE_URL` and password login enabled. For account development through Vite, set `LIFEBASE_PASSWORD` and `LIFEBASE_URL=http://localhost:5173`. For full discovery and callback testing, run `pnpm build` and `pnpm start` and use the API server's origin. Development defaults to examples. The Node scripts use exported environment variables; Compose reads `.env`.

## Checks

For reusable collection behavior, declare slots, required options, target roles and multiplicity in `packages/contracts/recipes.ts`. Add catalog and legacy defaults in `packages/contracts/features.ts`. Keep execution in the app; never evaluate code from a manifest. Select an instance and read its mapped properties. `pnpm architecture` checks runtime code for identity-based dispatch. `tests/recipes.test.ts` remaps every collection, `tests/api.test.ts` disables the originals and exercises the copies in PostgreSQL, and `tests/modules-ui.mjs` builds and reuses a timer in Studio.

CI builds Studio once per run and shares that artifact with the test matrix and release packaging. A PR limited to the README, guides, guide images or site content runs the website, quality (including unit tests), dependency, security and CodeQL checks. The gate also verifies contributor rights. Mixed changes, tooling, manifests, merge queues and every `main` build take the full path. Scheduled and manual runs add browser, scale, performance, backup and upgrade drills.

### CI performance

Use the Actions summary to compare job durations, pnpm cache hits, cached Docker steps and Compose and Helm timings. The browser job reports OS setup separately from Firefox and WebKit downloads. The latter took about seven seconds in the initial measurement, so we leave space for image layers instead of caching browser binaries.

BuildKit imports GitHub Actions caches by architecture. Only protected `main` exports them, with separate scopes for the current runtime and each previous-version commit. The scheduled run refreshes the runtime OS packages. Compose, Helm and Trivy run in parallel against the same local image. All must pass before SBOM generation and export. On hosted runners, disk cleanup runs only under space pressure.

The **Reclaim inactive Actions caches** workflow removes caches attached to deleted branches and closed PRs by ID. It runs daily and on updates to the cleanup workflow or script. Preview its selection with `node tools/ci-cleanup.ts` using GitHub CLI. To run cleanup early, dispatch that workflow on protected `main`.

### Local verification

The CI gate tests use `jq`, the same interpreter as the hosted gate.

```sh
pnpm check
pnpm lint
pnpm format:check
pnpm sdk:check
pnpm build
pnpm test:unit
```

The database suite runs only with a separate database whose name ends in `_integration`. Use a test database role with `CREATEDB`: the account suite creates and drops isolated databases for account and OIDC-only runs. It uses a signed loopback OIDC issuer, SMTP capture and fixtures for CIMD and client signing keys. `pnpm test:access` exercises DCR and a ChatGPT-style signed CIMD connection through consent, MCP calls, refresh and revocation. The browser suite edits and restores a **disposable seeded workspace**. It uses installed Google Chrome through Playwright.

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

Run one fixture with `node tools/ci-suite.mjs integration` (or `passwordless`, `modules`, `dav`, `productivity`, `feedback`, `permissions`, `a11y`, `phone`, `browser`, `browsers`, `cache`, `performance`) after `pnpm build`, with a loopback `TEST_DATABASE_URL` as above. Integration and productivity start their own sandbox. The cache and performance suites run a throwaway Valkey container with Docker Compose. The standalone `pnpm test:performance` uses PostgreSQL alone unless `TEST_CACHE_BENCHMARK=true`.

Run `node tools/ci-suite.mjs backups` with matching PostgreSQL clients, a loopback `TEST_DATABASE_URL` ending in `_integration` and `TEST_S3_ENDPOINT`, `TEST_S3_ACCESS` and `TEST_S3_SECRET` for a disposable S3-compatible service. The suite creates its own bucket, configures external attachments and a snapshot directory, simulates corruption and verifies isolated recovery. The integration suite tests legacy migration, offline activation and rollback. Discard the bucket afterward.

`pnpm verify` runs strict TypeScript, Studio architecture checks, Oxlint, Oxfmt, SDK validation, unit and PostgreSQL tests, and the production build. `pnpm verify:release` adds Storybook interaction and image comparisons, Playwright accessibility and layout checks, browser workflows and scale checks. `pnpm test:scale` serves the production build with 10,000 synthetic records and checks list paging, table virtualization and search without accessing a database. `pnpm test:performance` creates and drops its own database on the test server, requires `CREATEDB`, and embeds 120 of 100,000 notes. `pnpm test:visual` runs the component and accessibility checks separately. `pnpm test:phone` opens every screen at two phone sizes, a sideways phone and a tablet with touch input. It fails on sideways overflow, covered or small controls, and fields that make iPhone zoom. Set `PHONE_REPORT=true` to list findings in `test-results/phone/summary.txt` instead. Review screenshots and `axe.json` in `test-results/`. Regenerate component baselines intentionally with `UPDATE_VISUALS=1 pnpm test:components`.

Standard Compose uses one application process. The [cluster setup](CLUSTER.md) supports up to five API replicas and separate workers. Initial Studio load reads all records visible to the current member. Portable archives include only permitted content, not account or sharing configuration. Replacement imports require a single-member workspace. Use [operational backups](BACKUPS.md) for whole-instance recovery and preserve your deployment secrets separately. Restoring to a new database clears sessions, invitations, external app connections and public links. Native JSON snapshots preserve the rich document tree but omit file bytes.
