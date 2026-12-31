#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
if [ ! -d .venv ]; then
  for candidate in python3.13 python3.12 python3.11 python3; do
    if command -v "$candidate" >/dev/null 2>&1; then "$candidate" -m venv .venv; break; fi
  done
fi
source .venv/bin/activate
python -m pip install -r requirements-transcription.txt
if ! command -v ffprobe >/dev/null 2>&1; then echo "FFmpeg not available. On macOS run: brew install ffmpeg"; fi
if command -v ollama >/dev/null 2>&1; then
  echo "Installed Ollama models:"
  ollama list || echo "Open the Ollama app or run ollama serve."
else echo "Install Ollama from https://ollama.com/download and start it."
fi
echo "AI dependencies installed. Return to start.command."
