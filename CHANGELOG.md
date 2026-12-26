# Changelog

All notable changes to this project are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioning follows [SemVer](https://semver.org/).

## [1.5.1] - 2026-12-26

### Fixed
- GitHub Pages demo rendered as unstyled HTML: the demo page referenced
  `../static/…`, which from the Pages site root points outside the site
  (404 on every asset). The harness now lives at the repo root (`demo.html`,
  `demo.js`) with `./static/…` references, so relative paths resolve
  identically in the local preview and the deployed site. Verified both
  layouts over HTTP and in Chrome: styles, search, images and audio all live.

## [1.5.0] - 2026-12-26

### Added
- **Demo page** (`demo/`) — the real UI against 31 client-side sample files
  (inline SVG gradients + a synthesised WAV): search, folder tree, chips, all
  views, the viewer and themes, with no server at all. Deployed to GitHub
  Pages on every push to main by `.github/workflows/deploy-demo.yml`
- **Release workflow** (`.github/workflows/release.yml`) — on push to main:
  build check (`compileall` + `node --check`), full test suite (pytest +
  `node --test`), then a GitHub Release tagged with the pyproject version,
  **never with a `v` prefix**. Re-pushing the same version is a no-op
- `docs/screenshot.png` — grid-view screenshot, linked from the README

### Changed
- `mediaUrl` / `thumbUrl` accept `f.url` / `f.thumb` so a demo feed can carry
  its own data-URI media; the server never sets them, so production is
  unaffected

### Fixed
- Sidebar "Shown" count now refreshes on every render — it used to lag after
  searching or switching views

## [1.4.1] - 2026-12-26

### Added
- Clicking outside the media closes the fullscreen viewer — the lightbox
  convention. Controls keep their own behaviour, and pointer travel over 8 px
  is treated as a drag (zoomed-canvas scroll), not a click.

## [1.4.0] - 2026-12-26

### Added
- **Fuzzy search engine** (`static/search.js`, pure functions, Node-tested):
  - fzf-style ranking: word-boundary, camelCase, consecutive-run and
    first-character bonuses with a gap penalty that cancels the boundary bonus
    at ~8 characters — so `brnbw.jpg` finds `brownie.jpg`
  - tiering: exact `'word`, prefix `^word` and suffix `word$` hits always
    outrank fuzzy hits; a name match outranks a path match (× 0.4); ties break
    by name then folder
  - query language: space = AND, `|` = OR groups, `!word` = exclude,
    plus scopes `in:<folder>` (any depth, segment-boundary safe),
    `type:image|video|audio` and `ext:mp4`
  - scoring 100k files in ~60 ms; 13 behavior tests via `node --test`
- **Virtualized feed**: only the cells near the viewport exist in the DOM
  (77 cards for 509 files, ~100 at any scroll position) with a recycled cell
  pool and a probe card that measures the real row height per tile size —
  no more batch re-renders that killed inline playback on every keystroke
- **Viewport-gated video previews**: first frames load via IntersectionObserver
  within 150 px of the viewport instead of for every rendered card
- **Folder tree sidebar**: collapsible, subtree counts, roots and their
  children expanded by default; clicking scopes the feed to that subtree
- **Active-filter chips** under the search bar (kind / format / folder),
  each removable, with Clear all — the Google Drive pattern
- **Lightbox upgrades**: scroll lock while open, focus moves into the dialog
  and is restored on close, Tab stays inside it, prev/next wrap around,
  images zoom on click (fit ⇄ actual size)

### Changed
- Folder filter matches the whole subtree instead of the exact directory —
  clicking `D:\media` used to show nothing from its subfolders
- Search ranking replaces plain substring matching: results arrive scored,
  best match first

### Fixed
- Form-field accessibility: search box and format select now labelled
  (Chrome DevTools reported zero issues after)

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