// Dusk Stack sim: bots (CONTRACT 2.11). They read only what a player can see in sim.state / sim.info.
// One pilot (a small look-ahead planner) with different habits per name, plus the two scripted ones.
import { ROAD, DOOR } from './constants.js';

export const BOT_NAMES = ['steady', 'reckless', 'idle', 'expert', 'cautious', 'clumsy'];

const HL = 0.95, HW = 0.35;
const DX = 0.15, NX = Math.round((ROAD.xMax - ROAD.xMin) / DX) + 1;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const BAY_X = -4.98;

// vMax may be a function of info. slide = lateral pace of the thumb (m/s). dec = normal braking (m/s2).
// lane = how strongly a strip that ends behind something standing is avoided.
const HABITS = {
  // looks far ahead, filters early, squeezes the brake
  expert: { lane: 13, doubt: 1.4, vMax: () => 15.5, look: 60, layers: 18, slide: 1.6, acc: 3.0, dec: 2.6, hard: 4.2, slew: 2.2, finDec: 1.9, side: 0.16, soft: 0.42, period: 0.1, swiftness: 1.0 },
  // rides a little over par and takes the wide gaps
  steady: { lane: 9, doubt: 1.4, vMax: (info) => info.parPace * 1.35, look: 35, layers: 16, slide: 1.1, acc: 2.0, dec: 2.0, hard: 4.0, slew: 1.8, finDec: 1.5, side: 0.22, soft: 0.5, period: 0.15, swiftness: 0.8 },
  // never hurries: the rain usually wins
  cautious: { lane: 9, doubt: 1.4, vMax: (info) => Math.max(6.6, info.parPace), look: 35, layers: 16, slide: 0.9, acc: 1.3, dec: 1.5, hard: 3.5, slew: 1.5, finDec: 1.0, side: 0.3, soft: 0.6, period: 0.2, swiftness: 0.5 },
  // sees things late, grabs the brake, snaps the bike sideways
  clumsy: { lane: 1.5, doubt: 0, vMax: () => 14, look: 22, layers: 9, slide: 3.4, acc: 4.0, dec: 6.0, hard: 7.0, slew: 99, finDec: 5.0, side: 0.14, soft: 0.3, period: 0.45, swiftness: 1.6, snap: true },
};

