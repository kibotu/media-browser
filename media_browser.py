"""Media Browser — browse images, video and audio on local drives.

Usage:
    uv run python media_browser.py                 # all fixed drives
    uv run python media_browser.py --root D:\\ E:\\  # specific roots
    uv run python media_browser.py --port 8080
"""

from __future__ import annotations

import argparse
import ctypes
import io
import json
import re
import mimetypes
import os
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from PIL import Image, ImageOps

IMAGE_EXTS = {'.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg', '.ico', '.tiff', '.tif', '.avif'}
VIDEO_EXTS = {'.mp4', '.mkv', '.avi', '.mov', '.webm', '.flv', '.wmv', '.m4v', '.mpg', '.mpeg', '.3gp', '.ogv', '.ts', '.vob'}
AUDIO_EXTS = {'.mp3', '.wav', '.flac', '.aac', '.ogg', '.wma', '.opus', '.m4a', '.aiff', '.aif', '.mid', '.midi'}
ALL_EXTS = IMAGE_EXTS | VIDEO_EXTS | AUDIO_EXTS

# Substrings matched (case-insensitive) against the full directory path; matches prune the subtree.
# Keep these narrow on purpose — a broad pattern silently hides real media.
DEFAULT_EXCLUDES = [
    '$recycle.bin', 'system volume information', '__pycache__', '.git',
    'node_modules', 'steamapps', 'comfyui-installs', 'custom_nodes',
]

MIME_OVERRIDES = {
    '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo', '.flv': 'video/x-flv',
    '.wmv': 'video/x-ms-wmv', '.ts': 'video/mp2t', '.opus': 'audio/opus',
    '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml',
    '.m4v': 'video/x-m4v', '.3gp': 'video/3gpp', '.ogv': 'video/ogg',
    '.aiff': 'audio/aiff', '.mid': 'audio/midi', '.midi': 'audio/midi',
}


def svg_dimensions(full: str):
    """Best-effort intrinsic size of an SVG: width/height attrs, else viewBox.

    Pillow can't rasterize SVG, so the browser renders it; this only feeds the info drawer.
    """
    try:
        head = open(full, 'rb').read(8192).decode('utf-8', 'ignore')
    except OSError:
        return None
    tag = re.search(r'<svg\b[^>]*>', head)
    if not tag:
        return None
    attrs = tag.group(0)

    def length(name: str):
        m = re.search(r'\s' + name + r'="([^"]*)"', attrs)
        if not m:
            return None
        n = re.match(r'\s*([\d.]+)', m.group(1))
        return float(n.group(1)) if n else None

    w, h = length('width'), length('height')
    if w and h:
        return w, h
    vb = re.search(r'\sviewBox="([^"]*)"', attrs)
    if vb:
        parts = vb.group(1).replace(',', ' ').split()
        if len(parts) == 4:
            return float(parts[2]), float(parts[3])
    return None


def media_kind(ext: str) -> str:
    if ext in IMAGE_EXTS:
        return 'image'
    if ext in VIDEO_EXTS:
        return 'video'
    if ext in AUDIO_EXTS:
        return 'audio'
    return 'other'


def content_type(ext: str) -> str:
    return MIME_OVERRIDES.get(ext) or mimetypes.guess_type('x' + ext)[0] or 'application/octet-stream'


def fixed_drives() -> list[str]:
    """All fixed (hard drive) roots on Windows, e.g. ['C:\\', 'D:\\']."""
    try:
        bitmask = ctypes.windll.kernel32.GetLogicalDrives()
        get_type = ctypes.windll.kernel32.GetDriveTypeW
        get_type.argtypes = [ctypes.c_wchar_p]
        get_type.restype = ctypes.c_uint
        DRIVE_FIXED = 3
        out = []
        for i in range(26):
            letter = chr(65 + i)
            if bitmask & (1 << i) and get_type(letter + ':\\') == DRIVE_FIXED:
                out.append(letter + ':\\')
        return out
    except Exception:
        return [os.getcwd()]


class Scanner:
    """Background full-disk scan; the UI polls for incremental results."""

    def __init__(self, roots: list[str], excludes: list[str]):
        self.roots = roots
        self.excludes = excludes
        self.lock = threading.Lock()
        self.files: list[dict] = []
        self.dirs_done = 0
        self.started = time.monotonic()
        self.done = False

    def _skip(self, path: str) -> bool:
        low = path.lower()
        return any(p in low for p in self.excludes)

    def run(self):
        for root in self.roots:
            for dirpath, dirnames, filenames in os.walk(root, onerror=lambda e: None):
                keep = []
                for d in dirnames:
                    if not self._skip(os.path.join(dirpath, d).lower()):
                        keep.append(d)
                dirnames[:] = keep
                with self.lock:
                    self.dirs_done += 1
                for name in filenames:
                    ext = os.path.splitext(name)[1].lower()
                    if ext not in ALL_EXTS:
                        continue
                    full = os.path.join(dirpath, name)
                    try:
                        st = os.stat(full)
                    except OSError:
                        continue
                    entry = {
                        'name': name, 'dir': dirpath, 'path': full,
                        'ext': ext[1:], 'kind': media_kind(ext),
                        'size': st.st_size, 'mtime': int(st.st_mtime),
                    }
                    with self.lock:
                        self.files.append(entry)
        with self.lock:
            self.done = True


