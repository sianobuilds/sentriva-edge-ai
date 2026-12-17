#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
tag=${1:-sentriva-edge-ai:local}
python=${SENTRIVA_PYTHON:-python3}
mode=${2:-}
if [[ "$mode" == --public-replay ]]; then
    export SENTRIVA_SESSION_SECRET
    SENTRIVA_SESSION_SECRET=$("$python" -c 'import secrets; print(secrets.token_hex(32))')
    container=$(docker run --detach --publish 127.0.0.1::8000 --env SENTRIVA_SESSION_SECRET "$tag")
else
    container=$(docker run --detach --publish 127.0.0.1::8000 "$tag")
fi
trap 'docker rm -f "$container" >/dev/null' EXIT
endpoint=$(docker port "$container" 8000/tcp)
smoke=("$python" scripts/smoke_deployment.py "http://$endpoint")
if [[ -n "$mode" ]]; then smoke+=("$mode"); fi
if ! "${smoke[@]}"; then
    docker logs "$container" >&2
    exit 1
fi
