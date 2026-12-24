// Dusk Stack shell: boot, frame loop, state machine (board -> ready -> riding -> result), pause, restart and the
// window.__game test hook. CONTRACT section 7. The sim owns the rules, the renderer owns the picture; this file only
// passes input in, state out, and events to the HUD, sound and haptics.

import { createSim, createBot, CONSTS, TUNABLES } from './sim/index.js';
import { createRenderer } from './render/index.js';
import { createInput, SENSITIVITY } from './ui/input.js';
import { createStorage } from './ui/storage.js';
import { createAudio } from './ui/audio.js';
import { createHaptics } from './ui/haptics.js';
import { createHud } from './ui/hud.js';
import { createBoard } from './ui/board.js';
import { createResultCard } from './ui/result.js';
import { createPause } from './ui/pause.js';
import { createSettings } from './ui/settings.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const stage = $('stage'), cv = $('cv'), rotateEl = $('rotate');

const TAP_LOCK_MS = 350;     // after a button starts a run, touches this soon do not start it (double-tap guard)
const HINT_SECONDS = 3.5;
const HINTS = {
  touch: 'Hold your thumb down and push up.',
  ready: 'Touch to ride',
  hardHit: 'Too fast. After order 1, that ends the ride.',
  creak: 'Easy. Smooth keeps the stack.',
  amber: 'Amber clock: rain is close.',
  stop: 'Brake and stop in the yellow box.',
  stalled: 'Push up to go.',
  lifted: 'Hold your thumb down and push up.',
  parked: 'It is parked. Slide right to go round.',
};
// First run: one control at a time, each line stays until the thumb has done it (or `max` seconds pass).
const LESSONS = [
  { text: 'Push up to go.', need: 0.7, max: 9, gain: (i, dt) => (i.throttle > 0.25 ? dt : 0) },
  { text: 'Slide left or right to steer.', need: 0.9, max: 9, gain: (i) => Math.abs(i.steerDx || 0) },
  { text: 'Pull down to brake.', need: 0.25, max: 9, gain: (i, dt) => (i.brake > 0.15 ? dt : 0) },
];
const LESSON_GAP = 1.2;      // s of quiet road between two lessons
const STOP_HINT_M = 95;      // the bay hint starts this far from the door
const STALL_SECONDS = 4;

const params = new URLSearchParams(location.search);
const storage = createStorage();
const media = (q) => { try { return window.matchMedia(q); } catch { return null; } };
const motionQuery = media('(prefers-reduced-motion: reduce)');
const coarseQuery = media('(pointer: coarse)');

let renderer = null;
try {
  const q = params.get('quality') || storage.settings().quality;
  renderer = createRenderer(cv, { quality: ['auto', 'high', 'medium', 'low'].includes(q) ? q : 'auto', consts: CONSTS });
} catch (err) {
  if (!err || err.message !== 'webgl2') console.error(err);
  stage.hidden = true;
  $('nowebgl').hidden = false;
}

if (renderer) boot();

