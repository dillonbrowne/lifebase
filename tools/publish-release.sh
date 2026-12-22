#!/usr/bin/env bash
set -euo pipefail
source_sha=${1:?Missing reviewed source commit}
[[ "$source_sha" =~ ^[a-f0-9]{40}$ ]]
test "$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha)" = "$GITHUB_SHA"
existing=$(git ls-remote --tags "https://github.com/$GITHUB_REPOSITORY.git" "refs/tags/v$VERSION")
test -z "$existing"
args=(--latest)
if [[ "$VERSION" == *-* ]]; then args=(--prerelease --latest=false); fi
printf '\n### Verified build\n\nImage: %s@%s\n\nHelm chart: oci://%s, version %s\n\nCommit: %s. Verify SHA256SUMS and read UPGRADES.md before upgrading.\n' "$IMAGE" "$RELEASE_DIGEST" "$CHART" "$VERSION" "$source_sha" >> release-notes.md
gh release create "v$VERSION" dist/release/* --target "$source_sha" --title "Lifebase $VERSION" --notes-file release-notes.md "${args[@]}"
test "$(gh api "repos/$GITHUB_REPOSITORY/commits/v$VERSION" --jq .sha)" = "$source_sha"
gh api "repos/$GITHUB_REPOSITORY/releases/tags/v$VERSION" | jq -e '.immutable and (.draft | not)'
