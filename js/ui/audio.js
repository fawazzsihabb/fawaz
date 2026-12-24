// Sound: a small WebAudio synth, oscillators and noise only (CONTRACT 6.4, SPEC section 14). No audio files.
// The context is created on the first touch, runs only while sound is on, the page is visible and the game is not
// paused, and is asked to resume on any later touch (phones interrupt it after a call or a trip to the home screen).

import { blinkOn } from '../sim/index.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const MAX_VOICES = 18;
const TOP_SPEED = 16.7;

export function createAudio() {
  let ac = null;
  let master = null;            // everything goes through here
  let noiseBuf = null;
  let enabled = true;           // the sound setting
  let held = false;             // the game is paused
  let voices = 0;
  let eng = null;               // engine drone nodes
  let rain = null;              // rain hiss nodes
  let rainSwell = 0;            // extra hiss right after the rain starts
  let lastBlink = false;
  let lastTick = 0;
  let engineCut = false;

  const hidden = () => typeof document !== 'undefined' && document.hidden;
  const wanted = () => enabled && !held && !hidden();
  const live = () => ac && wanted() && ac.state === 'running';

  function build() {
    master = ac.createGain();
    master.gain.value = 0.0001;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.18;
    master.connect(comp).connect(ac.destination);

    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;

    // Engine: two detuned saws and a sub, through a low-pass that opens with the throttle; a slow tremolo gives
    // the single-cylinder putter at idle.
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(), sub = ac.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'sawtooth'; sub.type = 'square';
    o2.detune.value = 9;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300; lp.Q.value = 1.2;
    const trem = ac.createGain(); trem.gain.value = 1;
    const lfo = ac.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 11;
    const lfoGain = ac.createGain(); lfoGain.gain.value = 0.3;
    lfo.connect(lfoGain).connect(trem.gain);
    const subGain = ac.createGain(); subGain.gain.value = 0.5;
    const out = ac.createGain(); out.gain.value = 0;
    o1.connect(lp); o2.connect(lp); sub.connect(subGain).connect(lp);
    lp.connect(trem).connect(out).connect(master);
    o1.start(); o2.start(); sub.start(); lfo.start();
    eng = { o1, o2, sub, lp, lfo, lfoGain, out };

    // Rain: looped noise, band-limited.
    const src = ac.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1400;
    const lp2 = ac.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 7500;
    const rg = ac.createGain(); rg.gain.value = 0;
    src.connect(hp).connect(lp2).connect(rg).connect(master);
    src.start();
    rain = { src, out: rg };
  }

  // Bring the context in line with what is wanted right now.
  function sync() {
    if (!ac) return;
    try {
      const t = ac.currentTime;
      if (wanted()) {
        if (ac.state !== 'running') ac.resume().catch(() => {});
        master.gain.cancelScheduledValues(t);
        master.gain.setTargetAtTime(0.6, t, 0.03);
      } else {
        master.gain.cancelScheduledValues(t);
        master.gain.setValueAtTime(0.0001, t);          // silent at once, then stop the clock
        if (ac.state === 'running') ac.suspend().catch(() => {});
      }
    } catch { /* a context that refuses is simply silent */ }
  }

  function unlock() {
    try {
      if (!ac) {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AC) return;
        ac = new AC();
        build();
      }
      sync();
    } catch { ac = null; }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', sync);
    // Any later touch or key gets a stopped context going again.
    const again = () => { if (ac && wanted() && ac.state !== 'running') sync(); };
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
      document.addEventListener(type, again, { passive: true, capture: true });
    }
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', sync);
    window.addEventListener('pageshow', sync);
  }

  function track(node, endTime) {
    voices++;
    node.onended = () => { voices = Math.max(0, voices - 1); };
    node.stop(endTime);
  }
  function dest(pan) {
    if (!pan || !ac.createStereoPanner) return master;
    const p = ac.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    p.connect(master);
    return p;
  }

  // tone({ freq, to, dur, type, vol, delay, attack })
  function tone({ freq = 440, to = 0, dur = 0.1, type = 'sine', vol = 0.2, delay = 0, attack = 0.006, pan = 0 } = {}) {
    if (!live() || voices >= MAX_VOICES) return;
    try {
      const t = ac.currentTime + delay;
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(clamp(freq, 20, 9000), t);
      if (to) o.frequency.exponentialRampToValueAtTime(clamp(to, 20, 9000), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(clamp(vol, 0, 1), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(dest(pan));
      o.start(t);
      track(o, t + dur + 0.03);
    } catch { /* ignore */ }
  }

  // burst({ dur, freq, to, q, type, vol, delay, attack, pan }): filtered noise
  function burst({ dur = 0.12, freq = 1200, to = 0, q = 1, type = 'bandpass', vol = 0.2, delay = 0, attack = 0.004, pan = 0 } = {}) {
    if (!live() || voices >= MAX_VOICES) return;
    try {
      const t = ac.currentTime + delay;
      const src = ac.createBufferSource(); src.buffer = noiseBuf;
      const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q;
      f.frequency.setValueAtTime(clamp(freq, 30, 12000), t);
      if (to) f.frequency.exponentialRampToValueAtTime(clamp(to, 30, 12000), t + dur);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(clamp(vol, 0, 1), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f).connect(g).connect(dest(pan));
      src.start(t, Math.random() * 1.5);
      track(src, t + dur + 0.03);
    } catch { /* ignore */ }
  }

  const thud = (vol = 0.5, f = 90, delay = 0) => {
    tone({ freq: f, to: f * 0.5, dur: 0.18, type: 'sine', vol, delay });
    burst({ dur: 0.1, freq: 220, q: 0.7, type: 'lowpass', vol: vol * 0.6, delay });
  };

  function onEvent(ev) {
    if (!ev) return;
    switch (ev.type) {
      case 'start': engineCut = false; break;
      case 'creak': {
        const lv = clamp(ev.level || 0, 0, 1);
        burst({ dur: 0.09, freq: 520 + 900 * lv, to: 620 + 1100 * lv, q: 14, vol: 0.22 + 0.25 * lv });
        tone({ freq: 180 + 160 * lv, to: 230 + 200 * lv, dur: 0.07, type: 'sawtooth', vol: 0.03 + 0.03 * lv });
        break;
      }
      case 'drop':
        burst({ dur: 0.07, freq: 950, q: 3, vol: 0.5 });
        burst({ dur: 0.08, freq: 700, q: 3, vol: 0.4, delay: 0.09 });
        burst({ dur: 0.12, freq: 520, q: 2.5, vol: 0.3, delay: 0.21 });
        tone({ freq: 150, to: 90, dur: 0.09, type: 'triangle', vol: 0.25 });
        break;
      case 'closeShave':
        burst({ dur: 0.34, freq: 500, to: 2600, q: 1.4, vol: 0.28, attack: 0.12, pan: (ev.side || 0) * 0.8 });
        break;
      case 'scrape':
        burst({ dur: 0.28, freq: 2600, to: 1500, q: 1.6, vol: 0.45, pan: (ev.side || 0) * 0.5 });
        thud(0.45, 95, 0.02);
        break;
      case 'softBump': thud(ev.hard ? 1 : 0.6, ev.hard ? 60 : 80); break;
      case 'pothole':
        thud(0.3 + 0.2 * clamp(ev.strength || 0.5, 0, 1.5), 115);
        if (ev.kind === 'puddle') burst({ dur: 0.3, freq: 3200, to: 1800, q: 0.8, vol: 0.2 });
        break;
      case 'tell':
        if (ev.kind === 'door') {
          burst({ dur: 0.025, freq: 3200, q: 4, vol: 0.4 });
          tone({ freq: 880, to: 620, dur: 0.035, type: 'square', vol: 0.08, delay: 0.05 });
          burst({ dur: 0.03, freq: 2100, q: 4, vol: 0.3, delay: 0.06 });
        }
        break;
      case 'thunder': {
        const s = clamp(ev.strength == null ? 0.7 : ev.strength, 0, 1) * (ev.distant ? 0.45 : 1);
        const f = ev.distant ? 90 : 150;
        if (!ev.distant) burst({ dur: 0.25, freq: 900, q: 0.5, type: 'lowpass', vol: 0.5 * s });
        burst({ dur: 2.6, freq: f, q: 0.6, type: 'lowpass', vol: 0.9 * s, attack: ev.distant ? 0.5 : 0.05, delay: ev.distant ? 0 : 0.12 });
        burst({ dur: 1.8, freq: f * 0.7, q: 0.6, type: 'lowpass', vol: 0.6 * s, attack: 0.3, delay: 0.9 });
        break;
      }
      case 'rainStart': rainSwell = 1; break;
      case 'gate':
        tone({ freq: 660, dur: 0.4, type: 'sine', vol: 0.14 });
        tone({ freq: 880, dur: 0.55, type: 'sine', vol: 0.12, delay: 0.14 });
        break;
      case 'delivered':
        for (const [f, d] of [[784, 0], [988, 0.13], [1175, 0.26]]) {
          tone({ freq: f, dur: 0.7, type: 'sine', vol: 0.18, delay: d });
          tone({ freq: f * 2.01, dur: 0.35, type: 'sine', vol: 0.05, delay: d });
        }
        break;
      case 'crashed':
        engineCut = true;
        burst({ dur: 0.5, freq: 900, to: 200, q: 0.5, type: 'lowpass', vol: 0.9 });
        burst({ dur: 0.18, freq: 3000, q: 1, vol: 0.35 });
        thud(0.8, 70);
        break;
      case 'cancelWarn':
        for (const d of [0, 0.22]) tone({ freq: 740, dur: 0.12, type: 'triangle', vol: 0.18, delay: d });
        break;
      case 'cancelled':
      case 'loadLost':
        tone({ freq: 440, dur: 0.22, type: 'triangle', vol: 0.2 });
        tone({ freq: 311, dur: 0.4, type: 'triangle', vol: 0.2, delay: 0.2 });
        break;
      default: break;
    }
  }

  // Continuous voices, once per frame while a run is on screen.
  function update(state, dt) {
    if (!live() || !state) return;
    try {
      const t = ac.currentTime;
      const b = state.bike;
      const riding = state.phase === 'riding' || state.phase === 'overshoot';
      const ready = state.phase === 'ready';
      const v = clamp(b.v / TOP_SPEED, 0, 1);
      const thr = clamp(b.throttle || 0, 0, 1);
      const on = (riding || ready) && !engineCut && !(b.down > 0);
      const f = 36 + 92 * v + 10 * thr;
      eng.o1.frequency.setTargetAtTime(f, t, 0.06);
      eng.o2.frequency.setTargetAtTime(f * 1.5, t, 0.06);
      eng.sub.frequency.setTargetAtTime(f * 0.5, t, 0.06);
      eng.lp.frequency.setTargetAtTime(260 + 900 * thr + 700 * v, t, 0.08);
      eng.lfo.frequency.setTargetAtTime(9 + 30 * v, t, 0.1);
      eng.lfoGain.gain.setTargetAtTime(0.32 * (1 - v), t, 0.1);
      eng.out.gain.setTargetAtTime(on ? 0.05 + 0.07 * thr + 0.05 * v : 0, t, on ? 0.08 : 0.04);

      rainSwell = Math.max(0, rainSwell - dt / 2.5);
      const r = clamp(state.rain ? state.rain.intensity : 0, 0, 1);
      rain.out.gain.setTargetAtTime(0.2 * r + 0.12 * rainSwell * r, t, 0.2);

      // Indicator tick: any vehicle or bike within 15 m that is blinking, on each edge of the shared blink.
      const blink = blinkOn(state.clock);
      if (blink !== lastBlink) {
        lastBlink = blink;
        if (riding && t - lastTick > 0.1 && nearIndicator(state)) {
          lastTick = t;
          burst({ dur: 0.018, freq: blink ? 2400 : 1800, q: 6, vol: 0.2 });
        }
      }
    } catch { /* ignore */ }
  }

  function nearIndicator(state) {
    const s = state.bike.s;
    const lists = [state.vehicles, state.aiBikes];
    for (const list of lists) {
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if ((e.indL || e.indR || e.hazard) && Math.abs(e.s - s) < 15) return true;
      }
    }
    return false;
  }

  // Silence the continuous voices (board, result card). They come back with the next update().
  function stopAll() {
    if (!ac || !eng) return;
    try {
      const t = ac.currentTime;
      eng.out.gain.cancelScheduledValues(t); eng.out.gain.setTargetAtTime(0, t, 0.08);
      rain.out.gain.cancelScheduledValues(t); rain.out.gain.setTargetAtTime(0, t, 0.3);
    } catch { /* ignore */ }
    rainSwell = 0; engineCut = false;
  }

  return {
    unlock,
    setEnabled(on) { enabled = !!on; sync(); },
    update,
    onEvent,
    suspend() { held = true; sync(); },
    resume() { held = false; sync(); },
    stopAll,
    // for tests and the settings sheet
    get state() { return ac ? ac.state : 'none'; },
    get voices() { return voices; },
    blip() { tone({ freq: 660, dur: 0.12, vol: 0.15 }); },
  };
}
