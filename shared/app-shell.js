/* 꼭꼭 놀이터 — shared app shell.
 *
 * One engine for the whole app:
 *   - the home screen (index.html) renders the daily adventure, the sticker book, the
 *     area-filtered game shelf and the parent dashboard from here;
 *   - every game page (games/<id>/index.html, maze/index.html) loads this file with
 *     <script src="../../shared/app-shell.js" defer>, and it silently watches the game's
 *     own localStorage ('kk<game>.*') so a cleared level lands in the daily mission and the
 *     unified star total, then shows a mascot toast and plays a short Web Audio chime.
 *
 * Nothing here changes how a game runs: the games keep their own keys, their own stars and
 * their own win screens. We only read (and react to) what they already write.
 */
(function () {
  'use strict';
  if (window.KkokkokShell) return;

  var KEY = 'kkokkok_app_v1';
  var STICKER_EVERY = 3;            // one sticker for every 3 stars collected
  var MISSION_BONUS = 3;            // stars for finishing all three steps of the day
  var scriptEl = document.currentScript;
  var SCRIPT_BASE = scriptEl && scriptEl.src ? scriptEl.src.replace(/[^/]*$/, '') : 'shared/';

  /* ------------------------------------------------------------------ data */

  var AREAS = {
    hangul: { id: 'hangul', name: '한글', short: '한글', color: '#4A9BE0', tint: '#E7F2FC', glyph: '가', emoji: '🔤' },
    number: { id: 'number', name: '숫자·셈', short: '숫자', color: '#E5533D', tint: '#FCEBE7', glyph: '123', emoji: '🔢' },
    memory: { id: 'memory', name: '기억·집중', short: '기억', color: '#8A6FE0', tint: '#EFEBFB', glyph: '🧠', emoji: '🧠' },
    space:  { id: 'space',  name: '모양·공간', short: '모양', color: '#2FB57C', tint: '#E6F7F0', glyph: '🧩', emoji: '🧩' },
    think:  { id: 'think',  name: '생각하기', short: '생각', color: '#FF9A3C', tint: '#FFF0E1', glyph: '🤔', emoji: '🤔' },
    art:    { id: 'art',    name: '그리기·생활', short: '그리기', color: '#E0497A', tint: '#FDEAF0', glyph: '✏️', emoji: '✏️' },
    free:   { id: 'free',   name: '자유 놀이', short: '자유', color: '#1FA4A0', tint: '#E4F6F5', glyph: '🎈', emoji: '🎈' }
  };
  var AREA_ORDER = ['hangul', 'number', 'memory', 'space', 'think', 'art', 'free'];
  var BALANCE_AREAS = ['hangul', 'number', 'memory', 'space', 'think', 'art'];

  // prefix is the game's own localStorage namespace; the shell never writes to it.
  var GAMES = [
    { id: 'hangul',    prefix: 'kkhangul',    name: '한글 쓰기',        area: 'hangul', glyph: '가',    tile: '#4A9BE0', href: 'games/hangul/' },
    { id: 'listen',    prefix: 'kklisten',    name: '글자 찾기',        area: 'hangul', glyph: '👂',    tile: '#2FB57C', href: 'games/listen/' },
    { id: 'match',     prefix: 'kkmatch',     name: '짝 맞추기',        area: 'hangul', glyph: '🍎',    tile: '#FF8A3D', href: 'games/match/' },
    { id: 'firstsound',prefix: 'kkfirst',     name: '첫소리 놀이',      area: 'hangul', glyph: 'ㄱ',    tile: '#8A6FE0', href: 'games/firstsound/' },
    { id: 'count',     prefix: 'kkcount',     name: '숫자 세기',        area: 'number', glyph: '123',   tile: '#E5533D', href: 'games/count/' },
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
    { id: 'trace',     prefix: 'kktrace',     name: '선 따라 그리기',   area: 'art',    glyph: '〰️',   tile: '#2D6690', href: 'games/trace/' },
    { id: 'color',     prefix: 'kkcolor',     name: '색칠 놀이',        area: 'art',    glyph: '🎨',    tile: '#E0497A', href: 'games/color/' },
    { id: 'brush',     prefix: 'kkbrush',     name: '치카치카',         area: 'art',    glyph: '🪥',    tile: '#3BA7D9', href: 'games/brush/' },
    { id: 'aquarium',  prefix: 'kkaqua',      name: '수족관',           area: 'free',   glyph: '🐠',    tile: '#2F8FD0', href: 'games/aquarium/' }
  ];
  var GAME_BY_ID = {}, GAME_BY_PREFIX = {};
  GAMES.forEach(function (g) { GAME_BY_ID[g.id] = g; GAME_BY_PREFIX[g.prefix] = g; });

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
  function hashStr(s) {
    var x = 2166136261;
    for (var i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); }
    return x >>> 0;
  }
  function mulberry(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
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
      dailyDate: '', dailyTasks: [], dailyBonus: false, dailyNonce: 0,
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
      if (!Array.isArray(s.dailyTasks)) s.dailyTasks = [];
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

  function pickDaily() {
    var seed = hashStr(todayKey() + '|' + (st.dailyNonce || 0) + '|v1');
    var rnd = mulberry(seed);
    function pickIn(area) {
      var list = GAMES.filter(function (g) { return g.area === area && !g.noMission; });
      return list[Math.floor(rnd() * list.length) % list.length];
    }
    var first = pickIn('hangul');
    var second = pickIn('number');
    // the third step goes to whichever of the four other areas has been played least,
    // so the week stays balanced instead of always circling the same favourite game
    var rest = ['memory', 'space', 'think', 'art'].slice();
    var scores = {};
    rest.forEach(function (a) { scores[a] = areaPlays(a, 30); });
    rest.sort(function (a, b) {
      if (scores[a] !== scores[b]) return scores[a] - scores[b];
      return (hashStr(todayKey() + a) % 1000) - (hashStr(todayKey() + b) % 1000);
    });
    var third = pickIn(rest[0] || 'space');
    var picked = [first, second, third].filter(Boolean);
    var seen = {};
    picked = picked.filter(function (g) { if (seen[g.id]) return false; seen[g.id] = 1; return true; });
    GAMES.forEach(function (g) {
      if (picked.length >= 3 || seen[g.id] || g.area === 'free') return;
      if (['hangul', 'number', 'memory', 'space', 'think', 'art'].indexOf(g.area) >= 0) { picked.push(g); seen[g.id] = 1; }
    });
    return picked.slice(0, 3).map(function (g) {
      return { gameId: g.id, area: g.area, done: false, at: null };
    });
  }

  function ensureDaily() {
    var today = todayKey();
    if (st.dailyDate !== today || !Array.isArray(st.dailyTasks) || st.dailyTasks.length !== 3 ||
        st.dailyTasks.some(function (t) { return !GAME_BY_ID[t.gameId]; })) {
      st.dailyDate = today;
      st.dailyTasks = pickDaily();
      st.dailyBonus = false;
      saveState();
    }
  }

  function taskFor(gameId) {
    for (var i = 0; i < st.dailyTasks.length; i++) if (st.dailyTasks[i].gameId === gameId) return st.dailyTasks[i];
    return null;
  }
  function doneCount() { return st.dailyTasks.filter(function (t) { return t.done; }).length; }

  function markTaskDone(gameId) {
    var t = taskFor(gameId);
    if (!t || t.done) return null;
    t.done = true;
    t.at = Date.now();
    saveState();
    if (doneCount() >= 3 && !st.dailyBonus) {
      st.dailyBonus = true;
      addStars(MISSION_BONUS);
      return 'bonus';
    }
    return 'step';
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

  function resetToday() {
    st.dailyNonce = (st.dailyNonce || 0) + 1;
    st.dailyTasks = pickDaily();
    st.dailyBonus = false;
    st.dailyDate = todayKey();
    saveState();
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
    toast('별 ' + st.totalStars + '개를 모았어!', '정말 대단해');
  }

  function onClear(game) {
    var s = statFor(game.id);
    s.clears = clearsOf(game);
    dayBucket(game.id).clears += 1;
    var res = markTaskDone(game.id);
    saveState();
    if (res === 'bonus') {
      sfx('fanfare');
      confetti(26);
      later(function () { toast('오늘의 모험 완성! 보너스 ⭐' + MISSION_BONUS, '모두 별 ' + st.totalStars + '개'); }, 120);
    } else if (res === 'step') {
      sfx('fanfare');
      later(function () { toast('모험 ' + doneCount() + '/3 단계 완료!', '모두 별 ' + st.totalStars + '개'); }, 120);
    } else {
      sfx('chime');
    }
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
  }

  /* --------------------------------------------------------------- home page */

  var currentFilter = 'all';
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
    ensureDaily();
    var done = doneCount();
    var credits = stickerCredits();

    $('kkStars').textContent = st.totalStars;
    $('kkMissionCount').textContent = done + '/3';
    var missionPill = $('kkMissionPill');
    if (missionPill) {
      missionPill.classList.toggle('is-done', done >= 3);
      missionPill.setAttribute('title', done >= 3 ? '오늘의 모험을 다 했어요!' : '오늘의 모험 ' + done + '/3');
    }
    var badge = $('kkStickerBadge');
    if (badge) {
      badge.hidden = credits < 1;
      badge.textContent = credits > 0 ? String(credits) : '';
    }
    var greeting = $('kkGreeting'), sub = $('kkGreetSub');
    if (greeting) {
      greeting.textContent = st.totalStars >= 10 ? '예준아, 오늘도 놀자!' : (done >= 3 ? '예준아, 모험 끝났어!' : '예준아, 뭐 하고 놀까?');
    }
    if (sub) {
      sub.textContent = done >= 3
        ? '오늘 모험을 다 했어! 하고 싶은 놀이를 더 해도 좋아 🎉'
        : (done > 0 ? '오늘의 모험 ' + done + '/3, 조금만 더!' : '오늘의 3단계 모험부터 시작해 볼까?');
    }
    renderResume();
    renderDaily();
    renderChips();
    renderGrid();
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
  }

  function renderDaily() {
    var list = $('kkSteps');
    if (!list) return;
    list.replaceChildren();
    st.dailyTasks.forEach(function (task, i) {
      var g = GAME_BY_ID[task.gameId];
      if (!g) return;
      var area = AREAS[g.area];
      var glyph = h('span', { class: 'kk-step__glyph', style: { '--tile': g.tile } });
      if (g.img) glyph.appendChild(h('img', { src: g.img, alt: '' }));
      else glyph.textContent = g.glyph;
      var card = h('a', { class: 'kk-step__card', href: gameHref(g), 'aria-label': (i + 1) + '단계 ' + g.name }, [
        glyph,
        h('span', { class: 'kk-step__meta' }, [
          h('span', { class: 'kk-step__name', text: g.name }),
          h('span', { class: 'kk-step__area', text: area.name + (task.done ? ' · 완료!' : '') })
        ]),
        h('span', { class: 'kk-step__check', text: '✓ 완료' })
      ]);
      list.appendChild(h('li', { class: 'kk-step' + (task.done ? ' kk-step--done' : '') }, [
        h('span', { class: 'kk-step__num', text: String(i + 1) }),
        card
      ]));
    });
    var done = doneCount();
    var title = $('kkDailyTitle');
    if (title) {
      var names = st.dailyTasks.map(function (t) {
        var g = GAME_BY_ID[t.gameId];
        return g ? AREAS[g.area].short : '';
      }).filter(Boolean);
      if (names.length === 3) title.textContent = names.join(' → ');
    }
    var ring = $('kkRing');
    if (ring) ring.style.setProperty('--p', Math.round(done / 3 * 100));
    $('kkRingText').textContent = done + '/3';
    var bonus = $('kkBonus');
    if (bonus) {
      if (st.dailyBonus) {
        bonus.className = 'kk-bonus kk-bonus--got';
        bonus.replaceChildren(h('b', { text: '보너스 완료' }), document.createTextNode(' ⭐' + MISSION_BONUS + '개와 스티커를 받았어!'));
      } else {
        bonus.className = 'kk-bonus';
        bonus.replaceChildren(
          document.createTextNode('다 하면 '),
          h('b', { text: '⭐ ' + MISSION_BONUS }),
          document.createTextNode(' + '),
          h('b', { text: '스티커 1장' }),
          document.createTextNode(' 보너스!')
        );
      }
    }
    var sub = $('kkDailySub');
    if (sub) {
      sub.textContent = done >= 3
        ? '세 단계를 모두 마쳤어요. 내일 또 새 모험이 와요!'
        : (done > 0 ? (done + '단계 완료! ' + (done + 1) + '단계로 가 볼까요?') : '1단계부터 차례대로 해 봐요');
    }
  }

  function renderChips() {
    var box = $('kkChips');
    if (!box) return;
    box.replaceChildren();
    var all = [{ id: 'all', name: '전체', emoji: '🌈', n: GAMES.length }].concat(AREA_ORDER.map(function (a) {
      return { id: a, name: AREAS[a].name, emoji: AREAS[a].emoji, n: GAMES.filter(function (g) { return g.area === a; }).length };
    }));
    all.forEach(function (c) {
      var b = h('button', {
        type: 'button', class: 'kk-chip' + (currentFilter === c.id ? ' is-on' : ''),
        role: 'tab', 'aria-selected': currentFilter === c.id ? 'true' : 'false',
        onclick: function () { currentFilter = c.id; renderChips(); renderGrid(); sfx('tap'); }
      }, [document.createTextNode(c.emoji + ' ' + c.name), h('span', { class: 'kk-chip__n', text: String(c.n) })]);
      box.appendChild(b);
    });
    var sub = $('kkExploreSub');
    if (sub) sub.textContent = GAMES.length + '가지 놀이 · 골라서 놀아요';
  }

  function renderGrid() {
    var grid = $('kkGrid');
    if (!grid) return;
    grid.replaceChildren();
    var list = currentFilter === 'all' ? GAMES.slice() : GAMES.filter(function (g) { return g.area === currentFilter; });
    list.sort(function (a, b) {
      // today's mission first, then most recently played
      var ta = taskFor(a.id) && !taskFor(a.id).done ? 1 : 0;
      var tb = taskFor(b.id) && !taskFor(b.id).done ? 1 : 0;
      if (ta !== tb) return tb - ta;
      var sa = (st.stats[a.id] && st.stats[a.id].lastPlayed) || 0;
      var sb = (st.stats[b.id] && st.stats[b.id].lastPlayed) || 0;
      return sb - sa;
    });
    list.forEach(function (g) {
      var stars = starsOf(g);
      var clears = clearsOf(g);
      var plays = (st.stats[g.id] && st.stats[g.id].plays) || 0;
      var glyph = h('span', { class: 'kk-game__glyph', style: { '--tile': g.tile } });
      if (g.img) glyph.appendChild(h('img', { src: g.img, alt: '' }));
      else glyph.textContent = g.glyph;
      var stats = h('span', { class: 'kk-game__stats' });
      stats.appendChild(h('span', { text: '⭐' + stars }));
      stats.appendChild(h('span', { text: '·' }));
      stats.appendChild(h('span', { text: clears > 0 ? clears + '판 깸' : (plays > 0 ? '노는 중' : '새 놀이') }));
      var card = h('a', { class: 'kk-game', href: gameHref(g), 'aria-label': g.name + ', 별 ' + stars + '개' }, [
        glyph,
        h('span', { class: 'kk-game__name', text: g.name }),
        stats
      ]);
      var task = taskFor(g.id);
      if (task && !task.done) card.appendChild(h('span', { class: 'kk-game__tag', text: '오늘' }));
      grid.appendChild(card);
    });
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
      statTile(doneCount() + '/3', '오늘의 모험')
    ]));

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
        var a = e.area || 'et c';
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
      tbody.appendChild(h('tr', { class: taskFor(g.id) ? 'is-on' : '' }, [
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
    settings.appendChild(h('div', { class: 'kk-pd__row' }, [
      h('span', null, [document.createTextNode('오늘의 모험 다시 뽑기'), h('small', { text: '오늘 할 세 가지 놀이를 새로 고릅니다' })]),
      h('button', {
        type: 'button', class: 'kk-pill kk-pill--action', text: '다시 뽑기',
        onclick: function () { resetToday(); renderHome(); renderParent(); toast('오늘의 모험을 새로 골랐어요'); }
      })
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
      out.push({ icon: '🌱', text: '아직 놀이 기록이 없어요. 오늘의 모험 하나면 충분히 시작할 수 있어요.' });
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
    var done = doneCount();
    if (done < 3) {
      var nextTask = st.dailyTasks.filter(function (t) { return !t.done; })[0];
      if (nextTask && GAME_BY_ID[nextTask.gameId]) {
        out.push({ icon: '🎯', text: '오늘의 모험 ' + done + '/3. 남은 단계는 ' + AREAS[nextTask.area].name + ' "' + GAME_BY_ID[nextTask.gameId].name + '"예요.' });
      }
    } else {
      out.push({ icon: '🎉', text: '오늘의 모험을 모두 마쳤어요. 보너스 별 ' + MISSION_BONUS + '개와 스티커를 받았어요.' });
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
      ensureDaily();
      renderHome();
      if (!$('kkStickerSheet').hidden) renderStickers();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      syncGames();
      ensureDaily();
      renderHome();
    });
    window.addEventListener('pageshow', function (e) {
      if (!e.persisted) return;
      syncGames();
      ensureDaily();
      renderHome();
    });

    renderHome();
  }

  function ensureCss() {
    if (qs('link[href*="app-shell.css"]')) return;
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = SCRIPT_BASE + 'app-shell.css';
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
    ensureDaily();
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
    refresh: function () { syncGames(); ensureDaily(); return st; },
    addStars: function (n) { addStars(n); },
    toggleSound: function () { setSound(!st.settings.sound); return st.settings.sound; },
    soundOn: function () { return !!(st && st.settings.sound); },
    sfx: function (name, opt) { sfx(name, opt); },
    stickerCredits: stickerCredits,
    unlockSticker: function () { return unlockSticker(); },
    weak: {
      record: weakRecord,
      resolve: weakResolve,
      list: weakList,
      clear: weakClear
    }
  };
})();
