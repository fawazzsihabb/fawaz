// One-thumb input: pointer samples -> { steerDx, throttle, brake, touching } for sim.setInput (CONTRACT section 3).
//
// Two layers:
//   createInputCore(opts)  pure logic, no DOM and no clock. Feed it down/move/up samples in CSS px and call
//                          sample(dt) once per frame. Unit tests drive this directly.
//   createInput(stage)     wires pointer and key events on the stage element to a core.

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const SENSITIVITY = [0.8, 1.0, 1.25];

const DEAD = 14;        // px at k = 1: nothing happens inside this
const FULL = 70;        // px: full throttle or brake
const RELEASE = 9;      // px: back to neutral below this, once out of neutral
const TRAIL = 84;       // px: beyond this the anchor follows the thumb
const STEER_FAST = 600; // px/s sideways: vertical value is frozen above this
const SPEED_TAU = 0.04; // s, how fast the sideways speed estimate falls
const KEY_STEER = 3.0;  // m/s of steerDx while an arrow key is held

export function createInputCore({ steerSpan = 11.7 } = {}) {
  let vw = 390, vh = 780, k = 1, sens = 1;
  let id = null;          // tracked pointer
  let px = 0, py = 0;     // its last position
  let anchorY = 0;
  let dxSum = 0;          // sideways px since the last sample
  let hSpeed = 0;         // smoothed sideways speed, px/s
  let zone = 0;           // 0 neutral, 1 throttle, -1 brake
  let throttle = 0, brake = 0;

  function drop() { id = null; dxSum = 0; hSpeed = 0; zone = 0; throttle = 0; brake = 0; }

  return {
    setViewport(w, h) { vw = Math.max(1, w); vh = Math.max(1, h); k = clamp(vh / 780, 0.75, 1.15); },
    setSensitivity(mult) { sens = Number.isFinite(mult) && mult > 0 ? mult : 1; },
    get active() { return id !== null; },
    get pointerId() { return id; },
    get anchorY() { return anchorY; },
    get scale() { return k; },

    // First pointer only. Returns true when this pointer became the tracked one.
    down(pointerId, x, y) {
      if (id !== null) return false;
      id = pointerId; px = x; py = y; anchorY = y;
      dxSum = 0; hSpeed = 0; zone = 0; throttle = 0; brake = 0;
      return true;
    },
    move(pointerId, x, y) {
      if (pointerId !== id) return;
      dxSum += x - px;
      px = x; py = y;
    },
    // Lift or cancel. A second finger that is still down does not take over: a new touch is needed.
    up(pointerId) { if (pointerId === id) drop(); },
    reset: drop,

    sample(dt) {
      if (id === null) return { steerDx: 0, throttle: 0, brake: 0, touching: false };
      const steerDx = dxSum * steerSpan / vw * sens;
      const inst = dt > 0 ? Math.abs(dxSum) / dt : 0;
      hSpeed = Math.max(inst, dt > 0 ? hSpeed * Math.exp(-dt / SPEED_TAU) : hSpeed);   // rises at once, falls smoothly
      dxSum = 0;

      // The anchor trails the thumb so that reversing always answers within TRAIL px.
      let d = anchorY - py;                       // up is positive
      const lim = TRAIL * k;
      if (d > lim) { anchorY = py + lim; d = lim; } else if (d < -lim) { anchorY = py - lim; d = -lim; }

      if (hSpeed <= STEER_FAST) {                 // steering fast: keep the last throttle and brake
        const dead = DEAD * k, rel = RELEASE * k, span = (FULL - DEAD) * k;
        if (zone === 0) { if (d > dead) zone = 1; else if (d < -dead) zone = -1; }
        else if (Math.abs(d) < rel) zone = 0;
        else if (zone === 1 && d < -dead) zone = -1;
        else if (zone === -1 && d > dead) zone = 1;
        throttle = zone === 1 ? clamp((d - dead) / span, 0, 1) : 0;
        brake = zone === -1 ? clamp((-d - dead) / span, 0, 1) : 0;
      }
      return { steerDx, throttle, brake, touching: true };
    },
  };
}

