# Changelog

All notable changes to this project are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioning follows [SemVer](https://semver.org/).

## [1.3.1] - 2026-12-26

### Security
- DNS-rebinding guard: every request must be addressed to this server's loopback
  `Host` (name and port); `POST` endpoints additionally require a same-origin `Origin`
  (browsers always send it). A malicious web page can no longer rebind a hostname to
  the port and read `/media`, `/api/*` or trigger `/open` — foreign or cross-origin
  requests get 403.

## [1.3.0] - 2026-12-26

### Added
- Vector graphics (SVG) support:
  - Card previews render SVG natively in the browser — the browser *is* the rasterizer,
    so the Pillow thumbnail endpoint is bypassed (it can't decode SVG, and shouldn't try)
  - Details drawer shows intrinsic SVG dimensions: `width`/`height` attributes with a
    `viewBox` fallback, parsed server-side without new dependencies

## [1.2.0] - 2026-12-26

### Added
- Shared element transitions between overview and fullscreen (native View Transitions
  API): the card thumbnail morphs into the overlay image and back on close, eased at
  340ms for a liquid feel. Original thumbnail is hidden mid-morph so snapshot names
  stay unique; both directions verified in Chrome with zero errors.
- Graceful degradation: videos/audio keep the existing fade (browsers don't snapshot
  media reliably), and everything falls back to plain rendering where
  `document.startViewTransition` is missing or `prefers-reduced-motion` is set.

## [1.1.2] - 2026-12-26

### Fixed
- **Media 404s on drive-root scans** (the big one): `is_within()` built its prefix as
  `normcase(root) + os.sep`, which for roots like `D:\` became `d:\\` + `\` — a double
  backslash no real path ever starts with. Every `/media`, `/api/thumb` and `/api/info`
  request 404'd while the file list still showed. Comparison now strips trailing
  separators and matches on exact-or-separator boundaries (with regression tests for
  drive roots and sibling prefixes like `C:\Users` vs `C:\UsersEvil`). The pre-overhaul
  script had the same bug.
- Hover lift was cancelled by the card fade-in animation (`fill-mode: both` pinned
  `transform: none`); switched to `backwards`.

### Added
- Real video previews: cards now show the actual first frame (`<video preload="metadata">`,
  rendered in batches so fetches stay sane) instead of a static icon
- Animated indeterminate progress bar during the indexing phase, with live file/folder counts
- Fluidity pass: card fade-in + hover lift, drawer slide-in, overlay fade, smooth theme
  transitions, styled scrollbars, `prefers-reduced-motion` guard

## [1.1.1] - 2026-12-26

### Added
- Idempotent startup: re-running the script detects an already-running Media Server via
  `/api/ping` and reuses it (opens the browser, exits cleanly) instead of crashing
- Auto-open browser on start
- Server marker endpoint `/api/ping`

### Changed
- Port conflicts no longer fatal: if another app holds the port, the server moves to the
  next free one (up to 20 attempts) and prints where it landed
- Re-running with a *different* `--root` than the live instance starts a second server on
  the next free port instead of silently reusing the wrong one
- Disabled `SO_REUSEADDR` so a second instance can't silently bind over a live listener
  (Windows bind-steal hazard)

### Fixed
- "Previews not loading / video not playing" reports traced to a stale server instance on
  the port; verified healthy behaviour end-to-end in Chrome (thumbnails, playback, ranges)

## [1.1.0] - 2026-12-26

### Added
- uv project (`pyproject.toml`) with Pillow for thumbnail generation
- Multi-root scanning: `--root D:\ E:\`, defaults to all fixed hard drives
- Background scan with live progress in the UI (incremental index via `/api/index?from=N`)
- Thumbnail API (`/api/thumb`) with in-memory LRU cache — fast grids even for huge images
- Metadata API (`/api/info`) with image dimensions
- Info drawer in the UI: name, type, size, modified date, dimensions, full path, copy/open actions
- View modes: list, grid S/M/L
- Search across file names and folders, sort by name/size/date/type
- Folder, format and media-kind filters with live counts
- One-at-a-time media playback: inline preview in the card, plus fullscreen overlay with prev/next
- Dark/light theme toggle (persisted)
- Mobile layout: collapsible sidebar, responsive grid
- Keyboard shortcuts: `/` focuses search, `Esc` closes panels, arrow keys navigate the overlay
- 12 integration tests (`uv run pytest`)

### Changed
- Path safety: every served file is resolved and checked against configured roots (realpath, case-insensitive)
- HTTP server: threading (concurrent media streams instead of one-at-a-time)
- Range requests: suffix ranges (`bytes=-N`) now supported
- Default exclusions narrowed to avoid silently hiding real media

### Removed
- `start_media_browser.bat` (use `uv run python media_server.py` instead)
- Hardcoded `D:\`-only scan and single hardcoded exclusion list baked into the HTML

## [1.0.0] - previous

### Added
- Initial single-file media server: dark-only browser over `D:\`, hover video previews, play overlay