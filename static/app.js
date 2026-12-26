'use strict';

// ---------- state ----------

const S = {
  files: [],          // all scanned files
  cursor: 0,          // how many we've pulled from /api/index
  scanning: true,
  kind: 'all', ext: 'all', folder: null,
  q: '', sort: 'name', view: 'grid-m',
  filtered: [],
  drawerFile: null,
  overlayIdx: -1,
  activeMedia: null,  // the one media element currently playing, anywhere
  playingCell: null,  // the card cell hosting it (pool-recycled, so tracked by ref)
  playingFile: null,
};

// virtualizer: only the cells near the viewport exist in the DOM
const V = { cols: 1, cellW: 0, rowH: 0, gap: 10, cells: [] };
const OVERSCAN_ROWS = 1.5;

const $ = id => document.getElementById(id);
const feed = $('feed'), status = $('status'), search = $('search'), chipsEl = $('chips');
const extFilter = $('extFilter'), sortSel = $('sortSel'), viewSel = $('viewSel');
const folderList = $('folderList'), stats = $('stats');
const overlay = $('overlay'), ovMedia = $('ovMedia'), ovTitle = $('ovTitle'), ovCount = $('ovCount');
const drawer = $('drawer'), drawerBody = $('drawerBody');

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function fmtSize(b) {
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
  if (b < 1073741824) return (b / 1048576).toFixed(1) + ' MB';
  return (b / 1073741824).toFixed(2) + ' GB';
}
function fmtDate(ms) {
  return new Date(ms * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
// f.url / f.thumb let a demo feed carry its own data-URI media; the server
// never sets them, so this is a no-op in production
const mediaUrl = f => f.url || '/media/' + encodeURIComponent((f.dir + '/' + f.name).replace(/[\\/]+/g, '/'));
const thumbUrl = (f, w) => f.thumb || '/api/thumb?path=' + encodeURIComponent(f.dir + '/' + f.name) + '&w=' + w;

// ---------- scan polling ----------

async function poll() {
  const r = await fetch('/api/index?from=' + S.cursor);
  const d = await r.json();
  if (d.files.length) {
    S.files.push(...d.files);
    S.cursor += d.files.length;
    layout();
    render();
    refreshSidebar();
  }
  S.scanning = !d.done;
  status.innerHTML = S.scanning
    ? `<div class="progress"><div class="bar"></div></div><span>Scanning… ${d.total.toLocaleString()} files · ${d.dirs.toLocaleString()} folders · ${d.elapsed}s</span>`
    : `<span>${S.files.length.toLocaleString()} files indexed in ${d.elapsed}s</span>`;
  if (S.scanning) setTimeout(poll, 2000);
  else { refreshSidebar(); renderChips(); }
}

// ---------- filtering + ranking (search.js) ----------

function compute() {
  const P = Search.parse(S.q);
  const scored = P.groups.length > 0;
  const out = [];
  for (const f of S.files) {
    if (S.kind !== 'all' && f.kind !== S.kind) continue;
    if (S.ext !== 'all' && f.ext !== S.ext) continue;
    if (S.folder && !Search.inFolder(f.dir, S.folder)) continue;   // subtree, not exact match
    if (!Search.scopeOk(f, P.scopes)) continue;
    if (scored) {
      const r = Search.scoreFile(f, P);
      if (!r.ok) continue;
      out.push({ f, s: r.score });
    } else out.push({ f, s: 0 });
  }
  if (scored) {
    // ranking is the sort: score desc, then name, then folder
    out.sort((a, b) => (b.s - a.s) || a.f.name.localeCompare(b.f.name) || a.f.dir.localeCompare(b.f.dir));
  } else {
    const dir = S.sort.startsWith('-') ? -1 : 1;
    const key = S.sort.replace('-', '');
    out.sort((a, b) => {
      if (key === 'name') return dir * a.f.name.localeCompare(b.f.name);
      if (key === 'kind') return dir * (a.f.kind.localeCompare(b.f.kind) || a.f.name.localeCompare(b.f.name));
      return dir * ((a.f[key] - b.f[key]) || a.f.name.localeCompare(b.f.name));
    });
  }
  S.filtered = out.map(o => o.f);
}

function render() {
  compute();
  renderWindow();
  updateStats();
}

// ---------- virtualized feed ----------

function tileWidth() {
  return { 'grid-s': 120, 'grid-m': 190, 'grid-l': 300, list: 72 }[S.view];
}

// Offscreen probe card: measures the real row height for the current tile size
// instead of guessing it. Mirrors the feed's view classes so CSS applies.
let probeWrap = null, probe = null;
function makeProbe() {
  probeWrap = document.createElement('div');
  probeWrap.className = 'feed probe-wrap';
  probeWrap.innerHTML =
    '<article class="card probe">' +
    '<div class="thumb"></div>' +
    '<div class="card-info">' +
    '<div class="card-name">sample-image.png</div>' +
    '<div class="card-dir">C:\\some\\folder</div>' +
    '<div class="card-meta"><span class="badge badge-image">image</span><span>PNG</span><span>1.2 MB</span></div>' +
    '<div class="card-actions"><button class="primary">▶ View</button><button>ⓘ Details</button><button>📁</button></div>' +
    '</div></article>';
  document.body.appendChild(probeWrap);
  probe = probeWrap.querySelector('.card');
}

function layout() {
  const w = feed.clientWidth;
  const tile = tileWidth();
  const isList = S.view === 'list';
  const cols = isList ? 1 : Math.max(1, Math.floor((w + V.gap) / (tile + V.gap)));
  const cellW = isList ? w : (w - (cols - 1) * V.gap) / cols;
  probeWrap.className = 'feed ' + S.view;
  probe.style.width = cellW + 'px';
  Object.assign(V, { cols, cellW, rowH: probe.offsetHeight });
  feed.className = 'feed ' + S.view;
}

// Videos load their first frame only near the viewport (web.dev lazy-media guidance);
// images are cheap cached JPEGs and load with the cell.
const vidIO = new IntersectionObserver(entries => {
  for (const e of entries) {
    const v = e.target;
    if (v._pend && e.isIntersecting) { v.src = v._pend; v._pend = null; }
  }
}, { rootMargin: '150px' });

function ensureImg(cell) {
  if (!cell._img) {
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.onerror = () => {          // broken/undecodable image: show the format placeholder
      img.style.display = 'none';
      const ph = ensurePh(cell);
      ph.style.display = '';
      ph.innerHTML = '🖼️<small>' + cell._ext.textContent + '</small>';
    };
    cell._thumb.appendChild(img);
    cell._img = img;
  }
  return cell._img;
}

function ensureVid(cell) {
  if (!cell._vid) {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    vidIO.observe(v);
    cell._thumb.appendChild(v);
    cell._vid = v;
  }
  return cell._vid;
}

function ensureAud(cell) {
  if (!cell._aud) {
    const a = document.createElement('audio');
    cell._thumb.appendChild(a);
    cell._aud = a;
  }
  return cell._aud;
}

function ensurePh(cell) {
  if (!cell._ph) {
    const ph = document.createElement('div');
    ph.className = 'ph';
    cell._thumb.appendChild(ph);
    cell._ph = ph;
  }
  return cell._ph;
}

function showThumb(cell, f) {
  const img = ensureImg(cell), vid = ensureVid(cell), ph = ensurePh(cell);
  img.style.display = f.kind === 'image' ? '' : 'none';
  vid.style.display = f.kind === 'video' ? '' : 'none';
  ph.style.display = (f.kind === 'audio' || f.kind === 'other') ? '' : 'none';
  if (f.kind === 'image') {
    // SVGs: the browser is the rasterizer — no server-side thumbnail needed
    const src = f.ext === 'svg' ? mediaUrl(f) : thumbUrl(f, Math.max(200, Math.round(V.cellW * 2)));
    if (cell._img.getAttribute('src') !== src) cell._img.setAttribute('src', src);
  } else if (f.kind === 'video') {
    const url = mediaUrl(f);
    if (cell._vid.getAttribute('src') !== url) {
      cell._vid.removeAttribute('src');
      cell._vid.load();            // cancel any in-flight fetch for the old file
      cell._vid._pend = url;       // observer attaches it when near the viewport
    }
  } else {
    ph.innerHTML = f.kind === 'audio' ? '🎵<small>' + f.ext.toUpperCase() + '</small>' : '📄';
  }
}

function makeCell() {
  const cell = document.createElement('article');
  cell.className = 'card';
  cell.innerHTML =
    '<div class="thumb"></div>' +
    '<div class="card-info">' +
    '<div class="card-name"></div>' +
    '<div class="card-dir"></div>' +
    '<div class="card-meta"><span class="badge"></span><span class="c-ext"></span><span class="c-size"></span></div>' +
    '<div class="card-actions">' +
    '<button class="primary" data-act="play"></button>' +
    '<button data-act="info">ⓘ Details</button>' +
    '<button data-act="folder">📁</button>' +
    '</div></div>';
  cell._thumb = cell.querySelector('.thumb');
  cell._name = cell.querySelector('.card-name');
  cell._dir = cell.querySelector('.card-dir');
  cell._badge = cell.querySelector('.badge');
  cell._ext = cell.querySelector('.c-ext');
  cell._size = cell.querySelector('.c-size');
  cell._play = cell.querySelector('.primary');
  cell._img = null; cell._vid = null; cell._aud = null; cell._ph = null; cell._fs = null;
  cell.style.display = 'none';
  feed.appendChild(cell);
  return cell;
}

function assignCell(cell, f, gi) {
  if (S.playingCell === cell && S.playingFile !== f) stopAllMedia();  // recycled mid-play
  cell.dataset.i = gi;
  cell._name.textContent = f.name;
  cell._name.title = f.name;
  cell._dir.textContent = f.dir;
  cell._dir.title = f.dir;
  cell._badge.className = 'badge badge-' + f.kind;
  cell._badge.textContent = f.kind;
  cell._ext.textContent = f.ext.toUpperCase();
  cell._size.textContent = fmtSize(f.size);
  cell._play.textContent = f.kind === 'image' ? '▶ View' : '▶ Play';
  showThumb(cell, f);
}

function renderWindow() {
  const n = S.filtered.length;
  const rows = Math.max(1, Math.ceil(n / V.cols));
  const feedTop = feed.getBoundingClientRect().top + window.scrollY;
  feed.style.height = (rows * (V.rowH + V.gap) - V.gap) + 'px';

  if (!n) {
    if (V.cells.length || !feed.querySelector('.empty')) {
      stopAllMedia();
      for (const c of V.cells) c.remove();
      V.cells.length = 0;
      feed.innerHTML = '';
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = S.scanning ? 'Waiting for scan…' : 'No files match — try clearing filters.';
      feed.appendChild(empty);
    }
    return;
  }

  // window of rows overlapping the viewport, plus overscan
  const margin = V.rowH * OVERSCAN_ROWS;
  const firstRow = Math.max(0, Math.floor((window.scrollY - feedTop - margin) / (V.rowH + V.gap)));
  const lastRow = Math.min(rows - 1, Math.ceil((window.scrollY + window.innerHeight - feedTop + margin) / (V.rowH + V.gap)));
  const first = firstRow * V.cols;
  const last = Math.min(n - 1, (lastRow + 1) * V.cols - 1);

  while (V.cells.length < last - first + 1) V.cells.push(makeCell());
  for (let s = 0; s < V.cells.length; s++) {
    const cell = V.cells[s], gi = first + s;
    if (gi > last || gi >= n) {
      if (cell.style.display !== 'none') {
        if (S.playingCell === cell) stopAllMedia();
        cell.style.display = 'none';
      }
      continue;
    }
    cell.style.display = '';
    const f = S.filtered[gi];
    if (cell._f !== f) { assignCell(cell, f, gi); cell._f = f; }
    const col = gi % V.cols, row = (gi / V.cols) | 0;
    cell.style.left = (col * (V.cellW + V.gap)) + 'px';
    cell.style.top = (row * (V.rowH + V.gap)) + 'px';
    cell.style.width = V.cellW + 'px';
    cell.style.height = V.rowH + 'px';
  }
}

// ---------- sidebar: folder tree ----------

let tree = { roots: [], nodes: new Map() };
const treeOpen = {};            // path → open, survives rebuilds while scanning
let treeSig = '';

function buildTree() {
  const dirs = {};
  for (const f of S.files) dirs[f.dir] = (dirs[f.dir] || 0) + 1;
  const nodes = new Map(), roots = [];
  for (const [d, n] of Object.entries(dirs)) {
    const segs = d.split(/[\\/]+/).filter(Boolean);
    let path = '', parent = null;
    for (let i = 0; i < segs.length; i++) {
      path = path ? path + '\\' + segs[i] : segs[i];
      let node = nodes.get(path);
      if (!node) {
        // roots and their children start expanded; deeper levels stay folded
        node = { path, label: i === 0 ? segs[i] + '\\' : segs[i], depth: i, count: 0, kids: [],
                 open: treeOpen[path] !== undefined ? treeOpen[path] : i <= 1 };
        nodes.set(path, node);
        if (parent) parent.kids.push(node); else roots.push(node);
      }
      node.count += n;          // subtree total: every ancestor accumulates
      parent = node;
    }
  }
  tree = { roots, nodes };
}

function renderTree() {
  const rows = [];
  (function walk(list) {
    for (const node of list) {
      rows.push(node);
      if (node.open && node.kids.length) walk(node.kids);
    }
  })(tree.roots);
  const shown = rows.slice(0, 400);
  const sig = shown.map(x => x.path + ':' + x.count + (x.open ? '+' : '-')).join('\n');
  if (sig === treeSig) return;  // scanning poll: skip DOM churn when nothing changed
  treeSig = sig;
  folderList.innerHTML = shown.map(x =>
    `<div class="folder-item${S.folder === x.path ? ' on' : ''}" data-path="${esc(x.path)}" style="margin-left:${x.depth * 10}px" title="${esc(x.path)}">` +
    `<span class="twist">${x.kids.length ? (x.open ? '▾' : '▸') : '·'}</span>` +
    `${esc(x.label)}<span class="count">${x.count.toLocaleString()}</span></div>`
  ).join('');
}

function refreshSidebar() {
  const fe = {};
  for (const f of S.files) {
    if (S.kind !== 'all' && f.kind !== S.kind) continue;
    fe[f.ext] = (fe[f.ext] || 0) + 1;
  }
  // ext options (respect kind filter)
  const cur = extFilter.value;
  extFilter.innerHTML = '<option value="all">All formats</option>' +
    Object.entries(fe).sort((a, b) => b[1] - a[1])
      .map(([e, n]) => `<option value="${e}">${e.toUpperCase()} (${n.toLocaleString()})</option>`).join('');
  if (fe[cur]) extFilter.value = cur;

  buildTree();
  renderTree();
  updateStats();
}

function updateStats() {
  const kinds = {};
  for (const f of S.files) kinds[f.kind] = (kinds[f.kind] || 0) + 1;
  stats.innerHTML = `<div>Images <b>${(kinds.image || 0).toLocaleString()}</b></div>` +
    `<div>Videos <b>${(kinds.video || 0).toLocaleString()}</b></div>` +
    `<div>Audio <b>${(kinds.audio || 0).toLocaleString()}</b></div>` +
    `<div>Shown <b>${S.filtered.length.toLocaleString()}</b></div>`;
}

// ---------- active-filter chips ----------

const KIND_LABEL = { image: 'Images', video: 'Videos', audio: 'Audio' };

function renderChips() {
  const chips = [];
  if (S.kind !== 'all') chips.push(['kind', KIND_LABEL[S.kind]]);
  if (S.ext !== 'all') chips.push(['ext', 'Format: ' + S.ext.toUpperCase()]);
  if (S.folder) chips.push(['folder', 'Folder: ' + S.folder]);
  chipsEl.hidden = !chips.length;
  chipsEl.innerHTML = chips.map(([act, label]) =>
    `<button class="chip" data-clear="${act}" title="Remove this filter">${esc(label)} <span class="x">✕</span></button>`
  ).join('') + (chips.length > 1 ? '<button class="chip ghost" data-clear="all">Clear all</button>' : '');
}

function clearFilter(act) {
  if (act === 'kind') { S.kind = 'all'; syncKindTabs(); }
  else if (act === 'ext') { S.ext = 'all'; extFilter.value = 'all'; }
  else if (act === 'folder') S.folder = null;
  else if (act === 'all') { S.kind = 'all'; S.ext = 'all'; S.folder = null; syncKindTabs(); extFilter.value = 'all'; }
  renderChips();
  refreshSidebar();
  render();
}

function syncKindTabs() {
  document.querySelectorAll('#kindTabs button').forEach(x => x.classList.toggle('on', x.dataset.kind === S.kind));
}

// ---------- one-at-a-time media ----------

const VT_NAME = 'media-shared';
const hasVT = () => typeof document.startViewTransition === 'function' &&
  !matchMedia('(prefers-reduced-motion: reduce)').matches;

function stopAllMedia() {
  if (S.activeMedia) { try { S.activeMedia.pause(); } catch {} S.activeMedia = null; }
  const cell = S.playingCell;
  if (cell) {
    cell.classList.remove('playing');
    if (cell._fs) cell._fs.style.display = 'none';
    S.playingCell = null; S.playingFile = null;
  }
  ovMedia.innerHTML = '';
}

function playInline(f, i) {
  stopAllMedia();
  const cell = feed.querySelector(`.card[data-i="${i}"]`);
  if (!cell) return;
  if (f.kind === 'image') { openOverlay(i); return; }
  const el = f.kind === 'video' ? ensureVid(cell) : ensureAud(cell);
  ensureImg(cell).style.display = 'none';
  ensurePh(cell).style.display = 'none';
  el.style.display = '';
  el.muted = false;
  el.controls = true;
  el.autoplay = true;
  el.src = mediaUrl(f);
  cell.classList.add('playing');
  S.playingCell = cell; S.playingFile = f; S.activeMedia = el;
  if (f.kind === 'video') {
    if (!cell._fs) {
      cell._fs = document.createElement('button');
      cell._fs.className = 'fs-btn';
      cell._fs.textContent = '⛶ Fullscreen';
      cell._thumb.appendChild(cell._fs);
    }
    cell._fs.style.display = '';
    cell._fs.onclick = e => { e.stopPropagation(); openOverlay(i); };
  }
}

// ---------- overlay viewer ----------

let savedFocus = null, scrollLocked = false;
function lockScroll() { if (!scrollLocked) { scrollLocked = true; document.body.style.overflow = 'hidden'; } }
function unlockScroll() { if (scrollLocked) { scrollLocked = false; document.body.style.overflow = ''; } }

function openOverlay(i) {
  stopAllMedia();
  const f = S.filtered[i];
  const wasHidden = overlay.hidden;
  S.overlayIdx = i;
  ovTitle.textContent = `${f.name}  ·  ${fmtSize(f.size)}`;
  ovCount.textContent = `${i + 1} / ${S.filtered.length}`;

  const thumbImg = f.kind === 'image' ? feed.querySelector(`.card[data-i="${i}"] .thumb img`) : null;
  // shared-element morph only when coming from the overview, the source card is
  // actually on screen, and the API is available
  const morph = f.kind === 'image' && thumbImg && thumbImg.style.display !== 'none' &&
    thumbImg.offsetParent !== null && wasHidden && hasVT();

  const build = () => {
    if (f.kind === 'image') {
      const img = document.createElement('img');
      img.src = mediaUrl(f);
      img.alt = f.name;
      img.title = 'Click to zoom';
      img.onclick = () => {
        img.classList.toggle('zoomed');
        ovMedia.classList.toggle('zoombox', img.classList.contains('zoomed'));
      };
      ovMedia.appendChild(img);
    } else if (f.kind === 'video') {
      const v = document.createElement('video');
      v.src = mediaUrl(f); v.controls = true; v.autoplay = true;
      ovMedia.appendChild(v);
      S.activeMedia = v;
    } else if (f.kind === 'audio') {
      const a = document.createElement('audio');
      a.src = mediaUrl(f); a.controls = true; a.autoplay = true;
      ovMedia.appendChild(a);
      S.activeMedia = a;
    } else {
      ovMedia.innerHTML = `<div class="ph" style="font-size:3rem">📄</div>`;
    }
    overlay.hidden = false;
    if (wasHidden) {
      savedFocus = document.activeElement;
      lockScroll();
      overlay.focus();
    }
  };

  if (morph) {
    thumbImg.style.viewTransitionName = VT_NAME;
    const t = document.startViewTransition(() => {
      // hide the original so the new snapshot has exactly one element with the name
      thumbImg.style.display = 'none';
      build();
      const img = ovMedia.querySelector('img');
      if (img) img.style.viewTransitionName = VT_NAME;
    });
    const restore = () => {
      thumbImg.style.display = '';
      thumbImg.style.viewTransitionName = '';
      const img = ovMedia.querySelector('img');
      if (img) img.style.viewTransitionName = '';
    };
    t.finished.then(restore, restore);
  } else {
    build();
  }
}

function closeOverlay() {
  const f = S.filtered[S.overlayIdx];
  const ovImg = ovMedia.querySelector('img');
  const thumbImg = f && f.kind === 'image' ? feed.querySelector(`.card[data-i="${S.overlayIdx}"] .thumb img`) : null;
  const morph = ovImg && thumbImg && thumbImg.style.display !== 'none' && hasVT();

  const teardown = () => {
    stopAllMedia();
    overlay.hidden = true;
    unlockScroll();
    if (savedFocus && savedFocus.isConnected) savedFocus.focus();
    savedFocus = null;
  };

  if (morph) {
    ovImg.style.viewTransitionName = VT_NAME;
    const t = document.startViewTransition(() => {
      teardown();
      thumbImg.style.viewTransitionName = VT_NAME;
    });
    t.finished.then(() => {
      thumbImg.style.viewTransitionName = '';
    }).catch(() => {});
  } else {
    teardown();
  }
}

function ovNav(step) {
  const n = S.filtered.length;
  if (!n) return;
  openOverlay((S.overlayIdx + step + n) % n);   // wrap around, like every good lightbox
}

// click outside the media closes the viewer — not on controls, and not when the
// pointer travelled (a zoomed-canvas drag-scroll ends in a click)
let downX = 0, downY = 0;
overlay.addEventListener('mousedown', e => { downX = e.clientX; downY = e.clientY; });
overlay.addEventListener('click', e => {
  if (e.target.closest('img, video, audio, button')) return;
  if (Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY) > 8) return;
  closeOverlay();
});

// keep Tab inside the dialog while it's open
overlay.addEventListener('keydown', e => {
  if (e.key !== 'Tab' || overlay.hidden) return;
  const btns = ['ovFolder', 'ovClose', 'ovPrev', 'ovNext'].map($).filter(b => b.offsetParent !== null);
  if (!btns.length) return;
  const first = btns[0], last = btns[btns.length - 1];
  if (!overlay.contains(document.activeElement)) { e.preventDefault(); first.focus(); return; }
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

// ---------- info drawer ----------

async function showInfo(f) {
  S.drawerFile = f;
  const info = await fetch('/api/info?path=' + encodeURIComponent(f.dir + '/' + f.name)).then(r => r.json()).catch(() => null);
  const rows = [
    ['Name', esc(f.name)],
    ['Type', `${f.kind} · ${f.ext.toUpperCase()}`],
    ['Size', fmtSize(f.size)],
    ['Modified', fmtDate(f.mtime)],
    ...(info && info.width ? [['Dimensions', `${info.width} × ${info.height} px`]] : []),
    ['Folder', esc(f.dir)],
    ['Full path', `<span class="v" style="font-size:.75rem">${esc(f.path || f.dir + '/' + f.name)}</span>`],
  ];
  drawerBody.innerHTML = rows.map(([k, v]) => `<div class="kv"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('') +
    `<div class="drawer-actions">
      <button data-act="copy">📋 Copy path</button>
      <button data-act="folder">📁 Open folder</button>
      <button data-act="file">↗ Open file</button>
    </div>`;
  drawer.hidden = false;
}

function openFolder(dir) { fetch('/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: dir }) }); }

async function copyPath(f) {
  const p = (f.path || f.dir + '/' + f.name).replace(/\//g, '\\');
  try { await navigator.clipboard.writeText(p); } catch {}
}

// ---------- events ----------

let clickIdx = -1; // last card interaction index, reused by drawer actions
feed.addEventListener('click', e => {
  const btn = e.target.closest('[data-act]');
  const card = e.target.closest('.card');
  if (!card) return;
  const i = +card.dataset.i;
  const f = S.filtered[i];
  clickIdx = i;
  const act = btn ? btn.dataset.act : 'play';
  if (act === 'play') playInline(f, i);
  else if (act === 'info') showInfo(f);
  else openFolder(f.dir);
});

drawer.addEventListener('click', e => {
  const btn = e.target.closest('button[data-act]');
  const f = S.drawerFile;
  if (!btn || !f) return;
  if (btn.dataset.act === 'copy') copyPath(f);
  else if (btn.dataset.act === 'folder') openFolder(f.dir);
  else if (btn.dataset.act === 'file') fetch('/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: f.dir + '/' + f.name }) });
});
$('drawerClose').onclick = () => { drawer.hidden = true; };
$('ovClose').onclick = closeOverlay;
$('ovFolder').onclick = () => { const f = S.filtered[S.overlayIdx]; if (f) openFolder(f.dir); };
$('ovPrev').onclick = () => ovNav(-1);
$('ovNext').onclick = () => ovNav(1);

folderList.addEventListener('click', e => {
  const item = e.target.closest('.folder-item');
  if (!item) return;
  const path = item.dataset.path;
  const node = tree.nodes.get(path);
  if (e.target.closest('.twist') && node && node.kids.length) {
    node.open = !node.open;
    treeOpen[path] = node.open;
    treeSig = '';
    renderTree();
    return;
  }
  S.folder = S.folder === path ? null : path;
  renderChips();
  refreshSidebar();
  render();
});

$('kindTabs').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  S.kind = b.dataset.kind;
  syncKindTabs();
  renderChips();
  refreshSidebar();
  render();
});

chipsEl.addEventListener('click', e => {
  const b = e.target.closest('button[data-clear]');
  if (b) clearFilter(b.dataset.clear);
});

let searchTimer;
search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { S.q = search.value.trim(); render(); }, 180);
});
extFilter.addEventListener('change', () => { S.ext = extFilter.value; renderChips(); render(); });
sortSel.addEventListener('change', () => { S.sort = sortSel.value; render(); });
viewSel.addEventListener('change', () => { S.view = viewSel.value; layout(); render(); });

// scroll → re-window the virtual feed (one rAF per frame, max)
let scrollRaf = 0;
window.addEventListener('scroll', () => {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; renderWindow(); });
}, { passive: true });

let resizeRaf = 0;
window.addEventListener('resize', () => {
  if (resizeRaf) return;
  resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; layout(); renderWindow(); });
});

// theme
const themeBtn = $('themeBtn');
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  themeBtn.textContent = t === 'dark' ? '🌙' : '☀️';
  localStorage.setItem('theme', t);
}
themeBtn.onclick = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
applyTheme(localStorage.getItem('theme') || 'dark');

// mobile sidebar
$('menuBtn').onclick = () => $('sidebar').classList.toggle('open');

// keyboard
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!overlay.hidden) closeOverlay();
    else if (!drawer.hidden) drawer.hidden = true;
    else $('sidebar').classList.remove('open');
  } else if (e.key === '/' && document.activeElement !== search) {
    e.preventDefault(); search.focus();
  } else if (!overlay.hidden) {
    if (e.key === 'ArrowLeft') ovNav(-1);
    else if (e.key === 'ArrowRight') ovNav(1);
  }
});

// ---------- init ----------

makeProbe();
layout();
poll();