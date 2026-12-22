#!/usr/bin/env bash
# One interrupted promotion. Never repackage the chart or regenerate the SBOMs.
set -euo pipefail
export LC_ALL=C
test "$VERSION" = 2026.12.0-rc.1
mv quality/dist dist
out=dist/release
cmp release-notes.md "$out/RELEASE-NOTES.md"
cp -R deploy/helm/lifebase dist/chart
node tools/release.ts --pin
echo "$IMAGE@$RELEASE_DIGEST" > "$out/image.txt"
cp chart/*.tgz "$out/lifebase-$VERSION.tgz"
for arch in amd64 arm64; do
  jq -e '. == []' "images/image-$arch/vulnerabilities-$arch.json"
  cp "images/image-$arch/sbom-$arch.spdx.json" "$out/"
done
(
  cd "$out"
  sha256sum ./* > SHA256SUMS
  echo 'a9ec6d7106703abe89e12e30447aa0164afa0d4c7b63a8b0643ced7d4691e386  SHA256SUMS' | sha256sum -c -
  sha256sum -c SHA256SUMS
)
verify() {
  gh attestation verify "$1" --repo "$GITHUB_REPOSITORY" --source-digest "$SOURCE_SHA" \
    --source-ref refs/heads/main --signer-workflow "$GITHUB_REPOSITORY/.github/workflows/publish.yml" \
    --format json | jq -e 'any(.[].verificationResult.statement; .predicate.runDetails.metadata.invocationId == "https://github.com/dillonbrowne/lifebase/actions/runs/51130624354/attempts/1")'
}
verify "$out/SHA256SUMS"
verify "oci://$IMAGE@$RELEASE_DIGEST"
