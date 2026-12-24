// Haptics: navigator.vibrate where the browser has it (Android), skipped silently elsewhere (CONTRACT 6.4).

const PATTERNS = {
  creak: 10,
  drop: 40,
  scrape: 60,
  softBump: 60,
  pothole: 30,
  delivered: [30, 40, 30],
  crashed: 200,
  loadLost: 80,
  cancelWarn: 30,
  cancelled: 80,
};

export function createHaptics() {
  let enabled = true;
  let lastCreak = 0;

  function buzz(pattern) {
    if (!enabled) return false;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') return navigator.vibrate(pattern) !== false;
    } catch { /* refused inside a frame, or not allowed yet */ }
    return false;
  }

  return {
    setEnabled(on) {
      enabled = !!on;
      if (!enabled) { try { if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(0); } catch { /* ignore */ } }
    },
    onEvent(ev) {
      if (!ev || !(ev.type in PATTERNS)) return;
      if (ev.type === 'creak') {                      // ticks, not a continuous buzz
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (now - lastCreak < 170) return;
        lastCreak = now;
      }
      buzz(PATTERNS[ev.type]);
    },
    buzz,
  };
}
