// Thumb Break shell: menu, HUD, frame loop, touch input, pause and game-over sheets.
// Games live in js/games/ and follow the contract described in js/games/registry.js.

import { GAMES } from './games/registry.js';
import { PALETTE, FONT_DISPLAY, FONT_BODY, clamp, store, createAudio, buzz } from './kit.js';

const $ = (id) => document.getElementById(id);
const els = {
  menu: $('menu'), play: $('play'), cards: $('cards'), sound: $('sound'), note: $('note'),
  back: $('back'), pause: $('pause'), title: $('g-title'), status: $('g-status'),
  score: $('score'), best: $('best'), stage: $('stage'), cv: $('cv'),
  ready: $('ready'), hint: $('hint'), go: $('go'), sheet: $('sheet'), sheetHead: $('sheet-head'),
  sheetScore: $('sheet-score'), sheetBest: $('sheet-best'), sheetMain: $('sheet-main'),
  sheetRestart: $('sheet-restart'), sheetMenu: $('sheet-menu'), sheetSound: $('sheet-sound'),
};

const g = els.cv.getContext('2d');
const audio = createAudio();
const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const byId = (id) => GAMES.find((d) => d.id === id);

let W = 0, H = 0, DPR = 1;
let screen = 'menu';
// run.state: ready (waiting for the first touch) | playing | paused (sheet up) | held (resumed, waiting for a touch)
//            | ending (api.end called, finishing animation) | over (sheet up) | broken (the game threw)
let run = null;
let activePointer = null;
let armAt = 0;           // a fresh or resumed run ignores new touches until this time, so a double tap on a sheet button cannot start it
let earlyPointer = null; // a thumb that landed inside that window and stayed down: it starts the run with its first move
let menuArmAt = 0;       // same idea for the menu cards, which appear under the "All games" button
let keys = false;        // true while the player is using a keyboard: only then is focus moved into and out of the sheets
let iconDraws = [];
let lastT = 0;

// ---------- API handed to each game ----------
function makeApi(def) {
  return {
    colors: PALETTE,
    get w() { return W; },
    get h() { return H; },
    get reducedMotion() { return !!(motionQuery && motionQuery.matches); },
    display: (px) => `${px}px ${FONT_DISPLAY}`,
    body: (px, weight = 600) => `${weight} ${px}px ${FONT_BODY}`,
    rand: Math.random,
    best: () => store.best(def.id),
    setScore(n) {
      if (!run || run.def !== def || !Number.isFinite(n)) return;
      run.score = Math.max(0, n);
    },
    setStatus(text) {
      if (!run || run.def !== def) return;
      const s = text == null ? '' : String(text);
      if (s !== run.status) { run.status = s; els.status.textContent = s; }
    },
    end(opts = {}) {
      if (!run || run.def !== def || run.state !== 'playing') return;
      run.state = 'ending';
      run.endLeft = clamp(Number.isFinite(opts.delay) ? opts.delay : 0.7, 0, 2.5);
      run.headline = opts.headline ? String(opts.headline) : 'Game over';
      activePointer = null;
    },
    tone: audio.tone,
    noise: audio.noise,
    buzz,
    load: (key, fallback) => store.load(def.id, key, fallback),
    save: (key, value) => store.save(def.id, key, value),
  };
}

// ---------- Canvas sizing ----------
function fit() {
  const r = els.stage.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width));
  const h = Math.max(1, Math.round(r.height));
  const d = clamp(window.devicePixelRatio || 1, 1, 2.5);
  if (w === W && h === H && d === DPR) return;
  // A rotation or a big jump in size, as opposed to a browser bar sliding a few pixels.
  const bigChange = W > 1 && (Math.abs(w - W) > W * 0.12 || Math.abs(h - H) > H * 0.12);
  W = w; H = h; DPR = d;
  els.cv.width = Math.round(w * d);
  els.cv.height = Math.round(h * d);
  if (!run || !run.game) return;
  if (run.game.resize) guard(() => run.game.resize(W, H));
  // A run that has not started is rebuilt for the new size (rotation, or a page that booted before it was laid out).
  if (run && run.state === 'ready') guard(() => run.game.reset());
  // After a big change a live run pauses, so the player picks it up again on the new layout.
  else if (bigChange && run && run.state === 'playing') pauseRun();
}
if (window.ResizeObserver) new ResizeObserver(fit).observe(els.stage);
window.addEventListener('resize', fit);

