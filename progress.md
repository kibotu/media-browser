# Progress

## 2026-12-26 — Overhaul media browser

- [x] Audit existing `media_server.py` (single-file http.server, dark-only, D:\ only, no tests)
- [x] Multi-root background scan (`--root`, defaults to all fixed drives), uv project + Pillow
- [x] Thumbnail API with LRU cache, `/api/info` metadata, range requests, path-traversal guard
- [x] New UI in `static/`: grid (S/M/L) + list views, search, sort, folder/kind/format filters,
      info drawer, one-at-a-time player (inline + fullscreen overlay), dark/light themes, mobile layout
- [x] Tests: 12 pytest integration tests, all passing (`uv run pytest`)
- [x] End-to-end smoke test: scan → index → thumbnail, verified on a real temp root
- [x] Cleanup: removed `start_media_browser.bat`, `__pycache__`
- [x] README.md, CHANGELOG.md (Keep a Changelog), .gitignore, git repo + initial commit