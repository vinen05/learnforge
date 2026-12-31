# Learnforge — Local Video Learning Studio

A self-hosted, CourseIt-inspired learning workspace. The app stores study data and imported video files in the local project directory. There is no hosted Learnforge backend or account. Optional AI providers can receive transcript text when you explicitly allow it. Free local inference is available through Ollama. The included **FastAPI: 21-day practical bootcamp** provides 210 authored MCQs with explanations, labs, milestones, and timestamped YouTube lessons (Days 20–21 are independent capstones).

## Start on macOS (Apple Silicon)

Recommended Python 3.12 or 3.13 and macOS Terminal. Use Ollama, FreeLLMAPI, or an OpenAI-compatible AI endpoint. FFmpeg is only required for local video/audio imports. The user interface runs at `http://127.0.0.1:8765`. Do not expose the server on the public internet; it is built for a single local user, not multi-user authentication.

1. Unzip the project. Open Terminal in `learnforge`. For YouTube-only use, skip steps 2 and 4 (FFmpeg and Whisper).
2. Install FFmpeg (only needed for imports):
   ```bash
   brew install ffmpeg
   ```
3. For local inference, open Ollama, already installed on many local AI systems, or install it from https://ollama.com/download. If using the CLI, start `ollama serve` in a separate terminal only if it isn't already running. Check existing models:
   ```bash
   ollama list
   ```
   Use an existing model such as `qwen2.5-coder:7b` or `qwen3:8b` (a stronger instruction model may produce better structured output). If not installed:
   ```bash
   ollama pull qwen2.5-coder:7b
   ```
4. For automatic speech transcription:
   ```bash
   chmod +x setup-ai.command start.command
   ./setup-ai.command
   ```
   This installs faster-whisper and the core dependencies. The Whisper model weights are downloaded the first time the selected size is used. If you attach timed SRT/VTT captions to a single video, you can skip installing Whisper.
5. Launch:
   ```bash
   ./start.command
   ```
   If the browser does not open automatically, visit http://127.0.0.1:8765. Keep the Terminal/server running when processing or using native reminders.

Manual start (all platforms):
```bash
python3 -m venv .venv
source .venv/bin/activate     # Windows PowerShell: .venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python app.py
```
For audio transcription: `python -m pip install -r requirements-transcription.txt`. Install FFmpeg separately. Ollama is optional if another configured provider handles generation.

## Choose your AI provider

Open **AI providers** in the sidebar. The built-in Ollama profile is ready to use if Ollama is running. You can save multiple profiles, test their model list, and choose a provider and model at course import or when resuming a failed job.

| Provider type | Default base API URL | Protocol |
| --- | --- | --- |
| Ollama (local) | `http://127.0.0.1:11434` | Native Ollama |
| FreeLLMAPI | `http://127.0.0.1:31415/v1` | OpenAI-compatible |
| OpenAI | `https://api.openai.com/v1` | OpenAI-compatible |
| OpenRouter | `https://openrouter.ai/api/v1` | OpenAI-compatible |
| OpenAI-compatible | `http://127.0.0.1:8080/v1` | Your own endpoint (e.g. LM Studio, a local gateway, or a compatible cloud API) |

### FreeLLMAPI setup

1. Start your FreeLLMAPI macOS app/gateway. If your gateway uses another port, use its actual API base URL.
2. Open Learnforge → **AI providers** → select **FreeLLMAPI**.
3. Enter the base URL shown above and the bearer API key configured in your gateway. Do not paste your API key into a course title or transcript.
4. Select **Save provider**, then **Test / list models**. The app calls the gateway's model-list endpoint with the configured authorization. If listing is unavailable but chat completions work, manually enter the exact model ID in the course import.
5. Open **New course** and select your saved FreeLLMAPI profile. Choose a model from the model suggestions or enter its ID (e.g. `auto`, if your gateway lists it). Check the transcript-sharing consent, then generate.
6. Configure approved alternatives in **Auto failover** (see below). If the model returns invalid JSON, hits a quota or times out, Learnforge can automatically switch and continue with the next available model. If every choice hits a temporary limit, the course queues a durable automatic retry. Permanent configuration or source errors remain actionable and resumable.

For a separate Ollama instance on a private network, add a new **Ollama** profile, e.g. `http://192.168.1.104:11434` (adjust to your machine). Native Ollama discovery excludes identified cloud models. A generic compatible endpoint is treated as a gateway/API even if hosted locally, because it may forward to cloud models.