// ---------- Running a game ----------
function guard(fn) {
  try { fn(); } catch (err) {
    console.error(err);
    if (run && run.state !== 'broken') {
      run.state = 'broken';
      activePointer = null;
      showSheet({ head: 'This game hit a snag', main: 'Try again', mainAction: restart });
    }
  }
}

// Keep the score of a run that is left before its game-over sheet appears.
function bank() {
  if (!run || !run.game) return;
  if (run.state !== 'playing' && run.state !== 'paused' && run.state !== 'held' && run.state !== 'ending') return;
  const s = Math.round(run.score);
  if (s > store.best(run.def.id)) store.setBest(run.def.id, s);
}

function openGame(def) {
  bank();
  screen = def.id;
  els.menu.hidden = true;
  els.play.hidden = false;
  els.title.textContent = def.title;
  els.hint.textContent = def.hint || '';
  els.status.textContent = '';
  hideSheet();
  W = H = 0;
  run = { def, game: null, state: 'ready', score: 0, shown: -1, status: '', endLeft: 0, headline: '' };
  fit();
  try {
    const game = def.create(makeApi(def));
    if (!game || ['reset', 'update', 'draw', 'pointer'].some((k) => typeof game[k] !== 'function')) {
      throw new Error(`Game "${def.id}" does not follow the contract`);
    }
    run.game = game;
  } catch (err) {
    console.error(err);
    run = null;
    showMenu(`${def.title} could not start. Try another game.`);
    return;
  }
  if (run.game.resize) guard(() => run.game.resize(W, H));
  if (run.state === 'broken') return;
  restart();
}

function setPauseLabel(paused) {
  els.pause.setAttribute('aria-label', paused ? 'Resume' : 'Pause');
}

function showReady(resuming) {
  els.hint.hidden = resuming;
  els.go.textContent = resuming ? 'Touch to continue' : 'Touch to start';
  const at = run.def.hintAt;
  els.ready.dataset.at = at === 'top' || at === 'middle' ? at : 'bottom';
  els.ready.classList.remove('off');
}

function restart() {
  if (!run || !run.game) return;
  bank();
  hideSheet();
  activePointer = null;
  earlyPointer = null;
  armAt = performance.now() + 250;
  if (run.state === 'broken' && run.game.resize) {
    run.state = 'ready';
    guard(() => run.game.resize(W, H));
    if (run.state === 'broken') return;
  }
  run.state = 'ready';
  run.bestAtStart = store.best(run.def.id);
  run.score = 0;
  run.shown = -1;
  run.status = '';
  els.status.textContent = '';
  els.best.textContent = fmt(store.best(run.def.id));
  setPauseLabel(false);
  showReady(false);
  guard(() => run.game.reset());
}

function pauseRun() {
  if (!run || (run.state !== 'playing' && run.state !== 'held')) return;
  if (run.state === 'playing' && activePointer !== null) {
    activePointer = null;
    guard(() => run.game.pointer('cancel', 0, 0));
    if (run.state !== 'playing') return;
  }
  activePointer = null;
  run.state = 'paused';
  setPauseLabel(true);
  showSheet({ head: 'Paused', main: 'Resume', mainAction: resumeRun, restart: true, sound: true });
}

// Resuming waits for a touch on the play field, so the game never restarts under a thumb that is still on a button.
function resumeRun() {
  if (!run || run.state !== 'paused') return;
  hideSheet();
  run.state = 'held';
  armAt = performance.now() + 250;
  earlyPointer = null;
  setPauseLabel(false);
  showReady(true);
}

function togglePause() {
  if (!run) return;
  if (run.state === 'playing' || run.state === 'held') pauseRun();
  else if (run.state === 'paused') resumeRun();
}

