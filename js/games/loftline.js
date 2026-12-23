// Loftline: up to five balls rise and fall in fixed columns. A tap anywhere strikes the lowest descending ball that is
// touching the catch strip; the closer to the centre line, the longer its next flight. A ball that falls clear of the
// strip ends the run. There is no randomness: every arrival time is set by the player's own taps.
//
// All vertical positions and speeds are kept in units of the field height (0 = top, 1 = bottom) and columns are
// fractions of the width, so a resize needs no state conversion: draw() simply uses the w/h it is given.

import { PALETTE, clamp } from '../kit.js';

// ---------- Layout (fractions of the field) ----------
const LINE_Y = 0.76;          // centre line, in the middle of the strip: late is as forgiving as early
const STRIP_TOP = 0.65;       // catch strip. The rule is what the player sees: a ball can be struck while any part of
const STRIP_BOT = 0.87;       // its disc touches the strip, and it is lost once it has fallen clear of the bottom edge
const GOOD_TOP = 0.685;       // lighter band inside the strip
const GOOD_BOT = 0.835;
const PERFECT = 0.028;        // |y - line| for a Perfect: roughly "the disc overlaps the line"
const HOVER_Y = 0.26;         // where a new ball waits; also the peak of a Perfect flight
const GUIDE_TOP = 0.14;
const COL_X0 = 0.16;          // column x = w * (COL_X0 + COL_DX * col)
const COL_DX = 0.17;
const JOIN_ORDER = [2, 1, 3, 0, 4];
const MAX_BALLS = 5;

// ---------- Flight ----------
const T0_BASE = 2.0;          // flight time of a Perfect hit, seconds
const T0_START = 2.4;         // the first flights are slower: a run opens with a gentle ball and reaches T0_BASE
const WARM_HITS = 4;          // after this many hits
const T0_MIN = 1.4;
const T0_RAMP = 0.0075;       // seconds of flight time lost per second of play once all five balls are up. The ramp
                              // follows the clock, not the hit count, so every pause between balls shrinks in
                              // proportion; a per-hit ramp shortens each ball against the one before it and slowly
                              // welds neighbours into a single arrival.
const K_PERFECT = 1.0;        // flight time multipliers by grade
const K_GOOD = 0.92;
const K_SCUFF = 0.74;

// ---------- Ramp ----------
const BALLS_AT = [0, 5, 14, 28, 46];   // total hits at which ball 1..5 joins
const HOVER_MIN = 1.0;        // a newcomer hovers at least this long,
const SLOT_EARLY = 0.005;     // then lets go so that it lands in the middle of the widest pause in the juggle
const SLOT_LATE = 0.055;      // (it may land this much before / after the exact middle; one frame is at most 0.05 s)
const GAP = 0.18;             // if the pattern keeps shifting under it, it settles for this far from every arrival
const GAP_RELAXED = 0.12;     // and, after RELAX_AFTER seconds of waiting, for this
const RELAX_AFTER = 6.0;

// ---------- Taps ----------
const TAP_LOOKAHEAD = 0.034;  // max wall time credited to a tap since the last update (removes frame quantisation)
const START_GRACE = 0.35;     // a second thumb landing with the first touch, or a double-tap to start, is not a tap
const RESUME_GAP = 0.25;      // wall seconds without an update: the run was paused. The shell swallows the touch that
                              // resumes it; a second thumb or a double tap arriving within START_GRACE of that touch
                              // may strike a ball but is never a stray tap
const JAM_BASE = 0.10;        // a stray tap locks the line for JAM_BASE + JAM_PER_HEAT * heat. One stray tap costs
const JAM_PER_HEAT = 0.10;    // 0.10 s; sustained mashing reaches 0.50 s, well over the time a ball spends on the strip
const HEAT_MAX = 4;
const HEAT_DECAY = 1.0;       // per second
const MULT_MAX = 8;

// ---------- Run end ----------
const DROP_FREEZE = 0.25;     // everything holds still this long, then api.end
const END_DELAY = 0.5;        // the dropped ball falls out of the field while the shell waits to show the sheet
const SAVE_SHOW = 0.6;        // "Save!" stays in the status line this long

