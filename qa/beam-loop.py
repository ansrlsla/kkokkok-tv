# 빔 — 🔁 무한 반복 재생 검증
#  · 유튜브: 어떤 모양의 주소(watch·youtu.be·shorts·embed·live·music·v·#!v·ID)를 넣어도
#    임베드 주소에 loop=1&playlist=ID&enablejsapi=1 이 빠짐없이 붙는지
#  · 유튜브: 컨트롤 UI 를 감추는 controls=0·disablekb=1·fs=0·iv_load_policy=3 가 붙는지
#  · 유튜브: 영상이 끝났다(ENDED)는 신호만으로는 곧바로 되감지 않고(loop=1 이 먼저),
#    정말 멈춰 있을 때만 백업으로 seekTo(0)+playVideo 를 보내는지,
#    다른 사이트에서 온 가짜 신호에는 반응하지 않는지
#  · 🎬 내 영상: loop 속성이 있고, loop 를 무시하는 브라우저처럼 되어도(loop=false)
#    끝나면 스스로 처음부터 다시 재생하는지
# Run: python3 qa/beam-loop.py [base_url] [out_dir]
#   예) 로컬 /workspace 안 저장소:  python3 qa/beam-loop.py
#       배포본:  python3 qa/beam-loop.py https://ansrlsla.github.io/kkokkok-tv/beam/
import os, re, sys, json, time, threading, functools
from urllib.parse import urlsplit, quote
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

