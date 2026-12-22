#!/usr/bin/env bash
# Build installation assets in read-only CI; the promotion runner needs no pnpm install.
set -euo pipefail
version=$(node -p "require('./package.json').version")
out=dist/release
test -s "$out/compose.yaml"
for dependency in lucide-react @fontsource-variable/inter @fontsource-variable/source-serif-4; do
  grep -Fq "## $dependency - " dist/third-party.txt
done
cp dist/third-party.txt "$out/studio-third-party.txt"
cp openapi.json LICENSE LICENSE-APACHE NOTICE docs/{UPGRADES,CLUSTER,apple-sync}.md docs/images/recovery.webp "$out/"
sed 's|](docs/|](|g' CHANGELOG.md > "$out/CHANGELOG.md"
node tools/release.ts --notes > "$out/RELEASE-NOTES.md"
node tools/client-kit.ts
git archive --prefix="lifebase-$version/" --format=tar.gz -o "$out/lifebase-$version-source.tar.gz" "${GITHUB_SHA:-HEAD}"
sed 's|images/recovery.webp|recovery.webp|' docs/OBSERVABILITY.md > "$out/OBSERVABILITY.md"
node --import tsx tools/check-release-links.ts
tar -czf "$out/observability.tar.gz" -C deploy observability
tar -czf "$out/cluster.tar.gz" -C deploy cluster.compose.yaml cluster-code.compose.yaml cluster.conf kubernetes -C ../docs CLUSTER.md
for archive in "$out"/*.tar.gz; do tar -tzf "$archive" >/dev/null; done