**Privacy and costs:** Learnforge transcribes locally and sends only the selected timestamped transcript window, course title and short prior lesson context to the chosen generation provider (not the uploaded video/audio file, personal notes, or code scratchpad). FreeLLMAPI and other gateways may route to external services. Their account limits, privacy terms and charges apply; cloud providers are optional. There is no silent cloud fallback. API keys are stored in the local SQLite database, not returned to the browser; they are not encrypted at rest. Protect and back up the data directory. A model-list test does not guarantee completion support or model quality. A profile linked to an existing course cannot be deleted or pointed at another endpoint; add a new profile and switch on resume instead.

## Automatic AI failover and durable recovery (V5)

Use **Auto failover** in the sidebar to configure an ordered fallback chain once, then generate courses unattended. The default course UI enables auto failover, installed local Ollama discovery and automatic recovery. Existing active jobs are automatically recovered when the updated server restarts. You can enable recovery even if you use only one provider.

### Example for FreeLLMAPI + Ollama

1. In **AI providers**, save your FreeLLMAPI profile and, if needed, a separate LAN Ollama profile. Test/list their models.
2. In **Auto failover**, add exact provider/model pairs in priority order. For example, if these IDs appear in your respective model lists:

   | Priority | Provider | Model |
   | --- | --- | --- |
   | Primary (selected at course creation) | FreeLLMAPI | `auto` |
   | 1 | FreeLLMAPI | `fusion` |
   | 2 | Ollama | `qwen3:8b` |
   | 3 | Ollama | `qwen2.5-coder:7b` |
   | 4 | Another configured compatible provider | Its exact approved model ID |

   The model IDs are examples, not guaranteed to exist on your machines. Use **Load model list** or enter a known ID. Reorder with the arrow buttons. Enable local discovery to try up to 12 additional installed native Ollama models (identified embedding, reranking, speech, and cloud models are filtered out). The engine does **not** automatically select arbitrary cloud models, because some may be metered.
3. In **Automatic recovery**, keep recovery enabled and set the initial backoff (default 60 seconds) and maximum backoff (default 3,600 seconds). Short retry rounds/cooldown are used only when durable recovery is turned off. Save the policy.
4. On **New course**, choose the primary provider and model. Keep automatic switching and automatic recovery enabled and approve the displayed gateway/cloud fallbacks if present. Press Generate. An older course that was already marked as a terminal error before the upgrade must be resumed once to apply the new recovery behavior.

### Routing and recovery behavior

- Primary first; explicit backups in priority order; then discovered native Ollama alternatives. A successful replacement becomes the preferred model for later days, avoiding repeated requests to a known failing primary.
- HTTP 429 (quota/rate limit), explicit quota-related 403, 408/409/425, 5xx, network errors and timeouts trigger failover immediately. Permanent errors (ordinary 401/403 access denied, 402 billing required, 404 missing model/endpoint, invalid output after two validation attempts) are skipped; the next approved model is tried. Compatible API response timeout is 180 seconds; native local models have a 900-second read timeout.
- With **automatic recovery** enabled, each sweep tries available approved models once. When all viable models are temporarily unavailable, the durable queue stores absolute per-model cooldown timestamps and the next retry time in SQLite, then releases the worker slot to another queued course. No browser tab needs to remain open. The recovery delay doubles after repeated failed sweeps (60s, 120s, 240s… by default up to 3,600s); a longer provider `Retry-After` in seconds or HTTP-date format is honored even if it is hours or days. Backoff resets after a successfully saved lesson. There is no overall retry-count limit for transient outages. Permanent-only failures stop for attention rather than repeatedly sending a rejected request.
- With durable recovery disabled, the V4 short retry rounds and cooldown still apply; long retry delays beyond 15 minutes are left for manual resume.
- **Restart recovery:** queued/transcribing/generating courses are restored from SQLite during startup, with the same approved fallback chain, cooldown deadlines and cached transcripts. Courses waiting for retry retain their scheduled time. Completed lessons are saved atomically, so the same completed day is never appended twice. A request interrupted before its lesson was committed may run again; a partially transcribed media file may need retranscription. Restarting Learnforge does not start a separate hosted service; launch the local server again with `./start.command` and recovery happens automatically.
- **Pause and resume controls:** use Pause generation or Pause retries to stop the course at a safe checkpoint. An in-flight synchronous model request may finish and save its day before pausing. Paused courses remain paused after restart. Continue generation uses the saved provider policy and timestamps; Check now re-evaluates availability without bypassing the model's cooldown. Change generation settings lets you fix credentials or select another approved route.
- The course displays recent model attempts, failures, switches, cooldowns and successes, and records which provider/model generated each lesson. Only validated lesson JSON is saved. Completed days, quizzes, cached captions, notes, and progress are not discarded during a switch.
- Courses snapshot their approved fallback list at start/resume. Editing the global policy does not silently send course data to new endpoints. Gateway/cloud fallbacks receive transcript text only with explicit per-course approval; fees and provider quota limits still apply. Native local discovery never targets identified cloud models. API keys are sent only to their configured endpoints.
- Keep the local Learnforge server running for unattended generation. Closing the browser is fine. If the computer/server is shut down, no generation happens while it is stopped; recovery resumes automatically the next time it starts. A single-server lock prevents two Learnforge instances using the same data folder at once. Source/caption errors still require the original recovery options; switching AI models cannot obtain unavailable captions.

