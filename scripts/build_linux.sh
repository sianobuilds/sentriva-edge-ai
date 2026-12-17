#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
platform=${1:-linux/amd64}
target=${2:-local}
tag=${3:-sentriva-edge-ai:local}
case "$platform" in linux/amd64|linux/arm64) ;; *) echo 'Use linux/amd64 or linux/arm64' >&2; exit 2 ;; esac
case "$target" in
    local) ;;
    cloudflare)
        test "$platform" = linux/amd64 || { echo 'Cloudflare requires linux/amd64' >&2; exit 2; }
        "${SENTRIVA_PYTHON:-python3}" scripts/prepare_public_bundle.py ;;
    *) echo 'Use local or cloudflare' >&2; exit 2 ;;
esac
docker buildx build --load --platform "$platform" --target "$target" -f deployment/Dockerfile -t "$tag" .