EXTRA = '/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu'
if os.path.isdir(EXTRA):
    os.environ['LD_LIBRARY_PATH'] = EXTRA + ':' + os.environ.get('LD_LIBRARY_PATH', '')

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8839
LIVE = bool(len(sys.argv) > 1 and re.match(r'https?://', sys.argv[1]))
if not LIVE:
    srv = ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(SimpleHTTPRequestHandler, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:%d/beam/' % PORT)
if not BASE.endswith('/'):
    BASE += '/'
ORIGIN_PARAM = 'origin=' + quote(urlsplit(BASE).scheme + '://' + urlsplit(BASE).netloc, safe='')
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/drafts/beam-loop-2026-12-11'
os.makedirs(OUT, exist_ok=True)
CHROME = os.environ.get('CHROME_PATH', '/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome')
VID = 'aqz-KE-bpKQ'
REPORT = []


def ok(name, good, detail=''):
    REPORT.append(('PASS' if good else 'FAIL') + ' | ' + name + (('  — ' + str(detail)) if detail else ''))
    print(REPORT[-1], flush=True)


URLS = [
    ('watch', 'https://www.youtube.com/watch?v=' + VID),
    ('youtu.be+t', 'https://youtu.be/' + VID + '?t=30'),
    ('shorts', 'https://youtube.com/shorts/' + VID + '?feature=share'),
    ('m.youtube+list', 'https://m.youtube.com/watch?v=' + VID + '&list=PL123&index=2'),
    ('embed', 'https://www.youtube.com/embed/' + VID + '?start=5'),
    ('live', 'https://www.youtube.com/live/' + VID),
    ('music.youtube', 'https://music.youtube.com/watch?v=' + VID),
    ('old /v/', 'https://www.youtube.com/v/' + VID + '?version=3'),
    ('hash-bang', 'https://www.youtube.com/watch#!v=' + VID),
    ('naked id', VID),
    ('share text', '  <https://youtu.be/' + VID + '?si=abc>  '),
]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, device_scale_factor=1)
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    # 유튜브는 실제로 불러오지 않는다 — 주소 모양만 본다(이 검사실은 유튜브가 봇 차단을 건다)
    ctx.route(re.compile(r'https://(www\.|m\.|music\.)?youtube(-nocookie)?\.com/.*'),
              lambda route: route.abort())
    pg.goto(BASE + '?mode=map&room=lp%d' % (int(time.time()) % 99999), wait_until='load')
    pg.wait_for_timeout(1200)

    # ---- 1. 주소 모양별 임베드 파라미터 ----
    for label, url in URLS:
        r = pg.evaluate("""(u) => {
          const M = window.__beam.Map, L = M.layers()[0];
          M.setYouTube(u);
          const src = L.ytf.getAttribute('src') || '';
          return { id: M.ytId(), src: src };
        }""", url)
        exp_origin = (ORIGIN_PARAM if LIVE else 'origin=http%3A%2F%2F127.0.0.1%3A' + str(PORT))
        good = (r['id'] == VID
                and 'loop=1' in r['src']
                and ('playlist=' + VID) in r['src']
                and 'enablejsapi=1' in r['src']
                and 'controls=0' in r['src']
                and 'disablekb=1' in r['src']
                and 'fs=0' in r['src']
                and 'iv_load_policy=3' in r['src']
                and 'cc_load_policy=0' in r['src']
                and exp_origin in r['src'])
        ok('임베드 파라미터 · ' + label, good, r['src'])
        pg.wait_for_timeout(120)

    # ---- 2. ENDED 신호 → 처음부터 다시 ----
    set_log = pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      M.setYouTube('https://youtu.be/%s');
      return M.ytLog().length;
    }""" % VID)
    pg.wait_for_timeout(300)
    res = pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      const before = M.ytLog().length;
      function fire(state, origin) {
        window.dispatchEvent(new MessageEvent('message', {
          data: JSON.stringify({ event: 'infoDelivery', info: { playerState: state, currentTime: 635, duration: 635 } }),
          origin: origin, source: L.ytf.contentWindow
        }));
      }
      fire(1, 'https://www.youtube.com');     /* 재생 중 — 아무 명령도 보내면 안 된다 */
      fire(0, 'https://evil.example');        /* 다른 사이트가 보낸 가짜 ENDED — 무시 */
      const mid = M.ytLog().length;
      fire(0, 'https://www.youtube.com');     /* 진짜 ENDED */
      const after = M.ytLog().slice(before);
      return { before: before, mid: mid, after: after, state: M.ytState(L.id) };
    }""")
    names = [(c['func'], c['args']) for c in res['after']]
    ok('재생 중·남의 사이트 신호에는 명령 없음', res['mid'] == res['before'], res['mid'] - res['before'])
    ok('ENDED 직후에는 명령을 보내지 않는다(loop=1 이 먼저 되감는다)',
       len(names) == 0, names)
    ok('ENDED 상태 기록', res['state'] == 0, res['state'])

    # 1.2초 뒤에도 멈춰 있으면 백업으로 한 번 되감는다 — 폭주는 없어야 한다
    time.sleep(1.6)
    after1 = pg.evaluate("() => window.__beam.Map.ytLog().slice(%d)" % res['before'])
    names1 = [(c['func'], c['args']) for c in after1]
    ok('멈춘 채 1.2초 지나면 백업 seekTo(0)+playVideo',
       ('seekTo', [0, True]) in names1 and ('playVideo', []) in names1, names1)
    cnt1 = pg.evaluate("() => window.__beam.Map.ytLog().length")
    time.sleep(1.5)
    cnt2 = pg.evaluate("() => window.__beam.Map.ytLog().length")
    time.sleep(1.5)
    cnt3 = pg.evaluate("() => window.__beam.Map.ytLog().length")
    ok('백업 명령은 한 번(0.9초 보강까지) 뒤 멈춤 — 폭주 없음',
       cnt2 - res['before'] <= 4 and cnt3 == cnt2, (cnt1, cnt2, cnt3))

    # 유튜브가 스스로 다시 틀면(ENDED → PLAYING) 백업을 보내지 않는다
    base2 = pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      const before = M.ytLog().length;
      function fire(state) {
        window.dispatchEvent(new MessageEvent('message', {
          data: JSON.stringify({ event: 'infoDelivery', info: { playerState: state } }),
          origin: 'https://www.youtube.com', source: L.ytf.contentWindow
        }));
      }
      fire(0);
      setTimeout(function () { fire(1); }, 150);   /* 네이티브 루프가 다시 틀었다 */
      return before;
    }""")
    time.sleep(1.6)
    afterN = pg.evaluate("() => window.__beam.Map.ytLog().slice(%d)" % base2)
    ok('스스로 다시 틀리면 백업 명령 없음(유튜브 UI 안 깨움)', len(afterN) == 0,
       [(c['func'], c['args']) for c in afterN])

    # onStateChange 방식으로도 같은 처리
    res2 = pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      const before = M.ytLog().length;
      window.dispatchEvent(new MessageEvent('message', {
        data: JSON.stringify({ event: 'onStateChange', info: 0, id: L.id }),
        origin: 'https://www.youtube.com', source: L.ytf.contentWindow
      }));
      return { before: before, state: M.ytState(L.id) };
    }""")
    ok('onStateChange ENDED 도 상태만 기록(즉시 명령 없음)', res2['state'] == 0, res2)
    time.sleep(1.6)
    after2 = pg.evaluate("() => window.__beam.Map.ytLog().slice(%d)" % res2['before'])
    names2 = [c['func'] for c in after2]
    ok('onStateChange ENDED 도 멈춰 있으면 백업 재생', 'seekTo' in names2 and 'playVideo' in names2, names2)

    # 숨겼다가 다시 보여 줄 때 이미 끝나 있으면 처음부터
    res3 = pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      L.visible = false; M.enter();
      const before = M.ytLog().length;
      L.visible = true; M.enter();
      return M.ytLog().slice(before).map(c => c.func);
    }""")
    ok('끝난 채 다시 보이면 처음부터', 'seekTo' in res3, res3)

    # ---- 3. 🎬 내 영상 반복 ----
    pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      L.corners = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]];
      L.poly = [0, 1, 2, 3];
      M.enter();
      M.setContent('video');
    }""")
    pg.set_input_files('#vidFile', os.path.join(ROOT, 'qa', 'asset-quad.mp4'))
    pg.wait_for_timeout(1500)
    v0 = pg.evaluate("""() => {
      const L = window.__beam.Map.layers()[0], v = L.vid;
      return { has: !!v, loopProp: v && v.loop, loopAttr: v && v.hasAttribute('loop'),
               paused: v && v.paused, dur: v && +v.duration.toFixed(2),
               t: v && +v.currentTime.toFixed(2) };
    }""")
    ok('🎬 내 영상 loop 속성', v0['has'] and v0['loopProp'] is True and v0['loopAttr'] is True, v0)
    ok('🎬 내 영상 재생 중', v0['paused'] is False and v0['t'] > 0.1, v0)

    pg.wait_for_timeout(600)
    v1 = pg.evaluate("""() => {
      const L = window.__beam.Map.layers()[0], v = L.vid;
      v.loop = false;                      /* loop 를 무시하는 브라우저 흉내 */
      v.currentTime = Math.max(0, v.duration - 0.3);
      return { t: +v.currentTime.toFixed(2) };
    }""")
    pg.wait_for_timeout(900)
    v2 = pg.evaluate("""() => {
      const L = window.__beam.Map.layers()[0], v = L.vid;
      return { ended: v.ended, paused: v.paused, t: +v.currentTime.toFixed(2),
               dur: +v.duration.toFixed(2), loop: v.loop };
    }""")
    ok('loop 꺼져 있어도 끝나면 처음부터', (v2['ended'] is False and v2['paused'] is False
                                       and v2['loop'] is False and v2['t'] < 0.9), v2)

    # ---- 4. 다른 기능이 그대로인지 (회전·채움·면 요약) ----
    res4 = pg.evaluate("""() => {
      const M = window.__beam.Map;
      M.rotateContent(); const rot = M.rotOf();
      M.toggleFit(); const fit = M.fitOf();
      M.rotateWhole && M.rotateWhole();
      return { rot: rot, fit: fit, layers: M.summary().length };
    }""")
    ok('🔄 회전·🖼 채움 그대로', res4['rot'] in (90, 180, 270) and res4['fit'] == 'contain', res4)
    ok('페이지 오류 없음', len(errs) == 0, errs[:3])

    pg.screenshot(path=OUT + '/loop-desk.png')
    ctx.close()
    b.close()

print()
fails = [r for r in REPORT if r.startswith('FAIL')]
print('—' * 60)
print('PASS %d / %d' % (len(REPORT) - len(fails), len(REPORT)))
for r in fails:
    print(r)
sys.exit(1 if fails else 0)
