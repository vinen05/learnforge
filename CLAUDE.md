# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Run the server:
./start.command                               # macOS helper (creates .venv, opens browser)
# Manual (all platforms):
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python app.py                                 # serves on 127.0.0.1:8765

# Tests:
python -m unittest discover -s tests -v      # run all Python tests
python -m unittest tests.test_app.TestLocal.test_demo_quizzes_and_progress  # single test
node tests/test_frontend.js                    # frontend DOM smoke check (requires Node.js)

# Data and recovery:
export LEARNFORGE_DATA=/path/to/data         # override default ./data directory
# Pause/resume: use the UI → Pause generation / Continue generation
# Automatic recovery: enabled by default; recovered on server restart

# FFmpeg for imports:
brew install ffmpeg
```

## High-level code architecture

This is a **local, single-user FastAPI video-learning studio**. Key design principles:

- **State lives entirely in one JSON payload blob per course** in SQLite (`data/learnforge.sqlite3`). Two tables only: `courses(id, payload TEXT)` and `settings(key, value TEXT)`. No per-field columns except a generated index on `json_extract(payload,'$.status')`.

- **AI generation pipeline**: Course status flows `queued → transcribing → generating → ready` (or `paused / error / retry_wait`). A single `GENERATION_LOCK` ensures one course generates at a time. The `scheduler_loop` thread claims one due course and runs `job(cid)` which does transcription → window planning → per-day lesson generation. Each completed day is saved atomically to the payload immediately, so a course is always resumable and never double-appends.

- **AI provider adapters** (`providers.py`): Pydantic models for provider config; `classify_failure`/`ProviderFailure` classifies HTTP errors into retryable vs permanent; `generate()` calls Ollama native or OpenAI-compatible endpoints and validates lesson JSON with two retries; `models()` discovers available models.

- **Failover & recovery** (`failover.py`, `recovery.py`): `Router` tries models in frozen approved order; `durable mode` persists per-model cooldown timestamps + retry schedule into `ai_route_state` in payload and raises `RetryLater` to free the worker slot. Consent rules: remote (non-localhost/LAN) providers only receive transcript text with explicit per-course consent; native Ollama discovery never targets cloud models.

- **Lesson Content schema** (`LessonContent`): Each lesson has objectives, notes (with optional starter reference code), 3–5 exercises (title, task, hint, criteria), a project milestone, and 10 distinct MCQs with four options and explanations. `Exercise` model validates distinct options; `Question` validates distinct questions.

- **Frontend** (`static/`): Vanilla-JS SPA, no build step. Three files (`index.html`, `style.css`, `app.js`) served directly from disk. Icon system uses inline SVG sprite. Font system uses Inter/JetBrains Mono variable fonts (self-hosted in `static/fonts/`). Course list filter state (`courseView`: `'ready'`, `'progress'`, or `'all'`); completed view shows only `status==='ready'` courses; in-progress shows everything else.

- **Assets**: Tabler Icons (60+ icons in `static/icons/tabler-sprite.svg`), Inter variable fonts, JetBrains Mono for code blocks. Run `scripts/download-assets.sh` to update icons/fonts.

- **Exercise scratchpad**: Learners save code in a textarea per exercise; the app stores `code` in `progress[day]`. The code is never executed (security); the practice lab UI shows a `Show hint` details element and supports code save persistence. The `/api/courses/{cid}/check-exercise` endpoint provides a static heuristic plausibility check (strips markdown fences, reports empty/comment-only/print-only/stub code and Python syntax errors, but never executes).

- **Data invariants**: Middleware blocks non-localhost Host headers (anti DNS-rebinding); server binds only `127.0.0.1`. Provider validation rejects non-LAN HTTP endpoints, credentials-in-URL, and malformed API keys. The validation exception handler strips request bodies from `/api/providers*` errors so API keys never leak into 422 responses. `public()` redacts `api_key` before any profile is returned to the browser. `parse_content` extracts exactly one schema-shaped JSON object from model output (strips thinking blocks, fenced JSON) — don't loosen to arbitrary JSON.

- **Commands overview**:
  - `./start.command` — sets up venv, installs deps, opens browser to http://127.0.0.1:8765
  - `python app.py` — run the server manually on all platforms
  - Tests: `python -m unittest discover -s tests -v`; single test via `python -m unittest tests.test_app.TestLocal.test_demo_quizzes_and_progress`; frontend smoke: `node tests/test_frontend.js`
  - Env vars: `LEARNFORGE_DATA` (default `./data`), `LEARNFORGE_MAX_UPLOAD_GB` (default 8), `LEARNFORGE_MAX_PLAYLIST_VIDEOS` (default 1000)
## Recent improvements (CourseIt-inspired)

- **UI/UX polish**: YouTube player now has play/pause, ±10s seek, playback-speed selector (0.75x–2x), PiP and fullscreen controls; keyboard shortcuts (Space, ←/→, N/P, F); skeleton loaders; moment-linked quiz replay.
- **Moment-linked quizzes**: each MCQ carries a `timestamp` (seconds) aligned to the source moment; wrong answers show a "Replay moment" button that seeks the player.
- **Placement test**: `/api/courses/{cid}/placement` samples questions across lessons and skips mastered days; outline marks them as skipped.
- **Daily learning plan**: "Study today" card on the course page and dashboard with estimated time and Start buttons.
- **Notes**: free-form per-lesson notes auto-save; pinned notes to source moments (`progress.pinned_notes:[{timestamp,text}]`); "Replay pinned note" seek button in notes panel; export markdown (`GET /api/courses/{cid}/export?fmt=md`).
- **Library & analytics**: course momentum (streaks, XP, badges, certificate), weekly summary.
- **Generation robustness**: ETA surfaced in the status box (per-day `ai_timings`); "Regenerate day" button in the lesson footer (`POST /api/courses/{cid}/regenerate/{day}`) rewrites one lesson in place via a worker thread that reuses the approved provider route; "Show planned generation structure" preview (`GET /api/courses/{cid}/generation-preview`) splits cached source into days without generating.

## Agent Team for Faster Development

This project has a specialized team of AI agents in `agents/`:

| Agent | Description |
|-------|-------------|
| `learnlab-architect` | System design, invariants, cross-component integration |
| `learnlab-backend` | FastAPI routes, SQLite payload, generation pipeline |
| `learnlab-frontend` | Vanilla JS SPA, video player, lesson UI |
| `learnlab-qa` | Test coverage, security, edge cases |
| `learnlab-ai` | Lesson generation quality, AI providers |

Simply describe your task - I'll route to the appropriate agent automatically.
