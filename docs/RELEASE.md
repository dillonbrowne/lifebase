# Release runbook

The root package version is shared by the API, MCP, Studio, Helm chart and image metadata. Git tags add a `v` prefix.

Versions follow the calendar as `YYYY.M.N`: the UTC year, the month without a leading zero and a count that restarts at 0 each month. `2026.12.0` is the first release of December 2026 and `2026.12.1` is the second. Candidates add `-alpha.N`, `-beta.N` or `-rc.N`. npm and Helm require exactly three numbers without leading zeros, so `2026.12.21.1` and `2027.01.0` are invalid.

A calendar version does not signal a breaking change. State breaking changes, migrations and rollback limits in the changelog entry. Do not return to a lower scheme such as `1.0.0`: it would sort below every published release.

## Before public distribution

The canonical repository is public. Build from a reviewed commit of protected `main`. Distribute its tracked tree, without `.git`, credentials, local data or unreviewed files. Earlier revisions may have different terms. Check contribution rights, third-party license texts, models, fonts, branding, screenshots and the AGPL source offer. Confirm **Help & feedback → Source code** points to the exact build. For a modified deployment set `LIFEBASE_SOURCE_URL` to the corresponding source.

1. From a trusted owner checkout of current `main`, run `bash tools/github-controls.sh --report` and `bash tools/github-controls.sh --preflight`. These use GitHub CLI and jq. Review `.github/policy` before using `--apply` to repair drift. Never use admin credentials in CI or apply policy from a PR. The script never changes visibility. Keep the owner as the sole administrator while the review exception is enabled.
2. Run the non-publishing rehearsal below. Review the generated source archive and licenses, checksums, dependency and secret scans and CodeQL results. CI checks Git, Helm, Docker and archive paths with synthetic files. From a clean build run `node tools/check-distribution.ts --docker` after `bash tools/release-assets.sh` to repeat the distribution checks.
3. Run `bash tools/github-controls.sh --verify-public` and confirm the dependency review step on a public PR. A branch in this repository is sufficient. GitHub asks for workflow approval if an external contributor submits a fork PR. Check the private report form and GHCR package visibility for the image and `charts/lifebase` before announcing downloads. New packages start private.