// ---------- Feedback ----------
const DIP_TIME = 0.12;        // centre line dip on every tap
const SQUASH_TIME = 0.08;
const RING_TIME = 0.25;       // Perfect: ring out to 3R
const GOOD_RING_TIME = 0.15;  // Good: a lesser ring, out to 1.6R
const WOBBLE_TIME = 0.3;      // Scuff: the ball turns pale and shakes
const SAVE_FLASH = 0.15;      // Save: the centre line flashes butter
const TRAIL_TIME = 0.45;
const TRAIL_STEP = 0.028;     // seconds between the five trail dots
const TICK_LEAD = 0.6;        // the proximity tick grows over the last 0.6 s before arrival
const NOTES = [262, 294, 330, 392, 440];   // column notes, left to right
const SCUFF_DETUNE = Math.pow(2, -35 / 1200);

// Sound options are constants so a tap allocates nothing.
const SND_PERFECT = { type: 'triangle', vol: 0.22 };
const SND_OCTAVE = { type: 'sine', vol: 0.08 };
const SND_GOOD = { type: 'triangle', vol: 0.18 };
const SND_SCUFF = { type: 'square', vol: 0.08 };
const SND_WHIFF = { vol: 0.16, freq: 900 };
const SND_JAM = { vol: 0.06, freq: 2400 };
const SND_RELEASE = { type: 'sine', vol: 0.14 };
const SND_MULT_A = { type: 'triangle', vol: 0.16, delay: 0.07 };
const SND_MULT_B = { type: 'triangle', vol: 0.16, delay: 0.13 };
const SND_DROP = { type: 'sawtooth', vol: 0.2, slide: -150 };
const SND_DROP_NOISE = { vol: 0.24, freq: 320 };

const READY = 0, PLAY = 1, DROP = 2, ENDED = 3;
const PHASES = ['ready', 'play', 'drop', 'ended'];
const HOVER = 0, FLY = 1;
const Q_NONE = 0, Q_PERFECT = 1, Q_GOOD = 2, Q_SCUFF = 3;
const GRADES = ['', 'perfect', 'good', 'scuff'];
const TAU = Math.PI * 2;
const LONG_AGO = -100;

const ballR = (w, h) => clamp(Math.min(0.05 * w, 0.03 * h), 12, 26);   // disc radius in CSS px