function createPilot(name) {
  const H = HABITS[name];
  const L = H.layers, DTL = 0.25, LAG = 0.3;
  const cost = new Float64Array(NX), next = new Float64Array(NX);
  const occ = new Float64Array(L * NX);
  const from = new Int16Array(L * NX);
  const bestPath = new Float64Array(L), path = new Float64Array(L);
  let planT = -1, want = null, goal = 0, thr = 0, brk = 0, tx = ROAD.startX, last = 0, hardNow = false;
  let slide = H.slide, reach = 1, hurry = 1, tv = 0;
  const obs = [];
  const dead = new Float64Array(NX), lane = new Float64Array(NX);

  function collect(state) {
    obs.length = 0;
    const b = state.bike;
    const add = (s, half, x0, x1, v, brake = 0) => obs.push({ s, half, x0, x1, v, dec: brake > 0.5 ? 3 : H.doubt, behind: s < b.s - half - HL + 0.2 });
    for (const m of state.vehicles) {
      const d = m.s - b.s;
      if (d > H.look + 8 || d < -22) continue;
      let x0 = m.x - m.wid / 2, x1 = m.x + m.wid / 2;
      const w = m.wid;
      // an indicator means the space beside it is taken
      if (m.mode === 'blinker' || m.mode === 'pullIn') { if (m.indL) x0 = m.type === 'bus' ? ROAD.kerbL : x0 - 2.9; if (m.indR) x1 += 2.9; }
      else if (m.mode === 'changing') { x0 = Math.min(x0, ROAD.laneX[m.lane] - w / 2); x1 = Math.max(x1, ROAD.laneX[m.lane] + w / 2); }
      else if (m.mode === 'pullOut' || (m.mode === 'stopped' && m.indR && !m.hazard)) x1 = Math.max(x1, ROAD.laneX[0] + w / 2 + 0.3);
      add(m.s, m.len / 2, x0, x1, m.v, m.brake);
      if (m.cabin || m.doorOpen > 0) add(m.s + DOOR.hingeDs - DOOR.len / 2, DOOR.len / 2, x0, m.x + w / 2 + DOOR.reach, 0);
    }
    for (const m of state.aiBikes) {
      const d = m.s - b.s;
      if (d > H.look + 8 || d < -14) continue;
      let x0 = m.x - 0.36, x1 = m.x + 0.36;
      if (m.mode !== 'filter') { if (m.indL) x0 -= 3.3; if (m.indR) x1 += 3.3; }
      add(m.s, 0.98, x0, x1, m.v, m.brake);
    }
  }

  // what each strip of road leads to: a standing taxi, bus or queue makes it a dead end well before arrival
  function scan(state, info) {
    const b = state.bike, far = H.look + 40;
    dead.fill(far); lane.fill(0);
    const mark = (s, x0, x1) => {
      const d = s - b.s;
      if (d < 0 || d > far) return;
      const i0 = Math.max(0, Math.ceil((x0 - HW - 0.1 - ROAD.xMin) / DX)), i1 = Math.min(NX - 1, Math.floor((x1 + HW + 0.1 - ROAD.xMin) / DX));
      for (let i = i0; i <= i1; i++) if (d < dead[i]) dead[i] = d;
    };
    for (const m of state.vehicles) if (m.v < 1.0 || m.hazard) mark(m.s - m.len / 2, m.x - m.wid / 2, m.x + m.wid / 2);
    for (const m of state.aiBikes) if (m.v < 1.0) mark(m.s, m.x - 0.36, m.x + 0.36);
    const nearEnd = clamp((info.doorS - b.s - 25) / 30, 0, 1);
    for (let i = 0; i < NX; i++) lane[i] = H.lane * (1 - dead[i] / far) * (nearEnd * 0.8 + 0.2);
  }

  // price one speed plan: returns the cost and leaves the lateral path in `path`
  function price(state, info, vT, dec) {
    const b = state.bike;
    const endS = info.doorS + 0.4;
    let s = b.s, v = b.v;
    // speed profile; positions are taken LAG seconds later because the bike trails its target
    const pos = [], vel = [];
    const n = L * 5 + 7;
    for (let i = 0; i < n; i++) {
      let vv = vT;
      const rem = endS - s;
      vv = Math.min(vv, rem > 0 ? Math.sqrt(2 * H.finDec * rem) : 0);
      v = v > vv ? Math.max(vv, v - dec * 0.05) : Math.min(vv, v + H.acc * (1 - 0.75 * v / 16.7) * 0.05);
      s += v * 0.05; pos.push(s); vel.push(v);
    }
    for (let k = 0; k < L; k++) occ.set(lane, k * NX);
    const holes = state.props;
    for (let k = 0; k < L; k++) {
      const t = (k + 1) * DTL + LAG, i = Math.round(t / 0.05) - 1;
      const sk = pos[i], sp = pos[i - 5], vk = vel[i], row = k * NX;
      if (sk - b.s > H.look) break;
      for (let j = 0; j < obs.length; j++) {
        const o = obs[j];
        // whatever is behind follows the bike; it only matters when cutting in front of it right now
        if (o.behind && (k > 3 || (b.x + HW > o.x0 && b.x - HW < o.x1))) continue;
        const os = o.s + o.v * t;
        // it may slow down before the bike gets there: its tail can be anywhere in between
        const td = o.dec > 0 ? Math.min(t, o.v / o.dec) : 0;
        const tail = o.dec > 0 ? Math.max(os - (o.dec > 2 ? 6 : 2.5), o.s + o.v * td - 0.5 * o.dec * td * td) : os;
        const gap = Math.max(tail - sk, sk - os) - o.half - HL;
        // needs braking room when it stays right behind something
        const pad = (vk < 1.5 ? 0.3 : 0.8) + (os > sk ? 0.25 * Math.max(0, vk - o.v) : 0);
        if (gap > pad) continue;
        const a = o.x0 - HW, c = o.x1 + HW;
        const i0 = Math.max(0, Math.floor((a - H.soft - ROAD.xMin) / DX)), i1 = Math.min(NX - 1, Math.ceil((c + H.soft - ROAD.xMin) / DX));
        for (let q = i0; q <= i1; q++) {
          const x = ROAD.xMin + q * DX;
          const clear = x < a ? a - x : x > c ? x - c : -1;
          if (clear < 0) occ[row + q] += 900 / (1 + 0.12 * k);
          else if (clear < H.side) occ[row + q] += 60 * (1 - 0.5 * clear / H.side);
          else if (clear < H.soft) occ[row + q] += 2.0 * (1 - (clear - H.side) / (H.soft - H.side));
        }
      }
      for (let j = 0; j < holes.length; j++) {
        const h = holes[j];
        if (h.kind !== 'pothole' && h.kind !== 'puddle') continue;
        if (h.s < sp - 0.4 || h.s > sk + 0.4) continue;
        for (let q = 0; q < NX; q++) if (Math.abs(ROAD.xMin + q * DX - h.x) < h.r + 0.2) occ[row + q] += 60 * clamp((vk - 4.5) / 5.3, 0, 1.5);   // harmless at 20 km/h, costs a crate at 40
      }
      const near = info.doorS - sk;
      if (near < 170) {
        // work across towards the kerb early; judged from where the bike is now, so that waiting never looks better
        const slack = Math.max(0, info.doorS - b.s - 25) * 0.075, w = near < 12 ? 9 : 3;
        for (let q = 0; q < NX; q++) { const e = Math.max(0, Math.abs(ROAD.xMin + q * DX - BAY_X) - 0.1 - slack); occ[row + q] += e * w; }
      }
    }
    // cheapest lateral path through the priced grid
    const start = clamp(Math.round((tx - ROAD.xMin) / DX), 0, NX - 1);
    cost.fill(1e9); cost[start] = 0;
    for (let k = 0; k < L; k++) {
      const row = k * NX;
      for (let q = 0; q < NX; q++) {
        let bc = 1e9, bi = q;
        for (let r = -reach; r <= reach; r++) {
          const p = q + r;
          if (p < 0 || p >= NX) continue;
          const c = cost[p] + (r === 0 ? 0 : 0.15 + 0.10 * r * r * (H.snap ? 0.2 : 1));
          if (c < bc) { bc = c; bi = p; }
        }
        next[q] = bc + occ[row + q]; from[row + q] = bi;
      }
      cost.set(next);
    }
    let q = 0;
    for (let i = 1; i < NX; i++) if (cost[i] < cost[q]) q = i;
    const total = cost[q];
    for (let k = L - 1; k >= 0; k--) { path[k] = ROAD.xMin + q * DX; q = from[k * NX + q]; }
    return total - H.swiftness * hurry * (Math.min(pos[L * 5], endS) - b.s) * 1.2;
  }

  function plan(state, info) {
    const b = state.bike;
    collect(state); scan(state, info);
    // in a strip that ends soon, getting out of it matters more than speed
    const here = clamp(Math.round((tx - ROAD.xMin) / DX), 0, NX - 1);
    hurry = !H.snap && dead[here] < 75 && info.doorS - b.s > 60 ? 0.3 : 1;
    // a taller stack gets a slower thumb
    slide = H.snap ? H.slide : Math.min(H.slide, 2.0 - 0.1 * state.stack.count);
    reach = H.snap ? 6 : Math.max(1, Math.floor(slide * DTL / DX + 0.999));
    const vMax = H.vMax(info) * (state.rain.wet ? 0.9 : 1);
    let best = 1e12;
    for (let i = 0; i <= 9; i++) {
      const hard = i === 9;
      const vT = hard ? 0 : vMax * i / 8;
      let c = price(state, info, vT, hard ? H.hard : H.dec);
      if (hard) c += 25; else c += 0.12 * Math.abs(vT - goal);
      if (c < best) { best = c; bestPath.set(path); want = vT; hardNow = hard; }
    }
    goal = want;
  }

  return function act(state, info) {
    const b = state.bike, now = state.clock;
    if (state.phase === 'ready') { tx = b.x; goal = 5; return { targetX: b.x, throttle: 0, brake: 0, touching: true }; }
    const dt = clamp(now - last, 0, 0.1); last = now;
    if (planT < 0 || now - planT >= H.period) {
      if (Math.abs(b.targetX - tx) > 0.02) tx = b.targetX;       // a scrape moved the target
      plan(state, info); planT = now;
    }
    // follow the lateral path
    const aim = H.snap ? bestPath[Math.min(2, L - 1)] : bestPath[Math.min(L - 1, Math.floor((now - planT) / DTL))];
    if (H.snap) tx = clamp(aim, ROAD.xMin, ROAD.xMax);
    else if (dt > 0) {
      // ease the thumb in and out: a reversal takes about half a second
      const vw = clamp((aim - tx) / Math.max(dt, 0.08), -slide, slide), ta = (state.stack.count > 5 ? 5.5 : 8) * dt;
      tv += clamp(vw - tv, -ta, ta);
      if (tv > 0 ? tx + tv * dt > aim && tv < 0.6 : tx + tv * dt < aim && tv > -0.6) { tx = aim; tv = 0; } else tx += tv * dt;
      tx = clamp(tx, ROAD.xMin, ROAD.xMax);
    }
    // speed
    const rem = info.doorS + 0.4 - b.s;
    const vFin = rem > 0 ? Math.sqrt(2 * H.finDec * rem) : 0;
    const dec = hardNow ? H.hard : H.dec;
    const vT = Math.min(want, vFin);
    let a = (vT - b.v) / (H.snap ? 0.12 : 0.45) - (vFin < want + 0.5 ? H.finDec * 0.9 : 0);
    if (rem < 1.2 || (vT < 0.3 && b.v < 0.6)) a = -1.5;
    a = clamp(a, -Math.max(dec, vFin < want ? H.finDec * 1.6 : 0), H.acc);
    const full = state.rain.wet ? 5 : 7;
    const th = a > 0.15 ? clamp(a / (4 * (1 - 0.8 * b.v / 16.7)), 0, 1) : 0, br = a < -0.15 ? clamp(-a / full, 0, 1) : 0;
    const sl = H.slew * dt * (hardNow ? 1.6 : 1);
    thr += clamp(th - thr, -6 * dt, sl); brk += clamp(br - brk, -sl * 2, sl);
    return { targetX: tx, throttle: brk > 0.02 ? 0 : thr, brake: brk > 0.02 ? brk : 0, touching: true };
  };
}

