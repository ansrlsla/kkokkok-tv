# Opens every page of kkokkok-tv in headless Chromium, clicks into the game, and reports
# console errors, page errors, failed/4xx requests, broken <img> and empty picture slots.
# Run: python3 qa/browser-audit.py [base_url]
import json, sys, os, threading, functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8766
handler = functools.partial(SimpleHTTPRequestHandler, directory=ROOT_DIR)
srv = ThreadingHTTPServer(('127.0.0.1', PORT), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:%d' % PORT
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots', 'audit')
os.makedirs(OUT, exist_ok=True)

GAMES = ['hangul', 'jamo', 'listen', 'match', 'firstsound', 'count', 'add10', 'compare', 'pattern', 'seesaw',
         'sudoku', 'memory', 'simon', 'missing', 'gonogo', 'spot', 'puzzle', 'tangram', 'mirror', 'robot',
         'story', 'sort', 'color']
PAGES = ['', 'maze/', 'pokemon-sticker/', 'tv/'] + ['games/%s/' % g for g in GAMES]

report = {}


def audit(page, path):
    errs, fails, http = [], [], []
    page.on('console', lambda m: errs.append(m.type + ': ' + m.text) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    page.on('requestfailed', lambda r: fails.append(r.url + ' (' + (r.failure or '') + ')'))
    page.on('response', lambda r: http.append('%d %s' % (r.status, r.url)) if r.status >= 400 else None)
    url = BASE + '/' + path
    page.goto(url, wait_until='load', timeout=45000)
    page.wait_for_timeout(1800)
    # 들어가기 버튼을 눌러 실제 놀이 화면까지 연다
    for sel in ['#startBtn', '#start', '.start', '#goBtn']:
        try:
            el = page.query_selector(sel)
            if el and el.is_visible():
                el.click()
                page.wait_for_timeout(1200)
                break
        except Exception:
            pass
    page.wait_for_timeout(1500)
    broken = page.evaluate('''() => {
      const out = [];
      document.querySelectorAll('img').forEach(im => {
        if (im.complete && im.naturalWidth === 0) out.push(im.src);
      })
      return out;
    }''')
    shot = os.path.join(OUT, (path.replace('/', '_') or 'home') + '.png')
    page.screenshot(path=shot)
    empties = page.evaluate('''() => {
      // 화면에 보이는 빈 그림 자리(이모지 span 이 비어 있는 카드)를 찾는다
      const out = [];
      document.querySelectorAll('.em, .pe, [data-emoji]').forEach(el => {
        const t = (el.textContent || '').trim();
        if (!t) out.push((el.className || el.tagName) + ' @' + (el.parentElement ? el.parentElement.getAttribute('aria-label') || el.parentElement.textContent.slice(0,20) : ''));
      });
      return out;
    }''')
    return {'console': errs[:12], 'failed': fails[:12], 'http': http[:12], 'brokenImg': broken[:12],
            'emptyPic': empties[:12], 'shot': shot}


CHROME = os.environ.get('CHROME_PATH', '/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome')
os.environ.setdefault('LD_LIBRARY_PATH_EXTRA', '/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu')
if os.path.isdir(os.environ['LD_LIBRARY_PATH_EXTRA']):
    os.environ['LD_LIBRARY_PATH'] = os.environ['LD_LIBRARY_PATH_EXTRA'] + ':' + os.environ.get('LD_LIBRARY_PATH', '')

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME if os.path.exists(CHROME) else None,
                          args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    ctx = b.new_context(viewport={'width': 1024, 'height': 720}, device_scale_factor=1)
    for path in PAGES:
        page = ctx.new_page()
        try:
            r = audit(page, path)
        except Exception as e:
            r = {'error': str(e)}
        report[path or 'home'] = r
        page.close()
    b.close()
srv.shutdown()

bad = 0
for k, v in report.items():
    if 'error' in v or v.get('console') or v.get('failed') or v.get('http') or v.get('brokenImg') or v.get('emptyPic'):
        bad += 1
        print('== ' + k)
        for key in ('error', 'console', 'failed', 'http', 'brokenImg', 'emptyPic'):
            if v.get(key):
                print('  ' + key + ':', json.dumps(v[key], ensure_ascii=False)[:900])
print('pages:', len(report), 'pages with findings:', bad)
json.dump(report, open(os.path.join(OUT, 'report.json'), 'w'), ensure_ascii=False, indent=1)
