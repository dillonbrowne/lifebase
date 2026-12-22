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
    # Exercise the actual public RC1 bytes, including its chart's image pin.
    rc1=ghcr.io/dillonbrowne/lifebase@sha256:b4e8343f65a157577d581c8424fee0d17dd384b95bd76f11f1d158ce219bd821
    docker pull "$rc1"
    compose "$rc1"
    if [[ "$ARCH" == amd64 ]]; then
      archive="$RUNNER_TEMP/lifebase-2026.12.0-rc.1.tgz"
      helm pull oci://ghcr.io/dillonbrowne/charts/lifebase --version 2026.12.0-rc.1 -d "$RUNNER_TEMP"
      echo "b1c68b185c99d9eb4fb9fe44e00a48dd0173a62f6976d9753e410c40cb1c542b  $archive" | sha256sum -c -
      node tools/chart-check.mjs --context kind-chart --image "$image" \
        --previous-chart "$archive" --previous-image "${rc1%@*}:2026.12.0-rc.1"
    fi
  fi
fi
if (( $(available) < 8 * 1024 * 1024 )); then
  if [[ -n "$base" ]]; then docker image rm lifebase:previous; fi
  docker buildx prune --all --force
fi
df -h /
