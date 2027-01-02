(() => {
  'use strict';

  const V = '20270102-16';
  const AUDIO_V = '20261226-5'; // 마지막으로 음원이 바뀐 버전 — 음원마다 바뀐 경우에만 catalog의 rev로 따로 올린다
  const GAP_MS = 1500;       // 동화 → 잘 자요 → 자장가 사이 1.5초 쉼
  const LULLABY_VOL = 0.45;  // 자장가가 동화보다 약 7dB 크므로 낮춰 재생
  const FADE_MS = 1500;      // 자장가 페이드인

  // 무료로 들을 수 있는 유일한 조합 (졸졸 기차 동화 + 벽난로 현악 자장가 · v15 변경)
  const FREE_STORY_ID = 'story-05-train';
  const FREE_LULLABY_ID = 'lullaby-05-rain-piano';

  // 비공개 방문·결제 통계 (지선님 전용, 일반 UI에는 노출하지 않는다)
  const CNT_API = 'https://abacus.jasoncameron.dev';
  const CNT_NS = 'agibam-github-io';

  // 실시간 아이 이름 끝 멘트 (Supabase Edge Function — 받침에 맞는 아/야를 서버가 고른다)
  const LIVE_OUTRO_API = 'https://ppiidimdbncxfkdbivzc.supabase.co/functions/v1/agibam-outro';
  const EXCLUDE_KEY = 'agibam.exclude_visit';
  const UNLOCK_KEY = 'agibam.unlocked';
  const OWNER_KEY = 'agibam.owner_unlock'; // 비공개 창 전용 — 이 기기 전체 잠금 해제(실제 결제와 구분)
  const STATS_AUTH_KEY = 'agibam.stats_auth';
  // 비밀번호는 평문 대신 해시로만 둔다 ("agibam-stats:" + 4자리 코드)
  const PASS_SHA256 = 'e398416c6a8a5d42ffc90006be5ae7417d40a1be030938eec83cf2babd785016';
  const PASS_FNV = 0xbf730259;

  /* ---------------- 안전 영역 (상태 표시줄 · 내비게이션 바 · 키보드) ----------------
   * CSS 의 --safe-top/--safe-bottom 기본값은 env(safe-area-inset-*) 이다. iOS(Safari·홈화면 PWA)에서는 그 값이
   * 제대로 오지만 Android WebView 는 늘 0px 이라, 안드로이드 앱에서는 네이티브가 알려 주는 값을 써야 한다.
   *  · v1.1.2+ 앱 : 네이티브가 실제 인셋을 AgibamNative.getInsets() 와 window.__agibamApplyInsets() 로 넣어 준다.
   *  · v1.1.0 · v1.1.1 앱(targetSdk 36 edge-to-edge) : WebView.setPadding 이 그리는 내용에는 적용되지 않아
   *    화면이 상태 표시줄 밑에서 시작하고, 뷰포트 높이가 실제 화면보다 상태 표시줄 높이만큼 길어진다.
   *    → UA 의 AgibamApp/1.1.x 를 보고 그 높이를 추정해 --safe-top · --apk-bottom-cut 으로 보정한다.
   *  · v1.1.0 이전 앱(targetSdk 34)은 시스템이 여백을 잡아 주므로 아무것도 하지 않는다.
   *  · 일반 모바일 브라우저는 env() 값을 그대로 쓴다.
   */
  const rootEl = document.documentElement;

  function setCssVar(name, px) {
    const n = Number(px);
    rootEl.style.setProperty(name, (isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0) + 'px');
  }

  function applyNativeInsets(l, t, r, b, kb) {
    rootEl.classList.add('native-insets');
    setCssVar('--safe-top', t);
    setCssVar('--safe-bottom', b);
    setCssVar('--safe-left', l);
    setCssVar('--safe-right', r);
    setCssVar('--kb', kb);
  }
  window.__agibamApplyInsets = applyNativeInsets;

  function envPx(prop) {
    try {
      const d = document.createElement('div');
      d.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:' + prop + ';';
      (document.body || rootEl).appendChild(d);
      const v = parseFloat(getComputedStyle(d).paddingTop) || 0;
      d.remove();
      return v;
    } catch (e) { return 0; }
  }

  function applyViewportFix() {
    const ua = navigator.userAgent || '';
    const m = /AgibamApp\/(\d+)\.(\d+)(?:\.(\d+))?/.exec(ua);
    if (!m) return;
    const N = window.AgibamNative;
    if (N && typeof N.getInsets === 'function') {
      try {
        const p = String(N.getInsets() || '').split(',').map((x) => Number(x));
        if (p.length >= 4) applyNativeInsets(p[0], p[1], p[2], p[3], p[4] || 0);
      } catch (e) {}
      return;
    }
    const ver = Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3] || 0);
    if (ver < 10100 || ver >= 10200) return;
    const envTop = envPx('env(safe-area-inset-top, 0px)');
    if (envTop >= 12) { setCssVar('--safe-top', envTop); return; }
    // 구 APK 의 뷰포트 높이(100dvh) = 실제 화면 높이 + WebView 에 준 padding-top.
    let cut = Math.round((window.innerHeight || 0) - ((window.screen && window.screen.height) || 0));
    if (!(cut >= 24 && cut <= 72)) cut = 48;
    setCssVar('--safe-top', cut);
    setCssVar('--apk-bottom-cut', cut);
    rootEl.classList.add('legacy-apk');
  }
  applyViewportFix();

  const KEY = {
    name: 'agibam.name',
    mode: 'agibam.mode',
    today: 'agibam.today',
    last: 'agibam.last',
    favs: 'agibam.favs',
    timerMin: 'agibam.timerMin',
    timerEndsAt: 'agibam.timerEndsAt',
  };

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }

  const store = {
    get(k, fallback) {
      try {
        const raw = localStorage.getItem(k);
        return raw == null ? fallback : JSON.parse(raw);
      } catch (e) { return fallback; }
    },
    set(k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
    },
  };

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const el = {
    onboard: $('#onboard'),
    main: $('#main'),
    fatal: $('#fatal'),
    nameForm: $('#name-form'),
    nameInput: $('#name-input'),
    nameBtn: $('#name-btn'),
    appTitle: $('#app-title'),
    timerBtn: $('#timer-btn'),
    timerText: $('#timer-text'),
    content: $('.content'),
    viewToday: $('#view-today'),
    viewLibrary: $('#view-library'),
    stageLabel: $('#stage-label'),
    starBtn: $('#star-btn'),
    starIcon: $('#star-icon'),
    storyTitleBtn: $('#story-title-btn'),
    storyTitle: $('#story-title'),
    artImgs: $$('.art-img'),
    lullabyTitleBtn: $('#lullaby-title-btn'),
    lullabyTitle: $('#lullaby-title'),
    progressFill: $('#progress-fill'),
    timeCur: $('#time-cur'),
    timeRemain: $('#time-remain'),
    prevBtn: $('#prev-btn'),
    playBtn: $('#play-btn'),
    playIcon: $('#play-icon'),
    nextBtn: $('#next-btn'),
    modeSeg: $('#mode-seg'),
    shuffleBtn: $('#shuffle-btn'),
    favList: $('#fav-list'),
    favEmpty: $('#fav-empty'),
    tabs: $$('.tab'),
    sheet: $('#sheet'),
    sheetTitle: $('#sheet-title'),
    sheetList: $('#sheet-list'),
    nameSheet: $('#name-sheet'),
    nameEditForm: $('#name-edit-form'),
    nameEditInput: $('#name-edit-input'),
    freeBadge: $('#free-badge'),
    storyArt: $('#story-art'),
    paywall: $('#paywall'),
    pwBuy: $('#pw-buy'),
    pwClose: $('#pw-close'),
    pwRestore: $('#pw-restore'),
    passSheet: $('#pass-sheet'),
    passForm: $('#pass-form'),
    passInput: $('#pass-input'),
    passError: $('#pass-error'),
    statsSheet: $('#stats-sheet'),
    stToday: $('#st-today'),
    stTotal: $('#st-total'),
    stInstall: $('#st-install'),
    stPaywall: $('#st-paywall'),
    stUnlock: $('#st-unlock'),
    stExclude: $('#st-exclude'),
    stExcludeState: $('#st-exclude-state'),
    stOwnerUnlock: $('#st-owner-unlock'),
    stRefresh: $('#st-refresh'),
    stClose: $('#st-close'),
    toast: $('#toast'),
    audio: $('#player'),
  };

  const audio = el.audio;

  let catalog = null;
  let gapTimer = null;
  let fadeTimer = null;
  let pendingAutoplay = false;
  let sheetKind = null;
  let swRegistered = false;
  let artSeq = 0;          // 삽화 전환 중복 방지 토큰
  let artTop = -1;         // 지금 맨 위에 보이는 삽화 레이어 index
  let toastTimer = null;
  let artTaps = [];        // 삽화 5번 탭 제스처용 타임스탬프
  let timerTick = null;    // 자동 종료 타이머 1초 갱신
  let sleepFadeTimer = null;
  let outroLoadTimer = null; // 실시간 끝 멘트 로드 실패 감시 (타임아웃 시 기본 멘트로 폴백)
  let prefetchedOutro = '';  // 미리 불러 둔 실시간 끝 멘트 이름
  let pendingPaywall = false; // 카탈로그를 불러오기 전에 #paywall 로 열린 경우

  const state = {
    name: '',
    mode: 'once',      // 'once' | 'repeat'
    story: 0,
    lullaby: 0,
    phase: 'idle',     // 'idle' | 'story' | 'gap' | 'outro' | 'lullaby'
    pending: null,     // gap 다음 단계 ('outro' | 'lullaby')
    playing: false,
    favs: [],
    tab: 'today',
    artIdx: -1,       // 지금 보이는 동화 삽화의 index
    unlocked: false,  // 3,900원 결제(또는 복원)로 전체 해금
    timerMin: 0,      // 자동 종료 타이머 선택값 (0 | 15 | 30 | 60)
    timerEndsAt: 0,   // 자동 종료 시각(ms)
    liveOutroFail: null, // 실시간 끝 멘트를 못 받아온 이름 (기본 멘트로 폴백)
  };

  /* ---------------- utilities ---------------- */

  function localDate() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function fmt(sec) {
    const t = Math.max(0, Math.round(Number(sec) || 0));
    return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
  }

  function withI(name) {
    const last = name[name.length - 1];
    if (!last) return name;
    const code = last.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) {
      return ((code - 0xAC00) % 28 !== 0) ? name + '이' : name;
    }
    return name;
  }

  // 이름 1~2명 파싱 — 쉼표(,) · 가운뎃점(·) · 슬래시(/) · 공백으로 구분한다 (예: "유안, 유담" → ["유안", "유담"]).
  // Edge Function(agibam-outro) · Android PlaybackService 와 같은 규칙 — 최대 2명, 이름마다 한글/영문/숫자만 10자.
  const NAME_SPLIT = /[,\uFF0C\u00B7\u30FB\u2027\u318D\u2022\u22C5\/\s]+/;
  function parseNames(raw) {
    const s = String(raw == null ? '' : raw).normalize('NFC').replace(/<[^>]*>/g, ' ').trim();
    if (!s) return [];
    const out = [];
    s.split(NAME_SPLIT).forEach((tok) => {
      const n = Array.from(tok.replace(/[^\uAC00-\uD7A3\u3131-\u318E\u1100-\u11FFA-Za-z0-9]/g, '')).slice(0, 10).join('');
      if (n && out.indexOf(n) < 0 && out.length < 2) out.push(n);
    });
    return out;
  }

  // 끝 멘트 호칭 — 받침 있으면 "아", 없으면 "야" (영문: 모음으로 끝나면 "야")
  function vocativeOf(name) {
    const chars = Array.from(String(name || ''));
    const last = chars[chars.length - 1];
    if (!last) return '';
    const code = last.codePointAt(0) || 0;
    if (code >= 0xAC00 && code <= 0xD7A3) return name + (((code - 0xAC00) % 28 !== 0) ? '아' : '야');
    if (/[A-Za-z]/.test(last)) return name + (/[aeiouAEIOU]/.test(last) ? '야' : '아');
    return name + '야';
  }

  function vocativesFor(name) {
    return parseNames(name).map(vocativeOf).join(', ');
  }

  function displayName() {
    const names = parseNames(state.name);
    if (!names.length) return '아기밤';
    if (names.length === 1) return withI(names[0]) + '의 아기밤';
    return names.join('·') + '의 아기밤';
  }

  function itemFor(phase) {
    if (phase === 'story') return catalog.stories[state.story];
    if (phase === 'lullaby') return catalog.lullabies[state.lullaby];
    return outroFor(state.name);
  }

  function normalizeName(s) {
    return String(s || '').replace(/\s+/g, '').trim();
  }

  // 이름 맞춤 끝 멘트 — 유담·다미는 미리 녹음한 MP3(1명일 때만), 그 외 1~2명은 실시간 끝 멘트, 이름이 없으면 기본 멘트
  function personalOutroFor(name) {
    const list = (catalog && catalog.outroPersonal) || [];
    const names = parseNames(name);
    if (names.length === 1) {
      const key = normalizeName(names[0]);
      const hit = list.find((o) => {
        const ns = Array.isArray(o.names) ? o.names : [o.name];
        return ns.some((n) => normalizeName(n) === key);
      });
      if (hit) return hit;
    }
    return null;
  }

  function liveOutroUrl(name) {
    return LIVE_OUTRO_API + '?name=' + encodeURIComponent(name);
  }

  function outroFor(name) {
    const hit = personalOutroFor(name);
    if (hit) return hit;
    const n = String(name || '').trim();
    if (n && state.liveOutroFail !== normalizeName(n)) {
      const voc = vocativesFor(n);
      return { id: 'outro-live', title: '끝 멘트', file: '', live: true, name: n, seconds: 6, description: (voc ? voc + ', ' : '') + '이제 꿈나라로 떠날 시간이에요. 잘 자요~' };
    }
    return catalog.outro;
  }

  // 실시간 끝 멘트를 미리 한 번 불러 브라우저·CDN 캐시에 올려 둔다 (실패해도 조용히 무시)
  function prefetchOutro(name) {
    const n = String(name || '').trim();
    if (!n || !catalog) return;
    if (personalOutroFor(n)) return;
    if (prefetchedOutro === n) return;
    prefetchedOutro = n;
    try {
      fetch(liveOutroUrl(n), { mode: 'cors', credentials: 'omit' }).catch(() => {});
    } catch (e) {}
  }

  function clearOutroLoadTimer() {
    if (outroLoadTimer) { clearTimeout(outroLoadTimer); outroLoadTimer = null; }
  }

  function audioUrl(item) {
    if (item && item.live) return liveOutroUrl(item.name);
    return 'audio/' + item.file + '?v=' + (item.rev || AUDIO_V);
  }

  function storyImage(story) {
    return (story && (story.image || ('images/' + story.id + '.webp'))) || '';
  }

  /* ---------------- 무료 조합 · 잠금 ---------------- */

  function freeStoryIdx() {
    const i = catalog ? catalog.stories.findIndex((s) => s.id === FREE_STORY_ID) : -1;
    return i >= 0 ? i : 0;
  }

  function freeLullabyIdx() {
    const i = catalog ? catalog.lullabies.findIndex((l) => l.id === FREE_LULLABY_ID) : -1;
    return i >= 0 ? i : 0;
  }

  function isFreeCombo(s, l) {
    return s === freeStoryIdx() && l === freeLullabyIdx();
  }

  function isLockedCombo(s, l) {
    return !state.unlocked && !isFreeCombo(s, l);
  }

  /* ---------------- 동화 삽화 ---------------- */

  function setStoryArt(idx) {
    if (!catalog || !el.artImgs.length) return;
    if (idx === state.artIdx) return;
    const story = catalog.stories[idx];
    if (!story) return;
    const src = storyImage(story);
    const layers = el.artImgs;
    const top = artTop >= 0 ? layers[artTop] : null;
    state.artIdx = idx;

    // 지금 보이는 삽화면 진행 중이던 전환만 취소하고 끝
    if (top && top.getAttribute('src') === src) {
      artSeq++;
      layers.forEach((im) => {
        if (im === top) return;
        im.onload = null;
        im.onerror = null;
        im.classList.remove('on');
        im.removeAttribute('src');
        im.style.zIndex = '';
      });
      top.style.zIndex = '';
      return;
    }

    const seq = ++artSeq;
    const next = layers.find((im) => im !== top) || layers[0];
    if (!next) return;

    const reveal = () => {
      if (seq !== artSeq) return;
      next.onload = null;
      next.onerror = null;
      next.style.zIndex = '2';
      if (top) top.style.zIndex = '1';
      next.classList.add('on');
      artTop = layers.indexOf(next);
      // 새 삽화가 완전히 덮은 뒤에 이전 삽화를 내린다
      setTimeout(() => {
        if (seq !== artSeq) return;
        layers.forEach((im) => {
          if (im === next) return;
          im.classList.remove('on');
          im.removeAttribute('src');
          im.style.zIndex = '';
        });
        next.style.zIndex = '';
      }, 950);
    };

    next.classList.remove('on');
    next.onload = reveal;
    next.onerror = reveal;
    next.setAttribute('src', src);
    if (next.complete && next.naturalWidth > 0) reveal();
  }

  function preloadStoryArt() {
    if (!catalog) return;
    catalog.stories.forEach((s) => {
      const im = new Image();
      im.src = storyImage(s);
    });
  }

  function validIndices(v) {
    return !!v && Number.isInteger(v.story) && Number.isInteger(v.lullaby) &&
      v.story >= 0 && v.story < catalog.stories.length &&
      v.lullaby >= 0 && v.lullaby < catalog.lullabies.length;
  }

  /* ---------------- 오늘의 조합 ---------------- */

  function saveToday() {
    store.set(KEY.today, { date: localDate(), story: state.story, lullaby: state.lullaby });
  }

  function recordLast() {
    store.set(KEY.last, { story: state.story, lullaby: state.lullaby, ts: Date.now() });
    saveToday();
  }

  function randomCombo(excludeStory, excludeLullaby) {
    const sPool = catalog.stories.map((_, i) => i).filter((i) => i !== excludeStory);
    const lPool = catalog.lullabies.map((_, i) => i).filter((i) => i !== excludeLullaby);
    const sp = sPool.length ? sPool : catalog.stories.map((_, i) => i);
    const lp = lPool.length ? lPool : catalog.lullabies.map((_, i) => i);
    return {
      story: sp[Math.floor(Math.random() * sp.length)],
      lullaby: lp[Math.floor(Math.random() * lp.length)],
    };
  }

  function initToday() {
    // 잠금 상태에서는 항상 무료 조합으로 시작해 누구나 바로 들을 수 있게 한다
    if (!state.unlocked) {
      state.story = freeStoryIdx();
      state.lullaby = freeLullabyIdx();
      saveToday();
      return;
    }
    const last = store.get(KEY.last, null);
    const today = store.get(KEY.today, null);
    if (validIndices(today) && today.date === localDate()) {
      state.story = today.story;
      state.lullaby = today.lullaby;
      return;
    }
    // 어제/직전에 들은 동화·자장가는 오늘 자동 추천에서 제외
    const ex = validIndices(last) ? last : { story: -1, lullaby: -1 };
    const c = randomCombo(ex.story, ex.lullaby);
    state.story = c.story;
    state.lullaby = c.lullaby;
    saveToday();
  }

  /* ---------------- 사운드 엔진 ---------------- */

  function clearFade() {
    if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null; }
  }

  function fadeVolume(from, to, ms) {
    clearFade();
    const t0 = performance.now();
    try { audio.volume = from; } catch (e) {}
    fadeTimer = setInterval(() => {
      const t = Math.min(1, (performance.now() - t0) / ms);
      try { audio.volume = from + (to - from) * t; } catch (e) {}
      if (t >= 1) {
        clearFade();
        try { audio.volume = to; } catch (e) {}
      }
    }, 40);
  }

  function stopGapTimer() {
    if (gapTimer) { clearTimeout(gapTimer); gapTimer = null; }
  }

  function clearGap() {
    stopGapTimer();
    state.pending = null;
  }

  async function loadAndPlay(phase) {
    clearGap();
    clearFade();
    clearOutroLoadTimer();
    state.phase = phase;
    const item = itemFor(phase);
    if (phase === 'story') prefetchOutro(state.name);
    try {
      audio.pause();
      audio.src = audioUrl(item);
      audio.loop = (phase === 'lullaby' && state.mode === 'repeat');
      audio.volume = (phase === 'lullaby') ? 0 : 1;
    } catch (e) {}
    if (phase === 'outro' && item && item.live) {
      const liveName = item.name;
      outroLoadTimer = setTimeout(() => {
        outroLoadTimer = null;
        if (state.phase !== 'outro' || state.liveOutroFail === normalizeName(liveName)) return;
        if (audio.readyState < 2) {
          // 실시간 끝 멘트 응답이 너무 늦으면 기본 끝 멘트로 폴백
          state.liveOutroFail = normalizeName(liveName);
          loadAndPlay('outro');
        }
      }, 9000);
    }
    if (phase === 'story') recordLast();
    updateMediaMeta();
    updateUI();
    try {
      await audio.play();
    } catch (e) {
      // 자동재생이 막히면(제스처 없음) 일시정지 상태로 두고 재생 버튼을 누르면 이어서 재생
    }
    state.playing = !audio.paused;
    if (state.playing && phase === 'lullaby' && state.phase === 'lullaby') {
      fadeVolume(0, LULLABY_VOL, FADE_MS);
    }
    updateMediaMeta();
    updateUI();
  }

  function stopToIdle() {
    clearGap();
    clearFade();
    clearOutroLoadTimer();
    state.phase = 'idle';
    state.playing = false;
    try {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    } catch (e) {}
  }

  function finish() {
    stopToIdle();
    updateMediaMeta();
    updateUI();
  }

  function goToGap(next) {
    state.phase = 'gap';
    state.pending = next;
    state.playing = true;
    stopGapTimer();
    clearFade();
    updateMediaMeta();
    updateUI();
    gapTimer = setTimeout(() => {
      gapTimer = null;
      if (state.phase !== 'gap' || !state.playing) return;
      const target = state.pending;
      if (target) loadAndPlay(target);
    }, GAP_MS);
  }

  function pause() {
    if (state.phase === 'gap') {
      stopGapTimer(); // pending 유지: 다시 재생하면 다음 단계부터
      state.playing = false;
      updateMediaMeta();
      updateUI();
      return;
    }
    if (state.phase === 'idle') return;
    clearFade();
    try { audio.pause(); } catch (e) {}
    if (state.phase === 'lullaby') { try { audio.volume = LULLABY_VOL; } catch (e) {} }
    state.playing = false;
    updateMediaMeta();
    updateUI();
  }

  async function resume() {
    if (state.phase === 'gap' && state.pending) {
      await loadAndPlay(state.pending);
      return;
    }
    if (state.phase === 'idle' || !audio.getAttribute('src')) {
      await loadAndPlay('story');
      return;
    }
    try {
      await audio.play();
      if (state.phase === 'lullaby' && audio.volume < LULLABY_VOL) {
        try { audio.volume = LULLABY_VOL; } catch (e) {}
      }
    } catch (e) {}
    state.playing = !audio.paused;
    updateMediaMeta();
    updateUI();
  }

  function togglePlay() {
    if (state.playing) pause();
    else resume();
  }

  function nextTrack() {
    const p = state.phase;
    if (p === 'idle') { loadAndPlay('story'); return; }
    if (p === 'story') { loadAndPlay('outro'); return; }
    if (p === 'gap') {
      if (state.pending === 'outro') loadAndPlay('outro');
      else if (state.pending === 'lullaby') loadAndPlay('lullaby');
      return;
    }
    if (p === 'outro') { loadAndPlay('lullaby'); return; }
    if (p === 'lullaby') { finish(); return; }
  }

  function prevTrack() {
    const p = state.phase;
    if (p === 'idle' || p === 'story') { loadAndPlay('story'); return; }
    if (p === 'outro') { loadAndPlay('story'); return; }
    if (p === 'lullaby') { loadAndPlay('outro'); return; }
    if (p === 'gap') {
      if (state.pending === 'lullaby') loadAndPlay('outro');
      else loadAndPlay('story');
      return;
    }
  }

  function applyCombo(story, lullaby, opts = {}) {
    if (isLockedCombo(story, lullaby)) { openPaywall(); return false; }
    const prev = { story: state.story, lullaby: state.lullaby, phase: state.phase, playing: state.playing, pending: state.pending };
    if (story === state.story && lullaby === state.lullaby && !opts.force) {
      updateUI();
      return true;
    }
    state.story = story;
    state.lullaby = lullaby;
    saveToday();
    if (opts.play) { loadAndPlay('story'); return true; }

    if (story !== prev.story) {
      if (prev.playing) loadAndPlay('story');
      else { stopToIdle(); updateMediaMeta(); updateUI(); }
      return true;
    }
    // 자장가만 바뀜 (새 순서: 동화 → 잘 자요 → 자장가라서 자장가가 마지막 단계)
    if (prev.playing) {
      if (prev.phase === 'lullaby' || (prev.phase === 'gap' && prev.pending === 'lullaby')) {
        loadAndPlay('lullaby');
      } else {
        updateMediaMeta();
        updateUI();
      }
    } else {
      if (prev.phase === 'lullaby' || (prev.phase === 'gap' && prev.pending === 'lullaby')) {
        stopToIdle();
      }
      updateMediaMeta();
      updateUI();
    }
    return true;
  }

  function shuffle() {
    const c = randomCombo(state.story, state.lullaby);
    if (isLockedCombo(c.story, c.lullaby)) { openPaywall(); return; }
    applyCombo(c.story, c.lullaby, { force: true });
  }

  function setMode(mode) {
    state.mode = (mode === 'repeat') ? 'repeat' : 'once';
    store.set(KEY.mode, state.mode);
    audio.loop = (state.phase === 'lullaby' && state.mode === 'repeat');
    updateUI();
  }

  /* ---------------- 별표 · 보관함 ---------------- */

  function isFav(s, l) {
    return state.favs.some((f) => f.s === s && f.l === l);
  }

  function toggleFav() {
    const s = state.story, l = state.lullaby;
    if (isFav(s, l)) {
      state.favs = state.favs.filter((f) => !(f.s === s && f.l === l));
    } else {
      state.favs.push({ s, l, ts: Date.now() });
    }
    store.set(KEY.favs, state.favs);
    el.starBtn.classList.remove('pop');
    void el.starBtn.offsetWidth;
    el.starBtn.classList.add('pop');
    updateUI();
    renderLibrary();
  }

  function renderLibrary() {
    el.favList.innerHTML = '';
    const list = state.favs.filter((f) => validIndices({ story: f.s, lullaby: f.l })).slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
    el.favEmpty.hidden = list.length > 0;
    list.forEach((f) => {
      const story = catalog.stories[f.s];
      const lul = catalog.lullabies[f.l];
      const locked = isLockedCombo(f.s, f.l);
      const li = document.createElement('li');
      li.className = 'fav' + (locked ? ' locked' : '');
      li.dataset.s = String(f.s);
      li.dataset.l = String(f.l);

      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'fav-main';
      main.setAttribute('aria-label', story.title + (locked ? ' 잠김' : ' 재생'));

      const thumb = document.createElement('span');
      thumb.className = 'fav-thumb';
      const thumbImg = document.createElement('img');
      thumbImg.src = storyImage(story);
      thumbImg.alt = '';
      thumbImg.draggable = false;
      thumbImg.loading = 'lazy';
      const play = document.createElement('span');
      play.className = 'fav-play';
      play.innerHTML = '<svg><use href="#i-play"/></svg>';
      thumb.appendChild(thumbImg);
      thumb.appendChild(play);

      const text = document.createElement('span');
      text.className = 'fav-text';
      const titleRow = document.createElement('span');
      titleRow.className = 'fav-title-row';
      const title = document.createElement('span');
      title.className = 'fav-title';
      title.textContent = story.title;
      titleRow.appendChild(title);
      if (locked) {
        const lk = document.createElement('span');
        lk.className = 'fav-lock';
        lk.innerHTML = '<svg><use href="#i-lock"/></svg>';
        titleRow.appendChild(lk);
      } else if (isFreeCombo(f.s, f.l)) {
        const fb = document.createElement('span');
        fb.className = 'fav-free';
        fb.textContent = '무료';
        titleRow.appendChild(fb);
      }
      const sub = document.createElement('span');
      sub.className = 'fav-sub';
      sub.innerHTML = '<svg><use href="#i-note"/></svg>';
      const subText = document.createElement('span');
      subText.textContent = lul.title;
      sub.appendChild(subText);
      text.appendChild(titleRow);
      text.appendChild(sub);
      main.appendChild(thumb);
      main.appendChild(text);

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'fav-del';
      del.setAttribute('aria-label', '삭제');
      del.innerHTML = '<svg><use href="#i-trash"/></svg>';

      li.appendChild(main);
      li.appendChild(del);
      el.favList.appendChild(li);
    });
  }

  function playFav(s, l) {
    if (isLockedCombo(s, l)) { openPaywall(); return; }
    applyCombo(s, l, { force: true, play: true });
    switchTab('today');
    scrollToday();
  }

  function removeFav(s, l) {
    state.favs = state.favs.filter((f) => !(f.s === s && f.l === l));
    store.set(KEY.favs, state.favs);
    updateUI();
    renderLibrary();
  }

  /* ---------------- UI ---------------- */

  function updateUI() {
    if (!catalog) return;
    const story = catalog.stories[state.story];
    const lul = catalog.lullabies[state.lullaby];
    const p = state.phase;

    const dn = displayName();
    el.appTitle.textContent = dn;
    // 두 아이 이름("유안·유담의 아기밤")처럼 긴 제목은 타이머 버튼과 겹치지 않게 살짝 작게
    el.nameBtn.classList.toggle('long', dn.length >= 9);

    el.storyTitle.textContent = story.title;
    el.lullabyTitle.textContent = lul.title;
    setStoryArt(state.story);

    let label = '오늘의 잠자리 동화';
    if (p === 'lullaby' || (p === 'gap' && state.pending === 'lullaby')) label = '자장가';
    else if (p === 'outro' || (p === 'gap' && state.pending === 'outro')) label = '잘 자요';
    el.stageLabel.textContent = label;

    el.storyTitleBtn.classList.toggle('on', p === 'story');
    el.lullabyTitleBtn.classList.toggle('on', p === 'lullaby');

    // 진행 바 · 시간
    let cur = 0, total = 0;
    if (p === 'idle') {
      total = story.seconds;
    } else if (p === 'gap') {
      total = itemFor(state.pending).seconds;
    } else {
      const d = audio.duration;
      total = (isFinite(d) && d > 0) ? d : itemFor(p).seconds;
      cur = audio.currentTime || 0;
    }
    const progress = total > 0 ? Math.min(1, Math.max(0, cur / total)) : 0;
    el.progressFill.style.width = (progress * 100).toFixed(2) + '%';
    el.timeCur.textContent = fmt(cur);
    el.timeRemain.textContent = '-' + fmt(Math.max(0, total - cur));

    // 재생 버튼
    el.playBtn.classList.toggle('is-playing', state.playing);
    el.playBtn.setAttribute('aria-label', state.playing ? '일시정지' : '재생');
    el.playIcon.setAttribute('href', state.playing ? '#i-pause' : '#i-play');

    // 1회 / 반복
    $$('button', el.modeSeg).forEach((b) => {
      const on = b.dataset.mode === state.mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });

    // 별표
    const fav = isFav(state.story, state.lullaby);
    el.starBtn.classList.toggle('on', fav);
    el.starBtn.setAttribute('aria-pressed', fav ? 'true' : 'false');
    el.starIcon.setAttribute('href', fav ? '#i-star-fill' : '#i-star');

    // 무료 배지 · 셔플 자물쇠
    el.freeBadge.hidden = !isFreeCombo(state.story, state.lullaby);
    el.shuffleBtn.classList.toggle('locked', !state.unlocked);
  }

  function updateMediaMeta() {
    if (!('mediaSession' in navigator) || !catalog) return;
    const ms = navigator.mediaSession;
    const p = state.phase;
    let title, artist;
    if (p === 'lullaby' || (p === 'gap' && state.pending === 'lullaby')) {
      title = catalog.lullabies[state.lullaby].title;
      artist = '아기밤 · 자장가';
    } else if (p === 'outro' || (p === 'gap' && state.pending === 'outro')) {
      title = '잘 자요';
      artist = '아기밤';
    } else {
      title = catalog.stories[state.story].title;
      artist = '아기밤 · 동화';
    }
    try {
      ms.metadata = new MediaMetadata({
        title,
        artist,
        album: displayName(),
        artwork: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      });
      ms.playbackState = state.playing ? 'playing' : (p === 'idle' ? 'none' : 'paused');
    } catch (e) {}
    updatePositionState();
  }

  function updatePositionState() {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    try {
      const d = audio.duration;
      if (isFinite(d) && d > 0) {
        navigator.mediaSession.setPositionState({
          duration: d,
          playbackRate: 1,
          position: Math.min(audio.currentTime || 0, d),
        });
      }
    } catch (e) {}
  }

  function showMain() {
    el.onboard.hidden = true;
    el.fatal.hidden = true;
    el.main.hidden = false;
    updateUI();
    updateMediaMeta();
  }

  function showOnboard() {
    el.main.hidden = true;
    el.fatal.hidden = true;
    el.onboard.hidden = false;
    el.nameInput.value = '';
  }

  function switchTab(tab) {
    state.tab = tab === 'library' ? 'library' : 'today';
    el.viewToday.hidden = state.tab !== 'today';
    el.viewLibrary.hidden = state.tab !== 'library';
    el.tabs.forEach((t) => t.classList.toggle('on', t.dataset.tab === state.tab));
    if (state.tab === 'library') renderLibrary();
  }

  function scrollToday() {
    el.content && (el.content.scrollTop = 0);
  }

  /* ---------------- 시트 ---------------- */

  function openPicker(kind) {
    sheetKind = kind;
    el.sheetTitle.textContent = kind === 'story' ? '동화 고르기' : '자장가 고르기';
    const items = kind === 'story' ? catalog.stories : catalog.lullabies;
    const current = kind === 'story' ? state.story : state.lullaby;
    el.sheetList.innerHTML = '';
    items.forEach((it, i) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sheet-item' + (i === current ? ' on' : '');
      b.dataset.idx = String(i);

      if (kind === 'story') {
        const thumb = document.createElement('img');
        thumb.className = 'si-thumb';
        thumb.src = storyImage(it);
        thumb.alt = '';
        thumb.draggable = false;
        b.appendChild(thumb);
      }

      const t = document.createElement('span');
      t.className = 'si-title';
      t.textContent = it.title;

      const right = document.createElement('span');
      right.className = 'si-right';
      const freeIdx = kind === 'story' ? freeStoryIdx() : freeLullabyIdx();
      const locked = !state.unlocked && i !== freeIdx;
      if (locked) {
        const lk = document.createElement('span');
        lk.className = 'si-lock';
        lk.innerHTML = '<svg><use href="#i-lock"/></svg>';
        right.appendChild(lk);
      } else if (i === freeIdx) {
        const fb = document.createElement('span');
        fb.className = 'si-free';
        fb.textContent = '무료';
        right.appendChild(fb);
      }
      const dur = document.createElement('span');
      dur.className = 'si-dur';
      dur.textContent = fmt(it.seconds);
      const check = document.createElement('span');
      check.className = 'si-check';
      check.innerHTML = '<svg width="19" height="19"><use href="#i-check"/></svg>';
      right.appendChild(dur);
      right.appendChild(check);

      b.appendChild(t);
      b.appendChild(right);
      li.appendChild(b);
      el.sheetList.appendChild(li);
    });
    el.sheet.hidden = false;
  }

  function closeSheet() {
    el.sheet.hidden = true;
    sheetKind = null;
  }

  function openNameSheet() {
    el.nameEditInput.value = state.name;
    el.nameSheet.hidden = false;
    setTimeout(() => { try { el.nameEditInput.focus(); el.nameEditInput.select(); } catch (e) {} }, 60);
  }

  function closeNameSheet() { el.nameSheet.hidden = true; }

  function saveName(raw) {
    const names = parseNames(raw);
    if (!names.length) return false;
    const name = names.join(', ');
    if (state.name !== name) state.liveOutroFail = null;
    state.name = name;
    store.set(KEY.name, name);
    prefetchOutro(name);
    return true;
  }

  /* ---------------- 3,900원 결제 잠금 · 해금 ---------------- */

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    el.toast.classList.remove('on');
    void el.toast.offsetWidth;
    el.toast.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.hidden = true; }, 2800);
  }

  function billing() {
    const B = window.AgibamBilling;
    return (B && typeof B === 'object') ? B : null;
  }

  function openPaywall() {
    if (state.unlocked || !catalog) return;
    el.paywall.hidden = false;
    countPaywallView();
  }

  function closePaywall() { el.paywall.hidden = true; }

  function onBuy() {
    const B = billing();
    if (B && typeof B.purchase === 'function') {
      try { B.purchase(); } catch (e) {}
      return;
    }
    showToast('Google Play 앱에서 1회 결제 후 바로 열려요.');
  }

  function onRestore() {
    const B = billing();
    if (B && typeof B.restore === 'function') {
      try { B.restore(); } catch (e) {}
      return;
    }
    showToast('Google Play 앱에서 구매 복원을 할 수 있어요.');
  }

  // Android 위젯·재생 서비스 관찰 스크립트가 있으면 상태를 바로 밀어 준다 (일반 브라우저에서는 아무 일도 없음)
  function pushWidgetSync() {
    try {
      if (typeof window.__agibamPush === 'function') window.__agibamPush(true);
    } catch (e) {}
  }

  function ownerUnlockOn() { return lsGet(OWNER_KEY) === '1'; }

  // 실제 Google Play 결제 상태 (Android 브리지가 있을 때만 true/false, 브라우저는 false)
  function billingUnlocked() {
    const B = billing();
    if (B && typeof B.isUnlocked === 'function') {
      try { return !!B.isUnlocked(); } catch (e) {}
    }
    return false;
  }

  function applyUnlockState() {
    state.unlocked = ownerUnlockOn() || lsGet(UNLOCK_KEY) === '1';
    if (state.unlocked) closePaywall();
    if (catalog && !state.unlocked && isLockedCombo(state.story, state.lullaby)) {
      state.story = freeStoryIdx();
      state.lullaby = freeLullabyIdx();
      saveToday();
      stopToIdle();
    }
    if (catalog) { updateUI(); updateMediaMeta(); renderLibrary(); }
    updateOwnerUnlockUI();
    pushWidgetSync();
  }

  // Android 앱 결제 완료·복원 시 호출하는 콜백 (일반 화면에는 우회 버튼을 두지 않는다)
  // 대표 기기 전체 잠금 해제(OWNER_KEY) 중에는 결제 상태가 false 로 와도 해금을 유지한다.
  function setUnlocked(on) {
    const was = state.unlocked;
    if (on) lsSet(UNLOCK_KEY, '1');
    else lsDel(UNLOCK_KEY);
    applyUnlockState();
    // 결제 완료 통계는 실제 결제가 새로 열렸을 때만 센다 (대표 해제 토글은 절대 세지 않음)
    if (on && !was && state.unlocked) countOnce('unlocks-total', 'agibam.counted.unlock');
  }

  // 비공개 창(비밀번호 3712) 전용 토글 — 이 기기에서만 100조합·셔플·보관함을 전체 해금한다.
  function setOwnerUnlock(on) {
    if (on) lsSet(OWNER_KEY, '1');
    else lsDel(OWNER_KEY);
    // 끌 때 실제 Google Play 결제가 확인되면 그 해금은 유지한다
    if (!on && billingUnlocked()) lsSet(UNLOCK_KEY, '1');
    applyUnlockState();
  }

  window.agibamSetUnlocked = function (v) { setUnlocked(!!v); };

  // Android 위젯(잠긴 버튼 · 셔플 등)에서 앱을 #paywall 로 열거나 이 함수를 부를 때 결제 시트를 바로 띄운다
  window.agibamOpenPaywall = function () {
    if (state.unlocked) return;
    if (!catalog) { pendingPaywall = true; return; }
    openPaywall();
  };

  function consumePaywallHash() {
    if (location.hash !== '#paywall') return;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    window.agibamOpenPaywall();
  }

  /* ---------------- 비공개 방문·결제 통계 ---------------- */

  function kstDay() {
    const d = new Date(Date.now() + 9 * 3600 * 1000);
    return d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0');
  }

  function visitExcluded() { return lsGet(EXCLUDE_KEY) === '1'; }

  function setExclude(on) {
    if (on) lsSet(EXCLUDE_KEY, '1');
    else lsDel(EXCLUDE_KEY);
  }

  async function cntHit(key) {
    try {
      const r = await fetch(CNT_API + '/hit/' + CNT_NS + '/' + encodeURIComponent(key), { cache: 'no-store', credentials: 'omit' });
      if (!r.ok) return null;
      const j = await r.json();
      return (j && typeof j.value === 'number') ? j.value : null;
    } catch (e) { return null; }
  }

  async function cntGet(key) {
    try {
      const r = await fetch(CNT_API + '/get/' + CNT_NS + '/' + encodeURIComponent(key), { cache: 'no-store', credentials: 'omit' });
      if (r.status === 404) {
        // 아직 한 번도 없었던 카운터는 0으로 시작한다 (없을 때만 새로 만들어 둔다)
        try {
          await fetch(CNT_API + '/create/' + CNT_NS + '/' + encodeURIComponent(key) + '?initializer=0', { cache: 'no-store', credentials: 'omit' });
        } catch (e) {}
        return 0;
      }
      if (!r.ok) return null;
      const j = await r.json();
      return (j && typeof j.value === 'number') ? j.value : null;
    } catch (e) { return null; }
  }

  // 기기당 한 번만 세는 카운터 (로컬 표시가 저장된 뒤에만 실제로 올린다)
  function countOnce(key, flagKey) {
    if (visitExcluded()) return;
    if (lsGet(flagKey) === '1') return;
    cntHit(key).then((v) => { if (v !== null) lsSet(flagKey, '1'); });
  }

  function countVisit() {
    if (visitExcluded()) return;
    const day = kstDay();
    // 누적 방문: 기기당 1회
    countOnce('visitors-total', 'agibam.counted.total');
    // 오늘 방문: 기기당 하루 1회 (한국 시간 기준)
    if (lsGet('agibam.counted.day') !== day) {
      lsSet('agibam.counted.day', day);
      cntHit('visitors-' + day).then((v) => {
        if (v === null && lsGet('agibam.counted.day') === day) lsDel('agibam.counted.day');
      });
    }
    // 앱 실행(추정 다운로드): Android WebView(앱)에서 기기당 1회
    const isApp = !!window.AgibamBilling || /AgibamApp|wv/i.test(navigator.userAgent || '');
    if (isApp) countOnce('app-installs-total', 'agibam.counted.install');
  }

  function countPaywallView() {
    if (visitExcluded()) return;
    if (ssGet('agibam.counted.paywall') === '1') return;
    ssSet('agibam.counted.paywall', '1');
    cntHit('paywall-views-total');
  }

  const statText = (n, unit) => (n === null || n === undefined) ? '—' : (Number(n).toLocaleString('ko-KR') + unit);

  async function loadStats() {
    const dayKey = 'visitors-' + kstDay();
    el.stToday.textContent = '…';
    el.stTotal.textContent = '…';
    el.stInstall.textContent = '…';
    el.stPaywall.textContent = '…';
    el.stUnlock.textContent = '…';
    const [today, total, install, paywall, unlock] = await Promise.all([
      cntGet(dayKey), cntGet('visitors-total'), cntGet('app-installs-total'), cntGet('paywall-views-total'), cntGet('unlocks-total'),
    ]);
    el.stToday.textContent = statText(today, '명');
    el.stTotal.textContent = statText(total, '명');
    el.stInstall.textContent = statText(install, '명');
    el.stPaywall.textContent = statText(paywall, '회');
    el.stUnlock.textContent = statText(unlock, '건');
  }

  function updateExcludeUI() {
    const on = visitExcluded();
    el.stExclude.classList.toggle('on', on);
    el.stExclude.setAttribute('aria-checked', on ? 'true' : 'false');
    el.stExcludeState.hidden = !on;
  }

  function updateOwnerUnlockUI() {
    const on = ownerUnlockOn();
    el.stOwnerUnlock.classList.toggle('on', on);
    el.stOwnerUnlock.setAttribute('aria-checked', on ? 'true' : 'false');
  }

  function openStatsSheet() {
    el.statsSheet.hidden = false;
    updateExcludeUI();
    updateOwnerUnlockUI();
    loadStats();
  }

  function closeStatsSheet() { el.statsSheet.hidden = true; }

  /* ---------------- 비공개 통계 비밀번호 ---------------- */

  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  async function checkPass(code) {
    if (!/^\d{4}$/.test(code)) return false;
    const msg = 'agibam-stats:' + code;
    if (window.crypto && crypto.subtle && crypto.subtle.digest && window.TextEncoder) {
      try {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(msg));
        const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
        return hex === PASS_SHA256;
      } catch (e) {}
    }
    return fnv1a(msg) === PASS_FNV;
  }

  function openPassSheet() {
    if (ssGet(STATS_AUTH_KEY) === '1') { openStatsSheet(); return; }
    el.passError.hidden = true;
    el.passInput.value = '';
    el.passSheet.hidden = false;
    setTimeout(() => { try { el.passInput.focus(); } catch (e) {} }, 60);
  }

  function closePassSheet() { el.passSheet.hidden = true; }

  /* ---------------- 자동 종료 타이머 (끔 → 15 → 30 → 60분) ---------------- */

  const TIMER_STEPS = [0, 15, 30, 60];

  // Android 위젯(백그라운드 재생)과 자동 종료 타이머 값 공유 — SharedPreferences 'sleep_timer_min'
  function syncSleepTimer(min) {
    try {
      const N = window.AgibamNative;
      if (N && typeof N.setSleepTimer === 'function') N.setSleepTimer(Number(min) || 0);
    } catch (e) {}
  }

  function setTimerMin(min) {
    state.timerMin = TIMER_STEPS.indexOf(min) >= 0 ? min : 0;
    lsSet(KEY.timerMin, String(state.timerMin));
    syncSleepTimer(state.timerMin);
  }

  function timerLabel() {
    if (!state.timerEndsAt) return '타이머';
    const rem = Math.max(1, Math.ceil((state.timerEndsAt - Date.now()) / 60000));
    return rem + '분';
  }

  function updateTimerUI() {
    const on = !!state.timerEndsAt;
    const txt = timerLabel();
    el.timerText.textContent = txt;
    el.timerBtn.classList.toggle('on', on);
    el.timerBtn.setAttribute('aria-label', on ? ('자동 종료 ' + txt + ' 남음') : '자동 종료 타이머');
    el.timerBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function stopTimerTick() {
    if (timerTick) { clearInterval(timerTick); timerTick = null; }
  }

  function startTimerTick() {
    stopTimerTick();
    timerTick = setInterval(() => {
      if (!state.timerEndsAt) { stopTimerTick(); updateTimerUI(); return; }
      if (Date.now() >= state.timerEndsAt) { stopTimerTick(); sleepStop(); return; }
      updateTimerUI();
    }, 1000);
  }

  function cycleTimer() {
    const i = TIMER_STEPS.indexOf(state.timerMin);
    const next = TIMER_STEPS[(i + 1) % TIMER_STEPS.length];
    setTimerMin(next);
    if (next > 0) {
      state.timerEndsAt = Date.now() + next * 60000;
      lsSet(KEY.timerEndsAt, String(state.timerEndsAt));
      startTimerTick();
    } else {
      state.timerEndsAt = 0;
      lsDel(KEY.timerEndsAt);
      stopTimerTick();
    }
    updateTimerUI();
  }

  // 타이머 종료: 2초 볼륨 페이드아웃 후 정지 (재생 중이 아니면 바로 정리)
  function sleepStop() {
    setTimerMin(0);
    state.timerEndsAt = 0;
    lsDel(KEY.timerEndsAt);
    stopTimerTick();
    updateTimerUI();
    if (sleepFadeTimer) { clearTimeout(sleepFadeTimer); sleepFadeTimer = null; }
    clearGap();
    if (state.phase === 'idle') { updateMediaMeta(); updateUI(); return; }
    if (state.phase === 'gap' || audio.paused) {
      stopToIdle();
      updateMediaMeta();
      updateUI();
      return;
    }
    const from = (typeof audio.volume === 'number') ? audio.volume : 0;
    fadeVolume(from, 0, 2000);
    sleepFadeTimer = setTimeout(() => {
      sleepFadeTimer = null;
      stopToIdle();
      updateMediaMeta();
      updateUI();
    }, 2040);
  }

  async function onPassSubmit(ev) {
    ev.preventDefault();
    const code = String(el.passInput.value || '').trim();
    const ok = await checkPass(code);
    if (!ok) {
      el.passError.hidden = false;
      el.passInput.value = '';
      try { el.passInput.focus(); } catch (e) {}
      return;
    }
    ssSet(STATS_AUTH_KEY, '1');
    closePassSheet();
    openStatsSheet();
  }

  /* ---------------- 이벤트 ---------------- */

  function bind() {
    // 온보딩
    el.nameForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (!saveName(el.nameInput.value)) {
        el.nameForm.classList.remove('shake');
        void el.nameForm.offsetWidth;
        el.nameForm.classList.add('shake');
        el.nameInput.focus();
        return;
      }
      showMain();
      if (pendingAutoplay) {
        pendingAutoplay = false;
        loadAndPlay('story');
      }
    });

    // 이름 바꾸기
    el.nameBtn.addEventListener('click', openNameSheet);
    el.nameEditForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (!saveName(el.nameEditInput.value)) {
        el.nameEditForm.classList.remove('shake');
        void el.nameEditForm.offsetWidth;
        el.nameEditForm.classList.add('shake');
        el.nameEditInput.focus();
        return;
      }
      closeNameSheet();
      updateUI();
      updateMediaMeta();
    });

    // 플레이어
    el.playBtn.addEventListener('click', togglePlay);
    el.prevBtn.addEventListener('click', prevTrack);
    el.nextBtn.addEventListener('click', nextTrack);
    el.storyTitleBtn.addEventListener('click', () => openPicker('story'));
    el.lullabyTitleBtn.addEventListener('click', () => openPicker('lullaby'));
    el.starBtn.addEventListener('click', toggleFav);
    el.shuffleBtn.addEventListener('click', shuffle);

    el.modeSeg.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-mode]');
      if (b) setMode(b.dataset.mode);
    });

    // 탭
    el.tabs.forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));

    // 보관함
    el.favList.addEventListener('click', (ev) => {
      const li = ev.target.closest('.fav');
      if (!li) return;
      const s = Number(li.dataset.s);
      const l = Number(li.dataset.l);
      if (ev.target.closest('.fav-del')) { removeFav(s, l); return; }
      playFav(s, l);
    });

    // 고르기 시트
    el.sheet.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-close]')) { closeSheet(); return; }
      const b = ev.target.closest('.sheet-item');
      if (!b || !sheetKind) return;
      const idx = Number(b.dataset.idx);
      const ns = sheetKind === 'story' ? idx : state.story;
      const nl = sheetKind === 'lullaby' ? idx : state.lullaby;
      if (isLockedCombo(ns, nl)) { closeSheet(); openPaywall(); return; }
      if (sheetKind === 'story') applyCombo(idx, state.lullaby);
      else applyCombo(state.story, idx);
      closeSheet();
    });

    el.nameSheet.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-close]')) closeNameSheet();
    });

    // 3,900원 결제 안내 시트
    el.pwBuy.addEventListener('click', onBuy);
    el.pwClose.addEventListener('click', closePaywall);
    el.pwRestore.addEventListener('click', onRestore);
    el.paywall.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-close]')) closePaywall();
    });

    // 비공개 통계: 동화 삽화를 2.5초 안에 5번 빠르게 탭
    el.storyArt.addEventListener('click', () => {
      const now = performance.now();
      artTaps = artTaps.filter((t) => now - t <= 2500);
      artTaps.push(now);
      if (artTaps.length >= 5) { artTaps = []; openPassSheet(); }
    });

    // 자동 종료 타이머
    el.timerBtn.addEventListener('click', cycleTimer);
    window.addEventListener('hashchange', consumePaywallHash);

    // 비공개 통계 비밀번호
    el.passForm.addEventListener('submit', onPassSubmit);
    el.passInput.addEventListener('input', () => { el.passError.hidden = true; });
    el.passSheet.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-close]')) closePassSheet();
    });

    // 비공개 통계 시트
    el.statsSheet.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-close]')) closeStatsSheet();
    });
    el.stExclude.addEventListener('click', () => { setExclude(!visitExcluded()); updateExcludeUI(); });
    el.stOwnerUnlock.addEventListener('click', () => { setOwnerUnlock(!ownerUnlockOn()); });
    el.stRefresh.addEventListener('click', loadStats);
    el.stClose.addEventListener('click', closeStatsSheet);

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { closeSheet(); closeNameSheet(); closePaywall(); closePassSheet(); closeStatsSheet(); }
    });

    // 오디오 이벤트
    audio.addEventListener('play', () => { state.playing = true; updateMediaMeta(); updateUI(); });
    audio.addEventListener('pause', () => {
      if (state.phase === 'gap') return;
      if (!audio.ended) state.playing = false;
      updateMediaMeta();
      updateUI();
    });
    audio.addEventListener('timeupdate', () => {
      updateUI();
      updatePositionState();
    });
    audio.addEventListener('loadedmetadata', updateUI);
    audio.addEventListener('durationchange', updateUI);
    audio.addEventListener('canplay', clearOutroLoadTimer);
    audio.addEventListener('playing', clearOutroLoadTimer);
    audio.addEventListener('ended', () => {
      if (state.phase === 'story') { recordLast(); goToGap('outro'); }
      else if (state.phase === 'outro') { goToGap('lullaby'); }
      else if (state.phase === 'lullaby') {
        if (state.mode === 'repeat') {
          try { audio.currentTime = 0; audio.volume = LULLABY_VOL; audio.play(); } catch (e) {}
        } else {
          finish();
        }
      }
    });
    audio.addEventListener('error', () => {
      clearOutroLoadTimer();
      // 실시간 끝 멘트를 못 받아오면 기존 기본 끝 멘트로 안전하게 폴백
      const n = String(state.name || '').trim();
      if (state.phase === 'outro' && n && !personalOutroFor(n) && state.liveOutroFail !== normalizeName(n)) {
        state.liveOutroFail = normalizeName(n);
        loadAndPlay('outro');
        return;
      }
      // 파일을 못 읽었을 때는 조용히 멈춤 (콘솔 에러로 남기지 않음)
      if (state.phase !== 'idle') { state.playing = false; updateUI(); }
    });

    // Media Session
    if ('mediaSession' in navigator) {
      const ms = navigator.mediaSession;
      const safe = (action, fn) => { try { ms.setActionHandler(action, fn); } catch (e) {} };
      safe('play', () => resume());
      safe('pause', () => pause());
      safe('previoustrack', () => prevTrack());
      safe('nexttrack', () => nextTrack());
      safe('stop', () => finish());
    }
  }

  function registerSW() {
    if (swRegistered || !('serviceWorker' in navigator)) return;
    swRegistered = true;
    const reg = () => navigator.serviceWorker.register('sw.js?v=' + V).catch(() => {});
    if (document.readyState === 'complete') reg();
    else window.addEventListener('load', reg, { once: true });
  }

  async function init() {
    bind();
    try {
      const res = await fetch('catalog.json?v=' + V, { cache: 'no-cache' });
      if (!res.ok) throw new Error('catalog ' + res.status);
      catalog = await res.json();
    } catch (e) {
      el.onboard.hidden = true;
      el.main.hidden = true;
      el.fatal.hidden = false;
      return;
    }

    state.name = parseNames(store.get(KEY.name, '')).join(', ');
    state.mode = store.get(KEY.mode, 'once') === 'repeat' ? 'repeat' : 'once';
    state.unlocked = ownerUnlockOn() || lsGet(UNLOCK_KEY) === '1';

    // 자동 종료 타이머 — 저장된 값 복원 (Android 위젯 재생에도 같은 값 전달)
    const savedTimer = Number(lsGet(KEY.timerMin));
    const savedTimerEndsAt = Number(lsGet(KEY.timerEndsAt)) || 0;
    if (TIMER_STEPS.indexOf(savedTimer) > 0 && savedTimerEndsAt > Date.now()) {
      state.timerMin = savedTimer;
      state.timerEndsAt = savedTimerEndsAt;
      startTimerTick();
    } else {
      state.timerMin = 0;
      state.timerEndsAt = 0;
      if (savedTimer > 0 || savedTimerEndsAt) { lsSet(KEY.timerMin, '0'); lsDel(KEY.timerEndsAt); }
    }
    syncSleepTimer(state.timerMin);

    const params = new URLSearchParams(location.search);
    const wantStats = params.get('stats') === '1' || location.hash === '#stats';
    const qMode = (params.get('mode') || '').toLowerCase();
    if (qMode === 'once' || qMode === 'repeat') {
      state.mode = qMode;
      store.set(KEY.mode, state.mode);
    }
    const qAuto = (params.get('autoplay') || '').toLowerCase();
    pendingAutoplay = (qAuto === '1' || qAuto === 'true');

    const rawFavs = store.get(KEY.favs, []);
    state.favs = Array.isArray(rawFavs)
      ? rawFavs.filter((f) => f && Number.isInteger(f.s) && Number.isInteger(f.l) && validIndices({ story: f.s, lullaby: f.l }))
      : [];

    initToday();
    prefetchOutro(state.name);
    preloadStoryArt();
    updateUI();
    updateMediaMeta();
    renderLibrary();
    registerSW();
    updateTimerUI();
    countVisit();

    if (state.name) {
      showMain();
      if (pendingAutoplay) {
        pendingAutoplay = false;
        loadAndPlay('story');
      }
    } else {
      showOnboard();
    }
    if (wantStats) setTimeout(openPassSheet, 200);
    consumePaywallHash();
    if (pendingPaywall) { pendingPaywall = false; window.agibamOpenPaywall(); }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
