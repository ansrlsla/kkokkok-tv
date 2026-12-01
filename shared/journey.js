/* 예준이 놀이 여행 지도 — every game gets a map of its levels, 1–3 stars per level, and a way back to the map.
 *
 * A game opts in with two small things:
 *   1. inside its main script:  window.KkGame = { setLevel: function (l) { pos = l; }, level: function () { return pos; },
 *                                                 solved: function () { return solved; }, diff: function () { return state.diff; } };
 *   2. at the end of the page:  <script src="../../shared/journey.js?v=10" defer></script>
 * The map takes the place of the game's start cover (its parent settings move onto the map), the home button
 * opens the map, and the round-clear card shows 1–3 stars worked out from KkokkokPolish's right/wrong/hint counts.
 * Stars per level are kept in localStorage `kk<game>.jstars` as { "<diff>:<level>": n }.
 */
(function () {
  'use strict';
  if (window.KkJourney) return;
  var $ = function (id) { return document.getElementById(id); };
  var PER = 10;
  var CHAPTERS = [
    { n: '새싹 들판', i: '🌱', bg: '#E4F6D8' }, { n: '숲속 마을', i: '🌳', bg: '#DDF0E4' }, { n: '바닷가', i: '🏖️', bg: '#DDF1F8' },
    { n: '구름 산', i: '⛰️', bg: '#E8E6F8' }, { n: '별빛 하늘', i: '🌙', bg: '#E2E4F6' }, { n: '무지개 성', i: '🏰', bg: '#F6E4F0' }];
  var MORE = { n: '끝없는 모험', i: '🌈', bg: '#FFF0D6' };

  var css = [
    '.kkj { position: fixed; inset: 0; z-index: 40; overflow-y: auto; background: radial-gradient(120% 80% at 50% 0%, #FFF9EC, #FFEFD2); font-family: "Jua", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif; color: #2E2A3A; }',
    '.kkj[hidden] { display: none; }',
    '.kkj__in { width: min(100% - 24px, 62rem); margin: 0 auto; display: grid; gap: 14px; justify-items: center; padding: max(70px, env(safe-area-inset-top, 0px)) 0 36px; }',
    '.kkj__back { position: absolute; left: max(14px, env(safe-area-inset-left, 0px)); top: max(14px, env(safe-area-inset-top, 0px)); display: inline-flex; align-items: center; gap: 6px; padding: 10px 18px; border-radius: 999px; background: #FFB42B; color: #3A2400; text-decoration: none; font-size: 1.15rem; box-shadow: 0 4px 0 #C98410; }',
    '.kkj__title { margin: 0; font-weight: 400; font-size: clamp(1.9rem, 5.6vw, 2.8rem); text-align: center; display: flex; align-items: center; gap: 10px; }',
    '.kkj__title span { font-size: 1.15em; font-family: "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif; }',
    '.kkj__sum { color: #7B7488; font-size: 1.05rem; margin-top: -8px; }',
    '.kkj__tabs { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }',
    '.kkj__tab { border: 0; border-radius: 18px; padding: 8px 12px; min-width: 86px; background: #FFFDF7; box-shadow: 0 4px 0 rgb(74 63 107 / .16); display: grid; justify-items: center; gap: 2px; cursor: pointer; font: inherit; color: inherit; }',
    '.kkj__tab b { font-size: 1.7rem; line-height: 1; font-weight: 400; font-family: "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif; }',
    '.kkj__tab span { font-size: .98rem; } .kkj__tab small { font-size: .82rem; color: #7B7488; }',
    '.kkj__tab.on { background: #FFB42B; box-shadow: 0 4px 0 #C98410; }',
    '.kkj__trail { width: 100%; border-radius: 30px; padding: 26px 14px 22px; background: var(--bg); box-shadow: inset 0 0 0 4px #fff; display: grid; grid-template-columns: repeat(5, 1fr); gap: 26px 8px; position: relative; }',
    '@media (max-width: 520px) { .kkj__trail { grid-template-columns: repeat(3, 1fr); } }',
    '.kkj__node { border: 0; background: none; display: grid; justify-items: center; gap: 5px; cursor: pointer; padding: 0; font: inherit; color: inherit; position: relative; }',
    '.kkj__node .b { width: 74px; height: 74px; border-radius: 50%; display: grid; place-items: center; background: #fff; font-size: 1.9rem; color: #4A3F6B; box-shadow: 0 5px 0 rgb(74 63 107 / .2), inset 0 0 0 4px #E9E1EF; }',
    '.kkj__node.done .b { background: #4A9BE0; color: #fff; box-shadow: 0 5px 0 #2F6FA8; }',
    '.kkj__node.next .b { background: #FFD166; box-shadow: 0 5px 0 #C98410, 0 0 0 7px rgb(255 180 43 / .32); animation: kkjPulse 1.3s ease-in-out infinite; }',
    '.kkj__node.next::after { content: "👇"; position: absolute; top: -30px; font-size: 1.5rem; animation: kkjBob 1s ease-in-out infinite; font-family: "Noto Color Emoji", "Apple Color Emoji", sans-serif; }',
    '.kkj__node.boss .b { border-radius: 26px; width: 84px; }',
    '.kkj__node .s { font-size: 1rem; letter-spacing: 1px; color: #D8CFE3; min-height: 1.1em; } .kkj__node .s b { color: #FFB42B; font-weight: 400; }',
    '@keyframes kkjPulse { 50% { transform: translateY(-4px) scale(1.06); } }',
    '@keyframes kkjBob { 50% { transform: translateY(6px); } }',
    '.kkj__go { border: 0; border-radius: 999px; background: #FFB42B; color: #3A2400; font: inherit; font-size: clamp(1.6rem, 5vw, 2.1rem); padding: 14px 44px; cursor: pointer; box-shadow: 0 5px 0 #C98410; }',
    '.kkj__go:active { transform: translateY(3px); box-shadow: 0 2px 0 #C98410; }',
    '.kkj__parent { display: flex; flex-wrap: wrap; gap: 8px 14px; justify-content: center; align-items: center; color: #7B7488; }',
    '.kkj-stars { font-size: clamp(2.4rem, 8vw, 3.2rem); letter-spacing: 6px; color: #E5DDEF; line-height: 1; }',
    '.kkj-stars b { color: #FFB42B; font-weight: 400; display: inline-block; animation: kkjStar .5s cubic-bezier(.2,1.6,.4,1) both; }',
    '.kkj-stars b:nth-child(2) { animation-delay: .18s; } .kkj-stars b:nth-child(3) { animation-delay: .36s; }',
    '@keyframes kkjStar { from { transform: scale(0) rotate(-40deg); } }',
    'body.kkj-boss::before { content: ""; position: fixed; inset: 0; z-index: 30; pointer-events: none; box-shadow: inset 0 0 0 6px #FFC23C, inset 0 0 40px 10px rgb(255 194 60 / .45); border-radius: 10px; }',
    '.kkj-bossbadge { position: fixed; z-index: 31; left: max(54px, env(safe-area-inset-left, 0px)); bottom: max(12px, env(safe-area-inset-bottom, 0px)); padding: 5px 18px; border-radius: 999px; background: linear-gradient(#FFD166, #FFB42B); color: #3A2400; font-family: "Jua", sans-serif; font-size: 1.05rem; box-shadow: 0 3px 0 #C98410; pointer-events: none; }',
    '.kkj-bosswin { font-family: "Jua", sans-serif; font-size: 1.3rem; color: #C98410; margin: -4px 0 2px; }',
    '.kkj-mapbtn { border: 0; background: none; color: #7B7488; text-decoration: underline; font: inherit; font-size: 1.05rem; cursor: pointer; padding: 6px; }'
  ].join('\n');

  var G = null, game = '', prefix = '', snap = { w: 0, h: 0 }, mapChap = 0, map = null;
  function P() { return window.KkokkokPolish; }
  function store(k, d) { try { var v = localStorage.getItem(prefix + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(prefix + k, JSON.stringify(v)); } catch (e) { /* blocked */ } }
  function diff() { try { return G.diff ? G.diff() : 'normal'; } catch (e) { return 'normal'; } }
  function solvedMap() { try { return G.solved ? G.solved() || {} : {}; } catch (e) { return {}; } }
  function jstars() { return store('jstars', {}); }
  function starOf(l) { var s = jstars()[diff() + ':' + l]; if (s) return s; return solvedMap()[l] ? 1 : 0; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function chapters() {
    var sv = solvedMap(), top = 0; Object.keys(sv).forEach(function (k) { if (sv[k] && +k + 1 > top) top = +k + 1; });
    var list = CHAPTERS.map(function (c, i) { return { n: c.n, i: c.i, bg: c.bg, from: i * PER, to: i * PER + PER }; });
    var last = CHAPTERS.length * PER;
    if (top >= last - 3) { var from = Math.max(last, Math.floor(top / PER) * PER); list.push({ n: MORE.n, i: MORE.i, bg: MORE.bg, from: from, to: from + PER }); }
    return list;
  }
  function firstOpen(c) { var sv = solvedMap(); for (var l = c.from; l < c.to; l++) if (!sv[l]) return l; return c.from; }
  function chapOfLevel(l, list) { for (var i = 0; i < list.length; i++) if (l >= list[i].from && l < list[i].to) return i; return list.length - 1; }

  function build() {
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    map = el('section', 'kkj'); map.id = 'kkjMap'; map.setAttribute('aria-label', '놀이 지도');
    var back = el('a', 'kkj__back', '‹ 처음으로'); back.href = '../../'; map.appendChild(back);
    var inn = el('div', 'kkj__in'); map.appendChild(inn);
    var t = el('h1', 'kkj__title'); var ic = el('span', '', (document.querySelector('#startCover .big') || {}).textContent || '⭐');
    t.appendChild(ic); t.appendChild(document.createTextNode((document.title || '').replace(/^예준이\s*/, '') + ' 여행')); inn.appendChild(t);
    inn.appendChild(el('div', 'kkj__sum')); inn.lastChild.id = 'kkjSum';
    var tabs = el('div', 'kkj__tabs'); tabs.id = 'kkjTabs'; tabs.setAttribute('role', 'tablist'); inn.appendChild(tabs);
    var trail = el('div', 'kkj__trail'); trail.id = 'kkjTrail'; inn.appendChild(trail);
    var go = el('button', 'kkj__go', '이어서 하기'); go.type = 'button'; go.id = 'kkjGo'; inn.appendChild(go);
    go.addEventListener('click', function () { var list = chapters(); start(firstOpen(list[mapChap] || list[0])); });
    var par = document.querySelector('#startCover .parent'), box = el('div', 'kkj__parent'); inn.appendChild(box);
    if (par) { box.appendChild(par); par.addEventListener('change', function () { setTimeout(function () { render(chapOfLevel(G.level(), chapters())); }, 30); }); par.addEventListener('click', function () { setTimeout(function () { render(mapChap); }, 60); }); }
    document.body.appendChild(map);
  }
  function render(ci) {
    var list = chapters(); mapChap = Math.max(0, Math.min(list.length - 1, ci)); var sv = solvedMap(), total = 0, stars = 0, js = jstars(), d = diff();
    Object.keys(sv).forEach(function (k) { if (sv[k]) { total++; stars += js[d + ':' + k] || 1; } });
    $('kkjSum').textContent = '깬 판 ' + total + ' · 받은 별 ' + stars;
    var tabs = $('kkjTabs'); tabs.replaceChildren();
    list.forEach(function (c, k) {
      var got = 0; for (var l = c.from; l < c.to; l++) if (sv[l]) got++;
      var b = el('button', 'kkj__tab' + (k === mapChap ? ' on' : '')); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(k === mapChap));
      b.appendChild(el('b', '', c.i)); b.appendChild(el('span', '', c.n)); b.appendChild(el('small', '', got + ' / ' + PER));
      b.addEventListener('click', function () { render(k); }); tabs.appendChild(b);
    });
    var c = list[mapChap], tr = $('kkjTrail'), nx = firstOpen(c); tr.style.setProperty('--bg', c.bg); tr.replaceChildren();
    for (var l = c.from; l < c.to; l++) (function (l) {
      var s = starOf(l), b = el('button', 'kkj__node' + (sv[l] ? ' done' : '') + (l === nx && !sv[l] ? ' next' : '') + (l === c.to - 1 ? ' boss' : ''));
      b.type = 'button'; b.dataset.level = l; b.setAttribute('aria-label', (l + 1) + '판' + (s ? ' 별 ' + s + '개' : ''));
      b.appendChild(el('span', 'b', l === c.to - 1 ? '👑' : String(l + 1)));
      var ss = el('span', 's'); for (var k = 0; k < 3; k++) ss.appendChild(el(k < s ? 'b' : 'span', '', '★')); b.appendChild(ss);
      b.addEventListener('click', function () { start(l); }); tr.appendChild(b);
    })(l);
    var all = true; for (l = c.from; l < c.to; l++) if (!sv[l]) all = false; $('kkjGo').textContent = all ? '다시 하기' : '이어서 하기';
  }
  function show() {
    restore(); var wc = $('winCover'); if (wc) wc.hidden = true;
    render(chapOfLevel(G.level(), chapters())); map.hidden = false; map.scrollTop = 0;
  }
  // 깬 판도 다시 할 수 있게: 시작할 때만 '깬 판' 표시를 잠깐 내려 두고(저장은 그대로), 다른 판으로 가거나 지도에 오면 되돌린다
  var replaying = null;
  function restore() { if (replaying === null) return; var sv = solvedMap(); if (!sv[replaying]) sv[replaying] = 1; replaying = null; }
  function start(l) {
    restore(); var sv = solvedMap(); if (sv[l]) { delete sv[l]; replaying = l; }
    map.hidden = true; G.setLevel(l);
    var p = P(); snap = { w: p ? p.wrongCount : 0, h: p ? p.hintCount : 0 };
    var b = $('startBtn'); if (b) b.click();
    bossLook(); walkthrough();
  }
  // round-clear card: stars from this round's slips and hints
  function hookRound() {
    var p = P(); if (!p || p.__kkj) return; p.__kkj = true; var orig = p.round;
    p.round = function (o) {
      var r = orig.apply(this, arguments);
      try {
        var w = p.wrongCount - snap.w, h = p.hintCount - snap.h, miss = Math.max(0, w) + Math.max(0, h); snap = { w: p.wrongCount, h: p.hintCount };
        var n = miss === 0 ? 3 : miss <= 2 ? 2 : 1, l = G.level(), js = jstars(), key = diff() + ':' + l; if (!js[key] || js[key] < n) { js[key] = n; save('jstars', js); }
        var card = document.querySelector('#winCover .card') || $('winCover'); if (card) {
          var old = card.querySelector('.kkj-stars'); if (old) old.remove(); var row = el('div', 'kkj-stars'); row.setAttribute('aria-label', '별 ' + n + '개');
          for (var k = 0; k < 3; k++) row.appendChild(el(k < n ? 'b' : 'span', '', '★'));
          var ob = card.querySelector('.kkj-bosswin'); if (ob) ob.remove(); if (l % PER === PER - 1) { var bw = el('div', 'kkj-bosswin', '👑 왕관 판 통과! 다음 마을이 기다려요'); card.insertBefore(bw, card.firstChild.nextSibling); }
          var h2 = card.querySelector('h2'); if (h2 && h2.nextSibling) card.insertBefore(row, h2.nextSibling); else card.insertBefore(row, card.firstChild);
          if (!card.querySelector('.kkj-mapbtn')) { var mb = el('button', 'kkj-mapbtn', '🗺️ 지도 보기'); mb.type = 'button'; mb.addEventListener('click', show); var nx = $('nextBtn'); if (nx && nx.parentNode) nx.parentNode.insertBefore(mb, nx.nextSibling); else card.appendChild(mb); }
        }
      } catch (e) { /* the card still works without stars */ }
      return r;
    };
  }
  var bossBadge = null;
  function bossLook() {
    if (replaying !== null && G.level() !== replaying) restore();
    var on = !map.hidden ? false : (PER && G.level() % PER === PER - 1);
    document.body.classList.toggle('kkj-boss', !!on);
    if (!bossBadge) { bossBadge = el('div', 'kkj-bossbadge', '👑 왕관 판 · 조금 더 어려워요'); document.body.appendChild(bossBadge); }
    bossBadge.hidden = !on;
  }
  // 처음 하는 아이: 판을 시작하고 잠깐 가만히 있으면 힌트를 대신 눌러 무엇을 할지 보여 주고, 반짝이는 곳에 손가락
  var touched = false;
  function walkthrough() {
    if (!firstTime()) return; touched = false; var t0 = Date.now();
    setTimeout(function () {
      if (touched || map.hidden === false || !firstTime()) return;
      var hb = $('hintBtn'), p = P(); if (hb && hb.offsetParent !== null) { hb.click(); if (p) snap.h = p.hintCount; }
      setTimeout(function () {
        if (touched) return; var cand = document.querySelectorAll('[class*="glow"], [class*="hint"], [class*="pulse"], [class*="next"], [class*="shine"]'), pick = null;
        for (var i = 0; i < cand.length && !pick; i++) { var c = cand[i], r = c.getBoundingClientRect(); if (r.width > 20 && r.height > 20 && r.top > 90 && !c.closest('.bar, header, #kkjMap, .kkj-hand') && c.id !== 'hintBtn') pick = c; }
        coach(pick || hb, { ms: 5500 });
      }, 900);
    }, 4200);
    void t0;
  }
  function boot() {
    G = window.KkGame; if (!G || !$('startBtn')) return;
    game = (location.pathname.match(/games\/([^/]+)/) || [])[1] || 'game';
    var m = document.documentElement.innerHTML.match(/localStorage\.getItem\('(kk[a-z0-9]+\.)/); prefix = m ? m[1] : 'kk' + game + '.';
    build(); var sc = $('startCover'); if (sc) sc.hidden = true; show(); hookRound();
    setInterval(bossLook, 600);
    document.addEventListener('pointerdown', function (e) { if (!e.target.closest || !e.target.closest('#kkjMap')) touched = true; }, true);
    // the game's home button opens the map instead of the old start cover
    document.addEventListener('click', function (e) { var t = e.target && e.target.closest && e.target.closest('#homeBtn'); if (!t) return; e.stopPropagation(); e.preventDefault(); show(); }, true);
    setTimeout(hookRound, 500);
  }
  // 손가락 시범: 처음 하는 아이에게 '여기를 이렇게' 손가락이 콕콕 (or drags from one thing to another)
  var coachEl = null;
  function coach(target, opt) {
    opt = opt || {}; uncoach(); var t = typeof target === 'string' ? document.querySelector(target) : target; if (!t || !t.getBoundingClientRect) return;
    if (!document.getElementById('kkjCoachCss')) { var st = document.createElement('style'); st.id = 'kkjCoachCss'; st.textContent = '.kkj-hand { position: fixed; z-index: 45; font-size: 54px; line-height: 1; pointer-events: none; font-family: "Noto Color Emoji", "Apple Color Emoji", sans-serif; filter: drop-shadow(0 4px 4px rgb(0 0 0 / .25)); transition: left .9s ease-in-out, top .9s ease-in-out, opacity .3s; } .kkj-hand.tap { animation: kkjTap .8s ease-in-out infinite; } @keyframes kkjTap { 50% { transform: translate(-4px, -14px) scale(.92); } } .kkj-ring { position: fixed; z-index: 44; border-radius: 50%; border: 5px solid #FFB42B; pointer-events: none; animation: kkjRing 1.2s ease-out infinite; } @keyframes kkjRing { from { transform: scale(.6); opacity: 1; } to { transform: scale(1.4); opacity: 0; } }'; document.head.appendChild(st); }
    var r = t.getBoundingClientRect(), hand = el('div', 'kkj-hand tap', '👆'), ring = el('div', 'kkj-ring'), sz = Math.max(40, Math.min(r.width, r.height) * .8);
    ring.style.width = ring.style.height = sz + 'px'; ring.style.left = (r.left + r.width / 2 - sz / 2) + 'px'; ring.style.top = (r.top + r.height / 2 - sz / 2) + 'px';
    hand.style.left = (r.left + r.width / 2 - 18) + 'px'; hand.style.top = (r.top + r.height / 2 + 4) + 'px';
    document.body.appendChild(ring); document.body.appendChild(hand); coachEl = [hand, ring];
    if (opt.to) { var to = typeof opt.to === 'string' ? document.querySelector(opt.to) : opt.to; if (to) { var r2 = to.getBoundingClientRect(), a = 0; hand.classList.remove('tap');
      coachEl.timer = setInterval(function () { a = 1 - a; var rr = a ? r2 : t.getBoundingClientRect(); hand.style.left = (rr.left + rr.width / 2 - 18) + 'px'; hand.style.top = (rr.top + rr.height / 2 + 4) + 'px'; }, 1100); } }
    var stop = function () { uncoach(); document.removeEventListener('pointerdown', stop, true); };
    setTimeout(function () { document.addEventListener('pointerdown', stop, true); }, 50);
    coachEl.kill = setTimeout(uncoach, opt.ms || 6000);
  }
  function uncoach() { if (!coachEl) return; clearInterval(coachEl.timer); clearTimeout(coachEl.kill); coachEl.forEach(function (e) { e.remove(); }); coachEl = null; }
  // true until this game has a cleared level (any difficulty) — for first-time walkthroughs
  function firstTime() { var sv = solvedMap(); return !Object.keys(sv).some(function (k) { return sv[k]; }); }
  window.KkJourney = { show: function () { if (map) show(); }, stars: function (l) { return starOf(l); }, coach: coach, uncoach: uncoach, firstTime: firstTime,
    isBoss: function (l) { return l % PER === PER - 1; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
