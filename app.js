(() => {
  'use strict';

  const V = '20261227-8';
  const AUDIO_V = '20261226-5'; // 마지막으로 음원이 바뀐 버전 — 음원마다 바뀐 경우에만 catalog의 rev로 따로 올린다
  const GAP_MS = 1500;       // 동화 → 자장가 → 끝 멘트 사이 1.5초 쉼
  const LULLABY_VOL = 0.45;  // 자장가가 동화보다 약 7dB 크므로 낮춰 재생
  const FADE_MS = 1500;      // 자장가 페이드인

  const KEY = {
    name: 'agibam.name',
    mode: 'agibam.mode',
    today: 'agibam.today',
    last: 'agibam.last',
    favs: 'agibam.favs',
  };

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

  const state = {
    name: '',
    mode: 'once',      // 'once' | 'repeat'
    story: 0,
    lullaby: 0,
    phase: 'idle',     // 'idle' | 'story' | 'gap' | 'lullaby' | 'outro'
    pending: null,     // gap 다음 단계 ('lullaby' | 'outro')
    playing: false,
    favs: [],
    tab: 'today',
    artIdx: -1,       // 지금 보이는 동화 삽화의 index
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

  function displayName() {
    return state.name ? withI(state.name) + '의 아기밤' : '아기밤';
  }

  function itemFor(phase) {
    if (phase === 'story') return catalog.stories[state.story];
    if (phase === 'lullaby') return catalog.lullabies[state.lullaby];
    return outroFor(state.name);
  }

  function normalizeName(s) {
    return String(s || '').replace(/\s+/g, '').trim();
  }

  // 이름 맞춤 끝 멘트 — 추후 임의 이름 TTS 연동 시 이 함수만 확장하면 된다
  function outroFor(name) {
    const list = (catalog && catalog.outroPersonal) || [];
    const key = normalizeName(name);
    if (key) {
      const hit = list.find((o) => {
        const names = Array.isArray(o.names) ? o.names : [o.name];
        return names.some((n) => normalizeName(n) === key);
      });
      if (hit) return hit;
    }
    return catalog.outro;
  }

  function audioUrl(item) { return 'audio/' + item.file + '?v=' + (item.rev || AUDIO_V); }

  function storyImage(story) {
    return (story && (story.image || ('images/' + story.id + '.webp'))) || '';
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
    state.phase = phase;
    const item = itemFor(phase);
    try {
      audio.pause();
      audio.src = audioUrl(item);
      audio.loop = (phase === 'lullaby' && state.mode === 'repeat');
      audio.volume = (phase === 'lullaby') ? 0 : 1;
    } catch (e) {}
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
    if (p === 'story') { loadAndPlay('lullaby'); return; }
    if (p === 'gap') {
      if (state.pending === 'lullaby') loadAndPlay('lullaby');
      else if (state.pending === 'outro') loadAndPlay('outro');
      return;
    }
    if (p === 'lullaby') { loadAndPlay('outro'); return; }
    if (p === 'outro') { finish(); return; }
  }

  function prevTrack() {
    const p = state.phase;
    if (p === 'idle' || p === 'story') { loadAndPlay('story'); return; }
    if (p === 'lullaby' || p === 'outro') { loadAndPlay('story'); return; }
    if (p === 'gap') {
      if (state.pending === 'lullaby') loadAndPlay('story');
      else loadAndPlay('lullaby');
      return;
    }
  }

  function applyCombo(story, lullaby, opts = {}) {
    const prev = { story: state.story, lullaby: state.lullaby, phase: state.phase, playing: state.playing, pending: state.pending };
    if (story === state.story && lullaby === state.lullaby && !opts.force) {
      updateUI();
      return;
    }
    state.story = story;
    state.lullaby = lullaby;
    saveToday();
    if (opts.play) { loadAndPlay('story'); return; }

    if (story !== prev.story) {
      if (prev.playing) loadAndPlay('story');
      else { stopToIdle(); updateMediaMeta(); updateUI(); }
      return;
    }
    // 자장가만 바뀜
    if (prev.playing) {
      if (prev.phase === 'lullaby' || (prev.phase === 'gap' && prev.pending === 'lullaby') || prev.phase === 'outro') {
        loadAndPlay('lullaby');
      } else {
        updateMediaMeta();
        updateUI();
      }
    } else {
      if (prev.phase === 'lullaby' || prev.phase === 'outro' || (prev.phase === 'gap' && prev.pending === 'outro')) {
        stopToIdle();
      }
      updateMediaMeta();
      updateUI();
    }
  }

  function shuffle() {
    const c = randomCombo(state.story, state.lullaby);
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
      const li = document.createElement('li');
      li.className = 'fav';
      li.dataset.s = String(f.s);
      li.dataset.l = String(f.l);

      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'fav-main';
      main.setAttribute('aria-label', story.title + ' 재생');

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
      const title = document.createElement('span');
      title.className = 'fav-title';
      title.textContent = story.title;
      const sub = document.createElement('span');
      sub.className = 'fav-sub';
      sub.innerHTML = '<svg><use href="#i-note"/></svg>';
      const subText = document.createElement('span');
      subText.textContent = lul.title;
      sub.appendChild(subText);
      text.appendChild(title);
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

    el.appTitle.textContent = displayName();

    el.storyTitle.textContent = story.title;
    el.lullabyTitle.textContent = lul.title;
    setStoryArt(state.story);

    let label = '동화';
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
    const name = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 12);
    if (!name) return false;
    state.name = name;
    store.set(KEY.name, name);
    return true;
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
      if (sheetKind === 'story') applyCombo(idx, state.lullaby);
      else applyCombo(state.story, idx);
      closeSheet();
    });

    el.nameSheet.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-close]')) closeNameSheet();
    });

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { closeSheet(); closeNameSheet(); }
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
    audio.addEventListener('ended', () => {
      if (state.phase === 'story') { recordLast(); goToGap('lullaby'); }
      else if (state.phase === 'lullaby') {
        if (state.mode === 'repeat') {
          try { audio.currentTime = 0; audio.volume = LULLABY_VOL; audio.play(); } catch (e) {}
        } else {
          goToGap('outro');
        }
      } else if (state.phase === 'outro') {
        finish();
      }
    });
    audio.addEventListener('error', () => {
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

    state.name = String(store.get(KEY.name, '') || '');
    state.mode = store.get(KEY.mode, 'once') === 'repeat' ? 'repeat' : 'once';

    const params = new URLSearchParams(location.search);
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
    preloadStoryArt();
    updateUI();
    updateMediaMeta();
    renderLibrary();
    registerSW();

    if (state.name) {
      showMain();
      if (pendingAutoplay) {
        pendingAutoplay = false;
        loadAndPlay('story');
      }
    } else {
      showOnboard();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
