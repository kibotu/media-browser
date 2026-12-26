"""Integration tests for media_browser.py — real server, real files."""

import io
import json
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
from http.server import ThreadingHTTPServer

import pytest
from PIL import Image

import media_browser as ms

# ---------- fixtures ----------

@pytest.fixture(scope='module')
def media(tmp_path_factory):
    root = tmp_path_factory.mktemp('media')
    (root / 'pics').mkdir()
    (root / 'vids').mkdir()

    def png(path, size, color):
        buf = io.BytesIO()
        Image.new('RGB', size, color).save(buf, format='PNG')
        path.write_bytes(buf.getvalue())

    png(root / 'pics' / 'red.png', (60, 40), (255, 0, 0))
    png(root / 'pics' / 'blue.png', (80, 50), (0, 128, 255))
    (root / 'pics' / 'icon.svg').write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="red"/></svg>')
    (root / 'pics' / 'logo.svg').write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M0 0h16v16z"/></svg>')
    (root / 'vids' / 'clip.mp4').write_bytes(b'0123456789' * 100)
    (root / 'audio.mp3').write_bytes(b'ID3fakeaudio')
    (root / 'notes.txt').write_text('not media')
    (root / 'node_modules').mkdir()
    (root / 'node_modules' / 'junk.png').write_bytes(b'x')
    outside = root.parent / 'outside.png'
    outside.write_bytes(b'secret')

    app = ms.App([str(root)], excludes=['node_modules'])
    app.scanner.run()

    srv = ThreadingHTTPServer(('127.0.0.1', 0), ms.Handler)
    ms.Handler.app = app
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield {'app': app, 'root': str(root), 'url': f'http://127.0.0.1:{srv.server_port}', 'srv': srv, 'outside': str(outside)}
    srv.shutdown()


def get(url, path):
    try:
        return urllib.request.urlopen(url + path)
    except urllib.error.HTTPError as e:
        return e


def media_path(url, full):
    return '/media/' + urllib.parse.quote(full.replace('\\', '/'))


# ---------- scan / index ----------

def test_index_finds_media_and_prunes_excluded(media):
    d = json.loads(get(media['url'], '/api/index').read())
    names = {f['name'] for f in d['files']}
    assert {'red.png', 'blue.png', 'clip.mp4', 'audio.mp3'} <= names
    assert 'notes.txt' not in names          # non-media ignored
    assert 'junk.png' not in names           # node_modules pruned
    assert d['done'] is True


def test_kinds_and_sizes(media):
    d = json.loads(get(media['url'], '/api/index').read())
    by_name = {f['name']: f for f in d['files']}
    assert by_name['clip.mp4']['kind'] == 'video'
    assert by_name['audio.mp3']['kind'] == 'audio'
    assert by_name['red.png']['kind'] == 'image'
    assert by_name['red.png']['size'] > 0


def test_incremental_cursor(media):
    d = json.loads(get(media['url'], '/api/index?from=2').read())
    assert len(d['files']) == d['total'] - 2


# ---------- file serving ----------

def test_media_serves_image(media):
    full = media['root'] + '\\pics\\red.png'
    r = get(media['url'], media_path(media['url'], full))
    assert r.status == 200
    assert r.headers['Content-Type'] == 'image/png'
    assert Image.open(io.BytesIO(r.read())).size == (60, 40)


def test_range_request_returns_206(media):
    full = media['root'] + '\\vids\\clip.mp4'
    req = urllib.request.Request(media['url'] + media_path(media['url'], full), headers={'Range': 'bytes=10-19'})
    r = urllib.request.urlopen(req)
    assert r.status == 206
    assert r.headers['Content-Range'].endswith('/1000')
    assert r.read() == b'0123456789'[:10]


def test_traversal_outside_root_is_rejected(media):
    r = get(media['url'], media_path(media['url'], media['outside']))
    assert r.status == 404


def test_open_outside_root_is_rejected(media):
    req = urllib.request.Request(
        media['url'] + '/open', method='POST',
        data=json.dumps({'path': media['outside']}).encode(),
        headers={'Content-Type': 'application/json', 'Origin': media['url']})
    try:
        urllib.request.urlopen(req)
        pytest.fail('should be rejected')
    except urllib.error.HTTPError as e:
        assert e.status == 404


# ---------- trust boundary (DNS rebinding) ----------

def test_rebinding_host_is_rejected(media):
    # a page that rebinds its own hostname to 127.0.0.1 must not read the index
    import http.client
    port = urllib.parse.urlparse(media['url']).port
    conn = http.client.HTTPConnection('127.0.0.1', port)
    conn.putrequest('GET', '/api/index', skip_host=True)
    conn.putheader('Host', f'evil.example:{port}')
    conn.endheaders()
    r = conn.getresponse()
    assert r.status == 403
    conn.close()


def test_cross_origin_post_is_rejected(media):
    # simple-request POST straight to 127.0.0.1 from another origin (no preflight)
    import http.client
    port = urllib.parse.urlparse(media['url']).port
    conn = http.client.HTTPConnection('127.0.0.1', port)
    conn.request('POST', '/open', body=json.dumps({'path': media['outside']}),
                 headers={'Content-Type': 'application/json', 'Origin': 'http://evil.example'})
    r = conn.getresponse()
    assert r.status == 403
    conn.close()


def test_same_origin_post_reaches_route(media):
    # genuine browser POST passes the guard; this one is rejected by is_within
    import http.client
    port = urllib.parse.urlparse(media['url']).port
    conn = http.client.HTTPConnection('127.0.0.1', port)
    conn.request('POST', '/open', body=json.dumps({'path': media['outside']}),
                 headers={'Content-Type': 'application/json', 'Origin': media['url']})
    r = conn.getresponse()
    assert r.status == 404
    conn.close()


