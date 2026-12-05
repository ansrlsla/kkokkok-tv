/* 꼭꼭 놀이터 — 공용 게임 다듬기 도우미.
 *
 * 한글·숫자 핵심 게임에 상업용 키즈 앱 같은 손맛을 더한다. 게임 코드는 그대로 두고
 * 필요한 순간에 한 줄씩 부르기만 한다.
 *
 *   KkokkokPolish.reset()                       판을 새로 시작할 때 (콤보 0)
 *   KkokkokPolish.right({label:'가', el:card})  맞혔을 때: 콤보·반짝·마스코트·올라가는 소리
 *   KkokkokPolish.wrong({label:'가'})           틀렸을 때: 콤보 끊김, 마스코트가 생각하는 얼굴
 *   KkokkokPolish.hint({label:'가'})            힌트를 봤을 때: 복습 목록에 살짝 기록
 *   KkokkokPolish.round({...})                  판을 다 깼을 때: 별·정확도·최고 콤보 요약
 *   KkokkokPolish.weak('listen')                이 게임에서 다시 만나 줄 항목 목록
 *
 * 복습 기록은 첫 화면·부모님 대시보드와 같은 저장소(kkokkok_app_v1.weakItems)에 쌓는다.
 * 게임마다 쓰는 kk<게임>.* 키는 읽지도 쓰지도 않는다. 소리 mp3도 건드리지 않는다.
 */
