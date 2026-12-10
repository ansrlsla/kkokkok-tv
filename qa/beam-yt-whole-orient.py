# 📺 유튜브(iframe) 면이 「통째로 90°」 때 내용까지 같이 도는지 — 같은 16:9 패턴 페이지로 확인
# Run: python3 qa/beam-yt-whole-orient.py
import os, json, time, threading, functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
EXTRA = '/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu'
if os.path.isdir(EXTRA):
    os.environ['LD_LIBRARY_PATH'] = EXTRA + ':' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright
from PIL import Image
import numpy as np

ROOT = '/workspace/kkokkok-tv'
PORT = 8835
srv = ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(SimpleHTTPRequestHandler, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:%d/beam/' % PORT
OUT = '/workspace/drafts/beam-whole-rot'
os.makedirs(OUT, exist_ok=True)
CHROME = '/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
HELPERS = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'beam-whole-rot-test-helpers.js')).read()
NAME = {'red': (200, 0, 0), 'green': (0, 120, 0), 'blue': (0, 0, 200), 'yellow': (200, 200, 0)}


def quads(png, box):
    a = np.asarray(Image.open(png).convert('RGB'))
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    out = {}
    for k, (ax0, ay0, ax1, ay1) in {'TL': (x0, y0, cx, cy), 'TR': (cx, y0, x1, cy),
                                    'BL': (x0, cy, cx, y1), 'BR': (cx, cy, x1, y1)}.items():
        w = max(1, (ax1 - ax0) // 5); h = max(1, (ay1 - ay0) // 5)
        mx, my = (ax0 + ax1) // 2, (ay0 + ay1) // 2
        m = a[my - h:my + h, mx - w:mx + w]
        if not m.size:
            out[k] = '?'
            continue
        v = m.reshape(-1, 3).mean(axis=0)
        best = min(NAME, key=lambda n: sum((v[i] - NAME[n][i]) ** 2 for i in range(3)))
        out[k] = best if min(v) > 20 or max(v) > 60 else 'dark'
    return out


def gray_box(png, box):
    a = np.asarray(Image.open(png).convert('RGB'))
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    sub = a[max(0, y0):y1, max(0, x0):x1]
    m = (sub.min(axis=2) > 150) & (sub.max(axis=2) - sub.min(axis=2) < 40)
    ys, xs = np.where(m)
    if len(xs) < 20:
        return None
    xa, xb = np.percentile(xs, 2), np.percentile(xs, 98)
    ya, yb = np.percentile(ys, 2), np.percentile(ys, 98)
    return {'w': round(float(xb - xa + 1), 1), 'h': round(float(yb - ya + 1), 1),
            'ratio': round(float((xb - xa + 1) / (yb - ya + 1)), 2)}


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    pg = b.new_context(viewport={'width': 1280, 'height': 800}, device_scale_factor=1).new_page()
    pg.goto(BASE + '?mode=map&room=yo%d' % (int(time.time()) % 10000), wait_until='load')
    pg.wait_for_timeout(1600)
    pg.evaluate(HELPERS)
    pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      L.corners = [[0.44,0.02],[0.56,0.02],[0.56,0.98],[0.44,0.98]];
      L.poly = [0,1,2,3]; L.rot = 90;
      M.setContent('yt'); M.setYouTube('https://youtu.be/9bZkp7q19f0'); M.enter();
    }""")
    pg.wait_for_timeout(1000)
    # 유튜브 대신 같은 16:9 패턴 페이지를 iframe 에 물려 방향을 잰다
    pg.evaluate("() => { const L = window.__beam.Map.layers()[0]; L.ytf.removeAttribute('src'); L.ytf.src = '../qa/yt-orient.html?v=%d'; }" % (int(time.time()) % 9999))
    pg.wait_for_timeout(1400)
    f0 = OUT + '/20-yt-before.png'
    pg.screenshot(path=f0)
    s0 = pg.evaluate("window.__o.state()")
    print('before bbox', s0['bbox'], 'rot', s0['rot'])
    print('before quad', quads(f0, (s0['bbox']['x0'], s0['bbox']['y0'], s0['bbox']['x1'], s0['bbox']['y1'])))
    print('before box ', gray_box(f0, (s0['bbox']['x0'], s0['bbox']['y0'], s0['bbox']['x1'], s0['bbox']['y1'])))
    pg.evaluate("() => window.__beam.Map.rotateWhole()")
    pg.wait_for_timeout(1200)
    f1 = OUT + '/21-yt-after.png'
    pg.screenshot(path=f1)
    s1 = pg.evaluate("window.__o.state()")
    print('after  bbox', s1['bbox'], 'rot', s1['rot'])
    print('after  quad', quads(f1, (s1['bbox']['x0'], s1['bbox']['y0'], s1['bbox']['x1'], s1['bbox']['y1'])))
    print('after  box ', gray_box(f1, (s1['bbox']['x0'], s1['bbox']['y0'], s1['bbox']['x1'], s1['bbox']['y1'])))
    b.close()
