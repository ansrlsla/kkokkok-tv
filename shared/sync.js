/* 꼭꼭 놀이터 — 폰·태블릿 기록 동기화 (Firebase Realtime Database)
 *
 * 태블릿과 폰이 같은 예준이 기록(별·게임 진행도·포켓몬 스티커)을 보게 한다.
 * 무거운 SDK 없이 REST + SSE(EventSource)만 쓴다:
 *
 *   - 앱을 열면 클라우드 스냅샷을 GET 한다.
 *       · 클라우드가 비어 있으면 → 이 기기의 기록을 통째로 올린다(먼저 연 기기가 기준).
 *       · 클라우드에 기록이 있으면 → 이 기기의 localStorage 를 클라우드에 맞춘다.
 *   - 이 기기에서 localStorage 가 바뀌면 320ms 모아 두었다가 PATCH 로 올린다.
 *   - 다른 기기의 변화는 EventSource 로 즉시 받아 localStorage 에 넣고,
 *     'kkokkok:sync' 이벤트를 쏘아 화면(홈 별 개수·포켓몬 스티커북)이 다시 그려지게 한다.
 *   - 화면이 다시 보이거나 포커스를 받으면 한 번 더 GET 해서 놓친 것을 맞춘다.
 *
 * 덮어쓰기: 홈·포켓몬 스티커북의 작은 ☁️ 표시를 누르면 (곱하기 확인 후)
 * "이 기기 기록으로 클라우드 덮어쓰기" 를 할 수 있다.
 */