function finishRun() {
  const id = run.def.id;
  const score = Math.round(run.score);
  const before = run.bestAtStart || 0;   // the best before this run, even if the score was banked along the way
  const fresh = score > before;
  if (score > store.best(id)) store.setBest(id, score);
  run.state = 'over';
  els.best.textContent = fmt(store.best(id));
  showSheet({
    head: run.headline,
    score: fmt(score),
    best: fresh ? 'New best' : `Best ${fmt(before)}`,
    fresh,
    main: 'Play again',
    mainAction: restart,
    lock: 700,
  });
  if (fresh && score > 0) {
    [523, 659, 784, 1047].forEach((f, i) => audio.tone(f, 0.14, { type: 'triangle', vol: 0.2, delay: i * 0.09 }));
  }
}

// ---------- Sheets ----------
let sheetAction = null;
let lockTimer = 0;

function showSheet({ head, score = '', best = '', fresh = false, main, mainAction, restart: showRestart = false, sound = false, lock = 380 }) {
  els.sheetHead.textContent = head;
  els.sheetScore.textContent = score;
  els.sheetScore.style.setProperty('--n', String(Math.max(3, score.length)));
  els.sheetBest.textContent = best;
  els.sheetBest.classList.toggle('fresh', fresh);
  els.sheetMain.textContent = main;
  els.sheetRestart.hidden = !showRestart;
  els.sheetSound.hidden = !sound;
  sheetAction = mainAction;
  els.ready.classList.add('off');
  els.sheet.hidden = false;
  // A thumb that was mid-tap when the run ended must not press a button by accident.
  els.sheet.classList.add('locked');
  clearTimeout(lockTimer);
  lockTimer = setTimeout(() => {
    els.sheet.classList.remove('locked');
    if (keys && !els.sheet.hidden) { try { els.sheetMain.focus({ preventScroll: true }); } catch { /* ignore */ } }
  }, lock);
}

function hideSheet() {
  clearTimeout(lockTimer);
  const hadFocus = els.sheet.contains(document.activeElement);
  els.sheet.hidden = true;
  sheetAction = null;
  if (hadFocus && !els.play.hidden) { try { if (keys) els.pause.focus({ preventScroll: true }); else document.activeElement.blur(); } catch { /* ignore */ } }
}

els.sheetMain.addEventListener('click', () => { if (sheetAction) sheetAction(); });
els.sheetRestart.addEventListener('click', restart);
els.sheetMenu.addEventListener('click', () => go('menu'));
els.back.addEventListener('click', () => go('menu'));

// Pause reacts to the press itself on touch, so it works while another thumb is still on the play field.
let skipClick = 0;
els.pause.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  e.preventDefault();
  skipClick = performance.now() + 700;
  togglePause();
});
els.pause.addEventListener('click', () => {
  if (performance.now() < skipClick) { skipClick = 0; return; }
  togglePause();
});

window.addEventListener('keydown', () => { keys = true; }, true);
window.addEventListener('pointerdown', () => { keys = false; }, true);

window.addEventListener('keydown', (e) => {
  if (!run || e.repeat) return;
  if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') togglePause();
});

// A hidden tab may be discarded by the phone, so the score is kept before pausing.
document.addEventListener('visibilitychange', () => { if (document.hidden) { bank(); pauseRun(); } });
window.addEventListener('pagehide', () => { bank(); pauseRun(); });

// ---------- Sound ----------
// Browsers only start audio from a real activation (the end of a tap, a click, a key), so listen for those everywhere.
for (const type of ['pointerup', 'touchend', 'click', 'keydown']) {
  window.addEventListener(type, audio.unlock, { capture: true, passive: true });
}

function paintSound() {
  for (const b of [els.sound, els.sheetSound]) {
    b.textContent = store.muted ? 'Sound off' : 'Sound on';
    b.setAttribute('aria-pressed', String(!store.muted));
  }
}
function toggleSound() {
  store.muted = !store.muted;
  audio.unlock();
  paintSound();
  if (!store.muted) audio.tone(660, 0.09, { type: 'triangle' });
}
els.sound.addEventListener('click', toggleSound);
els.sheetSound.addEventListener('click', toggleSound);

// ---------- Touch input (one thumb: the first pointer wins; tap games may ask for every finger's 'down') ----------
function at(e) {
  const r = els.cv.getBoundingClientRect();
  return [clamp(e.clientX - r.left, 0, W), clamp(e.clientY - r.top, 0, H)];
}

