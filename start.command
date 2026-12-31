#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
if [ ! -d .venv ]; then
  PYTHON=""
  for candidate in python3.13 python3.12 python3.11 python3; do
    if command -v "$candidate" >/dev/null 2>&1; then PYTHON="$candidate"; break; fi
  done
  if [ -z "$PYTHON" ]; then echo "Install Python 3.12 or 3.13 first."; exit 1; fi
  "$PYTHON" -m venv .venv
fi
source .venv/bin/activate
python -m pip install -r requirements.txt
echo "Learnforge is starting at http://127.0.0.1:8765"
echo "Keep this terminal open for local processing and reminders."
(sleep 2; if command -v open >/dev/null 2>&1; then open http://127.0.0.1:8765; fi) &
exec python app.py
