# Media Server

A fast local media browser for your hard drives. Point it at one or more drives, and it
indexes every image, video and audio file — then lets you search, filter, preview at any
size, and play videos and audio without opening a single app.

Built for smart IT friends: one Python file, zero build step — Windows only, runs with [uv](https://docs.astral.sh/uv/).

## Features

- **Multi-drive scan** — defaults to all fixed drives, or pick roots: `--root D:\ E:\`
- **Background indexing** — open the page immediately, results stream in with live progress
- **Views** — list view or grid in three preview sizes (S / M / L); images get fast
  server-side thumbnails (Pillow, LRU-cached), videos show their real first frame
- **Search & filter** — search names and paths, filter by media kind (image/video/audio),
  format (jpg, mp4, …) and folder, all with live counts
- **Sort** — name, size, date, type
- **Playback, one at a time** — click a video/audio card to play it inline; hit ⛶ for
  fullscreen. Starting something new automatically pauses whatever was playing. Images
  open with a shared-element transition (thumbnail morphs into the fullscreen view);
  arrow keys page through results in the overlay.
- **Details drawer** — click ⓘ on any card: size, modified date, image dimensions, full
  path, copy-to-clipboard, open in Explorer
- **Vector graphics** — SVGs render natively (browser as rasterizer) in cards and
  fullscreen, with intrinsic dimensions in the details drawer
- **Dark & light theme**, persisted across sessions
- **Mobile friendly** — sidebar collapses to a drawer, grid adapts
- **Keyboard shortcuts** — `/` search, `Esc` close, `←`/`→` navigate
- **Safe by default** — every file request is resolved and verified inside your configured
  roots; junk folders (`$RECYCLE.BIN`, `node_modules`, …) are pruned during scan; requests
  from foreign hostnames or cross-origin pages are rejected (DNS-rebinding guard)
- **Idempotent startup** — re-running just works: same config reuses the running instance,
  different `--root` starts a second server, a busy port moves to the next free one —
  never a crash
- **Tested** — 26 integration tests covering scanning, serving, ranges, thumbnails,
  metadata, the traversal guard, the local-request guard and startup idempotency

## Get started

Needs [uv](https://docs.astral.sh/uv/), Windows, and Python ≥ 3.11.

```powershell
uv sync
```

## Use it

```powershell
# all fixed drives, port 9090
uv run python media_server.py

# specific drives or folders, custom port
uv run python media_server.py --root D:\media E:\photos --port 8080
```

Then open `http://127.0.0.1:9090`. The first scan runs in the background — the UI shows
progress and fills in as files are found. `Ctrl+C` stops the server.

**Tips**

- `/` jumps to the search box.
- Click 📁 on a card to open its folder in Explorer.
- Image dimensions show up in the details drawer (ⓘ), fetched on demand.
- Videos preview inline on click; the ⛶ button opens fullscreen.

## Build / test

No build step — plain HTML/CSS/JS served by Python.

```powershell
uv run pytest        # 26 integration tests
```

## Project layout

```
media_server.py      # the whole server: scan, API, static file serving
static/              # index.html, style.css, app.js — the UI
tests/               # integration tests (real server, real files)
CHANGELOG.md         # Keep a Changelog format
progress.md          # work log
```

## Notes & limits

- Video previews use the browser's own decoder for the first frame (no ffmpeg dependency).
  `.avi`/`.wmv`/some `.mkv` may not decode in every browser — Chrome handles most.
- Exclusions are substring matches on directory paths; keep them narrow or you'll hide
  real media. See `DEFAULT_EXCLUDES` in `media_server.py`.
- The server binds to `127.0.0.1` only — it is not exposed to your network. Requests are
  also checked against their `Host`/`Origin` headers, so a malicious web page can't rebind
  a hostname to this port and read your files.
- Windows-only: drive detection and `open in default app` rely on Windows APIs.