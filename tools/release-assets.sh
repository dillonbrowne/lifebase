#!/usr/bin/env bash
# Build installation assets in read-only CI; the promotion runner needs no pnpm install.
set -euo pipefail
version=$(node -p "require('./package.json').version")
out=dist/release
test -s "$out/compose.yaml"
cp openapi.json LICENSE LICENSE-APACHE NOTICE CHANGELOG.md docs/UPGRADES.md docs/OBSERVABILITY.md docs/images/recovery.webp "$out/"
node tools/release.ts --notes > "$out/RELEASE-NOTES.md"
git archive --prefix="lifebase-$version/" --format=tar.gz -o "$out/lifebase-$version-source.tar.gz" "${GITHUB_SHA:-HEAD}"
sed 's|images/recovery.webp|recovery.webp|' docs/OBSERVABILITY.md > "$out/OBSERVABILITY.md"
tar -czf "$out/observability.tar.gz" -C deploy observability
tar -czf "$out/cluster.tar.gz" -C deploy cluster.compose.yaml cluster-code.compose.yaml cluster.conf kubernetes -C ../docs CLUSTER.md
for archive in "$out"/*.tar.gz; do tar -tzf "$archive" >/dev/null; done
