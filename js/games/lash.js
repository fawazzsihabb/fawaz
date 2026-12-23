// Lash: drag a small anchor around a sealed arena; a heavy ball trails it on a rope. Burrs come in from the
// edges and home on the anchor. Whip the ball through a burr to destroy it; a burr touching the anchor ends the run.
//
// The simulation runs in design units: the field is always 360 units wide (1 unit = s CSS px) and draw() applies
// one g.scale(s, s), so every length and speed below is written exactly as tuned and scales with the field.

import { PALETTE } from '../kit.js';

const TAU = Math.PI * 2;

// ---------- Tuning (design units, seconds) ----------
const DESIGN_W = 360;          // field width in units
const DESIGN_MIN_H = 420;      // a squatter field than this shrinks s instead of squeezing the arena
const ARENA_INSET = 0.03;      // arena margin, as a share of the field width, on all four sides
const ARENA_CORNER = 12;       // drawn corner radius of the border (walls are straight)
const BORDER_W = 2;

const ANCHOR_R = 9;
const ANCHOR_STROKE = 3;
const ANCHOR_HIT = 7;
const ANCHOR_START_Y = 0.45;   // share of the arena height: the ball's first swings stay above a resting thumb
const DRAG_GAIN = 1.2;         // anchor travel per unit of thumb travel

const ROPE_LEN = 72;           // short enough that a thumb circle 40 px across spins the ball up
const ROPE_SPRING = 6;         // 1/s^2: how hard a slack rope straightens itself, per unit of slack
const ROPE_W = 2;
const ROPE_BOW_MAX = 0.55;     // deepest sideways bow of a slack rope, as a share of the anchor-to-ball gap
const BALL_R = 15;
const BALL_START = 1;          // of the rope, straight below the anchor: taut, so the first drag already tugs the ball
const BALL_DRAG = 0.4;         // 1/s, exponential: light, so small circles can build the swing up
const WALL_BOUNCE = 0.5;
const BALL_MAX = 1100;
const LIVE_SPEED = 120;        // slower than this the ball only bumps
const HOT_SPEED = 780;         // this fast it breaks shells: a brisk whirl, not a lazy one
const KILL_KEEP = 0.92;        // ball speed kept after a kill
const SUBSTEP = 0.006;
const MAX_SUBSTEPS = 6;

const PLAIN_R = 12, PLAIN_HIT = 10, PLAIN_KNOCK = 80, PLAIN_REBOUND = 0.4;
const SHELL_R = 14, SHELL_HIT = 12, SHELL_KNOCK = 140, SHELL_REBOUND = 0.6;
const SHELL_OUTLINE = 3;
const TURN_RATE = 3.0;         // rad/s
const TELEGRAPH_TIME = 0.7;
const TELEGRAPH_HZ = 6;
const TICK_LEN = 28, TICK_W = 6;
const ENTRY_CLEAR = 60;        // a burr waits at its tick while the anchor sits this close to the entry point;
                               // also the room a resize leaves between the anchor and any burr
const STUN_TIME = 0.30;
const STUN_FLASH = 0.10;       // a knocked burr shows off-white this long: hit, but not hard enough
const LUNGE_FROM = 40;         // s into the run
const LUNGE_RANGE = 140;
const WINDUP_TIME = 0.35;
const WINDUP_HZ = 12;
const WINDUP_LEN = 1.15, WINDUP_WIDE = 0.6; // a winding burr narrows into a dart along its locked heading
const DASH_TIME = 0.40;
const LUNGE_COOLDOWN = 1.5;
const MAX_LUNGERS = 2;
const GRAZE_GAP = 14;
const POP_IN = 0.12;           // a burr grows in over this long when it enters

const FIRST_SPAWN = 0.8;
const SPAWN_MIN_DIST = 180;
const SPAWN_TRIES = 8;
const TELEGRAPH_GAP = 60;
const CORNER_KEEPOUT = 20;     // entry points stay this far from the arena corners
const FREE_REPICK = 2.0;
const FREE_HALF = Math.PI / 4; // half of the sector that receives no new burrs
const PAIR_FROM = 55;
const PAIR_CHANCE = 0.3;
const BURR_POOL = 16;

// Difficulty ramp: linear between knots, constant after the last one. The cap steps instead.
const RAMP_T = [0, 15, 40, 75, 120];
const RAMP_INTERVAL = [2.4, 1.6, 0.9, 0.6, 0.45];
const RAMP_SPEED = [30, 45, 70, 95, 120];
const RAMP_DASH = [1.5, 1.5, 1.5, 2.4, 3]; // dash speed as a multiple of burr speed: the first lunges fall short
const RAMP_SHELLED = [0, 0, 0.2, 0.4, 0.4];
const RAMP_CAP = [6, 10, 14, 14, 14];

const PLAIN_POINTS = 1, SHELL_POINTS = 3;
const CHAIN_WINDOW = 1.2;
const CHAIN_MAX = 8;
const CLOSE_BONUS = 2;
const CLOSE_SHOW = 0.6;

const HIT_STOP = 0.033;
const SHAKE_TIME = 0.12;
const SHAKE_AMP = 4;
const GRAZE_SHOW = 0.15;
const TEACH_TIME = 3;          // the dotted thumb-to-anchor line shows this long
const TRAIL_N = 12;
const TRAIL_DT = 1 / 60;
const TRAIL_PER_SPEED = 90;
const PARTICLES = 96;
const SHARD = 8;
const SHARD_LIFE = 0.45;
const SHARD_CARRY = 0.2;       // share of the ball's speed the shards start with
const SHARD_KICK = 80;
const SHARD_DRAG = 4;          // 1/s: shards brake hard, so the burst stays where the burr was
const SHARD_SPREAD = 2.4;      // rad, total fan around the ball's direction
const SEGMENTS = 8;            // pieces of the anchor ring on death
const DEATH_FREEZE = 0.30;
const DEATH_SHATTER = 0.35;
const END_DELAY = DEATH_FREEZE + DEATH_SHATTER + 0.1;
const SNAP_SPEED = 200;
const SNAP_SLACK = 18;         // the rope must have hung at least this loose before it can snap
const SNAP_GAP = 0.12;
const HOT_SOUND_GAP = 0.25;
const KNOCK_SOUND_GAP = 0.08;

