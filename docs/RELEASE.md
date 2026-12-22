# Release runbook

The root package version is shared by the API, MCP, Studio and image metadata. Use Semantic Versioning and `v`-prefixed Git tags. `0.1.0-rc.1` is a candidate; the first stable target is `0.1.0`. Keep `.github/release-please-manifest.json` synchronized. Use `alpha.N`, `beta.N` or `rc.N` suffixes for candidates.

## Before public distribution

**Do not change the development repository's visibility.** Historical commits include a permissive hosting grant under AGPL. New terms cannot revoke earlier grants. Preserve that repository, including all branches, PRs, runs and artifacts, privately. Get the owner's approval for the exact public snapshot and have counsel check the self-hosting license, contribution rights and any prior distribution. Review the Apache exceptions, third-party license texts, model, fonts, branding, screenshots and source links.

1. After the PR merges, run `bash tools/github-controls.sh --check` from a trusted checkout as the owner. It requires `gh` and `jq` and checks the canonical repository. For the first public tree, export **only** the reviewed files into an empty directory, for example:

   ```sh
   git fetch origin main
   snapshot=$(git rev-parse origin/main)
   out=$(mktemp -d)
   git archive "$snapshot" | tar -xf - -C "$out"
   gitleaks dir --redact "$out"
   git -C "$out" init -b main
   git -C "$out" add .
   git -C "$out" diff --cached --stat
   ```

   Inspect the export, including ignored files, and commit it as a **new root**. Do not mirror, fork, import prior tags or push the old Git database. The CI history check can block promotion but cannot undo disclosure. An owner-approved cutover must reserve `dillonbrowne/lifebase` for the clean repository; keep the old project private under a different name and update private remotes. Create the new repository **private first**, bootstrap `main` with just that root, and run the full rehearsal. This run tests the first clean root as the no-prior-release baseline.
2. Review `.github/policy` and run `bash tools/github-controls.sh --apply` against the new canonical repository. The script configures the named rulesets, Actions policy, immutable releases, Dependabot and `release` environment. It never changes visibility. It is an administrator operation; never run it from a PR checkout or with admin credentials in CI. Run `--check` after changes. Do not grant extra administrators: the solo-maintainer exception belongs to the admin role.
3. Once separately authorized to make the clean repository public, immediately run `--apply` and `--check` again. Public controls include all-external-contributor workflow approval, secret scanning and push protection, private vulnerability reporting and a required owner review for `release`. Confirm CodeQL, dependency review, dependency graph, issue forms and GHCR package visibility for both the image and `charts/lifebase`. New packages start private. Run a non-publishing rehearsal and test a fork PR before announcing. The private plan cannot enforce environment reviewers; the publication job also verifies the actual approval record and refuses private repositories.

## Review policy

The required gate includes the [website and documentation checks](SITE.md). Website deployment and registry publication use separate dispatch inputs, environments and approvals.

`main` requires a pull request, the GitHub Actions `gate` check against current `main`, resolved review threads and squash merging. Neither admins nor bots can bypass these requirements or force-push/delete `main`. The separate review rule requires a current CODEOWNER approval, dismisses stale reviews and requires someone other than the last pusher to approve. GitHub does not permit self-approval: the sole owner may explicitly use the **review-only** exception on their own PR after CI passes. Remove that exception and add a second owner before delegating administration. Review the actual diff, especially workflows, local actions, dependency lifecycle scripts, license changes and generated artifacts. Confirm contributor assent and provenance before merging. The checkbox is evidence, not identity verification.

No ordinary push, tag, fork, PR, scheduled job or rehearsal publishes. Actions use pinned revisions; review changes to the third-party allowlist with the pin update. Add a release tag only through the release workflow: `v*` cannot be updated or deleted. Only give write access to trusted maintainers. Keep CI tokens read-only by default and Actions PR creation/approval disabled.

## Rehearse

The quality job builds a separate [Apache-2.0 client kit](../packages/sdk/README.md) from tracked SDK, contract and module TypeScript files plus the CLI and generated OpenAPI. It extracts the archive outside the repository, type-checks it against only its declared direct dependencies and runs the CLI against a loopback fixture. The promotion job compares its license to `LICENSE-APACHE` before signing. This archive does not include the application. Run `pnpm client:check` to rehearse that boundary without Docker.

Install the frozen workspace, Docker with current BuildKit and Compose, Google Chrome and Playwright Firefox/WebKit. Build a previous local image or pull the prior release by digest. For the first baseline:

```sh
baseline=$(node tools/release.ts --baseline)
git archive "$baseline" | docker buildx build --load --provenance=false -t lifebase:previous -
pnpm exec playwright install firefox webkit
PREVIOUS_IMAGE=lifebase:previous pnpm verify:release
pnpm audit --audit-level moderate
actionlint
gitleaks git --redact
```

The rehearsal uses generated databases, directories, sandbox sockets, S3 storage and Compose projects. It checks strict types, formatting, lint, generated SDK, units, builds, Storybook, accessibility, browser flows, accounts, DAV, modules, permissions, observability, backup and recovery, scale and performance. It verifies both a clean installation and upgrade with all modules, history, attachment reads, membership fingerprints, native embeddings and rollback from the pre-upgrade snapshot. Review `test-results/` locally; do not upload real instance data.

The cache suite starts a disposable Valkey instance from the optional overlay. Check that searches still return current records after edits, revoked credentials fail immediately, and `/ready` stays healthy during an outage. Compare repeated and unique searches with caching disabled and enabled in the performance log. Unique queries pay the cost of a cache miss and write; use the hit rate and latency on your own workload to decide whether to enable caching.

Run **Lifebase → Run workflow** on `main` with **publish unchecked** for the hosted rehearsal. Nightly and manual jobs include backups, three browser engines, scale, performance and previous-version upgrade tests; push and manual runs test both native Linux architectures. Review Trivy output, SPDX inventories, test evidence, quality/coverage and OpenAPI assets. If a required job fails, fix and restart from the reviewed commit.

To test the Helm chart, import a local image into a disposable cluster. The check creates and deletes its own namespace in the context you name:

```sh
k3d cluster create lifebase-chart --no-lb
k3d image import lifebase:release -c lifebase-chart
node tools/chart-check.mjs --context k3d-lifebase-chart --image lifebase:release
k3d cluster delete lifebase-chart
```

CI runs the same check in kind for every pull request. Scheduled and manual runs also upgrade from the previous baseline's chart and image when it contains one; pass `--previous-chart` and `--previous-image` to do that locally.

## Promote

For the first candidate, review the existing changelog. For later releases, dispatch **Prepare release PR** on public `main` to generate version and changelog edits from conventional commits. That optional workflow requires `RELEASE_PLEASE_TOKEN` scoped to this repository for contents, PRs and issues write, with no administration, workflow or package permissions. Use a short-lived credential. Alternatively open the version PR manually by editing `package.json`, `.github/release-please-manifest.json`, both versions in `deploy/helm/lifebase/Chart.yaml` and `CHANGELOG.md` together. Use a top-level `## 1.2.3` entry or Release Please's linked date format. Include actual changes, breaking changes, migrations, recovery guidance and known limitations. Review `pnpm release:notes` and the CI summary. Merge only after CI and review.

To publish, the owner dispatches **Lifebase** on protected public `main` with **publish checked** and **version** equal to the exact package version without `v`. Review the full run, commit, version and evidence, then approve the `release` deployment. The same owner can dispatch and approve while there is a single maintainer. Admin bypass is disabled. A new attempt needs a fresh dispatch and approval.

The promotion job checks both tested archives, SPDX inventories, version, revision and license labels, then pushes staging manifests and assembles an index by digest. It signs and verifies the index with keyless cosign and creates provenance with GitHub attestations. Alpha builds use `alpha`, betas and candidates use `beta`, and stable releases use minor, major and `latest` aliases in addition to their exact versions. The job also pushes a signed Helm chart, pinned to the signed image digest, to `oci://ghcr.io/dillonbrowne/charts/lifebase`. GitHub release notes come from the reviewed changelog entry with the signed image digest and commit. The immutable release includes the packaged chart, digest-pinned Compose, environment template, OpenAPI, source, SPDX inventories, monitoring and cluster bundles, documentation, licenses, changelog and attested checksums.

Verify the downloaded files, image, signatures and readiness on a clean host using [UPGRADES.md](UPGRADES.md). Confirm the release tag points to the checked SHA and inspect both platforms with `docker buildx imagetools inspect`. Test a backup, restore drill and collector delivery before announcing.

If promotion fails after a registry write, inspect the staged index and existing tags before retrying. Do not overwrite a version or reuse a tag with different bytes. Repair missing assets from the original attested build or issue a newer patch. For a bad release, mark the affected version in release notes, direct operators to the previous verified digest and pre-upgrade recovery point, and publish a fix.