els.cv.addEventListener('pointerdown', (e) => {
  if (!run || !run.game) return;
  e.preventDefault();
  audio.unlock();
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (activePointer !== null) {
    if (run.def.multiTap && run.state === 'playing') {
      const [x2, y2] = at(e);
      guard(() => run.game.pointer('down', x2, y2));
    }
    return;
  }
  if (run.state === 'ready' || run.state === 'held') {
    if (performance.now() < armAt) { earlyPointer = e.pointerId; return; }
    run.state = 'playing';
    els.ready.classList.add('off');
  }
  if (run.state !== 'playing') return;
  press(e);
});

function press(e) {
  activePointer = e.pointerId;
  earlyPointer = null;
  try { els.cv.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  const [x, y] = at(e);
  guard(() => run.game.pointer('down', x, y));
}

els.cv.addEventListener('pointermove', (e) => {
  if (!run) return;
  // A thumb that came down just before the run was armed and is still down starts it with its first move.
  if (e.pointerId === earlyPointer && activePointer === null && (run.state === 'ready' || run.state === 'held') && performance.now() >= armAt) {
    e.preventDefault();
    run.state = 'playing';
    els.ready.classList.add('off');
    press(e);
    return;
  }
  if (e.pointerId !== activePointer || run.state !== 'playing') return;
  e.preventDefault();
  const [x, y] = at(e);
  guard(() => run.game.pointer('move', x, y));
});

function release(type) {
  return (e) => {
    if (e.pointerId === earlyPointer) earlyPointer = null;
    if (e.pointerId !== activePointer) return;
    activePointer = null;
    if (!run || run.state !== 'playing') return;
    const [x, y] = at(e);
    guard(() => run.game.pointer(type, x, y));
  };
}
els.cv.addEventListener('pointerup', release('up'));
els.cv.addEventListener('pointercancel', release('cancel'));

// Keep the browser from scrolling, zooming or selecting while a thumb is on the play field.
for (const type of ['touchstart', 'touchmove']) {
  els.stage.addEventListener(type, (e) => { if (e.target === els.cv && e.cancelable) e.preventDefault(); }, { passive: false });
}
for (const type of ['contextmenu', 'selectstart', 'dblclick']) {
  els.stage.addEventListener(type, (e) => e.preventDefault());
}
document.addEventListener('gesturestart', (e) => e.preventDefault());

// ---------- Frame loop ----------
function frame(t) {
  requestAnimationFrame(frame);
  const dt = clamp((t - lastT) / 1000, 0, 0.05);
  lastT = t;

  if (screen === 'menu') {
    for (const draw of iconDraws) draw(t / 1000);
    return;
  }
  if (!run || !run.game || run.state === 'broken') return;

  if (run.state === 'playing' || run.state === 'ending') guard(() => run.game.update(dt));
  if (run.state === 'ending') {
    run.endLeft -= dt;
    if (run.endLeft <= 0) finishRun();
  }
  if (!run || run.state === 'broken') return;

  const shown = Math.round(run.score);
  if (shown !== run.shown) { run.shown = shown; els.score.textContent = fmt(shown); }

  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.globalAlpha = 1;
  g.fillStyle = PALETTE.navy;
  g.fillRect(0, 0, W, H);
  g.save();
  guard(() => run.game.draw(g, W, H));
  g.restore();
}

// ---------- Menu ----------
function buildMenu() {
  els.cards.textContent = '';
  iconDraws = [];
  for (const def of GAMES) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'card';
    b.style.setProperty('--a', def.accent || PALETTE.butter);
    b.dataset.game = def.id;

    const cv = document.createElement('canvas');
    const d = clamp(window.devicePixelRatio || 1, 1, 3);
    const size = 68;
    cv.width = cv.height = Math.round(size * d);
    cv.setAttribute('aria-hidden', 'true');
    const c = cv.getContext('2d');
    if (typeof def.icon === 'function') {
      let dead = false;
      const still = !!(motionQuery && motionQuery.matches);
      const paint = (time) => {
        if (dead) return;
        try {
          c.setTransform(d, 0, 0, d, 0, 0);
          c.clearRect(0, 0, size, size);
          c.save();
          def.icon(c, size, still ? 0 : time);
          c.restore();
        } catch (err) { dead = true; console.error(err); }
      };
      paint(0);
      if (!still) iconDraws.push(paint);
    }

    const text = document.createElement('span');
    const title = document.createElement('span');
    title.className = 'card-title';
    title.textContent = def.title;
    const tag = document.createElement('span');
    tag.className = 'card-tag';
    tag.textContent = def.tagline || '';
    text.append(title, tag);

    const best = document.createElement('span');
    best.className = 'card-best';
    const num = document.createElement('b');
    num.textContent = fmt(store.best(def.id));
    const lab = document.createElement('small');
    lab.textContent = 'Best';
    best.append(num, lab);

    b.append(cv, text, best);
    b.setAttribute('aria-label', `Play ${def.title}. ${def.tagline || ''}. Best ${fmt(store.best(def.id))}`);
    b.addEventListener('click', (e) => {
      if (e.detail && performance.now() < menuArmAt) return;   // second half of a double tap on "All games"; keyboard presses pass
      audio.unlock();
      audio.tone(520, 0.07, { type: 'triangle' });
      go(def.id);
    });
    li.append(b);
    els.cards.append(li);
  }
}