(function () {
  'use strict';
  if (window.KkokkokPolish) return;

  var scriptEl = document.currentScript;
  var BASE = scriptEl && scriptEl.src ? scriptEl.src.replace(/[^/]*$/, '') : '../../shared/';
  var KEY = 'kkokkok_app_v1';
  var LADDER = [523.25, 587.33, 659.25, 698.46, 783.99, 880, 987.77, 1046.5, 1174.66, 1318.51];

  function $(id) { return document.getElementById(id); }
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else if (k === 'html') e.innerHTML = v;
        else if (k === 'style' && typeof v === 'object') { for (var p in v) e.style.setProperty(p, v[p]); }
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') e.addEventListener(k.slice(2), v);
        else e.setAttribute(k, v === true ? '' : v);
      }
    }
    if (kids) {
      (Array.isArray(kids) ? kids : [kids]).forEach(function (kid) {
        if (kid === null || kid === undefined || kid === false) return;
        e.appendChild(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
      });
    }
    return e;
  }

  function detectGame() {
    var segs = location.pathname.split('/').filter(Boolean);
    var gi = segs.indexOf('games');
    if (gi >= 0 && segs[gi + 1]) return segs[gi + 1];
    return '';
  }
  var GAME = detectGame();

  /* ------------------------------------------------------------------ sound */

  // The whole app shares the shell's audio when it is up (it also owns the sound switch);
  // before that, a small context of our own keeps the very first answer sounding right.
  var AC = null;
  function ac() {
    var C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    try { if (!AC || AC.state === 'closed') AC = new C(); } catch (e) { AC = null; }
    return AC;
  }
  function soundOn() {
    var S = window.KkokkokShell;
    if (S && typeof S.soundOn === 'function') return S.soundOn();
    return true;
  }
  function sfx(name, arg) {
    var S = window.KkokkokShell;
    if (S && typeof S.sfx === 'function') { S.sfx(name, arg); return; }
    if (!soundOn()) return;
    var ctx = ac();
    if (!ctx || ctx.state === 'suspended') { try { if (ctx && ctx.resume) ctx.resume(); } catch (e) { /* ignore */ } }
    if (!ctx) return;
    var t = ctx.currentTime + 0.02;
    function tone(f, at, dur, type, vol) {
      try {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type || 'sine'; o.frequency.setValueAtTime(f, at);
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(vol || 0.05, at + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        o.connect(g); g.connect(ctx.destination); o.start(at); o.stop(at + dur + 0.03);
      } catch (e) { /* ignore */ }
    }
    if (name === 'combo') {
      var step = Math.max(1, Math.min(LADDER.length, Number(arg) || 1)) - 1;
      tone(LADDER[step], t, 0.12, 'triangle', 0.05);
      tone(LADDER[step] * 2, t + 0.06, 0.16, 'sine', 0.03);
    } else if (name === 'sparkle') {
      [1567.98, 2093, 2637].forEach(function (f, i) { tone(f, t + i * 0.05, 0.12, 'sine', 0.03); });
    }
  }

  /* ------------------------------------------------------------------ store */

  function readStore() {
    try { var v = JSON.parse(localStorage.getItem(KEY)); return v && typeof v === 'object' ? v : null; } catch (e) { return null; }
  }
  function storeKey(o) { return (o.game || GAME || '') + '|' + (o.key !== undefined && o.key !== null ? o.key : o.label); }

  function weakList(game) {
    var S = window.KkokkokShell;
    var out = [];
    if (S && S.weak && typeof S.weak.list === 'function') {
      out = S.weak.list(game);
    } else {
      var s = readStore(), all = (s && s.weakItems) || {};
      for (var k in all) {
        if (!Object.prototype.hasOwnProperty.call(all, k)) continue;
        var e = all[k];
        if (!e || typeof e !== 'object' || !e.label || !e.game) continue;
        if (game && e.game !== game) continue;
        out.push({ game: e.game, key: e.key, label: e.label, area: e.area || '', score: Number(e.score) || 0, miss: Number(e.miss) || 0, last: e.last || 0 });
      }
      out.sort(function (a, b) { return b.score - a.score || b.last - a.last; });
    }
    return out;
  }

  function weakWrite(hit, o) {
    if (!o || (!o.label && (o.key === undefined || o.key === null))) return;
    var item = { game: o.game || GAME, key: o.key, label: o.label, area: o.area };
    var S = window.KkokkokShell;
    if (S && S.weak && typeof S.weak.record === 'function') {
      if (hit) S.weak.resolve(item); else S.weak.record(item);
      return;
    }
    // shell not up yet: keep the same record straight in the shared store
    var s = readStore() || {};
    var all = (s.weakItems && typeof s.weakItems === 'object') ? s.weakItems : (s.weakItems = {});
    var k = storeKey(item), e = all[k];
    if (!e || typeof e !== 'object') {
      if (hit) return;
      e = all[k] = { game: item.game, key: String(item.key !== undefined && item.key !== null ? item.key : item.label), label: o.label || '', area: o.area || '', score: 0, miss: 0, hit: 0, first: Date.now(), last: 0 };
    }
    if (o.label) e.label = String(o.label);
    if (o.area) e.area = o.area;
    e.last = Date.now();
    if (hit) {
      e.hit = (Number(e.hit) || 0) + 1;
      e.score = Math.round(((Number(e.score) || 0) - 0.5) * 10) / 10;
      if (e.score <= 0) delete all[k];
    } else {
      var w = typeof o.weight === 'number' && isFinite(o.weight) ? o.weight : 1;
      e.score = Math.round(Math.min(9, (Number(e.score) || 0) + w) * 10) / 10;
      e.miss = (Number(e.miss) || 0) + 1;
    }
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e2) { /* storage blocked */ }
  }

  /* ----------------------------------------------------------------- mascot */

  var MASCOT = '<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">' +
    '<ellipse cx="32" cy="58" rx="15" ry="3.1" fill="#4A3F6B" opacity=".13"/>' +
    '<g class="kkp-m__body">' +
      '<path d="M13.6 45.6c-4.4.8-6.8-1.8-7.4-4.8 3.2.1 5.4-1.1 7-3.3" fill="#7AD3AE" stroke="#3E9C7B" stroke-width="1.5" stroke-linejoin="round"/>' +
      '<path d="M32 16.2c10.2 0 16.8 7.4 16.8 17.4 0 9.4-4.3 15.2-8.7 17.8H23.9c-4.4-2.6-8.7-8.4-8.7-17.8 0-10 6.6-17.4 16.8-17.4z" fill="#8FE0BC" stroke="#3E9C7B" stroke-width="1.6"/>' +
      '<path d="M25.4 51.4c0-6.8 2.9-11 6.6-11s6.6 4.2 6.6 11z" fill="#FFF6E0"/>' +
      '<path d="M24.4 17.1l1.8-4.2 2.5 3.2 2.9-4.5 2.9 4.5 2.5-3.2 1.8 4.2" fill="#5FBF97" stroke="#3E9C7B" stroke-width="1.3" stroke-linejoin="round"/>' +
      '<ellipse cx="17.6" cy="35.4" rx="3" ry="3.9" fill="#7AD3AE" stroke="#3E9C7B" stroke-width="1.2"/>' +
      '<ellipse cx="46.4" cy="35.4" rx="3" ry="3.9" fill="#7AD3AE" stroke="#3E9C7B" stroke-width="1.2"/>' +
      '<ellipse cx="32" cy="55.8" rx="8" ry="2.9" fill="#7AD3AE" stroke="#3E9C7B" stroke-width="1.2"/>' +
    '</g>' +
    '<g class="kkp-m__face kkp-m__face--happy">' +
      '<ellipse cx="26.5" cy="30.6" rx="2.6" ry="3.2" fill="#2E2A3A"/><ellipse cx="37.5" cy="30.6" rx="2.6" ry="3.2" fill="#2E2A3A"/>' +
      '<circle cx="27.5" cy="29.4" r=".95" fill="#fff"/><circle cx="38.5" cy="29.4" r=".95" fill="#fff"/>' +
      '<ellipse cx="20.9" cy="37.6" rx="3.3" ry="2" fill="#FF9AA8" opacity=".82"/><ellipse cx="43.1" cy="37.6" rx="3.3" ry="2" fill="#FF9AA8" opacity=".82"/>' +
      '<path d="M28.4 38.4q3.6 3.8 7.2 0" fill="none" stroke="#2E2A3A" stroke-width="1.9" stroke-linecap="round"/>' +
    '</g>' +
    '<g class="kkp-m__face kkp-m__face--think">' +
      '<path d="M22.6 30.2q2.8-2.6 5.6.2" fill="none" stroke="#2E2A3A" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M35.8 30.2q2.8-2.6 5.6.2" fill="none" stroke="#2E2A3A" stroke-width="2" stroke-linecap="round"/>' +
      '<ellipse cx="32" cy="39" rx="2.4" ry="2.9" fill="#2E2A3A" opacity=".82"/>' +
      '<text x="47" y="17" font-size="13" fill="#E5533D" font-family="Jua, sans-serif">?</text>' +
    '</g>' +
    '</svg>';

  var mascotEl = null, bubbleEl = null, moodTimer = 0, sayTimer = 0;

  /* ------------------------------------------------------------ area & theme */
  /* 어느 영역의 놀이인지: 정답 순간과 판을 깼을 때의 이펙트 결을 여기서 정한다.
     (shared/app-shell.js 의 fx 가 영역마다 다른 파티클을 들고 있다.) */
  var AREA_OF = {
    hangul: 'hangul', jamo: 'hangul', listen: 'hangul', match: 'hangul', firstsound: 'hangul',
    count: 'number', add10: 'number', compare: 'number', pattern: 'number', seesaw: 'number', sudoku: 'number',
    memory: 'memory', simon: 'memory', missing: 'memory', gonogo: 'memory', spot: 'memory',
    maze: 'space', puzzle: 'space', tangram: 'space', mirror: 'space',
    robot: 'think', story: 'think', sort: 'think',
    color: 'art'
  };
  var GLYPH_OF = {
    hangul: '가', jamo: '🧱', listen: '👂', match: '🍎', firstsound: 'ㄱ',
    count: '123', add10: '10', compare: '⚖️', pattern: '🔴', seesaw: '⚖️', sudoku: '🍓',
    memory: '🃏', simon: '🎵', missing: '🎩', gonogo: '✋', spot: '🔍',
    maze: '🌀', puzzle: '🧩', tangram: '🔷', mirror: '🪞',
    robot: '🤖', story: '📖', sort: '🧺', color: '🎨'
  };
  // 같은 영역 안에서도 놀이마다 하나씩 자기 물건이 섞여 터진다 (가·사과·주사위·퍼즐조각…)
  var FLAVOR = {
    hangul: ['✏️'], jamo: ['🧱'], listen: ['👂'], match: ['🍎'], firstsound: ['ㄱ'],
    count: ['🔢'], add10: ['➕'], compare: ['⚖️'], pattern: ['🔵'], seesaw: ['⚖️'], sudoku: ['🍓'],
    memory: ['🃏'], simon: ['🎵'], missing: ['🎩'], gonogo: ['✋'], spot: ['🔍'],
    maze: ['🌀'], puzzle: ['🧩'], tangram: ['🔷'], mirror: ['🪞'],
    robot: ['🤖'], story: ['📖'], sort: ['🧺'], color: ['🎨']
  };
  function areaOf(o) {
    var id = (o && o.area) || (o && o.game) || GAME;
    if (o && o.area) return o.area;
    return AREA_OF[id] || 'home';
  }
  function glyphOf(o) {
    var id = (o && o.game) || (typeof o === 'string' ? o : GAME);
    return GLYPH_OF[id] || '';
  }
  function flavorOf(o) {
    var id = (o && o.game) || (typeof o === 'string' ? o : GAME);
    return FLAVOR[id] || [];
  }

  function mount() {
    if (mascotEl || !document.body) return;
    mascotEl = h('div', { class: 'kkp-m', id: 'kkpMascot', 'data-mood': 'idle', 'aria-hidden': 'true', html: MASCOT });
    document.body.appendChild(mascotEl);
    bubbleEl = h('div', { class: 'kkp-say', id: 'kkpSay', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(bubbleEl);
  }

  function mood(name, ms) {
    mount();
    if (!mascotEl) return;
    mascotEl.setAttribute('data-mood', name);
    clearTimeout(moodTimer);
    if (ms && name !== 'idle') moodTimer = setTimeout(function () { if (mascotEl) mascotEl.setAttribute('data-mood', 'idle'); }, ms);
  }

  function say(text, ms) {
    mount();
    if (!bubbleEl) return;
    if (!text) { bubbleEl.classList.remove('is-on'); return; }
    bubbleEl.textContent = text;
    bubbleEl.classList.add('is-on');
    clearTimeout(sayTimer);
    sayTimer = setTimeout(function () { if (bubbleEl) bubbleEl.classList.remove('is-on'); }, ms || 1600);
  }

  /* ---------------------------------------------------- staying out of the way */

  // The companion sits in the bottom-right corner, but a grid or canvas game can put a card,
  // a piece or a basket right there. So before it is shown, and whenever the board changes,
  // we look for a corner where it covers nothing the child has to press.
  var AVOID = 'button, a[href], input, select, textarea, [data-kkp-avoid]';
  var mascotPos = null, placeT = 0;

  function overlapArea(a, b) {
    var w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    var h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return (w > 0 && h > 0) ? w * h : 0;
  }

  function coverOpen() {
    var covers = document.querySelectorAll('.cover');
    for (var i = 0; i < covers.length; i++) {
      if (!covers[i].hidden) return true;
    }
    return false;
  }

  function costAt(left, top, size) {
    var box = { left: left, top: top, right: left + size, bottom: top + size }, cost = 0;
    var list = document.querySelectorAll(AVOID);
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (mascotEl.contains(el) || (el.closest && el.closest('[hidden]'))) continue;
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      cost += overlapArea(box, r);
    }
    return cost;
  }

  function anchorOverlays(size) {
    if (!mascotPos) return;
    var right = window.innerWidth - mascotPos[0] - size;
    var bottom = window.innerHeight - mascotPos[1];
    [[bubbleEl, 4], [$('kkpCombo'), 40]].forEach(function (pair) {
      var el = pair[0];
      if (!el) return;
      el.style.right = right + 'px'; el.style.left = 'auto';
      el.style.bottom = (bottom + pair[1]) + 'px'; el.style.top = 'auto';
    });
  }

  function placeMascot(force) {
    if (!mascotEl || !mascotEl.offsetWidth) return;
    if (!force && coverOpen()) return;
    var W = window.innerWidth, H = window.innerHeight, size = mascotEl.offsetWidth;
    if (W < size * 2 || H < size * 2) return;                       // laid out at no sensible size yet
    if (mascotPos && (mascotPos[0] + size > W + 1 || mascotPos[1] + size > H + 1 || mascotPos[0] < -1 || mascotPos[1] < -1)) force = true;
    if (!force && mascotPos && costAt(mascotPos[0], mascotPos[1], size) === 0) return;
    var g = 6, hi = H - g - size * 2 - 24;
    var cands = [
      [W - g - size, H - g - size],                 // bottom right (where it normally lives)
      [g, H - g - size],                            // bottom left
      [W - g - size, hi],                           // bottom right, a row higher
      [g, hi]                                       // bottom left, a row higher
    ].map(function (c) { return [Math.max(0, Math.min(W - size, c[0])), Math.max(0, Math.min(H - size, c[1]))]; });
    var cur = mascotPos ? costAt(mascotPos[0], mascotPos[1], size) : Infinity;
    var best = null, bestCost = Infinity;
    for (var i = 0; i < cands.length; i++) {
      var c = costAt(cands[i][0], cands[i][1], size);
      if (c < bestCost - 0.5) { bestCost = c; best = cands[i]; }
      if (bestCost === 0) break;
    }
    if (!best) return;
    if (mascotPos && bestCost > 0 && cur <= bestCost) best = mascotPos;   // moving would not help: stay
    if (mascotPos && best[0] === mascotPos[0] && best[1] === mascotPos[1]) return;
    mascotPos = best;
    mascotEl.style.left = best[0] + 'px';
    mascotEl.style.top = best[1] + 'px';
    mascotEl.style.right = 'auto';
    mascotEl.style.bottom = 'auto';
    anchorOverlays(size);
  }

  function replaceSoon() {
    clearTimeout(placeT);
    placeT = setTimeout(function () { placeMascot(false); }, 160);
  }

  /* --------------------------------------------------------------- feedback */

  var combo = 0, best = 0, right = 0, wrong = 0, hinted = 0, lastRightAt = 0;

  var burstBox = null;
  // 정답 순간의 작은 터짐: 영역별 파티클(꽃잎·동전·다이아몬드·도형·전구·물감)이
  // 맞힌 칸(없으면 화면 가운데)에서 터지고, 한글·숫자는 맞힌 글자/숫자가 크게 빛났다 사라진다.
  //   burst('hangul', { el: card, label: '가' })
  //   burst(card)                         (놀이 화면은 제 영역을 스스로 안다)
  function burst(a, b) {
    var area = typeof a === 'string' ? a : areaOf(null);
    var opt = (b && typeof b === 'object') ? b : {};
    if (!opt.el && a && typeof a === 'object' && a.getBoundingClientRect) opt.el = a;
    var S = window.KkokkokShell;
    if (S && S.fx && typeof S.fx.burst === 'function') {
      S.fx.burst(area, {
        el: opt.el, x: opt.x, y: opt.y,
        label: opt.label || '',
        emblem: opt.emblem === undefined ? '' : opt.emblem,
        extra: opt.extra || flavorOf(opt.game || null),
        count: opt.count, ring: opt.ring
      });
      return;
    }
    var x = window.innerWidth - 44, y = window.innerHeight - 64;
    if (opt.el && opt.el.getBoundingClientRect) {
      var r = opt.el.getBoundingClientRect();
      if (r.width && r.height) { x = r.left + r.width / 2; y = r.top + r.height / 2; }
    }
    if (!burstBox) { burstBox = h('div', { class: 'kkp-bursts', 'aria-hidden': 'true' }); document.body.appendChild(burstBox); }
    var chars = ['✦', '✧', '★', '✨', '✦', '✧'];
    for (var i = 0; i < 7; i++) {
      (function (i) {
        var s = h('span', {
          class: 'kkp-spark',
          text: chars[i % chars.length],
          style: {
            left: x + 'px', top: y + 'px',
            '--dx': (Math.cos(i / 7 * Math.PI * 2) * (34 + Math.random() * 26)).toFixed(1) + 'px',
            '--dy': (Math.sin(i / 7 * Math.PI * 2) * (30 + Math.random() * 24) - 14).toFixed(1) + 'px',
            '--rot': (Math.random() * 240 - 120).toFixed(0) + 'deg',
            'color': ['#FFC23C', '#FF8A3D', '#2FB57C', '#4A9BE0', '#E0497A'][i % 5],
            'font-size': (10 + Math.random() * 8).toFixed(0) + 'px',
            'animation-delay': (Math.random() * 60).toFixed(0) + 'ms'
          }
        });
        burstBox.appendChild(s);
        setTimeout(function () { s.remove(); }, 900);
      })(i);
    }
  }

  // "+2 콤보!" rising above the mascot
  var comboTimer = 0;
  function comboFloat(n) {
    mount();
    if (!document.body) return;
    var box = $('kkpCombo') || (function () {
      var b = h('div', { class: 'kkp-combo', id: 'kkpCombo', 'aria-hidden': 'true' });
      document.body.appendChild(b);
      return b;
    })();
    box.replaceChildren();
    box.appendChild(h('b', { text: '+' + n }));
    box.appendChild(document.createTextNode(' 콤보!'));
    box.classList.remove('is-on');
    void box.offsetWidth;
    box.classList.add('is-on');
    clearTimeout(comboTimer);
    comboTimer = setTimeout(function () { if (box) box.classList.remove('is-on'); }, 2700);
  }

  function itemLabel(o) {
    if (!o) return '';
    if (o.label) return String(o.label);
    if (o.key !== undefined && o.key !== null) return String(o.key);
    return '';
  }

  function onRight(o) {
    o = o || {};
    right++;
    combo++;
    if (combo > best) best = combo;
    var area = areaOf(o);
    var S = window.KkokkokShell;
    // 색칠처럼 손가락으로 쓱 지나가며 칸마다 맞히는 놀이는 터짐이 너무 자주 나면
    // 화면이 시끄러워진다. 빠르게 이어지는 정답은 작게만 터뜨린다.
    var now = performance.now();
    var rapid = now - lastRightAt < 260;
    lastRightAt = now;
    mood('happy', combo >= 3 ? 1100 : 800);
    burst(area, {
      el: o.el, label: rapid ? '' : itemLabel(o),
      emblem: (!rapid && combo >= 3) ? glyphOf(o) : '',
      count: rapid ? 5 : (combo >= 4 ? 15 : 11),
      ring: !rapid
    });
    if (o.el && o.el.classList) {
      o.el.classList.add('kkp-hit');
      setTimeout(function () { if (o.el && o.el.classList) o.el.classList.remove('kkp-hit'); }, 520);
    }
    sfx('combo', combo);
    if (combo >= 2) {
      comboFloat(combo);
      if (combo === 2) say('좋아, 연속!', 1200);
      else if (combo === 3) say('연속으로 최고!', 1300);
      else if (combo === 5) say('최고야!', 1400);
      if (!rapid && combo >= 3 && combo % 3 === 0) {
        sfx('sparkle');
        // 연속으로 맞힐수록 가운데에 한 겹 더 큰 고리가 퍼진다
        if (S && S.fx && typeof S.fx.ring === 'function') S.fx.ring(window.innerWidth / 2, window.innerHeight * 0.44, null, 34 + Math.min(30, combo * 2));
      }
    }
    if (o.label || o.key !== undefined) weakWrite(true, o);
    replaceSoon();
    return combo;
  }

  function onWrong(o) {
    o = o || {};
    wrong++;
    combo = 0;
    mood('think', 1600);
    say('다시 해 볼까?', 1300);
    if (o.label || o.key !== undefined) weakWrite(false, o);
    replaceSoon();
  }

  function onHint(o) {
    o = o || {};
    hinted++;
    combo = 0;
    mood('think', 1800);
    say('같이 해 보자', 1500);
    if (o.label || o.key !== undefined) weakWrite(false, { game: o.game, key: o.key, label: o.label, area: o.area, weight: 0.5 });
    replaceSoon();
  }

  function reset() {
    combo = 0; best = 0; right = 0; wrong = 0; hinted = 0;
    mood('idle');
  }

  /* ------------------------------------------------------- round-clear card */

  function pct(a, b) {
    var total = (a || 0) + (b || 0);
    if (!total) return 100;
    return Math.round((a / total) * 100);
  }

  // Enriches the game's own win cover with a mascot cheer, the round's numbers and a way home,
  // so every polished game ends with the same little celebration without fighting z-index.
  function round(o) {
    o = o || {};
    var cover = $('winCover');
    var area = areaOf(o);
    replaceSoon();
    mood('cheer', 2600);
    sfx('sparkle');
    // 판 완료의 큰 피날레: 영역별 파티클이 위에서 쏟아지고, 가운데 고리·게임 그림·무지개 테두리
    var S = window.KkokkokShell;
    if (S && S.fx && typeof S.fx.finale === 'function') S.fx.finale(area, { emblem: glyphOf(o), extra: flavorOf(o) });
    else burst(area, { el: o.el || null, count: 20, emblem: glyphOf(o) });
    if (!cover) return;
    cover.classList.add('kkp-win');
    var card = cover.querySelector('.card') || cover;
    var old = card.querySelector('.kkp-win__box');
    if (old) old.remove();

    var accuracy = (typeof o.correct === 'number' || typeof o.wrong === 'number') ? pct(o.correct, o.wrong) : null;
    var stats = h('div', { class: 'kkp-win__stats' });
    if (typeof o.stars === 'number') stats.appendChild(h('span', { class: 'kkp-win__stat' }, [h('b', { text: '⭐ ' + o.stars }), h('em', { text: '모은 별' })]));
    if (best > 1) stats.appendChild(h('span', { class: 'kkp-win__stat' }, [h('b', { text: best + '연속' }), h('em', { text: '최고 콤보' })]));
    if (accuracy !== null) stats.appendChild(h('span', { class: 'kkp-win__stat' }, [h('b', { text: accuracy + '%' }), h('em', { text: '정확도' })]));

    var words = ['참 잘했어!', '멋졌어!', '오늘도 한 판 더!'];
    var box = h('div', { class: 'kkp-win__box' }, [
      h('div', { class: 'kkp-win__mascot', html: MASCOT }),
      h('p', { class: 'kkp-win__cheer', text: words[Math.floor(Math.random() * words.length)] }),
      stats,
      h('div', { class: 'kkp-win__actions' }, [
        h('a', { class: 'kkp-win__home', href: '../../', text: '🏠 모험 이어하기' })
      ])
    ]);
    var next = card.querySelector('#nextBtn') || card.querySelector('.go');
    if (next && next.parentNode === card) card.insertBefore(box, next);
    else card.appendChild(box);
  }

  /* ------------------------------------------------------------------ mount */

  function ensureCss() {
    if (document.querySelector('link[href*="app-shell.css"]')) return;
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = BASE + 'app-shell.css?v=17';
    l.setAttribute('data-kk-shell-css', '');
    document.head.appendChild(l);
  }

  function boot() {
    ensureCss();
    mount();
    placeMascot(true);
    window.addEventListener('resize', function () { mascotPos = null; placeMascot(true); });
    // the board changes under it all the time (cards, pieces, baskets), so look again now and then
    setInterval(function () { placeMascot(false); }, 1200);
  }
  if (document.body) boot();
  else document.addEventListener('DOMContentLoaded', boot);

  // the first real touch is what lets the browser make sound
  document.addEventListener('pointerdown', function () { if (soundOn()) ac(); }, { once: true });

  window.KkokkokPolish = {
    version: 1,
    game: GAME,
    get combo() { return combo; },
    get bestCombo() { return best; },
    get rightCount() { return right; },
    get wrongCount() { return wrong; },
    get hintCount() { return hinted; },
    reset: reset,
    right: onRight,
    wrong: onWrong,
    hint: onHint,
    resolve: function (o) { if (o && (o.label || o.key !== undefined)) weakWrite(true, o); },
    weak: weakList,
    say: say,
    mood: mood,
    burst: burst,
    round: round
  };
})();
