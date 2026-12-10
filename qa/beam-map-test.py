# 빔 매핑 — 유튜브 링크 모달 + 내 영상(로컬 동영상) 매핑 검증
#  · 모달이 폰/태블릿에서 뜨는지, 적용하면 iframe src 가 바뀌는지
#  · 동영상 파일을 고르면 반복 재생되는지, 점을 당기면 삼각 메시로 늘어나는지
#  · 폰 리모컨(?remote=1)에서 보낸 유튜브 주소가 빔 화면에 즉시 반영되는지
# Run: python3 qa/beam-map-test.py [base_url]
import os, sys, json, threading, functools, time, urllib.request
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
os.environ.setdefault('LD_LIBRARY_PATH_EXTRA', '/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu')
if os.path.isdir(os.environ['LD_LIBRARY_PATH_EXTRA']):
    os.environ['LD_LIBRARY_PATH'] = os.environ['LD_LIBRARY_PATH_EXTRA'] + ':' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8793
srv = ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(SimpleHTTPRequestHandler, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:%d' % PORT
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/drafts/beam-map-2026-12-11'
WEBM = '/workspace/tmp/beam-video-test/reels.webm'
MP4 = '/workspace/tmp/beam-video-test/clip.mp4'
os.makedirs(OUT, exist_ok=True)
CHROME = os.environ.get('CHROME_PATH', '/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome')
# 배포 페이지를 상대로 돌릴 때는 남의 방을 건드리지 않게 전용 방을 쓴다
ROOM = os.environ.get('QA_ROOM', '')

REPORT = []
def ok(name, good, detail=''):
    REPORT.append(('PASS' if good else 'FAIL') + ' | ' + name + (('  — ' + str(detail)) if detail else ''))
    print(REPORT[-1])

PROBE = '''(arg) => {
  const L = document.querySelector('#mapLayers .maplayer.is-active') || document.querySelector('#mapLayers .maplayer');
  const cv = L.querySelector('.maplayer__cv');
  const g = cv.getContext('2d');
  const sx = cv.width / (cv.clientWidth || cv.width);
  const sy = cv.height / (cv.clientHeight || cv.height);
  const at = (x, y) => {
    const d = g.getImageData(Math.max(0, Math.min(cv.width - 1, Math.round(x * sx))),
                             Math.max(0, Math.min(cv.height - 1, Math.round(y * sy))), 1, 1).data;
    return [d[0], d[1], d[2], d[3]];
  };
  const w = cv.clientWidth, h = cv.clientHeight;
  /* 영상이 실제로 움직이는지 — 격자 49점의 픽셀 지문 */
  let sum = 0, opaque = 0;
  for (let iy = 1; iy <= 7; iy++) for (let ix = 1; ix <= 7; ix++) {
    const p = at(w * ix / 8, h * iy / 8);
    sum = (sum * 31 + p[0] * 7 + p[1] * 3 + p[2] + p[3]) % 1000000007;
    if (p[3] > 0) opaque++;
  }
  return {
    w: w, h: h, sum: sum, opaque: opaque,
    transform: L.style.transform,
    clip: L.style.clipPath,
    center: at(w * 0.5, h * 0.5),
    far: at(w * 0.985, h * 0.015),
    right: at(w * 0.5, h * 0.5),
    left: at(w * 0.03, h * 0.5)
  };
}'''

STATE = '''() => {
  const M = window.__beam.Map;
  const v = document.querySelector('.maplayer__vid');
  return {
    content: M.content(),
    ytId: M.ytId(),
    ytUrl: M.ytUrl(),
    hasVideo: M.hasVideo(),
    vidName: M.vidName(),
    layerPts: M.summary()[0].pts,
    iframe: (function () {
      const f = document.querySelector('#mapLayers .maplayer__ytf');
      return f ? { src: f.getAttribute('src') || '', dataId: f.getAttribute('data-id') || '',
                   shown: f.parentNode.classList.contains('on') } : null;
    })(),
    vid: v ? { paused: v.paused, t: v.currentTime, loop: v.loop, muted: v.muted,
               playsInline: v.playsInline, w: v.videoWidth, h: v.videoHeight,
               err: v.error ? v.error.code : 0 } : null,
    errors: window.__beam.errors.slice()
  };
}'''

def reveal(pg):
    """툴바는 3.2초 뒤 숨는다 — 클릭 전에 움직여서 다시 띄운다"""
    pg.mouse.move(200, 200)
    pg.mouse.move(210, 210)

def run_view(br, w, h, tag):
    errs, net = [], []
    ctx = br.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1, has_touch=True)
    pg = ctx.new_page()
    pg.on('console', lambda m: errs.append('[%s] %s' % (tag, m.text)) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('[%s] pageerror: %s' % (tag, e)))
    pg.on('response', lambda r: net.append('%d %s' % (r.status, r.url)) if r.status >= 400 else None)
    pg.goto(BASE + '/beam/?mode=map' + (('&room=' + ROOM) if ROOM else ''), wait_until='load')
    pg.wait_for_function('() => !!window.__beam && window.__beam.st.mode === "map"')

    reveal(pg)
    # 0) 툴바에 🎬 내 영상 버튼이 있는가
    btn = pg.query_selector('#mapTools [data-mapc="video"]')
    ok('[%s] 🎬 내 영상 버튼 존재' % tag, btn is not None and btn.is_visible(),
       btn.inner_text() if btn else 'none')

    # 1) 🔗 → 모달
    pg.click('#btnYtLink')
    pg.wait_for_timeout(260)
    m = pg.evaluate('''() => {
      const m = document.querySelector('#ytModal');
      const c = m.querySelector('.modal__card').getBoundingClientRect();
      return {open: !m.classList.contains('hidden'),
              cx: c.left + c.width / 2, cy: c.top + c.height / 2,
              vw: innerWidth, vh: innerHeight,
              focus: (document.activeElement || {}).id || '',
              note: m.querySelector('.modal__note').innerText};
    }''')
    dx, dy = abs(m['cx'] - m['vw'] / 2), abs(m['cy'] - m['vh'] / 2)
    ok('[%s] 🔗 모달이 화면 중앙에 뜸' % tag, m['open'] and dx < w * 0.06 and dy < h * 0.08,
       'open=%s dx=%.1f dy=%.1f' % (m['open'], dx, dy))
    ok('[%s] 모달에 URL 입력창 포커스' % tag, m['focus'] == 'ytModalInput', m['focus'])
    ok('[%s] 임베드 안내 1줄 있음' % tag, '허용된 영상만' in m['note'], m['note'][:40])
    pg.screenshot(path='%s/%s-01-modal.png' % (OUT, tag))

    # 2) 주소 입력 → 적용 → iframe src 교체
    pg.fill('#ytModalInput', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    pg.click('#ytModalOk')
    pg.wait_for_timeout(400)
    s = pg.evaluate(STATE)
    ok('[%s] 적용 후 ytId 인식' % tag, s['ytId'] == 'dQw4w9WgXcQ', s['ytId'])
    ok('[%s] iframe src 교체' % tag,
       bool(s['iframe']) and 'dQw4w9WgXcQ' in s['iframe']['src'] and s['iframe']['dataId'] == 'dQw4w9WgXcQ',
       (s['iframe'] or {}).get('src', '')[:70])
    ok('[%s] 모달 닫힘' % tag,
       pg.evaluate('() => document.querySelector("#ytModal").classList.contains("hidden")'))

    # 3) 이미 유튜브인데 📺 다시 탭 → 모달이 또 떠야 한다
    reveal(pg)
    pg.click('#mapTools [data-mapc="yt"]')
    pg.wait_for_timeout(200)
    again = pg.evaluate('''() => ({open: !document.querySelector('#ytModal').classList.contains('hidden'),
                                   val: document.querySelector('#ytModalInput').value})''')
    ok('[%s] 이미 유튜브일 때 📺 재탭 → 모달' % tag, again['open'], again)
    ok('[%s] 기존 주소가 미리 채워짐' % tag, 'dQw4w9WgXcQ' in again['val'], again['val'])
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(160)
    ok('[%s] Esc 로 닫힘' % tag,
       pg.evaluate('() => document.querySelector("#ytModal").classList.contains("hidden")'))

    # 4) 취소 버튼
    reveal(pg)
    pg.click('#btnYtLink')
    pg.wait_for_timeout(160)
    pg.click('#ytModalCancel')
    pg.wait_for_timeout(160)
    ok('[%s] 취소 버튼으로 닫힘' % tag,
       pg.evaluate('() => document.querySelector("#ytModal").classList.contains("hidden")'))

    # 4-1) 다른 주소로 바꾸면 iframe src 도 바뀀다
    reveal(pg)
    pg.click('#btnYtLink')
    pg.wait_for_timeout(160)
    pg.fill('#ytModalInput', 'https://youtu.be/9bZkp7q19f0')
    pg.keyboard.press('Enter')          # 입력창에서 Enter = 적용
    pg.wait_for_timeout(400)
    s = pg.evaluate(STATE)
    ok('[%s] 새 주소로 교체(Enter 로 적용)' % tag,
       s['ytId'] == '9bZkp7q19f0' and s['iframe'] and '9bZkp7q19f0' in s['iframe']['src'], s['ytId'])

    # 4-2) 유튜브 아닌 주소는 모달 안에서 안내
    reveal(pg)
    pg.click('#btnYtLink')
    pg.wait_for_timeout(160)
    pg.fill('#ytModalInput', 'https://example.com/hello')
    pg.click('#ytModalOk')
    pg.wait_for_timeout(220)
    er = pg.evaluate('''() => ({open: !document.querySelector('#ytModal').classList.contains('hidden'),
                               err: !document.querySelector('#ytModalErr').classList.contains('hidden'),
                               id: window.__beam.Map.ytId()})''')
    ok('[%s] 유튜브 아닌 주소 → 모달 유지 + 안내' % tag,
       er['open'] and er['err'] and er['id'] == '9bZkp7q19f0', er)
    pg.click('#ytModalCancel')
    pg.wait_for_timeout(160)
    pg.screenshot(path='%s/%s-02-yt.png' % (OUT, tag))

    # 5) 🎬 내 영상 → 파일 선택창 → webm 업로드
    reveal(pg)
    with pg.expect_file_chooser() as fc:
        pg.click('#mapTools [data-mapc="video"]')
    chooser = fc.value
    multiple = chooser.is_multiple()
    ok('[%s] 🎬 누르면 파일 선택창' % tag, chooser is not None and not multiple)
    chooser.set_files(WEBM)
    pg.wait_for_timeout(1200)
    s = pg.evaluate(STATE)
    ok('[%s] content=video' % tag, s['content'] == 'video', s['content'])
    ok('[%s] <video> loop·muted·playsinline' % tag,
       bool(s['vid']) and s['vid']['loop'] and s['vid']['muted'] and s['vid']['playsInline'], s['vid'])
    ok('[%s] 자동 재생 중' % tag,
       bool(s['vid']) and not s['vid']['paused'] and s['vid']['t'] > 0.15, s['vid'])
    ok('[%s] 파일 이름 표시' % tag, s['vidName'] == 'reels.webm', s['vidName'])
    a = pg.evaluate(PROBE)
    pg.wait_for_timeout(700)
    b = pg.evaluate(PROBE)
    ok('[%s] 캔버스에 영상이 움직이며 그려짐' % tag,
       a['sum'] != b['sum'] and a['opaque'] >= 40, 'sum %s -> %s, opaque %d/49' % (a['sum'], b['sum'], a['opaque']))
    pg.screenshot(path='%s/%s-03-video.png' % (OUT, tag))

    # 6) 점 추가 + 바깥으로 당기기 → 삼각 메시 워프
    pg.evaluate('() => window.__beam.Map.cmd({action:"addPt"})')
    pg.wait_for_timeout(200)
    s = pg.evaluate(STATE)
    ok('[%s] ＋점 후 꼭짓점 5개' % tag, s['layerPts'] == 5, s['layerPts'])
    # addPoint 는 가장 긴 변의 중점에 점을 놓는다 (동점이면 먼저 오는 변 = 위/아래 우선)
    if 0.80 * w >= 0.70 * h:
        px, py = w * 0.50, h * 0.15      # 위 변 중점 → 위로 당긴다
        dx, dy = 0, -min(h * 0.12, 90)
    else:
        px, py = w * 0.90, h * 0.50      # 오른쪽 변 중점 → 오른쪽으로 당긴다
        dx, dy = min(w * 0.16, 130), 0
    hit = pg.evaluate('([x, y]) => { const e = document.elementFromPoint(x, y); return e ? (e.id || e.tagName + "." + e.className) : "none"; }', [px, py])
    print('   [%s] drag start(%d,%d) 위의 요소: %s' % (tag, px, py, hit))
    before = pg.evaluate(PROBE)
    pg.mouse.move(px, py)
    pg.mouse.down()
    pg.mouse.move(px + dx, py + dy, steps=14)
    pg.mouse.up()
    pg.wait_for_timeout(500)
    after = pg.evaluate(PROBE)
    ok('[%s] 점을 당기면 메시 모드(요소 변환 none)' % tag, after['transform'] == 'none', after['transform'])
    ok('[%s] 사각형 밖 픽셀이 지워짐(다각형 클립)' % tag,
       before['far'][3] > 0 and after['far'][3] == 0, '%s -> %s' % (before['far'], after['far']))
    ok('[%s] 당긴 쪽으로 영상이 늘어남' % tag, after['right'][3] > 0 and after['sum'] != 0, after['right'])
    pg.screenshot(path='%s/%s-04-warp.png' % (OUT, tag))

    # 7) 소리 토글
    reveal(pg)
    snd = pg.query_selector('#btnVidSound')
    ok('[%s] 영상일 때 소리 버튼 보임' % tag, snd is not None and snd.is_visible())
    pg.click('#btnVidSound')
    pg.wait_for_timeout(220)
    s = pg.evaluate(STATE)
    ok('[%s] 소리 켜짐' % tag, s['vid'] and s['vid']['muted'] is False, s['vid'])
    reveal(pg)
    pg.click('#btnVidSound')
    pg.wait_for_timeout(220)
    s = pg.evaluate(STATE)
    ok('[%s] 소리 다시 꺼짐' % tag, s['vid'] and s['vid']['muted'] is True)

    # 8) 다른 영상 다시 고르기 (mp4)
    reveal(pg)
    with pg.expect_file_chooser() as fc2:
        pg.click('#mapTools [data-mapc="video"]')
    fc2.value.set_files(MP4)
    pg.wait_for_timeout(900)
    s = pg.evaluate(STATE)
    ok('[%s] 두 번째 파일로 교체' % tag, s['vidName'] == 'clip.mp4' and s['content'] == 'video', s['vidName'])
    print('   [%s] mp4 decode: %s' % (tag, s['vid']))

    # 9) 모드 나갔다 오면 영상은 멈춘다
    pg.evaluate('() => window.__beam.setMode("tree", true)')
    pg.wait_for_timeout(400)
    s = pg.evaluate(STATE)
    ok('[%s] 매핑 아닐 때 영상 정지' % tag, s['vid'] and s['vid']['paused'] is True, s['vid'])
    pg.evaluate('() => window.__beam.setMode("map", true)')
    pg.wait_for_timeout(500)
    s = pg.evaluate(STATE)
    ok('[%s] 매핑 돌아오면 다시 재생' % tag, s['vid'] and s['vid']['paused'] is False)

    ok('[%s] 자체 에러 0건' % tag, len(s['errors']) == 0, s['errors'][:3])

    # 10) 새로 고침 — 파일은 저장되지 않으니 자리 안내만 남고 에러는 없어야
    pg.reload(wait_until='load')
    pg.wait_for_function('() => !!window.__beam && window.__beam.st.mode === "map"')
    pg.wait_for_timeout(700)
    s2 = pg.evaluate(STATE)
    p2 = pg.evaluate(PROBE)
    ok('[%s] 새로 고침 뒤 영상 면은 자리 안내로 살아 있음' % tag,
       s2['content'] == 'video' and s2['vid'] is None and p2['opaque'] >= 25 and len(s2['errors']) == 0,
       'content=%s vid=%s opaque=%d/49 errors=%s' % (s2['content'], s2['vid'], p2['opaque'], s2['errors'][:2]))
    pg.screenshot(path='%s/%s-05-reload.png' % (OUT, tag))
    if errs:
        print('   [%s] 콘솔 error:' % tag)
        for e in errs[:8]:
            print('     ', e[:180])
    if net:
        print('   [%s] HTTP>=400:' % tag, net[:5])
    ctx.close()
    return errs, net


def remote_test(br):
    """폰 리모컨에서 보낸 유튜브 주소가 빔 화면에 즉시 반영되는지 (전용 방 사용)"""
    room = 'qa-map-%d' % (int(time.time()) % 100000)
    ctx = br.new_context(viewport={'width': 1024, 'height': 768})
    beam = ctx.new_page()
    beam.goto('%s/beam/?mode=map&room=%s' % (BASE, room), wait_until='load')
    beam.wait_for_function('() => !!window.__beam')
    beam.wait_for_timeout(1500)

    ctx2 = br.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
    phone = ctx2.new_page()
    phone.goto('%s/beam/?remote=1&room=%s' % (BASE, room), wait_until='load')
    phone.wait_for_timeout(1800)
    phone.evaluate('() => document.querySelector("#remote").classList.add("on")')
    src = '#ytUrl'
    phone.fill(src, 'https://youtu.be/9bZkp7q19f0')
    phone.click('#rmYtGo')
    got = None
    for _ in range(24):
        beam.wait_for_timeout(250)
        got = beam.evaluate('() => ({id: window.__beam.Map.ytId(), content: window.__beam.Map.content(),' 
                            ' src: (document.querySelector(".maplayer__ytf") || {}).src || ""})')
        if got['id'] == '9bZkp7q19f0':
            break
    ok('[remote] 폰에서 보낸 유튜브 주소가 빔에 반영', got and got['id'] == '9bZkp7q19f0', got)
    ok('[remote] 빔 면이 유튜브로 바뀜', got and got['content'] == 'yt', got)
    ok('[remote] iframe src 반영', got and '9bZkp7q19f0' in got['src'], (got or {}).get('src', '')[:60])


with sync_playwright() as p:
    br = p.chromium.launch(executable_path=CHROME,
                           args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required',
                                 '--allow-file-access-from-files'])
    all_err, all_net = [], []
    for (w, h, tag) in [(390, 844, 'phone'), (1024, 768, 'tablet'), (1280, 800, 'desktop')]:
        e, n = run_view(br, w, h, tag)
        all_err += e
        all_net += n
    remote_test(br)
    br.close()

print('\n===== REPORT =====')
for r in REPORT:
    print(r)
print('\n콘솔 error %d건 / HTTP>=400 %d건' % (len(all_err), len(all_net)))
for e in all_err[:12]:
    print('  ', e[:200])
for n in all_net[:8]:
    print('  net', n[:160])
print('Fails:', sum(1 for r in REPORT if r.startswith('FAIL')))
