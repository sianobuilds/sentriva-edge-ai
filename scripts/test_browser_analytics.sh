#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
"${SENTRIVA_PYTHON:-.venv/bin/python}" scripts/prepare_replay_analytics.py
frontend/node_modules/.bin/tsc --target ES2022 --module commonjs --strict --outDir .cache/analytics-replay/js frontend/src/replay/engine.ts frontend/src/replay/session.ts
node tests/replay/compare-native.cjs
