# 따라쓰기 펜 점검: 일부러 잘못 그은 뒤에도 펜이 계속 먹히고, 잘못 쓴 획이 남지 않는지 확인한다.
# Run: python3 qa/pen-test.py
import os, threading, functools, sys, json
os.environ.setdefault('LD_LIBRARY_PATH_EXTRA', '/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu')
if os.path.isdir(os.environ['LD_LIBRARY_PATH_EXTRA']):
    os.environ['LD_LIBRARY_PATH'] = os.environ['LD_LIBRARY_PATH_EXTRA'] + ':' + os.environ.get('LD_LIBRARY_PATH', '')
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

ROOT = os.environ.get('KROOT') or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
srv = ThreadingHTTPServer(('127.0.0.1', int(os.environ.get('KPORT', '8768'))), functools.partial(SimpleHTTPRequestHandler, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
B = 'http://127.0.0.1:%s' % os.environ.get('KPORT', '8768')
CHROME = os.environ.get('CHROME_PATH', '/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome')
OUT = os.environ.get('KOUT') or os.path.join(ROOT, 'qa/shots/audit')
os.makedirs(OUT, exist_ok=True)
log = []


def note(t):
    print(t)
    log.append(t)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    pg = b.new_page(viewport={'width': 1024, 'height': 768})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'favicon' not in m.text else None)
    pg.goto(B + '/games/hangul/?test', wait_until='load')
    pg.wait_for_timeout(800)

    # ㅛ (모음 요) 로 바로 가기
    idx = pg.evaluate("() => window.__kk.items.findIndex(i => i.t === '\u315b')")
    note('ㅛ item index: %s' % idx)
    # 모음 숲 탭을 열고 ㅛ 노드를 누른다
    pg.evaluate("() => { document.getElementById('startCover').hidden = false; }")
    pg.click('#chapters button:nth-child(2)')
    pg.wait_for_timeout(400)
    pg.click('button.node[data-i="%d"]' % idx)
    pg.wait_for_timeout(600)
    pic = pg.evaluate("() => { const pe = document.querySelector('#pic .pe'); const pw = document.querySelector('#pic .pw'); return {emoji: pe ? pe.textContent : null, word: pw ? pw.textContent : null}; }")
    note('ㅛ 화면 그림: %s' % json.dumps(pic, ensure_ascii=False))
    pg.screenshot(path=os.path.join(OUT, 'hangul-ㅛ.png'))

    pg.evaluate("() => window.__kk.skipDemo()")
    pg.wait_for_timeout(300)

    def geom():
        return pg.evaluate("""() => {
          const cv = document.getElementById('cv'); const r = cv.getBoundingClientRect();
          const c = window.__kk.cur;
          return { box: {x: r.left, y: r.top}, s: c.s, p: c.p, n: c.strokes.length, phase: c.phase,
                   pts: c.s < c.strokes.length ? c.strokes[c.s].pts : [], len: c.s < c.strokes.length ? c.strokes[c.s].len : 0 };
        }""")

    def draw_wrong_then_right():
        """획이 잘못됐을 때: 손을 떼지 않고 크게 벗어났다가 초록 점으로 돌아와 이어 그리기"""
        g = geom()
        if not g['pts']:
            return 'no-stroke'
        box = g['box']
        start = g['pts'][0]
        far = (start[0] + 240, start[1] + 190)
        # 시작점에서 잘못된 방향으로 크게 긋는다
        pg.mouse.move(box['x'] + start[0], box['y'] + start[1])
        pg.mouse.down()
        for k in range(1, 9):
            pg.mouse.move(box['x'] + start[0] + (far[0] - start[0]) * k / 8, box['y'] + start[1] + (far[1] - start[1]) * k / 8, steps=2)
            pg.wait_for_timeout(16)
        after_stray = geom()
        # 손을 떼지 않은 채 가이드 위로 돌아와 정상적으로 획을 긋는다
        pg.mouse.move(box['x'] + start[0], box['y'] + start[1], steps=6)
        pg.wait_for_timeout(60)
        pts = after_stray['pts']
        for pt in pts:
            pg.mouse.move(box['x'] + pt[0], box['y'] + pt[1], steps=3)
        pg.wait_for_timeout(120)
        res = {'strayS': after_stray['s'], 'strayP': round(after_stray['p']), 'afterS': geom()['s'], 'afterP': round(geom()['p']), 'len': round(after_stray['len'])}
        pg.mouse.up()
        pg.wait_for_timeout(150)
        return res

    # 1) 손 떼지 않고 잘못 그었다가 바로 이어 그리기 (예전에는 여기서 펜이 죽었다)
    r1 = draw_wrong_then_right()
    note('1) 떼지 않고 잘못→정상: %s' % json.dumps(r1, ensure_ascii=False))

    # 2) 잘못 긋고 손을 뗀 뒤, 곧바로 다시 올바르게 긋기 × 3
    for trial in range(3):
        g = geom()
        if not g['pts']:
            break
        box = g['box']
        # 엉뚱한 곳에서 시작해 마구 긋고 손을 뗀다
        bx, by = box['x'] + g['pts'][0][0] + 120, box['y'] + g['pts'][0][1] + 120
        pg.mouse.move(bx, by)
        pg.mouse.down()
        for k in range(1, 7):
            pg.mouse.move(bx + k * 14, by - k * 11, steps=2)
            pg.wait_for_timeout(12)
        pg.mouse.up()
        pg.wait_for_timeout(120)
        # 이어서 올바른 획
        g = geom()
        box = g['box']
        pg.mouse.move(box['x'] + g['pts'][0][0], box['y'] + g['pts'][0][1])
        pg.mouse.down()
        for pt in g['pts']:
            pg.mouse.move(box['x'] + pt[0], box['y'] + pt[1], steps=3)
        pg.mouse.up()
        pg.wait_for_timeout(120)
        note('2-%d) 잘못 긋고 떼기→정상 획: s=%s/%s' % (trial + 1, geom()['s'], geom()['n']))

    # 3) 남은 획을 모두 정상적으로 그어 완성되는지
    for _ in range(24):
        g = geom()
        if g['phase'] in ('done',) or not g['pts']:
            break
        box = g['box']
        pg.mouse.move(box['x'] + g['pts'][0][0], box['y'] + g['pts'][0][1])
        pg.mouse.down()
        for pt in g['pts']:
            pg.mouse.move(box['x'] + pt[0], box['y'] + pt[1], steps=3)
        pg.mouse.up()
        pg.wait_for_timeout(220)
    g = geom()
    note('3) 완성 단계: phase=%s s=%s/%s' % (g['phase'], g['s'], g['n']))
    pg.wait_for_timeout(900)
    done = pg.evaluate("() => ({done: !!window.__kk.cur.done, phase: window.__kk.phase})")
    note('   cur.done=%s phase=%s' % (done['done'], done['phase']))
    pg.screenshot(path=os.path.join(OUT, 'hangul-ㅛ-done.png'))

    # 4) 잘못 그은 자국이 화면에 남아 있지 않은지 (캔버스에 빨간 크레파스 픽셀이 없는지)
    red = pg.evaluate("""() => {
      const cv = document.getElementById('cv'); const ctx = cv.getContext('2d');
      const d = ctx.getImageData(0, 0, cv.width, cv.height).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i+1], bb = d[i+2];
        if (r > 180 && g < 110 && bb < 90) n++; }
      return n;
    }""")
    note('4) 화면에 남은 빨간 획 픽셀: %d' % red)
    note('콘솔 오류: %s' % (errs[:5] if errs else '없음'))
    b.close()
srv.shutdown()
print('\n'.join(log))