## Import directly from YouTube

1. Open **New course** and choose **YouTube link** (default).
2. Paste a single YouTube watch URL, a youtu.be share URL, a Shorts link or a public live replay. For example, `https://www.youtube.com/watch?v=0sOvCWFmrtA`.
3. Leave the course name blank to retrieve the video's title when available, or type your own. Set preferred caption language, video minutes per day, total study minutes and an AI provider and model. Press **Generate learning plan**.
4. Learnforge retrieves publicly accessible subtitles using `youtube-transcript-api`, caches timestamped text locally and generates a separate lesson for each planned video window. It never downloads the YouTube video/audio. The player streams each clip from YouTube; the external link starts at that day's timestamp.
5. If captions are unavailable, automatically blocked, or disabled, open the video in YouTube and use **Show transcript** if you have normal access. Copy the transcript with timestamps enabled (or supply an SRT/VTT caption file you have permission to use) in the fallback form and resume the same course. You can also provide captions at import time. Pasted transcripts containing start times only have an estimated final cue end; the UI labels this. Plain text without timestamps is not accepted because reliable chapter times cannot be derived from it.

YouTube import needs internet access and an accessible caption track. It does **not** require FFmpeg or Whisper, a paid API key, or manual video downloading. Automatic captions use an unofficial library; YouTube may block or change access. There is no proxy, authentication bypass or automatic audio download fallback. Private/restricted videos and channel-only URLs are not supported. For playlists, use the section below. The generated plan is grounded in the captioned portion, not necessarily the complete video, and on-screen-only information is not analyzed. The imported video is not stored locally. Playback and author embedding permissions depend on YouTube.

**Upgrade from the previous Learnforge release:** stop the server, back up your existing `data/` folder, extract the updated archive over the app source (or copy the existing `data/` into the new project), and run `./start.command`. It installs the new caption and playlist metadata dependencies automatically. Your SQLite courses, notes, quizzes and reminders are preserved.

## Import a complete YouTube playlist

1. Choose **New course → YouTube link**.
2. Paste a public playlist URL in the form `https://www.youtube.com/playlist?list=PLAYLIST_ID`, or a video URL containing the `list=` parameter.
3. Choose **Entire playlist** in Import scope, or leave **Auto-detect video or playlist** selected. If a watch URL contains a playlist but you only want that video, select **Only this video**.
4. Set video minutes per day (e.g. 25–60), total study minutes (e.g. 270), and your selected AI provider and model. Click Generate learning plan.

Learnforge uses yt-dlp only to enumerate publicly returned playlist metadata in its original order, with flat playlist extraction and downloads disabled. It then retrieves available captions for each entry and caches them locally. Consecutive short clips can share a study day; long videos are split at transcript boundaries. Every day includes notes, 3–5 exercises, project milestones, 10 MCQs and answer explanations. All clips for a day are selectable within a single embedded player, with timestamped YouTube links. Weekly assessments, daily reminders and saved progress work across the whole playlist.

Generation may take considerable time on a long playlist. **Playlist coverage** shows each discovered item's caption status. If a video is blocked, retry, attach that video's timed captions, or (only by explicit confirmation) skip it. Skipped videos are visible and excluded from the plan. If automatic playlist listing fails, paste the individual video links in order to resume the same import. Successfully cached transcripts and already generated lessons are reused. Playlist entries without accessible identifiers, uncaptioned sections, deleted/private content, and resources YouTube did not return cannot be analyzed. The UI surfaces missing entries when the metadata reports a higher count than the returned list. It does not download or bypass access restrictions.

