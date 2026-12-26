/* demo.js — client-side harness for the demo page.
 *
 * The real app.js runs unmodified. Element media loads (img/video/audio src)
 * never pass through fetch(), so demo files carry their own data-URI urls
 * (the app's mediaUrl/thumbUrl prefer f.url/f.thumb when present). The three
 * JSON endpoints are answered by a fetch shim below — enough for the whole UI
 * (virtualized grid, fuzzy search, folder tree, chips, viewer, themes).
 * Images are inline SVG gradients; the audio file is a WAV synthesised here. */

const PAL = [
  ['#1b2735', '#e2d0a7'], ['#0f2027', '#2c5364'], ['#20002c', '#e9d66a'],
  ['#1488cc', '#27ae60'], ['#373b44', '#7bd0ff'], ['#41295c', '#f4b183'],
  ['#232526', '#414347'], ['#000428', '#004e92'], ['#2f0020', '#fc00ff'],
  ['#1a2980', '#26d0ce'],
];

function svgUri(i, w, h) {
  const [a, b] = PAL[i % PAL.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>` +
    `<rect width="${w}" height="${h}" fill="url(#g)"/></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

/* 1 s of 440 Hz as a playable WAV data URI — no binary blob in the repo */
function toneWavUri() {
  const sr = 8000, n = sr;
  const bytes = new Uint8Array(44 + n * 2);
  const dv = new DataView(bytes.buffer);
  const put = (off, str) => { for (let i = 0; i < str.length; i++) bytes[off + i] = str.charCodeAt(i); };
  put(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); put(8, 'WAVE'); put(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  put(36, 'data'); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.round(12000 * Math.sin(2 * Math.PI * 440 * i / sr)), true);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return 'data:audio/wav;base64,' + btoa(bin);
}

const now = Date.now() / 1000;
const FILES = [];
function add(dir, name, ext, kind, sizeMb, monthsAgo, url) {
  const i = FILES.length;
  const u = url || svgUri(i, 640, 400 + (i % 5) * 120);
  FILES.push({
    name, dir, path: dir + '/' + name, ext, kind, url: u, thumb: u,
    size: Math.round(sizeMb * 1048576),
    mtime: Math.round(now - monthsAgo * 30 * 86400 - i * 3600),
  });
}

// wallpapers
for (let i = 0; i < 10; i++) add('Demo/Wallpapers', `gradient_${String(i + 1).padStart(2, '0')}.svg`, 'svg', 'image', 0.05, i % 7);
// photos, two years — good for folder-tree and sort demos
for (let i = 0; i < 8; i++) add('Demo/Photos/2023', `IMG_0${String(i + 1).padStart(4, '0')}.png`, 'png', 'image', 2 + (i % 4), 14 + i % 5);
for (let i = 0; i < 12; i++) add('Demo/Photos/2024', `IMG_${String(i + 1).padStart(6, '0')}.jpg`, 'jpg', 'image', 1 + (i % 6), i % 12);
// one real, playable audio file
add('Demo/Audio', 'tone.wav', 'wav', 'audio', 0.02, 1, toneWavUri());

const json = obj => new Response(JSON.stringify(obj), { headers: { 'Content-Type': 'application/json' } });

const real = window.fetch.bind(window);
window.fetch = async (url, opts) => {
  const u = new URL(url, location.href);
  const p = u.pathname;
  if (p.endsWith('/api/index')) {
    const from = Number(u.searchParams.get('from') || 0);
    return json({ files: FILES.slice(from), total: FILES.length, done: true, dirs: 5, elapsed: 0.1, roots: ['/demo'] });
  }
  if (p.endsWith('/api/info')) {
    const f = FILES.find(x => x.path === decodeURIComponent(u.searchParams.get('path') || ''));
    return f ? json(f) : new Response('not found', { status: 404 });
  }
  if (p === '/open') return json({ ok: true });
  return real(url, opts);
};