// Rounded bar, built from arcs so it needs no newer canvas API.
function bar(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export default {
  id: 'loftline',
  title: 'Loftline',
  tagline: 'Juggle five balls by timing',
  hint: 'Tap anywhere as a ball crosses the line',
  hintAt: 'middle',   // clear of both the waiting ball (top) and the catch strip (bottom) at every field size
  accent: '#ffd95a',
  multiTap: true,

  // Three balls juggled over the strip. Staggered phases, so the still frame (t = 0) also reads.
  icon(g, size, t) {
    const line = size * 0.72;
    g.fillStyle = PALETTE.cobalt;
    g.fillRect(0, size * 0.6, size, size * 0.26);
    g.fillStyle = PALETTE.white;
    g.fillRect(size * 0.08, line - size * 0.02, size * 0.84, size * 0.04);
    g.fillStyle = PALETTE.butter;
    for (let i = 0; i < 3; i++) {
      const p = (t / 1.3 + 0.12 + i * 0.36) % 1;
      const y = line - size * 0.5 * 4 * p * (1 - p);
      const stretch = 1 + 0.18 * Math.abs(1 - 2 * p);
      g.beginPath();
      g.ellipse(size * (0.24 + 0.26 * i), y, size * 0.105 / stretch, size * 0.105 * stretch, 0, 0, TAU);
      g.fill();
    }
  },

  create(api) {
    const C = api.colors;

    // Fixed pool: ball i is the i-th to join. Effects (ring, squash, wobble, trail) are derived from the ball's last
    // hit, so there are no particles to allocate. A flight is longer than every effect, so one slot per ball is enough.
    const balls = [];
    for (let i = 0; i < MAX_BALLS; i++) {
      balls.push({
        col: JOIN_ORDER[i], state: HOVER,
        t0: 0, y0: HOVER_Y, v0: 0, g: 1,   // flight: y = y0 - v0*tau + g*tau^2/2, v0 upward positive
        arrival: 0,                         // clock time of the next descending line crossing
        since: 0,                           // clock time the hover began
        hitT: LONG_AGO, hitY: 0, hitQ: Q_NONE,
      });
    }

    let phase = READY;
    let clock = 0;          // game time; advances only in update()
    let lastWall = 0;       // performance.now() at the last update, for sub-frame tap times
    let count = 0;          // balls in play, hovering one included
    let hoverIdx = -1;      // pool index of the ball waiting to be released, or -1
    let hits = 0, score = 0, mult = 1;
    let heat = 0, jamUntil = 0;
    let rampAt = -1;        // clock time the fifth ball was let go and the tempo began to tighten, or -1
    let resumeT = LONG_AGO; // clock time of the first update after a pause
    let tapT = LONG_AGO;    // last tap, for the line dip
    let saveT = LONG_AGO;   // last Save, for the line flash
    let saveUntil = 0;      // > 0 while "Save!" is in the status line
    let dropIdx = -1, dropT = 0, fallT = 0;
    let endCalls = 0;
    let nPerfect = 0, nGood = 0, nScuff = 0, nWhiff = 0, nSave = 0, lastGrade = '';

    // ----- model -----
    // Flight time of a Perfect hit launched at clock time t.
    function tempo(t) {
      if (hits < WARM_HITS) return T0_START - (T0_START - T0_BASE) * hits / WARM_HITS;
      if (rampAt < 0) return T0_BASE;
      return Math.max(T0_MIN, T0_BASE - T0_RAMP * (t - rampAt));
    }

    // Disc radius in field heights. The strip rule is "the disc touches the strip", so it uses the drawn size.
    const reach = () => ballR(api.w, api.h) / Math.max(1, api.h);

    function ballY(b, t) {
      if (b.state === HOVER) return HOVER_Y;
      const tau = t > b.t0 ? t - b.t0 : 0;   // a tap can be stamped a few ms ahead of the clock
      return b.y0 - b.v0 * tau + 0.5 * b.g * tau * tau;
    }
    // Downward speed in h/s (negative while rising).
    function ballVy(b, t) {
      if (b.state === HOVER) return 0;
      const tau = t > b.t0 ? t - b.t0 : 0;
      return b.g * tau - b.v0;
    }

    function flying() {
      let n = 0;
      for (let i = 0; i < count; i++) if (balls[i].state === FLY) n++;
      return n;
    }

    function wantedBalls() {
      let n = 1;
      while (n < MAX_BALLS && hits >= BALLS_AT[n]) n++;
      return n;
    }

    function showStatus() {
      const n = flying();
      api.setStatus(n ? `x${mult} \u00b7 ${n} up` : '');
    }

    function addHover() {
      const b = balls[count];
      b.state = HOVER;
      b.since = clock;
      b.hitT = LONG_AGO;
      b.hitQ = Q_NONE;
      hoverIdx = count++;
    }

    // Let go of the hovering ball: it falls from rest and reaches the line after T0/2.
    function release(t) {
      const b = balls[hoverIdx];
      const T0 = tempo(t);
      b.state = FLY;
      b.t0 = t;
      b.y0 = HOVER_Y;
      b.v0 = 0;
      b.g = 4 / (T0 * T0);
      b.arrival = t + T0 / 2;
      hoverIdx = -1;
      if (count === MAX_BALLS && rampAt < 0) rampAt = t;
      api.tone(660, 0.08, SND_RELEASE);
      if (!saveUntil) showStatus();
    }

    // A newcomer is let go so that it first lands in the middle of the widest pause in the juggle, which keeps the
    // rhythm even (two balls alternate, four land a steady beat apart) instead of bunching the newcomer up behind
    // another ball. The juggle is read as repeating every T0: each flying ball's known arrival, taken modulo T0.
    // Every arrival was fixed by the player's own taps, so there is still no randomness.
    function hoverCanGo() {
      const waited = clock - balls[hoverIdx].since;
      if (waited < HOVER_MIN) return false;
      const T0 = tempo(clock);
      const land = clock + T0 / 2;
      let before = T0, after = T0, widest = 0;   // landing to the arrival before / after it; the widest pause
      for (let i = 0; i < count; i++) {
        const b = balls[i];
        if (b.state !== FLY) continue;
        let d = (b.arrival - land) % T0;
        if (d < 0) d += T0;
        if (d < after) after = d;
        if (T0 - d < before) before = T0 - d;
        let pause = T0;   // from this ball's arrival to the next one in the cycle
        for (let j = 0; j < count; j++) {
          const o = balls[j];
          if (j === i || o.state !== FLY) continue;
          let e = (o.arrival - b.arrival) % T0;
          if (e < 0) e += T0;
          if (e < 1e-6 && j < i) e = T0;   // two balls at the same instant: the later slot owns the pause after them
          if (e < pause) pause = e;
        }
        if (pause > widest) widest = pause;
      }
      // Hold out for the middle through one full cycle, then ease towards the plain minimum gap over the next one.
      const ease = clamp((waited - HOVER_MIN - T0) / T0, 0, 1);
      const floor = waited >= RELAX_AFTER ? GAP_RELAXED : GAP;
      const half = widest / 2 * (1 - ease);
      return before >= Math.max(floor, half - SLOT_EARLY) && after >= Math.max(floor, half - SLOT_LATE);
    }

    function whiff(tt) {
      mult = 1;
      jamUntil = tt + JAM_BASE + JAM_PER_HEAT * heat;
      heat = Math.min(HEAT_MAX, heat + 1);
      nWhiff++;
      lastGrade = 'whiff';
      api.noise(0.03, SND_WHIFF);
      api.buzz(25);
      if (!saveUntil) showStatus();
    }

    function strike(b, y, tt) {
      const off = y - LINE_Y;   // positive = below the line
      let q, k;
      if (Math.abs(off) <= PERFECT) { q = Q_PERFECT; k = K_PERFECT; }
      else if (y >= GOOD_TOP && y <= GOOD_BOT) { q = Q_GOOD; k = K_GOOD; }
      else { q = Q_SCUFF; k = K_SCUFF; }

      hits++;
      const T0 = tempo(tt);
      const T = T0 * k;
      // Launch so the ball re-crosses the line, descending, exactly T after the tap, wherever in the strip it was hit.
      b.g = 4 / (T0 * T0);
      b.v0 = (0.5 * b.g * T * T + off) / T;
      b.y0 = y;
      b.t0 = tt;
      b.arrival = tt + T;
      b.hitT = tt;
      b.hitY = y;
      b.hitQ = q;

      const note = NOTES[b.col];
      const before = mult;
      if (q === Q_PERFECT) {
        mult = Math.min(MULT_MAX, mult + 1);
        nPerfect++;
        api.tone(note, 0.14, SND_PERFECT);
        api.tone(note * 2, 0.09, SND_OCTAVE);
        api.buzz(8);
        if (mult !== before && (mult === 4 || mult === MULT_MAX)) {
          api.tone(523, 0.06, SND_MULT_A);
          api.tone(784, 0.06, SND_MULT_B);
        }
      } else if (q === Q_GOOD) {
        nGood++;
        api.tone(note, 0.11, SND_GOOD);
      } else {
        mult = 1;
        nScuff++;
        api.tone(note * SCUFF_DETUNE, 0.06, SND_SCUFF);
      }
      lastGrade = GRADES[q];
      score += mult;
      api.setScore(score);

      if (q === Q_SCUFF && off > 0) {
        nSave++;
        lastGrade = 'save';
        saveT = tt;
        saveUntil = clock + SAVE_SHOW;
        api.setStatus('Save!');
      } else if (!saveUntil) {
        showStatus();
      }
    }

    function tap() {
      if (clock < START_GRACE) return;   // the first ball has only just been let go
      const wall = (performance.now() - lastWall) / 1000;
      const stale = wall > RESUME_GAP;   // no frame has run since a pause: this touch landed with the one that resumed
      const resuming = stale || clock - resumeT < START_GRACE;
      const tt = stale ? clock : clock + clamp(wall, 0, TAP_LOOKAHEAD);
      tapT = tt;
      if (tt < jamUntil) {   // still locked: no penalty, and the lock is not extended
        api.noise(0.015, SND_JAM);
        return;
      }
      // Lowest descending ball touching the strip; a tie goes to the lower column. A ball that update() has not yet
      // declared dropped is still on the strip as far as the player can see, so it is struck at the bottom edge even
      // if the few ms credited to this tap would carry it past.
      const r = reach();
      const top = STRIP_TOP - r, bot = STRIP_BOT + r;
      let best = null, bestY = 0;
      for (let i = 0; i < count; i++) {
        const b = balls[i];
        if (b.state !== FLY || ballVy(b, tt) <= 0) continue;
        const y = Math.min(ballY(b, tt), bot);
        if (y < top) continue;
        if (!best || y > bestY || (y === bestY && b.col < best.col)) { best = b; bestY = y; }
      }
      if (best) strike(best, bestY, tt); else if (!resuming) whiff(tt);
    }

    function beginDrop(i) {
      phase = DROP;
      dropIdx = i;
      dropT = 0;
      saveUntil = 0;
      api.setStatus('');   // the multiplier is gone; nothing stale stays up beside the game-over sheet
      api.tone(220, 0.35, SND_DROP);
      api.noise(0.2, SND_DROP_NOISE);
      api.buzz(120);
    }

    // ----- drawing helpers -----
    const colX = (col, w) => w * (COL_X0 + COL_DX * col);

    function drawBall(g, b, t, w, h, R, s) {
      const x0 = colX(b.col, w);
      if (b.state === HOVER) {
        // Waiting ball: hollow, gently pulsing at 2 Hz. In the ready state the clock stands still, so use wall time.
        const beat = api.reducedMotion ? 0 : Math.sin((phase === READY ? performance.now() / 1000 : clock) * TAU * 2);
        g.strokeStyle = C.butter;
        g.lineWidth = 2 * s;
        g.beginPath();
        g.arc(x0, HOVER_Y * h, R * (1 + 0.1 * beat), 0, TAU);
        g.stroke();
        return;
      }
      const since = t - b.hitT;
      const y = ballY(b, t) * h;
      let x = x0;
      let sy = 1 + Math.min(0.25, 0.12 * Math.abs(ballVy(b, t)));
      if (since < SQUASH_TIME) sy = 0.7 + (sy - 0.7) * Math.max(0, since / SQUASH_TIME);
      // Scuff: the multiplier is lost, and the ball shows it by turning pale and shaking.
      const scuffed = b.hitQ === Q_SCUFF && since < WOBBLE_TIME;
      if (scuffed && since > 0 && !api.reducedMotion) x += 8 * s * Math.sin(since * TAU * 11) * (1 - since / WOBBLE_TIME);
      g.fillStyle = C.butter;
      if (b.hitQ === Q_PERFECT && since >= SQUASH_TIME && since < TRAIL_TIME) {
        // Five dots along the path the ball has just flown, so they need no storage. They shrink away rather than
        // fade: butter stays butter, where a see-through butter over the cobalt strip would turn grey.
        const fade = 1 - since / TRAIL_TIME;
        for (let i = 1; i <= 5; i++) {
          const ts = t - i * TRAIL_STEP;
          if (ts <= b.t0) break;
          g.beginPath();
          g.arc(x0, ballY(b, ts) * h, R * (0.46 - 0.06 * i) * fade, 0, TAU);
          g.fill();
        }
      }
      if (scuffed) g.fillStyle = C.white;
      g.beginPath();
      g.ellipse(x, y, R / sy, R * sy, 0, 0, TAU);
      g.fill();
      // Rings where the ball was struck: wide for a Perfect, a lesser one for a Good. They thin out rather than fade.
      const ringTime = b.hitQ === Q_PERFECT ? RING_TIME : b.hitQ === Q_GOOD ? GOOD_RING_TIME : 0;
      if (since < ringTime) {
        const u = Math.max(0, since) / ringTime;
        g.strokeStyle = C.butter;
        g.lineWidth = Math.max(0.5, 2.5 * s * (1 - u));
        g.beginPath();
        g.arc(x0, b.hitY * h, R * (1 + (b.hitQ === Q_PERFECT ? 2 : 0.6) * u), 0, TAU);
        g.stroke();
      }
    }

    return {
      reset() {
        for (let i = 0; i < MAX_BALLS; i++) {
          const b = balls[i];
          b.state = HOVER; b.t0 = 0; b.y0 = HOVER_Y; b.v0 = 0; b.g = 1;
          b.arrival = 0; b.since = 0; b.hitT = LONG_AGO; b.hitY = 0; b.hitQ = Q_NONE;
        }
        phase = READY;
        clock = 0;
        lastWall = performance.now();
        count = 0; hoverIdx = -1;
        hits = 0; score = 0; mult = 1;
        heat = 0; jamUntil = 0;
        rampAt = -1;
        resumeT = LONG_AGO;
        tapT = LONG_AGO; saveT = LONG_AGO; saveUntil = 0;
        dropIdx = -1; dropT = 0; fallT = 0;
        endCalls = 0;
        nPerfect = nGood = nScuff = nWhiff = nSave = 0; lastGrade = '';
        addHover();   // the first ball waits in the middle column for the first touch
        api.setScore(0);
        api.setStatus('');
      },

      update(dt) {
        dt = clamp(dt, 0, 0.05);
        const now = performance.now();
        if (phase === PLAY && now - lastWall > RESUME_GAP * 1000) resumeT = clock;
        lastWall = now;
        if (phase === PLAY) {
          clock += dt;
          heat = Math.max(0, heat - HEAT_DECAY * dt);
          const bot = STRIP_BOT + reach();   // a ball is lost once its whole disc is below the strip
          for (let i = 0; i < count; i++) {
            const b = balls[i];
            if (b.state === FLY && ballVy(b, clock) > 0 && ballY(b, clock) > bot) { beginDrop(i); return; }
          }
          if (hoverIdx < 0 && count < wantedBalls()) addHover();
          if (hoverIdx >= 0 && hoverCanGo()) release(clock);
          if (saveUntil && clock >= saveUntil) { saveUntil = 0; showStatus(); }
        } else if (phase === DROP) {
          // The clock is frozen: every ball holds its place while the column flashes.
          dropT += dt;
          if (dropT >= DROP_FREEZE) {
            phase = ENDED;
            endCalls++;
            const n = flying();
            api.end({ headline: n > 1 ? `Dropped one of ${n}` : 'Dropped your only ball', delay: END_DELAY });
          }
        } else if (phase === ENDED) {
          fallT = Math.min(2, fallT + dt);   // only the dropped ball keeps falling, out of the field
        }
      },

      draw(g, w, h) {
        const s = w / 360;
        const R = ballR(w, h);
        const calm = api.reducedMotion;
        const lineY = LINE_Y * h;

        // Catch strip with its lighter "good" band: a cobalt bar set into the field, so the navy frames it on every
        // side and its true edges show (the page behind the field is the same cobalt).
        const pad = 10 * s;
        g.fillStyle = C.cobalt;
        bar(g, pad, STRIP_TOP * h, w - 2 * pad, (STRIP_BOT - STRIP_TOP) * h, Math.min(pad, (GOOD_TOP - STRIP_TOP) * h));
        g.fill();
        g.fillStyle = C.white;
        g.globalAlpha = 0.1;
        g.fillRect(pad, GOOD_TOP * h, w - 2 * pad, (GOOD_BOT - GOOD_TOP) * h);

        // Column guides.
        g.globalAlpha = 0.06;
        for (let c = 0; c < MAX_BALLS; c++) {
          g.fillRect(Math.round(colX(c, w)) - 0.5, GUIDE_TOP * h, 1, (STRIP_TOP - GUIDE_TOP) * h);
        }

        // The column that lost its ball lights up (a steady glow when motion is reduced), then fades while the ball
        // falls away, so nothing is left glowing behind the game-over sheet.
        if (dropIdx >= 0 && fallT < END_DELAY) {
          const u = clamp(1 - dropT / DROP_FREEZE, 0, 1);
          g.globalAlpha = (calm ? 0.14 : 0.12 + 0.3 * u * u) * (1 - fallT / END_DELAY);
          g.fillRect(colX(balls[dropIdx].col, w) - COL_DX * w / 2, 0, COL_DX * w, h);
        }

        // Centre line: dips on every tap; dim and shivering while a stray tap has it locked.
        const jammed = phase === PLAY && clock < jamUntil;
        const dipU = clamp((clock - tapT) / DIP_TIME, 0, 1);
        const dip = 6 * s * (1 - dipU) * (1 - dipU);
        const shiver = jammed && !calm ? 2 * s * Math.sin(clock * TAU * 24) : 0;
        const inset = pad + 10 * s;
        g.globalAlpha = jammed ? 0.35 : 1;
        g.strokeStyle = clock - saveT < SAVE_FLASH ? C.butter : C.white;   // a Save lights the line
        g.lineWidth = 3 * s;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(inset + shiver, lineY + dip);
        g.lineTo(w - inset + shiver, lineY + dip);
        g.stroke();
        g.globalAlpha = 1;

        // Proximity ticks: a butter bar on the line under each descending ball, widening as it arrives.
        g.fillStyle = C.butter;
        const th = 5 * s;
        for (let i = 0; i < count; i++) {
          const b = balls[i];
          if (i === dropIdx) continue;
          let grow = 0;
          if (b.state === FLY) {
            if (ballVy(b, clock) > 0) grow = clamp(1 - (b.arrival - clock) / TICK_LEAD, 0, 1);
          } else if (phase === READY) {
            // Idle cue before the first touch: shows where the waiting ball will cross.
            grow = calm ? 0.5 : 0.5 + 0.2 * Math.sin(performance.now() / 1000 * TAU * 2);
          }
          if (grow > 0) {
            const half = 1.2 * R * grow;
            g.fillRect(colX(b.col, w) - half, lineY + dip - th / 2, half * 2, th);
          }
        }

        for (let i = 0; i < count; i++) {
          drawBall(g, balls[i], i === dropIdx ? clock + fallT : clock, w, h, R, s);
        }
      },

      // Only 'down' matters and its position is ignored: every finger's touch is one tap.
      pointer(type) {
        if (type !== 'down') return;
        if (phase === READY) {
          // The first touch lets go of the first ball; it is not a tap.
          phase = PLAY;
          lastWall = performance.now();
          release(clock);
        } else if (phase === PLAY) {
          tap();
        }
      },

      peek() {
        const list = [];
        for (let i = 0; i < count; i++) {
          const b = balls[i];
          const y = ballY(b, clock);
          const vy = ballVy(b, clock);
          list.push({
            col: b.col, x: COL_X0 + COL_DX * b.col, state: b.state === FLY ? 'fly' : 'hover',
            y, vy, descending: b.state === FLY && vy > 0, arrival: b.state === FLY ? b.arrival : null,
            inStrip: b.state === FLY && vy > 0 && y >= STRIP_TOP && y <= STRIP_BOT,
            lastHit: GRADES[b.hitQ],
          });
        }
        return {
          phase: PHASES[phase], clock, hits, score, mult, heat, jamUntil, jammed: clock < jamUntil,
          t0: tempo(clock), count, flying: flying(), wanted: wantedBalls(), endCalls, dropCol: dropIdx >= 0 ? balls[dropIdx].col : null,
          lineY: LINE_Y, stripTop: STRIP_TOP, stripBottom: STRIP_BOT, perfect: PERFECT, reach: reach(),
          hitTop: STRIP_TOP - reach(), hitBottom: STRIP_BOT + reach(), rampAt,
          perfects: nPerfect, goods: nGood, scuffs: nScuff, whiffs: nWhiff, saves: nSave, lastGrade,
          balls: list,
        };
      },
    };
  },
};