class App:
    def __init__(self, roots: list[str], port: int = 9090, excludes: list[str] | None = None):
        self.roots = [os.path.normpath(r) for r in roots]
        self.port = port
        self.scanner = Scanner(self.roots, list(excludes) if excludes is not None else DEFAULT_EXCLUDES)
        self.thumb_cache: dict[tuple, bytes] = {}
        self.cache_lock = threading.Lock()

    def is_within(self, full: str) -> bool:
        try:
            real = os.path.realpath(full)
        except OSError:
            return False
        nreal = os.path.normcase(real)
        for root in self.roots:
            nr = os.path.normcase(os.path.realpath(root)).rstrip(os.sep)
            # exact match, or a separator boundary — never a prefix accident
            # (root 'D:\' must match 'D:\backup\x.mp4' but not 'D:\backup2\x.mp4')
            if nreal == nr or nreal.startswith(nr + os.sep):
                return True
        return False

    def thumb(self, full: str, width: int) -> bytes | None:
        key = (full, os.path.getmtime(full), os.path.getsize(full), width)
        with self.cache_lock:
            if key in self.thumb_cache:
                data = self.thumb_cache.pop(key)
                self.thumb_cache[key] = data  # keep LRU position
                return data
        try:
            img = Image.open(full)
            img = ImageOps.exif_transpose(img)
            img.thumbnail((width, width))
            if img.mode not in ('RGB', 'L'):
                img = img.convert('RGB')
            buf = io.BytesIO()
            img.save(buf, format='JPEG', quality=82)
            data = buf.getvalue()
        except Exception:
            return None
        with self.cache_lock:
            self.thumb_cache[key] = data
            while len(self.thumb_cache) > 256:
                self.thumb_cache.popitem(last=False)
        return data

    def info(self, full: str) -> dict | None:
        try:
            st = os.stat(full)
        except OSError:
            return None
        ext = os.path.splitext(full)[1].lower()
        out = {
            'name': os.path.basename(full), 'dir': os.path.dirname(full),
            'ext': ext[1:], 'kind': media_kind(ext),
            'size': st.st_size, 'mtime': int(st.st_mtime),
        }
        if ext == '.svg':
            dims = svg_dimensions(full)
            if dims:
                w, h = dims
                out['width'] = int(w) if w.is_integer() else w
                out['height'] = int(h) if h.is_integer() else h
        elif ext in IMAGE_EXTS:
            try:
                with Image.open(full) as img:
                    out['width'], out['height'] = img.size
            except Exception:
                pass
        return out


