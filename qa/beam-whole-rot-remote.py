# 📱 폰 리모컨의 「🔁 틀+영상 90°」 가 빔 화면 면을 실제로 돌리는지 (실제 Sync 경로)
# Run: python3 qa/beam-whole-rot-remote.py [base_url]
import os, sys, json, time, threading, functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
EXTRA = '/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu'
if os.path.isdir(EXTRA):
    os.environ['LD_LIBRARY_PATH'] = EXTRA + ':' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright

ROOT = '/workspace/kkokkok-tv'
PORT = 8834
srv = ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(SimpleHTTPRequestHandler, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:%d/beam/' % PORT
OUT = '/workspace/drafts/beam-whole-rot'
os.makedirs(OUT, exist_ok=True)
CHROME = '/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
ROOM = 'rm%d' % (int(time.time()) % 100000)
HELPERS = open('/workspace/qa/beam-whole-rot-test-helpers.js').read()

report = []
def note(n, ok, d=''):
    report.append((n, 'PASS' if ok else 'FAIL', d))
    print(('PASS' if ok else 'FAIL'), n, d)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    beam = b.new_context(viewport={'width': 1280, 'height': 800}, device_scale_factor=1).new_page()
    errs = []
    beam.on('pageerror', lambda e: errs.append(str(e)))
    beam.goto(BASE + '?mode=map&room=' + ROOM, wait_until='load')
    beam.wait_for_timeout(1800)
    beam.evaluate(HELPERS)
    beam.evaluate("() => window.__o.setCorners([[0.44,0.02],[0.56,0.02],[0.56,0.98],[0.44,0.98]], null)")
    beam.wait_for_timeout(400)
    before = beam.evaluate("window.__o.state()")

    ph = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2).new_page()
    ph.goto(BASE + '?remote=1&room=' + ROOM, wait_until='load')
    ph.wait_for_timeout(3500)
    note('리모컨에 🔁 버튼', ph.evaluate("!!document.querySelector('#rmFaceWhole')"), '')
    # 매핑 카드가 보이도록
    ph.evaluate("() => { const c = document.querySelector('#cardMap'); if (c) c.classList.remove('hidden'); }")
    ph.wait_for_timeout(300)
    box = ph.evaluate("""() => { const b=document.querySelector('#rmFaceWhole'); const r=b.getBoundingClientRect();
        return { w: r.width, right: r.right, vw: innerWidth, text: b.textContent }; }""")
    note('리모컨 버튼이 화면 폭 안', box['w'] > 0 and box['right'] <= box['vw'] + 0.5, json.dumps(box, ensure_ascii=False))
    ph.screenshot(path=OUT + '/09-remote-panel.png', full_page=True)
    ph.click('#rmFaceWhole')
    for i in range(24):
        ph.wait_for_timeout(250)
        after = beam.evaluate("window.__o.state()")
        if abs(after['bbox']['w'] - before['bbox']['h']) < 3:
            break
    note('리모컨 → 빔 면이 가로로 회전',
         abs(after['bbox']['w'] - before['bbox']['h']) < 3 and abs(after['bbox']['h'] - before['bbox']['w']) < 3,
         '%.0fx%.0f → %.0fx%.0f' % (before['bbox']['w'], before['bbox']['h'], after['bbox']['w'], after['bbox']['h']))
    note('빔 에러 0', not errs, str(errs))
    beam.screenshot(path=OUT + '/10-remote-rotated.png')
    b.close()

print('FAIL:', sum(1 for _, s, _ in report if s == 'FAIL'), '/', len(report))
