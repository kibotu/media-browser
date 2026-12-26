# Progress

## 2026-12-26 — Pages demo layout fix (1.5.1)

- [x] demo moved to repo root (demo.html / demo.js), refs `./static/…` —
      one layout for local preview and Pages, no more escaping `../`
      past the site root; both layouts verified over HTTP + Chrome
- [x] deploy/release workflows updated to the new paths

## 2026-12-26 — CI fix (no version bump)

- [x] The two `is_within` tests encode Windows path semantics (`normcase` is a
      no-op on POSIX), so they failed on the ubuntu runner — marked
      `skipif(sys.platform != 'win32')`; 27 pass on Windows, 25 + 2 skipped
      in CI

## 2026-12-26 — Demo page + CI (1.5.0)

- [x] `demo/` — real app.js/search.js/style.css driven by a client-side harness:
      31 sample files (inline SVG gradients + browser-synthesised WAV).
      Element media loads bypass fetch(), so demo files carry data-URI
      `url`/`thumb` (two `||` fallbacks in app.js); JSON endpoints via a
      fetch shim. Verified in Chrome: images load, audio plays (readyState 4),
      fuzzy/chips/tree/overlay all live, zero console errors
- [x] `.github/workflows/deploy-demo.yml` — assembles the site and deploys to
      GitHub Pages on push to main
- [x] `.github/workflows/release.yml` — build check + pytest + node --test,
      then `gh release create` tagged with the pyproject version, no `v`
      prefix, idempotent per version
- [x] docs/screenshot.png + README demo section with badges
- [x] Fixed: sidebar "Shown" stat was stale after search/view changes
      (updateStats() now runs from render())
- [x] Tests: 27 pytest + 13 node pass; README/CHANGELOG 1.5.0, version bumped

## 2026-12-26 — Backdrop click closes viewer (1.4.1)

- [x] Overlay click handler: closes when the click lands outside media and
      controls; an 8 px pointer-travel guard keeps zoomed drag-scrolls from
      counting as clicks — verified in Chrome (backdrop closes, drag stays,
      image click zooms, Esc closes)

## 2026-12-26 — Search engine + virtualized feed (1.4.0)

Online research first (fzf matching wiki, Immich/PhotoPrism virtualization,
Google Drive filter chips, web.dev lazy media, lightbox a11y guides), then:

- [x] `static/search.js` — pure fzf-lite scorer (boundary/camel/consecutive/
      first-char bonuses, gap penalty), tiering (prefix > suffix > exact > fuzzy),
      name > dir weighting (× 0.4), query syntax `' ^ $ ! |` + `in:` `type:` `ext:`
      scopes; 13 behavior tests (`node --test tests/`), 100k files score in ~60 ms
- [x] Folder scoping: subtree match at any depth, segment-boundary safe
      (`in:photos` matches `D:\a\photos`, never `photoshop`) — found via browser test
- [x] Virtualized feed: recycled cell pool + probe card measuring real row height;
      509 files → 77 DOM cells, scroll tracks the window (verified file 242 at mid-feed)
- [x] IntersectionObserver video gating (150 px margin); images load with the cell
- [x] Folder tree sidebar (collapse/expand, subtree counts, sig-guarded re-render)
- [x] Active-filter chips with clear-all
- [x] Lightbox: scroll lock, focus-in/trap/restore, wrap-around nav, click-to-zoom
- [x] a11y: overlay `role=dialog` + aria-modal, labelled fields — Chrome DevTools
      reports zero issues
- [x] Browser-verified in Chrome: fuzzy/negation/OR/prefix/scope searches, tree
      expand → chip → clear, overlay zoom + Esc restore, list-view geometry, drawer
- [x] Tests: 27 pytest (incl. `/search.js` served), 13 node — all pass
- [x] README, CHANGELOG 1.4.0, version bumped

## 2026-12-26 — Overhaul media browser

### Vector graphic (SVG) support

- [x] Card previews: render SVG natively in `<img>` (browser is the rasterizer),
      bypassing the Pillow thumbnail endpoint — verified in Chrome: naturalWidth 400,
      loaded, zero console errors; overlay renders it too
- [x] `/api/info`: intrinsic width/height from `width`/`height` attrs, viewBox fallback
- [x] Tests: SVG info (attrs + viewBox), native serving, thumb-endpoint behaviour — 23 pass
- [x] Browser verify done, changelog 1.3.0, version bumped, committed

### Shared element transitions (overview ⇄ fullscreen)

- [x] Native View Transitions API: card thumbnail morphs into the overlay image and back
- [x] Fixed duplicate-name abort: original thumbnail hidden mid-morph (one named element
      per snapshot), restored after `finished` — verified in Chrome, zero console errors
- [x] Videos/audio keep the fade (browsers don't snapshot media); verified inline play +
      fullscreen takeover + one-at-a-time pause still intact
- [x] Graceful degradation: no `startViewTransition` or `prefers-reduced-motion` → plain render
- [x] 340ms eased morph (`cubic-bezier(.25,.9,.3,1)`); changelog 1.2.0, version bumped

### Bugfix: media 404s on drive-root scans

- [x] `is_within()` double-separator bug: roots like `D:\` produced `d:\\`+`\` prefix that
      never matched real paths → all /media, /api/thumb, /api/info returned 404
- [x] Regression tests for drive-root boundary (incl. `C:\Users` vs `C:\UsersEvil`) — 19 tests pass
- [x] Real video previews: lazy `<video preload="metadata">` first frame (batched rendering);
      verified in Chrome: readyState 4, frame width 320, zero console errors
- [x] Indexing progress bar: indeterminate animated bar + counts during scan (verified:
      animation resolves, `slide` 1.5s, accent colour)
- [x] Fluidity pass: card hover lift + fade-in, drawer slide-in, overlay fade, smooth theme
      transitions, styled scrollbars, `prefers-reduced-motion` guard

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

### Follow-up: trust-boundary hardening (design grill)

- [x] Decisions locked: personal-first tool, Windows-only declared, in-memory index stays
      (no persistence), single-file rule soft, no publishing yet
- [x] `_local_request()` guard on every request: `Host` must name this loopback endpoint
      (name + port), `POST` must carry a same-origin `Origin` — 403 otherwise
- [x] Tests: rebinding Host, cross-origin POST, same-origin POST still routes — 26 pass
- [x] README: Windows-only declared, stale test count fixed (was 16), guard documented