// Sound presets (shared, never mutated).
const CHAIN_PITCH = [392, 440, 523, 587, 659, 784, 880, 1047];
const SND_SNAP = { type: 'sine', vol: 0.1 };
const SND_HOT = { vol: 0.1, freq: 3200 };
const SND_KILL = { type: 'triangle', vol: 0.2 };
const SND_SHELL = { type: 'square', vol: 0.13 };
const SND_SHELL_NOISE = { vol: 0.18, freq: 900 };
const SND_KNOCK = { type: 'sine', vol: 0.2 };
const SND_WINDUP_A = { type: 'square', vol: 0.08 };
const SND_WINDUP_B = { type: 'square', vol: 0.08, delay: 0.05 };
const SND_GRAZE = { type: 'sine', vol: 0.12 };
const SND_DEATH = { type: 'sawtooth', vol: 0.2, slide: -240 };
const SND_DEATH_NOISE = { vol: 0.25, freq: 500 };

const CHAIN_TEXT = ['', '', 'Chain x2', 'Chain x3', 'Chain x4', 'Chain x5', 'Chain x6', 'Chain x7', 'Chain x8'];
const STATUS_NONE = 0, STATUS_CLOSE = 91; // 2..8 = chain length

const READY = 0, PLAY = 1, DEAD = 2, ENDED = 3;
const PHASE_NAME = ['ready', 'play', 'dead', 'ended'];
const FREE = 0, TELEGRAPH = 1, SEEK = 2, WINDUP = 3, DASH = 4, STUN = 5;
const BURR_NAME = ['free', 'telegraph', 'seek', 'windup', 'dash', 'stun'];
const SHARD_KIND = 0, SEGMENT_KIND = 1;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Signed shortest turn from angle b to angle a, in -PI..PI.
function angDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return d;
}

function ramp(t, values) {
  const last = RAMP_T.length - 1;
  if (t >= RAMP_T[last]) return values[last];
  let i = 0;
  while (t >= RAMP_T[i + 1]) i++;
  return values[i] + (values[i + 1] - values[i]) * (t - RAMP_T[i]) / (RAMP_T[i + 1] - RAMP_T[i]);
}

function capAt(t) {
  let i = RAMP_T.length - 1;
  while (i > 0 && t < RAMP_T[i]) i--;
  return RAMP_CAP[i];
}

// Triangle pointing along `heading`, circumradius r, scaled to `len` of its length and `wide` of its width.
// Adds one closed subpath.
function triPath(g, x, y, heading, r, len, wide) {
  const c = Math.cos(heading), n = Math.sin(heading);
  const tip = r * len, back = -0.5 * r * len, half = 0.866 * r * wide;
  g.moveTo(x + tip * c, y + tip * n);
  g.lineTo(x + back * c - half * n, y + back * n + half * c);
  g.lineTo(x + back * c + half * n, y + back * n - half * c);
  g.closePath();
}

