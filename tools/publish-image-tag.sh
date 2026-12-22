#!/usr/bin/env bash
# The registry workflow serializes publishers and validates VERSION first.
set -euo pipefail
case "$IMAGE_ONLY" in
  true)  [[ "$GITHUB_SHA" =~ ^[a-f0-9]{40}$ && "$IMAGE_TAG" == "sha-$GITHUB_SHA" ]] ;;
  false) [[ "$IMAGE_TAG" == "$VERSION" ]] ;;
  *) exit 1 ;;
esac
[[ "$RELEASE_DIGEST" =~ ^sha256:[a-f0-9]{64}$ ]]
ref="$IMAGE:$IMAGE_TAG"
inspect() { docker buildx imagetools inspect "$ref" --format '{{.Manifest.Digest}}'; }
if existing=$(inspect 2>lookup.log); then
  test "$existing" = "$RELEASE_DIGEST" || { echo "::error::Refusing to move $ref"; exit 1; }
else
  # Authentication, network and other lookup errors must never authorize a push.
  grep -Fxq "ERROR: $ref: not found" lookup.log || { cat lookup.log >&2; exit 1; }
  docker buildx imagetools create -t "$ref" "$IMAGE@$RELEASE_DIGEST"
  test "$(inspect)" = "$RELEASE_DIGEST"
fi
