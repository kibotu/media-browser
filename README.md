# Media Browser

[![Deploy demo page](https://github.com/kibotu/media-browser/actions/workflows/deploy-demo.yml/badge.svg)](https://github.com/kibotu/media-browser/actions/workflows/deploy-demo.yml)
[![Test, build check and release](https://github.com/kibotu/media-browser/actions/workflows/release.yml/badge.svg)](https://github.com/kibotu/media-browser/actions/workflows/release.yml)

A fast local media browser for your hard drives. Point it at one or more drives, and it
indexes every image, video and audio file — then lets you search, filter, preview at any
size, and play videos and audio without opening a single app.

Built for smart IT friends: one Python file, zero build step — Windows only, runs with [uv](https://docs.astral.sh/uv/).

## Features

- **Multi-drive scan** — defaults to all fixed drives, or pick roots: `--root D:\ E:\`
- **Background indexing** — open the page immediately, results stream in with live progress
- **Views** — list view or grid in three preview sizes (S / M / L); images get fast
  server-side thumbnails (Pillow, LRU-cached), videos show their real first frame.
  The feed is virtualized — only the cells near your viewport exist in the DOM,
  so 100k files scroll as smoothly as 100
- **Search** — fuzzy, fzf-style ranking (`brnbw` finds `brownie.jpg`), with
  `'exact`, `^prefix`, `word$`, `!exclude`, `a|b` and scopes `in:folder`,
  `type:video`, `ext:mp4`; filter by media kind, format and folder subtree,
  shown as removable chips with live counts
- **Sort** — name, size, date, type; with a query active, ranking wins over sort
- **Playback, one at a time** — click a video/audio card to play it inline; hit ⛶ for
  fullscreen. Starting something new automatically pauses whatever was playing. Images
  open with a shared-element transition (thumbnail morphs into the fullscreen view);
  arrow keys page through results in the overlay (wrapping at the ends). The overlay
  locks scroll, traps focus inside itself and restores it on close; images zoom on
  click; clicking outside the media closes it.
- **Details drawer** — click ⓘ on any card: size, modified date, image dimensions, full
  path, copy-to-clipboard, open in Explorer
- **Folder tree** — collapsible sidebar tree with per-folder counts; click to scope
  the feed to that subtree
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
- **Tested** — 27 server integration tests (scanning, serving, ranges, thumbnails,
  metadata, traversal + local-request guards, startup idempotency) and 13
  search-engine tests (ranking, syntax, scopes, 100k-file scale)

## Get started

Needs [uv](https://docs.astral.sh/uv/), Windows, and Python ≥ 3.11.

```powershell
uv sync
```

## Use it

```powershell
# all fixed drives, port 9090
uv run python media_browser.py

# specific drives or folders, custom port
uv run python media_browser.py --root D:\media E:\photos --port 8080
```

Then open `http://127.0.0.1:9090`. The first scan runs in the background — the UI shows
progress and fills in as files are found. `Ctrl+C` stops the server.

**Tips**

- `/` jumps to the search box.
- Search syntax: `brn` fuzzy · `'brn` exact · `^brn` prefix · `brn$` suffix ·
  `!temp` exclude · `jpg | png` either · `in:photos` folder scope ·
  `type:video` / `ext:mp4` kind and format scopes.
- Click 📁 on a card to open its folder in Explorer.
- Image dimensions show up in the details drawer (ⓘ), fetched on demand.
- Videos preview inline on click; the ⛶ button opens fullscreen.
- In the overlay: ←/→ page (wrapping), click an image to zoom, Esc closes.

## Demo

A live demo runs entirely client-side — the real UI (search, tree, chips, views,
viewer, themes) against 31 bundled sample files, no server needed:

**https://kibotu.github.io/media-browser/**

It deploys to GitHub Pages on every push to main. To preview locally, serve the
repo root (`python -m http.server`) and open `/demo.html` — same layout as the
deployed site. Video previews and playback need the local server; everything
else works in the demo.

![Media browser grid view](docs/screenshot.png)

## Build / test

No build step — plain HTML/CSS/JS served by Python.

```powershell
uv run pytest              # 27 server integration tests
node --test tests/search.test.mjs   # 13 search-engine tests (needs Node ≥ 20)
```

## Project layout

```
media_browser.py     # the whole server: scan, API, static file serving
static/              # index.html, style.css, search.js, app.js — the UI
demo.html, demo.js   # client-side demo harness — repo root, mirrors the Pages layout
docs/                # screenshot for the README
.github/workflows/   # Pages deploy + test/build/release
tests/               # server integration tests + search-engine tests
CHANGELOG.md         # Keep a Changelog format
progress.md          # work log
```

## Notes & limits

- Video previews use the browser's own decoder for the first frame (no ffmpeg dependency).
  `.avi`/`.wmv`/some `.mkv` may not decode in every browser — Chrome handles most.
- Exclusions are substring matches on directory paths; keep them narrow or you'll hide
  real media. See `DEFAULT_EXCLUDES` in `media_browser.py`.
- The server binds to `127.0.0.1` only — it is not exposed to your network. Requests are
  also checked against their `Host`/`Origin` headers, so a malicious web page can't rebind
  a hostname to this port and read your files.
- Windows-only: drive detection and `open in default app` rely on Windows APIs.