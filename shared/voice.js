/* 꼭꼭 놀이터 — 읽어 주는 목소리 한 곳에서 고르기 (한국어 여성 음성 우선).
 *
 * 놀이마다 안내 목소리는 직접 녹음한 mp3를 쓴다(games/<id>/voice/*.mp3, 포켓몬 이름은
 * pokemon-sticker의 cry/win 음원). 브라우저 음성 합성은 이름처럼 수가 너무 많아 녹음해 둘 수
 * 없는 낱말에만 쓰고, 그때 기기마다 다른 목소리 대신 늘 같은 밝고 부드러운 한국어 여성
 * 목소리가 나오게 여기서 한 번만 고른다. 기기의 음성 목록은 처음엔 비어 있다가
 * voiceschanged로 늦게 채워지므로, 그때까지 기다렸다가 다시 고른다.
 *
 *   KkokkokVoice.speak('피카츄!')        말하기 (rate .96 · pitch 1.08, 음악은 잠깐 낮춤)
 *   KkokkokVoice.voice()                 지금 고른 음성 (없으면 null)
 *   KkokkokVoice.name()                  고른 음성 이름 (확인·보고용)
 *   KkokkokVoice.onReady(function (v) {}) 목록이 준비되면 한 번
 *   KkokkokVoice.voices()                기기의 한국어 음성 전부 (디버그)
 */
