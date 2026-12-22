# Website and documentation

The static Astro workspace is `apps/site`. Use the repository’s Node and pnpm versions and install Google Chrome. No Lifebase server, API key or database is needed.

## Preview locally

```sh
pnpm install --frozen-lockfile
pnpm site:dev
```

Open the local address Astro prints, normally `http://localhost:4321/`. For a production preview run `pnpm site:build` and `pnpm --filter @lifebase/site preview`.

## Edit content once

- Update the original [README](../README.md), project policies, [changelog](../CHANGELOG.md) or a guide in `docs/`. Use ordinary relative Markdown links so the same file reads correctly in GitHub. The site splits README chapters at registered headings outside fenced code, rewrites links and publishes the search index at build time.
- Register a new guide once in `apps/site/src/lib/guides.ts`. The navigation, typed links, sitemap and search index follow that list. Use synthetic screenshots under `docs/images/`. Unlisted guides, duplicate routes and broken links fail the build or browser checks.
- Edit module metadata in `packages/module-sdk/library.ts`, core collections in `packages/core/seed.ts` and layouts in `packages/contracts`. The catalog reads those definitions directly. Check each linked vendor source before changing a comparison in `apps/site/src/lib/features.ts`.
- Reuse Astro components under `src/components` and the shared `@lifebase/ui` controls. Site styles live under `src/styles`. The vendored presentation assets in `public/` are the Taste system, layout, UI, motion, fluted-glass effect and two moments. The build needs no locally installed design skills.

## Check a production build

```sh
pnpm check
pnpm test:unit
export SITE_URL=https://dillonbrowne.github.io/lifebase/
pnpm site:build
pnpm site:test
```

Use a trailing slash and keep the same `SITE_URL` for both commands. Unset it for root hosting. The browser test serves only `apps/site/dist` on loopback, checks links and fragments, runs axe, exercises keyboard navigation and search, checks the homepage transfer budget and saves screenshots under `test-results/site`.

## Deploy a reviewed revision

The Lifebase workflow tests root and project-path builds and includes the site in the required gate. CI creates a short-lived Pages artifact. A private build never deploys.

After the authorized [public cutover](RELEASE.md), select GitHub Actions as the Pages source and apply the repository controls. Verify the `github-pages` environment allows only `main`, requires Dillon Browne’s review and disables administrator bypass. The default destination is the repository’s GitHub Pages project URL. For a custom domain, change the reviewed CI `SITE_URL` and Pages settings together.

Run **Lifebase** from protected `main` as the owner. Select **deploy_site** and review the screenshots, source revision and checks before approving the environment. The deployment uses the same run’s tested artifact. If `main` advanced, dispatch a fresh run. To roll back, revert the change through a reviewed pull request and deploy the resulting `main` revision.
