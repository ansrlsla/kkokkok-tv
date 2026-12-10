# 🎬 내 영상 — rot 90° 에서 영상 비율이 맞는지(중앙 흰 사각형이 정사각형인지) 재기
# Run: python3 qa/beam-vid-rot-aspect.py
import os, sys, json, time, threading, functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
EXTRA = '/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu'
if os.path.isdir(EXTRA):
    os.environ['LD_LIBRARY_PATH'] = EXTRA + ':' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright
from PIL import Image
import numpy as np

ROOT = '/workspace/kkokkok-tv'
PORT = 8833
srv = ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(SimpleHTTPRequestHandler, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:%d/beam/' % PORT
OUT = '/workspace/drafts/beam-vid-aspect'
os.makedirs(OUT, exist_ok=True)
CHROME = '/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'


def white_box(png, box):
    im = Image.open(png).convert('RGB')
    a = np.asarray(im)
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    sub = a[max(0, y0):y1, max(0, x0):x1]
    if not sub.size:
        return None
    m = (sub.min(axis=2) > 150) & (sub.max(axis=2) - sub.min(axis=2) < 40)
    ys, xs = np.where(m)
    if len(xs) < 20:
        return None
    # 멀리 떨어진 잡티(손잡이·격자)를 빼려고 2~98 퍼센타일로 자른다
    xa, xb = np.percentile(xs, 2), np.percentile(xs, 98)
    ya, yb = np.percentile(ys, 2), np.percentile(ys, 98)
    w = float(xb - xa + 1); h = float(yb - ya + 1)
    return {'w': round(w, 1), 'h': round(h, 1), 'ratio': round(w / h, 3), 'px': int(m.sum())}


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    for vp, name in [({'width': 1280, 'height': 800}, 'desk'), ({'width': 390, 'height': 844}, 'phone')]:
        ctx = b.new_context(viewport=vp, device_scale_factor=1)
        pg = ctx.new_page()
        pg.goto(BASE + '?mode=map&room=va%d' % (int(time.time()) % 10000), wait_until='load')
        pg.wait_for_timeout(1400)
        # 세로로 긴 면(문틀 느낌) 0.36~0.64 x 0.08~0.92
        pg.evaluate("""() => {
          const M = window.__beam.Map, L = M.layers()[0];
          L.corners = [[0.36,0.08],[0.64,0.08],[0.64,0.92],[0.36,0.92]];
          L.poly = [0,1,2,3]; L.rot = 0; M.enter(); M.setContent('video');
        }""")
        pg.wait_for_timeout(400)
        pg.set_input_files('#vidFile', '/workspace/drafts/test-quad3.mp4')
        pg.wait_for_timeout(2200)
        r = pg.evaluate("""() => {
          const W = innerWidth, H = innerHeight, L = window.__beam.Map.layers()[0];
          const c = L.corners;
          return { x0: c[0][0]*W, y0: c[0][1]*H, x1: c[2][0]*W, y1: c[2][1]*H };
        }""")
        for rot in [0, 90]:
            pg.evaluate("() => { const L=window.__beam.Map.layers()[0]; L.rot=%d; window.__beam.Map.enter(); }" % rot)
            pg.wait_for_timeout(1100)
            f = OUT + '/%s-rot%d.png' % (name, rot)
            pg.screenshot(path=f)
            print(name, 'rot', rot, white_box(f, (r['x0'], r['y0'], r['x1'], r['y1'])))
        ctx.close()
    b.close()