(function () {
  'use strict';
  if (window.KkokkokVoice) return;

  var synth = window.speechSynthesis;
  var Utter = window.SpeechSynthesisUtterance;
  var canSpeak = !!(synth && Utter);

  var KO = /^ko([-_]|$)/i;
  // 여성·아이에게 읽어 주는 목소리: 이름에 이 낱말이 있으면 먼저
  var FEMALE = /female|woman|girl|child|kid|여성|yuna|sora|heami|sunhi|soonhi|jimin|jihye|seoyeon|yoona|nara|minji|jiwoo|eunji|hyejin|sujin|youngmi|eunjin|kyuri|nayoon/i;
  // 남성 목소리는 뒤로 (female 안의 'male'을 잡지 않도록 낱말 경계를 쓴다)
  var MALE = /(^|[^a-z])male([^a-z]|$)|(^|[^a-z])man([^a-z]|$)|남성|hyun|injoon|jihun|jaehyun|wavenet-c|wavenet-d|ko-kr-x-koc|ko-kr-x-kod/i;
  // 요즘 기기의 자연스러운 음성
  var NATURAL = /neural|natural|premium|enhanced|wavenet-a|wavenet-b|ko-kr-x-ism|ko-kr-x-kob|google|siri/i;
  var SAMSUNG = /samsung/i;

  var chosen = null, listed = [], readyOnce = false, waiters = [];
  var speakSeq = 0;   // 나중에 누른 읽기가 앞의 것을 이어받도록(취소된 발화의 늦은 콜백 무시)

  function all() {
    if (!canSpeak) return [];
    try { return synth.getVoices() || []; } catch (e) { return []; }
  }

  function score(v) {
    var name = String(v.name || '');
    var s = 0;
    if (FEMALE.test(name)) s += 60;
    if (MALE.test(name)) s -= 80;
    if (NATURAL.test(name)) s += 22;
    if (SAMSUNG.test(name)) s += 8;
    if (/^ko-KR$/i.test(String(v.lang || ''))) s += 6;
    // 기기 내장 음성을 먼저 고른다. 태블릿·웹뷰에서는 목록에만 있고 실제로는 소리가 나지 않는
    // 서버(네트워크) 음성이 흔해서, 또렷함보다 '확실히 들리는 쪽'을 앞세운다.
    if (v.localService === true) s += 8;
    else if (v.localService === false) s -= 4;
    if (v.default) s += 1;
    return s;
  }

  function pick() {
    listed = all().filter(function (v) { return KO.test(String(v.lang || '')) || /korean|한국/i.test(String(v.name || '')); });
    if (!listed.length) { chosen = null; return null; }
    var best = listed[0], bestScore = -Infinity;
    listed.forEach(function (v) {
      var s = score(v);
      if (s > bestScore) { bestScore = s; best = v; }
    });
    chosen = best;
    return chosen;
  }

  function flush() {
    if (!chosen) return;
    readyOnce = true;
    var ws = waiters.splice(0, waiters.length);
    ws.forEach(function (fn) { try { fn(chosen); } catch (e) { /* ignore */ } });
  }

  if (canSpeak) {
    pick();
    flush();
    var again = function () { pick(); flush(); };
    try { synth.addEventListener('voiceschanged', again); }
    catch (e) { synth.onvoiceschanged = again; }
    // 목록이 한 번도 안 채워지는 기기에서도 기다림이 끝나게
    setTimeout(again, 1200);
  }

  function duckMusic(ms) {
    try {
      var S = window.KkokkokShell;
      if (S && S.music && typeof S.music.duck === 'function') S.music.duck(ms);
    } catch (e) { /* ignore */ }
  }

  function speak(text, opt) {
    if (!canSpeak || !text) return false;
    opt = opt || {};
    var timeout = opt.timeout || Math.max(1800, String(text).length * 260);
    var done = false, guard = 0, seq = ++speakSeq;

    function end() {
      if (done) return; done = true;
      clearTimeout(guard);
      if (typeof opt.onEnd === 'function') { try { opt.onEnd(); } catch (e) { /* ignore */ } }
    }

    // withVoice=false 는 골라 둔 음성 객체가 오류를 낼 때의 2차 시도(기기 기본 한국어 음성)
    function start(withVoice) {
      if (done || seq !== speakSeq) return;   // 그사이 더 새 읽기가 들어왔으면 이건 버린다
      clearTimeout(guard);
      var u = new Utter(String(text));
      u.lang = opt.lang || 'ko-KR';
      u.rate = typeof opt.rate === 'number' ? opt.rate : 0.96;
      u.pitch = typeof opt.pitch === 'number' ? opt.pitch : 1.08;
      u.volume = typeof opt.volume === 'number' ? opt.volume : 1;
      if (withVoice) {
        var v = chosen || pick();
        if (v) u.voice = v;
      }
      u.onend = function () { end(); };
      u.onerror = function () {
        // 기기·브라우저에 따라 골라 둔 음성 객체가 오류를 내며 무음이 된다 — 그때는
        // 음성을 지정하지 않고 기기 기본 한국어 음성으로 한 번만 더 읽어 본다.
        if (withVoice) { start(false); return; }
        end();
      };
      guard = setTimeout(end, timeout);
      try { synth.speak(u); }
      catch (e) {
        if (withVoice) { start(false); return; }
        end();
      }
    }

    try {
      var busy = false;
      try { busy = !!(synth.speaking || synth.pending); } catch (e) { /* ignore */ }
      // 안드로이드 크롬·태블릿 웹뷰는 cancel() 직후 같은 틱에 speak() 하면 방금 넣은 발화까지
      // 취소되거나 TTS 큐가 멈춰 무음이 되므로, 읽을 것이 있을 때만 취소하고 한 박자 쉬어 말한다.
      if (busy) { try { synth.cancel(); } catch (e) { /* ignore */ } }
      if (synth.paused) { try { synth.resume(); } catch (e) { /* ignore */ } }
      duckMusic(timeout);
      if (busy) setTimeout(function () { start(true); }, 60);
      else start(true);
      return true;
    } catch (e) { end(); return false; }
  }

  window.KkokkokVoice = {
    available: function () { return canSpeak; },
    voice: function () { return chosen || pick(); },
    name: function () { var v = chosen || pick(); return v ? (v.name || '') + ' / ' + (v.lang || '') : ''; },
    voices: function () { return all().filter(function (v) { return KO.test(String(v.lang || '')); }).map(function (v) { return { name: v.name, lang: v.lang, local: !!v.localService, score: score(v) }; }); },
    speak: speak,
    onReady: function (fn) {
      if (typeof fn !== 'function') return;
      if (chosen) { try { fn(chosen); } catch (e) { /* ignore */ } return; }
      waiters.push(fn);
    }
  };
})();
