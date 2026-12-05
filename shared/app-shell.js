/* 꼭꼭 놀이터 — shared app shell.
 *
 * One engine for the whole app:
 *   - the home screen (index.html) renders the sticker book, the pastel game shelf (every
 *     area open at once) and the parent dashboard from here;
 *   - every game page (games/<id>/index.html, maze/index.html) loads this file with
 *     <script src="../../shared/app-shell.js" defer>, and it silently watches the game's
 *     own localStorage ('kk<game>.*') so a cleared level lands in the unified star total,
 *     then shows a mascot toast and plays a short Web Audio chime.
 *
 * Nothing here changes how a game runs: the games keep their own keys, their own stars and
 * their own win screens. We only read (and react to) what they already write.
 */
(function () {
  'use strict';
  if (window.KkokkokShell) return;

  var KEY = 'kkokkok_app_v1';
  var STICKER_EVERY = 3;            // one sticker for every 3 stars collected
  var scriptEl = document.currentScript;
  var SCRIPT_BASE = scriptEl && scriptEl.src ? scriptEl.src.replace(/[^/]*$/, '') : 'shared/';

  /* ------------------------------------------------------------------ data */

  var AREAS = {
    hangul: { id: 'hangul', name: '한글', short: '한글', color: '#4A9BE0', tint: '#E7F2FC', glyph: '가', emoji: '🔤' },
    number: { id: 'number', name: '숫자·셈', short: '숫자', color: '#E5533D', tint: '#FCEBE7', glyph: '123', emoji: '🔢' },
    memory: { id: 'memory', name: '기억·집중', short: '기억', color: '#8A6FE0', tint: '#EFEBFB', glyph: '🧠', emoji: '🧠' },
    space:  { id: 'space',  name: '모양·공간', short: '모양', color: '#2FB57C', tint: '#E6F7F0', glyph: '🧩', emoji: '🧩' },
    think:  { id: 'think',  name: '생각하기', short: '생각', color: '#FF9A3C', tint: '#FFF0E1', glyph: '🤔', emoji: '🤔' },
    art:    { id: 'art',    name: '그리기·생활', short: '그리기', color: '#E0497A', tint: '#FDEAF0', glyph: '✏️', emoji: '✏️' }
  };
  var AREA_ORDER = ['hangul', 'number', 'memory', 'space', 'think', 'art'];
  var BALANCE_AREAS = ['hangul', 'number', 'memory', 'space', 'think', 'art'];

  // prefix is the game's own localStorage namespace; the shell never writes to it.
  var GAMES = [
    { id: 'hangul',    prefix: 'kkhangul',    name: '한글 쓰기',        area: 'hangul', glyph: '가',    tile: '#4A9BE0', href: 'games/hangul/' },
    { id: 'jamo',      prefix: 'kkjamo',      name: '한글 블록 조립',   area: 'hangul', glyph: '🧱',    tile: '#5B8DEF', href: 'games/jamo/' },
    { id: 'listen',    prefix: 'kklisten',    name: '글자 찾기',        area: 'hangul', glyph: '👂',    tile: '#2FB57C', href: 'games/listen/' },
    { id: 'match',     prefix: 'kkmatch',     name: '짝 맞추기',        area: 'hangul', glyph: '🍎',    tile: '#FF8A3D', href: 'games/match/' },
    { id: 'firstsound',prefix: 'kkfirst',     name: '첫소리 놀이',      area: 'hangul', glyph: 'ㄱ',    tile: '#8A6FE0', href: 'games/firstsound/' },
    { id: 'count',     prefix: 'kkcount',     name: '숫자 세기',        area: 'number', glyph: '123',   tile: '#E5533D', href: 'games/count/' },
    { id: 'add10',     prefix: 'kkaddten',    name: '10 만들기',        area: 'number', glyph: '10',    tile: '#F2704B', href: 'games/add10/' },
    { id: 'compare',   prefix: 'kkcompare',   name: '크다 작다',        area: 'number', glyph: '⚖️',   tile: '#1F9468', href: 'games/compare/' },
    { id: 'pattern',   prefix: 'kkpattern',   name: '패턴 놀이',        area: 'number', glyph: '🔴🔵', tile: '#3D8FD6', href: 'games/pattern/' },
    { id: 'seesaw',    prefix: 'kkseesaw',    name: '무게 시소',        area: 'number', glyph: '⚖️',   tile: '#FF9A3C', href: 'games/seesaw/' },
    { id: 'sudoku',    prefix: 'kksudoku',    name: '꼬마 스도쿠',      area: 'number', glyph: '🍓',    tile: '#FF6F91', href: 'games/sudoku/' },
    { id: 'memory',    prefix: 'kkmemory',    name: '카드 뒤집기',      area: 'memory', glyph: '🃏',    tile: '#8A6FE0', href: 'games/memory/' },
    { id: 'simon',     prefix: 'kksimon',     name: '순서 기억',        area: 'memory', glyph: '🎵',    tile: '#2FB57C', href: 'games/simon/' },
    { id: 'missing',   prefix: 'kkmissing',   name: '뭐가 없어졌을까?', area: 'memory', glyph: '🎩',    tile: '#C9402C', href: 'games/missing/' },
    { id: 'gonogo',    prefix: 'kkgonogo',    name: '잡아라! 참아라!',  area: 'memory', glyph: '✋',    tile: '#E5533D', href: 'games/gonogo/' },
    { id: 'spot',      prefix: 'kkspot',      name: '다른 그림 찾기',   area: 'memory', glyph: '🔍',    tile: '#FFB42B', href: 'games/spot/' },
    { id: 'maze',      prefix: 'kkmaze',      name: '예준이 미로',      area: 'space',  glyph: '🌀',    tile: '#2FB57C', href: 'maze/', img: 'maze/icon-192.png' },
    { id: 'puzzle',    prefix: 'kkpuzzle',    name: '퍼즐',             area: 'space',  glyph: '🧩',    tile: '#6B4C9A', href: 'games/puzzle/' },
    { id: 'tangram',   prefix: 'kktangram',   name: '칠교 놀이',        area: 'space',  glyph: '🔷',    tile: '#3D8FD6', href: 'games/tangram/' },
    { id: 'mirror',    prefix: 'kkmirror',    name: '거울 그림',        area: 'space',  glyph: '🪞',    tile: '#7FB8EE', href: 'games/mirror/' },
    { id: 'robot',     prefix: 'kkrobot',     name: '로봇 길 찾기',     area: 'think',  glyph: '🤖',    tile: '#5A6B7D', href: 'games/robot/' },
    { id: 'story',     prefix: 'kkstory',     name: '이야기 순서',      area: 'think',  glyph: '📖',    tile: '#9A6236', href: 'games/story/' },
    { id: 'sort',      prefix: 'kksort',      name: '분류 놀이',        area: 'think',  glyph: '🧺',    tile: '#D9A55C', href: 'games/sort/' },
    { id: 'color',     prefix: 'kkcolor',     name: '색칠 놀이',        area: 'art',    glyph: '🎨',    tile: '#E0497A', href: 'games/color/' }
  ];
  var GAME_BY_ID = {}, GAME_BY_PREFIX = {};
  GAMES.forEach(function (g) { GAME_BY_ID[g.id] = g; GAME_BY_PREFIX[g.prefix] = g; });

  /* 만 4세(2022년 3월생)에게는 아직 이른 놀이: 홈에서 잠그고, 부모님이 곱하기를 풀면 열린다.
     곱하기 문제는 포켓몬 스티커북의 부모님 잠금과 같은 방식(3~9단). */
  var LOCKED_GAMES = { jamo: 1, add10: 1, sudoku: 1, seesaw: 1, tangram: 1, story: 1, robot: 1 };
  var LOCK_ORDER = ['jamo', 'add10', 'sudoku', 'seesaw', 'tangram', 'story', 'robot'];
  var LOCK_WHY = {
    jamo: '자음·모음 규칙이 필요해요', add10: '더하기·빼기가 들어 있어요', sudoku: '논리 규칙을 따져야 해요',
    seesaw: '무게를 비슷하게 맞추는 생각이 필요해요', tangram: '공간을 돌려 맞추기가 어려워요',
    story: '이야기 순서를 스스로 정해야 해요', robot: '차례대로 명령을 짜는 놀이예요'
  };
  // 같은 영역 안에서 쉬운 놀이부터 차례로 보여 주기 위한 순서
  var RANK = {
    match: 1, listen: 2, firstsound: 3, hangul: 4, jamo: 5,
    count: 1, compare: 2, pattern: 3, seesaw: 4, add10: 5, sudoku: 6,
    memory: 1, simon: 2, missing: 3, gonogo: 4, spot: 5,
    maze: 1, puzzle: 2, mirror: 3, tangram: 4,
    sort: 1, story: 2, robot: 3,
    color: 1
  };
  var UNLOCK_KEY = 'kkokkok.unlocked';
  function unlockedIds() {
    try { var v = JSON.parse(localStorage.getItem(UNLOCK_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function saveUnlocked(ids) { try { localStorage.setItem(UNLOCK_KEY, JSON.stringify(ids)); } catch (e) { /* ignore */ } }
  function isLocked(g) { return !!(g && LOCKED_GAMES[g.id]) && unlockedIds().indexOf(g.id) < 0; }
  function unlockGame(id) {
    var ids = unlockedIds();
    if (ids.indexOf(id) < 0) { ids.push(id); saveUnlocked(ids); }
  }
  function relockGame(id) {
    saveUnlocked(unlockedIds().filter(function (x) { return x !== id; }));
  }
  function gameRank(g) { return RANK[g.id] || 99; }

  var CATS = [
    { id: 'dino',  name: '공룡',      emoji: '🦖' },
    { id: 'car',   name: '탈것',      emoji: '🚗' },
    { id: 'sea',   name: '바다친구',  emoji: '🐳' },
    { id: 'space', name: '우주',      emoji: '🚀' },
    { id: 'food',  name: '음식',      emoji: '🍓' }
  ];
  // one column per category, drawn in turns so the album fills evenly
  var STICKERS = [
    { id: 'dino-t',   cat: 'dino',  name: '티라노',     emoji: '🦖', line: '크앙! 용감한 공룡이야' },
    { id: 'car-car',  cat: 'car',   name: '자동차',     emoji: '🚗', line: '부릉부릉 달려요' },
    { id: 'sea-whale',cat: 'sea',   name: '고래',       emoji: '🐳', line: '바다에서 제일 커요' },
    { id: 'space-rocket', cat: 'space', name: '로켓',   emoji: '🚀', line: '우주로 쏘아 올려요' },
    { id: 'food-straw', cat: 'food', name: '딸기',      emoji: '🍓', line: '빨갛고 달콤해요' },
    { id: 'dino-long', cat: 'dino', name: '브라키오',   emoji: '🦕', line: '목이 아주 길어요' },
    { id: 'car-train',cat: 'car',   name: '기차',       emoji: '🚂', line: '칙칙폭폭 출발!' },
    { id: 'sea-octo', cat: 'sea',   name: '문어',       emoji: '🐙', line: '다리가 여덟 개예요' },
    { id: 'space-moon',cat: 'space', name: '달',        emoji: '🌙', line: '밤에 반짝반짝' },
    { id: 'food-ice', cat: 'food',  name: '아이스크림', emoji: '🍦', line: '차갑고 달아요' },
    { id: 'dino-egg', cat: 'dino',  name: '공룡 알',    emoji: '🥚', line: '곧 아기가 나올까?' },
    { id: 'car-plane',cat: 'car',   name: '비행기',     emoji: '✈️', line: '하늘을 날아요' },
    { id: 'sea-turtle',cat: 'sea',  name: '거북이',     emoji: '🐢', line: '아주 오래 살아요' },
    { id: 'space-sat',cat: 'space', name: '토성',       emoji: '🪐', line: '고리가 둥글게 있어요' },
    { id: 'food-cake',cat: 'food',  name: '케이크',     emoji: '🍰', line: '생일날 먹어요' },
    { id: 'dino-croc',cat: 'dino',  name: '악어',       emoji: '🐊', line: '물속에 사는 공룡 친구' },
    { id: 'car-fire', cat: 'car',   name: '소방차',     emoji: '🚒', line: '불을 끄러 가요' },
    { id: 'sea-crab', cat: 'sea',   name: '꽃게',       emoji: '🦀', line: '집게발이 딱!' },
    { id: 'space-ufo',cat: 'space', name: '외계인',     emoji: '👽', line: '우주에서 온 친구' },
    { id: 'food-kim', cat: 'food',  name: '김밥',       emoji: '🍙', line: '한입에 냠냠' },
    { id: 'dino-bone',cat: 'dino',  name: '공룡 뼈',    emoji: '🦴', line: '옛날옛날에 살았어요' },
    { id: 'car-bus',  cat: 'car',   name: '버스',       emoji: '🚌', line: '친구들을 태워요' },
    { id: 'sea-fish', cat: 'sea',   name: '열대어',     emoji: '🐠', line: '알록달록 예뻐요' },
    { id: 'space-com',cat: 'space', name: '혜성',       emoji: '☄️', line: '긴 꼬리를 끌어요' },
    { id: 'food-melon',cat: 'food', name: '수박',       emoji: '🍉', line: '여름에 먹는 시원한 과일' }
  ];
  var STICKER_BY_ID = {};
  STICKERS.forEach(function (s) { STICKER_BY_ID[s.id] = s; });

  var MASCOT = '<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">' +
    '<ellipse cx="32" cy="58.5" rx="17" ry="3.6" fill="#4A3F6B" opacity=".12"/>' +
    '<path d="M32 6.6l2.4 5.1 5.6.8-4.1 4 .9 5.6L32 19.5l-4.8 2.6.9-5.6-4.1-4 5.6-.8z" fill="#FFD24A" stroke="#C98410" stroke-width="1.2" stroke-linejoin="round"/>' +
    '<circle cx="32" cy="35" r="19.5" fill="#FFE08A"/>' +
    '<circle cx="32" cy="35" r="19.5" fill="none" stroke="#E9B93F" stroke-width="1.6"/>' +
    '<ellipse cx="24.6" cy="32.6" rx="3.2" ry="4" fill="#3A2F2A"/>' +
    '<ellipse cx="39.4" cy="32.6" rx="3.2" ry="4" fill="#3A2F2A"/>' +
    '<circle cx="25.8" cy="31.1" r="1.15" fill="#fff"/><circle cx="40.6" cy="31.1" r="1.15" fill="#fff"/>' +
    '<ellipse cx="19.4" cy="39.4" rx="3.7" ry="2.3" fill="#FF9AA8" opacity=".85"/>' +
    '<ellipse cx="44.6" cy="39.4" rx="3.7" ry="2.3" fill="#FF9AA8" opacity=".85"/>' +
    '<path d="M26.6 39.2q5.4 5.4 10.8 0" fill="none" stroke="#3A2F2A" stroke-width="2.3" stroke-linecap="round"/>' +
    '</svg>';

  /* ---------------------------------------------------------------- helpers */

  function $(id) { return document.getElementById(id); }
  function qs(sel, root) { return (root || document).querySelector(sel); }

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

  function readRaw(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function readJSON(key, fallback) {
    var raw = readRaw(key);
    if (raw === null) return fallback;
    try { var v = JSON.parse(raw); return v === null || v === undefined ? fallback : v; } catch (e) { return fallback; }
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayKey() { return dateKey(new Date()); }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function dayLabel(ts) {
    if (!ts) return '아직 없음';
    var now = new Date(), then = new Date(ts);
    var d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var d1 = new Date(then.getFullYear(), then.getMonth(), then.getDate()).getTime();
    var diff = Math.round((d0 - d1) / 86400000);
    if (diff <= 0) return '오늘';
    if (diff === 1) return '어제';
    if (diff < 7) return diff + '일 전';
    return (then.getMonth() + 1) + '월 ' + then.getDate() + '일';
  }

  /* ------------------------------------------------------------------ state */

  function defaultState() {
    return {
      v: 1, created: Date.now(), updated: Date.now(),
      totalStars: 0, mirror: {}, stats: {}, days: {},
      weakItems: {},
      stickers: {}, lastUnlocked: null,
      settings: { sound: true }
    };
  }

  function loadState() {
    var raw = readJSON(KEY, null);
    var s = defaultState();
    if (raw && typeof raw === 'object') {
      for (var k in s) if (Object.prototype.hasOwnProperty.call(s, k) && raw[k] !== undefined) s[k] = raw[k];
      s.settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : { sound: true };
      if (typeof s.settings.sound !== 'boolean') s.settings.sound = true;
      if (!s.mirror || typeof s.mirror !== 'object') s.mirror = {};
      if (!s.stats || typeof s.stats !== 'object') s.stats = {};
      if (!s.days || typeof s.days !== 'object') s.days = {};
      if (!s.stickers || typeof s.stickers !== 'object') s.stickers = {};
      if (!s.weakItems || typeof s.weakItems !== 'object' || Array.isArray(s.weakItems)) s.weakItems = {};
      if (typeof s.totalStars !== 'number' || !isFinite(s.totalStars)) s.totalStars = 0;
    }
    return s;
  }

  function saveState() {
    if (!st) return;
    st.updated = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* storage full or blocked */ }
  }

  function pruneDays() {
    var keys = Object.keys(st.days);
    if (keys.length <= 31) return;
    keys.sort();
    while (keys.length > 31) delete st.days[keys.shift()];
  }

  function dayBucket(gameId) {
    var t = todayKey();
    if (!st.days[t]) st.days[t] = {};
    if (gameId) {
      if (!st.days[t][gameId]) st.days[t][gameId] = { plays: 0, stars: 0, clears: 0 };
      return st.days[t][gameId];
    }
    return st.days[t];
  }

  function statFor(gameId) {
    if (!st.stats[gameId]) st.stats[gameId] = { plays: 0, stars: 0, clears: 0, lastPlayed: 0 };
    return st.stats[gameId];
  }

  function starsOf(game) {
    var n = Number(readJSON(game.prefix + '.stars', 0));
    return isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  // The games themselves record cleared levels; count them rather than tracking our own copy.
  function countSolved(game, raw) {
    if (typeof raw !== 'string') return 0;
    var v;
    try { v = JSON.parse(raw); } catch (e) { return 0; }
    if (game.id === 'maze') return Array.isArray(v) ? v.filter(function (e) { return e && e.w; }).length : 0;
    if (!v || typeof v !== 'object') return 0;
    var n = 0;
    for (var p in v) if (Object.prototype.hasOwnProperty.call(v, p) && v[p]) n++;
    return n;
  }

  function clearsOf(game) {
    if (game.id === 'maze') return countSolved(game, readRaw('kkmaze.hist') || '[]');
    var total = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(game.prefix + '.solved') !== 0) continue;
        total += countSolved(game, readRaw(k));
      }
    } catch (e) { /* ignore */ }
    return total;
  }

  // how many levels were finished at the last write, per storage key, so a reset is not a clear
  var clearSeen = {};
  function primeClearSeen() {
    clearSeen = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k) continue;
        var m = /^(kk[a-z]+)\.(solved$|solved\.|hist$)/.exec(k);
        if (!m) continue;
        var g = GAME_BY_PREFIX[m[1]];
        if (!g) continue;
        clearSeen[k] = countSolved(g, readRaw(k));
      }
    } catch (e) { /* ignore */ }
  }

  /* star total: mirror each game's own star count, add whatever went up since we last looked */
  function syncGames() {
    var firstRun = Object.keys(st.mirror).length === 0 && st.totalStars === 0;
    primeClearSeen();
    var adopted = 0;
    GAMES.forEach(function (g) {
      var stars = starsOf(g);
      var prev = Number(st.mirror[g.id]);
      if (!isFinite(prev)) prev = 0;
      if (firstRun) {
        adopted += stars;
      } else if (stars > prev) {
        var gained = stars - prev;
        st.totalStars += gained;
        dayBucket(g.id).stars += gained;
      }
      st.mirror[g.id] = stars;
      var s = statFor(g.id);
      s.stars = stars;
      s.clears = clearsOf(g);
    });
    if (firstRun) st.totalStars += adopted;
    pruneDays();
    saveState();
  }

  function addStars(n, gameId) {
    if (!n) return;
    var hadCredit = stickerCredits();
    st.totalStars = Math.max(0, st.totalStars + n);
    if (gameId) dayBucket(gameId).stars += n;
    saveState();
    if (n > 0 && hadCredit === 0 && stickerCredits() > 0) {
      later(function () { toast('새 스티커를 열 수 있어요!', '첫 화면 스티커북에서 열어 봐'); sfx('sticker'); }, 900);
    }
  }

  function recordPlay(game) {
    var s = statFor(game.id);
    s.plays += 1;
    s.lastPlayed = Date.now();
    dayBucket(game.id).plays += 1;
    saveState();
  }

  /* --------------------------------------------------------------- the day */

  function areaPlays(area, daysBack) {
    daysBack = daysBack || 1;
    var total = 0;
    for (var i = 0; i < daysBack; i++) {
      var d = st.days[dateKey(addDays(new Date(), -i))];
      if (!d) continue;
      GAMES.forEach(function (g) {
        if (g.area !== area) return;
        var b = d[g.id];
        if (b) total += b.plays || 0;
      });
    }
    return total;
  }

  /* -------------------------------------------------------------- stickers */

  function ownedCount() { return Object.keys(st.stickers).length; }
  function creditsRaw() { return Math.floor(st.totalStars / STICKER_EVERY) - ownedCount(); }
  function stickerCredits() { return Math.max(0, Math.min(creditsRaw(), STICKERS.length - ownedCount())); }
  function nextSticker() {
    for (var i = 0; i < STICKERS.length; i++) if (!st.stickers[STICKERS[i].id]) return STICKERS[i];
    return null;
  }
  function unlockSticker() {
    if (stickerCredits() < 1) return null;
    var s = nextSticker();
    if (!s) return null;
    st.stickers[s.id] = todayKey();
    st.lastUnlocked = s.id;
    saveState();
    return s;
  }

  function resetAll() {
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
      keys.forEach(function (k) { if (k === KEY || (k && k.indexOf('kk') === 0)) localStorage.removeItem(k); });
    } catch (e) { /* ignore */ }
    st = defaultState();
    saveState();
  }

  /* ------------------------------------------------------------- weak items */

  // Items a child got wrong or needed a hint on, so a game can bring them back gently
  // and the parent dashboard can say what to practise. One flat map under the shared state:
  //   key   'listen|가'  (game id + the item's own key)
  //   score  goes up on a miss/hint, down on a clean answer; at 0 the item is gone again
  var WEAK_MAX = 90;

  function weakKey(o) {
    return (o.game || '') + '|' + (o.key !== undefined && o.key !== null ? o.key : o.label);
  }

  function weakAreaOf(o) {
    if (o.area) return o.area;
    var g = o.game && GAME_BY_ID[o.game];
    return g ? g.area : '';
  }

  function weakRecord(o) {
    if (!o || !o.game || (o.label === undefined && o.key === undefined)) return null;
    if (!st.weakItems || typeof st.weakItems !== 'object') st.weakItems = {};
    var k = weakKey(o), e = st.weakItems[k];
    if (!e || typeof e !== 'object') {
      e = st.weakItems[k] = {
        game: o.game, key: String(o.key !== undefined && o.key !== null ? o.key : o.label), label: '',
        area: '', score: 0, miss: 0, hit: 0, first: Date.now(), last: 0
      };
    }
    if (o.label) e.label = String(o.label);
    e.area = weakAreaOf(o);
    var w = typeof o.weight === 'number' && isFinite(o.weight) ? o.weight : 1;
    e.score = Math.round(Math.min(9, (Number(e.score) || 0) + w) * 10) / 10;
    e.miss = (Number(e.miss) || 0) + 1;
    e.last = Date.now();
    pruneWeak();
    saveState();
    return e;
  }

  // a clean answer chips away at the record: two clean answers clear one miss
  function weakResolve(o) {
    if (!o || !o.game) return null;
    var k = weakKey(o), e = st.weakItems && st.weakItems[k];
    if (!e) return null;
    e.hit = (Number(e.hit) || 0) + 1;
    e.score = Math.round(((Number(e.score) || 0) - 0.5) * 10) / 10;
    e.last = Date.now();
    if (e.score <= 0) delete st.weakItems[k];
    saveState();
    return e;
  }

  function weakList(gameId, minScore) {
    var out = [];
    if (!st || !st.weakItems) return out;
    var floor = typeof minScore === 'number' ? minScore : 0;
    for (var k in st.weakItems) {
      if (!Object.prototype.hasOwnProperty.call(st.weakItems, k)) continue;
      var e = st.weakItems[k];
      if (!e || typeof e !== 'object' || !e.label || !(e.game)) continue;
      if (gameId && e.game !== gameId) continue;
      if ((Number(e.score) || 0) < floor) continue;
      out.push({ game: e.game, key: e.key, label: e.label, area: e.area || weakAreaOf(e), score: Number(e.score) || 0, miss: Number(e.miss) || 0, last: e.last || 0 });
    }
    out.sort(function (a, b) { return b.score - a.score || b.last - a.last; });
    return out;
  }

  function pruneWeak() {
    var keys = Object.keys(st.weakItems || {});
    if (keys.length <= WEAK_MAX) return;
    keys.sort(function (a, b) {
      return ((Number(st.weakItems[a].score) || 0) - (Number(st.weakItems[b].score) || 0)) ||
             ((st.weakItems[b].last || 0) - (st.weakItems[a].last || 0));
    });
    while (keys.length > WEAK_MAX) delete st.weakItems[keys.shift()];
  }

  function weakClear() {
    st.weakItems = {};
    saveState();
  }

  /* ------------------------------------------------------------------ sound */

  var AC = null;
  function audio() {
    if (AC) return AC;
    var C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    try { AC = new C(); } catch (e) { AC = null; }
    return AC;
  }
  function tone(ctx, freq, start, dur, type, vol) {
    try {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(vol || 0.08, start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      o.connect(g); g.connect(ctx.destination);
      o.start(start); o.stop(start + dur + 0.03);
    } catch (e) { /* ignore */ }
  }
  function sfx(name, opt) {
    if (!st || !st.settings.sound) return;
    var ctx = audio();
    if (!ctx) return;
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(function () {});
    duck(700);                       // 효과음 위에서는 배경음악을 살짝 낮춘다
    var t = ctx.currentTime + 0.02;
    if (name === 'tap') {
      tone(ctx, 660, t, 0.07, 'sine', 0.05);
    } else if (name === 'chime') {
      tone(ctx, 784, t, 0.14, 'triangle', 0.06);
      tone(ctx, 1046.5, t + 0.09, 0.22, 'triangle', 0.05);
    } else if (name === 'fanfare') {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        tone(ctx, f, t + i * 0.1, 0.2, 'triangle', 0.06);
        tone(ctx, f / 2, t + i * 0.1, 0.2, 'sine', 0.03);
      });
    } else if (name === 'sticker') {
      [1046.5, 1318.5, 1567.98, 2093].forEach(function (f, i) {
        tone(ctx, f, t + i * 0.07, 0.26, 'sine', 0.055);
      });
    } else if (name === 'wrong') {
      tone(ctx, 320, t, 0.16, 'sine', 0.05);
      tone(ctx, 240, t + 0.1, 0.2, 'sine', 0.045);
    } else if (name === 'combo') {
      // each answer in a streak rings one step higher, like a little ladder of bells
      var ladder = [523.25, 587.33, 659.25, 698.46, 783.99, 880, 987.77, 1046.5, 1174.66, 1318.51];
      var step = Math.max(1, Math.min(ladder.length, Number(opt) || 1)) - 1;
      tone(ctx, ladder[step], t, 0.12, 'triangle', 0.055);
      tone(ctx, ladder[step] * 2, t + 0.06, 0.16, 'sine', 0.03);
    } else if (name === 'sparkle') {
      [1567.98, 2093, 2637].forEach(function (f, i) { tone(ctx, f, t + i * 0.05, 0.12, 'sine', 0.03); });
    }
  }
  function setSound(on) {
    st.settings.sound = !!on;
    saveState();
    if (on) sfx('chime');
  }

  /* ------------------------------------------------------------------ music */
  /* 배경음악: 파일도 네트워크도 없이 WebAudio로 바로 만드는 짧은 멜로디 루프.
     놀이 영역마다 멜로디·악기·빠르기가 다르고, 음성이나 효과음이 나면 잠깐 작아진다. */

  var MUSIC_KEY = 'kkokkok.music';
  var M = { on: true, ctx: null, master: null, timer: 0, track: '', step: 0, next: 0,
            running: false, duckUntil: 0, ducked: false, btn: null, btns: [] };

  // 16보짜리 짧은 멜로디들 (0 = 쉼표, 숫자는 MIDI 음)
  var TR = {
    // 첫 화면: 밝고 신나는 놀이터 마림바
    home:   { bpm: 128, wave: 'triangle', vol: .052, shine: .018, hat: true,
              lead: [72, 76, 79, 76, 81, 79, 76, 74, 72, 76, 79, 81, 79, 76, 74, 72],
              bass: [48, 0, 0, 0, 55, 0, 0, 0, 53, 0, 0, 0, 55, 0, 0, 0] },
    // 한글: 맑고 통통 튀는 실로폰/피아노
    hangul: { bpm: 120, wave: 'triangle', vol: .05, shine: .02, hat: false,
              lead: [81, 84, 81, 77, 79, 81, 84, 81, 77, 79, 81, 79, 77, 0, 84, 0],
              bass: [53, 0, 0, 0, 48, 0, 0, 0, 53, 0, 0, 0, 55, 0, 0, 0] },
    // 숫자·셈: 리드미컬한 8비트 장난감 행진
    number: { bpm: 144, wave: 'square', vol: .03, shine: .012, hat: true,
              lead: [72, 72, 67, 72, 74, 74, 69, 74, 76, 76, 71, 76, 74, 72, 0, 0],
              bass: [48, 48, 43, 43, 50, 50, 45, 45, 52, 52, 47, 47, 50, 50, 48, 48] },
    // 기억·집중: 부드럽고 몽글몽글한 긴 음
    memory: { bpm: 76, wave: 'sine', vol: .048, shine: .014, hat: false, legato: 3.2,
              lead: [72, 0, 76, 0, 79, 0, 74, 0, 72, 0, 77, 0, 76, 0, 0, 0],
              bass: [48, 0, 0, 0, 45, 0, 0, 0, 41, 0, 0, 0, 43, 0, 0, 0] },
    // 모양·공간: 경쾌한 퍼즐/블록
    space:  { bpm: 116, wave: 'triangle', vol: .048, shine: .018, hat: true,
              lead: [76, 79, 76, 72, 74, 76, 79, 76, 72, 74, 76, 79, 76, 72, 0, 0],
              bass: [52, 0, 0, 0, 59, 0, 0, 0, 48, 0, 0, 0, 55, 0, 0, 0] },
    // 생각하기: 호기심 넘치는 탐험
    think:  { bpm: 108, wave: 'triangle', vol: .048, shine: .016, hat: false,
              lead: [69, 72, 74, 76, 77, 76, 74, 72, 69, 71, 72, 74, 76, 0, 74, 0],
              bass: [45, 0, 0, 0, 52, 0, 0, 0, 47, 0, 0, 0, 50, 0, 0, 0] },
    // 그리기·생활: 포근하고 아기자기한
    art:    { bpm: 92, wave: 'sine', vol: .05, shine: .016, hat: false, legato: 2,
              lead: [72, 76, 79, 76, 74, 77, 81, 77, 72, 76, 79, 84, 76, 0, 0, 0],
              bass: [48, 0, 0, 0, 50, 0, 0, 0, 53, 0, 0, 0, 48, 0, 0, 0] }
  };

  function nf(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function musicPref() { try { var v = localStorage.getItem(MUSIC_KEY); return v === null ? true : v === '1'; } catch (e) { return true; } }
  function musicSave(on) { try { localStorage.setItem(MUSIC_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ } }

  function musicCtx() {
    if (M.ctx) return M.ctx;
    var C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    try { M.ctx = new C(); } catch (e) { M.ctx = null; return null; }
    try {
      M.master = M.ctx.createGain();
      M.master.gain.value = 0.0001;
      M.master.connect(M.ctx.destination);
    } catch (e) { M.master = null; return null; }
    return M.ctx;
  }
  function note(freq, at, dur, type, vol) {
    if (!M.ctx || !M.master) return;
    try {
      var o = M.ctx.createOscillator(), g = M.ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, at);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(Math.max(0.001, vol), at + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.08, dur));
      o.connect(g); g.connect(M.master);
      o.start(at); o.stop(at + Math.max(0.08, dur) + 0.03);
    } catch (e) { /* ignore */ }
  }
  function musicSchedule() {
    if (!M.running || !M.ctx || !M.on) return;
    var tr = TR[M.track];
    if (!tr) return;
    var now = M.ctx.currentTime, stepDur = 60 / tr.bpm / 2;
    if (!M.next) M.next = now + 0.12;
    while (M.next < now + 0.32) {
      var i = M.step % tr.lead.length, ln = tr.lead[i], bn = tr.bass[i % tr.bass.length];
      var dur = stepDur * (tr.legato || 0.92);
      if (ln) {
        note(nf(ln), M.next, dur, tr.wave, tr.vol);
        if (tr.shine) note(nf(ln + 12), M.next, dur * 0.62, 'sine', tr.shine);
      }
      if (bn) note(nf(bn), M.next, stepDur * 2.6, 'sine', 0.04);
      if (tr.hat && (i % 2)) note(1760, M.next, 0.045, 'square', 0.007);
      M.step++; M.next += stepDur;
    }
    var ducked = now < M.duckUntil;
    if (ducked !== M.ducked) {
      M.ducked = ducked;
      try { M.master.gain.setTargetAtTime(ducked ? 0.3 : 1, now, 0.1); } catch (e) { /* ignore */ }
    }
  }
  function musicStart(track) {
    if (track) M.track = track;
    if (!M.on || !M.track) return;
    var ctx = musicCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended' && ctx.resume) { try { ctx.resume().catch(function () {}); } catch (e) { /* ignore */ } }
    if (M.running) return;
    M.running = true; M.next = 0; M.step = 0; M.ducked = false;
    try {
      var t = ctx.currentTime;
      M.master.gain.cancelScheduledValues(t);
      M.master.gain.setValueAtTime(0.0001, t);
      M.master.gain.setTargetAtTime(1, t, 0.45);
    } catch (e) { /* ignore */ }
    M.timer = setInterval(musicSchedule, 100);
    musicSchedule();
  }
  function musicStop() {
    if (!M.running) return;
    M.running = false;
    if (M.timer) { clearInterval(M.timer); M.timer = 0; }
    if (M.ctx && M.master) {
      try { var t = M.ctx.currentTime; M.master.gain.cancelScheduledValues(t); M.master.gain.setTargetAtTime(0.0001, t, 0.12); } catch (e) { /* ignore */ }
    }
  }
  // 음성·효과음이 나는 동안 배경음악을 살짝 낮춘다
  function duck(ms) {
    if (!M.running || !M.ctx) return;
    var until = M.ctx.currentTime + Math.max(0.25, (Number(ms) || 800) / 1000);
    if (until > M.duckUntil) M.duckUntil = until;
  }
  // 게임들이 직접 트는 녹음 목소리(오디오 버퍼)도 알아서 감지해 낮춘다
  function watchClipVoices() {
    var C = window.AudioContext;
    if (!C || !C.prototype || C.prototype.__kkClipDuck || !C.prototype.createBufferSource) return;
    var orig = C.prototype.createBufferSource;
    C.prototype.__kkClipDuck = true;
    C.prototype.createBufferSource = function () {
      var src = orig.apply(this, arguments);
      try {
        var start = src.start;
        src.start = function () {
          var d = 0;
          try { d = src.buffer ? src.buffer.duration : 0; } catch (e) { /* ignore */ }
          if (d > 0.35) duck(200 + d * 1000);
          return start.apply(this, arguments);
        };
      } catch (e) { /* ignore */ }
      return src;
    };
  }
  function trackForPage() {
    if (document.body && document.body.getAttribute('data-kk-page') === 'home') return 'home';
    var g = detectGame();
    return g && TR[g.area] ? g.area : '';
  }
  function paintMusic() {
    (M.btns || []).forEach(function (b) {
      b.textContent = M.on ? '🔊 음악' : '🔇 끄기';
      b.setAttribute('aria-pressed', M.on ? 'true' : 'false');
      b.title = M.on ? '배경음악 끄기' : '배경음악 켜기';
    });
  }
  function setMusic(on) {
    M.on = !!on;
    musicSave(M.on);
    if (M.on) musicStart(M.track || trackForPage());
    else musicStop();
    paintMusic();
  }
  function musicToggleBtn(extraClass) {
    var b = h('button', {
      type: 'button', class: 'kk-music' + (extraClass ? ' ' + extraClass : ''),
      'aria-label': '배경음악 켜기/끄기'
    });
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      setMusic(!M.on);
      sfx('tap');
    });
    M.btns.push(b);
    return b;
  }
  function mountMusic(forHome) {
    M.on = musicPref();
    M.btns = [];
    var track = trackForPage();
    if (!track) return;                 // 자기 노래가 따로 있는 화면(포켓몬 스티커북)은 그대로 둔다
    M.track = track;
    var host = forHome ? qs('.kk-top .kk-stats') : qs('header.bar .tools');
    var b = musicToggleBtn(forHome ? 'kk-pill kk-pill--action' : '');
    if (host) host.appendChild(b);
    else { b.classList.add('kk-music--float'); document.body.appendChild(b); }
    paintMusic();
    // 게임의 시작(지도) 화면이 헤더를 덮으면, 헤더 단추가 가려졌는지 확인해 화면 구석에 같은 단추를 띄운다
    var floatBtn = null, mb = M.btns;
    function checkHeader() {
      if (!host || !b.isConnected) return;
      var r = b.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      var covered = !top || !(top === b || b.contains(top));
      if (covered && !floatBtn) {
        floatBtn = musicToggleBtn('kk-music--float');
        document.body.appendChild(floatBtn);
        paintMusic();
      } else if (!covered && floatBtn) {
        var gone = floatBtn; floatBtn = null;
        gone.remove();
        M.btns = M.btns.filter(function (x) { return x !== gone; });
      }
    }
    if (host) {
      setInterval(checkHeader, 900);
      later(checkHeader, 400);
    }

    function kick() { if (M.on) musicStart(track); }
    // 모바일 정책상 첫 터치 전에는 막힐 수 있으니, 첫 터치·키 입력에서 바로 시작
    document.addEventListener('pointerdown', kick, { passive: true });
    document.addEventListener('touchstart', kick, { passive: true });
    document.addEventListener('keydown', kick);
    window.addEventListener('pageshow', kick);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') musicStop();
      else kick();
    });
    watchClipVoices();
    musicStart(track);
  }

  /* --------------------------------------------------------------- mascots */

  var toastTimer = 0, toastEl = null;
  function toast(text, sub) {
    if (!toastEl) {
      toastEl = h('div', { class: 'kk-toast', role: 'status', 'aria-live': 'polite' }, [
        h('span', { class: 'kk-toast__mascot', html: MASCOT }),
        h('span', { class: 'kk-toast__text' })
      ]);
      document.body.appendChild(toastEl);
    }
    var box = qs('.kk-toast__text', toastEl);
    box.textContent = text || '';
    if (sub) box.appendChild(h('span', { class: 'kk-toast__sub', text: sub }));
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { if (toastEl) toastEl.classList.remove('is-on'); }, sub ? 3600 : 2800);
  }

  function confetti(n) {
    var colors = ['#FFC23C', '#FF8A3D', '#4A9BE0', '#2FB57C', '#E0497A', '#8A6FE0'];
    for (var i = 0; i < (n || 18); i++) {
      (function (i) {
        var piece = h('i', {
          class: 'kk-confetti',
          style: {
            'background': colors[i % colors.length],
            '--dx': (Math.random() * 260 - 130).toFixed(0) + 'px',
            '--dy': (Math.random() * -180 - 40).toFixed(0) + 'px',
            '--rot': (Math.random() * 720 - 360).toFixed(0) + 'deg',
            'width': (6 + Math.random() * 8).toFixed(0) + 'px',
            'height': (8 + Math.random() * 8).toFixed(0) + 'px',
            'animation-delay': (Math.random() * 0.15).toFixed(2) + 's'
          }
        });
        document.body.appendChild(piece);
        setTimeout(function () { piece.remove(); }, 1500);
      })(i);
    }
  }

  function later(fn, ms) { setTimeout(fn, ms); }

  /* ------------------------------------------------------------- effects */
  /* 놀이 영역마다 결이 다른 파티클.
   *   KkokkokShell.fx.burst(area, {el|x,y, label, count})   정답 순간의 작은 터짐
   *   KkokkokShell.fx.finale(area, {emblem, label})          판을 깰 때의 큰 피날레
   * 게임의 공용 훅(shared/game-polish.js)과 이 파일의 완료 감지(onClear)가 함께 쓴다.
   * 캔버스 위에 그리지 않고 화면 위에 얇은 층을 하나 얹어 DOM 파티클로 터뜨린다. */

  var FX = {
    // 한글: 무지개 꽃잎·별가루 + 글자 팝 글로우
    hangul: { glyphs: ['🌸', '🌺', '💮', '✿', '★', '✨', '🌈'], colors: ['#FF4F97', '#FF7AB0', '#FF9F1C', '#1F8FE0', '#7B5CE0', '#2FA95F'], ring: '#FF4F97', flash: 'rainbow', word: true },
    // 숫자·셈: 황금 별·동전 분수 + 로켓 스파크
    number: { glyphs: ['⭐', '🌟', '🪙', '✨', '💫', '🚀'], colors: ['#FFB000', '#F59300', '#FF8A1F', '#FFD23C', '#E5533D', '#C98600'], ring: '#FFB000', flash: 'gold', word: true },
    // 기억·집중: 네온 마법 링 + 다이아몬드 파티클
    memory: { glyphs: ['💎', '✦', '✧', '◈', '🔮'], colors: ['#9B6FE0', '#6F45D6', '#1FC9C9', '#5FA8FF', '#C77BFF'], ring: '#8A56E0', flash: 'neon', word: false },
    // 모양·공간: 다채로운 도형 컨페티 + 무지개 테두리
    space: { glyphs: ['▲', '●', '■', '★', '◆', '🔺', '🔷', '🟡'], colors: ['#E5533D', '#2FB57C', '#3D8FD6', '#FFB42B', '#8A6FE0', '#FF6F91'], ring: '#3D8FD6', flash: 'rainbow', word: false },
    // 생각하기: 전구·번개 스파크 + 황금 왕관 빛
    think: { glyphs: ['💡', '⚡', '✨', '👑', '🌟'], colors: ['#FF9A3C', '#FFC23C', '#FFE066', '#FFF3B0', '#FFB000'], ring: '#FF9A3C', flash: 'gold', word: false },
    // 그리기·생활: 물감 방울 스플래시 + 하트·별 폭죽
    art: { glyphs: ['💧', '🎨', '❤️', '⭐', '🌸', '💛'], colors: ['#E0497A', '#FF4F80', '#FF9A1F', '#3FBF50', '#1F8FE0', '#8A56E0'], ring: '#E0497A', flash: 'rainbow', word: false },
    // 첫 화면(스티커·별 축하): 놀이터 전체의 무지개
    home: { glyphs: ['🌈', '⭐', '🎈', '✨', '🌟', '🎉'], colors: ['#FFC23C', '#FF8A3D', '#4A9BE0', '#2FB57C', '#E0497A', '#8A6FE0'], ring: '#FF8A3D', flash: 'rainbow', word: true }
  };
  var FX_MAX = 150;                 // 한 번에 화면에 띄우는 파티클 상한
  var fxLayer = null, fxAlive = 0;

  function fxRoot() {
    if (fxLayer && fxLayer.isConnected) return fxLayer;
    fxLayer = h('div', { class: 'kk-fx', 'aria-hidden': 'true' });
    document.body.appendChild(fxLayer);
    return fxLayer;
  }
  function fxTheme(area) { return FX[area] || FX.home; }
  function fxMotion() {
    try { return !window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return true; }
  }
  function fxAnchor(o) {
    var x = window.innerWidth / 2, y = window.innerHeight * 0.44;
    if (o && typeof o.x === 'number' && typeof o.y === 'number') return { x: o.x, y: o.y };
    if (o && o.el && o.el.getBoundingClientRect) {
      var r = o.el.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return { x: x, y: y };
  }
  function fxSpawn(box, cfg) {
    if (fxAlive >= FX_MAX) return;
    var p = document.createElement('i');
    p.className = 'kk-fx__p' + (cfg.fall ? ' kk-fx__p--fall' : '');
    p.textContent = cfg.glyph;
    p.style.left = cfg.x + 'px';
    p.style.top = cfg.y + 'px';
    p.style.color = cfg.color || '#FFC23C';
    p.style.fontSize = cfg.size + 'px';
    p.style.setProperty('--dx', cfg.dx.toFixed(1) + 'px');
    p.style.setProperty('--dy', cfg.dy.toFixed(1) + 'px');
    p.style.setProperty('--rot', cfg.rot.toFixed(0) + 'deg');
    p.style.setProperty('--sc', cfg.sc.toFixed(2));
    p.style.animationDelay = cfg.delay + 'ms';
    p.style.animationDuration = cfg.dur + 'ms';
    box.appendChild(p);
    fxAlive++;
    setTimeout(function () { p.remove(); if (fxAlive > 0) fxAlive--; }, cfg.delay + cfg.dur + 140);
  }
  function fxRing(x, y, color, size) {
    if (!fxMotion()) return;
    var box = fxRoot(), base = size || 28;
    [0, 150].forEach(function (delay, i) {
      var r = document.createElement('i');
      r.className = 'kk-fx__ring';
      r.style.left = x + 'px'; r.style.top = y + 'px';
      r.style.width = (base - i * 6) + 'px'; r.style.height = (base - i * 6) + 'px';
      r.style.color = color || '#FFC23C';
      r.style.animationDelay = delay + 'ms';
      box.appendChild(r);
      setTimeout(function () { r.remove(); }, 1000 + delay);
    });
  }
  function fxWord(text, x, y, color) {
    if (!fxMotion() || !text) return;
    var box = fxRoot(), w = document.createElement('b');
    w.className = 'kk-fx__word';
    w.textContent = text;
    w.style.left = x + 'px'; w.style.top = y + 'px';
    w.style.color = color || '#FF8A3D';
    box.appendChild(w);
    setTimeout(function () { w.remove(); }, 1100);
  }
  function fxEmblem(glyph, x, y) {
    if (!fxMotion() || !glyph) return;
    var box = fxRoot(), e = document.createElement('b');
    e.className = 'kk-fx__emblem';
    e.textContent = glyph;
    e.style.left = x + 'px'; e.style.top = y + 'px';
    box.appendChild(e);
    setTimeout(function () { e.remove(); }, 1500);
  }
  function fxFlash(kind) {
    if (!fxMotion()) return;
    var box = fxRoot(), f = document.createElement('i');
    f.className = 'kk-fx__flash kk-fx__flash--' + (kind || 'gold');
    box.appendChild(f);
    setTimeout(function () { f.remove(); }, 760);
  }

  function fxBurst(area, o) {
    o = o || {};
    if (!fxMotion() || !document.body) return;
    var t = fxTheme(area), pt = fxAnchor(o), n = Math.max(6, Math.min(40, o.count || 12));
    var extra = o.extra || [];
    var box = fxRoot();
    for (var i = 0; i < n; i++) {
      var ang = (i / n) * Math.PI * 2 + Math.random() * 0.55;
      var rad = 44 + Math.random() * 58;
      fxSpawn(box, {
        x: pt.x, y: pt.y,
        glyph: (extra.length && i % 3 === 0) ? extra[i % extra.length] : t.glyphs[i % t.glyphs.length],
        color: t.colors[i % t.colors.length],
        size: 17 + Math.random() * 14,
        dx: Math.cos(ang) * rad, dy: Math.sin(ang) * rad - 16,
        rot: Math.random() * 300 - 150, sc: 0.85 + Math.random() * 0.8,
        delay: Math.round(Math.random() * 70), dur: 820
      });
    }
    if (o.emblem) {
      fxSpawn(box, {
        x: pt.x, y: pt.y - 6, glyph: o.emblem, color: t.ring,
        size: 26 + Math.random() * 8, dx: 0, dy: -34,
        rot: Math.random() * 50 - 25, sc: 1.5, delay: 20, dur: 760
      });
    }
    if (o.ring !== false) fxRing(pt.x, pt.y, t.ring, 24);
    if (t.word && o.label) fxWord(String(o.label).slice(0, 4), pt.x, pt.y - 10, t.ring);
  }

  function fxFinale(area, o) {
    o = o || {};
    if (!fxMotion() || !document.body) return;
    var t = fxTheme(area), box = fxRoot();
    var W = window.innerWidth, H = window.innerHeight;
    var cx = W / 2, cy = H * 0.4;
    // 1) 위에서 쏟아지는 세 물결
    [0, 220, 440].forEach(function (delay, w) {
      for (var i = 0; i < 16; i++) {
        fxSpawn(box, {
          x: 30 + Math.random() * Math.max(40, W - 60), y: -24,
          glyph: t.glyphs[(i + w) % t.glyphs.length],
          color: t.colors[(i + w) % t.colors.length],
          size: 14 + Math.random() * 15,
          dx: Math.random() * 120 - 60, dy: H * (0.62 + Math.random() * 0.34),
          rot: Math.random() * 720 - 360, sc: 0.8 + Math.random() * 0.7,
          delay: delay + Math.round(Math.random() * 140), dur: 1450, fall: true
        });
      }
    });
    // 2) 가운데 폭발 + 고리 + 게임 그림
    var extra = o.extra || [];
    for (var i = 0; i < 20; i++) {
      var ang = (i / 20) * Math.PI * 2 + Math.random() * 0.4;
      var rad = 70 + Math.random() * 150;
      fxSpawn(box, {
        x: cx, y: cy,
        glyph: (extra.length && i % 3 === 0) ? extra[i % extra.length] : t.glyphs[i % t.glyphs.length],
        color: t.colors[i % t.colors.length],
        size: 15 + Math.random() * 14,
        dx: Math.cos(ang) * rad, dy: Math.sin(ang) * rad * 0.72,
        rot: Math.random() * 400 - 200, sc: 1 + Math.random() * 0.8,
        delay: 60 + Math.round(Math.random() * 120), dur: 1000
      });
    }
    fxRing(cx, cy, t.ring, 46);
    fxEmblem(o.emblem || t.glyphs[0], cx, cy);
    if (o.label) fxWord(String(o.label).slice(0, 6), cx, cy + 54, t.ring);
    fxFlash(t.flash);
  }

  /* --------------------------------------------------------- storage bridge */

  var nativeSet = null;
  function installStorageHook() {
    try {
      var cur = Storage.prototype.setItem;
      if (!cur || cur.__kkShell) return;
      nativeSet = cur;
      var patched = function (key, value) {
        var out = nativeSet.apply(this, arguments);
        if (st && typeof key === 'string') {
          try { onGameWrite(key, value); } catch (e) { /* never break a game because of us */ }
        }
        return out;
      };
      patched.__kkShell = true;
      Storage.prototype.setItem = patched;
    } catch (e) { /* ignore */ }
  }

  function onGameWrite(key, value) {
    var m = /^(kk[a-z]+)\.(.+)$/.exec(key);
    if (!m) return;
    var game = GAME_BY_PREFIX[m[1]];
    if (!game) return;
    var rest = m[2];
    if (rest === 'stars') return onStarsWrite(game, value);
    if (rest === 'solved' || rest.indexOf('solved.') === 0) return onClearWrite(game, key, value);
    if (game.id === 'maze' && rest === 'hist') return onClearWrite(game, key, value);
  }

  function onClearWrite(game, key, raw) {
    var n = countSolved(game, raw);
    var prev = clearSeen[key] || 0;
    clearSeen[key] = n;
    statFor(game.id).clears = clearsOf(game);   // a game reset drops the count back too
    saveState();
    if (n > prev) onClear(game);
  }

  function onStarsWrite(game, raw) {
    var n = Number(raw);
    if (!isFinite(n) || n < 0) return;
    n = Math.floor(n);
    var prev = Number(st.mirror[game.id]);
    if (!isFinite(prev)) prev = n;
    if (n > prev) {
      var gained = n - prev;
      var before = st.totalStars;
      st.totalStars += gained;
      dayBucket(game.id).stars += gained;
      st.mirror[game.id] = n;
      statFor(game.id).stars = n;
      saveState();
      if (gained > 0) {
        if (Math.floor(before / 10) !== Math.floor(st.totalStars / 10)) milestone();
        else sfx('chime');
      }
    } else if (n < prev) {
      // the game was reset from its own menu: follow it down, keep the lifetime total
      st.mirror[game.id] = n;
      statFor(game.id).stars = n;
      saveState();
    }
  }

  function milestone() {
    sfx('fanfare');
    fxBurst('home', { count: 20, ring: true });
    toast('별 ' + st.totalStars + '개를 모았어!', '정말 대단해');
  }

  function onClear(game) {
    var s = statFor(game.id);
    s.clears = clearsOf(game);
    dayBucket(game.id).clears += 1;
    saveState();
    sfx('fanfare');
    // 판을 깬 순간의 큰 피날레. 공용 훅을 쓰는 게임은 제 게임 안에서 같은 순간에 터뜨리므로
    // (game-polish의 round) 여기서는 겹치지 않게 건너뛰고, 훅이 없는 화면만 여기서 축하한다.
    if (!window.KkokkokPolish) fxFinale(game.area, { emblem: game.glyph });
    later(function () { toast('한 판 깼어!', '모두 별 ' + st.totalStars + '개'); }, 120);
  }

  /* ------------------------------------------------------------- game chrome */

  function detectGame() {
    var segs = location.pathname.split('/').filter(Boolean);
    var gi = segs.indexOf('games');
    var id = null;
    if (gi >= 0) id = segs[gi + 1];
    if (!id) {
      for (var i = segs.length - 1; i >= 0; i--) {
        if (GAME_BY_ID[segs[i]]) { id = segs[i]; break; }
      }
    }
    return id ? GAME_BY_ID[id] : null;
  }

  function mountGameChrome(game) {
    if (!game) return;
    // opening the page alone is not "playing": wait for the first real touch
    var started = false;
    function start() {
      if (started) return;
      started = true;
      recordPlay(game);
    }
    document.addEventListener('pointerdown', start, { once: true });
    document.addEventListener('keydown', start, { once: true });
    if (st.totalStars > 0) {
      // a soft reminder only when there is something for him to collect
      later(function () { if (stickerCredits() > 0) toast('스티커를 열 수 있어요!', '첫 화면 스티커북에서'); }, 1400);
    }
    var inGame = h('button', {
      type: 'button', class: 'kk-sound',
      'aria-label': '효과음 켜기/끄기',
      title: '효과음',
      onclick: function () {
        setSound(!st.settings.sound);
        inGame.textContent = st.settings.sound ? '🔊' : '🔇';
        inGame.setAttribute('aria-pressed', st.settings.sound ? 'true' : 'false');
      }
    }, st.settings.sound ? '🔊' : '🔇');
    inGame.setAttribute('aria-pressed', st.settings.sound ? 'true' : 'false');
    document.body.appendChild(inGame);
    mountMusic(false);
  }

  /* --------------------------------------------------------------- home page */

  var openSheets = [];
  var gate = { a: 0, b: 0, tries: 0, lockedUntil: 0, unlockedAt: 0 };

  function openSheet(el) {
    if (!el || !el.hidden) return;
    el.hidden = false;
    openSheets.push(el);
    document.documentElement.style.overflow = 'hidden';
    var focus = qs('.kk-close', el) || qs('button', el);
    if (focus) later(function () { try { focus.focus(); } catch (e) {} }, 30);
  }
  function closeSheet(el) {
    if (!el) return;
    el.hidden = true;
    openSheets = openSheets.filter(function (x) { return x !== el; });
    if (!openSheets.length) document.documentElement.style.overflow = '';
  }
  function anySheetOpen() { return openSheets.length > 0; }

  function gameHref(game) {
    return game.href;
  }

  function starsLabel(n) { return '⭐ ' + n; }

  function renderHome() {
    var credits = stickerCredits();

    $('kkStars').textContent = st.totalStars;
    var badge = $('kkStickerBadge');
    if (badge) {
      badge.hidden = credits < 1;
      badge.textContent = credits > 0 ? String(credits) : '';
    }
    var greeting = $('kkGreeting');
    if (greeting) {
      greeting.textContent = st.totalStars >= 10 ? '예준아, 오늘도 놀자!' : '예준아, 뭐 하고 놀까?';
    }
    renderResume();
    renderGroups();
  }

  function renderResume() {
    var box = $('kkResume');
    if (!box) return;
    var last = null;
    GAMES.forEach(function (g) {
      var s = st.stats[g.id];
      if (s && s.lastPlayed && (!last || s.lastPlayed > st.stats[last.id].lastPlayed)) last = g;
    });
    if (!last) { box.hidden = true; return; }
    box.hidden = false;
    box.href = gameHref(last);
    $('kkResumeName').textContent = last.name;
    if (!box.__kkGateBound) {
      box.__kkGateBound = true;
      box.addEventListener('click', function (e) {
        var g = box.__kkGame;
        if (g && isLocked(g)) { e.preventDefault(); openLockGate(g); }
      });
    }
    box.__kkGame = last;
  }

  /* The whole shelf, every area open at once: one round pastel bubble per area with its
     games inside, so a five-year-old sees all of them and just taps the one he wants.
     No tabs and nothing to switch before playing. */
  function renderGroups() {
    var host = $('kkGroups');
    if (!host) return;
    host.replaceChildren();
    AREA_ORDER.forEach(function (a) {
      var area = AREAS[a];
      var list = GAMES.filter(function (g) { return g.area === a; });
      if (!list.length) return;
      // 쉬운 놀이부터, 잠근 놀이는 맨 뒤로
      list.sort(function (x, y) {
        var lx = isLocked(x) ? 1 : 0, ly = isLocked(y) ? 1 : 0;
        if (lx !== ly) return lx - ly;
        return gameRank(x) - gameRank(y);
      });
      host.appendChild(h('section', {
        class: 'kk-group', 'data-area': a, 'aria-labelledby': 'kkGroup-' + a,
        style: { '--c': area.color, '--tint': area.tint }
      }, [
        h('h3', { class: 'kk-group__head', id: 'kkGroup-' + a }, [
          h('span', { class: 'kk-group__emoji', 'aria-hidden': 'true', text: area.emoji }),
          h('span', { class: 'kk-group__name', text: area.name }),
          h('span', { class: 'kk-group__n', text: list.length + '가지' })
        ]),
        h('div', { class: 'kk-group__grid' }, list.map(gameCard))
      ]));
    });
    var sub = $('kkExploreSub');
    if (sub) sub.textContent = GAMES.length + '가지 놀이 · 골라서 놀아요';
  }

  function gameCard(g) {
    var stars = starsOf(g);
    var locked = isLocked(g);
    var glyph = h('span', { class: 'kk-game__glyph', style: { '--tile': g.tile } });
    if (g.img) glyph.appendChild(h('img', { src: g.img, alt: '' }));
    else glyph.textContent = g.glyph;
    if (locked) glyph.appendChild(h('span', { class: 'kk-game__lock', 'aria-hidden': 'true', text: '🔒' }));
    var card = h('a', {
      class: 'kk-game' + (locked ? ' kk-game--locked' : ''), href: gameHref(g),
      'aria-label': g.name + (locked ? ', 잠긴 놀이, 부모님 확인 필요' : (stars > 0 ? ', 별 ' + stars + '개' : ''))
    }, [glyph, h('span', { class: 'kk-game__name', text: g.name })]);
    if (locked) {
      card.appendChild(h('span', { class: 'kk-game__locktag', 'aria-hidden': 'true', text: '곱하기로 열기' }));
      card.addEventListener('click', function (e) {
        e.preventDefault();
        openLockGate(g);
      });
    } else if (stars > 0) {
      card.appendChild(h('span', { class: 'kk-game__stars', 'aria-hidden': 'true', text: '⭐' + stars }));
    }
    return card;
  }

  /* 홈에서 잠긴 놀이를 누를 때: 3~9단 곱하기를 풀면 그 놀이가 열리고 바로 들어간다 */
  var gateEl = null, gateGame = null, gateAnswer = 0, gateEntry = null;
  function buildLockGate() {
    if (gateEl) return gateEl;
    gateEntry = h('input', {
      class: 'kk-gate__input', type: 'number', inputmode: 'numeric', pattern: '[0-9]*',
      placeholder: '정답', autocomplete: 'off', 'aria-label': '곱하기 정답'
    });
    var q = h('div', { class: 'kk-gate__q', id: 'kkGateQ' });
    var why = h('p', { class: 'kk-gate__why', id: 'kkGateWhy' });
    var err = h('div', { class: 'kk-gate__err', id: 'kkGateErr', role: 'status' });
    var cancel = h('button', { type: 'button', class: 'kk-gate__btn kk-gate__btn--cancel', text: '취소' });
    var ok = h('button', { type: 'button', class: 'kk-gate__btn kk-gate__btn--ok', text: '확인' });
    gateEl = h('div', { class: 'kk-gate', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'kkGateTitle' }, [
      h('div', { class: 'kk-gate__box' }, [
        h('h3', { class: 'kk-gate__title', id: 'kkGateTitle', text: '🔒 엄마·아빠 확인' }),
        why, q, gateEntry, err,
        h('div', { class: 'kk-gate__row' }, [cancel, ok])
      ])
    ]);
    cancel.addEventListener('click', closeLockGate);
    ok.addEventListener('click', submitGate);
    gateEntry.addEventListener('keydown', function (e) { if (e.key === 'Enter') submitLockGate(); });
    document.body.appendChild(gateEl);
    return gateEl;
  }
  function newLockQuestion() {
    var a = 3 + Math.floor(Math.random() * 7);
    var b = 3 + Math.floor(Math.random() * 7);
    gateAnswer = a * b;
    var q = $('kkGateQ');
    if (q) q.textContent = a + ' × ' + b + ' = ?';
  }
  function openLockGate(g) {
    buildLockGate();
    gateGame = g;
    newLockQuestion();
    var why = $('kkGateWhy'), err = $('kkGateErr');
    if (why) why.textContent = '「' + g.name + '」은(는) 조금 어려운 놀이예요. ' + (LOCK_WHY[g.id] || '') + ' 곱하기를 풀면 열려요.';
    if (err) err.textContent = '';
    gateEntry.value = '';
    gateEl.hidden = false;
    later(function () { try { gateEntry.focus(); } catch (e) { /* ignore */ } }, 60);
  }
  var gateTries = 0;
  function closeLockGate() {
    if (!gateEl) return;
    gateEl.hidden = true;
    gateGame = null;
    gateTries = 0;
  }
  function submitLockGate() {
    if (!gateGame) return;
    var v = Number(String(gateEntry.value || '').replace(/[^0-9]/g, ''));
    var err = $('kkGateErr');
    if (v === gateAnswer) {
      var g = gateGame;
      unlockGame(g.id);
      gateEntry.value = '';
      closeLockGate();
      sfx('fanfare');
      toast('「' + g.name + '」 놀이를 열었어요!', '부모님 확인 완료');
      renderHome();
      later(function () { location.href = gameHref(g); }, 420);
      return;
    }
    gateTries += 1;
    if (err) err.textContent = v ? '음… 다시 해 볼까요?' : '정답을 적어 주세요.';
    gateEntry.value = '';
    try { gateEntry.focus(); } catch (e) { /* ignore */ }
    if (gateTries >= 3) { gateTries = 0; newLockQuestion(); if (err) err.textContent = '새 문제로 다시 풀어 봐요.'; }
  }

  /* ------------------------------------------------------------- sticker UI */

  function renderStickers() {
    var owned = ownedCount(), credits = stickerCredits();
    $('kkStickerSub').textContent = owned + ' / ' + STICKERS.length + ' 장 · 별 3개마다 한 장';
    $('kkStickerStars').textContent = st.totalStars;
    var nextEl = $('kkStickerNext'), fill = $('kkStickerFill');
    if (credits > 0) {
      nextEl.textContent = credits + '장 열 수 있어요!';
      if (fill) fill.style.width = '100%';
    } else if (owned >= STICKERS.length) {
      nextEl.textContent = '모두 모았어요!';
      if (fill) fill.style.width = '100%';
    } else {
      var into = st.totalStars % STICKER_EVERY;
      nextEl.textContent = '다음 스티커까지 ' + (STICKER_EVERY - into) + '개 별';
      if (fill) fill.style.width = Math.round(into / STICKER_EVERY * 100) + '%';
    }
    var btn = $('kkUnlockBtn');
    if (btn) {
      btn.disabled = credits < 1;
      btn.textContent = owned >= STICKERS.length ? '스티커를 다 모았어요 🏆' : (credits > 0 ? '새 스티커 열기 🎁' : '별을 모으면 열 수 있어요');
    }

    var host = $('kkStickerCats');
    if (!host) return;
    host.replaceChildren();
    CATS.forEach(function (cat) {
      var items = STICKERS.filter(function (s) { return s.cat === cat.id; });
      var got = items.filter(function (s) { return st.stickers[s.id]; }).length;
      host.appendChild(h('p', { class: 'kk-stk-cat' }, [
        document.createTextNode(cat.emoji + ' ' + cat.name + ' '),
        h('span', { text: got + '/' + items.length, style: { color: '#B9AE9B', 'font-size': '.85em' } })
      ]));
      var grid = h('div', { class: 'kk-stk-grid' });
      items.forEach(function (s) {
        var unlocked = !!st.stickers[s.id];
        var cell = h('div', {
          class: 'kk-stk' + (unlocked ? '' : ' kk-stk--locked') + (st.lastUnlocked === s.id ? ' kk-stk--new' : ''),
          'aria-label': unlocked ? s.name : '아직 못 연 스티커'
        }, [
          h('span', { class: 'kk-stk__emoji', text: unlocked ? s.emoji : '❔' }),
          h('span', { class: 'kk-stk__name', text: unlocked ? s.name : '???' })
        ]);
        grid.appendChild(cell);
      });
      host.appendChild(grid);
    });
  }

  function showReveal(sticker) {
    var box = $('kkReveal');
    if (!box) return;
    $('kkRevealEmoji').textContent = sticker.emoji;
    $('kkRevealName').textContent = sticker.name;
    $('kkRevealLine').textContent = sticker.line;
    box.hidden = false;
    box.classList.add('is-on');
    confetti(30);
    fxBurst('home', { count: 22, ring: true, emblem: sticker.emoji });
    sfx('sticker');
    later(function () { try { $('kkRevealDone').focus(); } catch (e) {} }, 60);
  }
  function hideReveal() {
    var box = $('kkReveal');
    if (!box) return;
    box.classList.remove('is-on');
    box.hidden = true;
  }

  function doUnlock() {
    var s = unlockSticker();
    if (!s) { sfx('wrong'); return; }
    st.lastUnlocked = s.id;
    saveState();
    showReveal(s);
    renderStickers();
    renderHomeTop();
  }

  function renderHomeTop() {
    var credits = stickerCredits();
    var starsEl = $('kkStars');
    if (starsEl) starsEl.textContent = st.totalStars;
    var badge = $('kkStickerBadge');
    if (badge) { badge.hidden = credits < 1; badge.textContent = credits > 0 ? String(credits) : ''; }
  }

  /* ----------------------------------------------------------- parent mode */

  function newGateQuestion() {
    gate.a = 3 + Math.floor(Math.random() * 6);
    gate.b = 3 + Math.floor(Math.random() * 6);
    var q = $('kkGateQ');
    if (q) q.textContent = gate.a + ' × ' + gate.b + ' = ?';
    var input = $('kkGateInput');
    if (input) input.value = '';
    var err = $('kkGateErr');
    if (err) err.textContent = '';
  }

  function openGate() {
    gate.tries = 0;
    gate.lockedUntil = 0;
    newGateQuestion();
    openSheet($('kkGateSheet'));
    later(function () { var i = $('kkGateInput'); if (i) i.focus(); }, 120);
  }

  function submitGate() {
    var input = $('kkGateInput'), err = $('kkGateErr');
    var now = Date.now();
    if (now < gate.lockedUntil) {
      err.textContent = '조금 이따 다시 해 주세요 (' + Math.ceil((gate.lockedUntil - now) / 1000) + '초)';
      return;
    }
    var val = parseInt((input.value || '').replace(/[^0-9]/g, ''), 10);
    if (val === gate.a * gate.b) {
      gate.unlockedAt = Date.now();
      closeSheet($('kkGateSheet'));
      openParent();
      return;
    }
    gate.tries += 1;
    sfx('wrong');
    input.value = '';
    if (gate.tries >= 3) {
      gate.lockedUntil = now + 30000;
      gate.tries = 0;
      newGateQuestion();
      err.textContent = '세 번 틀렸어요. 30초 뒤에 다시 해 주세요.';
    } else {
      err.textContent = '다시 한 번 계산해 보세요 (' + (3 - gate.tries) + '번 남음)';
    }
  }

  function suggestedGameFor(area) {
    var list = GAMES.filter(function (g) { return g.area === area; });
    list.sort(function (a, b) {
      var pa = (st.stats[a.id] && st.stats[a.id].plays) || 0;
      var pb = (st.stats[b.id] && st.stats[b.id].plays) || 0;
      if (pa !== pb) return pa - pb;
      return a.name.localeCompare(b.name);
    });
    return list[0];
  }

  function renderParent() {
    var body = $('kkParentBody');
    if (!body) return;
    body.replaceChildren();
    var today = dayBucket(null);
    var playsToday = 0, starsToday = 0, clearsToday = 0;
    GAMES.forEach(function (g) {
      var b = today[g.id];
      if (!b) return;
      playsToday += b.plays || 0;
      starsToday += b.stars || 0;
      clearsToday += b.clears || 0;
    });

    var sub = $('kkParentSub');
    if (sub) sub.textContent = '예준이의 놀이 기록 · 오늘 ' + playsToday + '번 놀았어요';

    body.appendChild(h('div', { class: 'kk-pd__summary' }, [
      statTile(playsToday + '회', '오늘 놀이'),
      statTile('⭐' + starsToday, '오늘 모은 별'),
      statTile(clearsToday + '판', '오늘 깬 판'),
      statTile('⭐' + st.totalStars, '모은 별 전체')
    ]));

    body.appendChild(h('h3', { text: '어려운 놀이 잠금 (만 4세 기준)' }));
    body.appendChild(h('p', { class: 'kk-pd__empty', text: '로봇·스토리·스도쿠처럼 규칙을 따져야 하는 놀이는 홈에서 자물쇠로 가려 둡니다. 열 때는 곱하기를 풀어야 해요.' }));
    var lockBox = h('div', { class: 'kk-pd__locks' });
    LOCK_ORDER.forEach(function (id) {
      var g = GAME_BY_ID[id];
      if (!g) return;
      var locked = isLocked(g);
      var row = h('div', { class: 'kk-pd__lock' + (locked ? ' is-locked' : '') }, [
        h('span', { class: 'kk-pd__lock-ico', 'aria-hidden': 'true', text: locked ? '🔒' : '🔓' }),
        h('span', { class: 'kk-pd__lock-name', text: g.name }),
        h('em', { class: 'kk-pd__lock-state', text: locked ? '잠김' : '열림' })
      ]);
      var btn = h('button', { type: 'button', class: 'kk-pd__lock-btn', text: locked ? '열기' : '다시 잠그기' });
      btn.addEventListener('click', function () {
        if (locked) unlockGame(id); else relockGame(id);
        sfx('tap');
        renderParent();
        renderHome();
      });
      row.appendChild(btn);
      lockBox.appendChild(row);
    });
    body.appendChild(lockBox);

    body.appendChild(h('h3', { text: '영역 균형 (최근 7일)' }));
    var counts = {}, total = 0, max = 0;
    BALANCE_AREAS.forEach(function (a) { counts[a] = areaPlays(a, 7); total += counts[a]; max = Math.max(max, counts[a]); });
    var areaBox = h('div', { class: 'kk-pd__areas' });
    BALANCE_AREAS.forEach(function (a) {
      var area = AREAS[a];
      var pct = max > 0 ? Math.round(counts[a] / max * 100) : 0;
      areaBox.appendChild(h('div', { class: 'kk-pd__area' }, [
        h('span', { text: area.name, style: { color: area.color } }),
        h('div', { class: 'kk-track' }, [h('i', { style: { width: pct + '%', '--c': area.color } })]),
        h('em', { text: counts[a] ? counts[a] + '판' : '0' })
      ]));
    });
    body.appendChild(areaBox);

    /* what the child keeps getting stuck on: gathered by the games' shared polish helper */
    body.appendChild(h('h3', { text: '복습이 필요한 항목' }));
    var weak = weakList(null, 0.5);
    if (!weak.length) {
      body.appendChild(h('p', { class: 'kk-pd__empty', text: '아직 자주 헷갈리는 항목이 없어요. 놀이에서 틀리거나 힌트를 쓴 글자·숫자가 여기에 모여요.' }));
    } else {
      var groups = {};
      weak.forEach(function (e) {
        var a = e.area || '_';
        (groups[a] = groups[a] || []).push(e);
      });
      var order = AREA_ORDER.filter(function (a) { return groups[a]; });
      Object.keys(groups).forEach(function (a) { if (order.indexOf(a) < 0) order.push(a); });
      var weakBox = h('div', { class: 'kk-weak' });
      order.forEach(function (a) {
        var area = AREAS[a];
        var list = groups[a].slice().sort(function (x, y) { return y.score - x.score || y.last - x.last; });
        var chips = h('div', { class: 'kk-weak__chips' });
        list.slice(0, 8).forEach(function (e) {
          chips.appendChild(h('span', { class: 'kk-weak__chip' }, [
            document.createTextNode(e.label + ' '),
            h('em', { text: (e.miss > 1 ? e.miss + '번' : '1번') })
          ]));
        });
        if (list.length > 8) chips.appendChild(h('span', { class: 'kk-weak__more', text: '+' + (list.length - 8) }));
        weakBox.appendChild(h('div', { class: 'kk-weak__group', style: { '--c': area ? area.color : '#7B7488' } }, [
          h('p', { class: 'kk-weak__area' }, [
            document.createTextNode((area ? area.emoji + ' ' + area.name : '🎲 놀이') + ' '),
            h('span', { text: list.length + '개' })
          ]),
          chips
        ]));
      });
      body.appendChild(weakBox);
      body.appendChild(h('p', { class: 'kk-pd__note', text: '이 항목들은 놀이에서 다시 만나게 해 줘요. 두 번 깨끗하게 맞히면 목록에서 사라져요.' }));
    }

    body.appendChild(h('h3', { text: '부모님께' }));
    var ul = h('ul', { class: 'kk-pd__insights' });
    insights(counts, total, playsToday).forEach(function (it) {
      ul.appendChild(h('li', null, [h('span', { text: it.icon }), h('span', { text: it.text })]));
    });
    body.appendChild(ul);

    body.appendChild(h('h3', { text: '놀이별 기록' }));
    var table = h('table', { class: 'kk-pd__table' });
    table.appendChild(h('thead', null, [h('tr', null, [
      h('th', { text: '놀이' }), h('th', { text: '별' }), h('th', { text: '깬 판' }), h('th', { text: '놀이한 날' })
    ])]));
    var tbody = h('tbody');
    GAMES.slice().sort(function (a, b) {
      var sa = st.stats[a.id] || {}, sb = st.stats[b.id] || {};
      if ((sb.plays || 0) !== (sa.plays || 0)) return (sb.plays || 0) - (sa.plays || 0);
      return (sb.lastPlayed || 0) - (sa.lastPlayed || 0);
    }).forEach(function (g) {
      var s = st.stats[g.id] || {};
      if (!s.plays && !starsOf(g) && !clearsOf(g)) return;
      tbody.appendChild(h('tr', null, [
        h('td', { text: g.name }),
        h('td', { text: String(starsOf(g)) }),
        h('td', { text: String(clearsOf(g)) }),
        h('td', { text: dayLabel(s.lastPlayed) })
      ]));
    });
    if (!tbody.children.length) {
      tbody.appendChild(h('tr', null, [h('td', { colspan: 4, text: '아직 기록이 없어요. 첫 놀이를 기다리고 있어요.', style: { color: '#7B7488', 'text-align': 'center' } })]));
    }
    table.appendChild(tbody);
    body.appendChild(table);

    body.appendChild(h('h3', { text: '설정' }));
    var settings = h('div', { class: 'kk-pd__settings' });
    var soundBtn = h('button', {
      type: 'button', class: 'kk-switch', role: 'switch',
      'aria-checked': st.settings.sound ? 'true' : 'false', 'aria-label': '효과음',
      onclick: function () {
        setSound(!st.settings.sound);
        soundBtn.setAttribute('aria-checked', st.settings.sound ? 'true' : 'false');
      }
    });
    settings.appendChild(h('div', { class: 'kk-pd__row' }, [
      h('span', { text: '효과음', style: { display: 'block' } }),
      soundBtn
    ]));
    var danger = h('button', {
      type: 'button', class: 'kk-pd__danger', text: '전체 기록 지우기 (별·스티커·모든 게임 기록)',
      onclick: function () {
        if (!danger.classList.contains('is-armed')) {
          danger.classList.add('is-armed');
          danger.textContent = '정말 지울까요? 한 번 더 누르면 지워져요';
          return;
        }
        resetAll();
        location.reload();
      }
    });
    settings.appendChild(danger);
    body.appendChild(settings);
  }

  function statTile(big, label) {
    return h('div', { class: 'kk-pd__stat' }, [h('b', { text: big }), h('span', { text: label })]);
  }

  function insights(counts, total, playsToday) {
    var out = [];
    var weekTotal = BALANCE_AREAS.reduce(function (a, b) { return a + counts[b]; }, 0);
    if (!weekTotal) {
      out.push({ icon: '🌱', text: '아직 놀이 기록이 없어요. 아이가 좋아하는 놀이 하나면 충분히 시작할 수 있어요.' });
    } else {
      var top = BALANCE_AREAS.slice().sort(function (a, b) { return counts[b] - counts[a]; })[0];
      var low = BALANCE_AREAS.slice().sort(function (a, b) { return counts[a] - counts[b]; })[0];
      out.push({ icon: '🏆', text: '요즘 가장 많이 하는 건 ' + AREAS[top].name + ' (' + counts[top] + '판)이에요.' });
      if (counts[low] === 0) {
        var sug = suggestedGameFor(low);
        out.push({ icon: '💡', text: AREAS[low].name + ' 놀이는 아직 안 해봤어요. "' + sug.name + '"부터 가볍게 권해 보세요.' });
      } else if (counts[top] - counts[low] >= 4) {
        var sug2 = suggestedGameFor(low);
        out.push({ icon: '💡', text: AREAS[low].name + ' (' + counts[low] + '판)이 적어요. "' + sug2.name + '"를 같이해 보면 좋아요.' });
      } else {
        out.push({ icon: '🌈', text: '여섯 영역을 골고루 하고 있어요. 아주 좋은 흐름이에요.' });
      }
    }
    var weakTop = weakList(null, 1).slice(0, 3);
    if (weakTop.length) {
      out.push({
        icon: '🔁',
        text: '자주 헷갈리는 항목: ' + weakTop.map(function (e) { return e.label; }).join(', ') +
              '. 놀이에서 다시 만나게 해 주면 천천히 굳어요.'
      });
    }
    var credits = stickerCredits();
    out.push({
      icon: '📖',
      text: credits > 0
        ? '열 수 있는 스티커가 ' + credits + '장 있어요. 아이가 직접 열도록 옆에서 기다려 주세요.'
        : '스티커 ' + ownedCount() + '/' + STICKERS.length + '장. 별 ' + (STICKER_EVERY - (st.totalStars % STICKER_EVERY)) + '개를 더 모으면 한 장이 열려요.'
    });
    if (playsToday === 0 && weekTotal > 0) out.push({ icon: '🌤️', text: '오늘은 아직 놀이 기록이 없어요. 하루 10~15분이면 충분해요.' });
    return out.slice(0, 6);
  }

  function openParent() {
    renderParent();
    openSheet($('kkParentSheet'));
  }

  /* ----------------------------------------------------------------- wiring */

  function mountHome() {
    ensureCss();
    var brandMascot = $('kkBrandMascot');
    if (brandMascot) brandMascot.innerHTML = MASCOT;

    $('kkStickerBtn').addEventListener('click', function () { sfx('tap'); renderStickers(); openSheet($('kkStickerSheet')); });
    $('kkParentBtn').addEventListener('click', function () {
      sfx('tap');
      if (Date.now() - gate.unlockedAt < 5 * 60 * 1000) openParent();
      else openGate();
    });
    $('kkUnlockBtn').addEventListener('click', doUnlock);
    $('kkRevealDone').addEventListener('click', function () {
      hideReveal();
      renderStickers();
      renderHome();
      toast('스티커를 붙였어요!', ownedCount() + ' / ' + STICKERS.length + '장');
    });

    $('kkGateSubmit').addEventListener('click', submitGate);
    $('kkGateInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') submitGate(); });

    Array.prototype.forEach.call(document.querySelectorAll('[data-kk-close]'), function (el) {
      el.addEventListener('click', function () { closeSheet(el.closest('.kk-sheet')); sfx('tap'); });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !anySheetOpen()) return;
      var top = openSheets[openSheets.length - 1];
      closeSheet(top);
    });

    document.addEventListener('pointerdown', function () { audio(); }, { once: true });
    window.addEventListener('storage', function (e) {
      if (e.key !== KEY && !(e.key && e.key.indexOf('kk') === 0)) return;
      st = loadState();
      syncGames();
      renderHome();
      if (!$('kkStickerSheet').hidden) renderStickers();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      syncGames();
      renderHome();
    });
    window.addEventListener('pageshow', function (e) {
      if (!e.persisted) return;
      syncGames();
      renderHome();
    });

    mountMusic(true);
    renderHome();
  }

  function ensureCss() {
    if (qs('link[href*="app-shell.css"]')) return;
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = SCRIPT_BASE + 'app-shell.css?v=17';
    l.setAttribute('data-kk-shell-css', '');
    document.head.appendChild(l);
  }

  /* ------------------------------------------------------------------- boot */

  var st = null;

  installStorageHook();
  ensureCss();

  function boot() {
    st = loadState();
    syncGames();
    if (document.body && document.body.getAttribute('data-kk-page') === 'home') {
      mountHome();
    } else {
      var game = detectGame();
      if (game) {
        mountGameChrome(game);
        document.addEventListener('pointerdown', function () { audio(); }, { once: true });
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState !== 'visible') return;
          var before = st.totalStars;
          syncGames();
          if (st.totalStars !== before) renderHomeTop();
        });
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* -------------------------------------------------------------- public API */

  window.KkokkokShell = {
    version: 1,
    GAMES: GAMES,
    AREAS: AREAS,
    STICKERS: STICKERS,
    get state() { return st; },
    load: function () { st = loadState(); return st; },
    sync: syncGames,
    refresh: function () { syncGames(); return st; },
    addStars: function (n) { addStars(n); },
    toggleSound: function () { setSound(!st.settings.sound); return st.settings.sound; },
    soundOn: function () { return !!(st && st.settings.sound); },
    sfx: function (name, opt) { sfx(name, opt); },
    music: {
      toggle: function () { setMusic(!M.on); return M.on; },
      set: function (on) { setMusic(on); return M.on; },
      on: function () { return M.on; },
      duck: duck,
      track: function () { return M.track; },
      playing: function () { return M.running; },
      state: function () { return { on: M.on, running: M.running, track: M.track, ctx: M.ctx ? M.ctx.state : '' }; }
    },
    stickerCredits: stickerCredits,
    unlockSticker: function () { return unlockSticker(); },
    weak: {
      record: weakRecord,
      resolve: weakResolve,
      list: weakList,
      clear: weakClear
    },
    fx: {
      theme: FX,
      burst: fxBurst,
      finale: fxFinale,
      ring: fxRing,
      flash: fxFlash,
      word: fxWord
    },
    speak: function (text, opt) {
      // 읽어 줘야 하는 곳은 늘 같은 한국어 여성 목소리로: shared/voice.js
      if (window.KkokkokVoice) return window.KkokkokVoice.speak(text, opt);
      try {
        if (!document.querySelector('script[data-kk-voice]')) {
          var s = document.createElement('script');
          s.src = SCRIPT_BASE + 'voice.js?v=17';
          s.setAttribute('data-kk-voice', '');
          s.onload = function () { if (window.KkokkokVoice) window.KkokkokVoice.speak(text, opt); };
          document.head.appendChild(s);
        }
      } catch (e) { /* ignore */ }
      return false;
    }
  };
})();
