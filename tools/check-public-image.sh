#!/usr/bin/env bash
# Fetch the index as an anonymous GHCR client. An empty DOCKER_CONFIG can
# hide user-installed Buildx plugins, so don't depend on Buildx here.
set -euo pipefail
tag=${1:?Expected an image tag}
digest=${2:?Expected the signed index digest}
[[ "$tag" =~ ^[a-z0-9][a-z0-9.-]{0,127}$ && "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]
repository=dillonbrowne/lifebase
image=ghcr.io/$repository
config=$(mktemp -d)
trap 'rm -rf "$config"' EXIT
export DOCKER_CONFIG="$config"
unset DOCKER_AUTH_CONFIG
printf '%s\n' '{"auths":{}}' > "$config/config.json"
fetch_index() {
  local token
  token=$(curl -qfsS --max-time 20 "https://ghcr.io/token?service=ghcr.io&scope=repository:$repository:pull" |
    jq -er '.token | select(type == "string" and length > 0)') || return 1
  curl -qfsS --max-time 20 -H "Authorization: Bearer $token" \
    -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json' \
    "https://ghcr.io/v2/$repository/manifests/$tag" -o "$config/index.json"
}
wait_seconds=${PUBLIC_IMAGE_WAIT:-0}
[[ "$wait_seconds" =~ ^[0-9]{1,4}$ ]]
deadline=$((SECONDS + 10#$wait_seconds))
until fetch_index; do
  if (( SECONDS >= deadline )); then
    echo "Anonymous access failed. Check package visibility and retry this script with $tag $digest." >&2
    exit 1
  fi
  sleep 15
done
actual=$(shasum -a 256 "$config/index.json")
test "sha256:${actual%% *}" = "$digest"
jq -e '[.manifests[].platform | select(.os == "linux") | .architecture] | sort == ["amd64","arm64"]' "$config/index.json"
docker pull "$image@$digest"
echo "Anonymous pull verified: $image@$digest"
