#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

if [ ! -f "backend/.venv/bin/python" ]; then
  python3 -m venv backend/.venv
  backend/.venv/bin/pip install -r backend/requirements.txt
fi

if [ ! -f "frontend/dist/index.html" ]; then
  (cd frontend && npm install && npm run build)
fi

echo "Starting BeatSlot Studio at http://127.0.0.1:8000"
export PYTHONPATH="$ROOT/backend"
backend/.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