function boot() {
  const audio = createAudio();
  const haptics = createHaptics();
  const input = createInput(stage, { steerSpan: TUNABLES && TUNABLES.steerSpan ? TUNABLES.steerSpan : 11.7 });
  const hud = createHud(stage);
  const settings = createSettings($('settings'), { onChange: changeSetting, onClose: () => { dirty = true; } });
  const board = createBoard($('board'), { onRide: (orderId, double) => start(orderId, { double }), onSettings: openSettings });
  const resultCard = createResultCard($('result'), { onAgain: restart, onOrders: showBoard, onNext: (id) => start(id) });
  const pause = createPause($('pause'), { onResume: resumeRun, onOrders: showBoard, onAgain: restart, onSettings: openSettings, onReload: reload });

  let sim = null;
  let mode = 'board';           // 'board' | 'run' | 'paused' | 'result'
  let manual = params.get('manual') === '1';
  let botName = null, bot = null, override = null;
  let bestEntry = null;
  let ramp = 1;                 // 0..1 after a resume: the sim runs at 0.3x rising to 1x over 0.5 s
  let resultShown = false;
  let time = 0, last = performance.now(), dirty = true;
  let W = 0, H = 0, DPR = 1;
  let hintUntil = -1;           // run-clock time at which the current hint clears
  let lesson = -1, lessonGot = 0, lessonT = 0;   // first-run lesson in progress, -1 = none
  let stopHint = false, stall = 0, stallHint = false;
  let lost = false;             // WebGL context lost
  let drawFailed = false;
  let lostOnBoard = false;

  // ---------- settings ----------
  function applySettings() {
    const s = storage.settings();
    audio.setEnabled(s.sound);
    haptics.setEnabled(s.haptics);
    input.setSensitivity(SENSITIVITY[s.sensitivity] || 1);
  }
  function changeSetting(key, value) {
    storage.setSetting(key, value);
    applySettings();
    if (key === 'sound' && value) { audio.unlock(); audio.blip(); }
    if (key === 'haptics' && value) haptics.buzz(20);
    if (key === 'quality') { try { renderer.setQuality(storage.settings().quality); } catch (err) { console.error(err); } dirty = true; }
  }
  function openSettings() { settings.show(storage.settings()); }

  // ---------- layout ----------
  function setMode(m) {
    mode = m;
    stage.dataset.mode = m;
    input.setKeys(m === 'run');
    dirty = true;
  }

  function resize() {
    const r = stage.getBoundingClientRect();
    const w = Math.round(r.width), h = Math.round(r.height);
    const d = Math.min(window.devicePixelRatio || 1, 2);
    if (w < 1 || h < 1) return;
    if (w !== W || h !== H || d !== DPR) {
      // A rotation or a real change of size, as opposed to a browser bar sliding a few pixels.
      const big = W > 1 && (Math.abs(w - W) > W * 0.12 || Math.abs(h - H) > H * 0.12);
      W = w; H = h; DPR = d;
      stage.style.setProperty('--k', clamp(Math.min(w / 390, h / 700), 0.69, 1.1).toFixed(3));
      stage.classList.toggle('tiny', w < 320 || h < 480);
      stage.classList.toggle('narrow', w < 360);
      stage.classList.toggle('short', h < 640);
      renderer.setSize(w, h, d);
      input.setViewport(w, h);
      hud.layout(w, h);
      input.setHudBand(hud.bandHeight());
      dirty = true;
      if (big) pauseRun('pause');
    }
    checkRotate();
  }

  // Phones held sideways: cover the page and pause. Tablets and touch laptops have room for the upright stage.
  function checkRotate() {
    const sideways = !!(coarseQuery && coarseQuery.matches) && window.innerWidth > window.innerHeight && window.innerHeight < 560;
    if (sideways === !rotateEl.hidden) return;
    rotateEl.hidden = !sideways;
    if (sideways) pauseRun('rotate');
  }

  // ---------- run control ----------
  const randomSeed = () => {
    try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0]; } catch { return (Math.random() * 4294967296) >>> 0; }
  };
  const riding = () => !!sim && (sim.state.phase === 'riding' || sim.state.phase === 'overshoot');

  // Start a run in 'ready': the bike waits at the kerb for the thumb.
  function start(orderId = 1, opts = {}) {
    const id = clamp(Math.round(Number(orderId)) || 1, 1, 6);
    const double = !!(opts && opts.double);
    const seed = opts && opts.seed != null && Number.isFinite(Number(opts.seed)) ? Number(opts.seed) >>> 0 : randomSeed();
    if (opts && opts.quality) { try { renderer.setQuality(opts.quality); } catch (err) { console.error(err); } }
    sim = createSim({ orderId: id, double, seed });
    renderer.reset(sim.info);
    bestEntry = storage.data.orders[sim.info.key] || null;
    board.hide(); resultCard.hide(); pause.hide(); settings.hide();
    hud.show(sim.info, bestEntry);
    hud.layout(W, H);
    input.setHudBand(hud.bandHeight());
    input.reset({ lockMs: TAP_LOCK_MS });
    if (botName) bot = createBot(botName);
    ramp = 1; resultShown = false; hintUntil = -1;
    lesson = storage.hintSeen('touch') ? -1 : 0; lessonGot = 0; lessonT = -LESSON_GAP * 0.5;
    stopHint = false; stall = 0; stallHint = false;
    storage.setLast(id, double);
    hud.hint(storage.hintSeen('touch') ? HINTS.ready : HINTS.touch);
    audio.resume();
    audio.stopAll();
    setMode('run');
    last = performance.now();
    return sim;
  }

  function restart() {
    if (!sim || lost) return;
    start(sim.info.orderId, { double: sim.info.double });
  }

  function showBoard() {
    if (lost) return;
    pause.hide(); resultCard.hide(); settings.hide();
    hud.hide();
    audio.resume();
    audio.stopAll();
    // The street behind the board is the kerb of the last order, waiting.
    if (!sim || sim.state.phase !== 'ready') {
      const l = storage.data.last;
      sim = createSim({ orderId: l.orderId, double: l.double, seed: randomSeed() });
      renderer.reset(sim.info);
    }
    board.show(storage, sim.info.key);
    setMode('board');
  }

  // The pause button also works at the kerb; losing focus there pauses nothing, because nothing is moving yet.
  function pauseRun(reason = 'pause', atKerb = false) {
    if (mode !== 'run' || !(riding() || (atKerb && sim.state.phase === 'ready'))) return false;
    setMode('paused');
    input.reset();
    audio.suspend();
    pause.show(reason);
    return true;
  }

  // e: the pointerdown that landed on the pause sheet (it becomes the steering thumb), or null from the keyboard.
  function resumeRun(e) {
    if (mode !== 'paused' || lost || !rotateEl.hidden) return false;
    pause.hide(); settings.hide();
    input.reset();
    if (e) input.adopt(e);
    ramp = 0;
    audio.resume();
    setMode('run');
    last = performance.now();
    return true;
  }

  function reload() { try { location.reload(); } catch { /* stay on the sheet */ } }

  // ---------- one step of the game ----------
  function advance(dt) {
    const inp = bot ? bot.act(sim.state, sim.info) : override ? override : input.sample(dt);
    if (ramp < 1) ramp = Math.min(1, ramp + dt / 0.5);
    sim.setInput(inp);
    sim.step(dt * (0.3 + 0.7 * ramp));
    const events = sim.drainEvents();
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      audio.onEvent(ev);
      haptics.onEvent(ev);
      hud.onEvent(ev, bestEntry);
      hints(ev);
    }
    const state = sim.state;
    hud.update(state);
    audio.update(state, dt);
    if (hintUntil >= 0 && state.clock >= hintUntil) { hintUntil = -1; hud.hint(null); }
    if (state.phase === 'riding') coach(state, inp, dt);
    if (state.phase === 'done' && !resultShown) {
      resultShown = true;
      const result = sim.getResult();
      const saved = storage.record(result);
      hud.hide();
      audio.stopAll();
      input.reset();
      resultCard.show(result, saved);
      setMode('result');
    }
  }

  // Lines that follow what the thumb does: the three first-run lessons, how to finish, and what to do when stopped.
  function coach(state, inp, dt) {
    const b = state.bike, left = sim.info.doorS - b.s;
    if (!storage.hintSeen('stop')) {
      if (!stopHint && left < STOP_HINT_M) {
        stopHint = true; lesson = -1; storage.markHint('touch');
        hud.hint(HINTS.stop); hintUntil = -1;
      }
      if (stopHint) return;
    }
    if (lesson >= 0) {
      const L = LESSONS[lesson], was = lessonT;
      lessonT += dt;
      lessonGot += L.gain(inp, dt);                          // counts from the start: no lesson for what is already known
      if (lessonGot >= L.need || lessonT >= L.max) {
        const shown = was > 0;
        lesson = lesson + 1 < LESSONS.length ? lesson + 1 : -1;
        lessonGot = 0; lessonT = -LESSON_GAP;
        if (shown && hintUntil < 0) hud.hint(null);
        if (lesson < 0) storage.markHint('touch');
      } else if (lessonT > 0 && hintUntil < 0) hud.hint(L.text);
      return;
    }
    // Stopped on an open road for a while: say how to move. A queue ahead is a good reason to stand still.
    const front = b.v < 0.4 ? leaderClose(state) : null, parked = !!front && front.hazard && front.type !== 'bus';
    if (b.v < 0.4 && Math.abs(left) > 6 && (!front || parked)) stall += dt; else stall = 0;
    if (stall >= STALL_SECONDS && hintUntil < 0 && !stallHint) { stallHint = true; hud.hint(!inp.touching ? HINTS.lifted : parked ? HINTS.parked : HINTS.stalled); }
    else if (stallHint && b.v > 1) { stallHint = false; if (hintUntil < 0) hud.hint(null); }
  }
  function leaderClose(state) {
    const b = state.bike;
    for (const v of state.vehicles) if (v.s > b.s && v.s - v.len / 2 - b.s < 6 && Math.abs(v.x - b.x) < v.wid / 2 + 0.4) return v;
    return null;
  }

  // One-line hints for things that happen, each shown once.
  function hints(ev) {
    if (ev.type === 'start') {
      hud.hint(null); hintUntil = -1;
    } else if (ev.type === 'creak' && !stopHint && !storage.hintSeen('creak')) {
      storage.markHint('creak');
      hud.hint(HINTS.creak); hintUntil = ev.t + HINT_SECONDS;
    } else if (ev.type === 'rainStage' && ev.stage === 'warn' && !stopHint && !storage.hintSeen('amber')) {
      storage.markHint('amber');
      hud.hint(HINTS.amber); hintUntil = ev.t + HINT_SECONDS;
    } else if (ev.type === 'softBump' && ev.hard) {
      hud.hint(HINTS.hardHit); hintUntil = ev.t + HINT_SECONDS;
    } else if (ev.type === 'overshoot') {
      hud.hint(null); hintUntil = -1;
    } else if (ev.type === 'delivered' || ev.type === 'crashed' || ev.type === 'loadLost' || ev.type === 'cancelled') {
      if (ev.type === 'delivered') storage.markHint('stop');
      hud.hint(null); hintUntil = -1;
    }
  }

  function draw(dt) {
    if (drawFailed) return;
    try {
      renderer.render(sim.state, sim.alpha, { time, dt, reducedMotion: !!(motionQuery && motionQuery.matches) });
    } catch (err) {
      drawFailed = true;          // report once instead of sixty times a second
      console.error(err);
    }
    dirty = false;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = clamp((now - last) / 1000, 0, 1 / 30);
    last = now;
    if (manual || !sim) return;                       // manual mode: this loop neither advances nor draws
    if (mode === 'run') advance(dt);
    if (mode !== 'paused' || dirty) {                 // paused: draw once, then idle
      if (mode !== 'paused') time += dt;
      draw(dt);
    }
  }

  // ---------- wiring ----------
  {
    const btn = $('hud-pause');
    let lastTap = -1e9;
    btn.addEventListener('click', () => {
      const now = performance.now();
      if (now - lastTap < TAP_LOCK_MS) return;
      lastTap = now;
      pauseRun('pause', true);
    });
  }
  input.onFirstTouch(() => audio.unlock());
  for (const type of ['pointerup', 'keydown']) window.addEventListener(type, () => audio.unlock(), { passive: true });

  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseRun('hidden'); else { last = performance.now(); dirty = true; } });
  window.addEventListener('blur', () => pauseRun('pause'));
  window.addEventListener('pagehide', () => pauseRun('hidden'));
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
  if (coarseQuery && coarseQuery.addEventListener) coarseQuery.addEventListener('change', checkRotate);

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' && e.key !== 'p' && e.key !== 'P') return;
    if (!$('settings').hidden) { settings.hide(); dirty = true; return; }
    if (mode === 'run') pauseRun('pause'); else if (mode === 'paused') resumeRun(null);
  });

  cv.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    lost = true; lostOnBoard = mode === 'board' || mode === 'result';
    board.hide(); resultCard.hide(); settings.hide();      // the paused mode covers the HUD
    audio.suspend();
    input.reset();
    setMode('paused');
    pause.show('lost');
  });
  // The browser gave the picture back (the renderer rebuilds itself first): carry on from a normal pause.
  cv.addEventListener('webglcontextrestored', () => {
    if (!lost) return;
    lost = false; drawFailed = false;
    pause.hide();
    if (sim && (riding() || sim.state.phase === 'ready') && !lostOnBoard) { setMode('paused'); pause.show('pause'); }
    else { audio.resume(); showBoard(); }
  });

  // No page scroll, zoom or long-press menu anywhere (lists that scroll opt back in through touch-action).
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('touchmove', (e) => {
    if (!(e.target && e.target.closest && e.target.closest('.board-list, .slip-body, .panel'))) e.preventDefault();
  }, { passive: false });

  // ---------- boot ----------
  applySettings();
  resize();

  const urlOrder = parseInt(params.get('order') || '', 10);
  const urlBot = params.get('bot');
  if (urlBot) { botName = urlBot; }
  if (urlOrder >= 1 && urlOrder <= 6) {
    start(urlOrder, { double: params.get('double') === '1', seed: params.has('seed') ? Number(params.get('seed')) : undefined });
  } else {
    const l = storage.data.last;
    start(l.orderId, { double: l.double });
    showBoard();
  }
  requestAnimationFrame((t) => { last = t; frame(t); });

  // ---------- test hook (CONTRACT 7.4) ----------
  window.__game = {
    sim: () => sim,
    renderer,
    ui: { hud, board, result: resultCard, pause, settings, input, audio, haptics, storage },
    start(orderId = 1, opts = {}) { start(orderId, opts || {}); return sim; },
    setInput(obj) { override = obj ? { touching: true, ...obj } : null; },
    step(dt = 1 / 60, n = 1) {
      manual = true;
      for (let i = 0; i < n; i++) {
        if (mode === 'run') advance(dt);
        if (mode !== 'paused') time += dt;
        // steerDx is a per-frame request: once it has been handed to the sim it is spent
      }
      draw(dt);
      return sim.state.phase;
    },
    state: () => sim.state,
    result: () => sim.getResult(),
    autoplay(name) { botName = name || null; bot = botName ? createBot(botName) : null; },
    pause: () => pauseRun('pause'),
    resume: () => resumeRun(null),
    info: () => renderer.info(),
    mode: () => mode,
    get manual() { return manual; },
    set manual(v) { manual = !!v; last = performance.now(); },
  };
}

// Installed-app support: a service worker saves the page for offline play. It only runs when the page is served
// from its own https address (or localhost), never inside another page's frame.
try {
  const ownPage = window.top === window.self;
  const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (ownPage && secure && 'serviceWorker' in navigator && !params.has('nosw')) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
  }
} catch { /* no service worker: the page still works online */ }
