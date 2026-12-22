#!/usr/bin/env bash
# Start with an empty Docker config so a publisher login cannot mask a private package.
set -euo pipefail
tag=${1:?Expected an image tag}
digest=${2:?Expected the signed index digest}
[[ "$tag" =~ ^[a-z0-9][a-z0-9.-]{0,127}$ && "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]
image=ghcr.io/dillonbrowne/lifebase
config=$(mktemp -d)
trap 'rm -rf "$config"' EXIT
export DOCKER_CONFIG="$config"
unset DOCKER_AUTH_CONFIG
printf '%s\n' '{"auths":{}}' > "$config/config.json"
deadline=$((SECONDS + ${PUBLIC_IMAGE_WAIT:-0}))
until actual=$(docker buildx imagetools inspect "$image:$tag" --format '{{.Manifest.Digest}}'); do
  if (( SECONDS >= deadline )); then
    echo "Anonymous access failed. Check package visibility and retry this script with $tag $digest." >&2
    exit 1
  fi
  sleep 15
done
test "$actual" = "$digest"
docker buildx imagetools inspect "$image@$digest" --raw |
  jq -e '[.manifests[].platform | select(.os == "linux") | .architecture] | sort == ["amd64","arm64"]'
docker pull "$image@$digest"
echo "Anonymous pull verified: $image@$digest"
