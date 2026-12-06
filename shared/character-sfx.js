/* 꼭꼭 놀이터 — 완성한 캐릭터를 콕 누를 때 나는 그 캐릭터의 효과음.
 *
 * 1) 진짜 만화 소리: games/color/sfx/<캐릭터 id>.mp3 를 받아 그대로 들려준다.
 *    (고고다이노·메탈카드봇·슈퍼윙스 공식 채널의 캐릭터 변신/소개 영상에서 뽑은 3초 클립)
 * 2) 클립이 없거나 받지 못하면: 그 자리에서 WebAudio로 만든 캐릭터별 소리로 대신한다.
 *
 *   KkokkokSFX.setBase('sfx/')               클립이 있는 폴더 (페이지마다 다르다)
 *   KkokkokSFX.preload(id, ctx)              미리 받아 둔다 (캐릭터가 나타날 때)
 *   KkokkokSFX.play(id, ctx)                 소리 내기 (없으면 합성으로)
 *   KkokkokSFX.stop()                        지금 나는 소리 멈추기
 *
 * 배경음악은 shared/app-shell.js 가 오디오 버퍼가 0.35초보다 길게 시작하면 알아서 낮춘다.
 */
(function () {
  'use strict';
  if (window.KkokkokSFX) return;

  var base = 'sfx/';
  var own = null;               // 페이지가 콘텍스트를 안 주면 직접 만든다
  var cache = {};               // id -> Promise<AudioBuffer|null>
  var playing = [];             // 지금 울리는 소리들

  function ctxOf(c) {
    if (c) {
      if (c.state === 'suspended' && c.resume) { try { c.resume(); } catch (e) { /* 무시 */ } }
      return c;
    }
    if (!own) {
      var C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      try { own = new C({ latencyHint: 'interactive' }); } catch (e) { return null; }
    }
    if (own.state === 'suspended' && own.resume) { try { own.resume(); } catch (e) { /* 무시 */ } }
    return own;
  }

  function urlOf(id) { return base + id + '.mp3'; }

  function load(id, ctx) {
    if (cache[id]) return cache[id];
    var p = new Promise(function (res, rej) {
      if (!window.fetch) { rej(0); return; }
      fetch(urlOf(id), { cache: 'force-cache' }).then(function (r) {
        if (!r.ok) throw 0;
        return r.arrayBuffer();
      }).then(function (b) {
        return new Promise(function (ok, no) { ctx.decodeAudioData(b, ok, no); });
      }).then(res, rej);
    });
    p.catch(function () { delete cache[id]; });   // 실패는 기억하지 않는다 (다음에 다시 시도)
    cache[id] = p;
    return p;
  }

  /* ------------------------------------------------------------ 합성 대신 소리 */
  function tone(c, type, f0, f1, dur, vol, at) {
    try {
      var t = c.currentTime + (at || 0), o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(Math.max(30, f0), t);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.001, vol), t + Math.min(0.02, dur / 3));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + dur + 0.03);
    } catch (e) { /* 무시 */ }
  }

  var noiseBuf = null, noiseCtx = null;
  function noise(c, f0, f1, dur, vol, at, q) {
    try {
      if (!noiseBuf || noiseCtx !== c) {
        var n = Math.floor(c.sampleRate * 1.2);
        noiseBuf = c.createBuffer(1, n, c.sampleRate);
        var d = noiseBuf.getChannelData(0);
        for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
        noiseCtx = c;
      }
      var t = c.currentTime + (at || 0);
      var s = c.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
      var f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q || 1.1;
      f.frequency.setValueAtTime(Math.max(60, f0), t);
      f.frequency.exponentialRampToValueAtTime(Math.max(60, f1), t + dur);
      var g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.001, vol), t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(c.destination);
      s.start(t); s.stop(t + dur + 0.05);
    } catch (e) { /* 무시 */ }
  }

  // 캐릭터마다 다른 한 숨: [종류, 시작Hz, 끝Hz, 길이, 크기, 늦게]
  var RECIPE = {
    'gogo-rex':    [['saw', 150, 55, .55, .10], ['square', 95, 52, .6, .06, .06], ['saw', 120, 70, .3, .06, .34]],
    'gogo-ping':   [['noise', 2400, 3800, .1, .10], ['sine', 1700, 2600, .16, .07, .16], ['sine', 1900, 2900, .16, .07, .36]],
    'gogo-roki':   [['square', 180, 60, .26, .09], ['noise', 700, 200, .3, .10], ['sine', 900, 400, .1, .05, .1]],
    'gogo-tomo':   [['square', 880, 880, .09, .07], ['square', 1320, 1320, .09, .06, .12], ['square', 1760, 1760, .09, .05, .24], ['saw', 1200, 600, .2, .04, .36]],
    'gogo-poki':   [['noise', 300, 120, .1, .10], ['noise', 320, 130, .1, .10, .14], ['noise', 340, 140, .1, .10, .28], ['noise', 360, 150, .12, .09, .42]],
    'gogo-biki':   [['sine', 340, 900, .16, .08], ['sine', 420, 1100, .16, .07, .2], ['sine', 300, 800, .18, .06, .42], ['noise', 900, 1600, .2, .04, .1]],
    'metal-bluecop': [['square', 660, 660, .18, .06], ['square', 880, 880, .18, .06, .22], ['square', 660, 660, .18, .06, .44], ['noise', 1800, 900, .3, .05, .1]],
    'metal-bluecops': [['square', 900, 900, .14, .06], ['square', 1180, 1180, .14, .06, .17], ['square', 900, 900, .14, .06, .34], ['noise', 2400, 1200, .26, .05, .1]],
    'metal-megaambler': [['sine', 988, 988, .16, .07], ['sine', 784, 784, .16, .07, .2], ['sine', 988, 988, .16, .07, .4], ['sine', 784, 784, .16, .06, .6]],
    'metal-megatrucker': [['saw', 196, 180, .5, .07], ['square', 147, 140, .5, .05], ['noise', 500, 260, .4, .05, .5]],
    'metal-shadowx': [['noise', 1400, 260, .55, .09, 0, .7], ['sine', 2200, 900, .25, .05, .3]],
    'metal-redblitz': [['saw', 60, 200, .7, .09], ['noise', 400, 1200, .5, .05, .1], ['saw', 180, 90, .3, .05, .6]],
    'sw-jett':      [['noise', 700, 2600, .7, .09, 0, .8], ['sine', 1400, 2600, .4, .05, .2]],
    'sw-ace':       [['noise', 900, 3200, .6, .08, 0, .8], ['square', 1500, 2400, .3, .04, .2]],
    'sw-ari':       [['noise', 500, 900, .5, .07, 0, .9], ['sine', 300, 520, .4, .05, .1]],
    'sw-paul':      [['sine', 2300, 2600, .3, .07], ['sine', 2500, 2200, .25, .06, .3], ['square', 800, 1000, .2, .04, .6]],
    'sw-donnie':    [['square', 1200, 1200, .06, .07], ['square', 1500, 1500, .06, .06, .12], ['square', 1200, 1200, .06, .07, .24], ['noise', 2600, 1200, .2, .04, .1]],
    'sw-jerome':    [['sine', 523, 523, .16, .07], ['sine', 659, 659, .16, .07, .16], ['sine', 784, 784, .16, .07, .32], ['sine', 659, 659, .22, .06, .48]],
    'sw-mira':      [['sine', 320, 900, .5, .06], ['sine', 400, 1000, .45, .05, .4], ['noise', 300, 700, .5, .04, .1]],
    'sw-grandalbert': [['saw', 240, 200, .45, .05], ['noise', 600, 400, .5, .05, 0, 2.4], ['square', 160, 150, .4, .04, .5]],
    'rp-poli':     [['square', 720, 720, .28, .07], ['square', 960, 960, .28, .07, .3], ['square', 720, 720, .28, .07, .6]],
    'rp-roy':      [['saw', 210, 200, .8, .08], ['saw', 300, 290, .8, .06], ['noise', 500, 250, .8, .05, .1]],
    'rp-amber':    [['tri', 1046, 1046, .16, .07], ['tri', 1318, 1318, .16, .07, .17], ['tri', 1046, 1046, .16, .07, .34], ['tri', 1318, 1318, .16, .06, .51]],
    'rp-helly':    [['noise', 900, 900, .6, .07, 0, .9], ['saw', 220, 260, .5, .05], ['sine', 700, 1400, .4, .04, .2]],
    'mf-bolt':     [['saw', 400, 2200, .3, .07], ['square', 2200, 700, .25, .05, .18], ['tri', 1568, 1568, .12, .05, .45]],
    'mf-sammy':    [['sine', 400, 380, .3, .07], ['sine', 330, 310, .34, .06, .32], ['sine', 400, 380, .3, .05, .85]],
    'mf-lucy':     [['sine', 1046, 1046, .3, .06], ['sine', 1318, 1318, .3, .06, .13], ['sine', 1568, 1568, .3, .05, .26], ['sine', 2093, 2093, .3, .04, .39]],
    'mf-max':      [['sine', 130, 60, .35, .09], ['noise', 300, 120, .3, .06], ['saw', 196, 180, .3, .05, .4]],
    'mf-chen':     [['square', 392, 392, .16, .06], ['square', 523, 523, .16, .06, .16], ['square', 659, 659, .35, .06, .32], ['tri', 784, 784, .35, .04, .32]],
    'mf-stego':    [['sine', 150, 70, .35, .09], ['noise', 300, 120, .3, .06], ['saw', 196, 196, .8, .05, .5], ['sine', 240, 480, .7, .05, .7]],
    'mf-tarbo':    [['noise', 700, 2400, .8, .07, 0, .8], ['square', 2400, 600, .3, .05, .3], ['sine', 140, 70, .4, .09, .6], ['saw', 320, 700, .5, .05, 1.0]],
    'mf-triga':    [['saw', 900, 1500, .25, .05], ['square', 392, 392, .16, .05, .3], ['square', 523, 523, .16, .05, .48], ['tri', 784, 784, .5, .06, .9]]
  };
  var GROUP_RECIPE = {
    gogo:  [['saw', 190, 70, .5, .08], ['noise', 900, 300, .35, .06]],
    metal: [['square', 700, 900, .12, .06], ['square', 1100, 1400, .12, .05, .14], ['noise', 1600, 700, .25, .05]],
    sw:    [['noise', 600, 2200, .5, .07, 0, .8], ['sine', 900, 1800, .35, .05]],
    rp:    [['square', 760, 760, .25, .06], ['square', 980, 980, .25, .05, .3], ['noise', 700, 300, .3, .04]],
    mf:    [['tri', 1046, 1318, .2, .06], ['tri', 1568, 1568, .25, .05, .2], ['square', 500, 900, .2, .04]]
  };
  function synth(c, id) {
    var r = RECIPE[id] || GROUP_RECIPE[(id || '').split('-')[0]] || GROUP_RECIPE.sw;
    for (var i = 0; i < r.length; i++) {
      var s = r[i];
      if (s[0] === 'noise') noise(c, s[1], s[2], s[3], s[4], s[5], s[6]);
      else tone(c, s[0], s[1], s[2], s[3], s[4], s[5]);
    }
  }

  /* ------------------------------------------------------------ 재생 */
  function stop() {
    for (var i = 0; i < playing.length; i++) { try { playing[i].stop(); } catch (e) { /* 이미 끝남 */ } }
    playing = [];
  }

  /* 앱의 '효과음 끄기' 를 따라간다 (shared/app-shell.js 의 설정) */
  function soundAllowed() {
    try {
      var s = window.KkokkokShell;
      if (s && typeof s.soundOn === 'function') return !!s.soundOn();
    } catch (e) { /* 무시 */ }
    return true;
  }

  function play(id, ctx) {
    if (!soundAllowed()) return false;
    var c = ctxOf(ctx);
    if (!c) return false;
    stop();
    load(id, c).then(function (buf) {
      if (!buf) { synth(c, id); return; }
      try {
        var s = c.createBufferSource(), g = c.createGain();
        s.buffer = buf;
        g.gain.value = 0.95;
        s.connect(g); g.connect(c.destination);
        s.start();
        playing.push(s);
      } catch (e) { synth(c, id); }
    }, function () { synth(c, id); });
    return true;
  }

  function preload(id, ctx) {
    var c = ctxOf(ctx);
    if (!c) return;
    load(id, c).catch(function () { /* 없으면 합성으로 */ });
  }

  window.KkokkokSFX = {
    setBase: function (b) { base = b || 'sfx/'; },
    play: play,
    preload: preload,
    stop: stop,
    url: urlOf
  };
})();
