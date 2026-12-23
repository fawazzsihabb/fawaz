// Shared helpers for the shell and the games: palette, saved data, sound, haptics.

export const PALETTE = Object.freeze({
  navy: '#131a52',
  cobalt: '#2b3fd6',
  coral: '#ff6a4d',
  butter: '#ffd95a',
  mint: '#7ef0c5',
  white: '#f4f1ff',
});

export const FONT_DISPLAY = '"Bagel Fat One", "Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif';
export const FONT_BODY = '"Onest", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// ---------- Saved data (this browser only; the page works without it) ----------
const KEY = 'thumbbreak.v1';
const mem = { best: {}, muted: false, data: {} };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (saved && typeof saved === 'object') {
    if (saved.best && typeof saved.best === 'object') Object.assign(mem.best, saved.best);
    if (saved.data && typeof saved.data === 'object') Object.assign(mem.data, saved.data);
    mem.muted = saved.muted === true;
  }
} catch { /* private mode or blocked storage: play without saving */ }

function flush() {
  try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { /* ignore */ }
}

export const store = {
  best(id) { const n = Number(mem.best[id]); return Number.isFinite(n) && n > 0 ? n : 0; },
  setBest(id, n) { mem.best[id] = n; flush(); },
  get muted() { return mem.muted; },
  set muted(v) { mem.muted = !!v; flush(); },
  load(id, key, fallback) {
    const bag = mem.data[id];
    return bag && Object.prototype.hasOwnProperty.call(bag, key) ? bag[key] : fallback;
  },
  save(id, key, value) {
    if (!mem.data[id] || typeof mem.data[id] !== 'object') mem.data[id] = {};
    mem.data[id][key] = value;
    flush();
  },
};

// ---------- Sound: tiny synth blips, created on the first touch ----------
export function createAudio() {
  let ac = null;
  let master = null;
  let noiseBuf = null;
  let voices = 0;

  let waking = 0;   // a context that was just asked to start still accepts scheduled sounds for a moment

  const live = () => ac && !store.muted && voices < 14 && (ac.state === 'running' || performance.now() < waking);

  function unlock() {
    try {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ac = new AC();
        master = ac.createGain();
        master.gain.value = 0.55;
        master.connect(ac.destination);
      }
      // 'suspended' before the first tap, 'interrupted' on iOS after a call or a trip to the home screen.
      if (ac.state !== 'running') {
        waking = performance.now() + 250;
        ac.resume().catch(() => {});
      }
    } catch { ac = null; }
  }

  function track(node, endTime) {
    voices++;
    node.onended = () => { voices = Math.max(0, voices - 1); };
    node.stop(endTime);
  }

  // tone(440, 0.08, { type: 'square'|'sine'|'triangle'|'sawtooth', vol: 0..1, slide: Hz added by the end, delay: s })
  function tone(freq = 440, dur = 0.08, opts = {}) {
    if (!live()) return;
    try {
      const { type = 'square', vol = 0.18, slide = 0, delay = 0 } = opts;
      const t = ac.currentTime + Math.max(0, delay);
      const d = clamp(dur, 0.01, 2);
      const f = clamp(freq, 30, 8000);
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(clamp(f + slide, 30, 8000), t + d);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(clamp(vol, 0, 1), t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(master);
      o.start(t);
      track(o, t + d + 0.03);
    } catch { /* ignore */ }
  }

  // noise(0.12, { vol: 0..1, freq: band centre in Hz, delay: s }) for thuds, swishes and crashes
  function noise(dur = 0.12, opts = {}) {
    if (!live()) return;
    try {
      const { vol = 0.2, freq = 1600, delay = 0 } = opts;
      if (!noiseBuf) {
        noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
        const ch = noiseBuf.getChannelData(0);
        for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
      }
      const t = ac.currentTime + Math.max(0, delay);
      const d = clamp(dur, 0.01, 1);
      const src = ac.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = clamp(freq, 60, 9000);
      bp.Q.value = 0.9;
      const g = ac.createGain();
      g.gain.setValueAtTime(clamp(vol, 0, 1), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      src.connect(bp).connect(g).connect(master);
      src.start(t, Math.random() * 0.5);
      track(src, t + d + 0.03);
    } catch { /* ignore */ }
  }

  return { unlock, tone, noise };
}

// Haptics exist on Android only, and may be refused inside a frame.
export function buzz(ms = 10) {
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch { /* ignore */ }
}
