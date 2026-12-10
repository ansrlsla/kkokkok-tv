# 🔁 빔 매핑 — 「틀 + 내용 통째로 90°」 버튼 검증
# Run: python3 qa/beam-whole-rot-test.py [base_url] [out_dir]
import os, sys, json, time, threading, functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
EXTRA = '/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu'
if os.path.isdir(EXTRA):
    os.environ['LD_LIBRARY_PATH'] = EXTRA + ':' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright
from PIL import Image
import numpy as np

ROOT = '/workspace/kkokkok-tv'
PORT = 8831
LOCAL = 'http://127.0.0.1:%d' % PORT
srv = ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(SimpleHTTPRequestHandler, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()

BASE = (sys.argv[1] if len(sys.argv) > 1 else LOCAL + '/beam/')
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/drafts/beam-whole-rot'
os.makedirs(OUT, exist_ok=True)
CHROME = '/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
ROOM = 'wr%d' % (int(time.time()) % 100000)

report = []
def note(name, ok, detail=''):
    report.append((name, 'PASS' if ok else 'FAIL', detail))
    print(('PASS' if ok else 'FAIL'), name, detail)


def tap(pg, sel):
    """툴바는 4.2초 손이 없으면 숨는다 → 마우스를 움직여 띄운 뒤 누른다"""
    pg.mouse.move(640, 400)
    pg.mouse.move(642, 402)
    pg.wait_for_timeout(260)
    pg.click(sel)


def dark_pct(png, box):
    a = np.asarray(Image.open(png).convert('RGB'))
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    sub = a[max(0, y0):y1, max(0, x0):x1]
    if not sub.size:
        return -1
    return round(float((sub.max(axis=2) < 24).mean() * 100), 2)


def gray_box(png, box):
    """가운데 흰 사각형 크기 — 영상이 찌그러졌는지"""
    a = np.asarray(Image.open(png).convert('RGB'))
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    sub = a[max(0, y0):y1, max(0, x0):x1]
    if not sub.size:
        return None
    m = (sub.min(axis=2) > 150) & (sub.max(axis=2) - sub.min(axis=2) < 40)
    ys, xs = np.where(m)
    if len(xs) < 20:
        return None
    xa, xb = np.percentile(xs, 2), np.percentile(xs, 98)
    ya, yb = np.percentile(ys, 2), np.percentile(ys, 98)
    w, h = float(xb - xa + 1), float(yb - ya + 1)
    return {'w': round(w, 1), 'h': round(h, 1), 'ratio': round(w / h, 3)}


VID = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'asset-quad.mp4')
HELPERS = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'beam-whole-rot-test-helpers.js')).read()

def ang_delta(a, b):
    d = (b - a) % 360
    if d > 180:
        d -= 360
    return d


def inside_stage(bb, W, H):
    return (bb['x0'] >= W * 0.02 - 1.5 and bb['x1'] <= W * 0.98 + 1.5 and
            bb['y0'] >= H * 0.02 - 1.5 and bb['y1'] <= H * 0.98 + 1.5)