(function () {
  'use strict';
  if (window.KkokkokSync) return;

  var DB_BASE = 'https://yejun-app-59203-default-rtdb.firebaseio.com';
  var DB_URL = DB_BASE + '/yejun-family-sync.json';
  var CLIENT_KEY = 'kksync.client';      // 이 기기 고유값 — 절대 클라우드로 올리지 않는다
  var LOCAL_PREFIX = 'kksync.';          // 기기에서만 쓰는 키들의 접두사
  var APP_KEY = 'kkokkok_app_v1';        // 공용 진행 상태(별 합계·놀이 기록) — 맨 마지막에 적용
  var DEBOUNCE_MS = 320;
  var RETRY_MS = 4000;
  var MAX_VALUE = 400000;   // 이보다 큰 값(그림 원본 등)은 한 번에 올리지 않는다
  var VERSION = 'v25';

  var LS = null;
  try { LS = window.localStorage; } catch (e) { LS = null; }
  if (!LS) return;

  /* 원래의 저장 함수를 붙잡아 둔다(아래에서 덮어쓰기 훅을 걸기 전에). */
  var rawGet = Storage.prototype.getItem;
  var rawSet = Storage.prototype.setItem;
  var rawRemove = Storage.prototype.removeItem;
  var rawClear = Storage.prototype.clear;

  function get(k) { try { return rawGet.call(LS, k); } catch (e) { return null; } }
  function set(k, v) { try { rawSet.call(LS, k, v); } catch (e) { /* 저장 못 해도 놀이는 계속 */ } }
  function del(k) { try { rawRemove.call(LS, k); } catch (e) { /* ignore */ } }

  var CLIENT = (function () {
    var id = get(CLIENT_KEY);
    if (!id) {
      id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      set(CLIENT_KEY, id);
    }
    return id;
  })();

  /* ------------------------------------------------------------ 무엇을 올리나 */

  /* 기기 고유 임시값(sessionStorage 의 탭·음악 상태, kksync.*)은 빼고
     예준이의 기록만 올린다. 새 기록 키가 생겨도 여기 걸리면 자동으로 따라간다. */
  /* 포켓몬 스티커북 기록(모은 카드·마지막에 뽑은 카드·밥 다 먹은 횟수).
     게임 기록 초기화는 이 키들을 절대 지우지 않는다. */
  function isPokemonKey(k) {
    if (!k || typeof k !== 'string') return false;
    if (/^pk_\d+$/.test(k)) return true;                  // 포켓몬 스티커 (모은 카드)
    if (k === 'last_pk_idx') return true;                 // 마지막에 뽑은 카드
    if (k.indexOf('meals_done_') === 0) return true;      // 밥 다 먹은 횟수(날짜별)
    return false;
  }

  function isSyncKey(k) {
    if (!k || typeof k !== 'string') return false;
    if (k.indexOf(LOCAL_PREFIX) === 0) return false;      // 이 기기 고유값
    if (k === APP_KEY) return true;                       // 별 합계·놀이 기록·약한 문제
    if (k.indexOf('kkokkok.') === 0) return true;         // 잠금 푼 놀이, 음악 켜기/끄기
    if (/^kk[a-z0-9]+\./.test(k)) return true;            // 게임별 기록 kk<game>.*
    if (isPokemonKey(k)) return true;                     // 포켓몬 스티커북
    return false;
  }

  function syncKeys() {
    var out = [];
    try {
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (isSyncKey(k)) out.push(k);
      }
    } catch (e) { /* ignore */ }
    return out;
  }

  /* Firebase 키에는 '.' 을 쓸 수 없다 → '~1' 로 바꿔 경로에 넣는다. */
  function encKey(k) { return k.replace(/~/g, '~0').replace(/\./g, '~1'); }
  function decKey(s) { return s.replace(/~1/g, '.').replace(/~0/g, '~'); }
  function pathSafe(enc) { return !!enc && !/[.$#\[\]\/]/.test(enc); }

  /* --------------------------------------------------------------- 상태 값들 */

  var applying = false;        // 클라우드 값을 localStorage 에 넣는 중 → 다시 올리지 않는다
  var queue = {};              // 올릴 키 모음
  var timer = null;
  var flushing = false;
  var again = false;
  var retryTimer = null;
  var lastPushAt = {};         // key -> 이 기기가 마지막으로 올린 시각
  var remoteAt = {};           // key -> 클라우드 값을 마지막으로 받아 넣은 시각
  var lastSyncAt = 0;
  var cloudReady = false;      // 클라우드에 기록이 자리 잡았는가
  var booted = false;          // 첫 조회가 끝나기 전에는 아무것도 올리지 않는다
  var bootPromise = null;      // 첫 조회(+그 전에 쌓인 변경 올리기)가 끝나면 풀린다
  var status = 'connecting';   // connecting | synced | saving | offline
  var es = null;
  var lastRefresh = 0;

  /* ------------------------------------------------------- localStorage 훅 */

  function touched(k) {
    if (applying) return;
    if (!isSyncKey(k)) return;
    queue[k] = 1;
    schedule();
  }

  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { timer = null; flush(); }, DEBOUNCE_MS);
  }

  function hook() {
    try {
      if (!rawSet.__kkSync) {
        var pSet = function (key, value) {
          var out = rawSet.apply(this, arguments);
          if (this === LS) { try { touched(String(key)); } catch (e) { /* ignore */ } }
          return out;
        };
        pSet.__kkSync = true;
        Storage.prototype.setItem = pSet;
      }
      if (!rawRemove.__kkSync) {
        var pRemove = function (key) {
          var out = rawRemove.apply(this, arguments);
          if (this === LS) { try { touched(String(key)); } catch (e) { /* ignore */ } }
          return out;
        };
        pRemove.__kkSync = true;
        Storage.prototype.removeItem = pRemove;
      }
      if (!rawClear.__kkSync) {
        var pClear = function () {
          var wasLS = this === LS;
          var keys = wasLS ? syncKeys() : [];
          var out = rawClear.apply(this, arguments);
          if (wasLS) { keys.forEach(function (k) { try { touched(k); } catch (e) { /* ignore */ } }); }
          return out;
        };
        pClear.__kkSync = true;
        Storage.prototype.clear = pClear;
      }
    } catch (e) { /* 저장소를 못 건드리는 브라우저면 동기화만 조용히 쉰다 */ }
  }

  /* --------------------------------------------------------------- 올리기 */

  function flush() {
    if (!booted) return Promise.resolve(false);   // 처음 조회로 기준을 정하기 전에는 올리지 않는다
    if (flushing) { again = true; return Promise.resolve(false); }
    var keys = Object.keys(queue);
    if (!keys.length) return Promise.resolve(true);
    queue = {};

    var now = Date.now(), body = {}, n = 0, sent = [];
    keys.forEach(function (k) {
      var enc = encKey(k);
      if (!pathSafe(enc)) return;
      var v = get(k);
      if (v === null) body['items/' + enc] = null;
      else if (v.length > MAX_VALUE) { return; }
      else {
        body['items/' + enc] = { v: String(v), t: now, by: CLIENT };
        lastPushAt[k] = now;
        sent.push(k);
      }
      n++;
    });
    if (!n) return Promise.resolve(true);
    body['meta/updatedAt'] = now;
    body['meta/by'] = CLIENT;
    if (!cloudReady) body['meta/init'] = now;

    flushing = true;
    setStatus('saving');
    return new Promise(function (resolve) {
      request('PATCH', body).then(function (ok) {
        flushing = false;
        if (ok) {
          cloudReady = true;
          lastSyncAt = Date.now();
          setStatus('synced');
        } else {
          keys.forEach(function (k) { queue[k] = 1; });
          setStatus('offline');
          if (retryTimer) clearTimeout(retryTimer);
          retryTimer = setTimeout(function () { retryTimer = null; if (Object.keys(queue).length) flush(); }, RETRY_MS);
        }
        if (again) { again = false; flush().then(function (ok2) { resolve(ok && ok2); }); }
        else resolve(ok);
      });
    });
  }

  /* 기다리지 않고 지금 바로 올린다(게임 기록 초기화처럼 곧바로 결과를 확인해야 할 때).
     지금 올라가는 중이면 끝날 때까지 기다린 뒤 남은 것을 올리고, 클라우드에 닿았는지를 돌려준다. */
  function flushNow() {
    if (timer) { clearTimeout(timer); timer = null; }
    return (bootPromise || Promise.resolve()).then(function () {
      if (!flushing) return flush();
      again = true;
      return new Promise(function (resolve) {
        var started = Date.now();
        (function wait() {
          if (!flushing) {
            var p = Object.keys(queue).length ? flush() : Promise.resolve(true);
            p.then(resolve);
            return;
          }
          if (Date.now() - started > 12000) { resolve(false); return; }
          setTimeout(wait, 80);
        })();
      });
    });
  }

  function request(method, body) {
    return fetch(DB_URL, {
      method: method,
      cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { return r.ok; }).catch(function () { return false; });
  }

  /* 이 기기의 기록 전체를 클라우드에 올린다. (처음 연 기기 / 덮어쓰기 버튼) */
  function uploadLocal(force) {
    var items = {}, now = Date.now(), n = 0;
    syncKeys().forEach(function (k) {
      var enc = encKey(k);
      if (!pathSafe(enc)) return;
      var v = get(k);
      if (v === null || v.length > MAX_VALUE) return;
      items[enc] = { v: String(v), t: now, by: CLIENT };
      lastPushAt[k] = now;
      n++;
    });
    if (!n && !force) return Promise.resolve(false);
    setStatus('saving');
    var body = { meta: { schema: 1, init: now, updatedAt: now, by: CLIENT }, items: items };
    return request('PUT', body).then(function (ok) {
      if (ok) {
        cloudReady = true;
        lastSyncAt = Date.now();
        setStatus('synced');
        updateBadgeText();
      } else {
        setStatus('offline');
      }
      return ok;
    });
  }

  /* --------------------------------------------------------------- 받기 */

  function emit(changed) {
    updateBadgeText();
    try {
      window.dispatchEvent(new CustomEvent('kkokkok:sync', { detail: { keys: changed || [], client: CLIENT } }));
    } catch (e) {
      try {
        var ev = document.createEvent('Event');
        ev.initEvent('kkokkok:sync', false, false);
        window.dispatchEvent(ev);
      } catch (e2) { /* ignore */ }
    }
  }

  /* 클라우드 스냅샷(items)을 이 기기에 그대로 맞춘다.
     mirror=true 면 클라우드에 없는 기록은 이 기기에서도 지운다(폰·태블릿이 똑같아지도록). */
  function applyItems(items, mirror) {
    if (!items || typeof items !== 'object') return;
    var changed = [], seen = {};
    applying = true;
    try {
      var encs = Object.keys(items);
      encs.sort(function (a, b) {   // 공용 상태는 게임 기록을 다 넣은 뒤 마지막에
        var A = decKey(a) === APP_KEY ? 1 : 0;
        var B = decKey(b) === APP_KEY ? 1 : 0;
        return A - B;
      });
      encs.forEach(function (enc) {
        var k = decKey(enc);
        if (!isSyncKey(k)) return;
        seen[k] = 1;
        var it = items[enc];
        if (!it || typeof it !== 'object' || typeof it.v !== 'string') return;
        if (it.by !== CLIENT) remoteAt[k] = Date.now();
        if (get(k) !== it.v) { set(k, it.v); changed.push(k); }
      });
      if (mirror) {
        var now = Date.now();
        syncKeys().forEach(function (k) {
          if (seen[k]) return;
          if (queue[k]) return;                                    // 아직 못 올린 변경은 살린다
          if (lastPushAt[k] && now - lastPushAt[k] < 5000) return;  // 방금 올린 것도 살린다
          if (remoteAt[k] && now - remoteAt[k] < 15000) return;     // 방금 다른 기기에서 온 것도 살린다
          del(k);
          changed.push(k);
        });
      }
    } finally {
      applying = false;
    }
    lastSyncAt = Date.now();
    setStatus('synced');
    if (changed.length) emit(changed);
    else updateBadgeText();
  }

  function applyRoot(snap) {
    if (!snap || typeof snap !== 'object') {
      // 클라우드가 비어 있다 — 이 기기 기록을 올릴지는 부르는 쪽이 정한다
      return false;
    }
    if (snap.meta && (snap.meta.init || snap.meta.updatedAt)) cloudReady = true;
    if (snap.items && typeof snap.items === 'object') applyItems(snap.items, true);
    return true;
  }

  function applyItem(enc, it) {
    var k = decKey(enc);
    if (!isSyncKey(k)) return;
    var changed = [];
    applying = true;
    try {
      if (it === null) {
        if (get(k) !== null) { del(k); changed.push(k); }
      } else if (it && typeof it === 'object' && typeof it.v === 'string') {
        if (!(it.by === CLIENT && it.t <= (lastPushAt[k] || 0))) {
          if (it.by !== CLIENT) remoteAt[k] = Date.now();
          if (get(k) !== it.v) { set(k, it.v); changed.push(k); }
        }
      }
    } finally {
      applying = false;
    }
    if (changed.length) {
      lastSyncAt = Date.now();
      setStatus('synced');
      emit(changed);
    }
  }

  /* --------------------------------------------------------------- 서버 */

  function fetchAll(first) {
    return fetch(DB_URL, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function (snap) {
        lastSyncAt = Date.now();
        var has = !!(snap && (
          (snap.meta && (snap.meta.init || snap.meta.updatedAt)) ||
          (snap.items && Object.keys(snap.items).length)
        ));
        if (!has) {
          // 클라우드가 비었다: 처음 연 기기의 기록이 기준이 된다
          cloudReady = false;
          if (syncKeys().length) return uploadLocal(false);
          setStatus('synced');
          return false;
        }
        applyRoot(snap);
        return true;
      })
      .catch(function () {
        setStatus('offline');
        return false;
      })
      .then(function (ok) {
        if (first) connect();
        return ok;
      });
  }

  function softRefresh() {
    var now = Date.now();
    if (now - lastRefresh < 800) return;
    lastRefresh = now;
    fetch(DB_URL, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (snap) { if (snap) applyRoot(snap); })
      .catch(function () { /* 다음 기회에 */ });
  }

  function connect() {
    if (es || !window.EventSource) return;
    try { es = new EventSource(DB_URL); } catch (e) { es = null; return; }
    es.addEventListener('put', function (ev) { onStream('put', ev); });
    es.addEventListener('patch', function (ev) { onStream('patch', ev); });
    es.onopen = function () { if (status !== 'saving') setStatus('synced'); };
    es.onerror = function () {
      setStatus('offline');
      // 브라우저가 다시 붙지 못하고 스트림이 닫혀 버리면 잠시 뒤 새로 연다
      if (es && es.readyState === 2) {
        try { es.close(); } catch (e) { /* ignore */ }
        es = null;
        setTimeout(connect, 10000);
      }
    };
  }

  function onStream(kind, ev) {
    var msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    var path = msg.path || '/';
    var data = msg.data;

    if (kind === 'put') {
      if (path === '/' || path === '') {
        if (data === null) { cloudReady = false; return; }
        applyRoot(data);
        return;
      }
      if (path === '/items') { applyItems(data, false); return; }
      if (path.indexOf('/items/') === 0) { applyItem(path.slice(7), data); return; }
      if (path.indexOf('/meta') === 0) {
        if (data && (data.init || data.updatedAt)) cloudReady = true;
        return;
      }
      softRefresh();
      return;
    }

    // patch: { path: '/', data: { 'items/x': {...}, 'meta/by': 'd...' } }
    if (data && typeof data === 'object') {
      var handled = false;
      Object.keys(data).forEach(function (p) {
        if (p.indexOf('items/') === 0) { applyItem(p.slice(6), data[p]); handled = true; }
        else if (p === 'items') { applyItems(data[p], false); handled = true; }
      });
      if (!handled) softRefresh();
    }
  }

  /* --------------------------------------------------------- ☁️ 표시와 버튼 */

  var badgeEl = null, panelEl = null, gateAnswer = 0, badgeShown = false;

  function pageWantsBadge() {
    var page = document.body && document.body.getAttribute('data-kk-page');
    if (page === 'home') return true;
    return /\/pokemon-sticker\/?/.test(location.pathname);
  }

  function statusText() {
    if (status === 'saving') return '저장 중…';
    if (status === 'offline') return '연결 끊김';
    if (status === 'connecting') return '연결 중…';
    return '동기화됨';
  }

  function agoText() {
    if (!lastSyncAt) return '아직';
    var s = Math.round((Date.now() - lastSyncAt) / 1000);
    if (s < 10) return '방금';
    if (s < 60) return s + '초 전';
    if (s < 3600) return Math.round(s / 60) + '분 전';
    return Math.round(s / 3600) + '시간 전';
  }

  function countsText() {
    var pk = 0, stars = 0;
    try {
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (k && /^pk_\d+$/.test(k) && get(k) === '1') pk++;
      }
      var raw = get(APP_KEY);
      if (raw) {
        var st = JSON.parse(raw);
        if (st && typeof st.totalStars === 'number') stars = st.totalStars;
      }
    } catch (e) { /* ignore */ }
    return '포켓몬 ' + pk + '마리 · 별 ' + stars + '개';
  }

  function paintBadge() {
    if (!badgeEl) return;
    badgeEl.setAttribute('data-status', status);
    var txt = badgeEl.querySelector('.kksync-badge__txt');
    if (txt) txt.textContent = statusText();
    badgeEl.setAttribute('aria-label', '클라우드 ' + statusText() + ' — 눌러서 폰·태블릿 맞추기');
  }

  function updateBadgeText() {
    paintBadge();
    if (panelEl) {
      var line = panelEl.querySelector('.kksync-panel__now');
      if (line) line.textContent = statusText() + ' · ' + agoText();
      var cnt = panelEl.querySelector('.kksync-panel__counts');
      if (cnt) cnt.textContent = countsText();
    }
  }

  function setStatus(s) {
    if (status === s) { paintBadge(); return; }
    status = s;
    paintBadge();
    if (panelEl) updateBadgeText();
  }

  function css() {
    if (document.getElementById('kksync-css')) return;
    var st = document.createElement('style');
    st.id = 'kksync-css';
    st.textContent = [
      '.kksync-badge{position:fixed;right:10px;bottom:10px;z-index:60;display:inline-flex;align-items:center;gap:5px;',
      'padding:7px 11px;border:0;border-radius:999px;background:#FFF9EA;color:#8A5C24;font:inherit;font-size:.78rem;',
      'font-weight:700;line-height:1;box-shadow:0 3px 10px rgba(120,80,20,.18);opacity:.9;cursor:pointer;',
      '-webkit-tap-highlight-color:transparent;touch-action:manipulation}',
      '.kksync-badge:active{transform:translateY(1px)}',
      '.kksync-badge__ico{font-size:.95rem;line-height:1}',
      '.kksync-badge[data-status="offline"]{background:#F1EFEA;color:#8A8578}',
      '.kksync-badge[data-status="saving"] .kksync-badge__ico{animation:kksyncPulse 1s ease-in-out infinite}',
      '@keyframes kksyncPulse{0%,100%{opacity:.55}50%{opacity:1}}',
      '.kksync-wrap{position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;',
      'padding:16px;background:rgba(40,30,15,.45)}',
      '.kksync-wrap[hidden]{display:none}',
      '.kksync-panel{width:min(100%,400px);max-height:88vh;overflow:auto;background:#FFFDF6;color:#3A3226;',
      'border-radius:22px;padding:18px 18px 16px;box-shadow:0 18px 50px rgba(40,30,10,.28);font:inherit}',
      '.kksync-panel h2{margin:0 0 4px;font-size:1.12rem}',
      '.kksync-panel p{margin:0 0 10px;font-size:.9rem;line-height:1.5;color:#6B6154}',
      '.kksync-panel strong{color:#3A3226}',
      '.kksync-panel__counts{font-weight:700;color:#8A5C24}',
      '.kksync-panel__gate{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:12px 0 4px;',
      'padding:10px 12px;border-radius:14px;background:#F6F1E4;font-size:.9rem}',
      '.kksync-panel__gate input{width:74px;padding:8px 10px;border:2px solid #E2D6BC;border-radius:10px;',
      'font:inherit;font-size:1rem;text-align:center;background:#fff}',
      '.kksync-panel__err{min-height:1.1em;margin:4px 0 0;font-size:.82rem;color:#C9402C}',
      '.kksync-panel__row{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}',
      '.kksync-btn{flex:1 1 auto;min-height:44px;padding:10px 14px;border:0;border-radius:14px;font:inherit;',
      'font-size:.92rem;font-weight:700;cursor:pointer}',
      '.kksync-btn--main{background:#E5533D;color:#fff;box-shadow:0 3px 0 #B93724}',
      '.kksync-btn--sub{background:#F1EBDA;color:#6B5A33;box-shadow:0 3px 0 #DDD2B6}',
      '.kksync-btn:active{transform:translateY(1px)}',
      '.kksync-note{font-size:.78rem;color:#8A8072;margin-top:10px;line-height:1.45}'
    ].join('');
    document.head.appendChild(st);
  }

  function buildBadge() {
    if (badgeShown || !document.body) return;
    if (!pageWantsBadge()) return;
    badgeShown = true;
    css();
    badgeEl = document.createElement('button');
    badgeEl.type = 'button';
    badgeEl.className = 'kksync-badge';
    badgeEl.id = 'kksyncBadge';
    badgeEl.innerHTML = '<span class="kksync-badge__ico" aria-hidden="true">☁️</span><span class="kksync-badge__txt"></span>';
    badgeEl.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openPanel(); });
    document.body.appendChild(badgeEl);
    paintBadge();

    panelEl = document.createElement('div');
    panelEl.className = 'kksync-wrap';
    panelEl.hidden = true;
    panelEl.innerHTML =
      '<div class="kksync-panel" role="dialog" aria-modal="true" aria-labelledby="kksyncTitle">' +
        '<h2 id="kksyncTitle">☁️ 폰·태블릿 같이 쓰기</h2>' +
        '<p>예준이 기록(별·놀이 진행도·포켓몬 스티커)을 두 기기가 같이 써요.</p>' +
        '<p class="kksync-panel__counts"></p>' +
        '<p><strong class="kksync-panel__now"></strong></p>' +
        '<div class="kksync-panel__gate">' +
          '<span>부모님 확인: <b class="kksync-panel__q"></b> =</span>' +
          '<input class="kksync-panel__answer" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" aria-label="곱하기 답">' +
        '</div>' +
        '<p class="kksync-panel__err"></p>' +
        '<div class="kksync-panel__row">' +
          '<button type="button" class="kksync-btn kksync-btn--main" data-kksync="over">이 기기 기록으로 덮어쓰기</button>' +
        '</div>' +
        '<div class="kksync-panel__row">' +
          '<button type="button" class="kksync-btn kksync-btn--sub" data-kksync="pull">클라우드에서 다시 받기</button>' +
          '<button type="button" class="kksync-btn kksync-btn--sub" data-kksync="close">닫기</button>' +
        '</div>' +
        '<p class="kksync-note">덮어쓰기는 폰에서 먼저 열어 기록이 섞였을 때만 쓰세요. 지금 이 기기의 기록이 두 기기의 기준이 됩니다.</p>' +
      '</div>';
    panelEl.addEventListener('click', function (e) {
      if (e.target === panelEl || e.target.getAttribute('data-kksync') === 'close') closePanel();
      else if (e.target.getAttribute('data-kksync') === 'over') tryOverwrite();
      else if (e.target.getAttribute('data-kksync') === 'pull') tryPull();
    });
    document.body.appendChild(panelEl);
  }

  function openPanel() {
    buildBadge();
    if (!panelEl) return;
    var a = 3 + Math.floor(Math.random() * 7), b = 3 + Math.floor(Math.random() * 7);
    gateAnswer = a * b;
    var q = panelEl.querySelector('.kksync-panel__q');
    if (q) q.textContent = a + ' × ' + b;
    var inp = panelEl.querySelector('.kksync-panel__answer');
    if (inp) inp.value = '';
    var err = panelEl.querySelector('.kksync-panel__err');
    if (err) err.textContent = '';
    panelEl.hidden = false;
    updateBadgeText();
    setTimeout(function () { if (inp) { try { inp.focus(); } catch (e) { /* ignore */ } } }, 60);
  }

  function closePanel() {
    if (panelEl) panelEl.hidden = true;
  }

  function gateOk() {
    var inp = panelEl && panelEl.querySelector('.kksync-panel__answer');
    var err = panelEl && panelEl.querySelector('.kksync-panel__err');
    var val = parseInt(inp && inp.value ? inp.value.trim() : '', 10);
    if (val !== gateAnswer) {
      if (err) err.textContent = '정답이 아니에요! 다시 확인해 주세요.';
      return false;
    }
    if (err) err.textContent = '';
    return true;
  }

  function tryOverwrite() {
    if (!gateOk()) return;
    var err = panelEl.querySelector('.kksync-panel__err');
    if (err) err.textContent = '올리는 중…';
    uploadLocal(true).then(function (ok) {
      if (err) err.textContent = ok ? '이 기기 기록으로 맞췄어요 ✓' : '지금은 못 올렸어요. 잠시 뒤 다시 해 주세요.';
      updateBadgeText();
    });
  }

  function tryPull() {
    if (!gateOk()) return;
    var err = panelEl.querySelector('.kksync-panel__err');
    if (err) err.textContent = '받는 중…';
    fetch(DB_URL, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (snap) {
        if (!snap) { if (err) err.textContent = '클라우드가 아직 비었어요.'; return; }
        applyRoot(snap);
        if (err) err.textContent = '클라우드 기록으로 맞췄어요 ✓';
      })
      .catch(function () { if (err) err.textContent = '지금은 못 받았어요. 잠시 뒤 다시 해 주세요.'; });
  }

  /* ------------------------------------------------------------------ 시작 */

  function start() {
    hook();
    buildBadge();
    paintBadge();
    bootPromise = fetchAll(true).then(function (res) {
      booted = true;
      if (Object.keys(queue).length) return flush().then(function () { return res; });
      return res;
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') softRefresh();
    });
    window.addEventListener('focus', softRefresh);
    window.addEventListener('pagehide', function () { if (Object.keys(queue).length) flush(); });
    window.addEventListener('online', function () { setStatus('synced'); softRefresh(); if (Object.keys(queue).length) flush(); });
  }

  window.KkokkokSync = {
    version: VERSION,
    db: DB_URL,
    client: CLIENT,
    ready: function () { return cloudReady; },
    status: function () { return status; },
    lastSyncAt: function () { return lastSyncAt; },
    keys: syncKeys,
    isSyncKey: isSyncKey,
    push: function (key) { if (key) touched(key); else syncKeys().forEach(function (k) { queue[k] = 1; }); schedule(); },
    refresh: softRefresh,
    overwriteCloud: function () { return uploadLocal(true); },
    whenReady: function () { return (bootPromise || Promise.resolve()).then(function () { return !!booted; }); },
    flushNow: flushNow,
    isPokemonKey: isPokemonKey,
    panel: openPanel
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
