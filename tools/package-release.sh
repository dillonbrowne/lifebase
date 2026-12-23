#!/usr/bin/env bash
# Same final assembly on the read-only rehearsal and the promotion runner.
set -euo pipefail
version=$(node -p "require('./package.json').version")
image="ghcr.io/dillonbrowne/lifebase@${RELEASE_DIGEST:?Missing index digest}"
out=dist/release
chart="$out/lifebase-$version.tgz"
test ! -e "$out/SHA256SUMS"
test ! -e dist/chart
for arch in amd64 arm64; do
  sbom="sbom-$arch.spdx.json"
  jq -e '.spdxVersion and (.packages | length > 0)' "images/$sbom"
  cp "images/$sbom" "$out/"
done
cp -R deploy/helm/lifebase dist/chart
sed "/^helm /s/--version [0-9][0-9a-z.-]*/--version $version/" deploy/helm/lifebase/README.md > dist/chart/README.md
cp LICENSE NOTICE dist/chart/
node tools/release.ts --pin
helm package dist/chart --destination "$out"
tar -xzOf "$chart" lifebase/values.yaml | cmp dist/chart/values.yaml -
tar -xzOf "$chart" lifebase/LICENSE | cmp LICENSE -
helm template lifebase "$chart" -f dist/chart/ci/default-values.yaml |
  awk -v image="$image" '$1=="image:" {gsub(/"/,"",$2); if ($2!=image) exit 1; n++} END {if (n<3) exit 1}'
LIFEBASE_PASSWORD=fixture POSTGRES_PASSWORD=fixture docker compose --env-file /dev/null \
  -f "$out/compose.yaml" --profile code config --format json |
  jq -e --arg image "$image" '.services | all(.lifebase, .sandbox; .image == $image and (has("build") | not))'
cd "$out"
echo "$image" > image.txt
sha256sum ./* > SHA256SUMS
sha256sum -c SHA256SUMS