class Handler(BaseHTTPRequestHandler):
    app: App

    # ---------- helpers ----------

    def send_json(self, obj, status=200):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, full: str, ctype: str | None = None):
        size = os.path.getsize(full)
        ext = os.path.splitext(full)[1].lower()
        ctype = ctype or content_type(ext)
        rng = self.headers.get('Range', '')
        m = re.match(r'bytes=(\d*)-(\d*)', rng)
        if m and (m.group(1) or m.group(2)):
            start, end = m.group(1), m.group(2)
            if start == '' and end:  # suffix range: last N bytes
                start, end = max(size - int(end), 0), size - 1
            else:
                start = int(start or 0)
                end = int(end) if end else size - 1
            end = min(end, size - 1)
            if start > end or start >= size:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{size}')
                self.end_headers()
                return
            length = end - start + 1
            self.send_response(206)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
            self.send_header('Content-Length', str(length))
            self.send_header('Accept-Ranges', 'bytes')
            self.send_header('Cache-Control', 'public, max-age=3600')
            self.end_headers()
            with open(full, 'rb') as f:
                f.seek(start)
                remaining = length
                while remaining > 0:
                    chunk = f.read(min(65536, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
            return
        self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(size))
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Cache-Control', 'public, max-age=3600')
        self.end_headers()
        with open(full, 'rb') as f:
            while chunk := f.read(65536):
                self.wfile.write(chunk)

    def send_static(self, name: str, ctype: str):
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'static', name)
        if not os.path.isfile(path):
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        with open(path, 'rb') as f:
            self.wfile.write(f.read())

    # ---------- routes ----------

    def _local_request(self, method: str) -> bool:
        # DNS-rebinding guard: Host must name this server's loopback endpoint;
        # POSTs must come from the same origin (browsers always send Origin).
        host = self.headers.get('Host', '')
        name, _, port = host.rpartition(':')
        if name not in ('127.0.0.1', 'localhost') or port != str(self.server.server_port):
            return False
        if method == 'POST':
            return urllib.parse.urlparse(self.headers.get('Origin', '')).netloc == host
        return True

    def do_GET(self):
        if not self._local_request('GET'):
            self.send_error(403)
            return
        parsed = urllib.parse.urlparse(self.path)
        route = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if route in ('/', '/index.html'):
            self.send_static('index.html', 'text/html; charset=utf-8')
            return
        if route in ('/app.js', '/style.css', '/search.js'):
            ctype = 'text/javascript; charset=utf-8' if route.endswith('.js') else 'text/css; charset=utf-8'
            self.send_static(route[1:], ctype)
            return
        if route == '/api/ping':
            self.send_json({'app': 'media-browser', 'roots': self.app.roots, 'port': self.server.server_port})
            return
        if route == '/api/index':
            frm = int(qs.get('from', ['0'])[0])
            with self.app.scanner.lock:
                files = self.app.scanner.files[frm:]
                total = len(self.app.scanner.files)
                done = self.app.scanner.done
                dirs = self.app.scanner.dirs_done
            self.send_json({'files': files, 'total': total, 'done': done, 'dirs': dirs,
                            'elapsed': round(time.monotonic() - self.app.scanner.started, 1),
                            'roots': self.app.roots})
            return
        if route == '/api/info':
            full = os.path.normpath(urllib.parse.unquote(qs.get('path', [''])[0]))
            if self.app.is_within(full):
                info = self.app.info(full)
                if info:
                    self.send_json(info)
                    return
            self.send_error(404)
            return
        if route == '/api/thumb':
            full = os.path.normpath(urllib.parse.unquote(qs.get('path', [''])[0]))
            width = int(qs.get('w', ['400'])[0])
            ext = os.path.splitext(full)[1].lower()
            if self.app.is_within(full) and ext in IMAGE_EXTS and os.path.isfile(full):
                data = self.app.thumb(full, width)
                if data:
                    self.send_response(200)
                    self.send_header('Content-Type', 'image/jpeg')
                    self.send_header('Content-Length', str(len(data)))
                    self.send_header('Cache-Control', 'public, max-age=86400')
                    self.end_headers()
                    self.wfile.write(data)
                    return
            self.send_error(404)
            return
        if route.startswith('/media/'):
            full = os.path.normpath(urllib.parse.unquote(route[len('/media/'):]))
            if self.app.is_within(full) and os.path.isfile(full):
                self.send_file(full)
                return
        self.send_error(404)

    def do_POST(self):
        if not self._local_request('POST'):
            self.send_error(403)
            return
        if self.path == '/open':
            length = int(self.headers.get('Content-Length', 0))
            data = json.loads(self.rfile.read(length))
            full = os.path.normpath(data.get('path', ''))
            if self.app.is_within(full):
                try:
                    os.startfile(full)
                    self.send_json({'ok': True})
                except Exception as e:
                    self.send_json({'error': str(e)})
                return
            self.send_error(404)
            return
        self.send_error(404)

    def log_message(self, *args):
        pass


def probe_server(port: int) -> dict | None:
    """Config of a Media Browser already running on this port, else None."""
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/api/ping', timeout=1) as r:
            info = json.loads(r.read())
            return info if info.get('app') == 'media-browser' else None
    except Exception:
        return None


class Server(ThreadingHTTPServer):
    # Windows: SO_REUSEADDR would let a second process silently bind over a
    # live listener. We want a hard failure so main() can pick another port.
    allow_reuse_address = False


def main():
    ap = argparse.ArgumentParser(description='Local media browser server')
    ap.add_argument('--root', nargs='*', help='Root folder(s) to scan (default: all fixed drives)')
    ap.add_argument('--port', type=int, default=9090)
    args = ap.parse_args()

    roots = args.root or fixed_drives()
    running = probe_server(args.port)
    if running:
        same_roots = [os.path.normcase(os.path.normpath(r)) for r in running['roots']] == \
                     [os.path.normcase(os.path.normpath(r)) for r in roots]
        url = f'http://127.0.0.1:{args.port}'
        if same_roots:
            print(f'Media Browser is already running at {url} with the same roots — reusing it.')
            webbrowser.open(url)
            return
        print(f'Note: :{args.port} scans {", ".join(running["roots"])} — '
              f'starting a second instance for {", ".join(roots)}.')

    app = App(roots, args.port)
    Handler.app = app

    port = args.port
    while True:
        try:
            server = Server(('127.0.0.1', port), Handler)
            break
        except OSError:
            port += 1
            if port > args.port + 20:
                raise SystemExit(f'No free port between {args.port} and {port - 1}.')
    if port != args.port:
        print(f'Port {args.port} is busy — using {port} instead.')

    t = threading.Thread(target=app.scanner.run, daemon=True)
    t.start()

    print(f'Media Browser — roots: {", ".join(roots)}')
    print(f'Open http://127.0.0.1:{port}  (scanning in background, Ctrl+C to stop)')
    webbrowser.open(f'http://127.0.0.1:{port}')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')


if __name__ == '__main__':
    main()