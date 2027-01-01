# LearnLab — Smart Learning Studio

A self-hosted, CourseIt-inspired learning workspace. LearnLab transforms YouTube videos, playlists, or local media files into structured, AI-generated learning courses.

**Privacy-first:** All study data, progress, and imported media stay in your local project directory. There is no hosted LearnLab backend or account.

## Key Features

- **Automated Course Generation:** Turn any video into a daily structured learning plan.
- **Smart Lesson Content:** Objectives, detailed notes, coding exercises, and 10+ MCQs per lesson.
- **Moment-Linked Quizzes:** Replay specific video segments directly from quiz questions you missed.
- **Placement Tests:** Sample questions across the course to skip material you already know.
- **Flexible AI Integration:** Use local inference (Ollama) for total privacy or optionally connect cloud providers (OpenAI, OpenRouter, etc.).
- **Automatic Failover & Recovery:** Durable retry policies and automatic switching between AI models if one is unavailable.
- **Study Reminders:** Integrated schedule with `.ics` calendar export.
- **Modern Assets:** Features Inter variable fonts and 60+ Tabler Icons for a professional UI.

## Recent Enhancements (LearnLab Upgrade)

LearnLab has recently undergone a significant overhaul to improve performance, privacy, and user experience:

- **Rebranded to LearnLab**: A more modern, professional identity.
- **Self-Hosted Assets**: No more external CDN requests. Fonts and icons are now served directly from your local machine.
- **Improved Typography**: Featuring Inter (UI) and JetBrains Mono (Code) variable fonts.
- **Expanded Icon Library**: Over 60+ new icons from Tabler Icons.
- **Performance**: Faster load times due to local asset hosting and variable font optimization.

For a full technical breakdown of these changes, see [UPGRADES.md](./UPGRADES.md).

## Start on macOS (Apple Silicon)

Recommended Python 3.12+ and macOS Terminal. FFmpeg is only required for local video/audio imports. The user interface runs at `http://127.0.0.1:8765`.

1. **Setup Assets:**
   ```bash
   chmod +x scripts/download-assets.sh
   ./scripts/download-assets.sh
   ```

2. **Install Dependencies:**
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```

3. **Local AI (Optional):**
   Install [Ollama](https://ollama.com) and pull a supported model:
   ```bash
   ollama pull qwen2.5-coder:7b
   ```

4. **Launch:**
   ```bash
   ./start.command
   ```

## Development

LearnLab features a specialized team of AI agents for faster development. See `CLAUDE.md` for agent details and command reference.

### Testing
```bash
python -m unittest discover -s tests -v      # Backend tests
node tests/test_frontend.js                    # Frontend smoke check
```

## Credits & License
- **Icons:** [Tabler Icons](https://tablericons.io) (MIT)
- **Fonts:** [Inter](https://rsms.me/inter/) and [JetBrains Mono](https://www.jetbrains.com/lp/mono/) (OFL)
- **Inspiration:** Inspired by CourseIt concepts.
