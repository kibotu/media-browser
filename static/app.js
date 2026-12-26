'use strict';

// ---------- state ----------

const S = {
  files: [],          // all scanned files
  cursor: 0,          // how many we've pulled from /api/index
  scanning: true,
  kind: 'all', ext: 'all', folder: null,
  q: '', sort: 'name', view: 'grid-m',
  shown: 0,           // how many results are in the DOM (batch rendering)
  filtered: [],
  drawerFile: null,
  overlayIdx: -1,
  activeMedia: null,  // the one media element currently playing, anywhere
};

const BATCH = 120;
const $ = id => document.getElementById(id);
const feed = $('feed'), status = $('status'), search = $('search');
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
const mediaUrl = f => '/media/' + encodeURIComponent((f.dir + '/' + f.name).replace(/[\\/]+/g, '/'));
const thumbUrl = (f, w) => '/api/thumb?path=' + encodeURIComponent(f.dir + '/' + f.name) + '&w=' + w;

// ---------- scan polling ----------

async function poll() {
  const r = await fetch('/api/index?from=' + S.cursor);
  const d = await r.json();
  if (d.files.length) {
    S.files.push(...d.files);
    S.cursor += d.files.length;
    render();
    refreshSidebar();
  }
  S.scanning = !d.done;
  status.innerHTML = S.scanning
    ? `<div class="progress"><div class="bar"></div></div><span>Scanning… ${d.total.toLocaleString()} files · ${d.dirs.toLocaleString()} folders · ${d.elapsed}s</span>`
    : `<span>${S.files.length.toLocaleString()} files indexed in ${d.elapsed}s</span>`;
  if (S.scanning) setTimeout(poll, 2000);
  else refreshSidebar();
}

// ---------- filtering ----------

