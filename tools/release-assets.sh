#!/usr/bin/env bash
# Build installation assets in read-only CI; the promotion runner needs no pnpm install.
set -euo pipefail
# Keep macOS extended attributes and AppleDouble sidecars out of local rehearsals.
export COPYFILE_DISABLE=1
version=$(node -p "require('./package.json').version")
out=dist/release
test -s "$out/compose.yaml"
for dependency in lucide-react @fontsource-variable/inter @fontsource-variable/source-serif-4; do
  grep -Fq "## $dependency - " dist/third-party.txt
done
cp dist/third-party.txt "$out/studio-third-party.txt"
cp openapi.json LICENSE NOTICE docs/apple-sync.md docs/images/recovery.webp "$out/"
for guide in CLUSTER UPGRADES BACKUPS; do
  # The website points to the published version. Bundles must verify their own tag.
  sed -e 's|](\.\./deploy/helm/lifebase/README.md|](HELM.md|g' \
      -e "s/^TAG=v.*/TAG=v$version/" "docs/$guide.md" > "$out/$guide.md"
done
cp deploy/helm/lifebase/values.yaml "$out/helm-defaults.yaml"
sed -e 's|](values.yaml)|](helm-defaults.yaml)|g' \
    -e "/^helm /s/--version [0-9][0-9a-z.-]*/--version $version/" \
    -e 's|](https://github.com/dillonbrowne/lifebase/blob/main/docs/CLUSTER.md|](CLUSTER.md|g' \
    -e 's|](https://github.com/dillonbrowne/lifebase/blob/main/.env.example)|](env.example)|g' \
    deploy/helm/lifebase/README.md > "$out/HELM.md"
sed 's|](docs/|](|g' CHANGELOG.md > "$out/CHANGELOG.md"
node tools/release.ts --notes > "$out/RELEASE-NOTES.md"
node tools/client-kit.ts
git archive --prefix="lifebase-$version/" --format=tar.gz -o "$out/lifebase-$version-source.tar.gz" "${GITHUB_SHA:-HEAD}"
sed 's|images/recovery.webp|recovery.webp|' docs/OBSERVABILITY.md > "$out/OBSERVABILITY.md"
node --import tsx tools/check-release-links.ts
tar -czf "$out/observability.tar.gz" -C deploy observability
tar -czf "$out/cluster.tar.gz" -C deploy cluster.compose.yaml cluster-code.compose.yaml cluster-auth.compose.yaml config.example.yaml config.schema.json cluster.conf -C "../$out" CLUSTER.md UPGRADES.md BACKUPS.md HELM.md helm-defaults.yaml env.example
for archive in "$out"/*.tar.gz; do tar -tzf "$archive" >/dev/null; done
