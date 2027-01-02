# Video Note Studio

> Turn videos, web pages, PDFs and books into searchable, timestamped Obsidian notes.

A draggable native player pane plus an automatic note pipeline: paste a link once and watch while writing. Platform subtitles, local faster-whisper / whisper.cpp / optional cloud speech recognition and local OCR pick up where the previous step stops, producing timestamped outlines, key concepts and transcripts. **One note per link** — regenerating replaces only the plugin's auto section and never touches anything you wrote by hand.

### Highlights

- **One player for every source**: Bilibili (multi-part / episode / collection pickers, quality selection), Douyin direct streams, WeChat articles, web pages, Baidu Netdisk shares, local videos and PDFs — all sharing the same control bar, shortcuts, speed control and timestamp panel.
- **Subtitles first, transcription as fallback**: platform subtitles mount as a real WebVTT track; otherwise use local Whisper (optional GPU + large-v3) or cloud SiliconFlow / Doubao Voice; silent videos can be read with local OCR at zero token cost.
- **Notes jump back to the video**: click any timestamp to seek; search, follow and copy the transcript sidebar.
- **Batch your collections**: cover-card galleries for Douyin and Bilibili favorites, unified batch queue, folder watcher, cross-note knowledge base Q&A, and auto-generated concept indexes.
- **AI is optional**: any OpenAI-compatible API or a local Magpie gateway enables deep notes, translation, proofreading, book splitting and Canvas — playback, transcription and timestamps work without one.
- **Local-first and encrypted**: the media proxy binds `127.0.0.1` only with a per-session random token; API keys and cookies are encrypted at rest via the OS keychain; the PDF engine is unpacked on demand and SHA-256 verified.

> Desktop only (`isDesktopOnly: true`). The player lives in its own draggable Obsidian pane instead of being embedded in the note, so you can watch and write side by side.

![Video Note Studio: note with bullet points on the left, native player with summary / timestamp panel on the right](docs/screenshots/main.png)

**中文文档：** [README.md](README.md)（完整说明、设置与开发文档）

## Features

- **One player for every source.** Paste a link or pick a local file; Bilibili (episodes / collections, quality selection), Douyin (video page, share text, short links), WeChat articles, web pages, Baidu Netdisk shares and local media all play in the same player with a keyboard-friendly control bar (defaults: Space/K play, ←/→ ±5 s, ↑/↓ volume, M mute, F fullscreen; mouse single-click play/pause, double-click fullscreen — each action can hold its own keyboard shortcut and mouse single/double-click gesture, set and cleared separately in Settings → Player shortcuts; long-press ←/→ for fast rewind / ×1.5–4 speed-up playback, release to restore, with its own toggle & multiplier in the same panel), 0.75–2× speed, and auto-hiding controls.
- **Turn a link into a note.** A single command resolves the link, picks the best route (platform subtitles → local Whisper (or cloud transcription) → local OCR of burned-in subtitles or on-screen text), writes a note with `source / author / tags: clippings` frontmatter and keeps a timestamped outline. Re-generating updates only the plugin's auto region and preserves everything you wrote by hand.
- **Local Whisper transcription** (no subtitles needed): faster-whisper (GPU + large-v3 supported), glossary terms, post-transcription proofreading, simplified Chinese output. Optional — everything else works without it.
- **Cloud transcription (optional, Settings → Transcription & environment → Cloud speech recognition)**: switch the ASR engine from local Whisper to **SiliconFlow** (OpenAI-compatible `POST /audio/transcriptions` multipart, default `Qwen/Qwen3-ASR-1.7B`; server timestamps are kept when returned, otherwise audio is chunked at silences ~20 s with 3 concurrent requests and timings are estimated by text length — less accurate than Whisper) or **Doubao Voice / Volcengine Flash** (`POST /auc/bigmodel/recognize/flash`, model `bigmodel`, `show_utterances: true`, sentence timestamps in ms; API Key is the console billing UUID, not AK/SK). Bring your own key: each key is stored separately via `safeStorage` and never touches the LLM key. Off by default; the first switch asks for confirmation because audio is uploaded to the third party. Cloud failures report an explicit error and **never silently fall back to local Whisper**. OpenAI-compatible custom endpoints are reserved only (not implemented yet).
- **Local OCR** (rapidocr, 0 tokens): reads burned-in subtitles or on-screen text from video frames, and OCRs images / scanned PDF pages.
- **AI notes** via any OpenAI-compatible API (or a local Magpie gateway): overview, timestamped key points, concepts, quotes, translation, proofreading, book/article notes. Long videos are summarized in chunks.
- **Favorites workflows:** Douyin favorites and Bilibili favorite folders open as a cover-card gallery — filter, search, multi-select and batch-generate notes, with folder-based output.
- **Built-in PDF reader:** pdf.js inside the plugin, select text and copy, `Ctrl+C`, copy page / whole document, OCR for scanned pages.
- **Canvas & book splitting:** turn a note into a Canvas (reuses an existing canvas and keeps your own nodes), split epub / txt / md books into per-chapter notes.
- **Usable out of the box for playback and link → note:** no Python, no model key, no extra installs required.

| Player pane | Generated note |
| --- | --- |
| ![Player pane](docs/screenshots/player.png) | ![Generated note](docs/screenshots/note.png) |

![Timestamp panel](docs/screenshots/timestamps.png)

### Local model management (task slots, updatable catalog, compatibility gates)