function roundRectPath(g, x, y, w, h, r) {
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export default {
  id: 'lash',
  title: 'Lash',
  tagline: 'Whip a weight through the swarm',
  hint: 'Circle your thumb to whip the ball',
  hintAt: 'top',               // the anchor, rope and ball rest mid-field; keep the hint off them
  accent: '#ff6a4d',

  // Menu emblem: the ball swinging round the anchor ring, about to meet a burr.
  icon(g, size, t) {
    const u = size / 68;
    const cx = size * 0.47, cy = size * 0.56;
    const orbit = 17 * u, ball = 6.5 * u;
    const a = t * 3.4 - 1.45;
    const bx = cx + Math.cos(a) * orbit, by = cy + Math.sin(a) * orbit;

    // Burr, nosing in from the top right corner.
    const nudge = Math.sin(t * 2.2) * 1.2 * u;
    g.fillStyle = PALETTE.coral;
    g.beginPath();
    triPath(g, size * 0.83 - nudge, size * 0.17 + nudge, Math.PI * 0.75, 7.5 * u, 1, 1);
    g.fill();

    g.strokeStyle = PALETTE.butter;
    g.lineWidth = 2 * u;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(bx, by);
    g.stroke();

    g.fillStyle = PALETTE.butter;
    g.beginPath();
    for (let i = 1; i <= 3; i++) {
      const ta = a - i * 0.44, r = ball * (1 - i / 4.2);
      const x = cx + Math.cos(ta) * orbit, y = cy + Math.sin(ta) * orbit;
      g.moveTo(x + r, y);
      g.arc(x, y, r, 0, TAU);
    }
    g.moveTo(bx + ball, by);
    g.arc(bx, by, ball, 0, TAU);
    g.fill();

    g.fillStyle = PALETTE.navy;
    g.strokeStyle = PALETTE.white;
    g.lineWidth = 2.5 * u;
    g.beginPath();
    g.arc(cx, cy, 4.5 * u, 0, TAU);
    g.fill();
    g.stroke();
  },

  create(api) {
    const C = api.colors;

    // Field: size in CSS px, scale, and the arena edges in units. Written only by layout().
    let fw = 0, fh = 0, s = 1;
    let x0 = 0, y0 = 0, x1 = DESIGN_W, y1 = 560;

    // Everything that changes every frame lives in object fields, not closure variables: engines box a
    // fractional number each time it is written to a closure variable, and that would be steady garbage.
    const run = {
      phase: READY, time: 0, score: 0, kills: 0, chain: 0, chainLeft: 0, closeLeft: 0, status: STATUS_NONE,
      spawnIn: 0, freeAngle: 0, freeIn: 0, hitStop: 0, shake: 0, graze: 0, grazeAngle: 0,
      snapGap: 0, hotGap: 0, knockGap: 0, deadFor: 0, shattered: false, endCalls: 0, killer: -1,
    };
    const anchor = { x: 0, y: 0, tx: 0, ty: 0 };          // position and drag target
    const thumb = { held: false, x: 0, y: 0 };            // CSS px, as delivered
    const ball = { x: 0, y: 0, vx: 0, vy: 0, speed: 0, hot: false, taut: false, slack: 0, trailHead: 0, trailClock: 0 };
    const trail = new Float32Array(TRAIL_N * 2);          // ring buffer of past ball positions, newest at trailHead
    const pick = { x: 0, y: 0, side: 0 };                 // scratch result of pickEntry()
    // Per-frame values shared by the substeps: step length, ball drag over one step, burr speeds, anchor velocity.
    // (Kept here rather than passed as arguments for the same no-garbage reason.)
    const sub = { q: 0, drag: 1, burrSpeed: 0, dashSpeed: 0, avx: 0, avy: 0 };

    // Fixed pools: nothing is allocated after create().
    const burrs = [];
    for (let i = 0; i < BURR_POOL; i++) {
      burrs.push({ state: FREE, shelled: false, x: 0, y: 0, heading: 0, timer: 0, cool: 0, age: 0, grazed: false,
        kx: 0, ky: 0, knock: 0, ex: 0, ey: 0, side: 0 });
    }
    const parts = [];
    for (let i = 0; i < PARTICLES; i++) parts.push({ kind: SHARD_KIND, life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, a: 0 });
    let partNext = 0;
    let calm = false;                                     // api.reducedMotion, read once per draw

    // ---------- Layout ----------
    function layout(w, h) {
      fw = w; fh = h;
      s = Math.max(0.01, Math.min(w / DESIGN_W, h / DESIGN_MIN_H));
      const uw = w / s, uh = h / s;
      const inset = ARENA_INSET * uw;
      x0 = inset; y0 = inset; x1 = uw - inset; y1 = uh - inset;
    }

    function fillTrail() {
      for (let i = 0; i < TRAIL_N; i++) { trail[i * 2] = ball.x; trail[i * 2 + 1] = ball.y; }
    }

    // The trail is sampled on a fixed clock so it is the same length at any frame rate.
    function stepTrail(dt) {
      ball.trailClock += dt;
      if (ball.trailClock < TRAIL_DT) return;
      ball.trailClock %= TRAIL_DT;
      ball.trailHead = (ball.trailHead + 1) % TRAIL_N;
      trail[ball.trailHead * 2] = ball.x;
      trail[ball.trailHead * 2 + 1] = ball.y;
    }

    // Start positions: the anchor on the centre line, the ball hanging at rest on a taut rope below it.
    function place() {
      anchor.x = anchor.tx = (x0 + x1) / 2;
      anchor.y = anchor.ty = y0 + (y1 - y0) * ANCHOR_START_Y;
      ball.x = anchor.x;
      ball.y = Math.min(anchor.y + ROPE_LEN * BALL_START, y1 - BALL_R);
      ball.vx = 0; ball.vy = 0; ball.speed = 0; ball.hot = false; ball.taut = false; ball.slack = 0;
      ball.trailHead = 0; ball.trailClock = 0;
      fillTrail();
    }

    // ---------- Run control ----------
    function reset() {
      if (!fw || !fh) layout(api.w || DESIGN_W, api.h || 584);
      run.phase = READY;
      run.time = 0; run.score = 0; run.kills = 0;
      run.chain = 0; run.chainLeft = 0; run.closeLeft = 0; run.status = STATUS_NONE;
      run.spawnIn = FIRST_SPAWN; run.freeAngle = api.rand() * TAU; run.freeIn = FREE_REPICK;
      run.hitStop = 0; run.shake = 0; run.graze = 0; run.grazeAngle = 0;
      run.snapGap = 0; run.hotGap = 0; run.knockGap = 0;
      run.deadFor = 0; run.shattered = false; run.endCalls = 0; run.killer = -1;
      thumb.held = false; thumb.x = 0; thumb.y = 0;
      place();

      for (let i = 0; i < BURR_POOL; i++) burrs[i].state = FREE;
      for (let i = 0; i < PARTICLES; i++) parts[i].life = 0;
      partNext = 0;

      api.setScore(0);
      api.setStatus('');
    }

    function die() {
      run.phase = DEAD;
      run.deadFor = 0;
      run.shake = 0; run.hitStop = 0;               // nothing ticks these down from here on: do not freeze mid-shake
      thumb.held = false;
      run.status = STATUS_NONE;
      api.setStatus('');
      api.tone(300, 0.4, SND_DEATH);
      api.noise(0.25, SND_DEATH_NOISE);
      api.buzz(60);
      const secs = Math.floor(run.time);
      const ss = secs % 60;
      run.endCalls++;
      // The sheet prints the score right under the headline, so the headline carries the survival time instead.
      // update() keeps running for the delay: that is the freeze and the shatter.
      api.end({ headline: `Caught at ${Math.floor(secs / 60)}:${ss < 10 ? '0' : ''}${ss}`, delay: END_DELAY });
    }

    // ---------- Particles ----------
    function emit(kind, x, y, vx, vy, life, a) {
      const p = parts[partNext];
      partNext = (partNext + 1) % PARTICLES; // when the pool is full the oldest is recycled
      p.kind = kind; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life; p.a = a;
    }

    function stepParticles(dt) {
      const brake = Math.exp(-SHARD_DRAG * dt);
      for (let i = 0; i < PARTICLES; i++) {
        const p = parts[i];
        if (p.life <= 0) continue;
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === SHARD_KIND) { p.vx *= brake; p.vy *= brake; }
      }
    }

    // ---------- Spawning ----------
    // Uniform point on the arena perimeter, keeping clear of the corners. Sides: 0 top, 1 right, 2 bottom, 3 left.
    function pickEntry() {
      const ew = x1 - x0 - 2 * CORNER_KEEPOUT, eh = y1 - y0 - 2 * CORNER_KEEPOUT;
      let u = api.rand() * 2 * (ew + eh);
      if (u < ew) { pick.side = 0; pick.x = x0 + CORNER_KEEPOUT + u; pick.y = y0; return; }
      u -= ew;
      if (u < eh) { pick.side = 1; pick.x = x1; pick.y = y0 + CORNER_KEEPOUT + u; return; }
      u -= eh;
      if (u < ew) { pick.side = 2; pick.x = x0 + CORNER_KEEPOUT + u; pick.y = y1; return; }
      u -= ew;
      pick.side = 3; pick.x = x0; pick.y = y0 + CORNER_KEEPOUT + Math.min(u, eh);
    }

    function entryOk(x, y) {
      const dx = x - anchor.x, dy = y - anchor.y;
      if (dx * dx + dy * dy < SPAWN_MIN_DIST * SPAWN_MIN_DIST) return false;
      if (Math.abs(angDiff(Math.atan2(dy, dx), run.freeAngle)) < FREE_HALF) return false;
      for (let i = 0; i < BURR_POOL; i++) {
        const b = burrs[i];
        if (b.state !== TELEGRAPH) continue;
        const ex = b.ex - x, ey = b.ey - y;
        if (ex * ex + ey * ey < TELEGRAPH_GAP * TELEGRAPH_GAP) return false;
      }
      return true;
    }

    function addBurr(x, y, side) {
      for (let i = 0; i < BURR_POOL; i++) {
        const b = burrs[i];
        if (b.state !== FREE) continue;
        b.state = TELEGRAPH;
        b.shelled = api.rand() < ramp(run.time, RAMP_SHELLED);
        b.timer = TELEGRAPH_TIME;
        b.ex = x; b.ey = y; b.side = side;
        b.x = x; b.y = y; b.heading = 0;
        b.cool = 0; b.age = 0; b.grazed = false;
        return;
      }
    }

    function aliveCount() {
      let n = 0;
      for (let i = 0; i < BURR_POOL; i++) if (burrs[i].state !== FREE) n++;
      return n;
    }

    function trySpawn() {
      const cap = capAt(run.time);
      const alive = aliveCount();
      if (alive >= cap) return;
      for (let k = 0; k < SPAWN_TRIES; k++) {
        pickEntry();
        const x = pick.x, y = pick.y, side = pick.side;
        if (!entryOk(x, y)) continue;
        addBurr(x, y, side);
        // Later on, a spawn sometimes brings a partner in from the point mirrored through the arena centre.
        if (run.time >= PAIR_FROM && alive + 1 < cap && api.rand() < PAIR_CHANCE) {
          const mx = x0 + x1 - x, my = y0 + y1 - y;
          if (entryOk(mx, my)) addBurr(mx, my, (side + 2) % 4);
        }
        return;
      }
    }

    // ---------- Simulation ----------
    function stepBall() {
      const q = sub.q;
      const ax = anchor.x, ay = anchor.y;
      const px = ball.x, py = ball.y;
      let vx = ball.vx * sub.drag, vy = ball.vy * sub.drag;

      // The rope has a little spring in it: slack pushes the ball back out toward the rope's full length. Without
      // this a ball at rest inside the rope's reach ignores every drag that stays within that reach.
      const sx = px - ax, sy = py - ay, sd = Math.sqrt(sx * sx + sy * sy);
      if (sd < ROPE_LEN && sd > 1e-3) {
        const k = ROPE_SPRING * (ROPE_LEN - sd) / sd * q;
        vx += sx * k; vy += sy * k;
      }
      let x = px + vx * q, y = py + vy * q;

      // Walls: a soft rebound, so the ball stays usable in corners.
      const lx = x0 + BALL_R, hx = x1 - BALL_R, ly = y0 + BALL_R, hy = y1 - BALL_R;
      if (x < lx) { x = lx; if (vx < 0) vx *= -WALL_BOUNCE; } else if (x > hx) { x = hx; if (vx > 0) vx *= -WALL_BOUNCE; }
      if (y < ly) { y = ly; if (vy < 0) vy *= -WALL_BOUNCE; } else if (y > hy) { y = hy; if (vy > 0) vy *= -WALL_BOUNCE; }

      // Rope: pull the ball back onto the circle and take its velocity from the move it actually made.
      // That position-derived velocity is what lets a moving anchor yank and sling the ball.
      const dx = x - ax, dy = y - ay, d2 = dx * dx + dy * dy;
      if (d2 > ROPE_LEN * ROPE_LEN) {
        const d = Math.sqrt(d2);
        // Snap sound when a slack rope is pulled taut hard (closing speed is relative to the moving anchor).
        // A frame of uneven thumb input leaves a hair of slack; only a rope that really hung loose may snap.
        if (ball.slack > SNAP_SLACK && run.snapGap <= 0 && ((vx - sub.avx) * dx + (vy - sub.avy) * dy) / d > SNAP_SPEED) {
          run.snapGap = SNAP_GAP;
          api.tone(900, 0.015, SND_SNAP);
        }
        ball.taut = true;
        ball.slack = 0;
        x = clamp(ax + dx / d * ROPE_LEN, lx, hx);
        y = clamp(ay + dy / d * ROPE_LEN, ly, hy);
        vx = (x - px) / q;
        vy = (y - py) / q;
      } else {
        ball.taut = false;
        const loose = ROPE_LEN - Math.sqrt(d2);
        if (loose > ball.slack) ball.slack = loose;  // deepest slack since the rope was last taut
      }

      let speed = Math.sqrt(vx * vx + vy * vy);
      if (speed > BALL_MAX) {
        const k = BALL_MAX / speed;
        vx *= k; vy *= k; speed = BALL_MAX;
      }
      ball.x = x; ball.y = y; ball.vx = vx; ball.vy = vy; ball.speed = speed;
    }

    function stepBurrs() {
      const q = sub.q, speed = sub.burrSpeed;
      const ax = anchor.x, ay = anchor.y;
      const mayLunge = run.time >= LUNGE_FROM;
      let lungers = 0;
      for (let i = 0; i < BURR_POOL; i++) {
        const st = burrs[i].state;
        if (st === WINDUP || st === DASH) lungers++;
      }
      for (let i = 0; i < BURR_POOL; i++) {
        const b = burrs[i];
        if (b.state === FREE) continue;
        b.age += q;
        b.cool -= q;
        const hr = b.shelled ? SHELL_HIT : PLAIN_HIT;

        if (b.state === TELEGRAPH) {
          b.timer -= q;
          // Enter once the warning has run its course; hold at the tick while the anchor is parked on the doorstep.
          const dx = ax - b.ex, dy = ay - b.ey;
          if (b.timer <= 0 && dx * dx + dy * dy >= ENTRY_CLEAR * ENTRY_CLEAR) {
            b.state = SEEK;
            b.age = 0;
            b.x = clamp(b.ex, x0 + hr, x1 - hr);
            b.y = clamp(b.ey, y0 + hr, y1 - hr);
            b.heading = Math.atan2(ay - b.y, ax - b.x);
          }
          continue;
        }

        if (b.state === SEEK) {
          const dx = ax - b.x, dy = ay - b.y;
          const want = Math.atan2(dy, dx);
          b.heading += clamp(angDiff(want, b.heading), -TURN_RATE * q, TURN_RATE * q);
          b.x += Math.cos(b.heading) * speed * q;
          b.y += Math.sin(b.heading) * speed * q;
          if (mayLunge && b.cool <= 0 && lungers < MAX_LUNGERS && dx * dx + dy * dy < LUNGE_RANGE * LUNGE_RANGE) {
            // Wind-up: stop, and lock the dash onto where the anchor is right now.
            b.state = WINDUP;
            b.timer = WINDUP_TIME;
            b.heading = want;
            lungers++;
            api.tone(500, 0.05, SND_WINDUP_A);
            api.tone(700, 0.05, SND_WINDUP_B);
          }
        } else if (b.state === WINDUP) {
          b.timer -= q;
          if (b.timer <= 0) { b.state = DASH; b.timer = DASH_TIME; }
        } else if (b.state === DASH) {
          b.x += Math.cos(b.heading) * sub.dashSpeed * q;
          b.y += Math.sin(b.heading) * sub.dashSpeed * q;
          b.timer -= q;
          if (b.timer <= 0) { b.state = SEEK; b.cool = LUNGE_COOLDOWN; }
        } else { // STUN: slide away from the ball, slowing to a stop
          const v = b.knock * Math.max(0, b.timer / STUN_TIME);
          b.x += b.kx * v * q;
          b.y += b.ky * v * q;
          b.timer -= q;
          if (b.timer <= 0) b.state = SEEK;
        }
      }

      // Overlapping burrs push each other apart by half the overlap each.
      for (let i = 0; i < BURR_POOL; i++) {
        const a = burrs[i];
        if (a.state < SEEK) continue;
        for (let j = i + 1; j < BURR_POOL; j++) {
          const b = burrs[j];
          if (b.state < SEEK) continue;
          const rr = (a.shelled ? SHELL_HIT : PLAIN_HIT) + (b.shelled ? SHELL_HIT : PLAIN_HIT);
          const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
          if (d2 >= rr * rr || d2 < 1e-6) continue;
          const d = Math.sqrt(d2), push = (rr - d) / (2 * d);
          a.x -= dx * push; a.y -= dy * push;
          b.x += dx * push; b.y += dy * push;
        }
      }

      // Walls last, so neither a dash nor a shove from a neighbour leaves a burr past them.
      for (let i = 0; i < BURR_POOL; i++) {
        const b = burrs[i];
        if (b.state < SEEK) continue;
        const hr = b.shelled ? SHELL_HIT : PLAIN_HIT;
        b.x = clamp(b.x, x0 + hr, x1 - hr);
        b.y = clamp(b.y, y0 + hr, y1 - hr);
      }
    }

    function kill(b) {
      b.state = FREE;
      run.kills++;
      run.chain = run.chainLeft > 0 ? Math.min(CHAIN_MAX, run.chain + 1) : 1;
      run.chainLeft = CHAIN_WINDOW;
      run.score += (b.shelled ? SHELL_POINTS : PLAIN_POINTS) * run.chain;
      if (b.grazed) { run.score += CLOSE_BONUS; run.closeLeft = CLOSE_SHOW; }
      api.setScore(run.score);

      // Shards burst where the burr was, fanned along the ball's path.
      const dir = Math.atan2(ball.vy, ball.vx);
      const count = 8 + Math.floor(api.rand() * 3);
      for (let i = 0; i < count; i++) {
        const a = dir + (api.rand() - 0.5) * SHARD_SPREAD;
        const v = SHARD_CARRY * ball.speed + api.rand() * SHARD_KICK;
        emit(SHARD_KIND, b.x, b.y, Math.cos(a) * v, Math.sin(a) * v, SHARD_LIFE, 0);
      }

      ball.vx *= KILL_KEEP; ball.vy *= KILL_KEEP; ball.speed *= KILL_KEEP;
      api.tone(CHAIN_PITCH[run.chain - 1], 0.07, SND_KILL);
      if (b.shelled) {
        api.tone(110, 0.09, SND_SHELL);
        api.noise(0.06, SND_SHELL_NOISE);
        api.buzz(20);
        run.hitStop = HIT_STOP;
        if (!api.reducedMotion) run.shake = SHAKE_TIME;
      } else {
        api.buzz(10);
      }
    }

    function collideBall() {
      for (let i = 0; i < BURR_POOL; i++) {
        const b = burrs[i];
        if (b.state < SEEK) continue;
        const rr = BALL_R + (b.shelled ? SHELL_HIT : PLAIN_HIT);
        const dx = b.x - ball.x, dy = b.y - ball.y, d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) continue;
        if (ball.speed >= (b.shelled ? HOT_SPEED : LIVE_SPEED)) { kill(b); continue; }

        // Too slow to break it: shove the burr out, stun it, and bounce the ball off.
        const d = Math.sqrt(d2);
        const nx = d > 1e-4 ? dx / d : 1, ny = d > 1e-4 ? dy / d : 0;
        const hr = rr - BALL_R;
        b.x = clamp(ball.x + nx * rr, x0 + hr, x1 - hr);
        b.y = clamp(ball.y + ny * rr, y0 + hr, y1 - hr);
        b.state = STUN;
        b.timer = STUN_TIME;
        b.cool = LUNGE_COOLDOWN; // a knocked burr does not lunge the moment it recovers
        b.kx = nx; b.ky = ny;
        b.knock = b.shelled ? SHELL_KNOCK : PLAIN_KNOCK;
        const into = ball.vx * nx + ball.vy * ny;
        if (into > 0) { ball.vx -= 2 * into * nx; ball.vy -= 2 * into * ny; }
        const keep = b.shelled ? SHELL_REBOUND : PLAIN_REBOUND;
        ball.vx *= keep; ball.vy *= keep; ball.speed *= keep;
        if (run.knockGap <= 0) { run.knockGap = KNOCK_SOUND_GAP; api.tone(150, 0.05, SND_KNOCK); }
      }
    }

    // Returns true when a burr has reached the anchor. Also flags near misses.
    function touchAnchor() {
      for (let i = 0; i < BURR_POOL; i++) {
        const b = burrs[i];
        if (b.state < SEEK) continue;
        const dx = b.x - anchor.x, dy = b.y - anchor.y;
        const gap = Math.sqrt(dx * dx + dy * dy) - ANCHOR_HIT - (b.shelled ? SHELL_HIT : PLAIN_HIT);
        if (gap < 0) { run.killer = i; return true; }
        if (!b.grazed && gap < GRAZE_GAP) {
          b.grazed = true;
          run.graze = GRAZE_SHOW;
          run.grazeAngle = Math.atan2(dy, dx);
          api.tone(1400, 0.02, SND_GRAZE);
        }
      }
      return false;
    }

    function simulate(dt) {
      const n = clamp(Math.ceil(dt / SUBSTEP), 1, MAX_SUBSTEPS);
      const sx = anchor.x, sy = anchor.y;           // the anchor glides from here to its target over the substeps
      const gx = anchor.tx - sx, gy = anchor.ty - sy;
      sub.q = dt / n;
      sub.drag = Math.exp(-BALL_DRAG * sub.q);
      sub.burrSpeed = ramp(run.time, RAMP_SPEED);
      sub.dashSpeed = sub.burrSpeed * ramp(run.time, RAMP_DASH);
      sub.avx = gx / dt; sub.avy = gy / dt;
      for (let i = 1; i <= n; i++) {
        anchor.x = sx + gx * i / n;
        anchor.y = sy + gy * i / n;
        stepBall();
        stepBurrs();
        collideBall();
        if (touchAnchor()) { die(); return; }
        if (run.hitStop > 0) return;                // a shell just broke: hold this instant
      }
    }

    function refreshStatus() {
      // A hot ball is not announced here: it is hot through any steady whirl, and its colour already says so.
      const code = run.closeLeft > 0 ? STATUS_CLOSE : run.chain >= 2 && run.chainLeft > 0 ? run.chain : STATUS_NONE;
      if (code === run.status) return;
      run.status = code;
      api.setStatus(code === STATUS_CLOSE ? 'Close! +2' : code === STATUS_NONE ? '' : CHAIN_TEXT[code]);
    }

    // After api.end(): hold still on the moment of contact, then the anchor ring bursts and the ball coasts.
    function updateDeath(dt) {
      run.deadFor += dt;
      if (run.deadFor < DEATH_FREEZE) return;
      if (!run.shattered) {
        run.shattered = true;
        for (let i = 0; i < SEGMENTS; i++) {
          const a = (i + 0.5) * TAU / SEGMENTS;
          const v = 130 + api.rand() * 60;
          emit(SEGMENT_KIND, anchor.x + Math.cos(a) * ANCHOR_R, anchor.y + Math.sin(a) * ANCHOR_R, Math.cos(a) * v, Math.sin(a) * v, DEATH_SHATTER, a);
        }
      }
      // The rope is gone with the anchor.
      const drag = Math.exp(-BALL_DRAG * dt);
      ball.vx *= drag; ball.vy *= drag;
      ball.x += ball.vx * dt; ball.y += ball.vy * dt;
      if (ball.x < x0 + BALL_R || ball.x > x1 - BALL_R) { ball.x = clamp(ball.x, x0 + BALL_R, x1 - BALL_R); ball.vx *= -WALL_BOUNCE; }
      if (ball.y < y0 + BALL_R || ball.y > y1 - BALL_R) { ball.y = clamp(ball.y, y0 + BALL_R, y1 - BALL_R); ball.vy *= -WALL_BOUNCE; }
      ball.speed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
      stepTrail(dt);
      stepParticles(dt);
      if (run.deadFor >= DEATH_FREEZE + DEATH_SHATTER) run.phase = ENDED;
    }

    function update(dt) {
      if (!(dt > 0)) return;
      if (run.phase === READY) run.phase = PLAY;    // the shell always delivers the first 'down' before any update
      if (run.phase !== PLAY) { updateDeath(dt); return; }

      if (run.shake > 0) run.shake -= dt;
      if (run.hitStop > 0) { run.hitStop -= dt; return; }

      run.time += dt;
      if (run.chainLeft > 0) { run.chainLeft -= dt; if (run.chainLeft <= 0) run.chain = 0; }
      if (run.closeLeft > 0) run.closeLeft -= dt;
      if (run.graze > 0) run.graze -= dt;
      if (run.snapGap > 0) run.snapGap -= dt;
      if (run.hotGap > 0) run.hotGap -= dt;
      if (run.knockGap > 0) run.knockGap -= dt;

      run.freeIn -= dt;
      if (run.freeIn <= 0) { run.freeIn += FREE_REPICK; run.freeAngle = api.rand() * TAU; }
      run.spawnIn -= dt;
      if (run.spawnIn <= 0) { run.spawnIn += ramp(run.time, RAMP_INTERVAL); trySpawn(); }

      simulate(dt);
      stepParticles(dt);
      if (run.phase !== PLAY) return;

      const nowHot = ball.speed >= HOT_SPEED;
      if (nowHot && !ball.hot && run.hotGap <= 0) { run.hotGap = HOT_SOUND_GAP; api.noise(0.04, SND_HOT); }
      ball.hot = nowHot;
      stepTrail(dt);
      refreshStatus();
    }

    // ---------- Input: relative drag, so the thumb never has to cover the anchor ----------
    function pointer(type, x, y) {
      if (run.phase === DEAD || run.phase === ENDED) return;
      if (type === 'down') {
        if (run.phase === READY) run.phase = PLAY;
        thumb.held = true;
        thumb.x = x; thumb.y = y;
      } else if (type === 'move') {
        if (!thumb.held) return;
        anchor.tx = clamp(anchor.tx + (x - thumb.x) / s * DRAG_GAIN, x0 + ANCHOR_R, x1 - ANCHOR_R);
        anchor.ty = clamp(anchor.ty + (y - thumb.y) / s * DRAG_GAIN, y0 + ANCHOR_R, y1 - ANCHOR_R);
        thumb.x = x; thumb.y = y;
      } else {
        thumb.held = false;                         // up or cancel: the anchor parks where it is
      }
    }

    // ---------- Resize: keep everything in proportion, inside the arena, and on the rope ----------
    function resize(w, h) {
      if (!(w > 0 && h > 0) || (w === fw && h === fh)) return;
      if (!fw || !fh) { layout(w, h); return; }     // first call, before reset()
      const oldW = fw / s, oldH = fh / s;
      layout(w, h);
      if (run.phase === READY) { place(); return; }  // nothing has moved yet: lay the start out afresh
      const kx = (fw / s) / oldW, ky = (fh / s) / oldH;

      const ax = anchor.x = anchor.tx = clamp(anchor.x * kx, x0 + ANCHOR_R, x1 - ANCHOR_R);
      const ay = anchor.y = anchor.ty = clamp(anchor.y * ky, y0 + ANCHOR_R, y1 - ANCHOR_R);
      ball.x = clamp(ball.x * kx, x0 + BALL_R, x1 - BALL_R);
      ball.y = clamp(ball.y * ky, y0 + BALL_R, y1 - BALL_R);
      const dx = ball.x - ax, dy = ball.y - ay, d = Math.sqrt(dx * dx + dy * dy);
      if (d > ROPE_LEN) {
        ball.x = clamp(ax + dx / d * ROPE_LEN, x0 + BALL_R, x1 - BALL_R);
        ball.y = clamp(ay + dy / d * ROPE_LEN, y0 + BALL_R, y1 - BALL_R);
      }
      ball.vx = 0; ball.vy = 0; ball.speed = 0; ball.hot = false; ball.taut = false; ball.slack = 0;
      fillTrail();

      for (let i = 0; i < BURR_POOL; i++) {
        const b = burrs[i];
        if (b.state === FREE) continue;
        const hr = b.shelled ? SHELL_HIT : PLAIN_HIT;
        b.x *= kx;
        b.y *= ky;
        // A squeezed field must not drop a burr onto the anchor: keep the same doorstep clearance as an entry.
        const rx = b.x - ax, ry = b.y - ay, rd = Math.sqrt(rx * rx + ry * ry);
        if (b.state !== TELEGRAPH && run.phase === PLAY && rd < ENTRY_CLEAR && rd > 1e-4) {
          b.x = ax + rx / rd * ENTRY_CLEAR;
          b.y = ay + ry / rd * ENTRY_CLEAR;
        }
        b.x = clamp(b.x, x0 + hr, x1 - hr);
        b.y = clamp(b.y, y0 + hr, y1 - hr);
        // Entry points stay on their own wall.
        b.ex = b.side === 1 ? x1 : b.side === 3 ? x0 : clamp(b.ex * kx, x0 + CORNER_KEEPOUT, x1 - CORNER_KEEPOUT);
        b.ey = b.side === 0 ? y0 : b.side === 2 ? y1 : clamp(b.ey * ky, y0 + CORNER_KEEPOUT, y1 - CORNER_KEEPOUT);
      }
      for (let i = 0; i < PARTICLES; i++) { parts[i].x *= kx; parts[i].y *= ky; }
    }

    // ---------- Drawing (reads state only) ----------
    function drawTicks(g) {
      g.fillStyle = C.coral;
      g.strokeStyle = C.white;
      g.lineWidth = 1.5;
      for (let i = 0; i < BURR_POOL; i++) {
        const b = burrs[i];
        if (b.state !== TELEGRAPH) continue;
        const shown = TELEGRAPH_TIME - b.timer;
        if (!calm && Math.floor(shown * TELEGRAPH_HZ * 2) % 2 === 1) continue; // blink
        const flat = b.side === 0 || b.side === 2;  // lies along its wall
        const w = flat ? TICK_LEN : TICK_W, h = flat ? TICK_W : TICK_LEN;
        g.fillRect(b.ex - w / 2, b.ey - h / 2, w, h);
        if (b.shelled) g.strokeRect(b.ex - w / 2, b.ey - h / 2, w, h);
      }
    }

    // Dots from the thumb to the anchor in the first seconds, to show that the drag is relative.
    function drawTeachLine(g) {
      const fx = thumb.x / s, fy = thumb.y / s;
      const dx = anchor.x - fx, dy = anchor.y - fy, d = Math.sqrt(dx * dx + dy * dy);
      if (d <= ANCHOR_R + 6) return;
      g.globalAlpha = 0.3;
      g.fillStyle = C.white;
      g.beginPath();
      for (let at = 6; at < d - ANCHOR_R - 2; at += 7) {
        const x = fx + dx / d * at, y = fy + dy / d * at;
        g.moveTo(x + 1.3, y);
        g.arc(x, y, 1.3, 0, TAU);
      }
      g.fill();
      g.globalAlpha = 1;
    }

    function drawRope(g) {
      const ax = anchor.x, ay = anchor.y, bx = ball.x, by = ball.y;
      const dx = bx - ax, dy = by - ay, d = Math.sqrt(dx * dx + dy * dy);
      g.strokeStyle = C.butter;
      g.lineWidth = ROPE_W;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(ax, ay);
      const slack = ROPE_LEN - d;
      if (slack > 0.5 && d > 0.5) {
        // Slack rope bows out sideways. The belly is half the slack, but never deeper than about half the gap,
        // so the bow closes up as the ball passes the anchor instead of sticking out as a spike.
        const belly = Math.min(0.5 * slack, ROPE_BOW_MAX * d);
        const off = 2 * belly / d;                  // a quadratic's control point sits twice the belly out
        g.quadraticCurveTo((ax + bx) / 2 - dy * off, (ay + by) / 2 + dx * off, bx, by);
      } else {
        g.lineTo(bx, by);
      }
      g.stroke();
    }

    function drawBall(g) {
      g.fillStyle = ball.hot ? C.white : C.butter;
      g.beginPath();
      // No tail at all on a ball too slow to break anything; a live ball always has one.
      const shown = ball.speed < LIVE_SPEED ? 0 : clamp(Math.floor(ball.speed / TRAIL_PER_SPEED), 2, TRAIL_N);
      for (let i = 0; i < shown; i++) {
        const k = (ball.trailHead - i + TRAIL_N) % TRAIL_N;
        const r = BALL_R * (1 - (i + 1) / (shown + 1));
        const x = trail[k * 2], y = trail[k * 2 + 1];
        g.moveTo(x + r, y);
        g.arc(x, y, r, 0, TAU);
      }
      g.moveTo(ball.x + BALL_R, ball.y);
      g.arc(ball.x, ball.y, BALL_R, 0, TAU);
      g.fill();
    }

    function drawBurrs(g) {
      // Pass 0: coral bodies. Pass 1: off-white bodies (blinking in a wind-up, flashing from a knock that did not
      // break them, or the one that caught the anchor). Pass 2: shell outlines.
      for (let pass = 0; pass < 3; pass++) {
        let any = false;
        g.beginPath();
        for (let i = 0; i < BURR_POOL; i++) {
          const b = burrs[i];
          if (b.state < SEEK) continue;
          const winding = b.state === WINDUP;
          const white = i === run.killer || (winding
            ? calm || Math.floor((WINDUP_TIME - b.timer) * WINDUP_HZ * 2) % 2 === 0
            : b.state === STUN && b.timer > STUN_TIME - STUN_FLASH);
          if (pass === 0 ? white : pass === 1 ? !white : !b.shelled) continue;
          const grow = b.age < POP_IN ? 0.4 + 0.6 * b.age / POP_IN : 1;
          const r = (b.shelled ? SHELL_R - SHELL_OUTLINE / 2 : PLAIN_R) * grow;
          triPath(g, b.x, b.y, b.heading, r, winding ? WINDUP_LEN : 1, winding ? WINDUP_WIDE : 1);
          any = true;
        }
        if (!any) continue;
        if (pass === 2) {
          g.strokeStyle = C.white;
          g.lineWidth = SHELL_OUTLINE;
          g.lineJoin = 'round';
          g.stroke();
        } else {
          g.fillStyle = pass === 0 ? C.coral : C.white;
          g.fill();
        }
      }
    }

    function drawParticles(g) {
      g.fillStyle = C.coral;
      g.beginPath();
      for (let i = 0; i < PARTICLES; i++) {
        const p = parts[i];
        if (p.life <= 0 || p.kind !== SHARD_KIND) continue;
        const size = SHARD * (0.35 + 0.65 * p.life / p.max);
        g.rect(p.x - size / 2, p.y - size / 2, size, size);
      }
      g.fill();

      if (!run.shattered) return;
      g.strokeStyle = C.white;
      g.lineWidth = ANCHOR_STROKE;
      g.lineCap = 'round';
      g.beginPath();
      for (let i = 0; i < PARTICLES; i++) {
        const p = parts[i];
        if (p.life <= 0 || p.kind !== SEGMENT_KIND) continue;
        // A short piece of the ring, lying across its direction of travel and shrinking as it goes.
        const half = 3.2 * (0.3 + 0.7 * p.life / p.max);
        const px = -Math.sin(p.a) * half, py = Math.cos(p.a) * half;
        g.moveTo(p.x - px, p.y - py);
        g.lineTo(p.x + px, p.y + py);
      }
      g.stroke();
    }

    function drawAnchor(g) {
      const ax = anchor.x, ay = anchor.y;
      let r = ANCHOR_R;
      if (run.phase === READY && !calm) {
        // Idle pulse before the first touch. update() is not running yet, so this reads the wall clock.
        const now = performance.now() / 1000;
        const beat = (now * 0.9) % 1;
        r += Math.sin(now * 5) * 1;
        g.globalAlpha = 0.55 * (1 - beat);
        g.strokeStyle = C.white;
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(ax, ay, ANCHOR_R + 4 + beat * 16, 0, TAU);
        g.stroke();
        g.globalAlpha = 1;
      }
      g.fillStyle = C.navy;
      g.strokeStyle = C.white;
      g.lineWidth = ANCHOR_STROKE;
      g.beginPath();
      g.arc(ax, ay, r, 0, TAU);
      g.fill();
      g.stroke();

      if (run.graze > 0) {
        // Near miss: a thin arc on the side the burr passed.
        g.globalAlpha = clamp(run.graze / GRAZE_SHOW, 0, 1);
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(ax, ay, ANCHOR_R + 7, run.grazeAngle - 0.9, run.grazeAngle + 0.9);
        g.stroke();
        g.globalAlpha = 1;
      }
    }

    function draw(g) {
      calm = api.reducedMotion;
      g.scale(s, s);
      if (run.shake > 0) {
        // Derived from the remaining shake time, so drawing stays free of state.
        const k = SHAKE_AMP * run.shake / SHAKE_TIME;
        g.translate(Math.sin(run.shake * 190) * k, Math.cos(run.shake * 230) * k);
      }

      g.strokeStyle = C.cobalt;
      g.lineWidth = BORDER_W;
      g.beginPath();
      roundRectPath(g, x0, y0, x1 - x0, y1 - y0, ARENA_CORNER);
      g.stroke();

      drawTicks(g);
      const anchorUp = !run.shattered;
      if (run.phase === PLAY && thumb.held && run.time < TEACH_TIME) drawTeachLine(g);
      if (anchorUp) drawRope(g);
      drawBall(g);
      drawBurrs(g);
      drawParticles(g);
      if (anchorUp) drawAnchor(g);
    }

    // Snapshot for automated playtests. Lengths are in CSS px.
    function peek() {
      const list = [];
      let telegraphs = 0, lungers = 0, particles = 0;
      for (let i = 0; i < BURR_POOL; i++) {
        const b = burrs[i];
        if (b.state === FREE) continue;
        if (b.state === TELEGRAPH) telegraphs++;
        if (b.state === WINDUP || b.state === DASH) lungers++;
        list.push({ state: BURR_NAME[b.state], shelled: b.shelled, grazed: b.grazed, x: b.x * s, y: b.y * s,
          heading: b.heading, timer: b.timer, age: b.age, ex: b.ex * s, ey: b.ey * s, side: b.side });
      }
      for (let i = 0; i < PARTICLES; i++) if (parts[i].life > 0) particles++;
      return {
        phase: PHASE_NAME[run.phase], time: run.time, score: run.score, kills: run.kills,
        chain: run.chain, chainLeft: run.chainLeft, closeLeft: run.closeLeft, held: thumb.held, endCalls: run.endCalls,
        scale: s, field: { w: fw, h: fh },
        arena: { x0: x0 * s, y0: y0 * s, x1: x1 * s, y1: y1 * s },
        rope: ROPE_LEN * s,
        anchor: { x: anchor.x * s, y: anchor.y * s, tx: anchor.tx * s, ty: anchor.ty * s },
        ball: { x: ball.x * s, y: ball.y * s, vx: ball.vx * s, vy: ball.vy * s, speed: ball.speed * s,
          live: ball.speed >= LIVE_SPEED, hot: ball.hot, taut: ball.taut, r: BALL_R * s },
        burrs: list, alive: list.length, telegraphs, lungers, particles,
        cap: capAt(run.time), burrSpeed: ramp(run.time, RAMP_SPEED) * s,
        dashSpeed: ramp(run.time, RAMP_SPEED) * ramp(run.time, RAMP_DASH) * s, spawnEvery: ramp(run.time, RAMP_INTERVAL),
        spawnIn: run.spawnIn, shelledShare: ramp(run.time, RAMP_SHELLED), freeAngle: run.freeAngle,
        hitStop: run.hitStop, shakeLeft: run.shake, shattered: run.shattered,
      };
    }

    return { reset, update, draw, pointer, resize, peek };
  },
};