// full throttle, a 3 m swerve every 2 s, brakes only when it is nearly too late
function createReckless() {
  let base = 0, slowT = 0, last = 0;
  return function act(state, info) {
    const b = state.bike;
    if (state.phase === 'ready') return { targetX: b.x, throttle: 1, brake: 0, touching: true };
    slowT = b.v < 1.5 ? slowT + state.clock - last : 0; last = state.clock;
    if (slowT > 1.5) { base = (base + 1) % 3; slowT = 0; }          // stuck: try the next pair of gaps
    const left = [-4.6, -1.6, 1.6][base];
    const targetX = left + (Math.floor(state.clock / 2) % 2 ? 3 : 0);
    let brake = 0;
    for (const m of state.vehicles) {
      const gap = m.s - m.len / 2 - b.s - HL;
      if (gap > -1 && gap < 9 && Math.abs(m.x - b.x) < m.wid / 2 + HW && b.v > m.v + 0.5) brake = 1;
    }
    if (info.doorS - b.s < b.v * b.v / 12) brake = 1;
    return { targetX, throttle: brake ? 0 : 1, brake, touching: true };
  };
}

// touches once to start, then lifts for good
function createIdle() {
  let started = false;
  return function act(state) {
    if (!started && state.phase === 'ready') { started = true; return { targetX: state.bike.x, throttle: 0, brake: 0, touching: true }; }
    return { throttle: 0, brake: 0, touching: false };
  };
}

export function createBot(name) {
  const act = name === 'idle' ? createIdle() : name === 'reckless' ? createReckless() : createPilot(HABITS[name] ? name : 'steady');
  return { name, act };
}
