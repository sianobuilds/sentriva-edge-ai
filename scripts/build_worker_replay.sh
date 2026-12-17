#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm --prefix frontend run build -- --mode replay --outDir ../deployment/cloudflare/site --emptyOutDir
"${SENTRIVA_PYTHON:-.venv/bin/python}" scripts/prepare_worker_replay.py
