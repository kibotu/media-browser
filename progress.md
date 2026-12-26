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

### Follow-up: idempotent startup (port conflicts)

- [x] `/api/ping` marker carrying `roots` + `port`; re-run with same config reuses the
      running instance (opens browser, exits 0)
- [x] Different `--root` than the running instance → second instance on next free port
      (verified: 9311 + 9312 both listening)
- [x] Foreign app on the port → probe fails, bind loop moves to next free port
- [x] Reliable conflict detection on Windows (`allow_reuse_address = False`, no bind-steal)
- [x] Tests: probe payload, dead port, foreign server, busy-port bind (16 tests, all pass)
- [x] Browser-verified with Chrome DevTools on a real test root: thumbnails 200, video plays
      (readyState 4, 206 ranges), one-at-a-time pause, details drawer — UI itself is healthy;
      the earlier "previews not loading" was a stale server instance on the port
- [x] Untracked `.idea/` (IDE config doesn't belong in the repo)