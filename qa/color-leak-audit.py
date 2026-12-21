#!/usr/bin/env python3
"""색칠놀이(games/color) 도안 누수(마감) 전수 점검 스크립트.

색칠 엔진(games/color/index.html)의 '한 번에 칠하기'(buildLabels / bucketAt)와 똑같은 기준으로
각 도안의 칸(라벨)을 나눈 뒤, 잉크 선의 끊긴 끝(스켈레톤 끝점) 주변을 작은 먹 점으로 막아 보아
'원래 나뉘어 있어야 할 칸'이 좁은 틈으로 이어져 있는 곳(누수)을 찾는다.

    python3 qa/color-leak-audit.py            # 전수 점검
    python3 qa/color-leak-audit.py --json     # 기계용 결과

판정: 먹 점(r = 틈/2+2)을 찍었을 때 한 칸이 둘로 갈라지고, 작은 쪽이 250px 이상이면 '누수 후보'.
      아래 INTENTIONAL 에 들어 있는 곳(그림체상 원래 열려 있는 선 끝)은 제외한다.
      남은 후보가 0이면 PASS.
"""
import os, re, sys, json, glob
import numpy as np
from PIL import Image
from scipy import ndimage
from collections import deque, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TPL = os.path.join(ROOT, 'games', 'color', 'templates')
CROSS = ndimage.generate_binary_structure(2, 1)
MIN_SIDE = 250          # 이보다 작은 조각은 무시
MAX_GAP = 34            # 선 끝에서 다른 선까지 찾아보는 최대 거리(px)

# 그림체상 일부러 열어 둔 선 끝(검수 후 제외): (도안 id, x±10, y±10)
INTENTIONAL = [
    ('gogo-tomo', 507, 201), ('gogo-tomo', 399, 685), ('gogo-tomo', 149, 693),
    ('gogo-biki', 504, 793), ('sw-jerome', 173, 627), ('sw-jerome', 605, 732),
    ('sw-jerome', 344, 940), ('mf-sammy', 588, 914), ('mf-chen', 444, 355),
    ('mf-stego', 550, 555), ('mf-stego', 344, 562), ('mf-chen', 435, 377),
]

def load_alpha(path):
    im = Image.open(path)
    if im.mode != 'RGBA': im = im.convert('RGBA')
    a = np.array(im).astype(np.int32)
    l = a[:, :, 0]; al = 255 - l
    return np.where(al > 12, al, 0).astype(np.uint8)

def label_map(alpha):
    H, W = alpha.shape
    bar = alpha > 45
    wall = bar.copy()
    wall[1:, :] |= bar[:-1, :]; wall[:-1, :] |= bar[1:, :]; wall[:, 1:] |= bar[:, :-1]; wall[:, :-1] |= bar[:, 1:]
    lab, n = ndimage.label(~wall, structure=CROSS)
    lab = lab.astype(np.int32) - 1; lab[wall] = -2
    return lab, n, bar

def thin(img):
    I = img.copy().astype(np.uint8); changed = True
    while changed:
        changed = False
        for step in (0, 1):
            P = np.pad(I, 1)
            p2, p3, p4, p5 = P[0:-2,1:-1], P[0:-2,2:], P[1:-1,2:], P[2:,2:]
            p6, p7, p8, p9 = P[2:,1:-1], P[2:,0:-2], P[1:-1,0:-2], P[0:-2,0:-2]
            B = p2+p3+p4+p5+p6+p7+p8+p9
            seq = [p2,p3,p4,p5,p6,p7,p8,p9,p2]
            A = np.zeros(I.shape, np.uint8)
            for a in range(8): A += ((seq[a]==0) & (seq[a+1]==1)).astype(np.uint8)
            if step == 0: c1 = (p2*p4*p6)==0; c2 = (p4*p6*p8)==0
            else: c1 = (p2*p4*p8)==0; c2 = (p2*p6*p8)==0
            m = (I==1) & (B>=2) & (B<=6) & (A==1) & c1 & c2
            if m.any(): I[m] = 0; changed = True
    return I.astype(bool)

def endpoints(sk):
    P = np.pad(sk.astype(np.uint8), 1)
    nb = P[0:-2,0:-2]+P[0:-2,1:-1]+P[0:-2,2:]+P[1:-1,0:-2]+P[1:-1,2:]+P[2:,0:-2]+P[2:,1:-1]+P[2:,2:]
    return sk & (nb == 1)

def own_ink(bar, e, depth=45):
    H, W = bar.shape; seen = {e}; q = deque([(e[0], e[1], 0)])
    while q:
        y, x, d = q.popleft()
        if d >= depth: continue
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0: continue
                yy, xx = y+dy, x+dx
                if 0 <= yy < H and 0 <= xx < W and bar[yy, xx] and (yy, xx) not in seen:
                    seen.add((yy, xx)); q.append((yy, xx, d+1))
    return seen