# ---------- thumbnails & info ----------

def test_thumb_is_jpeg_and_respects_width(media):
    full = media['root'] + '\\pics\\blue.png'
    r = get(media['url'], '/api/thumb?path=' + urllib.parse.quote(full.replace('\\', '/')) + '&w=32')
    assert r.status == 200
    assert r.headers['Content-Type'] == 'image/jpeg'
    img = Image.open(io.BytesIO(r.read()))
    assert img.size[0] <= 32 and img.size[1] <= 32


def test_thumb_rejects_non_image(media):
    full = media['root'] + '\\vids\\clip.mp4'
    r = get(media['url'], '/api/thumb?path=' + urllib.parse.quote(full.replace('\\', '/')))
    assert r.status == 404


def test_info_has_metadata_and_dimensions(media):
    full = media['root'] + '\\pics\\red.png'
    d = json.loads(get(media['url'], '/api/info?path=' + urllib.parse.quote(full.replace('\\', '/'))).read())
    assert d['name'] == 'red.png'
    assert d['kind'] == 'image'
    assert (d['width'], d['height']) == (60, 40)
    assert d['size'] > 0


# ---------- vector graphics ----------

def test_svg_info_from_width_height(media):
    full = media['root'] + '\\pics\\icon.svg'
    d = json.loads(get(media['url'], '/api/info?path=' + urllib.parse.quote(full.replace('\\', '/'))).read())
    assert d['kind'] == 'image'
    assert (d['width'], d['height']) == (400, 300)


def test_svg_info_viewbox_fallback(media):
    full = media['root'] + '\\pics\\logo.svg'
    d = json.loads(get(media['url'], '/api/info?path=' + urllib.parse.quote(full.replace('\\', '/'))).read())
    assert (d['width'], d['height']) == (16, 16)


def test_svg_served_natively(media):
    full = media['root'] + '\\pics\\icon.svg'
    r = get(media['url'], media_path(media['url'], full))
    assert r.status == 200
    assert r.headers['Content-Type'] == 'image/svg+xml'
    assert b'<svg' in r.read()


def test_thumb_endpoint_leaves_svg_to_browser(media):
    # Pillow can't rasterize SVG; the UI renders it natively instead
    full = media['root'] + '\\pics\\icon.svg'
    r = get(media['url'], '/api/thumb?path=' + urllib.parse.quote(full.replace('\\', '/')))
    assert r.status == 404


# ---------- static + misc ----------

def test_index_page_served(media):
    r = get(media['url'], '/')
    assert r.status == 200
    assert b'Media Browser' in r.read()


def test_search_js_served(media):
    r = get(media['url'], '/search.js')
    assert r.status == 200
    assert b'fuzzyScore' in r.read()


def test_media_kind_mapping():
    assert ms.media_kind('.jpg') == 'image'
    assert ms.media_kind('.mkv') == 'video'
    assert ms.media_kind('.opus') == 'audio'
    assert ms.media_kind('.xyz') == 'other'


# ---------- path boundary (drive-root regression) ----------

@pytest.mark.skipif(sys.platform != 'win32', reason='Windows path semantics — project is Windows-only')
def test_is_within_drive_root():
    # roots like 'D:\' (default fixed-drive scan) — regression: used to 404 everything
    app = ms.App(['D:\\'])
    assert app.is_within('D:\\backup\\vids\\clip.mp4') is True
    assert app.is_within('D:\\') is True
    assert app.is_within('C:\\Windows\\x.mp4') is False      # other drive
    # drive-root prefix must not swallow sibling names
    app2 = ms.App(['D:\\backup'])
    assert app2.is_within('D:\\backup\\a.mp4') is True
    assert app2.is_within('D:\\backup2\\a.mp4') is False


@pytest.mark.skipif(sys.platform != 'win32', reason='Windows path semantics — project is Windows-only')
def test_is_within_separator_boundary():
    app = ms.App(['C:\\Users\\kibotu'])
    assert app.is_within('C:\\Users\\kibotu\\Documents\\a.png') is True
    assert app.is_within('C:\\Users\\kibotu2\\a.png') is False


def test_is_within_blocks_traversal():
    app = ms.App(['C:\\media'])
    assert app.is_within('C:\\media\\..\\..\\Windows\\x.mp4') is False


# ---------- idempotent startup ----------

def test_ping_identifies_our_server(media):
    r = get(media['url'], '/api/ping')
    payload = json.loads(r.read())
    assert payload['app'] == 'media-browser'
    assert payload['roots'] == [media['root']]
    port = urllib.parse.urlparse(media['url']).port
    assert ms.probe_server(port)['app'] == 'media-browser'


def test_probe_false_for_dead_port():
    # bind, release, then probe: nothing may be listening there
    import socket
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    port = s.getsockname()[1]
    s.close()
    assert ms.probe_server(port) is None


def test_probe_rejects_foreign_server():
    from http.server import HTTPServer, BaseHTTPRequestHandler

    class Foreign(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(b'{"app": "something-else"}')

        def log_message(self, *a):
            pass

    srv = HTTPServer(('127.0.0.1', 0), Foreign)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    assert ms.probe_server(srv.server_port) is None
    srv.shutdown()


def test_busy_port_raises_so_main_can_move_on(media):
    # a second bind on a live listener must fail hard (no SO_REUSEADDR steal)
    port = urllib.parse.urlparse(media['url']).port
    try:
        ms.Server(('127.0.0.1', port), ms.Handler)
        pytest.fail('bind to a live port should raise OSError')
    except OSError:
        pass