// stageEl: the element that receives the thumb (its CSS sets touch-action: none).
export function createInput(stageEl, { steerSpan = 11.7 } = {}) {
  const core = createInputCore({ steerSpan });
  let hudBand = 0;
  let firstTouch = null, firstFired = false;
  let lockUntil = 0;             // new touches before this time do not steer (double-tap guard after a button)
  let early = null;              // a thumb that landed inside the lock and stayed down
  const keys = { left: false, right: false, up: false, down: false };
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  const local = (e) => {
    const r = stageEl.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onUi = (e) => !!(e.target && e.target.closest && e.target.closest('button, a, input, [data-ui]'));

  function begin(pointerId, x, y) {
    if (!core.down(pointerId, x, y)) return false;
    try { stageEl.setPointerCapture(pointerId); } catch { /* not capturable: moves still arrive while over the stage */ }
    if (!firstFired) { firstFired = true; if (firstTouch) firstTouch(); }
    return true;
  }

  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (onUi(e)) return;
    const p = local(e);
    if (p.y < hudBand) return;
    if (core.active) return;                                  // first pointer only
    if (now() < lockUntil) { early = e.pointerId; return; }
    begin(e.pointerId, p.x, p.y);
    if (e.cancelable) e.preventDefault();
  }
  function onMove(e) {
    if (early !== null && e.pointerId === early && !core.active && now() >= lockUntil) {
      const p = local(e);
      early = null;
      begin(e.pointerId, p.x, p.y);                           // it stayed down past the lock: its first move starts
      return;
    }
    if (e.pointerId !== core.pointerId) return;
    // Coalesced samples keep the sideways sum exact; the last one is what matters for the anchor.
    const p = local(e);
    core.move(e.pointerId, p.x, p.y);
  }
  function onUp(e) {
    if (e.pointerId === early) early = null;
    if (e.pointerId !== core.pointerId) return;
    core.up(e.pointerId);
    try { stageEl.releasePointerCapture(e.pointerId); } catch { /* already released */ }
  }
  const stop = (e) => { if (e.cancelable) e.preventDefault(); };

  const KEYMAP = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', a: 'left', d: 'right', w: 'up', s: 'down' };
  let keysOn = true;
  function onKey(e) {
    const name = KEYMAP[e.key];
    if (!name || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && t.closest && t.closest('button, input, select, textarea')) return;   // keys on a focused control belong to it
    const down = e.type === 'keydown';
    if (down && !keysOn) return;
    keys[name] = down;
    if (down && !firstFired && now() >= lockUntil) { firstFired = true; if (firstTouch) firstTouch(); }
    if (down) e.preventDefault();
  }
  function onBlur() { keys.left = keys.right = keys.up = keys.down = false; }

  stageEl.addEventListener('pointerdown', onDown);
  stageEl.addEventListener('pointermove', onMove);
  stageEl.addEventListener('pointerup', onUp);
  stageEl.addEventListener('pointercancel', onUp);
  stageEl.addEventListener('contextmenu', stop);
  stageEl.addEventListener('dragstart', stop);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  window.addEventListener('blur', onBlur);

  return {
    core,
    sample(dt) {
      const out = core.sample(dt);
      const anyKey = keys.left || keys.right || keys.up || keys.down;
      if (anyKey && !out.touching && firstFired) {
        out.touching = true;
        out.steerDx = ((keys.right ? 1 : 0) - (keys.left ? 1 : 0)) * KEY_STEER * dt;
        out.throttle = keys.up && !keys.down ? 1 : 0;
        out.brake = keys.down ? 1 : 0;
      }
      return out;
    },
    // Drop the pointer and anchor. lockMs: touches that land this soon are ignored, so the second tap of a double
    // tap on a button cannot start or steer the run. A thumb that stays down past the lock starts with its first move.
    reset({ lockMs = 0 } = {}) {
      const pid = core.pointerId;
      core.reset();
      if (pid !== null) { try { stageEl.releasePointerCapture(pid); } catch { /* fine */ } }
      early = null; firstFired = false;
      lockUntil = lockMs > 0 ? now() + lockMs : 0;
      onBlur();
    },
    // Take over a touch that landed on an overlay (the "Touch to ride" sheet): fresh anchor at that point.
    adopt(e) {
      if (!e || typeof e.pointerId !== 'number' || core.active) return false;
      const p = local(e);
      lockUntil = 0;
      return begin(e.pointerId, p.x, Math.max(p.y, hudBand));
    },
    setViewport(w, h) { core.setViewport(w, h); },
    setSensitivity(mult) { core.setSensitivity(mult); },
    setHudBand(px) { hudBand = Math.max(0, px || 0); },
    setKeys(on) { keysOn = !!on; if (!on) onBlur(); },
    onFirstTouch(fn) { firstTouch = typeof fn === 'function' ? fn : null; },
    destroy() {
      stageEl.removeEventListener('pointerdown', onDown);
      stageEl.removeEventListener('pointermove', onMove);
      stageEl.removeEventListener('pointerup', onUp);
      stageEl.removeEventListener('pointercancel', onUp);
      stageEl.removeEventListener('contextmenu', stop);
      stageEl.removeEventListener('dragstart', stop);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', onBlur);
    },
  };
}
