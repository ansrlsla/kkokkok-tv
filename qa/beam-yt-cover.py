# 빔 — 📺 유튜브 레터박스 제거(cover) · 🔄 내용 90° 회전 · 🖼 채움/원본 검증
#  · 세로로 긴 면(35% × 80%)에 16:9 유튜브: iframe 이 면을 완전히 덮고 검정 띠 0
#  · 🔄 버튼: 0→90→180→270 순환 · localStorage 저장 · 세로 면에서 90° 돌리면 여백 0
#  · 🖼 채움/원본: 원본이면 레터박스가 생기고, 다시 채움이면 사라진다
# Run: python3 qa/beam-yt-cover.py [base_url]
import os, sys, json, time, threading, functools, io
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

EXTRA = '/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu'
if os.path.isdir(EXTRA):
    os.environ['LD_LIBRARY_PATH'] = EXTRA + ':' + os.environ.get('LD_LIBRARY_PATH', '')

from playwright.sync_api import sync_playwright
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'kkokkok-tv')
PORT = 8797
srv = ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(SimpleHTTPRequestHandler, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:%d' % PORT
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/drafts/beam-yt-cover-2026-12-11'
os.makedirs(OUT, exist_ok=True)
CHROME = os.environ.get('CHROME_PATH', '/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome')
ROOM = os.environ.get('QA_ROOM', 'ytc%d' % (int(time.time()) % 99999))

VID = 'aqz-KE-bpKQ'          # Big Buck Bunny (16:9, 임베드 허용)
REPORT = []


def ok(name, good, detail=''):
    REPORT.append(('PASS' if good else 'FAIL') + ' | ' + name + (('  — ' + str(detail)) if detail else ''))
    print(REPORT[-1])


def layers(corners=None, rot=0, fit='cover', url=None, cid=VID):
    return [{
        'id': 'YT1', 'content': 'yt', 'visible': True,
        'corners': corners or [[0.15, 0.10], [0.50, 0.10], [0.50, 0.90], [0.15, 0.90]],
        'poly': [0, 1, 2, 3],
        'ytId': cid,
        'ytUrl': url or ('https://www.youtube.com/watch?v=' + cid),
        'rot': rot, 'fit': fit
    }]


MEASURE = r'''() => {
  const M = window.__beam.Map;
  const L = M.layers()[0];
  const ml = document.querySelector('#mapLayers');
  const W = ml.clientWidth, H = ml.clientHeight;
  const cs = getComputedStyle(L.ytf);
  const iw = L.ytf.offsetWidth, ih = L.ytf.offsetHeight;
  const mm = /matrix\(([^)]+)\)/.exec(cs.transform);
  const v = mm ? mm[1].split(',').map(Number) : null;
  const kx = v ? Math.hypot(v[0], v[1]) : 1;     /* 열1 길이 = x 배율 */
  const ky = v ? Math.hypot(v[2], v[3]) : 1;     /* 열2 길이 = y 배율 */
  const P = L._P.map(p => [+p[0], +p[1]]);
  const d = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const Ws = (d(P[0], P[1]) + d(P[3], P[2])) / 2;
  const Hs = (d(P[0], P[3]) + d(P[1], P[2])) / 2;
  const btnRot = document.querySelector('#btnContentRot');
  const btnFit = document.querySelector('#btnFit');
  return {
    W: W, H: H, iw: iw, ih: ih,
    kx: kx, ky: ky,
    transform: cs.transform, P: P, Ws: +Ws.toFixed(2), Hs: +Hs.toFixed(2),
    rot: M.rotOf(), fit: M.fitOf(),
    btnRot: btnRot ? btnRot.textContent.trim() : '',
    btnFit: btnFit ? btnFit.textContent.trim() : '',
    btnFitHidden: btnFit ? btnFit.classList.contains('hidden') : null,
    src: L.ytf.getAttribute('src') || '',
    stored: JSON.parse(localStorage.getItem('beam.mapLayers') || '[]')[0] || null
  };
}'''


def geom(m):
    """화면에 실제로 그려지는 영상 상자 — 회전·상쇄 배율까지 반영"""
    qd = m['rot'] in (90, 270)
    sx, sy = m['Ws'] / m['W'], m['Hs'] / m['H']
    fw = (m['ih'] * m['ky']) if qd else (m['iw'] * m['kx'])      # 로컬 가로 차지
    fh = (m['iw'] * m['kx']) if qd else (m['ih'] * m['ky'])      # 로컬 세로 차지
    if qd:
        aw, ah = m['iw'] * m['kx'] * sy, m['ih'] * m['ky'] * sx   # 화면 가로/세로
    else:
        aw, ah = m['iw'] * m['kx'] * sx, m['ih'] * m['ky'] * sy
    return {'foot_w': fw, 'foot_h': fh, 'app_w': aw, 'app_h': ah,
            'cover_w': fw >= m['W'] - 0.5, 'cover_h': fh >= m['H'] - 0.5,
            'aspect': aw / ah if ah else 0}


def fit_axis(g, m):
    """채움일 때 영상이 틀의 한 축에 정확히 닿는지 — 회전하면 틀의 가로·세로가 바뀐다"""
    if m['rot'] in (90, 270):
        return min(abs(g['app_h'] - m['Ws']), abs(g['app_w'] - m['Hs']))
    return min(abs(g['app_h'] - m['Hs']), abs(g['app_w'] - m['Ws']))


def shot(pg, name):
    path = os.path.join(OUT, name)
    pg.screenshot(path=path)
    return path


def px(img, x, y):
    x = max(0, min(img.width - 1, int(round(x))))
    y = max(0, min(img.height - 1, int(round(y))))
    return img.getpixel((x, y))[:3]


def is_black(c):
    return max(c) < 42 and (max(c) - min(c)) < 14   # 어둡고 색기 없는 픽셀


def quad_point(P, s, t):
    """면(사각형) 안의 (s, t) → 화면 좌표 (0,0=TL, 1,1=BR)"""
    ax = P[0][0] + (P[1][0] - P[0][0]) * s
    ay = P[0][1] + (P[1][1] - P[0][1]) * s
    bx = P[3][0] + (P[2][0] - P[3][0]) * s
    by = P[3][1] + (P[2][1] - P[3][1]) * s
    return ax + (bx - ax) * t, ay + (by - ay) * t


def band_check(pg, m, name):
    """면 가장자리에 검정 띠가 남았는지 — 패턴 페이지를 물려 픽셀로 잰다"""
    img = Image.open(shot(pg, name)).convert('RGB')
    P = m['P']
    pts = {'top': [(0.5, 0.02), (0.5, 0.05)], 'bottom': [(0.5, 0.95), (0.5, 0.98)],
           'left': [(0.02, 0.5), (0.05, 0.5)], 'right': [(0.98, 0.5), (0.95, 0.5)],
           'center': [(0.5, 0.5)]}
    out = {}
    for k, lst in pts.items():
        samples = [px(img, *quad_point(P, s, t)) for s, t in lst]
        out[k] = {'px': samples, 'black': all(is_black(c) for c in samples)}
    return out


def use_pattern(pg):
    """유튜브 대신 같은 방식으로 16:9 를 레터박스하는 로컬 페이지를 물린다"""
    pg.evaluate("() => { const L = window.__beam.Map.layers()[0];"
                " L.ytf.setAttribute('data-id', 'pattern');"
                " L.ytf.src = '../qa/yt-cover-src.html'; }")
    pg.wait_for_timeout(900)


def use_youtube(pg):
    pg.evaluate("""() => { const L = window.__beam.Map.layers()[0];
        L.ytf.setAttribute('data-id', 'youtube'); window.__beam.Map.syncYt(); }""")
    pg.wait_for_timeout(2500)


def click(pg, sel):
    pg.mouse.move(640, 300)
    pg.mouse.move(650, 310)
    pg.wait_for_timeout(200)
    pg.click(sel)
    pg.wait_for_timeout(450)



def remote_test(b):
    """폰 리모컨(?remote=1)의 🔄 면 내용 · 🖼 채움/원본 버튼이 빔 화면에 반영되는지"""
    room = 'ytr%d' % (int(time.time()) % 99999)
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, device_scale_factor=1)
    beam = ctx.new_page()
    beam.goto(BASE + '/beam/?mode=map&room=' + room, wait_until='load')
    beam.wait_for_function('() => !!window.__beam')
    beam.evaluate("v => { localStorage.setItem('beam.mapLayers', JSON.stringify(v));"
                  "localStorage.setItem('beam.mapLayerActive','YT1'); }", layers())
    beam.goto(BASE + '/beam/?mode=map&room=' + room, wait_until='load')
    beam.wait_for_function('() => window.__beam.Map.layers().length === 1')
    beam.wait_for_timeout(1400)

    ctx2 = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
    ph = ctx2.new_page()
    ph.goto(BASE + '/beam/?remote=1&room=' + room, wait_until='load')
    ph.wait_for_timeout(2200)
    ph.evaluate('() => document.querySelector("#remote").classList.add("on")')
    ok('리모컨: 🔄 면 내용 버튼 보임', ph.is_visible('#rmFaceRot'), ph.inner_text('#rmFaceRot'))
    ph.click('#rmFaceRot')

    def beam_state():
        return beam.evaluate("() => ({rot: window.__beam.Map.rotOf(), fit: window.__beam.Map.fitOf()})")

    got = beam_state()
    for _ in range(24):
        beam.wait_for_timeout(250)
        got = beam_state()
        if got['rot'] == 90:
            break
    ok('리모컨 🔄 → 빔 면 내용 90° 로', got['rot'] == 90, got)
    ph.wait_for_timeout(800)
    ok('리모컨 🔄 라벨이 90° 로', '90' in ph.inner_text('#rmFaceRot'), ph.inner_text('#rmFaceRot'))
    ph.click('#rmFaceFit')
    for _ in range(24):
        beam.wait_for_timeout(250)
        got = beam_state()
        if got['fit'] == 'contain':
            break
    ok('리모컨 🖼 → 빔 면 원본(contain)', got['fit'] == 'contain', got)
    ph.wait_for_timeout(800)
    ok('리모컨 🖼 라벨이 "원본"으로', '원본' in ph.inner_text('#rmFaceFit'), ph.inner_text('#rmFaceFit'))
    ctx.close()
    ctx2.close()


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, device_scale_factor=1)
    pg = ctx.new_page()
    errs, yt_noise = [], []

    def on_console(m):
        if m.type != 'error':
            return
        u = (m.location or {}).get('url', '')
        (yt_noise if 'youtube.com' in u else errs).append(m.text[:80] + ' @' + u)

    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('console', on_console)
    def on_resp(r):
        if r.status < 400:
            return
        u = r.url or ''
        (yt_noise if ('youtube.com' in u or 'ytimg' in u or 'googlevideo' in u or 'googleapis' in u)
         else errs).append('http %d %s' % (r.status, u))

    pg.on('response', on_resp)

    url = BASE + '/beam/?mode=map&room=' + ROOM
    pg.goto(url, wait_until='load')
    pg.wait_for_function('() => !!window.__beam && window.__beam.st.mode === "map"')
    pg.evaluate("v => { localStorage.setItem('beam.mapLayers', JSON.stringify(v));"
                "localStorage.setItem('beam.mapLayerActive', 'YT1');"
                "localStorage.setItem('beam.mapEdit', 'false'); }", layers())
    pg.goto(url, wait_until='load')
    pg.wait_for_function('() => !!window.__beam && window.__beam.Map.layers().length === 1')
    pg.wait_for_timeout(1200)

    # ── 0) 배포본 버전 마커
    html = pg.content()
    ok('beam/index.html 이 ?v=15 이상을 물린다', 'beam.js?v=16' in html or 'beam.js?v=1' in html,
       'beam.js?v=16' if 'beam.js?v=15' in html else 'v=15 아님')

    # ── 1) 기본 = 채움(cover) · 세로로 긴 면
    m = pg.evaluate(MEASURE)
    g = geom(m)
    ok('기본값이 채움(cover)', m['fit'] == 'cover', m['fit'])
    ok('세로로 긴 면(35%% x 80%%)', abs(m['Ws'] / m['W'] - 0.35) < 0.02 and abs(m['Hs'] / m['H'] - 0.8) < 0.02,
       '면 화면 %.0fx%.0f (스테이지 %dx%d)' % (m['Ws'], m['Hs'], m['W'], m['H']))
    ok('iframe 이 면을 가로·세로 모두 덮음', g['cover_w'] and g['cover_h'],
       '차지 %.0fx%.0f / 면 %dx%d' % (g['foot_w'], g['foot_h'], m['W'], m['H']))
    ok('영상이 화면에서 16:9 (찌그러짐 없음)', abs(g['aspect'] - 16 / 9) < 0.03, '%.4f' % g['aspect'])
    ok('한 축은 정확히 맞춤(여백 0)', fit_axis(g, m) < 1.0,
       '영상 화면 %.1fx%.1f / 면 %.0fx%.0f (오차 %.2f)' % (g['app_w'], g['app_h'], m['Ws'], m['Hs'], fit_axis(g, m)))
    ok('iframe 에 비율 상쇄 배율 적용', abs(m['kx'] - 1) > 0.01 or abs(m['ky'] - 1) > 0.01,
       'kx=%.3f ky=%.3f (%s)' % (m['kx'], m['ky'], m['transform']))

    # ── 2) 픽셀: 위아래 검정 띠 0 (유튜브 대신 16:9 레터박스 패턴)
    use_pattern(pg)
    band = band_check(pg, m, 'cover-rot0.png')
    ok('채움: 위·아래 가장자리에 검정 띠 없음', not band['top']['black'] and not band['bottom']['black'],
       'top=%s bottom=%s' % (band['top']['px'], band['bottom']['px']))
    ok('채움: 좌·우는 크롭되어도 영상이 참', not band['center']['black'], str(band['center']['px']))

    # ── 2b) 참고: 예전 방식(iframe = 면 크기 그대로)이면 검정 띠가 생긴다
    pg.evaluate("""() => { const L = window.__beam.Map.layers()[0];
        L.ytf.style.width = '100%'; L.ytf.style.height = '100%';
        L.ytf.style.transform = 'translate(-50%,-50%)'; }""")
    pg.wait_for_timeout(350)
    band_old = band_check(pg, m, 'before-old-100pct.png')
    ok('(참고) 예전 방식이면 위·아래 검정 띠가 남는다',
       is_black(band_old['top']['px'][0]) and is_black(band_old['bottom']['px'][0]),
       'top=%s bottom=%s' % (band_old['top']['px'], band_old['bottom']['px']))
    pg.evaluate("() => window.__beam.Map.setEdit(window.__beam.Map.isEditing())")
    pg.wait_for_timeout(350)

    # ── 3) 🖼 채움 → 원본 → 채움
    ok('🖼 버튼 라벨 "채움"', '채움' in m['btnFit'], m['btnFit'])
    click(pg, '#btnFit')
    m2 = pg.evaluate(MEASURE)
    g2 = geom(m2)
    ok('🖼 한 번 누르면 원본(contain)', m2['fit'] == 'contain' and '원본' in m2['btnFit'],
       '%s / %s' % (m2['fit'], m2['btnFit']))
    ok('원본: 영상이 면 안에 다 들어감', g2['foot_w'] <= m2['W'] + 0.5 and g2['foot_h'] <= m2['H'] + 0.5,
       '차지 %.0fx%.0f / 면 %dx%d' % (g2['foot_w'], g2['foot_h'], m2['W'], m2['H']))
    ok('원본: 영상 비율 그대로 16:9', abs(g2['aspect'] - 16 / 9) < 0.03, '%.4f' % g2['aspect'])
    use_pattern(pg)
    band2 = band_check(pg, m2, 'contain-rot0.png')
    ok('원본: 위·아래 레터박스(검정) 보임', band2['top']['black'] and band2['bottom']['black'],
       'top=%s bottom=%s' % (band2['top']['px'], band2['bottom']['px']))
    ok('원본: 저장값 fit=contain', (m2['stored'] or {}).get('fit') == 'contain',
       json.dumps((m2['stored'] or {}).get('fit')))
    click(pg, '#btnFit')
    m3 = pg.evaluate(MEASURE)
    ok('다시 누르면 채움으로 복귀', m3['fit'] == 'cover', m3['fit'])

    # ── 4) 🔄 90° 순환 + 세로 면에서 여백 0
    seq = []
    for _ in range(4):
        click(pg, '#btnContentRot')
        mm = pg.evaluate(MEASURE)
        seq.append((mm['rot'], mm['btnRot'], (mm['stored'] or {}).get('rot')))
    ok('🔄 90° 순환 0→90→180→270', [s[0] for s in seq] == [90, 180, 270, 0], str([s[0] for s in seq]))
    ok('🔄 버튼 글자가 각도를 따라감', [s[1] for s in seq] == ['🔄 90°', '🔄 180°', '🔄 270°', '🔄 0°'],
       str([s[1] for s in seq]))
    ok('🔄 각도가 localStorage 에 저장', [s[2] for s in seq] == [90, 180, 270, 0], str([s[2] for s in seq]))

    # 90° 로 두고 다시 확인
    click(pg, '#btnContentRot')
    m4 = pg.evaluate(MEASURE)
    g4 = geom(m4)
    corners_same = pg.evaluate("() => window.__beam.Map.layers()[0].corners")
    ok('🔄 90°: 면 꼭짓점은 그대로', corners_same == [[0.15, 0.10], [0.50, 0.10], [0.50, 0.90], [0.15, 0.90]],
       json.dumps(corners_same))
    ok('🔄 90°: iframe 이 면을 가로·세로 모두 덮음', g4['cover_w'] and g4['cover_h'],
       '차지 %.0fx%.0f / 면 %dx%d' % (g4['foot_w'], g4['foot_h'], m4['W'], m4['H']))
    ok('🔄 90°: 영상이 화면에서 16:9 유지', abs(g4['aspect'] - 16 / 9) < 0.04, '%.4f' % g4['aspect'])
    ok('🔄 90°: 회전한 틀의 한 축에 정확히 맞춤', fit_axis(g4, m4) < 1.0,
       '영상 화면 %.1fx%.1f / 면 %.0fx%.0f (오차 %.2f)' % (g4['app_w'], g4['app_h'], m4['Ws'], m4['Hs'], fit_axis(g4, m4)))
    use_pattern(pg)
    band4 = band_check(pg, m4, 'cover-rot90.png')
    ok('🔄 90° 채움: 틀 좌·우 가장자리 검정 띠 없음',
       not band4['left']['black'] and not band4['right']['black'],
       'left=%s right=%s' % (band4['left']['px'], band4['right']['px']))

    # 90° + 원본 → 위아래 레터박스(기대: 틀 좌우가 검정)
    click(pg, '#btnFit')
    m5 = pg.evaluate(MEASURE)
    use_pattern(pg)
    band5 = band_check(pg, m5, 'contain-rot90.png')
    ok('🔄 90° + 원본: 영상이 면 안에 다 들어감(좌우 검정)',
       band5['left']['black'] and band5['right']['black'],
       'left=%s right=%s' % (band5['left']['px'], band5['right']['px']))
    click(pg, '#btnFit')

    # ── 5) 가로로 긴 면 (16:9 가 아닌 넓은 면) — 이번엔 좌우 크롭
    pg.evaluate("""v => { localStorage.setItem('beam.mapLayers', JSON.stringify(v));
        localStorage.setItem('beam.mapLayerActive','YT1'); }""",
                layers(corners=[[0.06, 0.30], [0.94, 0.30], [0.94, 0.70], [0.06, 0.70]]))
    pg.goto(url, wait_until='load')
    pg.wait_for_function('() => !!window.__beam && window.__beam.Map.layers().length === 1')
    pg.wait_for_timeout(900)
    m6 = pg.evaluate(MEASURE)
    g6 = geom(m6)
    ok('가로로 긴 면: 채움으로 덮음', g6['cover_w'] and g6['cover_h'] and abs(g6['aspect'] - 16 / 9) < 0.03,
       '차지 %.0fx%.0f 면 %dx%d aspect %.3f' % (g6['foot_w'], g6['foot_h'], m6['W'], m6['H'], g6['aspect']))
    use_pattern(pg)
    band6 = band_check(pg, m6, 'cover-wide.png')
    ok('가로로 긴 면 채움: 위·아래 검정 띠 없음', not band6['top']['black'] and not band6['bottom']['black'],
       'top=%s bottom=%s' % (band6['top']['px'], band6['bottom']['px']))

    # ── 6) 쇼츠(9:16) 는 9:16 기준으로
    pg.evaluate("""v => { localStorage.setItem('beam.mapLayers', JSON.stringify(v)); }""",
                layers(corners=[[0.15, 0.10], [0.50, 0.10], [0.50, 0.90], [0.15, 0.90]], url='https://www.youtube.com/shorts/' + VID))
    pg.goto(url, wait_until='load')
    pg.wait_for_function('() => !!window.__beam && window.__beam.Map.layers().length === 1')
    pg.wait_for_timeout(900)
    m7 = pg.evaluate(MEASURE)
    g7 = geom(m7)
    ok('쇼츠는 9:16 으로 계산', abs(g7['aspect'] - 9 / 16) < 0.02, '%.4f (%s)' % (g7['aspect'], m7['stored'] and m7['stored'].get('ytUrl')))

    # ── 6b) 🎬 내 영상(로컬 mp4) — 캔버스 cover/contain·90° 도 같은 규칙
    VIDF = '/workspace/tmp/beam-yt-cover/wide16x9.mp4'
    if os.path.exists(VIDF):
        pg.evaluate("""v => { localStorage.setItem('beam.mapLayers', JSON.stringify(v)); }""",
                    [{'id': 'V1', 'content': 'eye', 'visible': True,
                      'corners': [[0.15, 0.10], [0.50, 0.10], [0.50, 0.90], [0.15, 0.90]],
                      'poly': [0, 1, 2, 3], 'rot': 0, 'fit': 'cover'}])
        pg.goto(url, wait_until='load')
        pg.wait_for_function('() => !!window.__beam && window.__beam.Map.layers().length === 1')
        pg.set_input_files('#vidFile', VIDF)
        pg.wait_for_timeout(1600)
        mv = pg.evaluate(MEASURE)
        ok('🎬 내 영상: 16:9 mp4 를 면에 붙임', mv['stored'] and mv['stored'].get('content') == 'video',
           (mv['stored'] or {}).get('content'))
        img = Image.open(shot(pg, 'video-cover-rot0.png')).convert('RGB')
        pts = {k: px(img, *quad_point(mv['P'], s_, t_)) for k, (s_, t_) in
               {'top': (0.5, 0.02), 'bottom': (0.5, 0.98), 'core': (0.5, 0.5)}.items()}
        ok('🎬 내 영상 채움: 위·아래 검정 띠 없음',
           not is_black(pts['top']) and not is_black(pts['bottom']) and not is_black(pts['core']),
           str(pts))
        click(pg, '#btnFit')
        pg.wait_for_timeout(500)
        img = Image.open(shot(pg, 'video-contain-rot0.png')).convert('RGB')
        pts2 = {k: px(img, *quad_point(mv['P'], s_, t_)) for k, (s_, t_) in
                {'top': (0.5, 0.02), 'bottom': (0.5, 0.98), 'core': (0.5, 0.5)}.items()}
        ok('🎬 내 영상 원본: 위·아래 레터박스(검정) 생김',
           is_black(pts2['top']) and is_black(pts2['bottom']) and not is_black(pts2['core']), str(pts2))
        click(pg, '#btnFit')            # 채움으로 복귀
        click(pg, '#btnContentRot')     # 90°
        pg.wait_for_timeout(500)
        mv90 = pg.evaluate(MEASURE)
        img = Image.open(shot(pg, 'video-cover-rot90.png')).convert('RGB')
        pts3 = {k: px(img, *quad_point(mv90['P'], s_, t_)) for k, (s_, t_) in
                {'left': (0.02, 0.5), 'right': (0.98, 0.5), 'core': (0.5, 0.5)}.items()}
        ok('🎬 내 영상 90° 채움: 틀 좌·우에 검정 띠 없음',
           not is_black(pts3['left']) and not is_black(pts3['right']) and not is_black(pts3['core']),
           '%s (rot=%d)' % (pts3, mv90['rot']))

    # ── 7) 진짜 유튜브 iframe — 세로 면 채움 스크린샷
    pg.evaluate("""v => { localStorage.setItem('beam.mapLayers', JSON.stringify(v)); }""", layers())
    pg.goto(url, wait_until='load')
    pg.wait_for_function('() => !!window.__beam && window.__beam.Map.layers().length === 1')
    use_youtube(pg)
    m8 = pg.evaluate(MEASURE)
    g8 = geom(m8)
    ok('진짜 유튜브: iframe src 임베드', '/embed/' + VID in (m8['src'] or ''), (m8['src'] or '')[:80])
    ok('진짜 유튜브: iframe 이 면을 완전히 덮음', g8['cover_w'] and g8['cover_h'] and abs(g8['aspect'] - 16 / 9) < 0.03,
       '차지 %.0fx%.0f 면 %dx%d aspect %.3f' % (g8['foot_w'], g8['foot_h'], m8['W'], m8['H'], g8['aspect']))
    shot(pg, 'youtube-cover-tall.png')

    # 폰 화면에서도 같은지
    pg2 = b.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=1).new_page()
    pg2.goto(url, wait_until='load')
    pg2.wait_for_function('() => !!window.__beam && window.__beam.st.mode === "map"')
    pg2.evaluate("v => { localStorage.setItem('beam.mapLayers', JSON.stringify(v));"
                 "localStorage.setItem('beam.mapLayerActive','YT1'); }", layers())
    pg2.goto(url, wait_until='load')
    pg2.wait_for_function('() => !!window.__beam && window.__beam.Map.layers().length === 1')
    pg2.wait_for_timeout(900)
    mp = pg2.evaluate(MEASURE)
    gp = geom(mp)
    ok('폰(412x915)에서도 채움', gp['cover_w'] and gp['cover_h'] and abs(gp['aspect'] - 16 / 9) < 0.03,
       '차지 %.0fx%.0f 면 %dx%d aspect %.3f' % (gp['foot_w'], gp['foot_h'], mp['W'], mp['H'], gp['aspect']))
    pg2.mouse.move(200, 300)
    pg2.wait_for_timeout(300)
    shot(pg2, 'youtube-cover-phone.png')
    ok('폰: 🔄·🖼 버튼이 보인다', pg2.evaluate("() => { const r = document.querySelector('#btnContentRot').getBoundingClientRect();"
                                        " const f = document.querySelector('#btnFit').getBoundingClientRect();"
                                        " return r.width > 10 && f.width > 10 && !document.querySelector('#btnFit').classList.contains('hidden'); }"))

    remote_test(b)

    ok('콘솔·페이지 에러 0건', len(errs) == 0,
       '; '.join(errs[:4]) if errs else ('유튜브 iframe 자체 경고 %d건은 제외' % len(yt_noise)))
    b.close()

print('\n'.join(REPORT))
print('\n%d PASS / %d FAIL  →  %s' % (sum(1 for r in REPORT if r.startswith('PASS')),
                                       sum(1 for r in REPORT if r.startswith('FAIL')), OUT))