portrait = [[0.44, 0.02], [0.56, 0.02], [0.56, 0.98], [0.44, 0.98]]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME,
                          args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, device_scale_factor=1)
    pg = ctx.new_page()
    errs = []
    pg.on('console', lambda m: errs.append('console:' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('pageerror: %s' % e))
    resp = pg.goto(BASE + '?mode=map&room=' + ROOM, wait_until='load')
    pg.wait_for_timeout(1600)
    note('페이지 HTTP 200', resp.status == 200, str(resp.status) + ' ' + resp.url)
    js = pg.evaluate("Array.from(document.scripts).map(s=>s.src).filter(s=>s.indexOf('beam.js')>0)[0]")
    note('beam.js?v=17 로딩', 'v=17' in (js or ''), str(js))
    note('툴바 버튼 있음', pg.evaluate("!!document.querySelector('#btnWholeRot')"), '')
    note('폰 리모컨 버튼 있음', pg.evaluate("!!document.querySelector('#rmFaceWhole')"), '')
    pg.evaluate(HELPERS)

    # ---------- 1) 세로로 꽉 찬 면 → 가로 ----------
    pg.evaluate("() => window.__o.setCorners(%s, null)" % json.dumps(portrait))
    pg.wait_for_timeout(400)
    pg.evaluate("() => { window.__beam.Map.setContent('wave'); window.__beam.Map.setEdit(true); }")
    pg.wait_for_timeout(800)
    s0 = pg.evaluate("window.__o.state()")
    note('처음: 세로로 긴 면', s0['bbox']['h'] > s0['bbox']['w'] * 4, json.dumps(s0['bbox'], ensure_ascii=False))
    pg.screenshot(path=OUT + '/01-before-portrait.png')

    tap(pg, '#btnWholeRot')
    pg.wait_for_timeout(700)
    s1 = pg.evaluate("window.__o.state()")
    note('한 번 누르면 가로로 긴 면', s1['bbox']['w'] > s1['bbox']['h'] * 4,
         'w=%.1f h=%.1f' % (s1['bbox']['w'], s1['bbox']['h']))
    note('면 폭/높이 맞바뀜', abs(s1['bbox']['w'] - s0['bbox']['h']) < 3 and abs(s1['bbox']['h'] - s0['bbox']['w']) < 3,
         '%.1fx%.1f → %.1fx%.1f' % (s0['bbox']['w'], s0['bbox']['h'], s1['bbox']['w'], s1['bbox']['h']))
    d = ang_delta(s0['cangle'], s1['cangle'])
    note('그림이 틀과 함께 90° 시계방향', abs(d - 90) < 12, 'Δ%+.2f° (rot %d→%d, 내용각은 틀 기준이라 그대로)'
         % (d, s0['rot'], s1['rot']))
    note('꼭짓점 모두 화면 안(2%~98%)', inside_stage(s1['bbox'], 1280, 800), json.dumps(s1['bbox'], ensure_ascii=False))
    pg.screenshot(path=OUT + '/02-after-landscape.png')

    saved = pg.evaluate("JSON.parse(localStorage.getItem('beam.mapLayers')||'[]')[0]")
    note('localStorage 저장(corners)',
         abs(saved['corners'][0][0] - float(s1['corners'][0].split(',')[0])) < 1e-3,
         str(saved['corners']))
    pg.reload(wait_until='load')
    pg.wait_for_timeout(1500)
    pg.evaluate(HELPERS)
    s2 = pg.evaluate("window.__o.state()")
    note('새로고침 후 유지', abs(s2['bbox']['w'] - s1['bbox']['w']) < 2 and abs(s2['bbox']['h'] - s1['bbox']['h']) < 2,
         json.dumps(s2['bbox'], ensure_ascii=False))

    for i in range(3):
        tap(pg, '#btnWholeRot')
        pg.wait_for_timeout(400)
    s3 = pg.evaluate("window.__o.state()")
    note('네 번 누르면 처음 자리로 복귀',
         abs(s3['bbox']['w'] - s0['bbox']['w']) < 3 and abs(s3['bbox']['h'] - s0['bbox']['h']) < 3 and s3['rot'] == s0['rot'],
         'w=%.1f h=%.1f rot=%d' % (s3['bbox']['w'], s3['bbox']['h'], s3['rot']))

    # ---------- 2) 화면 밖으로 나가던 면 자동 fit ----------
    big = [[-0.12, -0.10], [1.10, -0.04], [1.06, 1.08], [0.0, 1.12]]
    pg.evaluate("() => window.__o.setCorners(%s, null)" % json.dumps(big))
    pg.wait_for_timeout(400)
    tap(pg, '#btnWholeRot')
    pg.wait_for_timeout(600)
    s4 = pg.evaluate("window.__o.state()")
    note('화면 밖으로 나가던 면도 안쪽으로 fit', inside_stage(s4['bbox'], 1280, 800),
         json.dumps(s4['bbox'], ensure_ascii=False) + ' 비율 %.3f' % (s4['bbox']['w'] / s4['bbox']['h']))
    pg.screenshot(path=OUT + '/03-big-fitted.png')

    # ---------- 3) 추가 꼭짓점(다각형)도 함께 ----------
    pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      L.corners = [[0.44,0.02],[0.56,0.02],[0.56,0.98],[0.44,0.98]];
      L.poly = [0, 1, [0.56,0.5,1,0.5], 2, 3, [0.44,0.5,0,0.5]];
      M.setContent('wave'); M.enter();
    }""")
    pg.wait_for_timeout(500)
    s5 = pg.evaluate("window.__o.state()")
    tap(pg, '#btnWholeRot')
    pg.wait_for_timeout(600)
    s6 = pg.evaluate("window.__o.state()")
    note('추가 꼭짓점도 같이 회전(개수 유지)', s6['poly'] == 6 and s6['bbox']['w'] > s6['bbox']['h'] * 3,
         'poly %d→%d bbox %.1fx%.1f' % (s5['poly'], s6['poly'], s6['bbox']['w'], s6['bbox']['h']))
    note('다각형도 화면 안', inside_stage(s6['bbox'], 1280, 800), json.dumps(s6['bbox'], ensure_ascii=False))
    gaps = pg.evaluate("window.__o.holes()")
    note('다각형 안 구멍 없음(워프 유지)', gaps['ratio'] < 1.0, json.dumps(gaps))
    pg.screenshot(path=OUT + '/04-polygon-rotated.png')

    # ---------- 3b) 전체 크기·회전(리모컨 크기·회전)이 걸린 상태 ----------
    for sc, rt, nm in [(60, 0, '60% 축소'), (100, 90, '전체 90° 회전'), (130, 90, '130%+전체90°')]:
        pg.evaluate("localStorage.clear()")
        pg.reload(wait_until='load')
        pg.wait_for_timeout(1500)
        pg.evaluate(HELPERS)
        pg.evaluate("() => { const st = window.__beam.st; st.scale = %d; st.rot = %d; window.__o.setCorners(%s, null); }"
                    % (sc, rt, json.dumps(portrait)))
        pg.wait_for_timeout(500)
        g0 = pg.evaluate("window.__o.state()")
        pg.evaluate("() => window.__beam.Map.rotateWhole()")
        pg.wait_for_timeout(500)
        g1 = pg.evaluate("window.__o.state()")
        r0 = g0['bbox']['w'] / max(1, g0['bbox']['h'])
        r1 = g1['bbox']['w'] / max(1, g1['bbox']['h'])
        note('전체 변형(%s) 상태에서도 90° 돌고 화면 안' % nm,
             inside_stage(g1['bbox'], 1280, 800) and abs(r1 - 1 / r0) < 0.06,
             '%.1fx%.1f(비율 %.2f) → %.1fx%.1f(비율 %.2f)' % (g0['bbox']['w'], g0['bbox']['h'], r0, g1['bbox']['w'], g1['bbox']['h'], r1))
    # 전체 변형 원상 복구
    pg.evaluate("() => { const st = window.__beam.st; st.scale = 100; st.rot = 0; window.__beam.Map.enter(); }")
    pg.wait_for_timeout(400)

    # ---------- 4) 🔄(내용만) 버튼과 구분 ----------
    pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      L.corners = [[0.44,0.02],[0.56,0.02],[0.56,0.98],[0.44,0.98]];
      L.poly = [0,1,2,3]; L.rot = 0; M.enter();
    }""")
    pg.wait_for_timeout(400)
    c0 = pg.evaluate("window.__o.state()")
    tap(pg, '#btnContentRot')
    pg.wait_for_timeout(500)
    c1 = pg.evaluate("window.__o.state()")
    note('🔄 내용만: 틀 그대로 + rot +90',
         abs(c1['bbox']['w'] - c0['bbox']['w']) < 0.6 and abs(c1['bbox']['h'] - c0['bbox']['h']) < 0.6 and
         c1['rot'] == 90 and abs(ang_delta(c0['cangle'], c1['cangle']) - 90) < 12,
         'bbox %.1fx%.1f→%.1fx%.1f rot %d→%d Δ%+.1f°'
         % (c0['bbox']['w'], c0['bbox']['h'], c1['bbox']['w'], c1['bbox']['h'], c0['rot'], c1['rot'],
            ang_delta(c0['cangle'], c1['cangle'])))

    # ---------- 5) 🎬 내 영상 — 세로 꽉 찬 상태(rot 90)에서 통째로 ----------
    pg.evaluate("() => { const M = window.__beam.Map, L = M.layers()[0]; L.corners = %s; L.poly = [0,1,2,3]; L.rot = 0; M.setContent('video'); M.enter(); }" % json.dumps(portrait))
    pg.wait_for_timeout(400)
    pg.set_input_files('#vidFile', VID)
    pg.wait_for_timeout(2200)
    tap(pg, '#btnContentRot')          # 세로로 가득 차게 (사용자가 맞춰 둔 상태)
    pg.wait_for_timeout(900)
    v0 = pg.evaluate("window.__o.state()")
    f0 = OUT + '/05-video-filled-portrait.png'
    pg.screenshot(path=f0)
    note('영상: 세로로 가득 참(rot 90)', v0['rot'] == 90 and dark_pct(f0, (v0['bbox']['x0'], v0['bbox']['y0'], v0['bbox']['x1'], v0['bbox']['y1'])) < 1.0,
         'rot %d 어두운 픽셀 %.2f%%' % (v0['rot'], dark_pct(f0, (v0['bbox']['x0'], v0['bbox']['y0'], v0['bbox']['x1'], v0['bbox']['y1']))))
    tap(pg, '#btnWholeRot')
    pg.wait_for_timeout(1000)
    v1 = pg.evaluate("window.__o.state()")
    f1 = OUT + '/06-video-whole-landscape.png'
    pg.screenshot(path=f1)
    dp = dark_pct(f1, (v1['bbox']['x0'], v1['bbox']['y0'], v1['bbox']['x1'], v1['bbox']['y1']))
    note('영상: 통째로 돌려도 가로로 가득 참(검정 0)', dp < 1.0,
         'w=%.1f h=%.1f 어두운 픽셀 %.2f%%' % (v1['bbox']['w'], v1['bbox']['h'], dp))
    note('영상: 그림 90° 시계방향', abs(ang_delta(v0['cangle'], v1['cangle']) - 90) < 12,
         'Δ%+.1f°' % ang_delta(v0['cangle'], v1['cangle']))
    gb = gray_box(f1, (v1['bbox']['x0'], v1['bbox']['y0'], v1['bbox']['x1'], v1['bbox']['y1']))
    note('영상: 찌그러짐 없음(가운데 사각형 정사각)', gb is not None and abs(gb['ratio'] - 1) < 0.12, str(gb))

    # ---------- 5b) 📺 유튜브 면도 통째로 ----------
    pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      L.corners = %s; L.poly = [0,1,2,3]; L.rot = 90; M.setContent('yt');
      M.setYouTube('https://youtu.be/9bZkp7q19f0'); M.enter();
    }""" % json.dumps(portrait))
    pg.wait_for_timeout(1200)
    y0s = pg.evaluate("""() => { const L = window.__beam.Map.layers()[0], r = L.ytw.getBoundingClientRect();
      return { src: L.ytf.getAttribute('src'), clip: L.ytw.style.clipPath, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] }; }""")
    pg.evaluate("() => window.__beam.Map.rotateWhole()")
    pg.wait_for_timeout(900)
    y1s = pg.evaluate("""() => { const L = window.__beam.Map.layers()[0], r = L.ytw.getBoundingClientRect();
      return { src: L.ytf.getAttribute('src'), clip: L.ytw.style.clipPath, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] }; }""")
    st = pg.evaluate("window.__o.state()")
    note('유튜브 면도 통째로 돌아가고 iframe 유지',
         bool(y1s['src']) and y1s['src'] == y0s['src'] and st['bbox']['w'] > st['bbox']['h'] * 4 and y1s['rect'][2] >= st['bbox']['w'] - 2,
         'rect %s → %s bbox %.0fx%.0f src=ok' % (y0s['rect'], y1s['rect'], st['bbox']['w'], st['bbox']['h']))
    pg.screenshot(path=OUT + '/06b-youtube-whole.png')

    jerr = pg.evaluate("window.__beam.errors")
    note('콘솔·페이지 에러 0', len(errs) == 0 and len(jerr) == 0 and pg.evaluate("0") == 0,
         str(errs) + ' / ' + str(jerr))

    # ---------- 6) 폰(390x844) ----------
    ctx2 = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    pg2 = ctx2.new_page()
    e2 = []
    pg2.on('pageerror', lambda e: e2.append(str(e)))
    pg2.on('console', lambda m: e2.append('console:' + m.text) if m.type == 'error' else None)
    pg2.goto(BASE + '?mode=map&room=' + ROOM + 'p', wait_until='load')
    pg2.wait_for_timeout(1600)
    pg2.evaluate(HELPERS)
    pg2.evaluate("() => window.__o.setCorners(%s, null)" % json.dumps(portrait))
    pg2.wait_for_timeout(400)
    p0 = pg2.evaluate("window.__o.state()")
    pg2.evaluate("() => window.__beam.Map.rotateWhole()")
    pg2.wait_for_timeout(600)
    p1 = pg2.evaluate("window.__o.state()")
    note('폰 세로: 가로로 돌고 화면 안',
         p1['bbox']['w'] > p1['bbox']['h'] * 3 and p1['bbox']['x0'] >= 0 and p1['bbox']['x1'] <= 390 and
         p1['bbox']['y0'] >= 0 and p1['bbox']['y1'] <= 844 and not e2,
         '%.1fx%.1f err=%s' % (p1['bbox']['w'], p1['bbox']['h'], e2))
    note('폰: 툴바 버튼 보임', pg2.evaluate("() => { const b=document.querySelector('#btnWholeRot'), r=b.getBoundingClientRect(); return r.width>0 && r.left>=0 && r.right<=innerWidth; }"), '')
    pg2.screenshot(path=OUT + '/07-phone.png')
    pg2.mouse.move(200, 400)
    pg2.wait_for_timeout(300)
    pg2.screenshot(path=OUT + '/08-phone-toolbar.png')

    ctx.close(); ctx2.close(); b.close()

print('\n== 요약 ==')
for n, s, d in report:
    print(s, n, ('· ' + d) if d else '')
print('FAIL:', sum(1 for _, s, _ in report if s == 'FAIL'), '/', len(report))