Default safety limit is 1,000 returned playlist entries. A playlist that exceeds this limit fails without silently trimming the list. If your machine can accommodate a larger course, set `LEARNFORGE_MAX_PLAYLIST_VIDEOS` before starting Learnforge.

The new metadata dependency is installed automatically by `./start.command`. YouTube imports still require internet, accessible captions and a configured AI model, but not FFmpeg or Whisper. Local Ollama needs no paid API key.

## Import videos and learn

- Click **New course**, choose one or more local video/audio files in the desired order, set video minutes per day (5–60) and total study budget, choose a configured AI provider and model, and press Generate.
- For a single video, an SRT/VTT subtitle file is optional. The app derives lesson timestamps from real parsed speech segments; chapter cuts are based on the configured duration and context budget, rather than semantic chapter detection.
- Video and captions are copied into `data/media/`. FFmpeg probes file duration, Whisper extracts time-aligned speech, and the selected model creates each daily lesson using a JSON schema. It produces objectives, notes, 3–5 exercises with hints/criteria, a project milestone, and 10 MCQs with answer explanations. Each generated lesson is saved immediately; processing is sequential to conserve memory. The number of days is determined by the actual transcript and selected pacing.
- Use the lesson outline, video player, practice scratchpads, daily quiz, notes, bookmarks, and completion buttons. Weekly assessments mix up to 20 questions from that week's daily quizzes. Quiz answers and scores persist in SQLite. Scratchpads are not code execution sandboxes; run solutions in your IDE.
- Study reminders have independent times for watching and practice. The scheduler uses the local machine clock. Desktop notifications require server operation, OS support/permission, and an awake computer. Download/import the .ics file into Calendar for independent alerts, and remove older imported events before importing updated schedules. Native notifications are not guaranteed on all OSs.
- The demo embeds the original freeCodeCamp YouTube video, which requires Internet and may be blocked by browser policy; use the timestamped external link as a fallback. Imported compatible video files play locally. Convert unsupported codecs to MP4 using FFmpeg:
  ```bash
  ffmpeg -i input.mkv -c:v libx264 -c:a aac output.mp4
  ```

## Local data & recovery

- `data/learnforge.sqlite3`: courses, quiz results, notes, exercise work, bookmarks, reminders.
- `data/media/`: imported files and timestamped transcription caches.
- Back up the entire `data/` folder while the server is stopped. Set `LEARNFORGE_DATA` to a different local folder if desired.
- A failed/interrupted generation is resumable. Temporary AI errors and interrupted generation recover automatically by default, using saved checkpoints and retry times. Existing transcript caches and completed days are reused. For a permanent error, see the displayed reason and use Resume after correcting configuration or captions. Local Ollama is the default; remote/gateway generation requires explicit transcript consent.
- Upload cap: 8 GiB per import, configurable using `LEARNFORGE_MAX_UPLOAD_GB`. Imports can use substantial disk, memory and CPU time. A 19-hour transcript can take considerable time. Start with short videos.
- The quiz and lesson output are validated structurally, not fact-checked. Review AI explanations; caption/Whisper misrecognition can affect technical details, and slides/on-screen-only text are not analyzed.
- Reset is destructive: delete a course through the UI; for a complete reset, shut down the server and move the entire `data` directory elsewhere.

## Tests

```bash
python -m unittest discover -s tests -v
# Optional UI rendering smoke checks (requires Node.js):
node tests/test_frontend.js
```
Tests exercise local and YouTube caption parsing, trusted URL validation, playlist discovery with downloads disabled, ordered playlist day grouping, multi-clip generation, per-video caption recovery, skip and manual link recovery, timestamped YouTube-course generation and fallback/resume using simulated caption, metadata and model responses, exact window coverage, progress grading, reminders, local media upload, validation, ranges and persistence. Provider tests additionally cover profile persistence, API-key redaction, endpoint validation, OpenAI-compatible model listing and JSON generation, unsupported JSON-mode fallback, 429 handling, explicit consent, and switching from local to gateway mid-course while retaining completed work. Tests use simulated AI responses; real inference depends on the selected provider and model. V4 adds end-to-end fallback routing through local mock HTTP gateways (real 429/403 responses), sticky model switching across days, retry-after/cooldown and retry bounds, consent and policy revision validation, local discovery filtering, and UI rendering checks. V5 additionally verifies long persisted Retry-After, exponential backoff, cooperative pause, real server process kill/restart while all providers are rate limited and during in-flight generation, automatic completion without duplicate days, preserved progress, a second course running while another waits, and pause persisting across restart.
