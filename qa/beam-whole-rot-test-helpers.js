window.__o = {
  L: function () { return window.__beam.Map.layers()[0]; },
  proj: function (m, u, v) {
    var w = m.g1 * u + m.g2 * v + 1; if (Math.abs(w) < 1e-5) w = 1e-5;
    return [(m.a * u + m.b * v + m.c) / w, (m.d * u + m.e * v + m.f) / w];
  },
  rotOf: function (L) { return ((Math.round(L.rot || 0) % 360) + 360) % 360; },

  /* 정규화 좌표 → 화면 px (앱의 mapPt 와 같은 식) */
  pt: function (L, nx, ny) {
    var st = window.__beam.st, W = innerWidth, H = innerHeight;
    var sc = st.scale / 100, a = st.rot * Math.PI / 180, cx = W / 2, cy = H / 2;
    var co = Math.cos(a), si = Math.sin(a), kf = L._k || 1;
    var x = (nx * W - cx) * sc, y = (ny * H - cy) * sc;
    return [cx + (x * co - y * si) * kf, cy + (x * si + y * co) * kf];
  },

  /* 콘텐츠 좌표 (a,b) ∈ 0..1 → 화면 px  (drawContentRot 와 같은 식) */
  cpt: function (L, a, b) {
    var W = innerWidth, H = innerHeight, rot = this.rotOf(L);
    var qd = (rot === 90 || rot === 270);
    var vw = qd ? H : W, vh = qd ? W : H;
    var t = rot * Math.PI / 180, co = Math.cos(t), si = Math.sin(t);
    var x = a * vw - vw / 2, y = b * vh - vh / 2;
    var lx = (x * co - y * si) + W / 2, ly = (x * si + y * co) + H / 2;
    return this.proj(L._m, lx / W, ly / H);
  },

  /* 내용 오른쪽 축의 화면 각도(deg, y 아래 → +가 시계방향) */
  cangle: function (L) {
    var p0 = this.cpt(L, 0.5, 0.5), p1 = this.cpt(L, 0.55, 0.5);
    return Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180 / Math.PI;
  },

  bbox: function (L) {
    var pts = [], c = L.corners, i;
    for (i = 0; i < 4; i++) pts.push(this.pt(L, c[i][0], c[i][1]));
    for (i = 0; i < L.poly.length; i++) {
      var it = L.poly[i];
      if (typeof it !== 'number' && it.length >= 4) pts.push(this.pt(L, it[0], it[1]));
    }
    var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    pts.forEach(function (p) {
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]);
      y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
    });
    return { x0: +x0.toFixed(1), y0: +y0.toFixed(1), x1: +x1.toFixed(1), y1: +y1.toFixed(1),
             w: +(x1 - x0).toFixed(1), h: +(y1 - y0).toFixed(1), pts: pts };
  },

  setCorners: function (cs, poly) {
    var L = this.L();
    L.corners = cs.map(function (p) { return [p[0], p[1]]; });
    L.poly = poly || [0, 1, 2, 3];
    window.__beam.Map.enter();
  },

  state: function () {
    var L = this.L(), b = this.bbox(L);
    return {
      rot: this.rotOf(L),
      corners: L.corners.map(function (q) { return +q[0].toFixed(4) + ',' + +q[1].toFixed(4); }),
      poly: L.poly.length,
      bbox: { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, w: b.w, h: b.h },
      cangle: +this.cangle(L).toFixed(2)
    };
  },

  /* 메시 면 안에 투명 구멍이 있는지 */
  holes: function () {
    var L = this.L(), pts = this.bbox(L).pts;
    var cv = L.cv, img = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    var r = cv.getBoundingClientRect(), kx = cv.width / r.width, ky = cv.height / r.height;
    var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    pts.forEach(function (p) {
      minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]);
      miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]);
    });
    function inPoly(x, y) {
      var ins = false;
      for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-9) + xi) ins = !ins;
      }
      return ins;
    }
    function distEdge(x, y) {
      var best = 1e9;
      for (var i = 0; i < pts.length; i++) {
        var a = pts[i], b = pts[(i + 1) % pts.length], vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy;
        var t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / l2)) : 0;
        best = Math.min(best, Math.hypot(x - (a[0] + vx * t), y - (a[1] + vy * t)));
      }
      return best;
    }
    var inside = 0, holes = 0;
    for (var y = Math.max(0, Math.floor(miny)); y < Math.min(innerHeight, Math.ceil(maxy)); y += 2) {
      for (var x = Math.max(0, Math.floor(minx)); x < Math.min(innerWidth, Math.ceil(maxx)); x += 2) {
        if (!inPoly(x, y) || distEdge(x, y) < 4) continue;
        inside++;
        var o = (Math.round(y * ky) * cv.width + Math.round(x * kx)) * 4;
        if (img[o + 3] < 250) holes++;
      }
    }
    return { inside: inside, holes: holes, ratio: +(holes / Math.max(1, inside) * 100).toFixed(2) };
  }
};
true
