# 빔 매핑 — 변(선)·면 안쪽 끌기 검증
#  · 꼭짓점이 아닌 **변을 끌면** 그 변의 양 끝 두 점만 함께 움직이는지
#  · **면 안쪽을 끌면** 코너 4개 + 추가 꼭짓점이 전부 같이 움직이는지
#  · 5px 안쪽의 흔들림으로는 매핑이 움직이지 않는지(제자리 두 번 탭 = 점 추가)
#  · 변을 두 번 탭하면 예전처럼 점이 추가되는지
#  · 유튜브 면(iframe) 위를 잡고 끌어도 iframe 에 막히지 않고 면이 움직이는지
# Run: python3 qa/beam-drag-test.py [base_url] [out_dir]
#   예) python3 qa/beam-drag-test.py
#       python3 qa/beam-drag-test.py https://ansrlsla.github.io/kkokkok-tv/beam/
import os, re, sys, math, threading, functools, time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

EXTRA = '/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu'
if os.path.isdir(EXTRA):
    os.environ['LD_LIBRARY_PATH'] = EXTRA + ':' + os.environ.get('LD_LIBRARY_PATH', '')

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8841
LIVE = bool(len(sys.argv) > 1 and re.match(r'https?://', sys.argv[1]))
if not LIVE:
    srv = ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(SimpleHTTPRequestHandler, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:%d/beam/' % PORT)
if not BASE.endswith('/'):
    BASE += '/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/drafts/beam-drag-2026-12-11'
os.makedirs(OUT, exist_ok=True)
CHROME = os.environ.get('CHROME_PATH', '/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome')
REPORT = []


def ok(name, good, detail=''):
    REPORT.append(('PASS' if good else 'FAIL') + ' | ' + name + (('  — ' + str(detail)) if detail else ''))
    print(REPORT[-1], flush=True)


def near(a, b, tol=1.5):
    return abs(a - b) <= tol


PTS = """() => {
  const M = window.__beam.Map;
  return { pts: M.stagePoints(), corners: JSON.parse(JSON.stringify(M.points())),
           poly: M.layers().filter(l => l.id === M.activeId())[0].poly.length,
           src: (document.querySelector('#mapLayers .maplayer__ytf') || {}).src || '',
           pe: (() => { const f = document.querySelector('#mapLayers .maplayer__ytf');
                        return f ? getComputedStyle(f).pointerEvents : ''; })() };
}"""


def pts(pg):
    return pg.evaluate(PTS)


def drag(pg, a, b, steps=8, hold=0):
    pg.mouse.move(a[0], a[1])
    pg.mouse.down()
    if hold:
        pg.wait_for_timeout(hold)
    for i in range(1, steps + 1):
        pg.mouse.move(a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps)
    pg.mouse.up()
    pg.wait_for_timeout(120)


def tap(pg, p):
    pg.mouse.move(p[0], p[1])
    pg.mouse.down()
    pg.mouse.up()
    pg.wait_for_timeout(60)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, device_scale_factor=1)
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    # 유튜브는 실제로 부르지 않는다(임베드 주소만 확인)
    ctx.route(re.compile(r'https://(www\.|m\.)?youtube(-nocookie)?\.com/.*'), lambda route: route.abort())
    pg.goto(BASE + '?mode=map&room=drg%d' % (int(time.time()) % 99999), wait_until='load')
    pg.wait_for_function('() => !!window.__beam && window.__beam.st.mode === "map"')
    pg.wait_for_timeout(600)

    # 편집 모드 + 기본 사각형으로
    pg.evaluate("""() => {
      const M = window.__beam.Map;
      M.setEdit(true);
      while (window.__beam.Map.points && M.layers()[0].poly.length > 4) M.removePoint(4);
      M.resetCorners(true);
      M.enter();
    }""")
    pg.wait_for_timeout(200)
    s0 = pts(pg)
    ok('기본 4점 사각형', len(s0['pts']) == 4, s0['pts'])

    # ---- 1. 변(선) 끌기: 위쪽 변(TL→TR) 가운데를 끌면 두 점만 움직인다 ----
    top = [(s0['pts'][0][0] + s0['pts'][1][0]) / 2, (s0['pts'][0][1] + s0['pts'][1][1]) / 2]
    drag(pg, top, (top[0], top[1] + 90))
    s1 = pts(pg)
    d0 = (s1['pts'][0][0] - s0['pts'][0][0], s1['pts'][0][1] - s0['pts'][0][1])
    d1 = (s1['pts'][1][0] - s0['pts'][1][0], s1['pts'][1][1] - s0['pts'][1][1])
    d2 = (s1['pts'][2][0] - s0['pts'][2][0], s1['pts'][2][1] - s0['pts'][2][1])
    d3 = (s1['pts'][3][0] - s0['pts'][3][0], s1['pts'][3][1] - s0['pts'][3][1])
    ok('변 끌기 — 양 끝 두 점이 같이 내려옴',
       near(d0[1], 90, 3) and near(d1[1], 90, 3) and near(d0[0], 0, 3) and near(d1[0], 0, 3),
       {'TL': d0, 'TR': d1})
    ok('변 끌기 — 반대편 두 점은 그대로', near(d2[0], 0) and near(d2[1], 0) and near(d3[0], 0) and near(d3[1], 0),
       {'BR': d2, 'BL': d3})

    # ---- 2. 제자리 두 번 탭은 여전히 점 추가 ----
    pg.evaluate("() => { window.__beam.Map.resetCorners(true); window.__beam.Map.enter(); }")
    pg.wait_for_timeout(150)
    s2 = pts(pg)
    edgePt = [s2['pts'][0][0] + (s2['pts'][1][0] - s2['pts'][0][0]) * 0.3,
              s2['pts'][0][1] + (s2['pts'][1][1] - s2['pts'][0][1]) * 0.3]
    tap(pg, edgePt)
    tap(pg, edgePt)
    pg.wait_for_timeout(200)
    s3 = pts(pg)
    ok('변 두 번 탭 — 점 추가 그대로', s3['poly'] == 5 and len(s3['pts']) == 5, (s2['poly'], s3['poly']))
    ok('변 두 번 탭 — 코너 위치는 그대로 (점만 늘어남)',
       all(near(a[0], b[0], 1e-6) and near(a[1], b[1], 1e-6) for a, b in zip(s2['corners'], s3['corners'])),
       [(round(q[0], 4), round(q[1], 4)) for q in s3['corners']])
    ok('변 두 번 탭 — 새 점이 그 변 위(t≈0.3)에 생김',
       near(s3['pts'][1][0], edgePt[0], 4) and near(s3['pts'][1][1], edgePt[1], 4),
       (edgePt, s3['pts'][1]))

    # ---- 3. 면 안쪽 끌기: 다섯 점이 전부 같이 움직인다 ----
    c = pg.evaluate("""() => {
      const p = window.__beam.Map.stagePoints();
      let x = 0, y = 0;
      p.forEach(q => { x += q[0] / p.length; y += q[1] / p.length; });
      return [x, y];
    }""")
    s4 = pts(pg)
    drag(pg, c, (c[0] + 70, c[1] + 40))
    s5 = pts(pg)
    deltas = [(s5['pts'][i][0] - s4['pts'][i][0], s5['pts'][i][1] - s4['pts'][i][1]) for i in range(len(s5['pts']))]
    ok('면 안쪽 끌기 — 모든 점이 같은 거리만큼',
       len(deltas) == 5 and all(near(d[0], 70, 4) and near(d[1], 40, 4) for d in deltas), deltas)

    # ---- 4. 5px 안쪽 흔들림으로는 안 움직인다 ----
    s6 = pts(pg)
    drag(pg, c, (c[0] + 3, c[1] + 2), steps=4)
    s7 = pts(pg)
    ok('3px 흔들림은 무시(제자리 탭)',
       all(near(a[0], b[0], 0.6) and near(a[1], b[1], 0.6) for a, b in zip(s6['pts'], s7['pts'])),
       [(round(a[0], 1) - round(b[0], 1), round(a[1], 1) - round(b[1], 1)) for a, b in zip(s7['pts'], s6['pts'])])

    # ---- 5. 유튜브 면 위에서도 끌린다 (iframe 이 가로막지 않는다) ----
    pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      L.corners = [[0.15, 0.2], [0.85, 0.2], [0.85, 0.8], [0.15, 0.8]];
      while (L.poly.length > 4) L.poly.pop();
      L.poly = [0, 1, 2, 3];
      M.setYouTube('https://youtu.be/aqz-KE-bpKQ');
      M.enter();
    }""")
    pg.wait_for_timeout(400)
    sy = pts(pg)
    ok('유튜브 면 — iframe 은 pointer-events: none', sy['pe'] == 'none', sy['pe'])
    ok('유튜브 면 — 임베드에 controls=0', 'controls=0' in sy['src'], sy['src'][:180])
    cy = pg.evaluate("""() => {
      const p = window.__beam.Map.stagePoints();
      let x = 0, y = 0;
      p.forEach(q => { x += q[0] / p.length; y += q[1] / p.length; });
      return [x, y];
    }""")
    pg.evaluate("() => { window.__beam.Map.selectLayer(window.__beam.Map.layers()[0].id); }")
    drag(pg, cy, (cy[0] - 60, cy[1] - 30))
    sy2 = pts(pg)
    dy = [(sy2['pts'][i][0] - sy['pts'][i][0], sy2['pts'][i][1] - sy['pts'][i][1]) for i in range(4)]
    ok('유튜브 면 — iframe 위에서도 면 전체가 움직임',
       all(near(d[0], -60, 5) and near(d[1], -30, 5) for d in dy), dy)

    # ---- 6. 예전 꼭짓점 끌기·길게 눌러 삭제는 그대로 ----
    pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      L.corners = [[0.15, 0.2], [0.85, 0.2], [0.85, 0.8], [0.15, 0.8]];
      L.poly = [0, 1, 2, 3];
      M.enter();
    }""")
    pg.wait_for_timeout(200)
    s8 = pts(pg)
    drag(pg, s8['pts'][0], (s8['pts'][0][0] - 50, s8['pts'][0][1] - 40))
    s9 = pts(pg)
    ok('꼭짓점 끌기는 그대로 (다른 점은 안 움직임)',
       near(s9['pts'][0][0] - s8['pts'][0][0], -50, 4) and near(s9['pts'][0][1] - s8['pts'][0][1], -40, 4)
       and near(s9['pts'][2][0], s8['pts'][2][0], 1) and near(s9['pts'][2][1], s8['pts'][2][1], 1),
       [(round(q[0]), round(q[1])) for q in s9['pts']])

    # ---- 7. 🙈 도구 막대 숨기기 — 화면 아래 끝 꼭짓점까지 잡힌다 ----
    pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      M.setToolsOff(false, true);
      M.setYouTube('', true);
      L.content = 'fire'; M.setContent('fire', true);
      L.corners = [[0.12, 0.16], [0.88, 0.16], [0.88, 0.93], [0.12, 0.93]];
      L.poly = [0, 1, 2, 3];
      M.enter();
    }""")
    pg.wait_for_timeout(250)
    vis = pg.evaluate("""() => ({
      bar: getComputedStyle(document.getElementById('mapTools')).display,
      menu: getComputedStyle(document.getElementById('menu')).display,
      back: document.getElementById('btnToolsShow').classList.contains('hidden')
    })""")
    ok('처음엔 도구 막대·메뉴가 보인다', vis['bar'] != 'none' and vis['menu'] != 'none' and vis['back'], vis)

    pg.click('#btnToolsHide')
    pg.wait_for_timeout(500)
    hid = pg.evaluate("""() => {
      const bar = document.getElementById('mapTools'), mn = document.getElementById('menu'),
            back = document.getElementById('btnToolsShow'), r = back.getBoundingClientRect();
      return { bar: getComputedStyle(bar).display, menu: getComputedStyle(mn).display,
               barPE: getComputedStyle(bar).pointerEvents,
               backHidden: back.classList.contains('hidden'), backDisplay: getComputedStyle(back).display,
               rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] };
    }""")
    ok('숨기면 #mapTools 가 완전히 사라짐', hid['bar'] == 'none', hid['bar'])
    ok('숨기면 위 메뉴도 사라짐(꼭짓점 가리지 않게)', hid['menu'] == 'none', hid['menu'])
    ok('남는 건 작은 🧰 버튼 하나(오른쪽 위 구석)',
       hid['backHidden'] is False and hid['backDisplay'] != 'none'
       and hid['rect'][2] <= 120 and hid['rect'][0] > 900 and hid['rect'][1] < 60, hid['rect'])

    # 마우스를 움직여도 도구 막대가 다시 나오지 않는다
    pg.mouse.move(640, 400)
    pg.mouse.move(300, 600)
    pg.wait_for_timeout(300)
    again = pg.evaluate("() => getComputedStyle(document.getElementById('mapTools')).display")
    ok('마우스를 움직여도 다시 안 나온다', again == 'none', again)

    # 아래쪽 변(도구 막대가 있던 자리)을 끌어 올린다
    s10 = pts(pg)
    bot = [(s10['pts'][2][0] + s10['pts'][3][0]) / 2, (s10['pts'][2][1] + s10['pts'][3][1]) / 2]
    ok('시험 위치가 화면 아래쪽(도구 막대 자리)', bot[1] > 640, bot)
    drag(pg, bot, (bot[0], bot[1] - 70))
    s11 = pts(pg)
    ok('숨긴 뒤 — 아래쪽 변을 끌 수 있다',
       near(s11['pts'][2][1] - s10['pts'][2][1], -70, 4) and near(s11['pts'][3][1] - s10['pts'][3][1], -70, 4),
       (s10['pts'][2], s11['pts'][2]))

    # 화면 맨 아래 끝(0.99) 꼭짓점도 잡힌다
    pg.evaluate("""() => {
      const M = window.__beam.Map, L = M.layers()[0];
      L.corners = [[0.12, 0.16], [0.88, 0.16], [0.88, 0.99], [0.12, 0.99]];
      L.poly = [0, 1, 2, 3];
      L.fit = 'cover'; M.enter();
    }""")
    pg.wait_for_timeout(250)
    s12 = pts(pg)
    br = s12['pts'][2]
    drag(pg, br, (br[0] - 50, br[1] - 60))
    s13 = pts(pg)
    ok('숨긴 뒤 — 화면 맨 아래 꼭짓점도 잡힌다',
       near(s13['pts'][2][0] - br[0], -50, 5) and near(s13['pts'][2][1] - br[1], -60, 5),
       (br, s13['pts'][2]))

    # 🧰 로 다시 꺼내기
    pg.click('#btnToolsShow')
    pg.wait_for_timeout(400)
    back2 = pg.evaluate("""() => ({
      bar: getComputedStyle(document.getElementById('mapTools')).display,
      back: document.getElementById('btnToolsShow').classList.contains('hidden')
    })""")
    ok('🧰 로 도구 막대가 다시 보임', back2['bar'] != 'none' and back2['back'], back2)

    # 숨김이 저장돼 매핑 화면에 다시 들어와도 숨김 — 단, 다른 화면(트리)에선 메뉴가 보여야 한다
    pg.evaluate("() => { window.__beam.Map.setToolsOff(true, true); }")
    pg.wait_for_timeout(200)
    pg.evaluate("() => window.__beam.setMode('tree', true)")
    pg.wait_for_timeout(400)
    tree = pg.evaluate("() => getComputedStyle(document.getElementById('menu')).display")
    ok('트리 화면에선 메뉴가 다시 보인다(김히기 저장돼도)', tree != 'none', tree)
    pg.evaluate("() => window.__beam.setMode('map', true)")
    pg.wait_for_timeout(400)
    backmap = pg.evaluate("""() => ({
      menu: getComputedStyle(document.getElementById('menu')).display,
      bar: getComputedStyle(document.getElementById('mapTools')).display,
      back: document.getElementById('btnToolsShow').classList.contains('hidden')
    })""")
    ok('매핑으로 돌아오면 또 숨김 상태 유지', backmap['menu'] == 'none' and backmap['bar'] == 'none' and not backmap['back'], backmap)
    pg.evaluate("() => { window.__beam.Map.setToolsOff(false, true); }")

    ok('페이지 오류 없음', len(errs) == 0, errs[:3])
    pg.screenshot(path=OUT + '/drag-final.png')
    ctx.close()
    b.close()

print()
fails = [r for r in REPORT if r.startswith('FAIL')]
print('—' * 60)
print('PASS %d / %d' % (len(REPORT) - len(fails), len(REPORT)))
for r in fails:
    print(r)
sys.exit(1 if fails else 0)
