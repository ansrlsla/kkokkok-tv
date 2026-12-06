# Opens every page of kkokkok-tv in headless Chromium, presses into the actual play screen,
# and reports console errors, failed/4xx requests, broken <img>, and picture slots that stayed empty.
# Run: python3 qa/browser-audit.py [base_url]
import json, sys, os, threading, functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
os.environ.setdefault('LD_LIBRARY_PATH_EXTRA', '/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu')
if os.path.isdir(os.environ['LD_LIBRARY_PATH_EXTRA']):
    os.environ['LD_LIBRARY_PATH'] = os.environ['LD_LIBRARY_PATH_EXTRA'] + ':' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8778
srv = ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(SimpleHTTPRequestHandler, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:%d' % PORT
OUT = os.path.join(ROOT, 'qa/shots/audit')
os.makedirs(OUT, exist_ok=True)
CHROME = os.environ.get('CHROME_PATH', '/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome')

GAMES = ['hangul', 'jamo', 'listen', 'match', 'firstsound', 'count', 'add10', 'compare', 'pattern', 'seesaw',
         'sudoku', 'memory', 'simon', 'missing', 'gonogo', 'spot', 'puzzle', 'tangram', 'mirror', 'robot',
         'story', 'sort', 'color']
PAGES = ['', 'maze/', 'pokemon-sticker/', 'tv/'] + ['games/%s/' % g for g in GAMES]

START_JS = '''() => {
  const words = ['시작', '이어서', '하기', '놀기', '출발', '입장'];
  const els = [...document.querySelectorAll('button, a, [role=button]')];
  for (const el of els) {
    const t = (el.textContent || '').trim();
    if (!t || !words.some(w => t.includes(w))) continue;
    const box = el.getBoundingClientRect();
    if (box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden') { el.click(); return t; }
  }
  return null;
}'''

EMPTY_JS = '''() => {
  const out = [];
  const picish = /(^|[-_ ])(em|emoji|pic|picwrap|art|face|avatar|char|figure|img|picture|photo)([-_ ]|$)/i;
  document.querySelectorAll('span,div,b,i,em,p,figure').forEach(el => {
    if (el.children.length) return;
    if (!picish.test(el.className || '') && !picish.test(el.id || '')) return;
    const t = (el.textContent || '').trim();
    const bg = getComputedStyle(el).backgroundImage;
    if (!t && (!bg || bg === 'none')) out.push((el.className || el.id) + ' <' + el.tagName + '>');
  });
  document.querySelectorAll('img').forEach(im => {
    const src = im.getAttribute('src');
    if ((!src || (im.complete && im.naturalWidth === 0)) && im.getBoundingClientRect().width > 8) out.push('img ' + (src || '(no src)'));
  });
  return [...new Set(out)];
}'''


def audit(page, path):
    errs, fails = [], []
    page.on('console', lambda m: errs.append(m.type + ': ' + m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    page.on('requestfailed', lambda r: fails.append(r.url + ' (' + (r.failure or '') + ')'))
    page.on('response', lambda r: fails.append('%d %s' % (r.status, r.url)) if r.status >= 400 else None)
    page.goto(BASE + '/' + path, wait_until='load', timeout=60000)
    page.wait_for_timeout(1600)
    pressed = page.evaluate(START_JS)
    page.wait_for_timeout(2200)
    empties = page.evaluate(EMPTY_JS)
    shot = os.path.join(OUT, (path.replace('/', '_') or 'home') + '.png')
    page.screenshot(path=shot)
    fails = [f for f in fails if 'favicon' not in f]
    errs = [e for e in errs if 'favicon' not in e]
    # 콘솔의 리소스 404 는 위의 fails 목록에 URL 로 이미 담긴다
    errs = [e for e in errs if 'Failed to load resource' not in e]
    return {'pressed': pressed, 'console': errs[:10], 'failed': fails[:10], 'emptyPic': empties[:10], 'shot': shot}


report = {}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME if os.path.exists(CHROME) else None,
                          args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    ctx = b.new_context(viewport={'width': 1024, 'height': 720}, device_scale_factor=1)
    for path in PAGES:
        page = ctx.new_page()
        try:
            report[path or 'home'] = audit(page, path)
        except Exception as e:
            report[path or 'home'] = {'error': str(e)}
        page.close()
    b.close()
srv.shutdown()

bad = 0
for k, v in report.items():
    if 'error' in v or v.get('console') or v.get('failed') or v.get('emptyPic'):
        bad += 1
        print('== ' + k + '  (pressed: %s)' % v.get('pressed'))
        for key in ('error', 'console', 'failed', 'emptyPic'):
            if v.get(key):
                print('  ' + key + ':', json.dumps(v[key], ensure_ascii=False)[:700])
print('pages:', len(report), 'pages with findings:', bad)
json.dump(report, open(os.path.join(OUT, 'report.json'), 'w'), ensure_ascii=False, indent=1)
