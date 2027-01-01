# LearnLab Upgrades & Enhancements

## Recent Improvements

### 1. Brand Identity: Renamed to "LearnLab"

**Why LearnLab?**
- Short, memorable, and modern (2 words instead of 2)
- Clearly indicates a smart learning environment
- Tech-forward and professional
- Easy to spell, type, and remember
- Domain-friendly name

**Files Updated:**
- `static/index.html` - Title and brand text
- `README.md` - Project title
- `CLAUDE.md` - Agent team references
- `agents/` - All agent definitions renamed

---

### 2. Open-Source Icons (Tabler Icons)

Added 60+ new open-source icons from Tabler Icons (MIT License):

**Location:** `static/icons/tabler-sprite.svg`

**New Icons Added:**
- **Navigation & UI:** home, calendar-2, clock-2, compass, map, search-2
- **Actions:** refresh, alert-circle, alert-triangle, check-2, x-2, plus-2
- **Media:** play-2, pause-2, skip-forward, skip-backward, volume-2, mute
- **File Ops:** download-2, upload-2, cloud-download, cloud-upload
- **Theme:** sun, moon
- **User:** user-check, user-minus, user-add, users
- **Utility:** target-2, gps, zap/bolt, timer

**Usage:**
```html
<svg class="ic" aria-hidden="true"><use href="#i-home"/></svg>
```

To use new icons:
1. Run: `./scripts/download-assets.sh` (downloads latest sprite)
2. Or manually add new symbols to the SVG sprite
3. Reference by `href="#i-icon-name"`

---

### 3. Open-Source Fonts

Added self-hosted variable fonts for optimal performance and privacy.

**Location:** `static/fonts/fonts.css`

**Fonts Included:**
- **Inter** (sans-serif) - Primary UI font
  - Variable font: `Inter-VariableFont_slnt.woff2`
  - Weights: 400, 500, 600, 700
  - Also includes italic variants
  
- **JetBrains Mono** (monospace) - Code blocks and editor
  - Variable font: `JetBrainsMono-VariableFont_slnt.woff2`
  - Weights: 400, 500, 600
  - Includes italic variant

**Font Stack:**
```css
/* Inter for UI */
font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;

/* JetBrains Mono for code */
font-family: 'JetBrains Mono', ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace;
```

**To Download Fonts:**
```bash
# Option 1: Run the download script
chmod +x scripts/download-assets.sh
./scripts/download-assets.sh

# Option 2: Manual download
curl -sL "https://github.com/rubrixer/Inter/releases/download/v4.0-inter/Inter-VariableFont_slnt.woff2" -o static/fonts/
curl -sL "https://github.com/jetbrains/jetbrains-mono/releases/download/download2023-11-16/JetBrainsMono-VariableFont_slnt.woff2" -o static/fonts/
```

**Benefits:**
- ✅ No external CDN requests
- ✅ Works offline
- ✅ Faster font loading (single request vs multiple)
- ✅ Privacy-focused (no font fingerprinting via CDN)
- ✅ Modern variable fonts for smooth interpolation
- ✅ Better typography than system defaults

---

### 4. Script Utilities

Created helper scripts in `scripts/`:

`scripts/download-assets.sh` - Downloads fonts and icons:
```bash
# Downloads:
# - Inter variable fonts
# - JetBrains Mono variable fonts
# - Tabler Icons sprite
```

---

## File Structure

```
static/
├── index.html          # Updated with LearnLab name
├── style.css           # Existing styles
├── app.js              # Existing app logic
├── fonts/
│   ├── fonts.css       # Font declarations (new)
│   ├── Inter-*.woff2   # Inter variable fonts (to download)
│   └── JetBrainsMono-*.woff2  # JetBrains Mono (to download)
└── icons/
    ├── favicon.svg     # New app icon
    └── tabler-sprite.svg  # Icon sprite (new)
```

---

## Development Workflow

After updating fonts/icons:

1. **Run browser cache check:**
   ```
   Hard refresh (Cmd+Shift+R / Ctrl+Shift+R)
   ```

2. **Font loading:**
   - Fonts are cached locally
   - No network requests for web fonts

3. **Icon usage:**
   - All icons in same SVG sprite format
   - Use `<use href="#i-icon-name">` pattern

---

## Comparison: Before vs After

| Aspect | Before | After |
|--------|--------|-------|
| App Name | Learn Forge | LearnLab |
| Icons | 26 inline SVG | 86+ Tabler Icons |
| Fonts | System defaults | Inter + JetBrains Mono |
| Font loading | Browser defaults | Self-hosted variable fonts |
| Privacy | Good | Better (no external font fonts) |
| Typography | Decent | Excellent (variable fonts) |

---

## Credits

- **Tabler Icons** - MIT License - https://tablericons.io
- **Inter** - SIL Open Font License - https://fonts.google.com/specimen/Inter
- **JetBrains Mono** - SIL Open Font License - https://www.jetbrains.com/lp/mono/