def plug_labels(bar, p, r):
    H, W = bar.shape; b2 = bar.copy(); y, x = p; rr = max(1, min(r, 14))
    yy, xx = np.ogrid[-rr:rr+1, -rr:rr+1]; dd = xx*xx+yy*yy <= rr*rr
    y0, y1 = max(0, y-rr), min(H, y+rr+1); x0, x1 = max(0, x-rr), min(W, x+rr+1)
    b2[y0:y1, x0:x1] |= dd[(y0-(y-rr)):(y1-(y-rr)), (x0-(x-rr)):(x1-(x-rr))]
    wall = b2.copy()
    wall[1:, :] |= b2[:-1, :]; wall[:-1, :] |= b2[1:, :]; wall[:, 1:] |= b2[:, :-1]; wall[:, :-1] |= b2[:, 1:]
    lab, n = ndimage.label(~wall, structure=CROSS)
    return lab.astype(np.int32) - 1

def split_check(lab0, lab1, minpart=90):
    both = (lab0 >= 0) & (lab1 >= 0)
    l0 = lab0[both]; l1 = lab1[both]; n1 = int(l1.max()) + 1
    comb = l0.astype(np.int64) * (n1 + 1) + l1
    u, cnt = np.unique(comb, return_counts=True)
    d = defaultdict(list)
    for uu, cc in zip(u, cnt):
        if cc >= minpart: d[int(uu // (n1 + 1))].append(int(cc))
    return {k: sorted(v, reverse=True) for k, v in d.items() if len(v) >= 2}

def audit_template(tid, fn):
    alpha = load_alpha(os.path.join(TPL, fn))
    lab0, n0, bar = label_map(alpha)
    H, W = alpha.shape
    sizes = np.bincount(lab0[lab0 >= 0], minlength=n0); outl = int(sizes.argmax())
    sk = thin(bar); eys, exs = np.where(endpoints(sk))
    hits = []
    for ey, ex in zip(eys, exs):
        own = own_ink(bar, (ey, ex))
        y0, y1 = max(0, ey-MAX_GAP), min(H, ey+MAX_GAP+1); x0, x1 = max(0, ex-MAX_GAP), min(W, ex+MAX_GAP+1)
        ys, xs = np.where(bar[y0:y1, x0:x1]); ys = ys + y0; xs = xs + x0
        best = None
        for yy, xx in zip(ys, xs):
            if (yy, xx) in own: continue
            dd = (int(yy-ey))**2 + (int(xx-ex))**2
            if best is None or dd < best[0]: best = (dd, int(xx), int(yy))
        if not best or best[0] > MAX_GAP*MAX_GAP: continue
        g = best[0] ** 0.5
        mx, my = (ex + best[1]) // 2, (ey + best[2]) // 2
        r = int(g / 2) + 2
        lab1 = plug_labels(bar, (my, mx), r)
        for k, v in split_check(lab0, lab1).items():
            if len(v) < 2 or v[1] < MIN_SIDE: continue
            if k == outl and sizes[k] > 100000: continue          # 바깥 배경의 좁은 통로는 누수가 아님
            hits.append(dict(label=int(k), pt=[int(mx), int(my)], gap=round(float(g), 1), parts=[int(x) for x in v[:4]]))
    # dedupe
    ded = []
    for h in sorted(hits, key=lambda h: -h['parts'][1]):
        if any(abs(h['pt'][0]-q['pt'][0]) <= 14 and abs(h['pt'][1]-q['pt'][1]) <= 14 and h['label'] == q['label'] for q in ded): continue
        if any(tid == t and abs(h['pt'][0]-x) <= 10 and abs(h['pt'][1]-y) <= 10 for t, x, y in INTENTIONAL): continue
        ded.append(h)
    return ded

def main():
    lst = open(os.path.join(TPL, 'list.js'), encoding='utf-8').read()
    data = json.loads(lst[lst.index('{'):lst.rindex('}')+1])
    out = {}; bad = 0
    for t in data['templates']:
        tid = t['id']; fn = t['file'].split('?')[0]
        hits = audit_template(tid, fn)
        out[tid] = hits
        if hits: bad += len(hits); print(f'LEAK {tid}: {hits}')
    print(f'templates={len(data["templates"])} leaks={bad}')
    if '--json' in sys.argv: print(json.dumps({'leaks': bad, 'detail': out}, ensure_ascii=False))
    return 0 if bad == 0 else 1

if __name__ == '__main__':
    sys.exit(main())