The production filesystem uses signed Wolfi packages with their installed package database, the pinned Node binary and three source-built PostgreSQL utilities with libpq. Check [PostgreSQL security updates](https://www.postgresql.org/support/security/) separately: the OS scanner cannot track a source build. Update the upstream archive, checksum and expected version together. CI checks the running tools against that source and includes them in both SPDX inventories. Promotion rejects a missing or nonempty vulnerability inventory for either architecture.

## Review policy

The required gate includes the [website and documentation checks](SITE.md). The website deploys automatically when `main` passes that gate. Registry publication needs its own dispatch and owner approval.

The separate required **Linked issue** check verifies that the PR description links to an existing issue in this repository. It runs on description edits without restarting CI. Use `Refs #123` for ongoing work or `Closes #123` for the PR that completes it. Only Dependabot is exempt.

`main` requires a pull request, the GitHub Actions `gate` check against current `main`, resolved review threads and squash merging. Neither admins nor bots can bypass these requirements or force-push/delete `main`. The separate review rule requires a current CODEOWNER approval, dismisses stale reviews and requires someone other than the last pusher to approve. GitHub does not permit self-approval: the sole owner may explicitly use the **review-only** exception on their own PR after CI passes. Remove that exception and add a second owner before delegating administration. Review the actual diff, especially workflows, local actions, dependency lifecycle scripts, license changes and generated artifacts. Confirm contributor assent and provenance before merging. The checkbox is evidence, not identity verification.

No ordinary push, tag, fork, PR, scheduled job or rehearsal publishes a release. Actions use pinned revisions; review changes to the third-party allowlist with the pin update. Add a release tag only through the release workflow: `v*` cannot be updated or deleted. Only give write access to trusted maintainers. Keep CI tokens read-only by default and Actions PR creation/approval disabled.

## Rehearse

The quality job builds a separate [AGPL-3.0-only client kit](../packages/sdk/README.md) from tracked SDK, contract and module TypeScript files plus the CLI and generated OpenAPI. It extracts the archive outside the repository, type-checks it against only its declared direct dependencies and runs the CLI against a loopback fixture. The promotion job compares its license to `LICENSE` before signing. This archive does not include the application. Run `pnpm client:check` to rehearse that boundary without Docker.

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

Leave **publish_image** and **deploy_site** unchecked too. Record the full SHA and run ID. Manual runs also upgrade from the signed pre-RC, RC1, RC2, RC3 and RC4 images, verify the checksums and image pins of all four published RC charts, upgrade each chart, exercise five APIs and two workers through rolling replacements and save `vulnerabilities-ARCH.json` in each image artifact. Review every severity and unfixed advisory before approving a release. The non-publishing gate exercises final packaging with both SPDX inventories and a synthetic index digest. It checks rendered Helm and Compose images and verifies every checksum. This digest is only a test fixture. Only promotion uses the signed index.

To test the Helm chart, import a local image into a disposable cluster. The check creates and deletes its own namespace in the context you name:

```sh
k3d cluster create lifebase-chart --no-lb
k3d image import lifebase:release -c lifebase-chart
node tools/chart-check.mjs --context k3d-lifebase-chart --image lifebase:release
k3d cluster delete lifebase-chart
```

CI runs the same check in kind for every pull request. Scheduled and manual runs also upgrade from the previous baseline's chart and image when it contains one; pass `--previous-chart` and `--previous-image` to do that locally.

## Publish a public container without a release

From **Actions → Lifebase → Run workflow**, choose protected `main`, select only **publish_image** and enter the exact `package.json` version without `v`. After the full checks pass, review the commit and approve the `release` environment. The workflow signs the tested Linux amd64/arm64 index and records provenance. The install tag is `ghcr.io/dillonbrowne/lifebase:sha-<full commit>`.

The publisher treats tags as write-once. Image-only builds use the full commit SHA and releases use the exact version, including any prerelease suffix. It never publishes floating tags such as `latest`, `alpha`, `beta`, a year or a month. An existing tag is accepted only if it already resolves to the signed digest. For a content-addressed deployment, pin `ghcr.io/dillonbrowne/lifebase@sha256:<digest>` from the workflow summary.

**First push:** GitHub creates new packages as private, even for public repositories. Once the image appears, open [Lifebase package settings](https://github.com/users/dillonbrowne/packages/container/lifebase/settings), check that the package belongs to this repository, then choose **Change visibility → Public** and confirm. This makes all versions of the package public. The workflow allows ten minutes for this step and checks the signed digest, both platforms and an anonymous pull. Future pushes inherit package visibility.

If the access check times out after signing, change visibility and run the check below with the commit and signed digest from the workflow summary. Do not rebuild the same tag. From the matching source checkout with dependencies installed, generate an image-only Compose file pinned to that digest. The root `compose.yaml` builds locally.

```sh
bash tools/check-public-image.sh "sha-$COMMIT" "$DIGEST"
RELEASE_DIGEST="$DIGEST" node tools/distribution.mjs
```

Copy `dist/release/compose.yaml` and `dist/release/env.example` to a fresh directory. Configure `.env` and start the stack as described in [the installation guide](UPGRADES.md#install-a-published-release).

## Promote

Fetch tags on a clean branch from `main` and run `pnpm release:next`, or `pnpm release:next --rc` for a candidate. It sets the version in `package.json` and `deploy/helm/lifebase/Chart.yaml` and drafts a `CHANGELOG.md` entry from the commits since the last release. CI rejects the draft until you replace its TODO line. A candidate and its stable release share a number within a month; a release in a later month starts at `.0`. Include actual changes, breaking changes, migrations, recovery guidance and known limitations. Review `pnpm release:notes` and the CI summary, then open a pull request. Merge only after CI and review.

To publish, the owner dispatches **Lifebase** on protected public `main` with **publish checked** and **version** equal to the exact package version without `v`. Review the full run, commit, version and evidence, then approve the `release` deployment. The same owner can dispatch and approve while there is a single maintainer. Admin bypass is disabled. A new attempt needs a fresh dispatch and approval.

The promotion job checks both tested archives, SPDX inventories, version, revision and license labels, then pushes uniquely tagged staging manifests and assembles an index by digest. It signs and verifies the index with keyless cosign and creates provenance with GitHub attestations. The job also pushes a signed Helm chart, pinned to the signed image digest, to `oci://ghcr.io/dillonbrowne/charts/lifebase`. GitHub release notes come from the reviewed changelog entry with the signed image digest and commit. The immutable release includes the packaged chart, digest-pinned Compose, environment template, OpenAPI, source, SPDX inventories, monitoring and cluster bundles, documentation, licenses, changelog and attested checksums.

Verify the downloaded files, image, signatures and readiness on a clean host using [UPGRADES.md](UPGRADES.md). Confirm the release tag points to the checked SHA and inspect both platforms with `docker buildx imagetools inspect`. Test a backup, restore drill and collector delivery before announcing.

If promotion fails after a registry write, inspect the staged index and existing tags before retrying. Do not overwrite a version or reuse a tag with different bytes. Repair missing assets from the original attested build or issue a newer release. For a bad release, mark the affected version in release notes, direct operators to the previous verified digest and pre-upgrade recovery point, and publish a fix.

If Helm reports a failed `Tag` after uploading a manifest, the publisher verifies that manifest by digest and compares its layer with the release archive. It can attach the version only when GHCR confirms the tag is missing. It then pulls the version, compares the archive again and signs the digest.

After publication and verification, update the published version in `apps/site/src/lib/product.ts`, the README downloads, the Compose verification command and the Helm examples together. Check the [production website build](SITE.md#check-a-production-build). A package version under rehearsal is not yet a download.

## RC5 verification record

[v2026.12.0-rc.5](https://github.com/dillonbrowne/lifebase/releases/tag/v2026.12.0-rc.5) was published on December 28, 2026 UTC as an immutable prerelease. The [rehearsal](https://github.com/dillonbrowne/lifebase/actions/runs/52217122490) and [publication](https://github.com/dillonbrowne/lifebase/actions/runs/52220287381) used the same commit. Read the [migration and recovery notes](UPGRADES.md#upgrade-an-installation) before upgrading. Update every API and worker before enabling agent writes or installing [Training](TRAINING.md).

| Artifact | Verified identifier |
| --- | --- |
| Source commit | `442b216250b89c28d9be07de95ad31611d6c8686` |
| Image index | `sha256:2915ce34eac4b1ac340a654cb28722983b72c0d7ef26ff35710ba4870e0a8ed5` |
| Helm chart manifest | `sha256:078cbad2996481057d8c63b3a84ff4a48b72bd7ec9c256d5d048d48efefddd92` |
| SHA256SUMS | `b56fa89e9bac74be407032b386abc61391020d1b200d70702d84ccdeefdcbd04` |

## RC4 verification record

[v2026.12.0-rc.4](https://github.com/dillonbrowne/lifebase/releases/tag/v2026.12.0-rc.4) was published on December 24, 2026 UTC as an immutable prerelease. [Install or upgrade with Compose](UPGRADES.md) or [use the signed Helm chart](../deploy/helm/lifebase/README.md#upgrade). After updating every API and worker, existing workspaces can install [Macro tracking](modules.md#track-macros).

| Artifact | Verified identifier |
| --- | --- |
| Source commit | `05dc377d40ff070a495b122623c93b68221dbf0c` |
| [Linux amd64 and arm64 image index](https://github.com/dillonbrowne/lifebase/attestations/86479988) | `sha256:48be4a3d268c1afdbc84ab3e3e8ec76ed54c9297ea872127bd491b5b2e5bf3a9` |
| OCI chart manifest | `sha256:632acc05a4711407925d1c6a423388282e9d634bd717c542d7f92ca376f5493f` |
| [SHA256SUMS](https://github.com/dillonbrowne/lifebase/attestations/86480022) | `sha256:2548b5b6306bc8aeb15ae60cb400db6d8c75e1a6166fc253bb71b77b8ca99fb9` |

The [rehearsal](https://github.com/dillonbrowne/lifebase/actions/runs/51639496383) and [publication](https://github.com/dillonbrowne/lifebase/actions/runs/51645201406) passed all 27 prerequisite jobs. Compose upgrades and rollback from RC1, RC2 and RC3 passed on both architectures. Kubernetes upgrades from each chart passed. Five APIs and two workers retained a session, record and attachment through rolling replacement.

Both image scans returned zero findings at publication. The signed OCI chart matched the release archive byte for byte. [Report an independent installation or upgrade](https://github.com/dillonbrowne/lifebase/issues/48).

## RC3 verification record

[v2026.12.0-rc.3](https://github.com/dillonbrowne/lifebase/releases/tag/v2026.12.0-rc.3) was published on December 23, 2026 UTC as an immutable prerelease. [Upgrade with Helm](../deploy/helm/lifebase/README.md#upgrade) or [install with Compose](UPGRADES.md).

| Artifact | Verified identifier |
| --- | --- |
| Source commit | `413db1e9dc9b83854908d843ecb00094c3fb737a` |
| [Linux amd64 and arm64 image index](https://github.com/dillonbrowne/lifebase/attestations/85592094) | `sha256:73473d498859961df58190fb7f317befaa0037515997ee4a133c5d378e1f27fa` |
| OCI chart manifest | `sha256:d8d6e85bec060e07db715e3fb2ca0971021b19177ba02868b4a6e9a63411a62e` |
| [SHA256SUMS](https://github.com/dillonbrowne/lifebase/attestations/85592124) | `sha256:18da2f8577c68ae3619c32c77e126ca51dda620f346ea208c15cf8b31b6d4023` |

The [rehearsal](https://github.com/dillonbrowne/lifebase/actions/runs/51228947207) and [publication](https://github.com/dillonbrowne/lifebase/actions/runs/51232118343) tested Compose upgrades and rollback from RC1 and RC2 on both architectures. All 33 collections retained their features. Kubernetes upgrades from both public charts passed. Five APIs and two workers retained a session, record and attachment through rolling replacement.

Both image scans returned zero findings at publication. All 27 public downloads matched their attestations. The signed OCI chart matched the release archive byte for byte. Its install and upgrade manifests used the same signed image digest as Compose. [Report an independent installation or upgrade](https://github.com/dillonbrowne/lifebase/issues/48).

## RC2 verification record

[v2026.12.0-rc.2](https://github.com/dillonbrowne/lifebase/releases/tag/v2026.12.0-rc.2) was published on December 22, 2026 as an immutable prerelease. [Install or upgrade](UPGRADES.md) and [report an independent result](https://github.com/dillonbrowne/lifebase/issues/48).

| Artifact | Verified identifier |
| --- | --- |
| Source commit | `425f81ec4cdb33f42df5a1e9b4a545843be4ffbc` |
| [Linux amd64 and arm64 image index](https://github.com/dillonbrowne/lifebase/attestations/85462570) | `sha256:468c5912d5d013b9cba71675f10d0aca421e99a27d59da0636d6893bf2e7ac65` |
| OCI chart manifest | `sha256:001cb781dc8eaf79dd29582f9cc220a46ff78fb1d37e9bee20de64583ddf7e60` |
| [SHA256SUMS](https://github.com/dillonbrowne/lifebase/attestations/85462636) | `sha256:209b2b1a9be0dbe0ab78b2aa48bf15d859299a5ca03836bfb38f0838b1016dc4` |

The [publication run](https://github.com/dillonbrowne/lifebase/actions/runs/51182831635) verified upgrades and rollback from the public RC1 image on both architectures. Both RC2 inventories contain `domutils` 4.1.0 and both vulnerability scans returned zero findings at publication.

All 27 public downloads matched their attestations. The signed OCI chart matched the downloaded archive. A clean Compose install retained records, attachments, sessions, passkeys and sync cursors through split Compose, Helm with one and five APIs, and a return to combined Compose. The standalone client, backup, restore and access revocation checks passed.

## RC1 verification record

[v2026.12.0-rc.1](https://github.com/dillonbrowne/lifebase/releases/tag/v2026.12.0-rc.1) was published on December 22, 2026 as an immutable prerelease.

| Artifact | Verified identifier |
| --- | --- |
| Source commit | `3ffdc7dd43a1afcee5e18076022deee85ec61c23` |
| [Linux amd64 and arm64 image index](https://github.com/dillonbrowne/lifebase/attestations/85349424) | `sha256:b4e8343f65a157577d581c8424fee0d17dd384b95bd76f11f1d158ce219bd821` |
| OCI chart manifest | `sha256:369c7f68c32d923b9916b4a3ddd6ae9dd42962da510c5faaba55fc6f448ecf02` |
| [SHA256SUMS](https://github.com/dillonbrowne/lifebase/attestations/85349572) | `sha256:a9ec6d7106703abe89e12e30447aa0164afa0d4c7b63a8b0643ced7d4691e386` |

The [original run](https://github.com/dillonbrowne/lifebase/actions/runs/51130624354) signed the image and attested 27 files before Helm failed to tag the uploaded chart. The [approved recovery](https://github.com/dillonbrowne/lifebase/actions/runs/51145260564) signed the original chart. GitHub denied the workflow token permission to create the release, so the owner account completed the release step with the same attested files and source commit.

GitHub release verification, anonymous downloads, both signatures and the chart archive comparison passed. The downloaded client type-checked and read a custom collection. A fresh Compose installation retained records, revisions, access and attachments through split Compose, Helm with one and five APIs, and a return to combined Compose. These were controlled tests on one host. Independent installations and the observation period are separate requirements.

**Dependency update:** Both RC1 inventories contain `domutils` 3.2.2. Five denial-of-service advisories cover [subset removal](https://github.com/advisories/GHSA-42h4-gpjh-8xhf), [search](https://github.com/advisories/GHSA-qx47-vpjg-465w), [text extraction](https://github.com/advisories/GHSA-f3vc-4w2g-4762), [element lookup](https://github.com/advisories/GHSA-5pwf-qwq7-cwxj) and [node comparison](https://github.com/advisories/GHSA-pvqx-4ghw-x6gp). The Exchange parser uses streaming callbacks, and review of the IMAP Notes conversion path found no calls to the affected helpers. [Upgrade to RC2](UPGRADES.md#upgrade-an-installation) for the fixed dependency.

## Qualify a candidate for stable

Before announcing, make the Helm package public and pull the exact version with an empty Helm registry configuration. Compare the chart archive to the attested download. Verify the chart by digest with the same cosign identity and issuer as the image. Install Compose and Helm from public downloads on clean hosts and exercise the extracted client against the API. Record the release tag, commit, image and chart digests and verification results.

Track at least 14 days of real operation with [local monitoring](OBSERVABILITY.md). Review restarts, latency, memory, database connections, queue and indexing delays, sign-in, sync and backup failures. Collect anonymized results from three independent installations covering both architectures, a multi-replica setup and an independent upgrade. Record client and OS versions when testing native folder creation, edits, offline changes and revocation. Keep unverified capabilities in Preview.

Block stable on data loss, unauthorized access, broken authentication, failed upgrades, sync corruption or unresolved actionable security findings. Fix or document lesser compatibility issues. Publish fixes under a new exact version, test upgrading from the previous candidate and repeat the full rehearsal for the proposed stable commit.