Local engines are not just one weight file: the engine, weight format and hardware backend have to match. In **Settings → Transcription & Environment → Local model management** the plugin treats on-device capability as task slots:

- **Three task slots**: speech transcription (whisper.cpp / faster-whisper), screen-text OCR (rapidocr / tesseract), and PDF rendering (built-in pdf.js). Each slot lists candidates, the current selection, the recommendation and hardware fit hints; built-in engines cannot be uninstalled and nothing is downloaded automatically.
- **Updatable catalog**: metadata comes from `models.local.json` in the repository, with a built-in fallback. Clicking "Update local model catalog" performs a network request (10-minute cooldown; failures fall back to the last cache or the built-in copy without blocking the settings page). No weights are downloaded until you explicitly click a download button.
- **Probe / compatibility gates**: catalog updates only drive recommendations. A new model still needs you to click "Use this model" (only when present locally) or "Download catalog model". Downloads verify sha256 when the catalog supplies it and check the size; a bad file is deleted, and recommendation changes never auto-switch your current engine.
- **Hardware-adaptive recommendation**: CPU/RAM, CUDA and Apple Silicon Metal are detected, and the catalog's hardware needs and scenario tags produce a "local suggestion" and a "recommended candidate". This only affects ordering and hints, never your selection.
- **Explicit selection lock**: once you have chosen an engine, typed a model path or clicked "Use this model", catalog updates never overwrite that choice; only a hint is shown when the recommendation differs. A manually typed GGML path always wins. To return to defaults, clear the setting / switch back to faster-whisper, or pick another usable candidate with "Use this model".

Untyped manual GGML paths remain eligible (shown as a manual candidate in the slot); choosing an explicit engine without a model gives a clear "no model selected yet" hint. The catalog carries metadata only, never keys or note contents.

## Install

**From Obsidian:** Settings → Community Plugins → Browse → search **Video Note Studio** → Install → Enable.

**Manual:** copy `manifest.json`, `main.js` and `styles.css` (plus `pdfjs.pack` from the release assets — the PDF engine) into `<vault>/.obsidian/plugins/video-note-studio/`, then enable the plugin in Settings → Community Plugins. `hls.light.min.js` is optional (only needed for Baidu Netdisk HLS on older Obsidian builds).

Optional setup, only when you need those features (Settings → Transcription & environment → Download center):

1. **Local transcription:** Python 3.11+ and `faster-whisper` / `opencc` / `yt-dlp` (one-click pip install in settings), then download a Whisper model (`tiny` … `large-v3`).
2. **Local OCR:** `rapidocr` (new) or `rapidocr-onnxruntime` (legacy) — one click, ~60–80 MB.
3. **AI features:** an OpenAI-compatible Base URL + API key (or enable the local Magpie gateway) and run "Test model connection".

## Security & privacy

- **Local-only media proxy:** Bilibili/Douyin CDNs need a `Referer` header that `<video>` cannot send, so the plugin runs a tiny HTTP proxy bound to `127.0.0.1` only, with a per-session random token; cross-origin requests from web pages are rejected.
- **PDF engine verified:** `pdfjs.pack` is unpacked on first PDF open into the plugin folder and every file is checked against an embedded SHA-256 manifest before loading.
- **hls.js verified:** `hls.light.min.js` is also SHA-256 checked before it is evaluated.
- **Secrets encrypted:** API keys and cookies are encrypted at rest with Electron `safeStorage` (DPAPI / Keychain / libsecret) when available; if the keychain is unavailable, API keys are kept in memory only.
- **External links:** only `http`, `https` and `mailto` links are opened from notes and the reader.
- **Web content sanitized:** scripts, styles, iframes, event-handler attributes and `javascript:` URLs are stripped before page content is rendered in the reader.

## External services and files outside the vault

In accordance with the Obsidian developer policies:

- **Remote services:** video / web platforms (Bilibili, Douyin, YouTube, TikTok, Baidu Netdisk, WeChat articles and any URL you paste) for link resolution, subtitles and article text; optional cloud speech recognition (SiliconFlow / Doubao Voice, off by default, explicit confirmation before uploading audio); an OpenAI-compatible model API or local Magpie gateway you configure yourself for AI features.
- **Files outside the vault:** the plugin's own `pdfjs/` unpack directory, temporary audio/frame files, `~/.vns/` state, local media folders you explicitly select, and local Python / Whisper / yt-dlp / ffmpeg executables — used for PDF rendering, local transcription, folder watching and batch queue state.
- **Local processes:** Python, yt-dlp, ffmpeg and ffprobe are launched only for local transcription, audio conversion and frame extraction, after you install or point to them in Settings.

There is no client telemetry, no dynamic ads, no obfuscated code and no self-updating.

## Documentation

- [README.md](README.md) — full documentation (Chinese): every feature, settings, usage flows, limitations.
- [SETUP.md](SETUP.md) — dev environment from scratch.
- [SETTINGS.md](SETTINGS.md) — settings reference.
- [CHANGELOG.md](CHANGELOG.md) — per-release notes.
- [DEV-NOTES.md](DEV-NOTES.md) — architecture and development notes.

## Feedback

Please use [GitHub Issues](https://github.com/FlowerSea111222/obsidian-video-note-studio/issues); include your Obsidian version, plugin version and reproduction steps. The plugin's Settings → Support & feedback includes a "Copy diagnostics" button.

## License

MIT. Third-party assets keep their own licenses (`hls-js.LICENSE.txt`, `QRCODE-LICENSE.txt`).
