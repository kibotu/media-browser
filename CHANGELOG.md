# Changelog

All notable changes to this project are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioning follows [SemVer](https://semver.org/).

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