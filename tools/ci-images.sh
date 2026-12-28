#!/usr/bin/env bash
# Runs on a disposable GitHub-hosted runner. Keep the tested image on the
# same Docker daemon for Compose, kind, Trivy, SBOM generation and promotion.
set -euo pipefail
[[ "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
[[ "$ARCH" == amd64 || "$ARCH" == arm64 ]]
image="lifebase:$ARCH"
summary() { echo "$*" >> "$GITHUB_STEP_SUMMARY"; }
available() { df -Pk / | awk 'NR == 2 {print $4}'; }
if (( $(available) < 24 * 1024 * 1024 )); then
  sudo rm -rf /usr/local/lib/android /usr/share/dotnet
fi
df -h /

build() {
  local scope="lifebase-$ARCH-$1" mode=$2 start=$SECONDS log="$RUNNER_TEMP/$1.log"
  shift 2
  local cache=(--cache-from "type=gha,version=2,scope=$scope")
  # Refresh OS packages on the scheduled build even if no sources changed.
  if [[ "$GITHUB_EVENT_NAME" == schedule && "$mode" == max ]]; then
    cache+=(--no-cache-filter 'filesystem,pgtools,runtime')
  fi
  if [[ "$GITHUB_REF" == refs/heads/main && "$GITHUB_REF_PROTECTED" == true &&
        "$GITHUB_REPOSITORY" == dillonbrowne/lifebase ]]; then
    cache+=(--cache-to "type=gha,version=2,scope=$scope,mode=$mode,ignore-error=true,timeout=3m")
  fi
  docker buildx build --load --provenance=false --progress=plain "${cache[@]}" "$@" 2>&1 | tee "$log"
  local hits
  hits=$(grep -cE '^#[0-9]+ CACHED$' "$log" || true)
  summary "BuildKit: $scope, $hits cached steps, $((SECONDS - start))s"
}

kind() { "$RUNNER_TEMP/kind" "$@" --name chart; }
cluster() {
  curl -fsSL --retry 3 -o "$RUNNER_TEMP/kind" https://github.com/kubernetes-sigs/kind/releases/download/v0.33.0/kind-linux-amd64
  echo "aee6151561422756b764a4ae28e7f44cda5af5a9eead3cc9985112b1de8d8e0d  $RUNNER_TEMP/kind" | sha256sum -c
  chmod +x "$RUNNER_TEMP/kind"
  kind create cluster --wait 120s --image kindest/node:v1.35.8@sha256:07b2536e30b803ed61d1677a79df6115f798ce64c80f9e22f6ed45afd09323c0
}

# Independent projects, ports and namespaces. Explicitly wait for every
# background check so neither a slow failure nor a fast failure is lost.
chart_check() {
  local start=$SECONDS
  local args=()
  if [[ -n "${1:-}" ]]; then
    mkdir "$RUNNER_TEMP/previous"
    git archive "$1" deploy/helm/lifebase | tar -x -C "$RUNNER_TEMP/previous"
    kind load docker-image lifebase:previous
    args+=(--previous-chart "$RUNNER_TEMP/previous/deploy/helm/lifebase" --previous-image lifebase:previous)
  else
    kind load docker-image "$image"
  fi
  node tools/chart-check.mjs --context kind-chart --image "$image" "${args[@]}"
  summary "Helm ${1:-install}: $((SECONDS - start))s"
}
compose() {
  local start=$SECONDS
  node --import tsx tools/image-check.mjs "$image" "$@"
  summary "Compose ${1:-install}: $((SECONDS - start))s"
}

# Upgrade the exact published bytes. The chart's embedded digest must select
# the same multi-platform image as the Compose baseline.
published_upgrade() {
  local version=$1 digest=$2 checksum=$3 start=$SECONDS
  local repo=ghcr.io/dillonbrowne/lifebase archive="$RUNNER_TEMP/lifebase-$version.tgz"
  docker pull "$repo@$digest"
  compose "$repo@$digest"
  if [[ "$ARCH" == amd64 ]]; then
    helm pull oci://ghcr.io/dillonbrowne/charts/lifebase --version "$version" -d "$RUNNER_TEMP"
    echo "$checksum  $archive" | sha256sum -c -
    tar -xzOf "$archive" lifebase/values.yaml | grep -Fx "  digest: $digest"
    node tools/chart-check.mjs --context kind-chart --image "$image" \
      --previous-chart "$archive" --previous-image "$repo:$version"
  fi
  summary "Upgrade from $version: $((SECONDS - start))s"
}
scan() {
  local start=$SECONDS
  if [[ "$GITHUB_EVENT_NAME" == workflow_dispatch ]]; then
    # Review all severities, including unfixed advisories. Never archive secret matches.
    trivy image --image-src docker --cache-dir "$RUNNER_TEMP/trivy" --timeout 10m \
      --scanners vuln --format json "$image" |
      jq -e 'select(.Metadata.OS.Family == "wolfi" and any(.Results[]; .Class == "os-pkgs") and any(.Results[]; .Class == "lang-pkgs")) |
        [.Results[] | .Vulnerabilities[]? | {VulnerabilityID, PkgName, InstalledVersion, FixedVersion, Severity, Status}]' > "vulnerabilities-$ARCH.json"
    jq 'group_by(.Severity) | map({severity: .[0].Severity, count: length})' "vulnerabilities-$ARCH.json"
    trivy image --image-src docker --cache-dir "$RUNNER_TEMP/trivy" --timeout 10m \
      --scanners secret --exit-code 1 "$image"
  else
    trivy image --image-src docker --cache-dir "$RUNNER_TEMP/trivy" --timeout 10m \
      --scanners vuln,secret --severity CRITICAL,HIGH --ignore-unfixed --exit-code 1 "$image"
  fi
  summary "Trivy vulnerabilities and secrets: $((SECONDS - start))s"
}

docker pull pgvector/pgvector:pg17@sha256:5b07d56d9dff59b4dcfa6bb385f1870c9c4a2f30389bab4444e8d361e0739061 &
pg=$!
if [[ "$ARCH" == amd64 ]]; then
  cluster &
  setup=$!
fi
build runtime max --build-arg REVISION="$GITHUB_SHA" \
  --build-arg VERSION="$(node -p "require('./package.json').version")" -t "$image" .
scan &
scanner=$!
wait "$pg"
compose &
smoke=$!
if [[ "$ARCH" == amd64 ]]; then
  wait "$setup"
  trap 'kind delete cluster' EXIT
  chart_check &
  chart=$!
fi
base=
if [[ "$GITHUB_EVENT_NAME" == schedule || "$GITHUB_EVENT_NAME" == workflow_dispatch ]]; then
  base=$(node tools/release.ts --baseline)
  git archive "$base" | build "baseline-$base" min -t lifebase:previous -
fi
wait "$scanner"
wait "$smoke"
if [[ "$ARCH" == amd64 ]]; then wait "$chart"; fi
if [[ -n "$base" ]]; then
  compose lifebase:previous &
  upgrade=$!
  if [[ "$ARCH" == amd64 ]] && git cat-file -e "$base:deploy/helm/lifebase" 2>/dev/null; then
    chart_check "$base"
  fi
  wait "$upgrade"
  if [[ "$GITHUB_EVENT_NAME" == workflow_dispatch ]]; then
    # The signed pre-RC build is a second baseline, distinct from the historical one.
    public=ghcr.io/dillonbrowne/lifebase@sha256:6a546aa3083bfd71164f7057bf1f8a8f439f95a5e6098ebc711cbec215036842
    docker pull "$public"
    compose "$public"
    published_upgrade 2026.12.0-rc.1 \
      sha256:b4e8343f65a157577d581c8424fee0d17dd384b95bd76f11f1d158ce219bd821 \
      b1c68b185c99d9eb4fb9fe44e00a48dd0173a62f6976d9753e410c40cb1c542b
    published_upgrade 2026.12.0-rc.2 \
      sha256:468c5912d5d013b9cba71675f10d0aca421e99a27d59da0636d6893bf2e7ac65 \
      6045c46126841ba282adddec101f3617b0d7a7439d41ccd3d2bad8eaed0b80b9
    published_upgrade 2026.12.0-rc.3 \
      sha256:73473d498859961df58190fb7f317befaa0037515997ee4a133c5d378e1f27fa \
      7fa96abf55f043ee3467fb48c1d8dd85522a114ec0dd63699ad64a73ad107a7f
    published_upgrade 2026.12.0-rc.4 \
      sha256:48be4a3d268c1afdbc84ab3e3e8ec76ed54c9297ea872127bd491b5b2e5bf3a9 \
      ed36e1e2a475021a204b26ad664d0573570aa7c90d06f5f6834c3135eef764b8
    published_upgrade 2026.12.0-rc.5 \
      sha256:2915ce34eac4b1ac340a654cb28722983b72c0d7ef26ff35710ba4870e0a8ed5 \
      7f211453e0fd04c8d60371c260b3952cb042cad84bc03ad1b78941b6f5d20636
  fi
fi
if (( $(available) < 8 * 1024 * 1024 )); then
  if [[ -n "$base" ]]; then docker image rm lifebase:previous; fi
  docker buildx prune --all --force
fi
df -h /
