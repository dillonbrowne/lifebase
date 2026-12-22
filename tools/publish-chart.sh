#!/usr/bin/env bash
set -euo pipefail
test "$CHART" = ghcr.io/dillonbrowne/charts/lifebase
test "$VERSION" = "$(node -p "require('./package.json').version")"
archive="dist/release/lifebase-$VERSION.tgz"
tar -xzOf "$archive" lifebase/values.yaml | grep -Fqx "  digest: $RELEASE_DIGEST"
helm registry login ghcr.io -u "$GITHUB_ACTOR" --password-stdin <<< "$GH_TOKEN"
mkdir published
pull() { helm pull "oci://$CHART" --version "$VERSION" -d published > chart.log 2>&1; }
staged=${1:-}
if [[ -n "$staged" ]]; then
  # Recovery can only tag the previously uploaded, attested manifest.
  node tools/tag-chart.ts "$staged"
elif ! pull; then
  grep -Eiq 'not found|manifest unknown|name unknown|404' chart.log || { cat chart.log >&2; exit 1; }
  if ! helm push "$archive" "oci://${CHART%/*}" > push.log 2>&1; then
    cat push.log >&2
    staged=$(sed -nE 's/^Error: failed to perform "Tag" on destination: (sha256:[0-9a-f]{64}): not found$/\1/p' push.log)
    test -n "$staged"
    node tools/tag-chart.ts "$staged"
  fi
fi
if [[ ! -f "published/lifebase-$VERSION.tgz" ]]; then
  pull || { cat chart.log >&2; exit 1; }
fi
cmp "$archive" "published/lifebase-$VERSION.tgz"
digest=$(sed -n 's/^Digest: //p' chart.log)
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]
[[ -z "$staged" || "$digest" == "$staged" ]]
cosign sign --yes "$CHART@$digest"
cosign verify --certificate-identity-regexp '^https://github\.com/dillonbrowne/lifebase/\.github/workflows/(ci|publish)\.yml@refs/heads/main$' --certificate-oidc-issuer https://token.actions.githubusercontent.com "$CHART@$digest"
