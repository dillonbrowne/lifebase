# Release runbook

The root package version is shared by the API, MCP, Studio and image metadata. Use Semantic Versioning and `v`-prefixed Git tags. `0.1.0-rc.1` is a candidate; the first stable target is `0.1.0`. Keep `.github/release-please-manifest.json` and both versions in `deploy/helm/lifebase/Chart.yaml` synchronized. Use `alpha.N`, `beta.N` or `rc.N` suffixes for candidates.

## Before public distribution

1. Keep the repository private until the owner separately authorizes public distribution. Check `LICENSE`, `LICENSE-APACHE` and `NOTICE`, review third-party license texts, fonts and model redistribution terms. Review history for secrets and private data before changing visibility. Confirm the source link in Studio works for users of the distributed build.
2. Enable GitHub private vulnerability reporting, Issues and dependency graph. Check form links from a non-maintainer account. Configure Actions to allow pinned actions, GHCR writes, attestations and OIDC for the promotion job. Verify GHCR package visibility separately for the image and the `charts/lifebase` package, which starts private after its first push.
3. Require the `gate` check on `main`, prevent force pushes/deletion and protect release tags. Configure `edge` and `release` environments for `main` only; require review for `release`. Set `RELEASE_PLEASE_TOKEN` to a narrowly scoped token able to create branches, PRs and labels and trigger PR checks. The default bot token requires permission to create PRs and its events may not trigger checks.
4. The private repository can rehearse CI. CodeQL and dependency review run on public repositories. Edge publishing, version promotion and Release Please are disabled while private. No Actions run is proof of a release until signing, attestations and user installation have been verified.

## Rehearse

Install the frozen workspace, Docker with current BuildKit and Compose, Google Chrome and Playwright Firefox/WebKit. Build a previous local image or pull the prior release by digest. For the first baseline:

```sh
git archive 98624b1ab0717b8f97220754c17bea6d695f53e3 | docker buildx build --load --provenance=false -t lifebase:previous -
pnpm exec playwright install firefox webkit
PREVIOUS_IMAGE=lifebase:previous pnpm verify:release
pnpm audit --prod --audit-level high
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

CI runs the same check in kind for every pull request. Scheduled and manual runs also upgrade from the last stable release's chart and image once one exists; pass `--previous-chart` and `--previous-image` to do that locally.

## Promote

Release Please prepares a version/changelog PR from conventional commits. Review the version, package manifest, migrations, recovery and compatibility notes. Merge it after CI. To publish a candidate or stable version explicitly dispatch **Lifebase** from current `main` with **publish checked** and approve the protected environment. This performs the full rehearsal again. No separate tag push is required.

The promotion job loads the tested image archives, checks platform and OCI labels, pushes staging manifests and assembles an index by digest. It signs and verifies the index with keyless cosign and creates provenance with GitHub attestations. Regular pushes use `sha-<commit>` and `edge`; prereleases use the exact version and `beta`; stable releases use exact, minor, major and `latest`. Releases also push a signed Helm chart, pinned to the tested image digest, to `oci://ghcr.io/dillonbrowne/charts/lifebase`. The GitHub Release carries the packaged chart, the digest-pinned Compose file, environment template, OpenAPI, SPDX inventories, monitoring bundle, documentation, license, notice and attested checksums.

Verify the downloaded files, image, signatures and readiness on a clean host using [UPGRADES.md](UPGRADES.md). Confirm the release tag points to the checked SHA and inspect both platforms with `docker buildx imagetools inspect`. Test a backup, restore drill and collector delivery before announcing.

If promotion fails after a registry write, inspect the staged index and existing tags before retrying. Do not overwrite a version or reuse a tag with different bytes. Repair missing assets from the original attested build or issue a newer patch. For a bad release, mark the affected version in release notes, direct operators to the previous verified digest and pre-upgrade recovery point, and publish a fix.