function showMenu(note = '') {
  bank();
  screen = 'menu';
  run = null;
  activePointer = null;
  earlyPointer = null;
  menuArmAt = performance.now() + 350;
  hideSheet();
  els.play.hidden = true;
  els.menu.hidden = false;
  els.note.textContent = note;
  els.note.hidden = !note;
  buildMenu();
}

// ---------- Navigation: #<game id> while playing, so the phone's back gesture returns to the menu ----------
function render(name) {
  const def = byId(name);
  if (def) { if (!run || run.def !== def) openGame(def); }
  else if (screen !== 'menu' || !els.cards.childElementCount) showMenu();
}

function go(name) {
  const from = screen;
  render(name);
  const want = screen;   // where the shell actually ended up
  try {
    if ((location.hash.slice(1) || 'menu') === want) return;
    if (want !== 'menu' && from === 'menu') {
      // Menu -> game adds one history entry, marked so that leaving through the page's own buttons can remove it again.
      location.hash = want;
      try { history.replaceState({ tbGame: true }, ''); } catch { /* ignore */ }
    } else if (want === 'menu' && history.state && history.state.tbGame) {
      history.back();
    } else {
      location.replace('#' + want);
    }
  } catch { /* navigation is a convenience; the screen has already changed */ }
}

// After a deep link or a hash change, make the address name the screen that is actually showing (a game may have failed to open).
function sync() {
  try {
    if ((location.hash.slice(1) || 'menu') !== screen) {
      history.replaceState(history.state, '', screen === 'menu' ? location.pathname + location.search : '#' + screen);
    }
  } catch { /* ignore */ }
}

window.addEventListener('hashchange', () => { render(location.hash.slice(1)); sync(); });

function start(data) {
  paintSound();
  const wanted = location.hash.slice(1) || (data && data.screen) || 'menu';
  render(wanted);
  sync();
  requestAnimationFrame((t) => { lastT = t; requestAnimationFrame(frame); });
}

// Survive a republish while the page is open: come back to the same screen.
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ({ screen }));
if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});

// Installed-app support: a service worker saves the page for offline play. It only runs when the page is served
// from its own https address (or localhost), not inside another page's frame.
try {
  const ownPage = window.top === window.self;
  const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (ownPage && secure && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
      // On the very first visit the fonts load before the service worker is in charge, so hand it their addresses to save.
      setTimeout(() => {
        navigator.serviceWorker.ready.then((reg) => {
          const urls = performance.getEntriesByType('resource').map((e) => e.name)
            .filter((u) => u.startsWith('https://fonts.googleapis.com/') || u.startsWith('https://fonts.gstatic.com/'));
          if (urls.length && reg.active) reg.active.postMessage({ type: 'save-fonts', urls });
        }).catch(() => {});
      }, 1500);
    });
  }
} catch { /* no service worker: the page still works online */ }

// Handle for automated playtests: drive frames without waiting on the clock.
window.__arcade = {
  games: GAMES,
  get run() { return run; },
  get size() { return { w: W, h: H }; },
  open: go,
  restart,
  step(dt = 1 / 60, n = 1) {
    for (let i = 0; i < n && run && (run.state === 'playing' || run.state === 'ending'); i++) run.game.update(dt);
  },
};
