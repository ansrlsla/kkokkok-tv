# 데모 스크린샷 — 세로로 꽉 찬 면 → 🔁 통째로 90° → 가로 (배포 페이지)
# Run: python3 qa/beam-whole-rot-demo.py [base_url]
import os, sys, json, time
EXTRA = '/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu'
if os.path.isdir(EXTRA):
    os.environ['LD_LIBRARY_PATH'] = EXTRA + ':' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'https://ansrlsla.github.io/kkokkok-tv/beam/'
OUT = '/workspace/drafts/beam-whole-rot-live'
os.makedirs(OUT, exist_ok=True)
CHROME = '/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
VID = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'asset-quad.mp4')
HELPERS = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'beam-whole-rot-test-helpers.js')).read()
FACE = [[0.38, 0.06], [0.62, 0.06], [0.62, 0.94], [0.38, 0.94]]   # 세로 문틀 느낌(0.32 비율)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME,
                          args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    pg = b.new_context(viewport={'width': 1280, 'height': 800}, device_scale_factor=1.5).new_page()
    pg.goto(BASE + '?mode=map&room=demo%d' % (int(time.time()) % 10000), wait_until='load')
    pg.wait_for_timeout(2000)
    pg.evaluate(HELPERS)
    pg.evaluate("() => window.__o.setCorners(%s, null)" % json.dumps(FACE))
    pg.wait_for_timeout(400)
    pg.evaluate("() => { window.__beam.Map.setContent('tree'); window.__beam.Map.setEdit(false); }")
    pg.wait_for_timeout(2200)
    pg.screenshot(path=OUT + '/demo-1-tree-portrait.png')
    pg.evaluate("() => window.__beam.Map.rotateWhole()")
    pg.wait_for_timeout(1800)
    pg.screenshot(path=OUT + '/demo-2-tree-landscape.png')

    # 내 영상 — 세로로 가득 찬(rot 90) 상태에서 통째로
    pg.evaluate("() => { const M = window.__beam.Map; M.setEdit(true); window.__o.setCorners(%s, null); M.setContent('video'); M.enter(); }" % json.dumps(FACE))
    pg.wait_for_timeout(400)
    pg.set_input_files('#vidFile', VID)
    pg.wait_for_timeout(2200)
    pg.evaluate("() => { const L = window.__beam.Map.layers()[0]; L.rot = 90; window.__beam.Map.enter(); }")
    pg.wait_for_timeout(900)
    pg.evaluate("() => window.__beam.Map.setEdit(false)")
    pg.wait_for_timeout(700)
    pg.screenshot(path=OUT + '/demo-3-video-portrait.png')
    pg.evaluate("() => window.__beam.Map.rotateWhole()")
    pg.wait_for_timeout(1200)
    pg.screenshot(path=OUT + '/demo-4-video-landscape.png')

    # 툴바에 새 버튼이 보이는 편집 화면
    pg.evaluate("() => { window.__beam.Map.setEdit(true); window.__beam.Map.setContent('space'); }")
    pg.mouse.move(640, 400)
    pg.mouse.move(642, 402)
    pg.wait_for_timeout(600)
    pg.screenshot(path=OUT + '/demo-5-toolbar.png')
    b.close()
print('done')
