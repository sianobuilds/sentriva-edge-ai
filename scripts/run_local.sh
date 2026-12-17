#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PYTHONPYCACHEPREFIX="$PWD/.cache/pycache"
if ! test -x build/sentriva-engine || ! test -f frontend/dist/index.html; then
    if test "$(uname -s)" = Darwin; then
        bash scripts/bootstrap_macos.sh
    else
        printf '%s\n' 'Use docker compose up --build on Linux, or build the native dependencies with CMake.' >&2
        exit 1
    fi
fi
if ! test -f models/fp32/sentriva-ssdlite.onnx || ! test -f models/int8/sentriva-ssdlite-qdq.onnx; then
    .venv/bin/python scripts/run_ai_pipeline.py --quick
elif ! test -f demo/videos/logistics-replay.jsonl || ! test -f demo/videos/logistics.webm; then
    .venv/bin/python scripts/download_demo.py --replay
fi
exec .venv/bin/python -m uvicorn backend.app.main:app --host 127.0.0.1 --port "${SENTRIVA_PORT:-8765}" --ws websockets
