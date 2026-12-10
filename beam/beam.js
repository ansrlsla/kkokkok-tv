/* =============================================================================
   빔테리어 · 우주 · 모션놀이   (ansrlsla/kkokkok-tv/beam)
   -----------------------------------------------------------------------------
   · 배경은 언제나 순수 검정(#000000) — 프로젝터가 문 테두리에 빛 자국을 남기지 않게.
   · 크기·위치·90도 회전은 CSS transform 한 줄, 그림은 캔버스 한 장.
   · 폰 리모컨은 Firebase Realtime Database(REST + EventSource)로 실시간 동기화.
     경로: beam_remote/<방>/cmd  (폰 → 빔)   beam_remote/<방>/state  (빔 → 폰)
     기존 예준이 기록(yejun-family-sync)과는 완전히 분리된 별도 경로만 쓴다.
   · 외부 라이브러리 없음(QR 생성기만 vendor/qrcode.js 로 함께 배포). CDN 의존 없음.
   ============================================================================= */
(function () {
  'use strict';

  /* ==========================================================================
     0. 작은 도구들
     ========================================================================== */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var clamp = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var rnd = function (a, b) { return a + Math.random() * (b - a); };
  var rndi = function (a, b) { return Math.floor(a + Math.random() * (b - a + 1)); };
  var pick = function (a) { return a[Math.floor(Math.random() * a.length)]; };
  var TAU = Math.PI * 2;
  var DPR = Math.min(window.devicePixelRatio || 1, 2);

  function hexRgb(hex) {
    if (typeof hex !== 'string') hex = '#808080';
    var h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function shade(hex, amt) {          /* amt>0 밝게, amt<0 어둡게 */
    var c = hexRgb(hex), t = amt < 0 ? 0 : 255, p = Math.abs(amt);
    return 'rgb(' + Math.round(c[0] + (t - c[0]) * p) + ',' +
      Math.round(c[1] + (t - c[1]) * p) + ',' +
      Math.round(c[2] + (t - c[2]) * p) + ')';
  }
  function rgba(hex, a) { var c = hexRgb(hex); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }

  /* 캔버스를 CSS 픽셀 좌표계로 맞춘다 */
  function fit(cv) {
    var w = cv.clientWidth || window.innerWidth;
    var h = cv.clientHeight || window.innerHeight;
    var pw = Math.max(1, Math.round(w * DPR)), ph = Math.max(1, Math.round(h * DPR));
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    var ctx = cv.getContext('2d');
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    return { w: w, h: h, ctx: ctx };
  }

  /* 빛무리 스프라이트 — 매 프레임 방사형 그라디언트를 새로 만들면 느려서 한 번만 그려 재사용 */
  var glowCache = {};
  function glowSprite(hex) {
    if (glowCache[hex]) return glowCache[hex];
    var s = 128, c = document.createElement('canvas');
    c.width = c.height = s;
    var g = c.getContext('2d');
    var grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, rgba(hex, 1));
    grd.addColorStop(0.18, rgba(hex, 0.72));
    grd.addColorStop(0.45, rgba(hex, 0.2));
    grd.addColorStop(1, rgba(hex, 0));
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
    glowCache[hex] = c;
    return c;
  }
  function drawGlow(ctx, hex, x, y, r, a) {
    if (r <= 0 || a <= 0) return;
    ctx.globalAlpha = clamp(a, 0, 1);
    ctx.drawImage(glowSprite(hex), x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
  }

  var dotCache = null;
  function dotSprite() {
    if (dotCache) return dotCache;
    var s = 32, c = document.createElement('canvas');
    c.width = c.height = s;
    var g = c.getContext('2d');
    var grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.5, 'rgba(255,255,255,.72)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
    dotCache = c;
    return c;
  }

  /* ==========================================================================
     1. 상태
     ========================================================================== */
  var params = new URLSearchParams(location.search);
  var room = (params.get('room') || 'main').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'main';

  var st = {
    mode: 'tree',          /* tree | space | game | qr */
    scale: 100,            /* 30 ~ 150 */
    sx: 100, sy: 100,      /* 가로·세로 비율 60 ~ 160 */
    x: 0, y: 0,            /* -45 ~ 45 (%) */
    rot: 0,                /* 0 | 90 */
    snow: 60,              /* 0 ~ 100 */
    theme: 'classic',
    labels: true,
    sleep: false,
    mirror: true,
    sens: 50,
    sound: true
  };

  var game = { running: false, score: 0, best: 0, left: 60 };

  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem('beam.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('beam.' + k, JSON.stringify(v)); } catch (e) { } }
  };

  /* 지난번에 맞춰 둔 값은 다음에 열 때도 그대로 */
  st.theme = LS.get('theme', st.theme);
  st.snow = LS.get('snow', st.snow);
  st.scale = LS.get('scale', st.scale);
  st.sx = LS.get('sx', st.sx);
  st.sy = LS.get('sy', st.sy);
  st.x = LS.get('x', st.x);
  st.y = LS.get('y', st.y);
  st.rot = LS.get('rot', st.rot);
  st.labels = LS.get('labels', st.labels);
  st.mirror = LS.get('mirror', st.mirror);
  st.sens = LS.get('sens', st.sens);
  st.sound = LS.get('sound', st.sound);
  game.best = LS.get('best', 0);

  var isRemote = params.get('remote') === '1' || params.get('mode') === 'remote';
  var initialMode = params.get('mode');
  if (initialMode && ['tree', 'space', 'game', 'qr'].indexOf(initialMode) >= 0) st.mode = initialMode;

  /* ==========================================================================
     2. 화면 전환 · 변형(크기/위치/회전)
     ========================================================================== */
  var STAGES = { tree: '#stageTree', space: '#stageSpace', game: '#stageGame', qr: '#stageQr' };
  var menuTimer = null, idleTimer = null;

  function applyTransform() {
    var t = 'translate(' + st.x + '%,' + st.y + '%) rotate(' + st.rot + 'deg) scale(' +
      (st.scale / 100) * (st.sx / 100) + ',' + (st.scale / 100) * (st.sy / 100) + ')';
    $('#cTree').style.transform = t;
    $('#cSpace').style.transform = t;
  }

  function setMode(m, fromSync) {
    if (!STAGES[m]) m = 'tree';
    st.mode = m;

    Object.keys(STAGES).forEach(function (k) {
      var el = $(STAGES[k]);
      if (el) el.classList.toggle('on', k === m);
    });

    $$('#menu .mbtn[data-go]').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-go') === m);
    });

    if (m !== 'game') Game.leave();
    if (m === 'game') Game.enter();
    if (m === 'qr') showQr();

    if (!fromSync) {
      try { history.replaceState(null, '', '?mode=' + m + (room !== 'main' ? '&room=' + room : '')); } catch (e) { }
    }
    publish(true);
  }

  /* ==========================================================================
     3. Firebase 실시간 동기화 (REST + EventSource)
     ========================================================================== */
  var Sync = (function () {
    var BASE = 'https://yejun-app-59203-default-rtdb.firebaseio.com/beam_remote/' + room;
    var CMD_URL = BASE + '/cmd.json';
    var STATE_URL = BASE + '/state.json';
    var lastSeq = 0;
    var esCmd = null, esState = null;
    var pubTimer = null, pubDirty = false, lastPub = 0;
    var onCmd = null, onState = null;
    var stateRaw = null;

    function listen(url, cb) {
      var es;
      try { es = new EventSource(url); } catch (e) { return null; }
      es.addEventListener('put', function (ev) {
        try {
          var d = JSON.parse(ev.data);
          if ((d.path === '/' || d.path === '') && d.data) cb(d.data);
        } catch (e) { }
      });
      return es;
    }

    function write(url, obj) {
      return fetch(url, {
        method: 'PUT',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(obj)
      }).then(function (r) { return r.ok; }).catch(function () { return false; });
    }

    return {
      /* 빔 화면: 폰이 보낸 명령을 듣는다 */
      watchCmd: function (fn) {
        onCmd = fn;
        if (esCmd) esCmd.close();
        esCmd = listen(CMD_URL, function (data) {
          if (!data || typeof data.seq !== 'number') return;
          if (data.seq <= lastSeq) return;
          lastSeq = data.seq;
          if (onCmd) onCmd(data);
        });
      },
      /* 폰: 빔이 올린 상태를 듣는다 */
      watchState: function (fn) {
        onState = fn;
        if (esState) esState.close();
        esState = listen(STATE_URL, function (data) {
          stateRaw = data;
          if (onState) onState(data);
        });
        /* EventSource 가 막힌 환경이면 가끔 GET 으로 확인 */
        setInterval(function () {
          if (esState && esState.readyState === 1) return;
          fetch(STATE_URL + '?t=' + Date.now(), { cache: 'no-store' })
            .then(function (r) { return r.json(); })
            .then(function (d) { if (d) { stateRaw = d; if (onState) onState(d); } })
            .catch(function () { });
        }, 4000);
      },
      /* 빔 화면: 현재 상태를 폰에 알린다(너무 자주 쓰지 않게 묶어서) */
      publish: function (snap, now) {
        stateRaw = snap;
        var t = now === true;
        if (t) { pubDirty = true; clearTimeout(pubTimer); pubTimer = null; send(); return; }
        pubDirty = true;
        if (pubTimer) return;
        var wait = Math.max(120, 400 - (Date.now() - lastPub));
        pubTimer = setTimeout(function () { pubTimer = null; if (pubDirty) send(); }, wait);
      },
      getState: function () { return stateRaw; },
      write: write,
      cmdUrl: CMD_URL
    };

    function send() {
      pubDirty = false;
      lastPub = Date.now();
      write(STATE_URL, stateRaw);
    }
  })();

  function snapshot() {
    return {
      mode: st.mode,
      scale: st.scale, sx: st.sx, sy: st.sy, x: st.x, y: st.y, rot: st.rot,
      snow: st.snow, theme: st.theme,
      labels: st.labels, sleep: st.sleep,
      mirror: st.mirror, sens: st.sens, sound: st.sound,
      game: { running: game.running, score: game.score, best: game.best, left: Math.round(game.left) },
      ts: Date.now()
    };
  }
  function publish(now) { Sync.publish(snapshot(), now === true); }

  /* 폰 → 빔 명령 처리 */
  function handleCommand(cmd) {
    if (!cmd) return;
    /* 정전·재접속 뒤에 남아 있던 엣날 명령은 무시한다 */
    if (cmd.t && Date.now() - cmd.t > 30000) return;
    var d = cmd.data || {};

    if (cmd.type === 'set') {
      var RANGES = { scale: [30, 150], sx: [60, 160], sy: [60, 160], x: [-45, 45], y: [-45, 45], rot: [0, 90], snow: [0, 100], sens: [0, 100] };
      Object.keys(RANGES).forEach(function (k) {
        if (typeof d[k] === 'number' && isFinite(d[k])) st[k] = Math.round(clamp(d[k], RANGES[k][0], RANGES[k][1]));
      });
      if (['classic', 'snow', 'rainbow'].indexOf(d.theme) >= 0) st.theme = d.theme;
      if (typeof d.labels === 'boolean') st.labels = d.labels;
      if (typeof d.sleep === 'boolean') st.sleep = d.sleep;
      if (typeof d.mirror === 'boolean') { st.mirror = d.mirror; Game.applyMirror(); }
      if (typeof d.sound === 'boolean') st.sound = d.sound;
      if (d.mode) setMode(d.mode, true);
      applyTransform();
      Tree.refresh();
      saveView();
      Sync.publish(snapshot(), true);
      return;
    }

    if (cmd.type === 'fx') {
      triggerFx(d.name);
      Sync.publish(snapshot(), true);
      return;
    }

    if (cmd.type === 'game') {
      if (st.mode !== 'game') setMode('game', true);
      if (d.action === 'start') Game.start(true);   /* 폰에서 눌러도 카메라는 빔 기기 카메라를 쓴다 */
      else if (d.action === 'stop') Game.stop();
      Sync.publish(snapshot(), true);
      return;
    }
  }

  function saveView() {
    LS.set('scale', st.scale); LS.set('sx', st.sx); LS.set('sy', st.sy);
    LS.set('x', st.x); LS.set('y', st.y); LS.set('rot', st.rot);
    LS.set('snow', st.snow); LS.set('theme', st.theme);
    LS.set('labels', st.labels); LS.set('sleep', st.sleep);
  }

  function triggerFx(name) {
    if (name === 'santa') { if (st.mode !== 'tree') setMode('tree', true); Tree.santa(); }
    else if (name === 'gift') { if (st.mode !== 'tree') setMode('tree', true); Tree.gift(); }
    else if (name === 'name') { if (st.mode !== 'tree') setMode('tree', true); Tree.name(); }
    else if (name === 'rocket') { if (st.mode !== 'space') setMode('space', true); Space.rocket(); }
    else if (name === 'shower') { if (st.mode !== 'space') setMode('space', true); Space.shower(); }
    else if (name === 'meteor') { if (st.mode !== 'space') setMode('space', true); Space.meteor(); }
  }

  /* ==========================================================================
     4. 🎄 크리스마스 트리
     ========================================================================== */
  var Tree = (function () {
    var cv = $('#cTree');
    var ctx = cv.getContext('2d');
    var W = 0, H = 0, S = 0;
    var geo = null;
    var tiers = [], bulbs = [], orns = [], flakes = [], gifts = [];
    var starPh = 0, t0 = 0;
    var santaAt = -1, giftAt = -1, nameAt = -1;

    var THEMES = {
      classic: {
        tiers: ['#0e7c46', '#0c6b3c', '#0a5a32', '#08492a', '#073d24', '#06321e'],
        lights: ['#ffd166', '#ff6b6b', '#7ec8ff', '#ffffff', '#ffb3d0'],
        star: '#ffd166',
        orn: ['#ff5d5d', '#ffd166', '#7ec8ff', '#c084fc', '#5ee7a0']
      },
      snow: {
        tiers: ['#2f7f89', '#2a6d76', '#245a63', '#1e4850', '#1a3d44', '#153238'],
        lights: ['#ffffff', '#d8f3ff', '#a7d8ff', '#ffe9f5'],
        star: '#ffffff',
        orn: ['#ffffff', '#d8f3ff', '#a7d8ff', '#e8d7ff']
      },
      rainbow: {
        tiers: ['#7b2ff7', '#d63bd0', '#ff2f8f', '#ff8a3d', '#ffc23d', '#2fa8ff'],
        lights: ['#ffffff', '#ffe066', '#8bf6ff', '#ff9ae0'],
        star: '#ffe066',
        orn: ['#ffe066', '#8bf6ff', '#ff9ae0', '#9dff9d', '#c9a7ff']
      }
    };

    function theme() { return THEMES[st.theme] || THEMES.classic; }

    /* --- 구조 만들기 (화면 크기가 바뀔 때만) --- */
    function build() {
      var th = theme();
      var HT = Math.min(H * 0.70, W * 1.18);
      var groundY = H * 0.80;
      var cx = W * 0.5;
      var halfW = HT * 0.42;

      geo = { W: W, H: H, HT: HT, groundY: groundY, cx: cx, halfW: halfW, apexY: groundY - HT * 1.04, S: Math.min(W, H) };

      tiers = [];
      bulbs = [];
      orns = [];

      var n = 6;
      for (var i = 0; i < n; i++) {
        var by = groundY - HT * 0.135 * i;
        var hw = halfW * (1 - 0.145 * i);
        var h = HT * 0.36;
        tiers.push({ cx: cx, by: by, hw: hw, h: h, top: by - h, i: i });

        /* 가지 사이사이 전구: 양쪽 경사면 */
        var side;
        for (side = -1; side <= 1; side += 2) {
          for (var k = 1; k <= 4; k++) {
            var u = k / 5;
            bulbs.push({
              x: cx + side * hw * u * 0.98,
              y: by - h + h * u,
              c: th.lights[(i * 3 + k + (side > 0 ? 1 : 0)) % th.lights.length],
              ph: rnd(0, TAU),
              sp: rnd(1.4, 3.0),
              r: 0.62 + rnd(0, 0.45)
            });
          }
        }
        /* 밑단을 따라 늘어진 전구 줄 */
        for (var g = 0; g < 7; g++) {
          var t = g / 6;
          bulbs.push({
            x: cx + lerp(-hw * 0.9, hw * 0.9, t),
            y: by + Math.sin(Math.PI * t) * h * 0.10 + 3,
            c: th.lights[(g + i) % th.lights.length],
            ph: rnd(0, TAU),
            sp: rnd(1.0, 2.4),
            r: 0.55 + rnd(0, 0.4)
          });
        }
        /* 오너먼트 두 개 */
        for (var o = 0; o < 2; o++) {
          var uu = rnd(0.34, 0.86);
          var vv = rnd(-0.72, 0.72);
          orns.push({
            x: cx + vv * hw * uu,
            y: by - h + h * uu,
            c: th.orn[(i * 2 + o) % th.orn.length],
            r: Math.max(4, HT * 0.012 * rnd(0.85, 1.25)),
            ph: rnd(0, TAU)
          });
        }
      }
      buildSnow();
      buildGifts();
      lastTheme = theme();
    }

    function buildSnow() {
      var want = Math.round(st.snow * 1.5);
      flakes = [];
      for (var i = 0; i < want; i++) flakes.push(newFlake(true));
    }
    function newFlake(anywhere) {
      return {
        x: rnd(-40, W + 40),
        y: anywhere ? rnd(0, H) : rnd(-60, -6),
        r: rnd(0.6, 1.9) * Math.max(0.8, Math.min(W, H) / 900),
        vy: rnd(9, 30),
        vx: rnd(-7, 7),
        ph: rnd(0, TAU),
        a: rnd(0.35, 0.95)
      };
    }
    function buildGifts() {
      var th = theme();
      var cols = ['#ff5d5d', '#ffd166', '#5ee7a0', '#7ec8ff', '#c084fc'];
      gifts = [];
      var spots = [-1.04, -0.68, 0.66, 1.02];
      for (var i = 0; i < spots.length; i++) {
        var sz = geo.S * rnd(0.055, 0.082);
        gifts.push({
          x: geo.cx + geo.halfW * spots[i],
          y: geo.groundY + sz * 0.55,
          s: sz,
          c: cols[i % cols.length],
          ph: rnd(0, TAU),
          t: 0
        });
      }
    }

    function refresh() {
      /* 테마·눈 개수가 바뀌면 다시 그린다 */
      var want = Math.round(st.snow * 1.5);
      if (want !== flakes.length) {
        while (flakes.length > want) flakes.pop();
        while (flakes.length < want) flakes.push(newFlake(true));
      }
      if (theme() !== lastTheme) { lastTheme = theme(); build(); }
    }
    var lastTheme = null;

    /* --- 그리기 조각들 --- */
    function tierPath(cx, top, hw, h) {
      ctx.beginPath();
      ctx.moveTo(cx, top);
      ctx.quadraticCurveTo(cx + hw * 0.5, top + h * 0.6, cx + hw, top + h);
      var n = 5, step = (hw * 2) / n;
      for (var i = 0; i < n; i++) {
        var xa = cx + hw - i * step;
        var xb = xa - step;
        ctx.quadraticCurveTo((xa + xb) / 2, top + h + h * 0.09, xb, top + h);
      }
      ctx.quadraticCurveTo(cx - hw * 0.5, top + h * 0.6, cx, top);
      ctx.closePath();
    }

    function drawTrunk() {
      var g = geo, w = g.HT * 0.075, h = g.HT * 0.115;
      var x = g.cx - w / 2, y = g.groundY - h * 0.9;
      var grd = ctx.createLinearGradient(x, 0, x + w, 0);
      grd.addColorStop(0, '#2a180f');
      grd.addColorStop(0.4, '#472a18');
      grd.addColorStop(1, '#180d07');
      ctx.fillStyle = grd;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, w * 0.3);
      else ctx.rect(x, y, w, h);
      ctx.fill();
    }

    function drawStar(t) {
      var g = geo, cx = g.cx, cy = g.apexY + g.HT * 0.02;
      var R = g.S * 0.062;
      var pulse = 0.72 + 0.28 * Math.sin(t * 2.1);
      drawGlow(ctx, theme().star, cx, cy, R * 4.2 * pulse, 0.55);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.beginPath();
      for (var i = 0; i < 10; i++) {
        var ang = -Math.PI / 2 + i * Math.PI / 5;
        var rr = i % 2 ? R * 0.44 : R;
        var px = Math.cos(ang) * rr, py = Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      var grd = ctx.createLinearGradient(0, -R, 0, R);
      grd.addColorStop(0, '#ffffff');
      grd.addColorStop(0.5, theme().star);
      grd.addColorStop(1, shade(theme().star, -0.28));
      ctx.fillStyle = grd;
      ctx.shadowColor = rgba(theme().star, 0.95);
      ctx.shadowBlur = 28 * pulse;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.restore();

      /* 별빛 십자 */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var len = R * 3.4 * pulse;
      var lg = ctx.createLinearGradient(cx - len, cy, cx + len, cy);
      lg.addColorStop(0, rgba(theme().star, 0));
      lg.addColorStop(0.5, rgba(theme().star, 0.75));
      lg.addColorStop(1, rgba(theme().star, 0));
      ctx.fillStyle = lg;
      ctx.fillRect(cx - len, cy - 1, len * 2, 2);
      /* 세로 빛살은 위로만 길게, 아래는 짧게 */
      var up = len * 1.15, dn = len * 0.45;
      var lg2 = ctx.createLinearGradient(cx, cy - up, cx, cy + dn);
      lg2.addColorStop(0, rgba(theme().star, 0));
      lg2.addColorStop(up / (up + dn), rgba(theme().star, 0.7));
      lg2.addColorStop(1, rgba(theme().star, 0));
      ctx.fillStyle = lg2;
      ctx.fillRect(cx - 1, cy - up, 2, up + dn);
      ctx.restore();
    }

    function drawTreeBody(t) {
      var th = theme();
      /* 나무 뒤 은은한 불빛 (아주 약하게) */
      var g = geo;
      drawGlow(ctx, st.theme === 'snow' ? '#9fd8ff' : '#ffbf5e',
        g.cx, g.groundY - g.HT * 0.5, g.HT * 0.78, 0.10);

      for (var i = 0; i < tiers.length; i++) {
        var tr = tiers[i];
        tierPath(tr.cx, tr.top, tr.hw, tr.h);
        var tcol = th.tiers[i % th.tiers.length];
        var grd = ctx.createLinearGradient(0, tr.top, 0, tr.by + tr.h * 0.1);
        grd.addColorStop(0, shade(tcol, 0.20));
        grd.addColorStop(0.5, tcol);
        grd.addColorStop(1, shade(tcol, -0.30));
        ctx.fillStyle = grd;
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = 'rgba(255,255,255,.06)';
        ctx.stroke();
      }
    }

    function drawLights(t) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (var i = 0; i < bulbs.length; i++) {
        var b = bulbs[i];
        var tw = 0.55 + 0.45 * Math.sin(t * b.sp + b.ph);
        var r = geo.S * 0.011 * b.r * (0.82 + tw * 0.35);
        drawGlow(ctx, b.c, b.x, b.y, r * 5.2, 0.45 * tw + 0.12);
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(b.x, b.y, Math.max(1.1, r * 0.5), 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }

    function drawOrnaments(t) {
      for (var i = 0; i < orns.length; i++) {
        var o = orns[i];
        var tw = 0.7 + 0.3 * Math.sin(t * 1.6 + o.ph);
        drawGlow(ctx, o.c, o.x, o.y, o.r * 3.2, 0.32 * tw);
        ctx.beginPath();
        ctx.arc(o.x, o.y, o.r, 0, TAU);
        var grd = ctx.createRadialGradient(o.x - o.r * 0.35, o.y - o.r * 0.4, o.r * 0.1, o.x, o.y, o.r);
        grd.addColorStop(0, '#ffffff');
        grd.addColorStop(0.35, shade(o.c, 0.25));
        grd.addColorStop(1, shade(o.c, -0.35));
        ctx.fillStyle = grd;
        ctx.fill();
        /* 매다는 줄 */
        ctx.strokeStyle = 'rgba(255,255,255,.18)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(o.x, o.y - o.r);
        ctx.lineTo(o.x, o.y - o.r - geo.S * 0.02);
        ctx.stroke();
      }
    }

    function drawSnow(dt) {
      ctx.save();
      var sp = dotSprite();
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        f.y += f.vy * dt;
        f.x += (f.vx + Math.sin(f.y * 0.012 + f.ph) * 12) * dt;
        if (f.y > H + 20 || f.x < -60 || f.x > W + 60) { flakes[i] = newFlake(false); continue; }
        ctx.globalAlpha = f.a * (0.7 + 0.3 * Math.sin(f.y * 0.02 + f.ph));
        var r = f.r * 3.2;
        ctx.drawImage(sp, f.x - r, f.y - r, r * 2, r * 2);
      }
      ctx.restore();
    }

    function drawName(t, now) {
      if (nameAt < 0) return;
      var el = (now - nameAt) / 1000;
      if (el > 9) { nameAt = -1; return; }
      var a = el < 0.7 ? el / 0.7 : (el > 8.2 ? (9 - el) / 0.8 : 1);
      a = clamp(a, 0, 1);
      var g = geo;
      var fs = Math.max(18, g.S * 0.088);
      var y = Math.min(H * 0.955, g.groundY + g.HT * 0.135);
      var pop = el < 0.7 ? 0.86 + 0.14 * (el / 0.7) + Math.sin(el * 12) * 0.02 : 1;

      ctx.save();
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 ' + Math.round(fs * pop) + 'px "Jua","Apple SD Gothic Neo","Noto Sans KR",sans-serif';

      var txt = '예준아 메리 크리스마스!';
      var wdt = ctx.measureText(txt).width;
      var grd = ctx.createLinearGradient(g.cx - wdt / 2, 0, g.cx + wdt / 2, 0);
      grd.addColorStop(0.00, '#ffd166');
      grd.addColorStop(0.28, '#ff9ae0');
      grd.addColorStop(0.52, '#ffffff');
      grd.addColorStop(0.76, '#8bf6ff');
      grd.addColorStop(1.00, '#ffd166');
      ctx.shadowColor = 'rgba(255,205,120,.95)';
      ctx.shadowBlur = 34;
      ctx.fillStyle = grd;
      ctx.fillText(txt, g.cx, y);
      ctx.shadowBlur = 0;

      /* 반짝이 몇 점 */
      for (var i = 0; i < 7; i++) {
        var ang = t * 0.6 + i * 0.9;
        var px = g.cx + Math.cos(ang) * (wdt * 0.55 + 18);
        var py = y + Math.sin(ang * 1.7) * fs * 0.55;
        drawGlow(ctx, '#ffe9a8', px, py, fs * 0.18 * (0.6 + 0.4 * Math.sin(t * 3 + i)), a * 0.8);
      }
      ctx.restore();
    }

    function drawGifts(t, now) {
      if (giftAt < 0) return;
      var el = (now - giftAt) / 1000;
      if (el > 14) { giftAt = -1; return; }
      var fade = el > 12.5 ? (14 - el) / 1.5 : 1;

      for (var i = 0; i < gifts.length; i++) {
        var g = gifts[i];
        var pop = clamp((el - i * 0.12) / 0.45, 0, 1);
        if (pop <= 0) continue;
        var e = 1 - Math.pow(1 - pop, 3);
        var s = g.s * (0.6 + 0.4 * e);
        var x = g.x, y = g.y - s * 0.5;
        var a = fade * e;

        ctx.save();
        ctx.globalAlpha = a;
        drawGlow(ctx, g.c, x, y, s * 1.9, 0.30 + 0.18 * Math.sin(t * 2 + g.ph));

        /* 상자 */
        var grd = ctx.createLinearGradient(x - s, y - s, x + s, y + s);
        grd.addColorStop(0, shade(g.c, 0.35));
        grd.addColorStop(1, shade(g.c, -0.35));
        ctx.fillStyle = grd;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x - s * 0.5, y - s * 0.42, s, s * 0.86, s * 0.1);
        else ctx.rect(x - s * 0.5, y - s * 0.42, s, s * 0.86);
        ctx.fill();

        /* 리본 */
        ctx.fillStyle = 'rgba(255,246,214,.92)';
        ctx.fillRect(x - s * 0.055, y - s * 0.42, s * 0.11, s * 0.86);
        ctx.fillRect(x - s * 0.5, y - s * 0.06, s, s * 0.11);

        /* 뚜껑 */
        ctx.fillStyle = shade(g.c, 0.5);
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x - s * 0.56, y - s * 0.52, s * 1.12, s * 0.2, s * 0.06);
        else ctx.rect(x - s * 0.56, y - s * 0.52, s * 1.12, s * 0.2);
        ctx.fill();
        ctx.restore();

        /* 반짝 */
        for (var k = 0; k < 3; k++) {
          var ang = t * 1.7 + k * 2.1 + g.ph;
          drawGlow(ctx, '#fff3c4', x + Math.cos(ang) * s * 0.9, y - s * 0.2 + Math.sin(ang * 1.3) * s * 0.7,
            s * 0.16, a * (0.5 + 0.5 * Math.sin(t * 4 + k)));
        }
      }
    }

    function drawSanta(t, now) {
      if (santaAt < 0) return;
      var dur = 7.2;
      var el = (now - santaAt) / 1000;
      if (el > dur) { santaAt = -1; return; }
      var p = el / dur;
      var x = lerp(-W * 0.25, W * 1.25, p);
      var y = H * (0.20 + Math.sin(p * Math.PI * 2.2) * 0.035);
      var s = Math.min(W, H) * 0.11;

      ctx.save();
      /* 별가루 꼬리 */
      for (var i = 0; i < 16; i++) {
        var q = p - i * 0.012;
        if (q < 0) continue;
        var tx = lerp(-W * 0.25, W * 1.25, q) - s * 0.5;
        var ty = H * (0.20 + Math.sin(q * Math.PI * 2.2) * 0.035) + Math.sin(i * 1.7 + t * 2) * s * 0.12;
        drawGlow(ctx, i % 2 ? '#ffe9a8' : '#ffd166', tx, ty + s * 0.15, s * 0.10 * (1 - i / 20), 0.5 * (1 - i / 16));
      }

      ctx.translate(x, y);
      var bob = Math.sin(t * 3.4) * s * 0.03;
      ctx.translate(0, bob);

      /* 순록 두 마리 */
      for (var r = 0; r < 2; r++) {
        ctx.save();
        ctx.translate(-s * (0.55 + r * 0.52), -s * 0.02 + Math.sin(t * 6 + r) * s * 0.02);
        drawReindeer(s * 0.46);
        ctx.restore();
      }

      /* 썰매 */
      ctx.save();
      ctx.translate(s * 0.35, s * 0.05);
      /* 몸통 */
      var bg = ctx.createLinearGradient(0, -s * 0.2, 0, s * 0.2);
      bg.addColorStop(0, '#ff4d4d');
      bg.addColorStop(1, '#a3121c');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.moveTo(-s * 0.42, -s * 0.10);
      ctx.quadraticCurveTo(-s * 0.44, s * 0.14, -s * 0.18, s * 0.15);
      ctx.lineTo(s * 0.30, s * 0.15);
      ctx.quadraticCurveTo(s * 0.46, s * 0.14, s * 0.40, -s * 0.02);
      ctx.quadraticCurveTo(s * 0.10, s * 0.02, -s * 0.42, -s * 0.10);
      ctx.closePath();
      ctx.fill();
      /* 금색 테두리 */
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = Math.max(1.2, s * 0.022);
      ctx.stroke();
      /* 바닥 날 */
      ctx.beginPath();
      ctx.moveTo(-s * 0.46, s * 0.20);
      ctx.quadraticCurveTo(s * 0.05, s * 0.30, s * 0.46, s * 0.12);
      ctx.stroke();
      /* 선물 자루 */
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.ellipse(-s * 0.22, -s * 0.16, s * 0.13, s * 0.11, -0.2, 0, TAU);
      ctx.fill();
      /* 산타 */
      ctx.save();
      ctx.translate(s * 0.02, -s * 0.20);
      ctx.fillStyle = '#e63946';
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.10, s * 0.12, 0.08, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffe0c2';           /* 얼굴 */
      ctx.beginPath();
      ctx.arc(s * 0.015, -s * 0.13, s * 0.062, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffffff';           /* 수염 */
      ctx.beginPath();
      ctx.ellipse(s * 0.015, -s * 0.10, s * 0.065, s * 0.045, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#e63946';           /* 모자 */
      ctx.beginPath();
      ctx.moveTo(-s * 0.05, -s * 0.17);
      ctx.quadraticCurveTo(s * 0.02, -s * 0.30, s * 0.09, -s * 0.19);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(s * 0.09, -s * 0.19, s * 0.022, 0, TAU);
      ctx.fill();
      ctx.restore();
      ctx.restore();

      /* 고삐 */
      ctx.strokeStyle = 'rgba(255,209,102,.6)';
      ctx.lineWidth = Math.max(1, s * 0.018);
      ctx.beginPath();
      ctx.moveTo(s * 0.02, s * 0.04);
      ctx.lineTo(-s * 0.55, s * 0.02);
      ctx.stroke();
      ctx.restore();
    }

    function drawReindeer(s) {
      /* 어두운 배경에서도 보이도록 따뜻한 갈색 실루엣 */
      ctx.fillStyle = '#a86a3c';
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.42, s * 0.20, 0, 0, TAU);
      ctx.fill();
      /* 목과 머리 */
      ctx.beginPath();
      ctx.moveTo(s * 0.30, -s * 0.05);
      ctx.quadraticCurveTo(s * 0.52, -s * 0.16, s * 0.62, -s * 0.10);
      ctx.lineTo(s * 0.60, s * 0.02);
      ctx.quadraticCurveTo(s * 0.46, s * 0.02, s * 0.30, s * 0.08);
      ctx.closePath();
      ctx.fill();
      /* 뿔 */
      ctx.strokeStyle = '#d8a878';
      ctx.lineWidth = Math.max(1, s * 0.035);
      ctx.beginPath();
      ctx.moveTo(s * 0.54, -s * 0.14);
      ctx.lineTo(s * 0.66, -s * 0.30);
      ctx.moveTo(s * 0.60, -s * 0.22);
      ctx.lineTo(s * 0.74, -s * 0.24);
      ctx.stroke();
      /* 다리 (뛰는 느낌) */
      ctx.strokeStyle = '#8a5530';
      ctx.lineWidth = Math.max(1.2, s * 0.055);
      var legs = [[-0.26, 1], [0.20, -1], [-0.12, -1], [0.30, 1]];
      for (var i = 0; i < legs.length; i++) {
        var sw = Math.sin(t_now * 9 + i * 1.6) * s * 0.16 * legs[i][1];
        ctx.beginPath();
        ctx.moveTo(legs[i][0] * s, s * 0.10);
        ctx.lineTo(legs[i][0] * s + sw, s * 0.34);
        ctx.stroke();
      }
      /* 빨간 코 */
      drawGlow(ctx, '#ff3b3b', s * 0.66, -s * 0.08, s * 0.12, 0.9);
    }

    var t_now = 0;

    function draw(now, dt) {
      var f = fit(cv);
      W = f.w; H = f.h; S = Math.min(W, H);
      if (!geo || geo.W !== W || geo.H !== H) build();
      t_now = now / 1000;
      var t = t_now;

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, W, H);

      drawTreeBody(t);
      drawOrnaments(t);
      drawLights(t);
      drawStar(t);
      drawGifts(t, now);
      drawName(t, now);
      drawSanta(t, now);
      drawSnow(dt);
    }

    /* 화면이 처음 켜질 때 바닥에 은은한 조명 */
    function boot() { build(); }

    return {
      draw: draw,
      refresh: refresh,
      boot: boot,
      santa: function () { santaAt = performance.now(); },
      gift: function () { giftAt = performance.now(); },
      name: function () { nameAt = performance.now(); },
      reset: build
    };
  })();

  /* ==========================================================================
     5. 🌌 우주 은하수
     ========================================================================== */
  var Space = (function () {
    var cv = $('#cSpace');
    var ctx = cv.getContext('2d');
    var W = 0, H = 0, S = 0;
    var stars = [], band = [], nebula = [], planets = [];
    var nebCv = document.createElement('canvas');
    var nebBuilt = false;
    function gauss() { return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; }
    var meteors = [], rocketFx = null, showerUntil = 0, nextMeteor = 0;
    var built = false;

    var PLANETS = [
      { name: '지구', c1: '#7ec8ff', c2: '#1b5fa8', r: 0.030, orb: 0.30, sp: 0.085, ph: 2.1, moon: true },
      { name: '달', c1: '#e9e9ef', c2: '#8f8f9c', r: 0.017, orb: 0.30, sp: 0.30, ph: 2.4 },
      { name: '화성', c1: '#ff9a6b', c2: '#8c2f14', r: 0.024, orb: 0.42, sp: 0.055, ph: 4.4 },
      { name: '목성', c1: '#ffe1a8', c2: '#a4743a', r: 0.040, orb: 0.55, sp: 0.038, ph: 0.9, bands: true },
      { name: '토성', c1: '#ffeec2', c2: '#b39257', r: 0.033, orb: 0.68, sp: 0.026, ph: 5.4, ring: true }
    ];

    function build() {
      S = Math.min(W, H);
      stars = [];
      var n = Math.round((W * H) / 6200);
      for (var i = 0; i < n; i++) {
        stars.push({
          x: rnd(0, W), y: rnd(0, H),
          r: rnd(0.4, 1.6), a: rnd(0.25, 1),
          ph: rnd(0, TAU), sp: rnd(0.5, 2.2),
          c: pick(['#ffffff', '#ffffff', '#cfe4ff', '#ffe9c9', '#d8f0ff'])
        });
      }
      /* 은하수 띠 */
      band = [];
      var bn = Math.round((W * H) / 2000);
      for (var j = 0; j < bn; j++) {
        var u = Math.random();
        var bx = lerp(W * 0.04, W * 0.96, u) + rnd(-W * 0.05, W * 0.05);
        var by = lerp(H * 0.06, H * 0.94, u) + rnd(-H * 0.11, H * 0.11);
        band.push({ x: bx, y: by, r: rnd(0.3, 0.9), a: rnd(0.22, 0.8), ph: rnd(0, TAU) });
      }
      /* 성운 덩어리 — 깊고 몽환적인 색 */
      nebula = [
        { x: 0.24, y: 0.30, r: 0.48, c: '#6b3fd4', a: 0.46, sp: 0.11 },
        { x: 0.70, y: 0.20, r: 0.40, c: '#2a6fd4', a: 0.38, sp: 0.09 },
        { x: 0.52, y: 0.62, r: 0.55, c: '#9b2fb0', a: 0.36, sp: 0.07 },
        { x: 0.86, y: 0.70, r: 0.38, c: '#148aa8', a: 0.34, sp: 0.13 },
        { x: 0.10, y: 0.76, r: 0.34, c: '#3f5fd0', a: 0.34, sp: 0.10 },
        { x: 0.44, y: 0.16, r: 0.26, c: '#c05fd8', a: 0.28, sp: 0.15 },
        { x: 0.62, y: 0.86, r: 0.30, c: '#1f5fbf', a: 0.26, sp: 0.12 }
      ];
      planets = PLANETS.map(function (p) { return Object.assign({}, p, { ang: p.ph }); });
      buildNebLayer();
      built = true;
    }

    /* 성운은 매 프레임 새로 그리면 느리다 → 화면 크기가 바뀔 때 한 번만 그려 두고 매 프레임 복사한다 */
    function buildNebLayer() {
      var s = 0.45;
      var cw = Math.max(2, Math.round(W * s)), ch = Math.max(2, Math.round(H * s));
      nebCv.width = cw; nebCv.height = ch;
      var g = nebCv.getContext('2d');
      g.clearRect(0, 0, cw, ch);
      g.globalCompositeOperation = 'lighter';
      var ang = Math.atan2(ch * 0.86, cw * 0.9);
      var cos = Math.cos(ang), sin = Math.sin(ang);
      var mx = cw * 0.5, my = ch * 0.5;
      var i, x, y, r, a, grd, c;

      /* 1) 큰 색 덩어리 — 띠를 따라 보라·파랑·분홍 */
      var blobs = ['#6b3fd4', '#2a6fd4', '#9b2fb0', '#148aa8', '#3f5fd0', '#c05fd8'];
      for (i = 0; i < 9; i++) {
        var t = rnd(-0.9, 0.9);
        var off = gauss() * ch * 0.18;
        x = mx + cos * t * cw * 0.62 - sin * off;
        y = my + sin * t * cw * 0.62 + cos * off;
        r = Math.min(cw, ch) * rnd(0.16, 0.34);
        c = blobs[i % blobs.length];
        grd = g.createRadialGradient(x, y, 0, x, y, r);
        grd.addColorStop(0, rgba(c, 0.38));
        grd.addColorStop(0.4, rgba(c, 0.16));
        grd.addColorStop(1, rgba(c, 0));
        g.fillStyle = grd;
        g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      }

      /* 2) 은하수 띠 — 흐린 빛줄기 */
      var hh = ch * 0.11;
      g.save();
      g.translate(mx, my);
      g.rotate(ang);
      var lg = g.createLinearGradient(0, -hh, 0, hh);
      lg.addColorStop(0, 'rgba(120,150,255,0)');
      lg.addColorStop(0.42, 'rgba(160,185,255,0.07)');
      lg.addColorStop(0.5, 'rgba(230,238,255,0.16)');
      lg.addColorStop(0.58, 'rgba(160,185,255,0.07)');
      lg.addColorStop(1, 'rgba(120,150,255,0)');
      g.fillStyle = lg;
      g.fillRect(-cw, -hh, cw * 2, hh * 2);
      g.restore();

      /* 3) 띠를 따라 흐트러진 작은 성운 알갱이 — 구름 같은 결 */
      var pal = ['#7a44ff', '#3d6fff', '#c04fd8', '#2fa8d8', '#8f5cff', '#ff8ad8'];
      for (i = 0; i < 1000; i++) {
        var u = rnd(-1, 1);
        var d = gauss() * ch * 0.15;
        x = mx + cos * u * cw * 0.78 - sin * d;
        y = my + sin * u * cw * 0.78 + cos * d;
        r = Math.min(cw, ch) * rnd(0.015, 0.075) * (1 - Math.abs(u) * 0.45);
        a = rnd(0.025, 0.10) * (1 - Math.abs(u) * 0.55);
        c = pal[(Math.random() * pal.length) | 0];
        grd = g.createRadialGradient(x, y, 0, x, y, r);
        grd.addColorStop(0, rgba(c, a));
        grd.addColorStop(1, rgba(c, 0));
        g.fillStyle = grd;
        g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      }
      nebBuilt = true;
    }

    function drawNebLayer(t, dim) {
      if (!nebBuilt) buildNebLayer();
      if (!nebCv.width) return;
      ctx.save();
      ctx.globalAlpha = 0.95 * dim;
      var k = 1 + 0.012 * Math.sin(t * 0.16);
      ctx.translate(W / 2, H / 2);
      ctx.scale(k, k);
      ctx.translate(-W / 2, -H / 2);
      ctx.drawImage(nebCv, 0, 0, W, H);
      ctx.restore();
    }

    function drawStars(t, dim) {
      ctx.save();
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        var tw = 0.55 + 0.45 * Math.sin(t * s.sp + s.ph);
        ctx.globalAlpha = s.a * tw * dim;
        ctx.fillStyle = s.c;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, TAU);
        ctx.fill();
        if (s.r > 1.25 && tw > 0.85) drawGlow(ctx, s.c, s.x, s.y, s.r * 9, 0.5 * tw * dim);
      }
      ctx.globalAlpha = 1;
      for (var j = 0; j < band.length; j++) {
        var b = band[j];
        ctx.globalAlpha = b.a * dim * (0.6 + 0.4 * Math.sin(t * 0.8 + b.ph));
        ctx.fillStyle = '#dfe9ff';
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    function drawHaze(t, dim) {
      /* 은하수 띠 — 별이 모인 방향을 따라가는 흐린 띠 */
      var ang = Math.atan2(H * 0.86, W * 0.90);
      var len = Math.hypot(W * 0.92, H * 0.88) * 0.62;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(W * 0.5, H * 0.5);
      ctx.rotate(ang);
      var hh = S * (0.10 + 0.01 * Math.sin(t * 0.25));
      var g = ctx.createLinearGradient(0, -hh, 0, hh);
      g.addColorStop(0, 'rgba(120,150,255,0)');
      g.addColorStop(0.42, 'rgba(170,190,255,' + (0.08 * dim) + ')');
      g.addColorStop(0.5, 'rgba(225,235,255,' + (0.16 * dim) + ')');
      g.addColorStop(0.58, 'rgba(170,190,255,' + (0.08 * dim) + ')');
      g.addColorStop(1, 'rgba(120,150,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-len, -hh, len * 2, hh * 2);
      ctx.restore();
    }

    function drawNebula(t, dim) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (var i = 0; i < nebula.length; i++) {
        var n = nebula[i];
        var cxx = W * n.x + Math.sin(t * n.sp + i) * W * 0.012;
        var cyy = H * n.y + Math.cos(t * n.sp * 0.8 + i) * H * 0.018;
        var rr = S * n.r * (0.94 + 0.06 * Math.sin(t * n.sp * 1.7 + i));
        var grd = ctx.createRadialGradient(cxx, cyy, 0, cxx, cyy, rr);
        grd.addColorStop(0, rgba(n.c, n.a * dim));
        grd.addColorStop(0.28, rgba(n.c, n.a * 0.62 * dim));
        grd.addColorStop(0.62, rgba(n.c, n.a * 0.22 * dim));
        grd.addColorStop(1, rgba(n.c, 0));
        ctx.fillStyle = grd;
        ctx.beginPath();
        ctx.arc(cxx, cyy, rr, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    function drawPlanet(p, x, y, R, dim, t) {
      ctx.save();
      /* 빛무리 */
      drawGlow(ctx, p.c1, x, y, R * 2.6, 0.36 * dim);

      if (p.ring) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(-0.42);
        ctx.scale(1, 0.34);
        ctx.beginPath();
        ctx.arc(0, 0, R * 1.85, 0, TAU);
        ctx.strokeStyle = 'rgba(255,238,194,' + (0.55 * dim) + ')';
        ctx.lineWidth = R * 0.30;
        ctx.stroke();
        ctx.restore();
      }

      var grd = ctx.createRadialGradient(x - R * 0.35, y - R * 0.38, R * 0.1, x, y, R * 1.05);
      grd.addColorStop(0, shade(p.c1, 0.45));
      grd.addColorStop(0.55, p.c1);
      grd.addColorStop(1, p.c2);
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(x, y, R, 0, TAU);
      ctx.fill();

      if (p.bands) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, R, 0, TAU);
        ctx.clip();
        for (var i = -2; i <= 2; i++) {
          ctx.globalAlpha = 0.13 * dim;
          ctx.fillStyle = i % 2 ? shade(p.c2, -0.25) : '#fff6de';
          ctx.beginPath();
          ctx.ellipse(x, y + i * R * 0.30, R * 1.02, R * 0.13, 0, 0, TAU);
          ctx.fill();
        }
        /* 대적점 */
        ctx.globalAlpha = 0.5 * dim;
        ctx.fillStyle = '#c4593a';
        ctx.beginPath();
        ctx.ellipse(x + R * 0.28, y + R * 0.34, R * 0.24, R * 0.13, -0.2, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      if (p.name === '화성') {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, R, 0, TAU);
        ctx.clip();
        ctx.globalAlpha = 0.22 * dim;
        ctx.fillStyle = '#6d2410';
        ctx.beginPath();
        ctx.ellipse(x - R * 0.3, y + R * 0.2, R * 0.45, R * 0.3, 0.4, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      if (p.moon) {
        /* 지구의 달 */
        var ma = t * 0.9;
        var mx = x + Math.cos(ma) * R * 1.85;
        var my = y + Math.sin(ma) * R * 0.62;
        ctx.globalAlpha = dim;
        ctx.fillStyle = '#d9d9e2';
        ctx.beginPath();
        ctx.arc(mx, my, Math.max(2, R * 0.24), 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (p.name === '지구') {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, R, 0, TAU);
        ctx.clip();
        ctx.globalAlpha = 0.85 * dim;
        ctx.fillStyle = '#39a86b';
        ctx.beginPath();
        ctx.ellipse(x - R * 0.28, y - R * 0.18, R * 0.46, R * 0.30, 0.5, 0, TAU);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(x + R * 0.38, y + R * 0.34, R * 0.32, R * 0.22, -0.4, 0, TAU);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(x + R * 0.1, y + R * 0.62, R * 0.30, R * 0.16, 0.2, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.22 * dim;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(x - R * 0.1, y + R * 0.1, R * 0.55, R * 0.10, 0.6, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    function drawLabel(txt, x, y, dim, fs) {
      ctx.save();
      ctx.globalAlpha = 0.82 * dim;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.font = '400 ' + Math.round(fs) + 'px "Jua","Apple SD Gothic Neo","Noto Sans KR",sans-serif';
      ctx.shadowColor = 'rgba(0,0,0,.9)';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#dbe9ff';
      ctx.fillText(txt, x, y);
      ctx.restore();
    }

    function drawMeteor(m, dim) {
      var p = m.age / m.life;
      var a = Math.sin(Math.PI * clamp(p, 0, 1)) * dim;
      var x = m.x + m.vx * m.age;
      var y = m.y + m.vy * m.age;
      var lg = ctx.createLinearGradient(x, y, x - m.vx * 0.16, y - m.vy * 0.16);
      lg.addColorStop(0, 'rgba(255,255,255,' + (0.95 * a) + ')');
      lg.addColorStop(0.35, 'rgba(160,215,255,' + (0.55 * a) + ')');
      lg.addColorStop(1, 'rgba(120,170,255,0)');
      ctx.strokeStyle = lg;
      ctx.lineWidth = m.w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - m.vx * 0.16, y - m.vy * 0.16);
      ctx.stroke();
      drawGlow(ctx, '#dff1ff', x, y, m.w * 4, a * 0.7);
    }

    function spawnMeteor(now, big) {
      var fromLeft = Math.random() < 0.5;
      var sp = rnd(600, 1100) * (big ? 1.2 : 1);
      var ang = rnd(0.35, 0.9) * (fromLeft ? 1 : -1);
      meteors.push({
        x: fromLeft ? rnd(-0.1 * W, W * 0.55) : rnd(W * 0.45, W * 1.1),
        y: rnd(-H * 0.05, H * 0.35),
        vx: Math.cos(ang) * sp * (fromLeft ? 1 : -1) * (fromLeft ? 1 : 1),
        vy: Math.sin(ang) * sp,
        age: 0, life: rnd(0.9, 1.5), w: rnd(1.6, 3.4)
      });
    }

    function drawRocket(t, dim) {
      if (!rocketFx) return;
      var p = rocketFx.age / rocketFx.life;
      if (p > 1) { rocketFx = null; return; }
      var x = lerp(-W * 0.15, W * 1.15, p);
      var y = H * 0.82 - Math.sin(p * Math.PI) * H * 0.55;
      var ang = -0.55 + p * 0.5;
      var s = S * 0.075;

      ctx.save();
      /* 연기 꼬리 */
      for (var i = 1; i <= 14; i++) {
        var q = Math.max(0, p - i * 0.018);
        var px = lerp(-W * 0.15, W * 1.15, q);
        var py = H * 0.82 - Math.sin(q * Math.PI) * H * 0.55;
        drawGlow(ctx, i % 3 ? '#ffb347' : '#7ec8ff', px, py, s * (0.5 + i * 0.10), (1 - i / 15) * 0.45 * dim);
      }
      ctx.translate(x, y);
      ctx.rotate(ang);
      /* 몸통 */
      ctx.fillStyle = '#f3f6ff';
      ctx.beginPath();
      ctx.moveTo(s * 0.7, 0);
      ctx.quadraticCurveTo(s * 0.2, -s * 0.26, -s * 0.55, -s * 0.18);
      ctx.lineTo(-s * 0.55, s * 0.18);
      ctx.quadraticCurveTo(s * 0.2, s * 0.26, s * 0.7, 0);
      ctx.closePath();
      ctx.fill();
      /* 창 */
      ctx.fillStyle = '#5ac8ff';
      ctx.beginPath();
      ctx.arc(s * 0.18, 0, s * 0.11, 0, TAU);
      ctx.fill();
      /* 날개 */
      ctx.fillStyle = '#ff5d5d';
      ctx.beginPath();
      ctx.moveTo(-s * 0.42, -s * 0.18);
      ctx.lineTo(-s * 0.72, -s * 0.44);
      ctx.lineTo(-s * 0.50, -s * 0.10);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-s * 0.42, s * 0.18);
      ctx.lineTo(-s * 0.72, s * 0.44);
      ctx.lineTo(-s * 0.50, s * 0.10);
      ctx.closePath();
      ctx.fill();
      /* 불꽃 */
      var fl = s * (0.7 + Math.random() * 0.5);
      var fg = ctx.createLinearGradient(-s * 0.5, 0, -s * 0.5 - fl, 0);
      fg.addColorStop(0, 'rgba(255,255,220,0.95)');
      fg.addColorStop(0.4, 'rgba(255,190,60,0.85)');
      fg.addColorStop(1, 'rgba(255,80,0,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(-s * 0.55, -s * 0.16);
      ctx.lineTo(-s * 0.55 - fl, 0);
      ctx.lineTo(-s * 0.55, s * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    function draw(now, dt) {
      var f = fit(cv);
      W = f.w; H = f.h;
      if (!built || Math.abs(S - Math.min(W, H)) > 1) build();

      var t = now / 1000;
      var slow = st.sleep ? 0.28 : 1;
      var dim = st.sleep ? 0.42 : 1;

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);

      drawNebLayer(t, dim);
      drawStars(t * (st.sleep ? 0.4 : 1), dim);

      /* 행성들 */
      var cx = W * 0.5, cy = H * 0.53;
      var base = Math.min(W, H);
      for (var i = 0; i < planets.length; i++) {
        var p = planets[i];
        p.ang += dt * p.sp * slow;
        var rx = base * p.orb * (W > H ? 1.0 : 0.8);
        var ry = base * p.orb * 0.38;
        var x = cx + Math.cos(p.ang) * rx;
        var y = cy + Math.sin(p.ang) * ry;
        var R = base * p.r;
        drawPlanet(p, x, y, R, dim, t);
        if (st.labels) drawLabel(p.name, x, y + R * 1.5, dim, Math.max(11, base * 0.030));
      }

      /* 별똥별 */
      if (showerUntil > now) {
        if (Math.random() < 0.55) spawnMeteor(now, true);
      } else if (!st.sleep || Math.random() < 0.06) {
        if (now > nextMeteor) {
          nextMeteor = now + rnd(4200, 9000) / slow;
          if (!st.sleep) spawnMeteor(now, false);
        }
      }
      for (var m = meteors.length - 1; m >= 0; m--) {
        var me = meteors[m];
        me.age += dt;
        if (me.age > me.life || me.x + me.vx * me.age > W * 1.4 || me.y + me.vy * me.age > H * 1.3) { meteors.splice(m, 1); continue; }
        drawMeteor(me, dim);
      }

      drawRocket(t, dim);

      /* 은은한 달빛 비네트는 넣지 않는다 — 문에 빛 자국이 남지 않게 */
    }

    return {
      draw: draw,
      rebuild: build,
      rocket: function () { rocketFx = { age: 0, life: 4.2 }; },
      shower: function () { showerUntil = performance.now() + 4200; },
      meteor: function (now) { for (var i = 0; i < 3; i++) spawnMeteor(performance.now() || now, false); }
    };
  })();

  /* ==========================================================================
     6. 🎮 카메라 모션 놀이
     ========================================================================== */
  var Game = (function () {
    var cv = $('#cGame');
    var ctx = cv.getContext('2d');
    var W = 0, H = 0, S = 0;

    var video = $('#cam');
    var mcv = document.createElement('canvas');
    var MW = 72, MH = 54;
    mcv.width = MW; mcv.height = MH;
    var mctx = mcv.getContext('2d', { willReadFrequently: true });
    var grayPrev = new Float32Array(MW * MH);
    var grayNow = new Float32Array(MW * MH);
    var motion = new Float32Array(MW * MH);
    var camReady = false, camTried = false, camStream = null, usingPointer = false;

    var targets = [], parts = [], floats = [];
    var phase = 'idle';        /* idle | count | play | end */
    var score = 0, combo = 0, bestCombo = 0, lastHitAt = 0;
    var roundMs = 60000, startAt = 0, endAt = 0;
    var spawnAt = 0, nextGap = 1300;
    var shake = 0;

    var KINDS = [
      { ch: '⭐', glow: '#ffd166', w: 4 },
      { ball: true, glow: '#ff6b6b', w: 4 },
      { ch: '👽', glow: '#7dffa8', w: 3 },
      { ch: '🌈', glow: '#8bf6ff', w: 2 },
      { ch: '🥚', glow: '#c9a7ff', w: 2 },
      { ch: '🎁', glow: '#ff9ae0', w: 2 },
      { ch: '👻', glow: '#b7e4ff', w: 2 },
      { ch: '🦖', glow: '#9dff9d', w: 2 }
    ];

    /* ---------------- 소리 (Web Audio, 외부 파일 없음) ---------------- */
    var actx = null;
    function ac() {
      if (!actx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        actx = new AC();
      }
      if (actx.state === 'suspended') actx.resume();
      return actx;
    }
    function tone(f0, f1, dur, type, vol) {
      if (!st.sound) return;
      var a = ac();
      if (!a) return;
      var o = a.createOscillator(), g = a.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f0, a.currentTime);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), a.currentTime + dur);
      g.gain.setValueAtTime(0.0001, a.currentTime);
      g.gain.exponentialRampToValueAtTime(vol || 0.16, a.currentTime + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
      o.connect(g); g.connect(a.destination);
      o.start(); o.stop(a.currentTime + dur + 0.02);
    }
    function sfxPop(mult) { tone(760 + mult * 90, 240, 0.16, 'triangle', 0.16); tone(1500, 900, 0.08, 'sine', 0.06); }
    function sfxTick() { tone(900, 900, 0.05, 'square', 0.05); }
    function sfxEnd() { tone(660, 300, 0.5, 'sine', 0.18); setTimeout(function () { tone(520, 180, 0.6, 'sine', 0.16); }, 160); }
    function sfxStart() { tone(520, 1050, 0.35, 'sine', 0.16); }

    /* ---------------- 카메라 ---------------- */
    function startCamera() {
      if (camReady) return Promise.resolve(true);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.resolve(false);
      camTried = true;
      return navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      }).then(function (stream) {
        camStream = stream;
        video.srcObject = stream;
        var p = video.play();
        if (p && p.catch) p.catch(function () { });
        camReady = true;
        usingPointer = false;
        if ($('#btnPip').classList.contains('on')) video.classList.add('show');
        applyMirror();
        return true;
      }).catch(function () {
        camReady = false;
        return false;
      });
    }
    function stopCamera() {
      if (camStream) { camStream.getTracks().forEach(function (t) { t.stop(); }); camStream = null; }
      camReady = false;
      video.classList.remove('show');
    }
    function applyMirror() {
      video.classList.toggle('nomirror', !st.mirror);
    }

    /* ---------------- 모션 샘플 ---------------- */
    function sampleCam() {
      if (!camReady || video.readyState < 2 || !video.videoWidth) return;
      try {
        mctx.drawImage(video, 0, 0, MW, MH);
      } catch (e) { return; }
      var d;
      try { d = mctx.getImageData(0, 0, MW, MH).data; } catch (e) { return; }
      for (var i = 0, j = 0; i < d.length; i += 4, j++) {
        grayNow[j] = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
      }
      for (var k = 0; k < motion.length; k++) {
        var df = Math.abs(grayNow[k] - grayPrev[k]) / 255;
        motion[k] = df > 0.045 ? df : 0;
      }
      var tmp = grayPrev; grayPrev = grayNow; grayNow = tmp;
    }

    function motionAt(cx, cy, hw, hh) {
      var x0 = clamp(Math.floor((cx - hw) * MW), 0, MW - 1);
      var x1 = clamp(Math.ceil((cx + hw) * MW), 0, MW - 1);
      var y0 = clamp(Math.floor((cy - hh) * MH), 0, MH - 1);
      var y1 = clamp(Math.ceil((cy + hh) * MH), 0, MH - 1);
      var sum = 0, hot = 0, n = 0;
      for (var y = y0; y <= y1; y++) {
        var row = y * MW;
        for (var x = x0; x <= x1; x++) {
          var v = motion[row + x];
          sum += v;
          if (v > 0.085) hot++;
          n++;
        }
      }
      return n ? { avg: sum / n, hot: hot / n } : { avg: 0, hot: 0 };
    }

    /* ---------------- 타겟 ---------------- */
    function spawn() {
      var total = 0, i;
      for (i = 0; i < KINDS.length; i++) total += KINDS[i].w;
      var r = Math.random() * total, acc = 0, kind = KINDS[0];
      for (i = 0; i < KINDS.length; i++) { acc += KINDS[i].w; if (r <= acc) { kind = KINDS[i]; break; } }

      var R = clamp(S * 0.085, 42, 120);
      var rad = R / Math.min(W, H) * 1.6;
      var x = rnd(W * 0.12 + R, W * 0.88 - R);
      var y = rnd(H * 0.24 + R, H * 0.78 - R);

      /* 너무 가까이 겹치지 않게 한 번만 밀어 본다 */
      for (i = 0; i < targets.length; i++) {
        var d = Math.hypot(targets[i].x - x, targets[i].y - y);
        if (d < R * 2.1) { y = y > H / 2 ? y + R * 1.3 : y - R * 1.3; break; }
      }

      targets.push({
        kind: kind, x: x, y: y, r: R * rnd(0.86, 1.12),
        born: performance.now(), life: rnd(2400, 3400),
        ph: rnd(0, TAU), hit: false
      });
    }

    function hitTarget(tg, mult) {
      tg.hit = true;
      var gain = 10 * mult;
      score += gain;
      combo++;
      bestCombo = Math.max(bestCombo, combo);
      lastHitAt = performance.now();
      sfxPop(mult);

      /* 파티클 */
      for (var i = 0; i < 18; i++) {
        var a = rnd(0, TAU), sp = rnd(80, 420);
        parts.push({
          x: tg.x, y: tg.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          r: rnd(2, 6), life: rnd(0.35, 0.8), age: 0, c: tg.kind.glow
        });
      }
      floats.push({ x: tg.x, y: tg.y, txt: '+' + gain, age: 0, life: 0.9, c: '#ffe9a8' });
      if (combo >= 3 && combo % 3 === 0) {
        floats.push({ x: tg.x, y: tg.y - tg.r * 0.9, txt: '콤보 ' + combo + '!', age: 0, life: 1.2, c: '#ffd166', big: true });
        showCombo(combo);
      }
      shake = Math.min(14, shake + 6);
      publishScore();
    }

    function showCombo(n) {
      var el = $('#gCombo');
      el.textContent = '콤보 ' + n;
      el.classList.remove('pop');
      void el.offsetWidth;
      el.classList.add('pop');
      clearTimeout(showCombo._t);
      showCombo._t = setTimeout(function () { el.classList.remove('pop'); }, 700);
    }

    var scorePubAt = 0;
    function publishScore() {
      var now = performance.now();
      if (now - scorePubAt < 400) return;
      scorePubAt = now;
      game.score = score;
      publish();
    }

    /* ---------------- 라운드 ---------------- */
    function enter() {
      if (phase === 'idle') {
        $('#gameStart').classList.remove('hidden');
        $('#gameEnd').classList.add('hidden');
      }
      $('#hud').classList.toggle('ing', phase === 'play' || phase === 'count');
      $('#gameTools').classList.toggle('ing', phase === 'play' || phase === 'count');
      if (camReady) video.classList.add('show');
    }
    function leave() {
      if (phase === 'play' || phase === 'count') stop();
      $('#hud').classList.remove('ing');
      $('#gameTools').classList.remove('ing');
      $('#gameStart').classList.add('hidden');
      $('#gameEnd').classList.add('hidden');
    }

    function start(withCam) {
      if (phase === 'count' || phase === 'play') stop();
      score = 0; combo = 0; bestCombo = 0;
      targets = []; parts = []; floats = [];
      game.score = 0;
      $('#gScore').textContent = '0';
      $('#gameStart').classList.add('hidden');
      $('#gameEnd').classList.add('hidden');
      $('#hud').classList.add('ing');
      $('#gameTools').classList.add('ing');
      publish();

      var begin = function () {
        phase = 'count';
        countdown(function () {
          phase = 'play';
          game.running = true;
          startAt = performance.now();
          endAt = startAt + roundMs;
          nextGap = 1250;
          spawnAt = startAt;
          sfxStart();
          publish();
        });
      };

      if (withCam) {
        toast('카메라를 켜는 중…');
        startCamera().then(function (ok) {
          if (ok) { toast('카메라 준비 완료! 손을 흔들어 봐'); begin(); }
          else {
            usingPointer = true;
            toast('카메라를 켤 수 없어서 손가락·마우스로 노는 모드야');
            begin();
          }
        });
      } else {
        if (camReady) { /* 이미 카메라가 켜져 있으면 그대로 쓴다 */ }
        else usingPointer = true;
        begin();
      }
    }

    function countdown(done) {
      var el = $('#gameCount');
      var n = 3;
      function step() {
        if (n === 0) {
          el.textContent = 'GO!';
          el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
          setTimeout(done, 620);
          return;
        }
        el.textContent = String(n);
        el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
        sfxTick();
        n--;
        setTimeout(step, 700);
      }
      step();
    }

    function stop() {
      phase = 'idle';
      game.running = false;
      $('#hud').classList.remove('ing');
      $('#gameTools').classList.remove('ing');
      targets = [];
      publish();
    }

    function endRound() {
      phase = 'end';
      game.running = false;
      game.score = score;
      if (score > game.best) { game.best = score; LS.set('best', game.best); }
      $('#endScore').textContent = String(score);
      $('#endBest').textContent = '최고 기록 ' + game.best + '점' + (score >= game.best && score > 0 ? ' · 오늘 최고!' : '');
      $('#endEmoji').textContent = score >= 150 ? '🏆' : (score >= 80 ? '🎉' : '🌈');
      $('#endTitle').textContent = score >= 150 ? '대단해! 최고 기록!' : '60초 끝!';
      $('#gameEnd').classList.remove('hidden');
      $('#hud').classList.remove('ing');
      $('#gameTools').classList.remove('ing');
      sfxEnd();
      publish(true);
    }

    function toast(msg) {
      var el = $('#gameToast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(toast._t);
      toast._t = setTimeout(function () { el.classList.remove('show'); }, 2600);
    }

    /* ---------------- 그리기 ---------------- */
    function drawPokeball(x, y, r) {
      ctx.save();
      /* 위쪽 빨강 */
      var g1 = ctx.createLinearGradient(x - r, y - r, x + r, y);
      g1.addColorStop(0, '#ff6a5e');
      g1.addColorStop(1, '#c11f1f');
      ctx.beginPath();
      ctx.arc(x, y, r, Math.PI, 0);
      ctx.fillStyle = g1;
      ctx.fill();
      /* 아래쪽 흰색 */
      var g2 = ctx.createLinearGradient(x - r, y, x + r, y + r);
      g2.addColorStop(0, '#ffffff');
      g2.addColorStop(1, '#c9cfdd');
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI);
      ctx.fillStyle = g2;
      ctx.fill();
      /* 검정 테두리와 띠 */
      ctx.strokeStyle = '#12151c';
      ctx.lineWidth = Math.max(2, r * 0.13);
      ctx.beginPath();
      ctx.moveTo(x - r, y);
      ctx.lineTo(x + r, y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.stroke();
      /* 가운데 버튼 */
      ctx.beginPath();
      ctx.arc(x, y, r * 0.31, 0, TAU);
      ctx.fillStyle = '#12151c';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.19, 0, TAU);
      ctx.fillStyle = '#f5f7fb';
      ctx.fill();
      ctx.restore();
    }

    function drawTarget(tg, now) {
      var el = now - tg.born;
      var p = el / tg.life;
      if (p >= 1) return false;
      var pop = el < 260 ? el / 260 : 1;
      var ease = pop < 1 ? 1 - Math.pow(1 - pop, 3) : 1;
      var fade = p > 0.86 ? (1 - p) / 0.14 : 1;
      var R = tg.r * (0.55 + 0.45 * ease);
      var bob = Math.sin(now / 380 + tg.ph) * R * 0.06;
      var y = tg.y + bob;

      ctx.save();
      ctx.globalAlpha = fade;
      /* 고리 */
      var pulse = 0.5 + 0.5 * Math.sin(now / 260 + tg.ph);
      drawGlow(ctx, tg.kind.glow, tg.x, y, R * 1.9, 0.20 + 0.22 * pulse);
      ctx.beginPath();
      ctx.arc(tg.x, y, R * 1.08, 0, TAU);
      ctx.strokeStyle = rgba(tg.kind.glow, 0.35 + 0.4 * pulse);
      ctx.lineWidth = Math.max(2, R * 0.07);
      ctx.stroke();
      /* 이모지 */
      if (tg.kind.ball) drawPokeball(tg.x, y, R * 0.86);
      else {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = Math.round(R * 1.55) + 'px "Apple Color Emoji","Noto Color Emoji","Segoe UI Emoji",sans-serif';
        ctx.fillText(tg.kind.ch, tg.x, y);
      }
      ctx.restore();
      return true;
    }

    function drawParticles(dt) {
      for (var i = parts.length - 1; i >= 0; i--) {
        var p = parts[i];
        p.age += dt;
        if (p.age >= p.life) { parts.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx *= 0.94; p.vy = p.vy * 0.94 + 260 * dt;
        var a = 1 - p.age / p.life;
        drawGlow(ctx, p.c, p.x, p.y, p.r * 3.4, a * 0.9);
      }
    }

    function drawFloats(dt) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (var i = floats.length - 1; i >= 0; i--) {
        var f = floats[i];
        f.age += dt;
        if (f.age >= f.life) { floats.splice(i, 1); continue; }
        var k = f.age / f.life;
        ctx.globalAlpha = 1 - k;
        ctx.font = '400 ' + Math.round((f.big ? S * 0.055 : S * 0.042)) + 'px "Jua","Apple SD Gothic Neo",sans-serif';
        ctx.fillStyle = f.c;
        ctx.shadowColor = 'rgba(255,200,90,.9)';
        ctx.shadowBlur = 22;
        ctx.fillText(f.txt, f.x, f.y - k * S * 0.10);
        ctx.shadowBlur = 0;
      }
      ctx.restore();
    }

    function draw(now, dt) {
      var f = fit(cv);
      W = f.w; H = f.h; S = Math.min(W, H);

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);

      if (phase === 'play') {
        sampleCam();

        var left = Math.max(0, endAt - now) / 1000;
        game.left = left;
        var secs = Math.ceil(left);
        if (secs !== draw._secs) {
          draw._secs = secs;
          $('#gTime').textContent = String(secs);
          if (secs <= 5 && secs > 0) sfxTick();
        }
        $('#gBar').style.width = (left / (roundMs / 1000) * 100).toFixed(1) + '%';

        /* 생성 */
        nextGap = lerp(1350, 720, clamp((now - startAt) / roundMs, 0, 1));
        if (now >= spawnAt && targets.length < 6) {
          spawn();
          spawnAt = now + nextGap * rnd(0.8, 1.2);
        }

        /* 터뜨림 판정 */
        var thr = lerp(0.075, 0.022, st.sens / 100);
        for (var i = targets.length - 1; i >= 0; i--) {
          var tg = targets[i];
          if (!tg.hit && camReady) {
            var nx = tg.x / W, ny = tg.y / H;
            if (st.mirror) nx = 1 - nx;
            var m = motionAt(nx, ny, (tg.r * 1.15) / W, (tg.r * 1.15) / H);
            if (m.hot > 0.10 && m.avg > thr) hitTarget(tg, 1 + Math.min(4, Math.floor(combo / 4)));
          }
          if (tg.hit) { targets.splice(i, 1); continue; }
          if (now - tg.born > tg.life) {
            targets.splice(i, 1);
            if (combo > 0) { combo = 0; }
            continue;
          }
        }

        ctx.save();
        if (shake > 0.4) {
          ctx.translate(rnd(-shake, shake) * 0.35, rnd(-shake, shake) * 0.35);
          shake *= 0.86;
        }
        for (var j = 0; j < targets.length; j++) drawTarget(targets[j], now);
        ctx.restore();

        drawParticles(dt);
        drawFloats(dt);

        if (now >= endAt) endRound();
      } else {
        drawParticles(dt);
        drawFloats(dt);
        if (phase === 'end' || phase === 'idle') {
          /* 남은 파티클만 */
        }
      }

      $('#gScore').textContent = String(score);
    }

    /* ---------------- 입력(터치/마우스 폴백) ---------------- */
    function pointerHit(clientX, clientY) {
      if (phase !== 'play') return;
      var rect = cv.getBoundingClientRect();
      var x = clientX - rect.left, y = clientY - rect.top;
      for (var i = targets.length - 1; i >= 0; i--) {
        var tg = targets[i];
        if (Math.hypot(tg.x - x, tg.y - y) < tg.r * 1.45) {
          hitTarget(tg, 1 + Math.min(4, Math.floor(combo / 4)));
          targets.splice(i, 1);
          return;
        }
      }
    }
    cv.addEventListener('pointerdown', function (e) { pointerHit(e.clientX, e.clientY); });

    return {
      draw: draw,
      enter: enter,
      leave: leave,
      start: start,
      stop: stop,
      camReady: function () { return camReady; },
      startCamera: startCamera,
      stopCamera: stopCamera,
      applyMirror: applyMirror,
      setPointerMode: function () { usingPointer = true; }
    };
  })();

  /* ==========================================================================
     7. 폰 리모컨 / QR
     ========================================================================== */
  function beamUrl() {
    var url = location.origin + location.pathname;
    return url + '?remote=1' + (room !== 'main' ? '&room=' + room : '');
  }

  function showQr() {
    var url = beamUrl();
    $('#qrUrl').textContent = url;
    var cv = $('#qrCanvas');
    var ctx = cv.getContext('2d');
    try {
      var qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      var n = qr.getModuleCount();
      var pad = 4;
      var size = 300;
      var cell = Math.max(1, Math.floor(size / (n + pad * 2)));
      var total = cell * (n + pad * 2);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size, size);
      var ox = (size - total) / 2, oy = (size - total) / 2;
      ctx.fillStyle = '#000';
      for (var r = 0; r < n; r++) {
        for (var c = 0; c < n; c++) {
          if (qr.isDark(r, c)) ctx.fillRect(ox + (c + pad) * cell, oy + (r + pad) * cell, cell, cell);
        }
      }
    } catch (e) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 300, 300);
      ctx.fillStyle = '#000';
      ctx.font = '18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('QR을 만들지 못했어요', 150, 150);
    }
  }

  /* ---- 리모컨 화면 ---- */
  var Rm = (function () {
    var root = $('#remote');
    var pending = null, pendTimer = null;
    var lastLocal = {};
    var seq = Date.now() % 1000000000;
    var dragKey = null, dragUntil = 0;

    function sendPatch(obj) {
      Object.keys(obj).forEach(function (k) { lastLocal[k] = Date.now(); });
      pending = Object.assign(pending || {}, obj);
      if (pendTimer) return;
      pendTimer = setTimeout(function () {
        pendTimer = null;
        var d = pending; pending = null;
        Sync.write(Sync.cmdUrl, { seq: ++seq, t: Date.now(), type: 'set', data: d });
      }, 90);
    }
    function sendCmd(type, data) {
      Sync.write(Sync.cmdUrl, { seq: ++seq, t: Date.now(), type: type, data: data });
    }

    /* 화면 갱신 */
    function setOut(id, v) { var o = $('#' + id); if (o) o.textContent = v; }
    function setVal(id, v) { var el = $('#' + id); if (el && document.activeElement !== el) el.value = v; }

    function render(s) {
      if (!s) return;
      var now = Date.now();

      /* 연결 표시 */
      var dot = $('#rmDot');
      var fresh = s.ts && (now - s.ts < 25000);
      dot.className = 'dot ' + (fresh ? 'on' : 'wait');

      $$('#remote .rm-mode').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === s.mode); });
      /* 고른 모드의 조절 카드만 보여 준다 */
      $('#cardTree').classList.toggle('hidden', s.mode !== 'tree');
      $('#cardSpace').classList.toggle('hidden', s.mode !== 'space');
      $('#cardGame').classList.toggle('hidden', s.mode !== 'game');

      ['scale', 'sx', 'sy', 'x', 'y', 'snow', 'sens'].forEach(function (k) {
        if (now - (lastLocal[k] || 0) < 1400) return;
        setVal('sl' + k.charAt(0).toUpperCase() + k.slice(1), s[k]);
        setOut('out' + k.charAt(0).toUpperCase() + k.slice(1), k === 'sens' ? sensLabel(s.sens) : s[k]);
      });

      var g = s.game || {};
      $('#rmScore').textContent = String(g.score || 0);
      $('#rmBest').textContent = '최고 ' + (g.best || 0);

      if (now - (lastLocal.sleep || 0) > 1400) $('#tgSleep').classList.toggle('on', !!s.sleep);
      if (now - (lastLocal.labels || 0) > 1400) $('#tgLabels').classList.toggle('on', !!s.labels);
      if (now - (lastLocal.mirror || 0) > 1400) $('#tgMirror').classList.toggle('on', !!s.mirror);
      if (now - (lastLocal.theme || 0) > 1400) {
        $$('#themeSeg button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-theme') === s.theme); });
      }
      $('#rmFoot').textContent = fresh
        ? '빔 화면과 연결됐어요. 버튼을 누르면 바로 바뀝니다.'
        : '빔 화면을 찾는 중… 빔 기기에서 beam 주소를 열어 두세요.';
    }

    function sensLabel(v) { return v < 34 ? '낮음' : (v > 66 ? '높음' : '보통'); }

    function bind() {
      /* 모드 */
      $$('#remote .rm-mode').forEach(function (b) {
        b.addEventListener('click', function () {
          $$('#remote .rm-mode').forEach(function (x) { x.classList.remove('on'); });
          b.classList.add('on');
          lastLocal.mode = Date.now();
          sendPatch({ mode: b.getAttribute('data-mode') });
        });
      });
      /* 슬라이더 */
      var map = {
        slScale: ['scale', 'outScale', function (v) { return v; }],
        slSx: ['sx', 'outSx', function (v) { return v; }],
        slSy: ['sy', 'outSy', function (v) { return v; }],
        slX: ['x', 'outX', function (v) { return v; }],
        slY: ['y', 'outY', function (v) { return v; }],
        slSnow: ['snow', 'outSnow', function (v) { return v; }],
        slSens: ['sens', 'outSens', function (v) { return sensLabel(+v); }]
      };
      Object.keys(map).forEach(function (id) {
        var el = $('#' + id);
        if (!el) return;
        var k = map[id][0], out = map[id][1], fmt = map[id][2];
        el.addEventListener('input', function () {
          var v = +el.value;
          setOut(out, fmt(v));
          var o = {}; o[k] = v;
          sendPatch(o);
        });
      });
      /* 테마 */
      $$('#themeSeg button').forEach(function (b) {
        b.addEventListener('click', function () {
          $$('#themeSeg button').forEach(function (x) { x.classList.remove('on'); });
          b.classList.add('on');
          lastLocal.theme = Date.now();
          sendPatch({ theme: b.getAttribute('data-theme') });
        });
      });
      /* 이벤트 버튼 */
      $$('#remote .act[data-fx]').forEach(function (b) {
        b.addEventListener('click', function () { sendCmd('fx', { name: b.getAttribute('data-fx') }); });
      });
      /* 토글 */
      function toggle(sel, key) {
        var el = $(sel);
        if (!el) return;
        el.addEventListener('click', function () {
          var on = !el.classList.contains('on');
          el.classList.toggle('on', on);
          lastLocal[key] = Date.now();
          var o = {}; o[key] = on;
          sendPatch(o);
        });
      }
      toggle('#tgSleep', 'sleep');
      toggle('#tgLabels', 'labels');
      toggle('#tgMirror', 'mirror');
      /* 회전·초기화 */
      $('#rmRot').addEventListener('click', function () {
        var cur = Sync.getState() ? Sync.getState().rot : 0;
        sendPatch({ rot: cur ? 0 : 90 });
      });
      $('#rmReset').addEventListener('click', function () {
        setVal('slScale', 100); setOut('outScale', 100);
        setVal('slSx', 100); setOut('outSx', 100);
        setVal('slSy', 100); setOut('outSy', 100);
        setVal('slX', 0); setOut('outX', 0);
        setVal('slY', 0); setOut('outY', 0);
        sendPatch({ scale: 100, sx: 100, sy: 100, x: 0, y: 0, rot: 0 });
      });
      /* 놀이 시작 */
      $('#rmGameStart').addEventListener('click', function () {
        sendPatch({ mode: 'game' });
        setTimeout(function () { sendCmd('game', { action: 'start' }); }, 60);
      });
      /* 링크 복사 */
      $('#rmCopy').addEventListener('click', function () {
        var url = location.href;
        var done = function () { $('#rmCopy').textContent = '복사됨!'; setTimeout(function () { $('#rmCopy').textContent = '링크 복사'; }, 1600); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { prompt('주소를 복사하세요', url); });
        else prompt('주소를 복사하세요', url);
      });
    }

    return {
      start: function () {
        root.classList.add('on');
        $$('.stage').forEach(function (s) { s.classList.remove('on'); });
        $('#menu').classList.add('hide');
        bind();
        Sync.watchState(render);
      },
      render: render
    };
  })();

  /* ==========================================================================
     8. 빔 화면 입력 · 메뉴 · 전체화면
     ========================================================================== */
  function showMenu() {
    var m = $('#menu');
    if (isRemote) return;
    m.classList.remove('hide');
    document.body.classList.remove('idle');
    clearTimeout(menuTimer);
    clearTimeout(idleTimer);
    menuTimer = setTimeout(function () { m.classList.add('hide'); }, 3200);
    idleTimer = setTimeout(function () { document.body.classList.add('idle'); }, 4200);
  }

  var wakeLock = null;
  function requestWake() {
    if (!('wakeLock' in navigator) || !navigator.wakeLock) return;
    navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; }).catch(function () { });
  }

  function bindGlobal() {
    /* 메뉴 */
    $$('#menu .mbtn[data-go]').forEach(function (b) {
      b.addEventListener('click', function () {
        var go = b.getAttribute('data-go');
        setMode(go);
        showMenu();
        if (isRemote) return;
      });
    });

    $('#btnFull').addEventListener('click', function () {
      var el = document.documentElement;
      if (!document.fullscreenElement) {
        if (el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).catch(function () { });
      } else {
        document.exitFullscreen && document.exitFullscreen();
      }
      showMenu();
    });

    /* 마우스·터치가 움직이면 메뉴가 다시 뜬다 */
    ['mousemove', 'pointerdown', 'touchstart', 'keydown'].forEach(function (ev) {
      window.addEventListener(ev, function () {
        showMenu();
        requestWake();
      }, { passive: true });
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { requestWake(); showMenu(); }
    });

    /* 놀이 도구 */
    $('#btnMirror').addEventListener('click', function () {
      st.mirror = !st.mirror;
      $('#btnMirror').classList.toggle('on', st.mirror);
      Game.applyMirror();
      LS.set('mirror', st.mirror);
      publish(true);
    });
    $('#btnSens').addEventListener('click', function () {
      st.sens = st.sens < 34 ? 50 : (st.sens < 67 ? 100 : 0);
      $('#btnSens').textContent = '민감도 ' + (st.sens < 34 ? '낮음' : (st.sens > 66 ? '높음' : '보통'));
      LS.set('sens', st.sens);
      publish(true);
    });
    $('#btnPip').addEventListener('click', function () {
      var on = !$('#btnPip').classList.contains('on');
      $('#btnPip').classList.toggle('on', on);
      $('#cam').classList.toggle('show', on && Game.camReady());
      if (on && !Game.camReady()) toastGame('카메라가 꺼져 있어요');
    });
    $('#btnSound').addEventListener('click', function () {
      st.sound = !st.sound;
      $('#btnSound').classList.toggle('on', st.sound);
      $('#btnSound').textContent = st.sound ? '🔊 소리' : '🔇 무음';
      LS.set('sound', st.sound);
      publish(true);
    });

    /* 놀이 시작 카드 */
    $('#btnCamStart').addEventListener('click', function () { Game.start(true); });
    $('#btnPointerStart').addEventListener('click', function () { Game.start(false); });
    $('#btnAgain').addEventListener('click', function () { Game.start(false); });
    $('#btnGameMenu').addEventListener('click', function () { setMode('tree'); });

    $('#btnQrSelf').addEventListener('click', function () {
      location.href = beamUrl();
    });

    /* 화면 크기 바뀌면 다시 그리기 */
    window.addEventListener('resize', function () {
      if (st.mode === 'tree') Tree.refresh();
    });
  }

  function toastGame(msg) {
    var el = $('#gameToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastGame._t);
    toastGame._t = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  /* ==========================================================================
     9. 메인 루프
     ========================================================================== */
  var lastT = 0;
  function logErr(e) {
    if (window.__beam) window.__beam.errors.push(String((e && e.message) || e));
    try { console.error('[beam]', e); } catch (x) { }
  }
  function loop(now) {
    requestAnimationFrame(loop);
    var dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0.016;
    lastT = now;
    if (document.hidden) return;

    try {
      if (st.mode === 'tree') Tree.draw(now, dt);
      else if (st.mode === 'space') Space.draw(now, dt);
      else if (st.mode === 'game') Game.draw(now, dt);
    } catch (e) { logErr(e); }
  }

  /* ==========================================================================
     10. 시작
     ========================================================================== */
  function boot() {
    if (isRemote) {
      Rm.start();
      return;
    }

    $('#menu').classList.remove('hide');
    applyTransform();
    Tree.boot();
    Space.rebuild && Space.rebuild();
    setMode(st.mode, true);
    bindGlobal();

    $('#btnMirror').classList.toggle('on', st.mirror);
    $('#btnSound').classList.toggle('on', st.sound);
    $('#btnSound').textContent = st.sound ? '🔊 소리' : '🔇 무음';
    $('#btnSens').textContent = '민감도 ' + (st.sens < 34 ? '낮음' : (st.sens > 66 ? '높음' : '보통'));
    $$('#themeSeg button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-theme') === st.theme); });
    $('#tgSleep').classList.toggle('on', st.sleep);
    $('#tgLabels').classList.toggle('on', st.labels);
    $('#tgMirror').classList.toggle('on', st.mirror);

    /* 폰 명령 듣기 */
    Sync.watchCmd(handleCommand);
    publish(true);
    setInterval(function () { if (st.mode !== 'game') publish(true); }, 8000);

    showMenu();
    requestAnimationFrame(loop);

    /* 폰 리모컨 패널은 빔 화면에서 쓰지 않지만, QR 화면에서 열 수 있게 해 둔다 */
    $('#remote').classList.remove('on');
  }

  /**/
  /* 디버깅·점검용 손잡이 (앱 동작에는 영향 없음) */
  window.__beam = { st: st, game: game, setMode: setMode, Tree: Tree, Space: Space, Game: Game, Sync: Sync, errors: [] };
  window.addEventListener('error', function (e) { window.__beam.errors.push(String((e && e.message) || e)); });
  window.addEventListener('unhandledrejection', function (e) { window.__beam.errors.push('rejection: ' + String(e && e.reason)); });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

})();