function compute() {
  const q = S.q.toLowerCase();
  const out = S.files.filter(f =>
    (S.kind === 'all' || f.kind === S.kind) &&
    (S.ext === 'all' || f.ext === S.ext) &&
    (S.folder === null || f.dir === S.folder) &&
    (!q || f.name.toLowerCase().includes(q) || f.dir.toLowerCase().includes(q))
  );
  const dir = S.sort.startsWith('-') ? -1 : 1;
  const key = S.sort.replace('-', '');
  out.sort((a, b) => {
    if (key === 'name') return dir * a.name.localeCompare(b.name);
    if (key === 'kind') return dir * (a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
    return dir * ((a[key] - b[key]) || a.name.localeCompare(b.name));
  });
  S.filtered = out;
}

function tileWidth() {
  return { 'grid-s': 120, 'grid-m': 190, 'grid-l': 300, list: 72 }[S.view];
}

// ---------- rendering ----------

function thumbHtml(f) {
  if (f.kind === 'image') {
    // SVGs: the browser is the rasterizer — no server-side thumbnail needed
    const src = f.ext === 'svg' ? mediaUrl(f) : thumbUrl(f, tileWidth() * 2);
    return `<img loading="lazy" src="${src}" onerror="this.closest('.thumb').innerHTML='<div class=ph>🖼️<small>${f.ext.toUpperCase()}</small></div>'">`;
  }
  // video: real first-frame preview; batched rendering keeps concurrent fetches sane
  if (f.kind === 'video') return `<video preload="metadata" muted src="${mediaUrl(f)}"></video>`;
  if (f.kind === 'audio') return `<div class="ph">🎵<small>${f.ext.toUpperCase()}</small></div>`;
  return `<div class="ph">📄</div>`;
}

function render() {
  stopAllMedia(); // DOM is rebuilt, so any inline player is gone — keep state honest
  compute();
  S.shown = Math.max(S.shown, Math.min(BATCH, S.filtered.length));
  const slice = S.filtered.slice(0, S.shown);
  feed.className = 'feed ' + S.view;
  if (!slice.length) {
    feed.innerHTML = `<div class="empty">${S.scanning ? 'Waiting for scan…' : 'No files match — try clearing filters.'}</div>`;
    return;
  }
  feed.innerHTML = slice.map((f, i) => `
    <article class="card" data-i="${i}">
      <div class="thumb" data-act="play">${thumbHtml(f)}</div>
      <div class="card-info">
        <div class="card-name" title="${esc(f.name)}">${esc(f.name)}</div>
        <div class="card-dir" title="${esc(f.dir)}">${esc(f.dir)}</div>
        <div class="card-meta">
          <span class="badge badge-${f.kind}">${f.kind}</span>
          <span>${f.ext.toUpperCase()}</span><span>${fmtSize(f.size)}</span>
        </div>
        <div class="card-actions">
          <button class="primary" data-act="play">▶ ${f.kind === 'image' ? 'View' : 'Play'}</button>
          <button data-act="info">ⓘ Details</button>
          <button data-act="folder">📁</button>
        </div>
      </div>
    </article>`).join('');
}

function refreshSidebar() {
  const kinds = {}, exts = {}, dirs = {};
  for (const f of S.files) {
    kinds[f.kind] = (kinds[f.kind] || 0) + 1;
    exts[f.ext] = (exts[f.ext] || 0) + 1;
    dirs[f.dir] = (dirs[f.dir] || 0) + 1;
  }
  // ext options (respect kind filter)
  const cur = extFilter.value;
  const fe = {};
  for (const f of S.files) {
    if (S.kind !== 'all' && f.kind !== S.kind) continue;
    fe[f.ext] = (fe[f.ext] || 0) + 1;
  }
  extFilter.innerHTML = '<option value="all">All formats</option>' +
    Object.entries(fe).sort((a, b) => b[1] - a[1])
      .map(([e, n]) => `<option value="${e}">${e.toUpperCase()} (${n.toLocaleString()})</option>`).join('');
  if (fe[cur]) extFilter.value = cur;

  // folder list, top 200 by count
  const top = Object.entries(dirs).sort((a, b) => b[1] - a[1]).slice(0, 200);
  folderList.innerHTML = top.map(([d, n]) =>
    `<div class="folder-item${S.folder === d ? ' on' : ''}" data-dir="${esc(d)}" title="${esc(d)}">📁 ${esc(shortDir(d))}<span class="count">${n.toLocaleString()}</span></div>`
  ).join('');

  stats.innerHTML = `<div>Images <b>${(kinds.image || 0).toLocaleString()}</b></div>` +
    `<div>Videos <b>${(kinds.video || 0).toLocaleString()}</b></div>` +
    `<div>Audio <b>${(kinds.audio || 0).toLocaleString()}</b></div>` +
    `<div>Shown <b>${S.filtered.length.toLocaleString()}</b></div>`;
}

function shortDir(d) {
  const parts = d.split(/[\\/]+/);
  return parts.length > 3 ? '…\\' + parts.slice(-2).join('\\') : d;
}

// ---------- one-at-a-time media ----------

const VT_NAME = 'media-shared';
const hasVT = () => typeof document.startViewTransition === 'function' &&
  !matchMedia('(prefers-reduced-motion: reduce)').matches;

function stopAllMedia() {
  if (S.activeMedia) { try { S.activeMedia.pause(); } catch {} S.activeMedia = null; }
  document.querySelectorAll('.card.playing').forEach(c => c.classList.remove('playing'));
  ovMedia.innerHTML = '';
}

function playInline(f, i) {
  stopAllMedia();
  const card = feed.querySelector(`.card[data-i="${i}"]`);
  if (!card) return;
  const thumb = card.querySelector('.thumb');
  if (f.kind === 'image') {
    // images: just open the overlay viewer
    openOverlay(i);
    return;
  }
  const el = document.createElement(f.kind === 'video' ? 'video' : 'audio');
  el.src = mediaUrl(f);
  el.controls = true;
  el.autoplay = true;
  if (f.kind === 'video') {
    thumb.innerHTML = '';
    thumb.appendChild(el);
    const fs = document.createElement('button');
    fs.className = 'fs-btn';
    fs.textContent = '⛶ Fullscreen';
    fs.onclick = e => { e.stopPropagation(); openOverlay(i); };
    thumb.appendChild(fs);
  } else {
    thumb.innerHTML = '';
    thumb.appendChild(el);
  }
  card.classList.add('playing');
  S.activeMedia = el;
}

function openOverlay(i) {
  stopAllMedia();
  const f = S.filtered[i];
  const wasHidden = overlay.hidden;
  S.overlayIdx = i;
  ovTitle.textContent = `${f.name}  ·  ${fmtSize(f.size)}`;
  ovCount.textContent = `${i + 1} / ${S.filtered.length}`;

  const thumbImg = f.kind === 'image' ? feed.querySelector(`.card[data-i="${i}"] .thumb img`) : null;
  // shared-element morph only when coming from the overview and the source card is on screen
  const morph = f.kind === 'image' && thumbImg && wasHidden && hasVT();

  const build = () => {
    if (f.kind === 'image') {
      ovMedia.innerHTML = `<img src="${mediaUrl(f)}" alt="${esc(f.name)}">`;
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
  const morph = ovImg && thumbImg && hasVT();

  const teardown = () => {
    overlay.hidden = true;
    ovMedia.innerHTML = '';
    S.activeMedia = null;
    document.querySelectorAll('.card.playing').forEach(c => c.classList.remove('playing'));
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
  const n = S.overlayIdx + step;
  if (n < 0 || n >= S.filtered.length) return;
  openOverlay(n);
}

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
  S.folder = S.folder === item.dataset.dir ? null : item.dataset.dir;
  S.shown = BATCH;
  refreshSidebar();
  render();
});

$('kindTabs').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  S.kind = b.dataset.kind;
  document.querySelectorAll('#kindTabs button').forEach(x => x.classList.toggle('on', x === b));
  S.shown = BATCH;
  refreshSidebar();
  render();
});

let searchTimer;
search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { S.q = search.value.trim(); S.shown = BATCH; render(); }, 180);
});
extFilter.addEventListener('change', () => { S.ext = extFilter.value; S.shown = BATCH; render(); });
sortSel.addEventListener('change', () => { S.sort = sortSel.value; render(); });
viewSel.addEventListener('change', () => { S.view = viewSel.value; render(); });

// lazy batches on scroll
window.addEventListener('scroll', () => {
  if (S.scanning) return;
  const nearBottom = window.innerHeight + window.scrollY > document.body.offsetHeight - 600;
  if (nearBottom && S.shown < S.filtered.length) { S.shown += BATCH; render(); }
}, { passive: true });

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

poll();