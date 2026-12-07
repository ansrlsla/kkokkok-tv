# 스파이더맨 예준이 '뽑기 준비' 모달 크기 확인용 스크린샷 도구
# 실제 뽑기(포켓몬 추가)는 하지 않고, 곱셈 확인 뒤 모달이 뜨는 것까지만 확인하고 닫는다.
# Run: python3 qa/ready-shot.py [base_url]
import os, sys, threading, functools, re
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
os.environ.setdefault('LD_LIBRARY_PATH_EXTRA', '/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu')
if os.path.isdir(os.environ['LD_LIBRARY_PATH_EXTRA']):
    os.environ['LD_LIBRARY_PATH'] = os.environ['LD_LIBRARY_PATH_EXTRA'] + ':' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8779
srv = ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(SimpleHTTPRequestHandler, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:%d' % PORT
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/drafts/spiderman-ready-2026-12-07'
os.makedirs(OUT, exist_ok=True)
CHROME = os.environ.get('CHROME_PATH', '/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome')

SHOTS = [
    ('v30-tablet-portrait', 800, 1280),
    ('v30-phone', 390, 844),
    ('v30-phone-landscape', 844, 390),
    ('v30-tablet-landscape', 1280, 800),
    ('v30-desktop', 1920, 945),
    ('v30-tablet-1024x600', 1024, 600),
    ('v30-desktop-1366x768', 1366, 768),
    ('v30-ipad-portrait-768x1024', 768, 1024),
    ('v30-phone-small-360x640', 360, 640),
]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    for name, w, h in SHOTS:
        errs = []
        ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1)
        pg = ctx.new_page()
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        pg.on('pageerror', lambda e: errs.append('pageerror: %s' % e))
        pg.on('response', lambda r: errs.append('HTTP %d %s' % (r.status, r.url)) if r.status >= 400 else None)
        pg.on('requestfailed', lambda r: errs.append('REQFAIL %s %s' % (r.url, r.failure)))
        pg.goto(BASE + '/pokemon-sticker/?v=30', wait_until='networkidle')
        pg.wait_for_timeout(700)
        pg.click('#doneBtn')
        pg.wait_for_selector('#gateModal.show', timeout=5000)
        q = pg.inner_text('#mathQ')
        nums = re.findall(r'\d+', q)
        ans = int(nums[0]) * int(nums[1])
        pg.fill('#mathInput', str(ans))
        pg.click('#gateOk')
        pg.wait_for_selector('#readyModal.show', timeout=5000)
        pg.wait_for_timeout(600)  # readyPop 애니메이션 끝난 뒤
        box = pg.evaluate('''() => {
            const c = document.querySelector('.ready-card').getBoundingClientRect();
            const ph = document.querySelector('.ready-photo').getBoundingClientRect();
            const bt = document.querySelector('.ready-btn').getBoundingClientRect();
            const sp = document.querySelector('.ready-btn span');
            return {card:[Math.round(c.width),Math.round(c.height)], photo:[Math.round(ph.width),Math.round(ph.height)],
                    btn:[Math.round(bt.width),Math.round(bt.height)], vw:innerWidth, vh:innerHeight,
                    text:[sp.clientWidth, sp.scrollWidth, Math.round(parseFloat(getComputedStyle(sp).fontSize))],
                    fits: (c.height <= innerHeight - 30), belowPhoto: (bt.top >= ph.bottom - 1),
                    scroll: document.querySelector('.ready-backdrop').scrollHeight};
        }''')
        pg.screenshot(path=os.path.join(OUT, name + '.png'))
        # 닫기만 한다. '포켓몬 뽑기'(#readyGo)는 절대 누르지 않는다.
        pg.click('#readyClose')
        closed = pg.evaluate("() => !document.getElementById('readyModal').classList.contains('show')")
        print(name, 'card=%sx%s' % tuple(box['card']), 'photo=%sx%s' % tuple(box['photo']),
              'btn=%sx%s' % tuple(box['btn']), 'text(cw,sw,fs)=%s' % box['text'],
              'card%%=(%.0f,%.0f)' % (100*box['card'][0]/box['vw'], 100*box['card'][1]/box['vh']),
              'fits=', box['fits'], 'belowPhoto=', box['belowPhoto'], 'scrollH=', box['scroll'],
              'closed=', closed, 'errors=', errs)
        ctx.close()
    b.close()
srv.shutdown()
