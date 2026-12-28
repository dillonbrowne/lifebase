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
- Edit features in `apps/site/src/lib/features.ts` and copy each row to the README. Give a feature one description of up to 70 characters and leave the detail to its guide. Tests compare both lists, and a new module has to be added to them.
- Edit module metadata in `packages/module-sdk/library.ts`, core collections in `packages/core/seed.ts` and layouts in `packages/contracts`. The catalog reads those definitions directly. Check each linked vendor source before changing a comparison in `apps/site/src/lib/features.ts`.
- Reuse Astro components under `src/components` and the shared `@lifebase/ui` controls. Site styles live under `src/styles` and `public/`. Navigation and tour behavior live with their components. Only the homepage loads `home.css`, `home.js`, the fluted-glass effect and the two animated sections.

## Sharing Lifebase

Paste `https://lifebase.dev/` into a message or a link post. For a specific topic, share the page itself. Each guide, comparison and use case has its own preview. For example, [iPhone sync](https://www.lifebase.dev/use-cases/iphone-sync/) opens directly to the setup options.

For a post or profile that takes an image upload, save the JPEG that fits:

- [Link preview, 1200 × 630](https://www.lifebase.dev/share/lifebase.jpg)
- [Square post, 1080 × 1080](https://www.lifebase.dev/share/square.jpg)
- [Profile header, 1500 × 500](https://www.lifebase.dev/share/header.jpg)
- [Reddit community banner, 1920 × 256](https://www.lifebase.dev/share/reddit.jpg)

Suggested alt text: “Lifebase — Your self-hosted second brain. Sunrise over a forested valley.”

Astro builds the images from Studio’s valley artwork, the logo and the local site fonts. Edit short labels in `apps/site/src/lib/share.ts`. The site tests check the metadata and actual image files without running any page scripts. Messaging apps may cache earlier previews.

## Star button

The header links to the GitHub repository and shows its star count. CI reads the count before each production build and passes it as `SITE_STARS`, so it updates when the site deploys and pages request nothing from GitHub. The number is hidden when the count is zero or missing. Preview it with `SITE_STARS=1234 pnpm site:dev`.

## Search engines and AI agents

- **Alternative pages** come from `apps/site/src/lib/alternatives.ts` and `comparisons.ts`. Check claims against vendor sources, link them, explain when to keep the other tool and set that comparison’s `verified` month. Use one page per decision, including singular, plural and “vs” searches.
- **Use case pages** come from `apps/site/src/lib/useCases.ts` and `workflows.ts`. Answer a distinct question with steps, an example, limits and relevant screenshots from `docs/images/`. Choose a topic and related alternatives. These connections link both ways in HTML and Markdown.
- **Import examples:** `apps/site/src/lib/trial.ts` generates the public ZIP. The unit suite passes it through the application’s archive reader. To check a new example, preview and merge the built ZIP in a disposable workspace, compare counts and follow a file link. Never include a real user’s export.
- **Markdown copies** sit beside every page at `index.md`, such as `/features/index.md`. Each page links to its copy with `rel="alternate"`. GitHub Pages cannot choose a format from the `Accept` header, so agents request the address directly.
- **`/llms.txt`** lists those copies by topic, following the [llms.txt proposal](https://llmstxt.org/). `/llms-full.txt` joins them into one file without the license.
- **Structured data** describes the software, breadcrumbs and questions already visible on a page. Do not add ratings, reviews or claims a reader cannot see.
- `robots.txt` allows every crawler, including AI crawlers.

The site tests compare visible questions and answers with Markdown and structured data. They also check canonical URLs, unique titles and descriptions, links, previews and release examples.

For search performance, compare the same query and landing page over consecutive 28-day periods in Search Console. Separate brand searches from comparisons and workflows. Check indexing and the selected canonical before interpreting low impressions. Record citations from answer engines separately, including the question, date and cited URL. Neither a crawl nor a Markdown download proves a citation.

## Check a production build

```sh
pnpm check
pnpm test:unit
export SITE_URL=https://www.lifebase.dev/
pnpm site:build
pnpm site:test
```

Use a trailing slash and keep the same `SITE_URL` for both commands. Unset it for root hosting. The browser test serves only `apps/site/dist` on loopback, checks links and fragments, runs axe, exercises keyboard navigation and search, checks the homepage transfer budget and saves screenshots under `test-results/site`.

## Deployment

Every push to `main` deploys to <https://www.lifebase.dev> after the full `gate` passes. The deployment uses the artifact that the same run built and tested. If `main` has moved on, the older run skips deployment and the newer one publishes. Pull requests build and test the site but never deploy it.

To redeploy without a new commit, run **Lifebase** from `main` with **deploy_site** selected. To roll back, revert the change through a pull request.

The `github-pages` environment accepts only `main` and has no reviewer, so merging is the approval. Package and image releases still need the owner's separate approval.

### First-time setup

1. In **Settings → Pages**, choose **GitHub Actions** as the source and set the custom domain to `www.lifebase.dev`. Do this before adding DNS so nobody else can claim the name on GitHub Pages. A `CNAME` file isn't needed with this workflow.
2. Run `bash tools/github-controls.sh --apply` from a clean checkout of `main` to remove the environment's reviewer.
3. In Cloudflare DNS, add these records as **DNS only** so GitHub can issue the certificate:

   | Type | Name | Value |
   | --- | --- | --- |
   | `CNAME` | `www` | `dillonbrowne.github.io` |
   | `A` | `@` | `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153` |
   | `AAAA` | `@` | `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153` |

   The `A` and `AAAA` records redirect `lifebase.dev` to `www.lifebase.dev`.
4. When GitHub has issued the certificate, turn on **Enforce HTTPS**. Browsers require HTTPS for every `.dev` domain, so the site won't open before then.

To change the domain, update `SITE_URL` in `.github/workflows/ci.yml`, the Pages setting and DNS together.
