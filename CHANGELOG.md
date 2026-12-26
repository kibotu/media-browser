# Changelog

All notable changes to this project are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioning follows [SemVer](https://semver.org/).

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