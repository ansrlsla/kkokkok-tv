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
    mode: 'tree',          /* tree | space | game | map | qr */
    scale: 100,            /* 30 ~ 150 */
    sx: 100, sy: 100,      /* 가로·세로 비율 60 ~ 160 */
    x: 0, y: 0,            /* -45 ~ 45 (%) */
    rot: 0,                /* 0 | 90 */
    snow: 60,              /* 0 ~ 100 */
    theme: 'cane',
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
  /* 새 트리(캔디케인 리본)를 한 번은 보게 — 이후엔 고른 테마를 그대로 존중 */
  if (!LS.get('caneDefault', false)) {
    st.theme = 'cane';
    LS.set('theme', 'cane');
    LS.set('caneDefault', true);
  }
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
  if (initialMode && ['tree', 'space', 'game', 'map', 'qr'].indexOf(initialMode) >= 0) st.mode = initialMode;

  /* ==========================================================================
     2. 화면 전환 · 변형(크기/위치/회전)
     ========================================================================== */
  var STAGES = { tree: '#stageTree', space: '#stageSpace', game: '#stageGame', map: '#stageMap', qr: '#stageQr' };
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
    if (m === 'map') Map.enter(); else Map.leave();
    if (m === 'qr') showQr();

    /* 🙈 도구·메뉴 숨김은 매핑 화면에서만 — 다른 화면으로 나가면 메뉴는 다시 보인다 */
    var mnEl = $('#menu');
    if (mnEl) {
      var keepOff = m === 'map' && document.body.classList.contains('tools-off');
      mnEl.classList.toggle('off', keepOff);
      if (!keepOff) mnEl.classList.remove('hide');
    }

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
      mapContent: Map.content(), mapEdit: Map.isEditing(), mapToolsOff: Map.toolsOff(),
      mapPts: Map.points(), ytUrl: Map.ytUrl(), ytId: Map.ytId(),
      mapLayers: Map.summary(), mapActive: Map.activeId(),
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
      if (typeof d.mapContent === 'string') Map.setContent(d.mapContent, true);
      if (typeof d.mapEdit === 'boolean') Map.setEdit(d.mapEdit, true);
      if (typeof d.mapActive === 'string' && d.mapActive) Map.selectLayer(d.mapActive, true);
      if (typeof d.ytUrl === 'string' && d.ytUrl) Map.setYouTube(d.ytUrl, true);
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

    if (cmd.type === 'map') {
      if (st.mode !== 'map') setMode('map', true);
      if (typeof d.url === 'string' && d.url) Map.setYouTube(d.url, true);
      else if (typeof d.content === 'string') Map.setContent(d.content, true);
      else if (typeof d.edit === 'boolean') Map.setEdit(d.edit, true);
      else if (d.action) Map.cmd(d);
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
     3.5 🍬 캔디케인 문틀 + 3D 리본 트리 (빔테리어 기본값)
     --------------------------------------------------------------------------
     · 문틀 가장자리에 빨강·초록·흰색 대각선 캔디케인 프레임
     · 가운데에 3D 나선 리본이 빙글빙글 감겨 올라가는 트리 (골드·레드)
     · 꼭대기에 강한 골드 스타 글로우
     · 매핑 모드에서도 같은 장면을 그려 문틀에 4점을 맞추면 테두리까지 맞는다
     ========================================================================== */
  var CaneScene = (function () {
    function mix(h1, h2, t) {
      var a = hexRgb(h1), b = hexRgb(h2);
      return '#' +
        ('0' + Math.round(lerp(a[0], b[0], t)).toString(16)).slice(-2) +
        ('0' + Math.round(lerp(a[1], b[1], t)).toString(16)).slice(-2) +
        ('0' + Math.round(lerp(a[2], b[2], t)).toString(16)).slice(-2);
    }

    function roundRectPath(g, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      g.beginPath();
      g.moveTo(x + r, y);
      g.lineTo(x + w - r, y);
      g.quadraticCurveTo(x + w, y, x + w, y + r);
      g.lineTo(x + w, y + h - r);
      g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      g.lineTo(x + r, y + h);
      g.quadraticCurveTo(x, y + h, x, y + h - r);
      g.lineTo(x, y + r);
      g.quadraticCurveTo(x, y, x + r, y);
      g.closePath();
    }

    /* 캔디케인 줄무늬 패턴 — 캔버스마다 한 번 만들어 재사용 */
    function canePattern(g) {
      if (g.__canePat) return g.__canePat;
      var c = document.createElement('canvas');
      c.width = c.height = 56;
      var p = c.getContext('2d');
      p.fillStyle = '#f8f4ea';
      p.fillRect(0, 0, 56, 56);
      p.strokeStyle = '#d81f2c';
      p.lineWidth = 13;
      for (var i = -56; i < 112; i += 26) {
        p.beginPath(); p.moveTo(i, 56); p.lineTo(i + 56, 0); p.stroke();
      }
      p.strokeStyle = '#1d8a4b';
      p.lineWidth = 8;
      for (var j = -70; j < 126; j += 52) {
        p.beginPath(); p.moveTo(j, 56); p.lineTo(j + 56, 0); p.stroke();
      }
      /* 살짝 도톰하게 — 가장자리 음영 */
      var shadeG = p.createLinearGradient(0, 0, 56, 56);
      shadeG.addColorStop(0, 'rgba(255,255,255,.22)');
      shadeG.addColorStop(0.5, 'rgba(0,0,0,0)');
      shadeG.addColorStop(1, 'rgba(0,0,0,.30)');
      p.fillStyle = shadeG;
      p.fillRect(0, 0, 56, 56);
      g.__canePat = g.createPattern(c, 'repeat');
      return g.__canePat;
    }

    /* 화면 가장자리를 따라 두르는 캔디케인 문틀 */
    function frame(g, W, H, S, t, edge) {
      var lw = Math.max(11, Math.min(W, H) * 0.030);
      /* 매핑 모드에서는 사탕 줄이 틀 가장자리에 딱 붙어 문틀을 덮도록 */
      var padX = edge ? lw * 0.52 : Math.max(16, S * 0.050);
      var padY = edge ? lw * 0.52 : Math.max(14, S * 0.046);
      var x0 = padX, y0 = padY, x1 = W - padX, y1 = H - padY;
      var r = Math.min(W, H) * 0.075;

      /* 바깥 번짐 — 문틀이 살아 있게 */
      g.save();
      g.globalCompositeOperation = 'lighter';
      roundRectPath(g, x0, y0, x1 - x0, y1 - y0, r);
      g.lineWidth = lw * 2.4;
      g.strokeStyle = 'rgba(255, 92, 92, .055)';
      g.stroke();
      g.restore();

      /* 그림자(입체감) */
      roundRectPath(g, x0, y0, x1 - x0, y1 - y0, r);
      g.lineWidth = lw + Math.max(4, S * 0.010);
      g.strokeStyle = 'rgba(0,0,0,.85)';
      g.stroke();

      /* 줄무늬 본체 */
      roundRectPath(g, x0, y0, x1 - x0, y1 - y0, r);
      g.lineWidth = lw;
      g.strokeStyle = canePattern(g);
      g.stroke();

      /* 위쪽 하이라이트 — 둥근 캔디 표면 */
      g.save();
      g.globalAlpha = 0.22;
      roundRectPath(g, x0 - lw * 0.14, y0 - lw * 0.14, x1 - x0, y1 - y0, r);
      g.lineWidth = lw * 0.26;
      g.strokeStyle = '#ffffff';
      g.stroke();
      g.restore();

      /* 안쪽 어두운 선 — 벽에 붙은 느낌 */
      g.save();
      g.globalAlpha = 0.5;
      roundRectPath(g, x0 + lw * 0.46, y0 + lw * 0.46, x1 - x0 - lw * 0.92, y1 - y0 - lw * 0.92, r * 0.9);
      g.lineWidth = Math.max(1.4, lw * 0.08);
      g.strokeStyle = 'rgba(0,0,0,.9)';
      g.stroke();
      g.restore();
    }

    /* 별 — 강한 골드 글로우 */
    function star(g, x, y, R, t) {
      var pulse = 0.80 + 0.20 * Math.sin(t * 2.0);
      drawGlow(g, '#ffd98a', x, y, R * 6.0 * pulse, 0.34);
      drawGlow(g, '#fff3c4', x, y, R * 2.6 * pulse, 0.55);

      g.save();
      g.translate(x, y);
      g.beginPath();
      for (var i = 0; i < 10; i++) {
        var ang = -Math.PI / 2 + i * Math.PI / 5;
        var rr = i % 2 ? R * 0.42 : R;
        var px = Math.cos(ang) * rr, py = Math.sin(ang) * rr;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath();
      var grd = g.createLinearGradient(0, -R, 0, R);
      grd.addColorStop(0, '#fffdf0');
      grd.addColorStop(0.45, '#ffd98a');
      grd.addColorStop(1, '#f0a52e');
      g.fillStyle = grd;
      g.shadowColor = 'rgba(255,205,110,.95)';
      g.shadowBlur = 34 * pulse;
      g.fill();
      g.shadowBlur = 0;
      g.restore();

      /* 십자 빛살 */
      g.save();
      g.globalCompositeOperation = 'lighter';
      var len = R * 4.6 * pulse;
      var lg = g.createLinearGradient(x - len, y, x + len, y);
      lg.addColorStop(0, 'rgba(255,205,110,0)');
      lg.addColorStop(0.5, 'rgba(255,228,160,.75)');
      lg.addColorStop(1, 'rgba(255,205,110,0)');
      g.fillStyle = lg;
      g.fillRect(x - len, y - 1.1, len * 2, 2.2);
      var up = len * 1.2, dn = len * 0.5;
      var lg2 = g.createLinearGradient(x, y - up, x, y + dn);
      lg2.addColorStop(0, 'rgba(255,205,110,0)');
      lg2.addColorStop(up / (up + dn), 'rgba(255,232,170,.7)');
      lg2.addColorStop(1, 'rgba(255,205,110,0)');
      g.fillStyle = lg2;
      g.fillRect(x - 1.1, y - up, 2.2, up + dn);
      g.restore();
    }

    /* 3D 나선 리본 트리 */
    function ribbonTree(g, W, H, S, t) {
      var cx = W * 0.5;
      var baseY = H * 0.845;
      var apexY = H * 0.185;
      var hgt = baseY - apexY;
      var Rmax = Math.min(W * 0.245, hgt * 0.40);
      var turns = 6.0;
      var spin = t * 0.32;
      var segs = 340;
      var bw = hgt * 0.048;          /* 리본 띠의 세로 반폭 */

      /* 트리 뒤 은은한 골드 빛 + 콘 실루엣 */
      drawGlow(g, '#ff9a3c', cx, baseY - hgt * 0.42, hgt * 0.55, 0.10);
      var cone = g.createLinearGradient(0, apexY, 0, baseY);
      cone.addColorStop(0, 'rgba(20, 46, 30, 0)');
      cone.addColorStop(0.55, 'rgba(14, 58, 36, .22)');
      cone.addColorStop(1, 'rgba(8, 40, 24, .34)');
      g.fillStyle = cone;
      g.beginPath();
      g.moveTo(cx, apexY + hgt * 0.02);
      g.quadraticCurveTo(cx + Rmax * 0.62, apexY + hgt * 0.55, cx + Rmax * 1.02, baseY);
      g.lineTo(cx - Rmax * 1.02, baseY);
      g.quadraticCurveTo(cx - Rmax * 0.62, apexY + hgt * 0.55, cx, apexY + hgt * 0.02);
      g.closePath();
      g.fill();

      var parts = [];
      for (var i = 0; i < segs; i++) {
        var u0 = i / segs, u1 = (i + 1) / segs;
        var a0 = u0 * turns * TAU + spin;
        var a1 = u1 * turns * TAU + spin;
        var r0 = Rmax * (1 - u0 * 0.95) + Rmax * 0.03;
        var r1 = Rmax * (1 - u1 * 0.95) + Rmax * 0.03;
        var p0x = cx + Math.cos(a0) * r0, p0y = baseY - hgt * u0;
        var p1x = cx + Math.cos(a1) * r1, p1y = baseY - hgt * u1;
        var depth = Math.sin((a0 + a1) / 2);
        var base = u0 < 0.5 ? mix('#d31f30', '#f26a1c', u0 / 0.5) : mix('#f26a1c', '#ffd35e', (u0 - 0.5) / 0.5);
        parts.push({
          d: depth, u: u0, base: base,
          quad: [
            [p0x, p0y + bw],
            [p0x, p0y - bw],
            [p1x, p1y - bw],
            [p1x, p1y + bw]
          ]
        });
      }
      parts.sort(function (a, b) { return a.d - b.d; });

      for (var k = 0; k < parts.length; k++) {
        var q = parts[k];
        var lit = -0.50 + 0.70 * ((q.d + 1) / 2);
        g.beginPath();
        g.moveTo(q.quad[0][0], q.quad[0][1]);
        g.lineTo(q.quad[1][0], q.quad[1][1]);
        g.lineTo(q.quad[2][0], q.quad[2][1]);
        g.lineTo(q.quad[3][0], q.quad[3][1]);
        g.closePath();
        var col = shade(q.base, lit);
        g.fillStyle = col;
        g.strokeStyle = col;
        g.lineWidth = 1.2;          /* 조각 사이 이음매를 같은 색으로 메운다 */
        g.fill();
        g.stroke();
        /* 리본 윗면 광택 */
        if (q.d > -0.2) {
          g.strokeStyle = 'rgba(255, 244, 214, ' + (0.05 + 0.28 * Math.max(0, q.d)) + ')';
          g.lineWidth = Math.max(1, bw * 0.16);
          g.beginPath();
          g.moveTo(q.quad[1][0], q.quad[1][1]);
          g.lineTo(q.quad[2][0], q.quad[2][1]);
          g.stroke();
        }
      }

      /* 리본을 따라 흐르는 반짝임 */
      g.save();
      g.globalCompositeOperation = 'lighter';
      for (var m = 0; m < 30; m++) {
        var uu = ((m * 0.0331 + t * 0.03) % 1);
        var aa = uu * turns * TAU + spin;
        if (Math.sin(aa) < -0.1) continue;
        var rr = Rmax * (1 - uu * 0.95) + Rmax * 0.03;
        var sx = cx + Math.cos(aa) * rr;
        var sy = baseY - hgt * uu;
        var tw = 0.5 + 0.5 * Math.sin(t * 3 + m);
        drawGlow(g, '#fff0c0', sx, sy, S * 0.011 * (0.8 + tw), 0.26 * tw);
      }
      g.restore();

      star(g, cx, apexY - S * 0.006, Math.min(S * 0.056, hgt * 0.082), t);
    }

    /* 트리 모드·매핑 모드 공용 장면 */
    function draw(g, W, H, S, t, withFrame, edge) {
      g.fillStyle = '#000000';
      g.fillRect(0, 0, W, H);
      ribbonTree(g, W, H, S, t);
      if (withFrame) frame(g, W, H, S, t, edge);
    }

    return { draw: draw, frame: frame, ribbonTree: ribbonTree, star: star };
  })();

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
      cane: {
        tiers: ['#0d3a28', '#0c3323', '#0a2c1e', '#08251a', '#061e16', '#051911'],
        lights: ['#ffd166', '#ff6b6b', '#7ec8ff', '#ffffff', '#ffb3d0'],
        star: '#ffcf5a',
        orn: ['#ff5d5d', '#ffd166', '#7ec8ff', '#c084fc', '#5ee7a0']
      },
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

      /* 🍬 기본 테마: 캔디케인 문틀 + 3D 리본 트리 */
      if (st.theme === 'cane') {
        CaneScene.draw(ctx, W, H, S, t, true);
        drawGifts(t, now);
        drawName(t, now);
        drawSanta(t, now);
        drawSnow(dt);
        return;
      }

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
  /* 사진 에셋 (beam/assets) — 없으면 그리기로 대체한다 */
  var Assets = (function () {
    var srcs = { moon: 'assets/moon.webp', nebula: 'assets/nebula.webp' };
    var imgs = {};
    Object.keys(srcs).forEach(function (k) {
      var im = new Image();
      im.decoding = 'async';
      im.onload = function () { imgs[k] = im; };
      im.onerror = function () { imgs[k] = null; };
      im.src = srcs[k];
      imgs[k] = null;
    });
    return { get: function (k) { return imgs[k] || null; } };
  })();

  var Space = (function () {
    var cv = $('#cSpace');
    var ctx = cv.getContext('2d');
    var W = 0, H = 0, S = 0;
    var stars = [], band = [], bigStars = [];
    var nebCv = document.createElement('canvas');
    var nebBuilt = false, nebKey = '';
    var meteors = [], rocketFx = null, showerUntil = 0, nextMeteor = 0;
    var built = false;
    var moon = { x: 0.66, y: 0.40, r: 0.285 };

    function build() {
      S = Math.min(W, H);
      stars = [];
      var n = Math.round((W * H) / 5200);
      for (var i = 0; i < n; i++) {
        stars.push({
          x: rnd(0, W), y: rnd(0, H),
          r: rnd(0.35, 1.35), a: rnd(0.20, 0.9),
          ph: rnd(0, TAU), sp: rnd(0.5, 2.0),
          c: pick(['#ffffff', '#ffffff', '#cfe4ff', '#ffe9c9', '#d8f0ff'])
        });
      }
      /* 은하수 띠를 따라 몰린 잔별 */
      band = [];
      var bn = Math.round((W * H) / 2400);
      for (var j = 0; j < bn; j++) {
        var u = Math.random();
        var bx = lerp(W * 0.04, W * 0.96, u) + rnd(-W * 0.05, W * 0.05);
        var by = lerp(H * 0.10, H * 0.90, u) + rnd(-H * 0.12, H * 0.12);
        band.push({ x: bx, y: by, r: rnd(0.3, 0.85), a: rnd(0.18, 0.7), ph: rnd(0, TAU) });
      }
      /* 밝은 별 몇 개 — 빛 번짐 */
      bigStars = [];
      var nb = Math.max(6, Math.round((W * H) / 260000));
      for (var k = 0; k < nb; k++) {
        bigStars.push({ x: rnd(0, W), y: rnd(0, H), r: rnd(1.6, 2.6), ph: rnd(0, TAU), c: pick(['#ffffff', '#cfe4ff', '#ffe3b0']) });
      }
      buildNebLayer();
      built = true;
    }

    /* 성운 사진 + 옅은 보라 안개를 화면 크기에 맞춰 한 번만 그려 둔다 */
    function buildNebLayer() {
      var key = Math.round(W) + 'x' + Math.round(H) + (Assets.get('nebula') ? '-img' : '');
      if (nebBuilt && nebKey === key) return;
      nebKey = key;
      var s = 0.6;
      var cw = Math.max(2, Math.round(W * s)), ch = Math.max(2, Math.round(H * s));
      nebCv.width = cw; nebCv.height = ch;
      var g = nebCv.getContext('2d');
      g.clearRect(0, 0, cw, ch);

      var img = Assets.get('nebula');
      if (img) {
        /* 사진은 불투명하게 깔고(검정은 화면에서 더해지지 않는다), 그 위에 안개를 lighter 로 얹는다 */
        var ir = img.width / img.height, cr = cw / ch;
        var dw = cw, dh = ch, dx = 0, dy = 0;
        if (ir > cr) { dw = ch * ir; dx = (cw - dw) / 2; }
        else { dh = cw / ir; dy = (ch - dh) / 2; }
        var k = 1.18;
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1;
        g.fillStyle = '#000';
        g.fillRect(0, 0, cw, ch);
        g.drawImage(img, dx - (dw * (k - 1)) / 2, dy - (dh * (k - 1)) / 2, dw * k, dh * k);
      }
      g.globalCompositeOperation = 'lighter';

      /* 사진 위에 옅은 보라·청록 안개를 더해 화면에 맞게 잇는다 */
      var blobs = ['#6b3fd4', '#2a6fd4', '#9b2fb0', '#148aa8', '#c05fd8'];
      for (var i = 0; i < 7; i++) {
        var x = cw * rnd(0.05, 0.95), y = ch * rnd(0.08, 0.92);
        var r = Math.min(cw, ch) * rnd(0.20, 0.42);
        var c = blobs[i % blobs.length];
        var grd = g.createRadialGradient(x, y, 0, x, y, r);
        grd.addColorStop(0, rgba(c, img ? 0.10 : 0.34));
        grd.addColorStop(0.45, rgba(c, img ? 0.04 : 0.14));
        grd.addColorStop(1, rgba(c, 0));
        g.fillStyle = grd;
        g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      }
      /* 가장자리는 순수 검정으로 — 문틀에 빛 자국이 남지 않게 */
      var vg = g.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.42, cw / 2, ch / 2, Math.max(cw, ch) * 0.95);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(0.75, 'rgba(0,0,0,0.18)');
      vg.addColorStop(1, 'rgba(0,0,0,0.80)');
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = vg;
      g.fillRect(0, 0, cw, ch);
      nebBuilt = true;
    }

    function drawNebLayer(t, dim) {
      buildNebLayer();   /* 사진 로드·화면 크기 변경 때 한 번만 실제로 다시 그린다 */
      if (!nebCv.width) return;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, 1.0 * dim);
      var k = 1 + 0.018 * Math.sin(t * 0.045);
      ctx.translate(W / 2, H / 2);
      ctx.rotate(0.010 * Math.sin(t * 0.03));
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
      }
      for (var j = 0; j < band.length; j++) {
        var b = band[j];
        ctx.globalAlpha = b.a * dim * (0.55 + 0.45 * Math.sin(t * 0.8 + b.ph));
        ctx.fillStyle = '#e2ecff';
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      for (var k = 0; k < bigStars.length; k++) {
        var g = bigStars[k];
        var tw2 = 0.6 + 0.4 * Math.sin(t * 1.3 + g.ph);
        drawGlow(ctx, g.c, g.x, g.y, g.r * 13, 0.55 * tw2 * dim);
        ctx.globalAlpha = tw2 * dim;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(g.x, g.y, g.r * 0.8, 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }

    /* 실제 사진 같은 보름달 — 검정은 더해지지 않으니 lighter 로 얹는다 */
    function drawMoon(t, dim) {
      var R = S * moon.r;
      var x = W * moon.x + Math.sin(t * 0.06) * W * 0.006;
      var y = H * moon.y + Math.cos(t * 0.05) * H * 0.010;
      var img = Assets.get('moon');

      /* 달빛 번짐 */
      drawGlow(ctx, '#8fb4ff', x, y, R * 2.15, 0.13 * dim);
      drawGlow(ctx, '#e8eeff', x, y, R * 1.30, 0.10 * dim);

      if (img) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, 0.99 * dim);
        ctx.translate(x, y);
        ctx.rotate(0.008 * Math.sin(t * 0.04));
        var d = R * 2.53;              /* 사진 여백(글로우) 포함 크기 */
        ctx.drawImage(img, -d / 2, -d / 2, d, d);
        ctx.restore();
      } else {
        var grd = ctx.createRadialGradient(x - R * 0.3, y - R * 0.3, R * 0.1, x, y, R);
        grd.addColorStop(0, '#f4f4ef');
        grd.addColorStop(0.7, '#cfcfc6');
        grd.addColorStop(1, '#7d7d78');
        ctx.globalAlpha = dim;
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
      }

      /* 지구에서 보는 달의 결 — 아주 옅은 구름이 지나간다 */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.05 * dim;
      ctx.fillStyle = '#9fb4d8';
      ctx.beginPath();
      ctx.ellipse(x + Math.sin(t * 0.12) * R * 0.2, y + R * 0.12, R * 0.72, R * 0.18, 0.25, 0, TAU);
      ctx.fill();
      ctx.restore();

      if (st.labels) {
        ctx.save();
        ctx.globalAlpha = 0.7 * dim;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.font = '400 ' + Math.round(Math.max(11, S * 0.030)) + 'px "Jua","Apple SD Gothic Neo","Noto Sans KR",sans-serif';
        ctx.fillStyle = '#dbe9ff';
        ctx.fillText('달', x, y + R * 1.18);
        ctx.restore();
      }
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
        vx: Math.cos(ang) * sp,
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
      for (var i = 1; i <= 14; i++) {
        var q = Math.max(0, p - i * 0.018);
        var px = lerp(-W * 0.15, W * 1.15, q);
        var py = H * 0.82 - Math.sin(q * Math.PI) * H * 0.55;
        drawGlow(ctx, i % 3 ? '#ffb347' : '#7ec8ff', px, py, s * (0.5 + i * 0.10), (1 - i / 15) * 0.45 * dim);
      }
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.fillStyle = '#f3f6ff';
      ctx.beginPath();
      ctx.moveTo(s * 0.7, 0);
      ctx.quadraticCurveTo(s * 0.2, -s * 0.26, -s * 0.55, -s * 0.18);
      ctx.lineTo(-s * 0.55, s * 0.18);
      ctx.quadraticCurveTo(s * 0.2, s * 0.26, s * 0.7, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#5ac8ff';
      ctx.beginPath(); ctx.arc(s * 0.18, 0, s * 0.11, 0, TAU); ctx.fill();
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
      render(now, dt);
    }

    /* 매핑 면(레이어)에 같은 우주를 그려 넣을 때 쓴다 — ctx·크기만 잠깐 바꿔 끼운다 */
    function renderTo(g, w, h, now, dt) {
      var oc = ctx, oW = W, oH = H, oS = S;
      ctx = g; W = w; H = h; S = Math.min(w, h);
      try { render(now, dt); } finally { ctx = oc; W = oW; H = oH; S = oS; }
    }

    function render(now, dt) {
      if (!built || Math.abs(S - Math.min(W, H)) > 1) build();

      var t = now / 1000;
      var slow = st.sleep ? 0.28 : 1;
      var dim = st.sleep ? 0.45 : 1;

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);

      drawNebLayer(t, dim);
      drawStars(t * (st.sleep ? 0.4 : 1), dim);
      drawMoon(t * slow, dim);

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
    }

    return {
      draw: draw,
      renderTo: renderTo,
      rebuild: function () { built = false; build(); },
      rocket: function () { rocketFx = { age: 0, life: 4.2 }; },
      shower: function () { showerUntil = performance.now() + 4200; },
      meteor: function (now) { for (var i = 0; i < 3; i++) spawnMeteor(performance.now() || now, false); }
    };
  })();

  /* ==========================================================================
     6. 🎃 멀티 매핑 (Multi-Layer · N점 다각형 Projection Mapping)
     --------------------------------------------------------------------------
     · 한 화면에 매핑 면(레이어)을 여러 개 띄운다. 면마다 콘텐츠·꼭짓점·
       보이기·앞뒤 순서를 따로 가진다. (localStorage 에 전부 저장)
     · 면마다 4개 코너핀의 호모그래피(CSS matrix3d)로 원근을 잡는다.
     · 끌기 세 가지 — 꼭짓점(손잡이)·변(선분)·면 안쪽.
       변을 끌면 그 변의 양 끝 두 점이, 면 안쪽을 끌면 면 전체가 함께 움직인다
       (누르고 5px 넘게 움직였을 때만 이동이라 제자리 두 번 탭은 그대로 점 추가다).
     · 변을 두 번 탭해 꼭짓점을 더하면 그 면은 삼각 메시 워프로 바뀐다.
       꼭짓점은 화면 좌표와 텍스처 uv 를 따로 가지므로, 변을 바깥으로 잡아당기면
       잘리는 대신 영상이 그 점까지 늘어나고 안쪽으로 당기면 오목하게 파인다.
       (Ear-clipping 삼각분할 + 삼각형마다 아핀 변환 + 1px 겹침 클립)
     · 📺 유튜브 iframe 은 쪼갤 수 없으니 꼭짓점이 사각형 밖으로 나가면
       matrix3d 의 기준 사각형을 그 점까지 넓히고 clip-path 다각형으로 잘라 낸다.
     · 편집 중에는 고른 면만 격자·손잡이가 밝게 뜨고, 다른 면은 반투명 테두리.
     ========================================================================== */
  var Map = (function () {
    var root = $('#mapLayers');
    if (!root) {
      root = document.createElement('div');
      root.id = 'mapLayers';
      var stg = $('#stageMap');
      if (stg) stg.insertBefore(root, stg.firstChild);
    }
    var cvG = $('#cMapGui');
    var ctxG = cvG.getContext('2d');

    var W = 0, H = 0, S = 0, tNow = 0, guiOn = false;
    var MAX_LAYERS = 6, MAX_PTS = 24;
    var DEF = [[0.10, 0.15], [0.90, 0.15], [0.90, 0.85], [0.10, 0.85]];
    var CN = ['TL', 'TR', 'BR', 'BL'];
    var CUV = [[0, 0], [1, 0], [1, 1], [0, 1]];
    var CONTENTS = ['tree', 'space', 'eye', 'fire', 'wave', 'yt', 'video'];
    var EMOJI = { tree: '🎄', space: '🌌', eye: '👾', fire: '🔥', wave: '🌊', yt: '📺', video: '🎬' };
    var NAME = { tree: '트리', space: '우주', eye: '눈알', fire: '벽난로', wave: '물결', yt: '유튜브', video: '내 영상' };

    var layers = [], active = null;
    var edit = LS.get('mapEdit', true) !== false;
    /* 도구 막대·메뉴 숨김 — 화면 끝 꼭짓점이 버튼에 가려지지 않게 */
    var toolsOff = LS.get('mapToolsOff', false) === true;
    var drag = null, hover = null, press = null;
    var lastTap = 0, lastTapPt = [0, 0], pressTimer = null;
    var dirty = true, lastScale = -1, lastRot = -1;

    /* ---- 눈 연출 상태 (면이 여러 개여도 같은 리듬으로 깜빡인다) ---- */
    var lookX = 0, lookY = 0, lookTX = 0, lookTY = 0, lookAt = 0;
    var blinkAt = -1, nextBlink = 0, winkUntil = 0, frownUntil = 0, moodAt = 0;
    var embers = [];

    /* ===================== 레이어 만들기 · 저장 ===================== */
    function uid() {
      return 'L' + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5);
    }
    function num(v, d) { v = +v; return isFinite(v) ? v : d; }

    /* 🔄 면 안의 내용만 돌리는 각도 — 0 · 90 · 180 · 270 만 쓴다 */
    function normRot(v) {
      var r = Math.round(num(v, 0)) % 360;
      r = (r + 360) % 360;
      return (r === 90 || r === 180 || r === 270) ? r : 0;
    }

    function normCorners(src) {
      var out = [], i;
      if (src && src.length === 4) {
        for (i = 0; i < 4; i++) {
          var q = src[i] || [];
          out.push([clamp(num(q[0], DEF[i][0]), -0.3, 1.3), clamp(num(q[1], DEF[i][1]), -0.3, 1.3)]);
        }
        return out;
      }
      for (i = 0; i < 4; i++) out.push([DEF[i][0], DEF[i][1]]);
      return out;
    }

    /* 다각형: 코너는 0~3 번호, 추가 꼭짓점은 [u,v] — 코너 4개는 반드시 남는다 */
    function normPoly(src) {
      var ok = !!(src && src.length >= 4 && src.length <= MAX_PTS);
      var seen = {}, out = [], i;
      if (ok) {
        for (i = 0; i < src.length; i++) {
          var it = src[i];
          if (typeof it === 'number') {
            var k = Math.round(it);
            if (k < 0 || k > 3 || seen[k]) { ok = false; break; }
            seen[k] = true; out.push(k);
          } else if (it && it.length >= 4) {
            /* 자유 꼭짓점 [x, y, u, v] — 위치는 정규화 좌표, uv 는 0~1 */
            var fx = num(it[0], NaN), fy = num(it[1], NaN);
            var fu = num(it[2], NaN), fv = num(it[3], NaN);
            if (!isFinite(fx) || !isFinite(fy) || !isFinite(fu) || !isFinite(fv)) { ok = false; break; }
            out.push([clamp(fx, -0.5, 1.5), clamp(fy, -0.5, 1.5), clamp(fu, 0, 1), clamp(fv, 0, 1)]);
          } else if (it && it.length === 2) {
            var u = num(it[0], NaN), v = num(it[1], NaN);
            if (!isFinite(u) || !isFinite(v)) { ok = false; break; }
            out.push([clamp(u, -1.5, 2.5), clamp(v, -1.5, 2.5)]);
          } else { ok = false; break; }
        }
      }
      if (!ok || !seen[0] || !seen[1] || !seen[2] || !seen[3]) return [0, 1, 2, 3];
      return out;
    }

    function buildEl(L) {
      var el = document.createElement('div');
      el.className = 'maplayer';
      el.setAttribute('data-id', L.id);

      var cv = document.createElement('canvas');
      cv.className = 'maplayer__cv';

      var ytw = document.createElement('div');
      ytw.className = 'maplayer__yt';
      var ytf = document.createElement('iframe');
      ytf.className = 'maplayer__ytf';
      ytf.setAttribute('title', '유튜브 영상');
      ytf.setAttribute('frameborder', '0');
      ytf.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
      ytf.setAttribute('allowfullscreen', '');
      /* 주소가 새로 물리면(=플레이어가 새로 열리면) 상태 통화를 다시 건다 */
      ytf.addEventListener('load', function () { ytListenSoon(L); });
      ytw.appendChild(ytf);

      el.appendChild(cv);
      el.appendChild(ytw);
      root.appendChild(el);

      L.el = el; L.cv = cv; L.ctx = cv.getContext('2d'); L.ytw = ytw; L.ytf = ytf;
      return L;
    }

    function makeLayer(seed) {
      seed = seed || {};
      var L = {
        id: (seed.id && /^[A-Za-z0-9_-]{2,24}$/.test(String(seed.id))) ? String(seed.id) : uid(),
        content: CONTENTS.indexOf(seed.content) >= 0 ? seed.content : 'eye',
        visible: seed.visible !== false,
        corners: normCorners(seed.corners),
        poly: normPoly(seed.poly),
        ytId: typeof seed.ytId === 'string' ? seed.ytId : '',
        ytUrl: typeof seed.ytUrl === 'string' ? seed.ytUrl : '',
        /* 🔄 내용만 회전(틀은 그대로) · 🖼 채움(cover)/원본(contain) */
        rot: normRot(seed.rot),
        fit: seed.fit === 'contain' ? 'contain' : 'cover',
        /* 🎬 내 영상 — 파일은 저장이 안 되므로 새로 열면 자리만 남긴다 */
        vid: null, vidUrl: '', vidName: '', vidMuted: true
      };
      if (L.content === 'yt' && !L.ytId) L.content = 'eye';
      buildEl(L);
      return L;
    }

    function loadLayers() {
      var raw = LS.get('mapLayers', null), out = [], i;
      if (raw && raw.length) {
        for (i = 0; i < raw.length && i < MAX_LAYERS; i++) out.push(makeLayer(raw[i]));
      }
      if (!out.length) {
        /* 예전 단일 면(mapPts/mapContent/ytId) 저장값을 1번 면으로 물려받는다 */
        out.push(makeLayer({
          content: LS.get('mapContent', 'eye'),
          corners: LS.get('mapPts', null),
          ytId: LS.get('ytId', ''),
          ytUrl: LS.get('ytUrl', '')
        }));
      }
      return out;
    }

    function saveLayers() {
      LS.set('mapLayers', layers.map(function (L) {
        return {
          id: L.id, content: L.content, visible: !!L.visible,
          corners: L.corners.map(function (q) { return [+q[0].toFixed(4), +q[1].toFixed(4)]; }),
          poly: L.poly.map(function (it) {
            if (typeof it === 'number') return it;
            return it.map(function (x) { return +x.toFixed(4); });
          }),
          ytId: L.ytId || '', ytUrl: L.ytUrl || '',
          rot: layerRot(L), fit: L.fit === 'contain' ? 'contain' : 'cover'
        };
      }));
      LS.set('mapLayerActive', active ? active.id : '');
      LS.set('mapEdit', edit);
    }

    function byId(id) {
      for (var i = 0; i < layers.length; i++) if (layers[i].id === id) return layers[i];
      return null;
    }

    /* ===================== 기하: 코너 → 원근 호모그래피 ===================== */
    /* 크기·90도 회전을 틀 전체에 입힌다 — 화면 밖으로 나가면 비율 그대로 줄여 넣는다 */
    function xf(L) {
      var sc = st.scale / 100, ang = st.rot * Math.PI / 180;
      var cx = W / 2, cy = H / 2, co = Math.cos(ang), si = Math.sin(ang);
      var P = L.corners.map(function (q) {
        var x = (q[0] * W - cx) * sc, y = (q[1] * H - cy) * sc;
        return [cx + x * co - y * si, cy + x * si + y * co];
      });
      var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9, i;
      for (i = 0; i < 4; i++) {
        minx = Math.min(minx, P[i][0]); maxx = Math.max(maxx, P[i][0]);
        miny = Math.min(miny, P[i][1]); maxy = Math.max(maxy, P[i][1]);
      }
      var w = Math.max(1, maxx - minx), h = Math.max(1, maxy - miny);
      var k = 1;
      if (minx < -0.5 || miny < -0.5 || maxx > W + 0.5 || maxy > H + 0.5) {
        k = Math.min(W / w, H / h, 1);
      }
      if (k !== 1) {
        for (i = 0; i < 4; i++) P[i] = [cx + (P[i][0] - cx) * k, cy + (P[i][1] - cy) * k];
      }
      return { P: P, k: k };
    }

    function homogOf(p) {
      var p0 = p[0], p1 = p[1], p2 = p[2], p3 = p[3];
      var dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], dx3 = p0[0] - p1[0] + p2[0] - p3[0];
      var dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1], dy3 = p0[1] - p1[1] + p2[1] - p3[1];
      var den = dx1 * dy2 - dx2 * dy1;
      var g1 = 0, g2 = 0;
      if (Math.abs(den) > 1e-6) {
        g1 = (dx3 * dy2 - dx2 * dy3) / den;
        g2 = (dx1 * dy3 - dx3 * dy1) / den;
      }
      return {
        a: p1[0] - p0[0] + g1 * p1[0],
        b: p3[0] - p0[0] + g2 * p3[0],
        c: p0[0],
        d: p1[1] - p0[1] + g1 * p1[1],
        e: p3[1] - p0[1] + g2 * p3[1],
        f: p0[1],
        g1: g1, g2: g2
      };
    }

    function project(m, u, v) {
      var w = m.g1 * u + m.g2 * v + 1;
      if (Math.abs(w) < 1e-5) w = 1e-5;
      return [(m.a * u + m.b * v + m.c) / w, (m.d * u + m.e * v + m.f) / w];
    }

    /* 화면 좌표 → 콘텐츠 uv (호모그래피 역변환) */
    function invProject(m, x, y) {
      var a = m.a, b = m.b, c = m.c, d = m.d, e = m.e, f = m.f, g = m.g1, h = m.g2;
      var det = a * (e - f * h) - b * (d - f * g) + c * (d * h - e * g);
      if (Math.abs(det) < 1e-9) return null;
      var A = (e - f * h), B = (c * h - b), C = (b * f - c * e);
      var D = (f * g - d), E = (a - c * g), F = (c * d - a * f);
      var G = (d * h - e * g), I = (b * g - a * h), J = (a * e - b * d);
      var w = G * x + I * y + J;
      if (Math.abs(w) < 1e-9) return null;
      return [(A * x + B * y + C) / w, (D * x + E * y + F) / w];
    }

    /* 로컬 px → uv → 화면. box(uv 사각형)를 주면 그 사각형이 요소 전체를 채우도록
       기준 사각형을 늘려 잡는다 — 📺 유튜브 면에서 점을 바깥으로 당길 때 쓴다 */
    function matrixCss(m, box) {
      var u0 = 0, v0 = 0, du = 1, dv = 1;
      if (box) { u0 = box[0]; v0 = box[1]; du = box[2]; dv = box[3]; }
      var n11 = m.a * du / W, n21 = m.b * dv / H, n31 = m.a * u0 + m.b * v0 + m.c;
      var n12 = m.d * du / W, n22 = m.e * dv / H, n32 = m.d * u0 + m.e * v0 + m.f;
      var n13 = m.g1 * du / W, n23 = m.g2 * dv / H, n33 = m.g1 * u0 + m.g2 * v0 + 1;
      return 'matrix3d(' + [
        n11, n12, 0, n13,
        n21, n22, 0, n23,
        0, 0, 1, 0,
        n31, n32, 0, n33
      ].join(',') + ')';
    }

    /* 꼭짓점 하나 = 화면 좌표 + 텍스처 uv
       · number      → 코너(0~3)
       · [u, v]      → 예전 저장값 · 코너 호모그래피 위의 점으로 읽는다(읽기 호환)
       · [x, y, u, v] → 자유 꼭짓점. 화면 위치(정규화 0~1)와 텍스처 uv 를 따로 가진다.
                        uv 는 그대로 두고 위치만 옮기므로 영상이 그 점을 따라 늘어난다. */
    function itUv(it) {
      if (typeof it === 'number') return CUV[it];
      return it.length >= 4 ? [it[2], it[3]] : it;
    }

    /* 정규화 좌표(0~1) → 화면 좌표 (틀 크기·회전·화면 맞춤 축소를 코너와 똑같이 입힌다) */
    function mapPt(nx, ny, L) {
      var sc = st.scale / 100, ang = st.rot * Math.PI / 180;
      var cx = W / 2, cy = H / 2, co = Math.cos(ang), si = Math.sin(ang);
      var kf = (L && L._k) || 1;
      var x = (nx * W - cx) * sc, y = (ny * H - cy) * sc;
      return [cx + (x * co - y * si) * kf, cy + (x * si + y * co) * kf];
    }

    function verts(L) {
      if (!L._m) return [];
      return L.poly.map(function (it) {
        if (typeof it === 'number') {
          var uv = CUV[it];
          return { p: project(L._m, uv[0], uv[1]), uv: [uv[0], uv[1]] };
        }
        if (it.length >= 4) return { p: mapPt(it[0], it[1], L), uv: [it[2], it[3]] };
        return { p: project(L._m, it[0], it[1]), uv: [it[0], it[1]] };
      });
    }

    function uvList(L) { return L.poly.map(itUv); }
    function polyStage(L) { return verts(L).map(function (v) { return v.p; }); }

    /* 📺 유튜브 면 — iframe 은 삼각 메시로 못 쪼개니, 꼭짓점이 코너 사각형 밖으로
       나가도 잘리지 않도록 그린 영역(uv 사각형)을 그 점까지 넓혀 잡는다. */
    function ytBox(L) {
      var v = verts(L);
      if (!v.length) return null;
      var u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (var i = 0; i < v.length; i++) {
        var q = invProject(L._m, v[i].p[0], v[i].p[1]) || v[i].uv;
        if (q[0] < u0) u0 = q[0];
        if (q[0] > u1) u1 = q[0];
        if (q[1] < v0) v0 = q[1];
        if (q[1] > v1) v1 = q[1];
      }
      var du = u1 - u0, dv = v1 - v0;
      if (!(du > 1e-3)) du = 1e-3;
      if (!(dv > 1e-3)) dv = 1e-3;
      return [u0, v0, du, dv];
    }

    function clipCss(box, L) {
      var v = verts(L), s = [];
      for (var i = 0; i < v.length; i++) {
        var q = invProject(L._m, v[i].p[0], v[i].p[1]) || v[i].uv;
        s.push((((q[0] - box[0]) / box[2]) * 100).toFixed(3) + '% ' +
          (((q[1] - box[1]) / box[3]) * 100).toFixed(3) + '%');
      }
      return 'polygon(' + s.join(', ') + ')';
    }

    /* ===================== 📺 유튜브 꽉 채움(cover) ===================== */
    /* 유튜브 플레이어는 iframe 상자 안에서 16:9(쇼츠는 9:16) 비율을 지킨다.
       그래서 면(문틀·액자)이 그 비율과 다르면 남는 쪽에 검은 여백이 생긴다.
       면의 **화면상 실제 픽셀 비율**(원근 변환 후 코너 간 거리)을 기준으로 iframe 의
       CSS 크기를 잡고 중앙에 둔다.
       · fit 'cover'  — 상자보다 큰 쪽으로 잡고 넘치는 쪽만 잘라 낸다(여백 0)
       · fit 'contain' — 상자 안에 다 들어가게 줄이고 남는 쪽은 검은 여백(레터박스)
       · rot 90°/270° — 내용을 돌린 뒤의 틀(가로·세로를 바꾼 크기)을 기준으로 계산한다 */
    function seg(a, b) { return Math.hypot(b[0] - a[0], b[1] - a[1]); }

    /* 이 면에 들어간 유튜브가 쇼츠(9:16)인가, 일반 영상(16:9)인가 —
       /shorts/ 링크면 9:16, 그 밖(youtu.be·watch·live·embed)은 16:9 */
    function ytAr(L) {
      return /\/shorts\//.test(String(L.ytUrl || '')) ? 9 / 16 : 16 / 9;
    }

    function layerRot(L) { return ((Math.round(L.rot || 0) % 360) + 360) % 360; }

    /* 면의 화면상 크기(px) */
    function layerScreenWH(L) {
      var q;
      if (L._mesh) {
        var box = ytBox(L);
        if (!box) return null;
        q = [[box[0], box[1]], [box[0] + box[2], box[1]],
        [box[0] + box[2], box[1] + box[3]], [box[0], box[1] + box[3]]].map(function (p) {
          return project(L._m, p[0], p[1]);
        });
      } else {
        q = L._P;
        if (!q) return null;
      }
      var sw = (seg(q[0], q[1]) + seg(q[3], q[2])) / 2;
      var sh = (seg(q[0], q[3]) + seg(q[1], q[2])) / 2;
      if (!(sw > 1) || !(sh > 1)) return null;
      return { w: sw, h: sh };
    }

    /* iframe 상자의 CSS 크기(로컬 px) + 상쇄 배율 — 여백 0(cover) 또는 다 보임(contain)
       이 앱의 면은 화면 전체(스테이지)를 호모그래피로 비스듬히 눌러 놓은 것이라
       가로·세로 배율이 다르다(예: 세로로 긴 문틀은 가로 0.35 · 세로 0.8).
       그대로 두면 16:9 영상이 세로로 늘어나 보이므로, iframe 안에서 그 배율 차이를
       `scale(kx, ky)` 로 미리 상쇄해 **화면에서 16:9 그대로** 보이게 한다.
       줄어든 틀 안에 다 들어가게 하려면 상쇄한 틀을 키우면 자연스럽게 크롭된다. */
    function ytFit(L) {
      var ar = ytAr(L), sw = layerScreenWH(L);
      if (!sw) return null;
      var rot = layerRot(L), qd = rot === 90 || rot === 270;
      var sx = sw.w / W, sy = sw.h / H;          /* 로컬 1px 이 화면에서 늘어나는 정도 */
      if (!(sx > 1e-4) || !(sy > 1e-4)) return null;
      /* 내용의 x·y 가 화면에서 늘어나는 정도 — 90°/270° 는 로컬 x·y 가 바뀐다 */
      var Ux = qd ? sy : sx, Uy = qd ? sx : sy;
      var u = Math.max(Ux, Uy);                   /* 화면 쪽이 되는 상쇄 기준 */
      var kx = u / Ux, ky = u / Uy;               /* iframe 안에서 미리 되돌릴 배율 */
      /* 회전한 뒤 틀의 화면 크기 */
      var Aw = qd ? sw.h : sw.w, Ah = qd ? sw.w : sw.h;
      var cover = L.fit !== 'contain';
      var cw, ch, wide = Ah * ar >= Aw;           /* 높이를 꽉 채우면 가로가 넘치는가 */
      if (cover) {
        if (wide) { ch = Ah / u; cw = Ah * ar / u; }      /* 높이 채우고 양옆 크롭 */
        else { cw = Aw / u; ch = Aw / (ar * u); }         /* 너비 채우고 위아래 크롭 */
      } else {
        if (wide) { cw = Aw / u; ch = Aw / (ar * u); }    /* 너비에 맞추고 위아래 검정 */
        else { ch = Ah / u; cw = Ah * ar / u; }           /* 높이에 맞추고 양옆 검정 */
      }
      if (!(cw > 1) || !(ch > 1)) return null;
      return { w: cw, h: ch, kx: kx, ky: ky };
    }

    /* 추가 꼭짓점이 있을 때 다각형 윤곽으로 잘라 낸다 (아직 호모그래피 위에 있을 때) */
    function polyCss(L) {
      var s = uvList(L).map(function (uv) {
        return (clamp(uv[0], -6, 7) * 100).toFixed(3) + '% ' + (clamp(uv[1], -6, 7) * 100).toFixed(3) + '%';
      }).join(', ');
      return 'polygon(' + s + ')';
    }

    /* ===================== 삼각 메시 워프 ===================== */
    /* 다각형 삼각분할 — Ear-clipping. 어디서 막히면(자기 교차 등) 중심점 팬으로
       떨어뜨린다. 팬일 때는 pts/uvs 끝에 중심점을 하나 붙인다. */
    function triOf(pts, uvs) {
      var n = pts.length, out = [], idx = [], i;
      if (n < 3) return [];
      function cr(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
      var area = 0;
      for (i = 0; i < n; i++) area += cr([0, 0], pts[i], pts[(i + 1) % n]);
      for (i = 0; i < n; i++) idx.push(i);
      if (area < 0) idx.reverse();
      var guard = 0;
      while (idx.length > 3 && guard++ < 400) {
        var cut = false;
        for (i = 0; i < idx.length; i++) {
          var i0 = idx[(i + idx.length - 1) % idx.length], i1 = idx[i], i2 = idx[(i + 1) % idx.length];
          var p0 = pts[i0], p1 = pts[i1], p2 = pts[i2];
          if (cr(p0, p1, p2) <= 1e-7) continue;              /* 오목·일직선 꼭짓점은 건너뛴다 */
          var ok = true;
          for (var j = 0; j < idx.length; j++) {
            var q = idx[j];
            if (q === i0 || q === i1 || q === i2) continue;
            var pq = pts[q];
            if (cr(p0, p1, pq) >= -1e-7 && cr(p1, p2, pq) >= -1e-7 && cr(p2, p0, pq) >= -1e-7) { ok = false; break; }
          }
          if (!ok) continue;
          out.push([i0, i1, i2]);
          idx.splice(i, 1);
          cut = true;
          break;
        }
        if (!cut) break;
      }
      if (idx.length === 3) { out.push([idx[0], idx[1], idx[2]]); return out; }
      /* 중심점 팬 — uv 중심과 화면 중심을 이어 붙인다 */
      var cx = 0, cy = 0, cu = 0, cv = 0;
      for (i = 0; i < n; i++) {
        cx += pts[i][0]; cy += pts[i][1];
        cu += uvs[i][0]; cv += uvs[i][1];
      }
      pts.push([cx / n, cy / n]);
      uvs.push([cu / n, cv / n]);
      out = [];
      for (i = 0; i < n; i++) out.push([n, i, (i + 1) % n]);
      return out;
    }

    /* uv 세 점 → 화면 세 점 아핀 변환 (x = a·u + b·v + c) */
    function affOf(a, b, c, A, B, C) {
      var bx = b[0] - a[0], by = b[1] - a[1], cx = c[0] - a[0], cy = c[1] - a[1];
      var D = bx * cy - cx * by;
      if (Math.abs(D) < 1e-12) return null;
      var dx1 = B[0] - A[0], dy1 = B[1] - A[1];
      var dx2 = C[0] - A[0], dy2 = C[1] - A[1];
      var p = (dx1 * cy - dx2 * by) / D, q = (bx * dx2 - cx * dx1) / D;
      var s = (dy1 * cy - dy2 * by) / D, t = (bx * dy2 - cx * dy1) / D;
      return {
        a: p, b: q, c: A[0] - p * a[0] - q * a[1],
        d: s, e: t, f: A[1] - s * a[0] - t * a[1]
      };
    }

    function meshOf(L) {
      var v = verts(L), pts = [], uvs = [], i;
      for (i = 0; i < v.length; i++) { pts.push([v[i].p[0], v[i].p[1]]); uvs.push([v[i].uv[0], v[i].uv[1]]); }
      var tris = triOf(pts, uvs), aff = [];
      for (i = 0; i < tris.length; i++) {
        var t = tris[i];
        aff.push(affOf(uvs[t[0]], uvs[t[1]], uvs[t[2]], pts[t[0]], pts[t[1]], pts[t[2]]));
      }
      return { pts: pts, uvs: uvs, tris: tris, aff: aff };
    }

    /* uv → 화면 (메시 안쪽은 그 삼각형의 아핀, 바깥은 호모그래피) — 격자 그리기용 */
    function uvScreen(L, u, v) {
      var M = L._mesh3;
      if (!M) return project(L._m, u, v);
      for (var i = 0; i < M.tris.length; i++) {
        var t = M.tris[i];
        var A = M.uvs[t[0]], B = M.uvs[t[1]], C = M.uvs[t[2]];
        var d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
        if (Math.abs(d) < 1e-12) continue;
        var l1 = ((B[1] - C[1]) * (u - C[0]) + (C[0] - B[0]) * (v - C[1])) / d;
        var l2 = ((C[1] - A[1]) * (u - C[0]) + (A[0] - C[0]) * (v - C[1])) / d;
        var l3 = 1 - l1 - l2, e = -1e-6;
        if (l1 >= e && l2 >= e && l3 >= e) {
          var p = M.pts;
          return [l1 * p[t[0]][0] + l2 * p[t[1]][0] + l3 * p[t[2]][0],
            l1 * p[t[0]][1] + l2 * p[t[1]][1] + l3 * p[t[2]][1]];
        }
      }
      return project(L._m, u, v);
    }

    /* 삼각형을 중심에서 살짝 밀어 이음매가 비지 않게 */
    function expandTri(p0, p1, p2, d) {
      var cx = (p0[0] + p1[0] + p2[0]) / 3, cy = (p0[1] + p1[1] + p2[1]) / 3;
      var out = [], src = [p0, p1, p2];
      for (var i = 0; i < 3; i++) {
        var vx = src[i][0] - cx, vy = src[i][1] - cy;
        var l = Math.hypot(vx, vy) || 1;
        out.push([src[i][0] + (vx / l) * d, src[i][1] + (vy / l) * d]);
      }
      return out;
    }

    /* 소스 캔버스를 다각형 메시에 맞춰 화면 캔버스에 늘려 그린다 */
    function warpLayer(L, dpr) {
      var wf = fitPx(L.cv, dpr);
      L._wf = wf;
      var g = L.ctx, M = L._mesh3, src = L.src, sf = L._sf;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, wf.w, wf.h);
      if (!M || !src || !sf || !src.width) return;
      var sp = polyStage(L);
      g.save();
      polyPath(g, sp);
      g.clip();                                  /* 다각형 밖으로는 절대 넘치지 않게 */
      for (var i = 0; i < M.tris.length; i++) {
        var af = M.aff[i], t = M.tris[i];
        if (!af) continue;
        /* 그 삼각형이 쓰는 텍스처 구역만 잘라 그린다 (전체를 매번 늘이지 않게) */
        var ua = M.uvs[t[0]], ub = M.uvs[t[1]], uc = M.uvs[t[2]];
        var bu0 = clamp(Math.min(ua[0], ub[0], uc[0]), 0, 1), bu1 = clamp(Math.max(ua[0], ub[0], uc[0]), 0, 1);
        var bv0 = clamp(Math.min(ua[1], ub[1], uc[1]), 0, 1), bv1 = clamp(Math.max(ua[1], ub[1], uc[1]), 0, 1);
        var du = bu1 - bu0, dv = bv1 - bv0;
        if (du < 1e-4 || dv < 1e-4) continue;
        var ex = expandTri(M.pts[t[0]], M.pts[t[1]], M.pts[t[2]], 1.6);
        g.save();
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.beginPath();
        g.moveTo(ex[0][0], ex[0][1]);
        g.lineTo(ex[1][0], ex[1][1]);
        g.lineTo(ex[2][0], ex[2][1]);
        g.closePath();
        g.clip();
        g.setTransform(dpr * af.a / sf.w, dpr * af.d / sf.w, dpr * af.b / sf.h,
          dpr * af.e / sf.h, dpr * af.c, dpr * af.f);
        g.drawImage(src,
          bu0 * src.width, bv0 * src.height, du * src.width, dv * src.height,
          bu0 * sf.w, bv0 * sf.h, du * sf.w, dv * sf.h);
        g.restore();
      }
      g.restore();
    }

    function baseXY(px, py, L) {
      var sc = st.scale / 100, ang = st.rot * Math.PI / 180;
      var cx = W / 2, cy = H / 2, co = Math.cos(ang), si = Math.sin(ang);
      var kf = (L && L._k) || 1;
      var x = (px - cx) / kf, y = (py - cy) / kf;
      var rx = x * co + y * si, ry = -x * si + y * co;
      rx /= (sc || 1); ry /= (sc || 1);
      return [(rx + cx) / W, (ry + cy) / H];
    }

    /* ===================== 화면에 반영 ===================== */
    function refreshAll() {
      if (!W || !H) { dirty = true; return; }
      for (var i = 0; i < layers.length; i++) {
        var L = layers[i];
        var wf = xf(L);
        L._P = wf.P; L._k = wf.k; L._m = homogOf(wf.P);

        /* 예전 2값 꼭짓점([u,v])은 코너 호모그래피 위의 점으로 읽어 4값으로 옮긴다 */
        for (var pi = 0; pi < L.poly.length; pi++) {
          var pit = L.poly[pi];
          if (typeof pit === 'number' || pit.length >= 4) continue;
          var p0 = project(L._m, pit[0], pit[1]);
          var q0 = baseXY(p0[0], p0[1], L);
          L.poly[pi] = [q0[0], q0[1], pit[0], pit[1]];
        }

        /* 자유 꼭짓점이 생기면 삼각 메시 워프. 단, 모든 점이 아직 코너 호모그래피 위에
           있으면(점만 추가하고 안 움직인 상태) 예전처럼 원근 그대로 그린다. */
        L._flat = false;
        if (L.poly.length > 4) {
          var vv = verts(L), flat = true;
          for (var vi = 0; vi < vv.length; vi++) {
            if (typeof L.poly[vi] === 'number') continue;
            var pj = project(L._m, vv[vi].uv[0], vv[vi].uv[1]);
            if (Math.hypot(pj[0] - vv[vi].p[0], pj[1] - vv[vi].p[1]) > 0.75) { flat = false; break; }
          }
          L._flat = flat;
        }
        L._mesh = L.poly.length > 4 && !L._flat;
        L._mesh3 = L._mesh ? meshOf(L) : null;

        var cp = 'none', tf = 'none', ytf = 'none', ycp = 'none';
        if (L._mesh) {
          if (L.content === 'yt') {
            /* iframe 은 못 휘니 기준 사각형을 점까지 넓혀 그 부분을 잘라 낸다 */
            var box = ytBox(L);
            if (box) { ytf = matrixCss(L._m, box); ycp = clipCss(box, L); }
          }
          /* 캔버스 면은 워프한 결과를 화면 좌표에 바로 그리므로 요소 변환이 없다 */
        } else {
          tf = matrixCss(L._m);
          if (L.poly.length > 4) cp = polyCss(L);   /* 호모그래피 위 다각형 — 윤곽만 잘라 낸다 */
        }
        L.el.style.transform = tf;
        L.el.style.clipPath = cp;
        L.el.style.webkitClipPath = cp;
        if (L.ytw) {
          L.ytw.style.transform = ytf;
          L.ytw.style.transformOrigin = '0 0';
          L.ytw.style.clipPath = ycp;
          L.ytw.style.webkitClipPath = ycp;
          /* 유튜브 면은 16:9(쇼츠 9:16)를 지키며 면을 덮게(cover) 또는 다 보이게(contain) */
          if (L.ytf) {
            var cov = L.content === 'yt' ? ytFit(L) : null;
            var cw = cov ? cov.w : W, ch = cov ? cov.h : H;
            var deg = layerRot(L);
            L.ytf.style.width = Math.max(1, cw).toFixed(2) + 'px';
            L.ytf.style.height = Math.max(1, ch).toFixed(2) + 'px';
            L.ytf.style.transform = 'translate(-50%,-50%)' +
              (deg ? ' rotate(' + deg + 'deg)' : '') +
              (cov ? ' scale(' + cov.kx.toFixed(4) + ',' + cov.ky.toFixed(4) + ')' : '');
          }
        }
        L.el.style.zIndex = String(i + 1);
        L.el.classList.toggle('is-active', L === active);
        L.el.classList.toggle('is-editing', !!edit);
        L.el.classList.toggle('is-off', !L.visible);
        if (L.ytw) L.ytw.classList.toggle('on', L.content === 'yt' && !!L.ytId && !!L.visible && st.mode === 'map');
      }
      dirty = false;
    }

    function renderChips() {
      var box = $('#mapLayerChips');
      if (!box) return;
      box.innerHTML = '';
      layers.forEach(function (L, i) {
        var b = document.createElement('button');
        b.className = 'lchip' + (L === active ? ' on' : '') + (L.visible ? '' : ' off');
        b.setAttribute('data-id', L.id);
        b.setAttribute('title', (i + 1) + '면 · ' + NAME[L.content] + ' · ' + L.poly.length + '점');
        b.innerHTML = '<i>' + (i + 1) + '</i>' + EMOJI[L.content] +
          (L.poly.length > 4 ? '<em>' + L.poly.length + '</em>' : '');
        b.addEventListener('click', function () { selectLayer(L.id); });
        box.appendChild(b);
      });
      var cnt = $('#mapPtCount');
      if (cnt) cnt.textContent = active ? active.poly.length + '점' : '';
    }

    /* ===================== 콘텐츠 그리기 ===================== */
    function fitPx(cv, dpr) {
      var w = cv.clientWidth || W, h = cv.clientHeight || H;
      var pw = Math.max(1, Math.round(w * dpr)), ph = Math.max(1, Math.round(h * dpr));
      if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
      return { w: w, h: h };
    }

    /* ---- 👾 몬스터 눈알 ---- */
    function tickEyes(dt) {
      var t = tNow;
      if (!nextBlink) nextBlink = t + rnd(1.8, 4.5);
      if (t > nextBlink) { blinkAt = t; nextBlink = t + rnd(2.4, 6.4); }
      if (t > lookAt) { lookAt = t + rnd(1.1, 3.4); lookTX = rnd(-1, 1); lookTY = rnd(-0.65, 0.5); }
      if (t > moodAt) {
        moodAt = t + rnd(6, 11);
        winkUntil = 0; frownUntil = 0;
        var r = Math.random();
        if (r < 0.16) winkUntil = t + 1.0;
        else if (r < 0.30) frownUntil = t + 2.6;
      }
      var k = Math.min(1, dt * 3.2);
      lookX = lerp(lookX, lookTX, k);
      lookY = lerp(lookY, lookTY, k);
    }

    function lidAmount(i) {
      var v = 0;
      if (blinkAt >= 0) {
        var k = (tNow - blinkAt) / 0.22;
        if (k >= 1) blinkAt = -1;
        else v = Math.sin(k * Math.PI);
      }
      if (i === 1 && tNow < winkUntil) v = 1;
      return clamp(v, 0, 1);
    }

    function drawEye(ctx, cx, cy, ew, eh, idx, frown) {
      var lid = lidAmount(idx);
      var px = clamp(lookX, -1, 1), py = clamp(lookY, -1, 1);

      /* 눈두덩 */
      ctx.beginPath();
      ctx.ellipse(cx, cy, ew * 1.13, eh * 1.30, 0, 0, TAU);
      ctx.fillStyle = 'rgba(30, 15, 6, .96)';
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, cy, ew, eh, 0, 0, TAU);
      ctx.clip();

      var g = ctx.createRadialGradient(cx - ew * 0.2, cy - eh * 0.3, eh * 0.1, cx, cy, ew);
      g.addColorStop(0, '#fff6df');
      g.addColorStop(0.68, '#f6e4bd');
      g.addColorStop(1, '#cdb187');
      ctx.fillStyle = g;
      ctx.fillRect(cx - ew, cy - eh, ew * 2, eh * 2);

      /* 홍채 + 동공 */
      var ir = eh * 0.67;
      var irx = cx + px * ew * 0.30, iry = cy + py * eh * 0.30;
      var gi = ctx.createRadialGradient(irx, iry - ir * 0.25, ir * 0.1, irx, iry, ir);
      gi.addColorStop(0, '#ffdc92');
      gi.addColorStop(0.55, '#f0a03c');
      gi.addColorStop(1, '#7f4310');
      ctx.beginPath(); ctx.arc(irx, iry, ir, 0, TAU); ctx.fillStyle = gi; ctx.fill();
      ctx.beginPath(); ctx.arc(irx, iry, ir * 0.60, 0, TAU); ctx.fillStyle = '#090502'; ctx.fill();
      ctx.beginPath(); ctx.arc(irx - ir * 0.30, iry - ir * 0.34, ir * 0.21, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,.93)'; ctx.fill();
      ctx.beginPath(); ctx.arc(irx + ir * 0.27, iry + ir * 0.27, ir * 0.09, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.fill();

      /* 눈꺼풀 */
      if (lid > 0.01) {
        var top = cy - eh;
        ctx.fillStyle = '#140b05';
        ctx.fillRect(cx - ew, top - 2, ew * 2, eh * 2 * lid + 2);
        ctx.beginPath();
        ctx.moveTo(cx - ew, top + eh * 2 * lid);
        ctx.quadraticCurveTo(cx, top + eh * 2 * lid + eh * 0.34, cx + ew, top + eh * 2 * lid);
        ctx.lineTo(cx + ew, top + eh * 2 * lid + eh * 0.55);
        ctx.quadraticCurveTo(cx, top + eh * 2 * lid + eh * 0.9, cx - ew, top + eh * 2 * lid + eh * 0.55);
        ctx.closePath();
        ctx.fillStyle = 'rgba(66, 34, 15, .96)';
        ctx.fill();
      }
      ctx.restore();

      ctx.beginPath();
      ctx.ellipse(cx, cy, ew, eh, 0, 0, TAU);
      ctx.lineWidth = Math.max(2, S * 0.008);
      ctx.strokeStyle = 'rgba(132, 78, 36, .88)';
      ctx.stroke();

      /* 찡그린 눈썹 */
      if (frown) {
        var bx = cx + (idx ? -1 : 1) * ew * 0.18;
        ctx.beginPath();
        ctx.moveTo(cx - ew * 0.78, cy - eh * 1.44);
        ctx.quadraticCurveTo(bx, cy - eh * 1.98, cx + ew * 0.78, cy - eh * 1.58);
        ctx.lineWidth = Math.max(5, S * 0.017);
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(22, 11, 5, .95)';
        ctx.stroke();
        ctx.lineCap = 'butt';
      }
    }

    function drawEyes(ctx, dt) {
      var t = tNow;
      tickEyes(dt);
      var breathe = 0.5 + 0.5 * Math.sin(t * 0.85);
      drawGlow(ctx, '#4a2008', W * 0.5, H * 0.54, S * 1.15, 0.16 + 0.08 * breathe);
      drawGlow(ctx, '#2a1206', W * 0.5, H * 0.5, S * 0.82, 0.26);

      var ew = Math.min(S * 0.255, W * 0.17), eh = S * 0.20;
      var cy = H * 0.5 + Math.sin(t * 1.05) * S * 0.007;
      var frown = t < frownUntil;
      for (var i = 0; i < 2; i++) {
        var ex = W * (i ? 0.70 : 0.30);
        drawGlow(ctx, '#ffb066', ex, cy, ew * 1.9, 0.10 + 0.05 * breathe);
        drawEye(ctx, ex, cy, ew, eh, i, frown);
      }
      /* 숨쉬는 결 — 아주 옅은 안개 */
      drawGlow(ctx, '#ff9a4a', W * 0.5, H * 0.92, S * 0.7, 0.05 + 0.03 * breathe);
    }

    /* ---- 🔥 벽난로 불꽃 ---- */
    function flamePath(ctx, x, y, w, h, sway) {
      var w2 = w * 0.5;
      ctx.beginPath();
      ctx.moveTo(x - w2, y);
      ctx.bezierCurveTo(x - w2 * 1.05, y - h * 0.30, x - w2 * 0.95 + sway * 0.5, y - h * 0.62, x - w2 * 0.25 + sway, y - h * 0.86);
      ctx.quadraticCurveTo(x + sway * 1.2, y - h * 1.02, x + w2 * 0.30 + sway, y - h * 0.80);
      ctx.bezierCurveTo(x + w2 * 0.90 + sway * 0.5, y - h * 0.55, x + w2 * 1.00, y - h * 0.28, x + w2, y);
      ctx.quadraticCurveTo(x, y + h * 0.07, x - w2, y);
      ctx.closePath();
    }

    function drawFire(ctx, now, dt) {
      var t = tNow;
      var baseY = H * 0.86, cx = W * 0.5;
      var flick = 0.86 + 0.14 * Math.sin(t * 7.3 + 1.1) * Math.sin(t * 2.2);
      var aw = S * 0.70, ah = S * 0.50;

      /* 바닥 온기 */
      drawGlow(ctx, '#ff5e12', cx, baseY - S * 0.08, S * 1.05, 0.30 * flick);
      drawGlow(ctx, '#ffb867', cx, baseY - S * 0.18, S * 0.50, 0.20 * flick);

      /* 아궁이 */
      ctx.beginPath();
      ctx.moveTo(cx - aw / 2, baseY);
      ctx.lineTo(cx - aw / 2, baseY - ah * 0.58);
      ctx.quadraticCurveTo(cx - aw / 2, baseY - ah, cx, baseY - ah);
      ctx.quadraticCurveTo(cx + aw / 2, baseY - ah, cx + aw / 2, baseY - ah * 0.58);
      ctx.lineTo(cx + aw / 2, baseY);
      ctx.closePath();
      ctx.fillStyle = '#0a0705';
      ctx.fill();
      ctx.lineWidth = Math.max(4, S * 0.014);
      ctx.strokeStyle = 'rgba(146, 94, 52, .55)';
      ctx.stroke();

      /* 양옆 돌기둥 */
      for (var sg = -1; sg <= 1; sg += 2) {
        var px = cx + sg * (aw / 2 + S * 0.012);
        var pw = S * 0.058, ph = ah * 0.62;
        ctx.fillStyle = 'rgba(26, 18, 12, .9)';
        ctx.fillRect(px - pw / 2, baseY - ph, pw, ph);
        ctx.strokeStyle = 'rgba(150, 100, 58, .38)';
        ctx.lineWidth = 2;
        for (var r = 1; r <= 4; r++) {
          var yy = baseY - ph + ph * (r / 5);
          ctx.beginPath();
          ctx.moveTo(px - pw / 2, yy);
          ctx.lineTo(px + pw / 2, yy);
          ctx.stroke();
        }
      }

      /* 벽돌 결 */
      ctx.strokeStyle = 'rgba(120, 76, 44, .16)';
      ctx.lineWidth = 1.5;
      for (var b = 1; b <= 3; b++) {
        var yy2 = baseY - ah * (b / 4.2);
        ctx.beginPath();
        ctx.moveTo(cx - aw / 2 + 4, yy2);
        ctx.quadraticCurveTo(cx, yy2 + ah * 0.05, cx + aw / 2 - 4, yy2);
        ctx.stroke();
      }

      /* 불꽃 — 아래는 노랗게, 위로 갈수록 주황으로 사라지는 그라데이션 */
      var gfWarm = ctx.createLinearGradient(0, baseY, 0, baseY - S * 0.56);
      gfWarm.addColorStop(0, 'rgba(255, 248, 214, 1)');
      gfWarm.addColorStop(0.28, 'rgba(255, 196, 84, .98)');
      gfWarm.addColorStop(0.65, 'rgba(255, 120, 24, .80)');
      gfWarm.addColorStop(1, 'rgba(255, 70, 8, 0)');
      var gfCore = ctx.createLinearGradient(0, baseY, 0, baseY - S * 0.34);
      gfCore.addColorStop(0, 'rgba(255, 252, 232, .98)');
      gfCore.addColorStop(0.45, 'rgba(255, 232, 150, .92)');
      gfCore.addColorStop(1, 'rgba(255, 190, 70, 0)');
      var flayers = [
        { n: 5, w: 0.215, h: 0.46, a: 0.78, sp: 0.8, grad: gfWarm },
        { n: 6, w: 0.105, h: 0.40, a: 0.86, sp: 1.2, grad: gfWarm },
        { n: 5, w: 0.058, h: 0.24, a: 0.92, sp: 1.7, grad: gfCore }
      ];
      for (var ly = 0; ly < flayers.length; ly++) {
        var ly3 = flayers[ly];
        ctx.fillStyle = ly3.grad;
        ctx.globalAlpha = ly3.a * flick;
        for (var i = 0; i < ly3.n; i++) {
          var off = (i - (ly3.n - 1) / 2) / Math.max(1, ly3.n - 1);
          var ph2 = t * (2.0 + i * 0.41) * ly3.sp + i * 1.7;
          var sway = Math.sin(ph2) * S * 0.014;
          var hh = S * ly3.h * (0.74 + 0.26 * Math.sin(ph2 * 1.3 + i)) * (1 - Math.abs(off) * 0.45);
          var ww = S * ly3.w * (1 - Math.abs(off) * 0.22);
          flamePath(ctx, cx + off * aw * 0.40 + sway * 0.4, baseY - S * 0.03, ww, hh, sway * 2.4);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      /* 가운데 큰 불꽃 하나 */
      var big = Math.sin(t * 2.6) * S * 0.014;
      flamePath(ctx, cx + big * 0.5, baseY - S * 0.03, S * 0.09, S * 0.62 * (0.92 + 0.08 * Math.sin(t * 3.1)), big);
      ctx.fillStyle = gfWarm;
      ctx.globalAlpha = 0.75;
      ctx.fill();
      ctx.globalAlpha = 1;

      /* 장작 — 불 앞쪽에 놓여 불꽃이 뒤에서 타오르는 것처럼 */
      for (var Lg = 0; Lg < 3; Lg++) {
        var lx = cx + (Lg - 1) * aw * 0.16;
        var lyy = baseY - S * 0.018 - (Lg === 1 ? S * 0.040 : 0);
        ctx.save();
        ctx.translate(lx, lyy);
        ctx.rotate((Lg - 1) * 0.26);
        var lw = aw * 0.40, lh = S * 0.058;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-lw / 2, -lh / 2, lw, lh, lh * 0.45);
        else ctx.rect(-lw / 2, -lh / 2, lw, lh);
        ctx.fillStyle = '#3d2513';
        ctx.fill();
        ctx.strokeStyle = 'rgba(178, 112, 60, .55)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(208, 140, 80, .30)';
        ctx.lineWidth = 1.6;
        for (var gr = -1; gr <= 1; gr++) {
          ctx.beginPath();
          ctx.moveTo(-lw * 0.34, gr * lh * 0.22);
          ctx.lineTo(lw * 0.34, gr * lh * 0.22);
          ctx.stroke();
        }
        /* 자른 단면 */
        ctx.beginPath();
        ctx.ellipse(lw / 2, 0, lh * 0.30, lh * 0.48, 0, 0, TAU);
        ctx.fillStyle = '#774c24';
        ctx.fill();
        ctx.strokeStyle = 'rgba(228, 164, 102, .6)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.restore();
      }

      /* 장작 사이 타는 불씨 */
      for (var k = 0; k < 6; k++) {
        var fx = cx + Math.sin(t * 1.7 + k * 2.1) * aw * 0.22;
        drawGlow(ctx, '#ff8a2a', fx, baseY - S * 0.045, S * 0.02, 0.5 * flick);
      }

      /* 불씨 */
      if (embers.length < 28 && Math.random() < 0.5) {
        embers.push({ x: cx + rnd(-aw * 0.28, aw * 0.28), y: baseY - S * 0.16, vy: rnd(0.05, 0.17) * S, ph: rnd(0, TAU), age: 0, life: rnd(1.4, 3.4), r: rnd(1.5, 3.6) });
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (var e = embers.length - 1; e >= 0; e--) {
        var em = embers[e];
        em.age += dt;
        if (em.age > em.life) { embers.splice(e, 1); continue; }
        em.y -= em.vy * dt * (1 - em.age / em.life * 0.5);
        em.x += Math.sin(em.age * 3 + em.ph) * S * 0.02 * dt;
        var kk = 1 - em.age / em.life;
        drawGlow(ctx, '#ffb15a', em.x, em.y, em.r * 4 * (0.4 + kk), 0.5 * kk * flick);
      }
      ctx.restore();
    }

    /* ---- 🌊 네온 물결 ---- */
    function drawWave(ctx, now, dt) {
      var t = tNow;
      var horizon = H * 0.45;
      drawGlow(ctx, '#ff2fa0', W * 0.5, horizon, S * 0.9, 0.18);
      drawGlow(ctx, '#1fd8ff', W * 0.5, horizon, S * 0.6, 0.16);

      /* 지는 네온 해 */
      var sunR = S * 0.17;
      var sunY = horizon + S * 0.004;
      var gsun = ctx.createLinearGradient(0, sunY - sunR, 0, sunY);
      gsun.addColorStop(0, 'rgba(255, 232, 130, .92)');
      gsun.addColorStop(0.5, 'rgba(255, 120, 60, .92)');
      gsun.addColorStop(1, 'rgba(255, 44, 158, .92)');
      ctx.beginPath();
      ctx.arc(W * 0.5, sunY, sunR, Math.PI, 0);
      ctx.fillStyle = gsun;
      ctx.fill();
      /* 해의 가로 줄 */
      ctx.fillStyle = '#000';
      for (var sl = 0; sl < 5; sl++) {
        ctx.fillRect(W * 0.5 - sunR, sunY - sunR * (0.10 + sl * 0.16), sunR * 2, sunR * (0.035 + sl * 0.012));
      }

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      /* 지평선 */
      ctx.beginPath();
      ctx.moveTo(0, horizon);
      ctx.lineTo(W, horizon);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(190,250,255,' + (0.65 + 0.2 * Math.sin(t * 2)) + ')';
      ctx.stroke();

      /* 가로 물결 — 두 번 그려 네온 번짐 */
      var rows = 18;
      for (var j = 1; j <= rows; j++) {
        var f = j / rows;
        var y0 = horizon + (H * 1.08 - horizon) * f * f;
        var amp = S * 0.014 + S * 0.052 * f * f;
        var hue = 186 + 112 * f;
        ctx.beginPath();
        for (var x = 0; x <= W + 6; x += 6) {
          var u = x / W;
          var y = y0 + Math.sin(u * 8.2 - t * 1.6 + f * 5.5) * amp * (0.45 + 0.55 * Math.sin(u * 3.0 + t * 0.7)) +
            Math.sin(u * 3.1 + t * 0.85 + f * 2.0) * amp * 0.55;
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        var base = 'hsla(' + hue + ',100%,74%,';
        ctx.lineWidth = (1 + 2.2 * f) * 3.8;
        ctx.strokeStyle = base + (0.12 + 0.14 * f) + ')';
        ctx.stroke();
        ctx.lineWidth = 1 + 2.2 * f;
        ctx.strokeStyle = base + (0.66 + 0.32 * f) + ')';
        ctx.stroke();
      }

      /* 세로 결 */
      var cols = 16;
      for (var k = -cols; k <= cols; k++) {
        var uu = k / cols;
        ctx.beginPath();
        for (var s = 0; s <= 1.001; s += 0.07) {
          var px = W * 0.5 + uu * W * 0.66 * (0.16 + s);
          var py = horizon + (H * 1.06 - horizon) * s * s;
          px += Math.sin(s * 5 + t * 1.2 + uu * 3.5) * S * 0.02 * s;
          if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        var vbase = 'hsla(' + (306 - Math.abs(uu) * 55) + ',100%,76%,';
        ctx.lineWidth = 4.5;
        ctx.strokeStyle = vbase + '0.14)';
        ctx.stroke();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = vbase + '0.52)';
        ctx.stroke();
      }

      /* 바닥으로 흐르는 빛무리 */
      var sweep = (t * 0.22) % 1;
      drawGlow(ctx, '#63f0ff', W * (0.1 + sweep * 0.8), horizon + (H - horizon) * 0.45, S * 0.35, 0.10);
      ctx.restore();
    }

    function drawContent(L, g, w, h, s, now, dt) {
      var oW = W, oH = H, oS = S;
      W = w; H = h; S = s;
      try {
        if (L.content === 'fire') drawFire(g, now, dt);
        else if (L.content === 'wave') drawWave(g, now, dt);
        else if (L.content === 'tree') CaneScene.draw(g, w, h, s, tNow, true, true);
        else if (L.content === 'space') Space.renderTo(g, w, h, now, dt);
        else if (L.content === 'video') drawVid(g, L, w, h);
        else drawEyes(g, dt);
      } finally { W = oW; H = oH; S = oS; }
    }

    /* 🔄 면 안의 내용만 회전해서 그린다 — 꼭짓점(틀)은 그대로.
       90°/270° 에서는 내용의 가로·세로를 바꿔 그리므로(회전한 사각형이 면과 정확히
       같은 크기) 늘리거나 잘리지 않고 면을 꽉 채운다. */
    function drawContentRot(L, g, w, h, now, dt) {
      var rot = layerRot(L), qd = rot === 90 || rot === 270;
      if (!rot) { drawContent(L, g, w, h, Math.min(w, h), now, dt); return; }
      var vw = qd ? h : w, vh = qd ? w : h;
      g.save();
      g.translate(w / 2, h / 2);
      g.rotate(rot * Math.PI / 180);
      g.translate(-vw / 2, -vh / 2);
      drawContent(L, g, vw, vh, Math.min(vw, vh), now, dt);
      g.restore();
    }

    /* ===================== 가이드(격자·손잡이) ===================== */
    function polyPath(g, pts) {
      if (!pts.length) return;
      g.beginPath();
      for (var i = 0; i < pts.length; i++) {
        if (i === 0) g.moveTo(pts[i][0], pts[i][1]);
        else g.lineTo(pts[i][0], pts[i][1]);
      }
      g.closePath();
    }

    function centroid(pts) {
      var x = 0, y = 0;
      for (var i = 0; i < pts.length; i++) { x += pts[i][0]; y += pts[i][1]; }
      return [x / Math.max(1, pts.length), y / Math.max(1, pts.length)];
    }

    function drawGui() {
      var g = ctxG;
      g.setTransform(DPR, 0, 0, DPR, 0, 0);
      g.clearRect(0, 0, W, H);
      guiOn = true;

      /* 고르지 않은 면 — 반투명 테두리만 (누르면 그 면으로 전환) */
      for (var i = 0; i < layers.length; i++) {
        var L = layers[i];
        if (L === active || !L.visible) continue;
        var sp = polyStage(L);
        if (!sp.length) continue;
        polyPath(g, sp);
        g.fillStyle = 'rgba(90, 200, 255, .05)';
        g.fill();
        g.setLineDash([9, 7]);
        g.lineWidth = 2;
        g.strokeStyle = 'rgba(126, 224, 255, .38)';
        g.stroke();
        g.setLineDash([]);
        var c = centroid(sp);
        var lf = Math.round(clamp(Math.min(W, H) * 0.024, 13, 26));
        g.font = lf + 'px "Jua", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = 'rgba(168, 230, 255, .72)';
        /* 여러 면이 같은 자리에 겹칠 때 이름표가 엉키지 않게 살짝씩 비킨다 */
        g.fillText((i + 1) + '면 ' + EMOJI[L.content], c[0], c[1] + (i % 3 - 1) * lf * 1.4);
      }

      var A = active;
      if (!A || !A._m) return;
      var m = A._m;
      var asp = polyStage(A);

      /* 격자 — 다각형 안쪽만 */
      g.save();
      polyPath(g, asp);
      g.clip();
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(120, 214, 255, .22)';
      var N = 12, a, j, q;
      for (a = 0; a <= N; a++) {
        g.beginPath();
        for (j = 0; j <= 40; j++) {
          q = uvScreen(A, a / N, j / 40);
          if (j === 0) g.moveTo(q[0], q[1]); else g.lineTo(q[0], q[1]);
        }
        g.stroke();
        g.beginPath();
        for (j = 0; j <= 40; j++) {
          q = uvScreen(A, j / 40, a / N);
          if (j === 0) g.moveTo(q[0], q[1]); else g.lineTo(q[0], q[1]);
        }
        g.stroke();
      }
      g.restore();

      /* 다각형 테두리 */
      polyPath(g, asp);
      g.lineWidth = 2.5;
      g.strokeStyle = 'rgba(126, 232, 255, .92)';
      g.stroke();

      /* 변 가운데 + 표시 — 두 번 탭하면 점이 생긴다 */
      g.strokeStyle = 'rgba(160, 236, 255, .55)';
      g.lineWidth = 2;
      for (i = 0; i < asp.length; i++) {
        var a1 = asp[i], b1 = asp[(i + 1) % asp.length];
        var mx = (a1[0] + b1[0]) / 2, my = (a1[1] + b1[1]) / 2;
        var r = 6;
        g.beginPath();
        g.moveTo(mx - r, my); g.lineTo(mx + r, my);
        g.moveTo(mx, my - r); g.lineTo(mx, my + r);
        g.stroke();
      }

      /* 지금 잡은(또는 잡을) 변을 밝게 — 끌면 양 끝 두 점이 같이 움직인다 */
      var hiEdge = (drag && drag.L === A && drag.kind === 'e') ? drag.idx
        : ((hover && hover.L === A && hover.kind === 'e') ? hover.idx : -1);
      if (hiEdge >= 0 && asp[hiEdge]) {
        var hb2 = asp[(hiEdge + 1) % asp.length];
        g.beginPath();
        g.moveTo(asp[hiEdge][0], asp[hiEdge][1]);
        g.lineTo(hb2[0], hb2[1]);
        g.lineWidth = 7;
        g.strokeStyle = 'rgba(255, 206, 84, .9)';
        g.stroke();
      }

      /* 가운데 십자 */
      var cc = uvScreen(A, 0.5, 0.5);
      g.strokeStyle = 'rgba(120, 230, 255, .5)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(cc[0] - 16, cc[1]); g.lineTo(cc[0] + 16, cc[1]);
      g.moveTo(cc[0], cc[1] - 16); g.lineTo(cc[0], cc[1] + 16);
      g.stroke();

      /* 손잡이 — 코너 4개 + 추가 꼭짓점 */
      var hs = Math.max(15, Math.min(W, H) * 0.022);
      var free = 0;
      for (i = 0; i < A.poly.length; i++) {
        var it = A.poly[i];
        var pp = asp[i];
        if (!pp) continue;
        if (typeof it === 'number') {
          var act = (drag && drag.L === A && drag.kind === 'c' && drag.idx === it) ||
            (hover && hover.L === A && hover.kind === 'c' && hover.idx === it);
          var R = act ? hs * 1.2 : hs;
          g.beginPath();
          g.arc(pp[0], pp[1], R, 0, TAU);
          g.fillStyle = act ? 'rgba(255, 206, 84, .96)' : 'rgba(8, 26, 44, .82)';
          g.fill();
          g.lineWidth = 3;
          g.strokeStyle = act ? '#241703' : '#63e2ff';
          g.stroke();
          g.fillStyle = act ? '#241703' : '#d6f6ff';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.font = 'bold ' + Math.round(R * 1.02) + 'px sans-serif';
          g.fillText(String(it + 1), pp[0], pp[1] + 1);
          g.font = Math.round(Math.max(11, hs * 0.72)) + 'px sans-serif';
          g.textAlign = 'left';
          g.fillStyle = 'rgba(160, 232, 255, .75)';
          g.fillText(CN[it], pp[0] + R + 6, pp[1] - R * 0.5);
        } else {
          free++;
          var act2 = (drag && drag.L === A && drag.kind === 'p' && drag.idx === i) ||
            (hover && hover.L === A && hover.kind === 'p' && hover.idx === i);
          var R2 = act2 ? hs * 1.15 : hs * 0.9;
          g.save();
          g.translate(pp[0], pp[1]);
          g.rotate(Math.PI / 4);
          g.beginPath();
          g.rect(-R2, -R2, R2 * 2, R2 * 2);
          g.fillStyle = act2 ? 'rgba(255, 214, 96, .98)' : 'rgba(48, 20, 8, .88)';
          g.fill();
          g.lineWidth = 2.5;
          g.strokeStyle = act2 ? '#2a1a02' : '#ffb54d';
          g.stroke();
          g.restore();
          g.fillStyle = act2 ? '#2a1a02' : '#ffe0a8';
          g.font = 'bold ' + Math.round(Math.max(10, hs * 0.9)) + 'px sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(String(i + 1), pp[0], pp[1] + 1);
        }
      }

      /* 안내 */
      var txt = (layers.indexOf(A) + 1) + '면 ' + NAME[A.content] + ' · ' + A.poly.length + '점 — 변·안쪽을 끌면 이동, 변 두 번 탭 = 점 추가, 점 길게 = 삭제';
      var fs = Math.round(clamp(Math.min(W, H) * 0.024, 12, 22));
      g.font = fs + 'px "Jua", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      var tw = g.measureText(txt).width;
      var ty = Math.max(fs * 2.6, 92);
      var boxW = Math.min(W - 24, tw + fs * 2), boxH = fs * 2.1;
      g.fillStyle = 'rgba(6, 14, 24, .74)';
      g.beginPath();
      if (g.roundRect) g.roundRect(W / 2 - boxW / 2, ty - boxH / 2, boxW, boxH, boxH / 2);
      else g.rect(W / 2 - boxW / 2, ty - boxH / 2, boxW, boxH);
      g.fill();
      g.strokeStyle = 'rgba(120, 214, 255, .35)';
      g.lineWidth = 1.5;
      g.stroke();
      g.fillStyle = '#bfeaff';
      g.fillText(txt, W / 2, ty + 1);
    }

    function clearGui() {
      if (!guiOn) return;
      ctxG.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctxG.clearRect(0, 0, W, H);
      guiOn = false;
    }

    /* ===================== 명령 (툴바·리모컨) ===================== */
    function setContent(c, silent) {
      if (CONTENTS.indexOf(c) < 0 || !active) return false;
      if (c === 'yt' && !active.ytId) return false;
      active.content = c;
      refreshAll();
      syncYt();
      syncVid();
      updateTools();
      saveLayers();
      if (!silent) publish(true);
      return true;
    }

    /* 유튜브 주소에서 영상 ID 11자만 뽑는다.
       youtu.be / watch?v= / embed / shorts / live / v(옛 임베드) / #!v= / 그냥 ID
       어느 모양이 와도 같은 ID 가 나오게 한다 — 어느 쪽으로 넣어도 반복 재생이 걸린다. */
    function parseYt(v) {
      if (!v) return '';
      var str = String(v).trim();
      if (!str) return '';
      if (/^[A-Za-z0-9_-]{11}$/.test(str)) return str;
      str = str.replace(/^[\s"'<]+|[\s"'>]+$/g, '');
      var m = str.match(/(?:youtu\.be\/|[?&#]v=|\/embed\/|\/shorts\/|\/live\/|\/v\/)([A-Za-z0-9_-]{11})/);
      if (m) return m[1];
      /* 위 모양이 아닌 유튜브 주소 — 호스트를 떼고 남은 경로·쿼리에서 11자 토큰을 찾는다
         (호스트를 안 떼면 www.youtube 처럼 11자인 낱말을 ID 로 잘못 집는다) */
      if (/youtu\.?be/i.test(str)) {
        var rest = str.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^[^\/?#]*/, '');
        var all = rest.match(/[A-Za-z0-9_-]{11}/g) || [];
        for (var i = 0; i < all.length; i++) {
          if (!/^(embed|watch|shorts|videos?|playlist|channel|feature|related)$/i.test(all[i])) return all[i];
        }
      }
      return '';
    }

    /* 반복 재생의 기본은 loop=1&playlist=ID — 유튜브가 끝나면 스스로 처음부터 다시 튼다.
       그 위에 enablejsapi=1 로 플레이어와 대화를 열어 둔다(아래 ytGuard 가 마지막 보루).
       controls=0 — 가운데 ⏸·◀▶ 버튼과 아래 재생 바·전체화면 버튼을 아예 그리지 않는다.
       (문·벽에 쏘는 화면이라 컨트롤이 비치면 안 된다. disablekb 는 스페이스바 일시정지,
        fs=0 는 전체화면 버튼, iv_load_policy=3 은 영상 위 주석·카드,
        cc_load_policy=0 은 자막까지 막는다 — 컨트롤이 없으면 자막을 끌 수도 없으니) */
    function ytSrc(id) {
      var s = 'https://www.youtube.com/embed/' + id +
        '?autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1' +
        '&controls=0&disablekb=1&fs=0&iv_load_policy=3&cc_load_policy=0&loop=1&playlist=' + id;
      /* origin 을 적어 두면 이 페이지에서 온 명령만 받는다(값은 지금 주소 그대로라 어긋날 일이 없다) */
      var org = '';
      try { org = location.origin || ''; } catch (e) { org = ''; }
      if (/^https?:/i.test(org)) s += '&origin=' + encodeURIComponent(org);
      return s;
    }

    /* QA 확인용 — 마지막으로 보낸 명령(최대 40개). Map.ytLog() 로 읽는다 */
    var ytSent = [];

    function ytPost(L, func, args) {
      try {
        if (!(L.ytf && L.ytf.contentWindow)) return false;
        L.ytf.contentWindow.postMessage(JSON.stringify({
          event: 'command', func: func, args: args || []
        }), '*');
        ytSent.push({ id: L.id, func: func, args: args || [], t: Date.now() });
        if (ytSent.length > 40) ytSent.shift();
        return true;
      } catch (e) { return false; }
    }

    /* ===================== 🔁 무한 반복 (유튜브) =====================
       loop=1 만으로는 모바일·인앱 브라우저에서 한 번 재생하고 멈추거나 추천 영상
       화면으로 넘어가는 일이 있다. 그래서 위젯에 listening 을 걸어 상태를 받아 두고,
       정말로 끝나 멈춰 있으면 seekTo(0)+playVideo 로 처음부터 다시 튼다.
       (유튜브 위젯은 부모가 listening 을 보내야 상태를 흘려보낸다)

       다만 ENDED 마다 곧바로 되감으면 안 된다 — controls=0 이어도 유튜브는
       seekTo·playVideo 명령을 받으면 제목·가운데 ⏸ 버튼·공유·YouTube 로고를
       몇 초 동안 다시 띄운다. loop=1&playlist 로 스스로 도는 경우가 대부분이라,
       끝났다는 신호를 받고도 잠깐(1.2초) 기다려 정말 멈춰 있을 때만 되감는다. */
    var ytGuard = {};      /* L.id -> { state, at, restartAt, listenAt } */

    function ytG(L) {
      return ytGuard[L.id] || (ytGuard[L.id] = { state: -1, at: 0, restartAt: 0, listenAt: 0, endTimer: 0 });
    }

    function ytIsLive(L) {
      var src = '';
      try { src = String(L.ytf && L.ytf.getAttribute('src') || ''); } catch (e) { src = ''; }
      return src.indexOf('youtube.com/embed/') >= 0;
    }

    function ytListen(L) {
      if (!L || !L.ytf || !ytIsLive(L)) return false;
      try {
        L.ytf.contentWindow.postMessage(JSON.stringify({
          event: 'listening', id: L.id, channel: 'widget'
        }), '*');
        ytG(L).listenAt = Date.now();
        return true;
      } catch (e) { return false; }
    }

    /* iframe 이 새로 열리면 위젯이 listening 을 잊는다 — 몇 번에 걸쳐 다시 건다 */
    function ytListenSoon(L) {
      ytListen(L);
      [400, 1500, 4000].forEach(function (ms) {
        setTimeout(function () { ytListen(L); }, ms);
      });
    }

    /* 처음부터 다시 — 명령이 한 번 씹히는 브라우저가 있어 한 번 더 보낸다.
       force: 리모컨·툴바로 면을 다시 보여 줄 때처럼 바로 되감아야 하는 경우 */
    function ytRestart(L, force) {
      var g = ytG(L), now = Date.now();
      if (!force && g.restartAt && now - g.restartAt < 700) return false;
      g.restartAt = now;
      ytPost(L, 'seekTo', [0, true]);
      ytPost(L, 'playVideo');
      setTimeout(function () {
        if (g.state === 0 && ytIsLive(L)) {
          ytPost(L, 'seekTo', [0, true]);
          ytPost(L, 'playVideo');
        }
      }, 900);
      return true;
    }

    /* 끝났다(ENDED)는 신호 — 바로 되감지 않고 조금 기다린다.
       그 사이 유튜브가 스스로 다시 틀면(state 1) 백업 명령을 보내지 않는다. */
    function ytOnEnded(L) {
      var g = ytG(L);
      if (g.endTimer) { clearTimeout(g.endTimer); g.endTimer = 0; }
      if (!(L.content === 'yt' && L.visible && st.mode === 'map')) return;
      g.endTimer = setTimeout(function () {
        g.endTimer = 0;
        if (g.state !== 0) return;            /* 네이티브 루프가 이미 다시 틀었다 */
        if (!(L.content === 'yt' && L.visible && st.mode === 'map')) return;
        ytRestart(L, true);
      }, 1200);
    }

    function ytOnState(L, s) {
      s = Number(s);
      if (!isFinite(s)) return;
      var g = ytG(L);
      g.state = s; g.at = Date.now();
      if (s === 0) ytOnEnded(L);
      else if (s === 1 && g.endTimer) { clearTimeout(g.endTimer); g.endTimer = 0; }
    }

    function ytLayerOf(src, id) {
      for (var i = 0; i < layers.length; i++) {
        var L = layers[i];
        if (!L.ytf) continue;
        if (src && L.ytf.contentWindow === src) return L;
        if (!src && id && L.id === id) return L;
      }
      return null;
    }

    window.addEventListener('message', function (e) {
      var d = e.data;
      if (typeof d === 'string') {
        if (d.indexOf('"event"') < 0) return;
        try { d = JSON.parse(d); } catch (x) { return; }
      }
      if (!d || typeof d !== 'object' || !d.event) return;
      var org = String(e.origin || '');
      if (org && org.indexOf('youtube') < 0) return;
      var L = ytLayerOf(e.source, d.id);
      if (!L) return;
      if (d.event === 'infoDelivery' && d.info && typeof d.info === 'object') {
        if ('playerState' in d.info) ytOnState(L, d.info.playerState);
      } else if (d.event === 'onStateChange') {
        ytOnState(L, d.info);
      }
    });

    /* 보이는 유튜브 면이 오랫동안 아무 소식이 없으면 listening 을 다시 건다 */
    function ytKeepAlive() {
      for (var i = 0; i < layers.length; i++) {
        var L = layers[i];
        if (!L.ytf || L.content !== 'yt' || !L.visible || !L.ytId) continue;
        if (Date.now() - ytG(L).listenAt < 10000) continue;
        ytListen(L);
      }
    }

    /* ===================== 🎬 내 영상 (로컬 파일) ===================== */
    /* 파일은 localStorage 에 담을 수 없어서 새로 고치면 자리만 남는다.
       그리는 것은 언제나 캔버스 drawImage 라서, 점을 더해 삼각 메시가 되면
       트리·우주와 똑같이 꼭짓점 모양대로 늘어나고 휘어진다. */
    function ensureVid() {
      if (!active) return null;
      if (active.vid) return active.vid;
      var lay = active;                 /* 이 <video> 가 붙는 면 — 면을 바꿔도 이 면을 따라간다 */
      var v = document.createElement('video');
      v.className = 'maplayer__vid';
      v.setAttribute('playsinline', '');
      v.setAttribute('webkit-playsinline', '');
      v.setAttribute('disablepictureinpicture', '');
      v.setAttribute('aria-hidden', 'true');
      v.setAttribute('tabindex', '-1');
      v.loop = true;
      v.setAttribute('loop', '');      /* loop 속성이 빠진 브라우저에서도 끝나면 처음부터 */
      v.autoplay = true;
      v.playsInline = true;
      v.muted = true;
      v.preload = 'auto';
      /* loop 를 무시하는 모바일·인앱 브라우저 대비 — 끝나면 스스로 처음부터 다시 */
      v.addEventListener('ended', function () {
        try { v.currentTime = 0; } catch (e) { }
        if (!lay.vidUrl) return;
        if (!(lay.content === 'video' && lay.visible && st.mode === 'map')) return;
        try { var p = v.play(); if (p && p.catch) p.catch(function () { }); } catch (e) { }
      });
      root.appendChild(v);
      lay.vid = v;
      return v;
    }

    function vidPlaceholder(g, w, h) {
      var s = Math.min(w, h);
      g.fillStyle = '#04070d';
      g.fillRect(0, 0, w, h);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = 'rgba(120, 200, 255, .14)';
      g.beginPath();
      g.arc(w / 2, h / 2 - s * 0.07, s * 0.17, 0, TAU);
      g.fill();
      g.fillStyle = 'rgba(210, 238, 255, .82)';
      g.font = Math.round(clamp(s * 0.1, 18, 64)) + 'px "Jua", sans-serif';
      g.fillText('🎬', w / 2, h / 2 - s * 0.075);
      g.font = Math.round(clamp(s * 0.045, 11, 26)) + 'px "Jua", sans-serif';
      g.fillStyle = 'rgba(180, 214, 240, .78)';
      g.fillText('🎬 내 영상 버튼으로 동영상을 골라 주세요', w / 2, h / 2 + s * 0.13);
    }

    /* <video> 를 면에 꽉 차게(cover) 그린다 — 세로 릴스도 찌그러지지 않는다.
       면의 가로·세로 배율이 달라도(세로로 긴 틀) 화면에서 영상 비율이 지켜지도록
       로컬 크기를 미리 상쇄한다. 🖼 원본(contain) 이면 다 보이고 남는 쪽은 검은 여백. */
    function drawVid(g, L, w, h) {
      var v = L.vid;
      if (!v || !v.videoWidth || v.readyState < 2) { vidPlaceholder(g, w, h); return; }
      var va = v.videoWidth / v.videoHeight;
      var sc = layerScreenWH(L), rot = layerRot(L), qd = rot === 90 || rot === 270;
      /* 그린 상자(w×h)의 x·y 가 화면에서 늘어나는 정도. 90°/270° 에서는 내용의 x 가
         면의 **세로**로 가므로 배율도 세로/가로를 맞바꿔야 한다(안 맞바꾸면 영상이 찌그러진다) */
      var sx = sc ? (qd ? sc.h / w : sc.w / w) : 1;
      var sy = sc ? (qd ? sc.w / h : sc.h / h) : 1;
      if (!(sx > 1e-4) || !(sy > 1e-4)) { sx = 1; sy = 1; }
      var rap = va * sy / sx;              /* 로컬 px 기준 영상 가로/세로 */
      var cover = L.fit !== 'contain', dw, dh;
      if (cover) {
        if (w / h >= rap) { dw = w; dh = w / rap; }
        else { dh = h; dw = h * rap; }
      } else {
        if (w / h >= rap) { dh = h; dw = h * rap; }
        else { dw = w; dh = w / rap; }
      }
      if (!cover && (dw < w - 0.5 || dh < h - 0.5)) {
        g.fillStyle = '#000';
        g.fillRect(0, 0, w, h);
      }
      try {
        g.drawImage(v, (w - dw) / 2, (h - dh) / 2, dw, dh);
      } catch (e) { vidPlaceholder(g, w, h); }
    }

    function setVideoFile(file) {
      if (!active || !file) return false;
      var name = file.name || '동영상';
      var type = String(file.type || '');
      if (type && type.indexOf('video/') !== 0 && !/\.(mp4|m4v|mov|webm|ogv|ogg|avi|mkv)$/i.test(name)) {
        toastMap('동영상 파일만 고를 수 있어요');
        return false;
      }
      var v = ensureVid();
      if (!v) return false;
      if (active.vidUrl) { try { URL.revokeObjectURL(active.vidUrl); } catch (e) { } }
      active.vidUrl = '';
      var url = '';
      try { url = URL.createObjectURL(file); } catch (e) { url = ''; }
      if (!url) { toastMap('이 기기에서는 영상 파일을 열 수 없어요'); return false; }
      active.vidUrl = url;
      active.vidName = name;
      active.vidMuted = true;
      v.muted = true;
      v.src = url;
      try { v.load(); } catch (e) { }
      active.content = 'video';
      active.visible = true;
      try { var p = v.play(); if (p && p.catch) p.catch(function () { }); } catch (e) { }
      syncVid();
      refreshAll();
      updateTools();
      saveLayers();
      publish(true);
      toastMap('🎬 ' + name + ' 붙임');
      return true;
    }

    /* 보이는 동안만 재생 — 매 프레임 불러도 상태가 같으면 아무 일도 안 한다 */
    function syncVid() {
      for (var i = 0; i < layers.length; i++) {
        var L = layers[i];
        if (!L.vid) continue;
        var on = L.content === 'video' && !!L.vidUrl && !!L.visible && st.mode === 'map';
        if (on) {
          if (L.vid.ended || (L.vid.duration && L.vid.currentTime >= L.vid.duration - 0.05)) {
            /* loop 가 씹혔거나 마지막 프레임에 멈춰 있으면 처음으로 되감는다 */
            try { L.vid.currentTime = 0; } catch (e) { }
          }
          if (L.vid.paused) { try { var pr = L.vid.play(); if (pr && pr.catch) pr.catch(function () { }); } catch (e) { } }
        } else if (!L.vid.paused) {
          try { L.vid.pause(); } catch (e) { }
        }
      }
    }

    function toggleVidSound() {
      if (!active || !active.vid) return false;
      active.vidMuted = !active.vidMuted;
      active.vid.muted = active.vidMuted;
      if (!active.vidMuted) {
        try { var p = active.vid.play(); if (p && p.catch) p.catch(function () { }); } catch (e) { }
      }
      updateTools();
      toastMap(active.vidMuted ? '🔇 영상 소리 꺼짐' : '🔊 영상 소리 켜짐');
      return !active.vidMuted;
    }

    function hasVideo() { return !!(active && active.vidUrl); }

    /* 화면에 보이는 면의 콘텐츠가 yt 일 때만 재생 — 아니면 멈춘다 */
    function syncYt() {
      layers.forEach(function (L) {
        if (!L.ytf) return;
        var on = L.content === 'yt' && !!L.ytId && !!L.visible && st.mode === 'map';
        L.ytw.classList.toggle('on', on);
        if (on) {
          if (L.ytf.getAttribute('data-id') !== L.ytId) {
            L.ytf.setAttribute('data-id', L.ytId);
            L.ytf.src = ytSrc(L.ytId);
            ytGuard[L.id] = { state: -1, at: 0, restartAt: 0, listenAt: 0, endTimer: 0 };
            ytListenSoon(L);      /* 새 플레이어에 다시 상태 통화를 연결 */
          } else if (ytG(L).state === 0) {
            /* 숨겼다가 다시 보여 줄 때 이미 끝나 있으면 처음부터 */
            ytRestart(L, true);
          }
        } else if (L.ytf.getAttribute('src')) {
          ytPost(L, 'pauseVideo');
        }
      });
    }

    function setYouTube(url, silent) {
      var id = parseYt(url);
      if (!id || !active) return false;
      active.ytUrl = String(url).trim();
      active.ytId = id;
      active.content = 'yt';
      LS.set('ytUrl', active.ytUrl);   /* 예전 키도 함께 남겨 둔다 */
      LS.set('ytId', id);
      syncYt();
      refreshAll();
      updateTools();
      saveLayers();
      if (!silent) publish(true);
      return true;
    }

    /* 도구 막대·메뉴 숨기기 — 아래·위 끝 꼭짓점까지 화면 끝에서 그대로 잡을 수 있게.
       숨기면 도구 막대(#mapTools)와 위 메뉴(#menu)가 display:none 이 되고,
       오른쪽 위 구석의 작은 🧰 버튼 하나만 남는다. */
    function setToolsOff(v, silent) {
      toolsOff = !!v;
      var bar = $('#mapTools'), back = $('#btnToolsShow'), mn = $('#menu');
      if (bar) { bar.classList.toggle('off', toolsOff); if (!toolsOff) bar.classList.add('show'); }
      var hideMenu = toolsOff && st.mode === 'map';
      if (mn) { mn.classList.toggle('off', hideMenu); if (!hideMenu) mn.classList.remove('hide'); }
      if (back) back.classList.toggle('hidden', !toolsOff);
      try { document.body.classList.toggle('tools-off', toolsOff); } catch (e) { }
      LS.set('mapToolsOff', toolsOff);
      if (!silent) {
        toastMap(toolsOff ? '🙈 도구·메뉴 숨김 — 화면 오른쪽 위 🧰 로 다시 꺼내요' : '🧰 도구·메뉴 다시 보임');
        publish(true);
      }
      return toolsOff;
    }

    function setEdit(on, silent) {
      edit = !!on;
      var stage = $('#stageMap');
      if (stage) stage.classList.toggle('editing', edit);
      refreshAll();
      renderChips();
      updateTools();
      saveLayers();
      if (!silent) publish(true);
    }

    function updateTools() {
      $$('#mapTools [data-mapc]').forEach(function (b) {
        b.classList.toggle('on', !!active && b.getAttribute('data-mapc') === active.content);
      });
      var b = $('#btnMapEdit');
      if (b) b.textContent = edit ? '✅ 맞춤 완료' : '✏️ 맞추기';
      var sb = $('#btnVidSound');
      if (sb) {
        var sv = !!(active && active.content === 'video' && active.vid && active.vidUrl);
        sb.classList.toggle('hidden', !sv);
        sb.textContent = (active && active.vidMuted) ? '🔇' : '🔊';
        sb.setAttribute('title', (active && active.vidMuted) ? '영상 소리 켜기' : '영상 소리 끄기');
      }
      var pb = $('#btnVidPick');
      if (pb) pb.classList.toggle('on', !!(active && active.content === 'video'));
      /* 🔄 내용 회전 · 🖼 채움/원본 — 지금 각도와 모드를 버튼에 그대로 보여 준다 */
      var rb = $('#btnContentRot');
      if (rb) {
        var rd = active ? layerRot(active) : 0;
        rb.textContent = '🔄 ' + rd + '°';
        rb.classList.toggle('on', rd !== 0);
        rb.setAttribute('title', '면 안의 내용만 90° 돌리기 (지금 ' + rd + '°)');
      }
      var fb = $('#btnFit');
      if (fb) {
        var cf = !!(active && (active.content === 'yt' || active.content === 'video'));
        fb.classList.toggle('hidden', !cf);
        var fit = active && active.fit === 'contain' ? 'contain' : 'cover';
        fb.textContent = fit === 'contain' ? '🖼 원본' : '🖼 채움';
        fb.classList.toggle('on', fit === 'contain');
        fb.setAttribute('title', fit === 'contain'
          ? '유튜브 영상이 잘리지 않게 전체 다 보이기 — 누르면 채움(여백 0)'
          : '유튜브 영상으로 여백 없이 꽉 채우기 — 누르면 원본(전체 다 보임)');
      }
      var eye = $('#btnLayerEye');
      if (eye) eye.textContent = (active && !active.visible) ? '🙈' : '👁';
      renderChips();
    }

    function selectLayer(id, silent) {
      var L = byId(id);
      if (!L || L === active) return;
      active = L;
      drag = null; hover = null;
      LS.set('mapLayerActive', id);
      refreshAll();
      updateTools();
      syncYt();
      if (!silent) publish(true);
    }

    function addLayer(silent) {
      if (layers.length >= MAX_LAYERS) return false;
      var n = layers.length;
      var ins = 0.10 + Math.min(0.14, n * 0.035);
      var top = ins + 0.04, bot = 1 - ins - 0.04;
      var prev = active ? active.content : 'tree';
      var order = ['tree', 'space', 'eye', 'fire', 'wave'];
      var L = makeLayer({
        corners: [[ins, top], [1 - ins, top], [1 - ins, bot], [ins, bot]],
        content: order[(order.indexOf(prev) + 1) % order.length]
      });
      layers.push(L);
      active = L;
      LS.set('mapLayerActive', L.id);
      dirty = true;
      refreshAll();
      updateTools();
      syncYt();
      saveLayers();
      if (!silent) publish(true);
      return true;
    }

    function removeLayer(silent) {
      if (layers.length <= 1 || !active) return false;
      var i = layers.indexOf(active);
      var L = layers[i];
      if (L.ytf) { try { L.ytf.src = 'about:blank'; } catch (e) { } }
      if (L.vid) {
        try { L.vid.pause(); L.vid.removeAttribute('src'); L.vid.load(); } catch (e) { }
        if (L.vid.parentNode) L.vid.parentNode.removeChild(L.vid);
        L.vid = null;
      }
      if (L.vidUrl) { try { URL.revokeObjectURL(L.vidUrl); } catch (e) { } L.vidUrl = ''; }
      if (L.el && L.el.parentNode) L.el.parentNode.removeChild(L.el);
      layers.splice(i, 1);
      active = layers[Math.min(i, layers.length - 1)];
      LS.set('mapLayerActive', active.id);
      dirty = true;
      refreshAll();
      updateTools();
      syncYt();
      saveLayers();
      if (!silent) publish(true);
      return true;
    }

    function moveLayer(dir, silent) {
      var i = layers.indexOf(active);
      var j = i + dir;
      if (i < 0 || j < 0 || j >= layers.length) return false;
      layers.splice(i, 1);
      layers.splice(j, 0, active);
      refreshAll();          /* z-index 만 바꾼다 — iframe 을 다시 붙이지 않는다 */
      updateTools();
      saveLayers();
      if (!silent) publish(true);
      return true;
    }

    function toggleVisible(silent) {
      if (!active) return false;
      active.visible = !active.visible;
      refreshAll();
      updateTools();
      syncYt();
      saveLayers();
      if (!silent) publish(true);
      return true;
    }

    function edgeLen(L, e, sp) {
      var a = sp[e], b = sp[(e + 1) % sp.length];
      return Math.hypot(a[0] - b[0], a[1] - b[1]);
    }

    /* at: 새 점을 놓을 화면 좌표(없으면 긴 변 가운데). uv 는 그 자리의 텍스처 좌표를
       그대로 물려받는다 — 변 위에 놓으면 양옆 점 사이 값이 되고, 나중에 그 점을
       끌어당기면 uv 가 고정된 채라 영상이 그 점을 따라 늘어난다. */
    function addPoint(at, edgeIdx, silent) {
      var L = active;
      if (!L || L.poly.length >= MAX_PTS) return false;
      var v = verts(L);
      if (!v.length) return false;
      var e = (typeof edgeIdx === 'number' && edgeIdx >= 0 && edgeIdx < v.length) ? edgeIdx : -1;
      if (e < 0) {
        var best = -1, bl = -1;
        for (var i = 0; i < v.length; i++) {
          var d = Math.hypot(v[i].p[0] - v[(i + 1) % v.length].p[0], v[i].p[1] - v[(i + 1) % v.length].p[1]);
          if (d > bl) { bl = d; best = i; }
        }
        e = best < 0 ? 0 : best;
      }
      var va = v[e], vb = v[(e + 1) % v.length];
      var p = (at && isFinite(at[0]) && isFinite(at[1])) ? at
        : [(va.p[0] + vb.p[0]) / 2, (va.p[1] + vb.p[1]) / 2];
      var uvm = invProject(L._m, p[0], p[1]);
      var uv = uvm ? [uvm[0], uvm[1]] : [(va.uv[0] + vb.uv[0]) / 2, (va.uv[1] + vb.uv[1]) / 2];
      var q = baseXY(p[0], p[1], L);
      L.poly.splice(e + 1, 0, [
        clamp(q[0], -0.5, 1.5), clamp(q[1], -0.5, 1.5),
        clamp(uv[0], 0, 1), clamp(uv[1], 0, 1)
      ]);
      dirty = true;
      refreshAll();
      updateTools();
      saveLayers();
      if (!silent) publish(true);
      return true;
    }

    function removePoint(idx, silent) {
      var L = active;
      if (!L) return false;
      var free = [];
      for (var i = 0; i < L.poly.length; i++) if (typeof L.poly[i] !== 'number') free.push(i);
      if (!free.length) return false;
      var at = (typeof idx === 'number' && typeof L.poly[idx] !== 'number') ? idx : free[free.length - 1];
      L.poly.splice(at, 1);
      dirty = true;
      refreshAll();
      updateTools();
      saveLayers();
      if (!silent) publish(true);
      return true;
    }

    function resetCorners(silent) {
      if (!active) return false;
      active.corners = normCorners(null);
      active.poly = [0, 1, 2, 3];
      dirty = true;
      refreshAll();
      updateTools();
      saveLayers();
      if (!silent) publish(true);
      return true;
    }

    /* 🔄 내용만 0° → 90° → 180° → 270° 로 돌린다 (틀·꼭짓점은 그대로) */
    function rotateContent(silent) {
      if (!active) return false;
      active.rot = (layerRot(active) + 90) % 360;
      refreshAll();
      updateTools();
      saveLayers();
      if (!silent) { toastMap('🔄 내용 ' + active.rot + '°'); publish(true); }
      return true;
    }

    /* 🔁 틀 + 내용을 통째로 90° — 고른 면의 **모든 꼭짓점**(코너 4개 + 추가 점)을
       면 중심 기준으로 90° 시계방향 회전한다. 회전한 꼭짓점에 원래의 texture uv 가
       그대로 붙어 있으므로 틀과 안의 영상이 한 몸처럼 같이 돈다.
       · 화면이 직사각형이라 정규화(0~1) 좌표를 그대로 돌리면 직각·비율이 틀어진다.
         반드시 W·H 를 곱한 **화면 픽셀 좌표**에서 돌린 뒤 다시 정규화한다.
       · 회전 뒤 꼭짓점이 스테이지 밖으로 나가면 비율 그대로 줄여(2%~98%) 안쪽에 넣는다.
       · 내용각(rot)은 **일부러 건드리지 않는다** — rot 은 틀에 대한 상대 각도라서,
         틀이 90° 도는 것과 동시에 rot 까지 +90 하면 내용이 180° 돌아(거꾸로) 버린다.
         (실측: rot 유지 = 그림이 정확히 90° / rot +90 = 180°) */
    function rotateWhole(silent) {
      var L = active;
      if (!L || !(W > 0) || !(H > 0)) return false;
      var i, items = [];

      /* 면 중심 = 코너 4개의 평균 (픽셀) */
      var cx = 0, cy = 0;
      for (i = 0; i < 4; i++) { cx += L.corners[i][0] * W; cy += L.corners[i][1] * H; }
      cx /= 4; cy /= 4;

      /* 돌릴 점 목록 — 코너 4개 + 자유 꼭짓점([x,y,u,v] 의 x,y). uv 는 건드리지 않는다 */
      for (i = 0; i < 4; i++) (function (k) {
        items.push({
          x: L.corners[k][0] * W, y: L.corners[k][1] * H,
          put: function (x, y) { L.corners[k][0] = x / W; L.corners[k][1] = y / H; }
        });
      })(i);
      for (i = 0; i < L.poly.length; i++) (function (it) {
        if (typeof it === 'number' || it.length < 4) return;
        items.push({
          x: it[0] * W, y: it[1] * H,
          put: function (x, y) { it[0] = x / W; it[1] = y / H; }
        });
      })(L.poly[i]);
      if (!items.length) return false;

      /* 90° 시계방향 (화면은 y 가 아래로 커진다): (dx,dy) → (-dy, dx) */
      for (i = 0; i < items.length; i++) {
        var o = items[i], dx = o.x - cx, dy = o.y - cy;
        o.x = cx - dy;
        o.y = cy + dx;
      }

      /* 스테이지 안쪽(2%~98%)으로 비율 유지 축소 + 밀어 넣기 — 꼭짓점 손잡이가 화면 밖으로
         사라지지 않게 한다. 리모컨의 전체 90° 회전·크기가 걸려 있으면 화면의 안쪽 사각형이
         기본 좌표에서는 가로·세로가 바뀌고 크기도 달라지므로 그것까지 계산에 넣는다. */
      var mg = 0.02, rq = (Math.round(st.rot || 0) % 180) !== 0, gsc = (st.scale || 100) / 100 || 1;
      var inner = 1 - 2 * mg;   /* 화면 가장자리에서 2%씩 띄운 안쪽 */
      var halfX = inner * (rq ? H : W) / 2 / gsc, halfY = inner * (rq ? W : H) / 2 / gsc;
      var ax0 = W / 2 - halfX, ax1 = W / 2 + halfX, ay0 = H / 2 - halfY, ay1 = H / 2 + halfY;
      var x0, x1, y0, y1, j;
      function bounds() {
        x0 = 1e9; x1 = -1e9; y0 = 1e9; y1 = -1e9;
        for (var n = 0; n < items.length; n++) {
          x0 = Math.min(x0, items[n].x); x1 = Math.max(x1, items[n].x);
          y0 = Math.min(y0, items[n].y); y1 = Math.max(y1, items[n].y);
        }
      }
      bounds();
      var bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
      var k = Math.min(1, (ax1 - ax0) / bw, (ay1 - ay0) / bh);
      if (k < 1) {
        var mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
        for (j = 0; j < items.length; j++) {
          items[j].x = mx + (items[j].x - mx) * k;
          items[j].y = my + (items[j].y - my) * k;
        }
        bounds();
      }
      var sx = 0, sy = 0;
      if (x0 < ax0) sx = ax0 - x0; else if (x1 > ax1) sx = ax1 - x1;
      if (y0 < ay0) sy = ay0 - y0; else if (y1 > ay1) sy = ay1 - y1;
      for (j = 0; j < items.length; j++) items[j].put(items[j].x + sx, items[j].y + sy);

      /* 틀을 돌려면 내용도 같은 각도로 돌아간다 — rot 은 그대로 두고, 드래그 상태만 정리 */
      drag = null; hover = null; press = null;
      dirty = true;
      refreshAll();
      updateTools();
      saveLayers();
      if (!silent) { toastMap('🔁 틀+내용 90° (내용 ' + layerRot(L) + '°)'); publish(true); }
      return true;
    }

    /* 🖼 채움(여백 0 크롭) ↔ 원본(다 보임) */
    function toggleFit(silent) {
      if (!active) return false;
      active.fit = active.fit === 'contain' ? 'cover' : 'contain';
      refreshAll();
      updateTools();
      saveLayers();
      if (!silent) { toastMap(active.fit === 'contain' ? '🖼 원본 비율(전체 다 보임)' : '🖼 채움(여백 0)'); publish(true); }
      return true;
    }

    function handleMapCmd(d) {
      d = d || {};
      if (d.action === 'rot') rotateContent();
      else if (d.action === 'turn') rotateWhole();
      else if (d.action === 'fit') toggleFit();
      else if (d.action === 'addLayer') addLayer(true);
      else if (d.action === 'delLayer') removeLayer(true);
      else if (d.action === 'select' && d.id) selectLayer(d.id, true);
      else if (d.action === 'visible') toggleVisible(true);
      else if (d.action === 'up') moveLayer(1, true);
      else if (d.action === 'down') moveLayer(-1, true);
      else if (d.action === 'addPt') addPoint(null, null, true);
      else if (d.action === 'delPt') removePoint(null, true);
      else if (d.action === 'reset') resetCorners(true);
      else if (d.action === 'tools') setToolsOff(!toolsOff);
    }

    /* ===================== 화면 위에서 끌기 ===================== */
    function localPt(e) {
      var r = cvG.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    }

    function distToSeg(p, a, b) {
      var vx = b[0] - a[0], vy = b[1] - a[1];
      var wx = p[0] - a[0], wy = p[1] - a[1];
      var l2 = vx * vx + vy * vy;
      var t = l2 > 0 ? clamp((wx * vx + wy * vy) / l2, 0, 1) : 0;
      return Math.hypot(p[0] - (a[0] + vx * t), p[1] - (a[1] + vy * t));
    }

    function inPoly(p, pts) {
      var inside = false;
      for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
        if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / ((yj - yi) || 1e-9) + xi) inside = !inside;
      }
      return inside;
    }

    function pickLayer(p) {
      for (var i = layers.length - 1; i >= 0; i--) {
        var L = layers[i];
        if (!L.visible || !L._m) continue;
        if (inPoly(p, polyStage(L))) return L;
      }
      return null;
    }

    function hitHandle(L, p) {
      if (!L || !L._m) return null;
      var lim = Math.max(26, Math.min(W, H) * 0.045);
      var best = null, bd = 1e9, i, d;
      for (i = 0; i < 4; i++) {
        d = Math.hypot(L._P[i][0] - p[0], L._P[i][1] - p[1]);
        if (d < lim && d < bd) { bd = d; best = { L: L, kind: 'c', idx: i }; }
      }
      var sp = polyStage(L);
      for (i = 0; i < L.poly.length; i++) {
        if (typeof L.poly[i] === 'number') continue;
        d = Math.hypot(sp[i][0] - p[0], sp[i][1] - p[1]);
        if (d < lim && d < bd) { bd = d; best = { L: L, kind: 'p', idx: i }; }
      }
      return best;
    }

    function hitEdge(L, p, lim) {
      var sp = polyStage(L), best = -1, bd = 1e9;
      for (var i = 0; i < sp.length; i++) {
        var d = distToSeg(p, sp[i], sp[(i + 1) % sp.length]);
        if (d < bd) { bd = d; best = i; }
      }
      return bd <= lim ? best : -1;
    }

    function tapAdd(p) {
      var L = active;
      if (!L || !L._m || hitHandle(L, p)) return;
      var e = hitEdge(L, p, 44);
      if (e < 0) return;
      /* 누른 자리를 변 위로 내려 놓는다 — 윤곽은 그대로, 점만 하나 는다 */
      var sp = polyStage(L), a = sp[e], b = sp[(e + 1) % sp.length];
      var vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy;
      var t = l2 > 0 ? clamp(((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2, 0.05, 0.95) : 0.5;
      addPoint([a[0] + vx * t, a[1] + vy * t], e);
    }

    /* ── 변·면 끌기 ────────────────────────────────────────────────────────
       끌기 시작할 때 잡았던 점들의 '시작 좌표' 를 들고 있다가, 움직인 만큼 다시 놓는다.
       · kind 'e' — 변 하나: 그 변의 양 끝 두 점이 함께 움직인다
       · kind 'a' — 면 전체: 코너 4개 + 추가 꼭짓점이 전부 함께 움직인다
       좌표는 저장값과 같은 정규화 좌표(코너 -0.3~1.3, 자유 꼭짓점 -0.5~1.5). */
    function grabPts(L, kind, idx) {
      var pts = [], i, it;
      function addCorner(ci) { pts.push({ c: ci, p: -1, x: L.corners[ci][0], y: L.corners[ci][1] }); }
      function addFree(pi) { pts.push({ c: -1, p: pi, x: L.poly[pi][0], y: L.poly[pi][1] }); }
      if (kind === 'a') {
        for (i = 0; i < 4; i++) addCorner(i);
        for (i = 0; i < L.poly.length; i++) if (typeof L.poly[i] !== 'number') addFree(i);
      } else {
        [idx, (idx + 1) % L.poly.length].forEach(function (pi) {
          it = L.poly[pi];
          if (typeof it === 'number') addCorner(it);
          else addFree(pi);
        });
      }
      return { L: L, kind: kind, idx: idx, pts: pts };
    }
    function grabEdge(L, idx) { return grabPts(L, 'e', idx); }
    function grabAll(L) { return grabPts(L, 'a', -1); }

    /* 잡은 점들을 (dx, dy) 만큼 옮긴다 — 어떤 점도 저장 범위를 넘지 않게 델타를 줄인다.
       코너가 움직이면 사변형이 바뀌므로, 자유 꼭짓점은 화면 위치를 기준으로 다시 붙여
       면이 비율대로 따라가게 한다(자동 축소 k 가 바뀌어도 어긋나지 않는다). */
    function dragShift(d, dx, dy) {
      var L = d.L, i, pt, lo, hi;
      var mnx = -1e9, mxx = 1e9, mny = -1e9, mxy = 1e9;
      for (i = 0; i < d.pts.length; i++) {
        pt = d.pts[i];
        lo = pt.p >= 0 ? -0.5 : -0.3; hi = pt.p >= 0 ? 1.5 : 1.3;
        mnx = Math.max(mnx, lo - pt.x); mxx = Math.min(mxx, hi - pt.x);
        mny = Math.max(mny, lo - pt.y); mxy = Math.min(mxy, hi - pt.y);
      }
      dx = clamp(dx, mnx, mxx); dy = clamp(dy, mny, mxy);
      if (Math.abs(dx) < 1e-7 && Math.abs(dy) < 1e-7) return false;
      var hitCorner = false;
      for (i = 0; i < d.pts.length; i++) if (d.pts[i].c >= 0) { hitCorner = true; break; }
      var oldM = L._m, fps = [];
      if (hitCorner) {
        for (i = 0; i < L.poly.length; i++) {
          var pv = L.poly[i];
          if (typeof pv === 'number') continue;
          fps.push({ i: i, p: mapPt(pv[0], pv[1], L), uv: itUv(pv) });
        }
      }
      for (i = 0; i < d.pts.length; i++) {
        pt = d.pts[i];
        if (pt.p >= 0) { var fp = L.poly[pt.p]; fp[0] = pt.x + dx; fp[1] = pt.y + dy; }
        else {
          var cq = L.corners[pt.c];
          cq[0] = clamp(pt.x + dx, -0.3, 1.3); cq[1] = clamp(pt.y + dy, -0.3, 1.3);
        }
      }
      if (hitCorner) {
        var wf = xf(L);
        L._P = wf.P; L._k = wf.k;
        var newM = homogOf(wf.P);
        L._m = newM;
        for (i = 0; i < fps.length; i++) {
          var qq = invProject(oldM, fps[i].p[0], fps[i].p[1]);
          if (!qq || !isFinite(qq[0]) || !isFinite(qq[1]) || Math.abs(qq[0]) > 6 || Math.abs(qq[1]) > 6) continue;
          var np = project(newM, qq[0], qq[1]);
          var nn = baseXY(np[0], np[1], L);
          if (!isFinite(nn[0]) || !isFinite(nn[1])) continue;
          L.poly[fps[i].i][0] = clamp(nn[0], -0.5, 1.5);
          L.poly[fps[i].i][1] = clamp(nn[1], -0.5, 1.5);
        }
      }
      return true;
    }

    cvG.addEventListener('pointerdown', function (e) {
      if (!edit || st.mode !== 'map') return;
      var p = localPt(e);
      var h = hitHandle(active, p);
      if (h) {
        drag = h; hover = h;
        press = { x: p[0], y: p[1], moved: false };
        try { cvG.setPointerCapture(e.pointerId); } catch (x) { }
        clearTimeout(pressTimer);
        if (h.kind === 'p') {
          var idx0 = h.idx;
          pressTimer = setTimeout(function () {
            if (!drag || !press || press.moved) return;
            drag = null;
            removePoint(idx0);
          }, 650);
        }
        e.preventDefault();
        return;
      }
      /* 꼭짓점이 아니어도 된다 — ① 변(선)을 잡으면 양 끝 두 점이 같이 움직이고
         ② 면 안쪽을 잡으면 면 전체가 통째로 따라온다. 둘 다 누른 자리에서
         5px 넘게 움직였을 때만 이동이라, 제자리 두 번 탭(점 추가)은 그대로 산다. */
      var sel = pickLayer(p);
      var edgeLim = Math.max(16, Math.min(W, H) * 0.024);
      var ei = sel ? hitEdge(sel, p, edgeLim) : -1;
      /* 면 바로 경계선 위를 눌렀을 때 inPoly 가 '밖'으로 볼 수 있다 —
         고른 면의 변 근처라면 그것도 잡아 준다(화면 끝 변을 놓치지 않게) */
      if (!sel && active) {
        ei = hitEdge(active, p, edgeLim);
        if (ei >= 0) sel = active;
      }
      if (!sel) return;
      if (sel !== active) { selectLayer(sel.id); ei = hitEdge(sel, p, edgeLim); }
      drag = ei >= 0 ? grabEdge(sel, ei) : grabAll(sel);
      hover = drag.kind === 'e' ? drag : null;
      press = { x: p[0], y: p[1], moved: false };
      try { cvG.setPointerCapture(e.pointerId); } catch (x) { }
      e.preventDefault();
    });

    cvG.addEventListener('pointermove', function (e) {
      if (!edit || st.mode !== 'map') return;
      var p = localPt(e);
      if (!drag) {
        hover = hitHandle(active, p);
        if (!hover && active) {
          var el2 = hitEdge(active, p, Math.max(16, Math.min(W, H) * 0.024));
          if (el2 >= 0) hover = { L: active, kind: 'e', idx: el2 };
        }
        cvG.style.cursor = hover ? 'grab' : (pickLayer(p) ? 'move' : 'crosshair');
        return;
      }
      if (press && !press.moved && (Math.abs(p[0] - press.x) > 5 || Math.abs(p[1] - press.y) > 5)) {
        press.moved = true;
        clearTimeout(pressTimer);
      }
      var moved = false;
      if (drag.kind === 'e' || drag.kind === 'a') {
        /* 변·면 통째로 — 누른 자리에서 5px 넘게 움직였을 때부터 따른다 */
        if (press && press.moved) {
          var bn = baseXY(p[0], p[1], drag.L);
          var bp = baseXY(press.x, press.y, drag.L);
          moved = dragShift(drag, bn[0] - bp[0], bn[1] - bp[1]);
        }
      } else if (drag.kind === 'c') {
        var DL = drag.L;
        var b = baseXY(p[0], p[1], DL);
        var nx = clamp(b[0], -0.3, 1.3), ny = clamp(b[1], -0.3, 1.3);
        var cur = DL.corners[drag.idx];
        if (Math.abs(cur[0] - nx) > 1e-5 || Math.abs(cur[1] - ny) > 1e-5) {
          /* 코너 사변형이 휜 만큼 자유 꼭짓점도 같이 따라가게 (지금 화면 위치를 기억) */
          var fpts = [], fi, fit;
          for (fi = 0; fi < DL.poly.length; fi++) {
            fit = DL.poly[fi];
            if (typeof fit !== 'number') fpts.push({ i: fi, p: mapPt(fit[0], fit[1], DL), uv: itUv(fit) });
          }
          var oldM = DL._m;
          DL.corners[drag.idx] = [nx, ny];
          var wf2 = xf(DL);
          DL._P = wf2.P; DL._k = wf2.k;
          var newM = homogOf(wf2.P);
          DL._m = newM;
          for (fi = 0; fi < fpts.length; fi++) {
            var qq = invProject(oldM, fpts[fi].p[0], fpts[fi].p[1]);
            if (!qq || !isFinite(qq[0]) || !isFinite(qq[1]) || Math.abs(qq[0]) > 6 || Math.abs(qq[1]) > 6) continue;
            var np = project(newM, qq[0], qq[1]);
            var nn = baseXY(np[0], np[1], DL);
            if (!isFinite(nn[0]) || !isFinite(nn[1])) continue;
            DL.poly[fpts[fi].i] = [clamp(nn[0], -0.5, 1.5), clamp(nn[1], -0.5, 1.5), fpts[fi].uv[0], fpts[fi].uv[1]];
          }
          moved = true;
        }
      } else {
        /* 자유 꼭짓점 — 텍스처 uv 는 그대로 두고 화면 위치만 옮긴다(영상이 따라 늘어난다) */
        var it = drag.L.poly[drag.idx];
        if (it && typeof it !== 'number') {
          var uv = itUv(it);
          var b = baseXY(p[0], p[1], drag.L);
          var nx = clamp(b[0], -0.5, 1.5), ny = clamp(b[1], -0.5, 1.5);
          var cur = it.length >= 4 ? it : [it[0], it[1], uv[0], uv[1]];
          if (Math.abs(cur[0] - nx) > 1e-5 || Math.abs(cur[1] - ny) > 1e-5) {
            drag.L.poly[drag.idx] = [nx, ny, uv[0], uv[1]];
            moved = true;
          }
        }
      }
      if (moved) { dirty = true; refreshAll(); }
    });

    function endPointer(e) {
      clearTimeout(pressTimer);
      if (drag) {
        var dragged = !!(press && press.moved);
        var kind = drag.kind;
        drag = null;
        press = null;
        hover = null;
        if (dragged) {
          saveLayers();
          publish(true);
          return;
        }
        /* 면 안쪽을 제자리 탭한 것뿐이면 고르기만 하고 끝 */
        if (kind === 'a') return;
        /* 변·꼭짓점을 움직이지 않고 두 번 탭하면 점 추가 — 아래 판정으로 넘긴다 */
      }
      if (!edit || st.mode !== 'map') return;
      var p = localPt(e);
      var now = Date.now();
      if (now - lastTap < 380 && Math.hypot(p[0] - lastTapPt[0], p[1] - lastTapPt[1]) < 28) {
        lastTap = 0;
        tapAdd(p);
      } else {
        lastTap = now; lastTapPt = p;
      }
    }
    cvG.addEventListener('pointerup', endPointer);
    cvG.addEventListener('pointercancel', function () {
      clearTimeout(pressTimer);
      if (drag) { drag = null; press = null; saveLayers(); publish(true); }
    });
    cvG.addEventListener('pointerleave', function () { hover = null; });
    cvG.addEventListener('contextmenu', function (e) {
      if (!edit || st.mode !== 'map') return;
      e.preventDefault();
      var h = hitHandle(active, localPt(e));
      if (h && h.kind === 'p') removePoint(h.idx);
    });

    /* 유튜브가 자동재생을 막아 멈춰 있을 때 — 편집이 꺼진 화면을 한 번 누르면 다시 튼다.
       (iframe 은 pointer-events: none 이라 영상 위를 눌러도 이 화면이 그 누름을 받는다.
        controls=0 으로 유튜브 자체 재생 버튼을 감췄으니, 이게 그 대신이다) */
    var stageMapEl = $('#stageMap');
    if (stageMapEl) {
      stageMapEl.addEventListener('click', function () {
        if (edit || st.mode !== 'map') return;
        layers.forEach(function (L) {
          if (!L.ytf || L.content !== 'yt' || !L.visible || !L.ytId) return;
          if (ytG(L).state !== 1) ytRestart(L, true);
        });
      });
    }

    /* 🙈 도구·메뉴 숨기기 / 🧰 다시 꺼내기 */
    var bToolsHide = $('#btnToolsHide'), bToolsShow = $('#btnToolsShow');
    if (bToolsHide) bToolsHide.addEventListener('click', function () { setToolsOff(true); });
    if (bToolsShow) bToolsShow.addEventListener('click', function () { setToolsOff(false); });

    /* ===================== 매 프레임 ===================== */
    function draw(now, dt) {
      tNow = now / 1000;
      var f = fit(cvG);
      if (f.w !== W || f.h !== H) { W = f.w; H = f.h; S = Math.min(W, H); dirty = true; }
      /* 리모컨으로 크기·회전을 바꿔도 바로 따라오개 */
      if (lastScale !== st.scale || lastRot !== st.rot) {
        lastScale = st.scale; lastRot = st.rot; dirty = true;
      }

      var ldpr = Math.min(window.devicePixelRatio || 1, 1.5);
      if (layers.length > 3) ldpr = Math.min(ldpr, 1);
      syncVid();      /* 🎬 내 영상 — 보이는 면만 재생, 아니면 멈춤 */
      ytKeepAlive();  /* 유튜브 — 상태 통화가 끊겼으면 10초마다 다시 */

      for (var i = 0; i < layers.length; i++) {
        var L = layers[i];
        if (!L.visible) continue;
        var lf, g;
        /* 유튜브 면은 iframe 이 직접 그린다 — 캔버스는 비워 두어 아래 면이 비치지 않게 */
        if (L.content === 'yt') {
          var yof = fitPx(L.cv, ldpr);
          L.ctx.setTransform(ldpr, 0, 0, ldpr, 0, 0);
          L.ctx.clearRect(0, 0, yof.w, yof.h);
          /* 메시 모드에서는 요소가 화면 전체라 검정을 깔면 안 된다(아래 면이 가려진다) */
          if (!L._mesh) {
            L.ctx.fillStyle = '#000';
            L.ctx.fillRect(0, 0, yof.w, yof.h);
          }
          continue;
        }
        if (L._mesh) {
          /* 1) 소스 캔버스에 콘텐츠를 그린다 (uv 0~1 이 곧 내용 전체) */
          if (!L.src) L.src = document.createElement('canvas');
          lf = fitPx(L.src, ldpr); L._sf = lf;
          g = L.src.getContext('2d');
          g.setTransform(ldpr, 0, 0, ldpr, 0, 0);
          g.clearRect(0, 0, lf.w, lf.h);
          g.fillStyle = '#000';
          g.fillRect(0, 0, lf.w, lf.h);
          drawContentRot(L, g, lf.w, lf.h, now, dt);
          /* 2) 삼각 메시로 화면 캔버스에 늘려 그린다 — 꼭짓점을 어디로 당겨도 따라온다 */
          warpLayer(L, ldpr);
        } else {
          lf = fitPx(L.cv, ldpr);
          g = L.ctx;
          g.setTransform(ldpr, 0, 0, ldpr, 0, 0);
          g.clearRect(0, 0, lf.w, lf.h);
          g.fillStyle = '#000';
          g.fillRect(0, 0, lf.w, lf.h);
          drawContentRot(L, g, lf.w, lf.h, now, dt);
        }
      }

      if (dirty) refreshAll();
      if (edit) drawGui(); else clearGui();
    }

    /* ===================== 시작 ===================== */
    layers = loadLayers();
    var savedActive = LS.get('mapLayerActive', null);
    active = null;
    for (var li = 0; li < layers.length; li++) if (layers[li].id === savedActive) active = layers[li];
    if (!active) active = layers[0];
    if ($('#stageMap')) $('#stageMap').classList.toggle('editing', edit);

    return {
      draw: draw,
      enter: function () {
        setEdit(edit, true);
        setToolsOff(toolsOff, true);
        refreshAll();
        syncYt();
        syncVid();
      },
      leave: function () {
        drag = null; hover = null; press = null;
        clearTimeout(pressTimer);
        syncYt();
        syncVid();
      },
      setContent: setContent,
      rotateContent: rotateContent,
      rotateWhole: rotateWhole,
      toggleFit: toggleFit,
      rotOf: function () { return active ? layerRot(active) : 0; },
      fitOf: function () { return active ? (active.fit === 'contain' ? 'contain' : 'cover') : 'cover'; },
      setEdit: setEdit,
      setToolsOff: setToolsOff,
      toolsOff: function () { return toolsOff; },
      resetCorners: resetCorners,
      updateTools: updateTools,
      content: function () { return active ? active.content : 'eye'; },
      isEditing: function () { return edit; },
      points: function () { return active ? active.corners : DEF; },
      /* QA: 지금 고른 면의 꼭짓점 화면 좌표(코너 + 추가 점) */
      stagePoints: function () { return active ? polyStage(active) : []; },
      setYouTube: setYouTube,
      ytUrl: function () { return active ? active.ytUrl : ''; },
      ytId: function () { return active ? active.ytId : ''; },
      /* QA: 유튜브 명령 기록 · 면별로 마지막으로 받은 재생 상태 */
      ytLog: function () { return ytSent.slice(); },
      ytState: function (id) {
        var L = byId(id) || active;
        return L ? ytG(L).state : -1;
      },
      setVideoFile: setVideoFile,
      hasVideo: hasVideo,
      vidName: function () { return active ? active.vidName : ''; },
      toggleVidSound: toggleVidSound,
      syncVid: syncVid,
      syncYt: syncYt,
      /* 멀티 레이어 손잡이 */
      layers: function () { return layers; },
      summary: function () {
        return layers.map(function (L, i) {
          return { id: L.id, n: i + 1, content: L.content, visible: !!L.visible, pts: L.poly.length, rot: layerRot(L), fit: L.fit === 'contain' ? 'contain' : 'cover' };
        });
      },
      activeId: function () { return active ? active.id : ''; },
      selectLayer: selectLayer,
      addLayer: addLayer,
      removeLayer: removeLayer,
      moveLayer: moveLayer,
      toggleVisible: toggleVisible,
      addPoint: addPoint,
      removePoint: removePoint,
      cmd: handleMapCmd
    };
  })();

  /* ==========================================================================
     7. 🎮 카메라 모션 놀이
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
     8. 폰 리모컨 / QR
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
    var CEMO = { tree: '🎄', space: '🌌', eye: '👾', fire: '🔥', wave: '🌊', yt: '📺', video: '🎬' };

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
      $('#cardMap').classList.toggle('hidden', s.mode !== 'map');

      if (now - (lastLocal.mapContent || 0) > 1400) {
        $$('#mapSeg button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-mapc') === s.mapContent); });
      }
      /* 매핑 면 목록 — 순서대로 칩으로 보여 주고 누르면 그 면으로 바뀥다 */
      var rmL = $('#rmLayers');
      if (rmL) {
        var list = s.mapLayers || [];
        var sig = list.map(function (x) { return x.id + ':' + x.n + ':' + x.content + ':' + (x.visible ? 1 : 0) + ':' + x.pts; }).join('|') + '#' + (s.mapActive || '');
        if (rmL.getAttribute('data-sig') !== sig) {
          rmL.setAttribute('data-sig', sig);
          rmL.innerHTML = '';
          list.forEach(function (x) {
            var b = document.createElement('button');
            b.className = 'lay' + (x.id === s.mapActive ? ' on' : '') + (x.visible ? '' : ' off');
            b.setAttribute('data-id', x.id);
            b.textContent = x.n + '면 ' + (CEMO[x.content] || '') + (x.pts > 4 ? ' ' + x.pts + '점' : '');
            rmL.appendChild(b);
          });
          if (!list.length) rmL.innerHTML = '<span class="empty">면 없음</span>';
        } else {
          $$('#rmLayers .lay').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-id') === s.mapActive); });
        }
      }
      if (now - (lastLocal.mapEdit || 0) > 1400) $('#tgMapEdit').classList.toggle('on', !!s.mapEdit);
      /* 고른 면의 🔄 각도 · 🖼 채움/원본 — 빔 화면과 같은 값 */
      var actL = null;
      (s.mapLayers || []).forEach(function (x) { if (x.id === s.mapActive) actL = x; });
      var frot = $('#rmFaceRot');
      if (frot) {
        frot.textContent = '🔄 면 내용 ' + ((actL && actL.rot) || 0) + '°';
        frot.classList.toggle('on', !!(actL && actL.rot));
      }
      var ffit = $('#rmFaceFit');
      if (ffit) {
        var cf = !!(actL && (actL.content === 'yt' || actL.content === 'video'));
        ffit.classList.toggle('hidden', !cf);
        var isContain = !!(actL && actL.fit === 'contain');
        ffit.textContent = isContain ? '🖼 원본' : '🖼 채움';
        ffit.classList.toggle('on', isContain);
      }
      var ynow = $('#rmYtNow');
      if (ynow) ynow.textContent = s.ytId
        ? '지금 영상: youtu.be/' + s.ytId
        : '유튜브 링크를 넣으면 고른 면 안에 그대로 재생돼요.';
      var rtb = $('#rmTools');
      if (rtb) {
        rtb.textContent = s.mapToolsOff ? '🧰 도구·메뉴 보이기' : '🙈 도구·메뉴 숨기기';
        rtb.classList.toggle('on', !!s.mapToolsOff);
      }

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
      toggle('#tgMapEdit', 'mapEdit');
      /* 매핑 콘텐츠 */
      $$('#mapSeg button').forEach(function (b) {
        b.addEventListener('click', function () {
          var key = b.getAttribute('data-mapc');
          var input = $('#ytUrl');
          var typed = input ? input.value.trim() : '';
          if (key === 'yt' && typed) {
            lastLocal.mapContent = Date.now();
            sendPatch({ ytUrl: typed });
            return;
          }
          $$('#mapSeg button').forEach(function (x) { x.classList.remove('on'); });
          b.classList.add('on');
          lastLocal.mapContent = Date.now();
          sendPatch({ mapContent: key });
        });
      });
      /* 유튜브 링크 열기 */
      if ($('#rmYtGo')) $('#rmYtGo').addEventListener('click', function () {
        var v = $('#ytUrl').value.trim();
        if (!v) { $('#ytUrl').focus(); return; }
        lastLocal.mapContent = Date.now();
        sendPatch({ ytUrl: v });
        $('#rmYtGo').textContent = '보냄 ✓';
        setTimeout(function () { $('#rmYtGo').textContent = '▶ 열기'; }, 1600);
      });
      $('#rmMapReset').addEventListener('click', function () {
        sendCmd('map', { action: 'reset' });
      });
      /* 매핑 면 고르기 · 추가/삭제 · 꼭짓점 */
      if ($('#rmLayers')) $('#rmLayers').addEventListener('click', function (e) {
        var t = e.target;
        while (t && t !== this && !(t.className && String(t.className).indexOf('lay') >= 0)) t = t.parentNode;
        if (!t || t === this) return;
        sendCmd('map', { action: 'select', id: t.getAttribute('data-id') });
      });
      if ($('#rmLayerAdd')) $('#rmLayerAdd').addEventListener('click', function () { sendCmd('map', { action: 'addLayer' }); });
      if ($('#rmLayerDel')) $('#rmLayerDel').addEventListener('click', function () { sendCmd('map', { action: 'delLayer' }); });
      if ($('#rmPtAdd')) $('#rmPtAdd').addEventListener('click', function () { sendCmd('map', { action: 'addPt' }); });
      if ($('#rmPtDel')) $('#rmPtDel').addEventListener('click', function () { sendCmd('map', { action: 'delPt' }); });
      /* 🔄 면 내용 회전 · 🖼 채움/원본 — 빔 화면 툴바와 같은 명령 */
      if ($('#rmFaceRot')) $('#rmFaceRot').addEventListener('click', function () { sendCmd('map', { action: 'rot' }); });
      if ($('#rmFaceWhole')) $('#rmFaceWhole').addEventListener('click', function () { sendCmd('map', { action: 'turn' }); });
      if ($('#rmFaceFit')) $('#rmFaceFit').addEventListener('click', function () { sendCmd('map', { action: 'fit' }); });
      if ($('#rmTools')) $('#rmTools').addEventListener('click', function () { sendCmd('map', { action: 'tools' }); });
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
        var fail = function () {
          /* prompt 는 차단되는 경우가 있어 주소를 화면에 그대로 보여 준다 */
          var foot = $('#rmFoot');
          if (foot) { foot.textContent = '주소: ' + url; }
          $('#rmCopy').textContent = '주소 보임';
          setTimeout(function () { $('#rmCopy').textContent = '링크 복사'; }, 2200);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, fail);
        else fail();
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
     9. 빔 화면 입력 · 메뉴 · 전체화면
     ========================================================================== */
  function showMenu() {
    var m = $('#menu');
    if (isRemote) return;
    /* 🙈 도구·메뉴 숨김 상태(매핑 화면)에서는 마우스를 움직여도 다시 띄우지 않는다 */
    if (st.mode === 'map' && document.body.classList.contains('tools-off')) return;
    m.classList.remove('hide');
    $$('.toolsbar').forEach(function (t) { t.classList.add('show'); });
    document.body.classList.remove('idle');
    clearTimeout(menuTimer);
    clearTimeout(idleTimer);
    menuTimer = setTimeout(function () {
      m.classList.add('hide');
      $$('.toolsbar').forEach(function (t) { t.classList.remove('show'); });
    }, 3200);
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

    /* 매핑 도구 */
    if ($('#btnMapEdit')) {
      $('#btnMapEdit').addEventListener('click', function () {
        Map.setEdit(!Map.isEditing());
        showMenu();
      });
      $$('#mapTools [data-mapc]').forEach(function (b) {
        b.addEventListener('click', function () {
          var key = b.getAttribute('data-mapc');
          /* 📺 유튜브·🔗 는 언제나 링크 모달 — 이미 유튜브여도 다시 뜬다 */
          if (key === 'yt') {
            openYtModal();
            showMenu();
            return;
          }
          /* 🎬 내 영상 — 누를 때마다 파일 고르기창을 다시 연다 */
          if (key === 'video') {
            pickVideoFile();
            showMenu();
            return;
          }
          Map.setContent(key);
          showMenu();
        });
      });
      if ($('#btnYtLink')) $('#btnYtLink').addEventListener('click', function () { openYtModal(); showMenu(); });
      if ($('#btnVidSound')) $('#btnVidSound').addEventListener('click', function () {
        Map.toggleVidSound();
        showMenu();
      });
      if ($('#btnWholeRot')) $('#btnWholeRot').addEventListener('click', function () {
        Map.rotateWhole();
        showMenu();
      });
      if ($('#btnContentRot')) $('#btnContentRot').addEventListener('click', function () {
        Map.rotateContent();
        showMenu();
      });
      if ($('#btnFit')) $('#btnFit').addEventListener('click', function () {
        Map.toggleFit();
        showMenu();
      });
      $('#btnMapReset').addEventListener('click', function () {
        Map.resetCorners();
        showMenu();
      });
      if ($('#btnLayerAdd')) $('#btnLayerAdd').addEventListener('click', function () {
        if (!Map.addLayer()) toastMap('면은 6개까지 만들 수 있어요');
        showMenu();
      });
      if ($('#btnLayerDel')) $('#btnLayerDel').addEventListener('click', function () {
        Map.removeLayer();
        showMenu();
      });
      if ($('#btnLayerUp')) $('#btnLayerUp').addEventListener('click', function () { Map.moveLayer(1); showMenu(); });
      if ($('#btnLayerDown')) $('#btnLayerDown').addEventListener('click', function () { Map.moveLayer(-1); showMenu(); });
      if ($('#btnLayerEye')) $('#btnLayerEye').addEventListener('click', function () { Map.toggleVisible(); showMenu(); });
      if ($('#btnPtAdd')) $('#btnPtAdd').addEventListener('click', function () { Map.addPoint(); showMenu(); });
      if ($('#btnPtDel')) $('#btnPtDel').addEventListener('click', function () { Map.removePoint(); showMenu(); });
    }

    $('#btnQrSelf').addEventListener('click', function () {
      location.href = beamUrl();
    });

    /* 유튜브 링크 모달 · 내 영상 파일 고르기 */
    bindYtModal();
    bindVideoPick();

    /* 화면 크기 바뀌면 다시 그리기 */
    window.addEventListener('resize', function () {
      if (st.mode === 'tree') Tree.refresh();
    });
  }

  /* ---- 🎬 내 영상 파일 고르기 ---- */
  function pickVideoFile() {
    var f = $('#vidFile');
    if (!f) return;
    try { f.value = ''; } catch (e) { }
    try { f.click(); } catch (e) {
      toastMap('파일 고르기창을 열 수 없어요 — 🎬 내 영상을 다시 눌러 주세요');
    }
  }

  /* ---- 📺 유튜브 링크 모달 ----
     window.prompt() 는 크롬 탭·인앱웹뷰·일부 태블릿에서 차단되어 아무것도 안 뜨는 일이 있다.
     그래서 DOM 으로 직접 만든 모달을 쓴다 — 입력창은 <input type="url">, 버튼은 적용/취소. */
  function openYtModal() {
    var m = $('#ytModal');
    if (!m) return;
    var inp = $('#ytModalInput');
    var er = $('#ytModalErr');
    if (inp) inp.value = Map.ytUrl() || '';
    if (er) er.classList.add('hidden');
    m.classList.remove('hidden');
    document.body.classList.add('modal-open');
    showMenu();
    setTimeout(function () {
      if (!inp) return;
      try { inp.focus(); inp.select(); } catch (e) { }
    }, 50);
  }

  function closeYtModal() {
    var m = $('#ytModal');
    if (!m) return;
    var inp = $('#ytModalInput');
    if (inp) { try { inp.blur(); } catch (e) { } }
    m.classList.add('hidden');
    document.body.classList.remove('modal-open');
  }

  function ytModalOpen() {
    var m = $('#ytModal');
    return !!(m && !m.classList.contains('hidden'));
  }

  function applyYtModal() {
    var inp = $('#ytModalInput');
    var v = inp ? String(inp.value || '').trim() : '';
    if (!v) { if (inp) { try { inp.focus(); } catch (e) { } } return; }
    if (!Map.setYouTube(v)) {
      var er = $('#ytModalErr');
      if (er) er.classList.remove('hidden');
      if (inp) { try { inp.focus(); } catch (e) { } }
      return;
    }
    closeYtModal();
    toastMap('📺 유튜브 영상 연결됨');
    showMenu();
  }

  function pasteIntoYtModal() {
    var inp = $('#ytModalInput');
    if (!inp) return;
    function done(t) {
      if (!t) return;
      inp.value = String(t).trim();
      try { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) { }
      var er = $('#ytModalErr');
      if (er) er.classList.add('hidden');
    }
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText().then(done, function () {
        try { inp.focus(); } catch (e) { }
        toastMap('입력창을 길게 눌러 붙여넣어 주세요');
      });
    } else {
      try { inp.focus(); } catch (e) { }
      toastMap('입력창을 길게 눌러 붙여넣어 주세요');
    }
  }

  function bindYtModal() {
    if (!$('#ytModal')) return;
    if ($('#ytModalOk')) $('#ytModalOk').addEventListener('click', function (e) { e.preventDefault(); applyYtModal(); });
    if ($('#ytModalCancel')) $('#ytModalCancel').addEventListener('click', function (e) { e.preventDefault(); closeYtModal(); });
    if ($('#ytModalX')) $('#ytModalX').addEventListener('click', function (e) { e.preventDefault(); closeYtModal(); });
    if ($('#ytModalBack')) $('#ytModalBack').addEventListener('click', function () { closeYtModal(); });
    if ($('#ytModalPaste')) $('#ytModalPaste').addEventListener('click', function (e) { e.preventDefault(); pasteIntoYtModal(); });
    var inp = $('#ytModalInput');
    if (inp) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); applyYtModal(); }
        else if (e.key === 'Escape' || e.keyCode === 27) { e.preventDefault(); closeYtModal(); }
      });
      inp.addEventListener('input', function () {
        var er = $('#ytModalErr');
        if (er) er.classList.add('hidden');
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && ytModalOpen()) closeYtModal();
    });
    /* 모달을 연 채로 툴바 자동 숨김 시간이 지나도 모달은 그대로 둔다 */
    var m = $('#ytModal');
    m.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
  }

  function bindVideoPick() {
    var f = $('#vidFile');
    if (!f) return;
    f.addEventListener('change', function () {
      var file = (f.files && f.files[0]) || null;
      if (file) Map.setVideoFile(file);
      try { f.value = ''; } catch (e) { }
    });
  }

  function toastAt(sel, msg) {
    var el = $(sel);
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastAt._t);
    toastAt._t = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }
  function toastGame(msg) { toastAt('#gameToast', msg); }
  function toastMap(msg) { toastAt('#mapToast', msg); }

  /* ==========================================================================
     10. 메인 루프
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
      else if (st.mode === 'map') Map.draw(now, dt);
      else if (st.mode === 'game') Game.draw(now, dt);
    } catch (e) { logErr(e); }
  }

  /* ==========================================================================
     11. 시작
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
    Map.updateTools();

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
  window.__beam = { st: st, game: game, setMode: setMode, Tree: Tree, Space: Space, Game: Game, Map: Map, Sync: Sync, errors: [] };
  window.addEventListener('error', function (e) { window.__beam.errors.push(String((e && e.message) || e)); });
  window.addEventListener('unhandledrejection', function (e) { window.__beam.errors.push('rejection: ' + String(e && e.reason)); });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

})();
