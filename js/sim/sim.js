// Dusk Stack sim: createSim. Fixed 1/120 s step, bike physics, phases, finish, result (CONTRACT 2.1-2.8).
import { DT, ROAD, FINISH, BIKE } from './constants.js';
import { TUNABLES } from './tunables.js';
import { RNG } from './rng.js';
import { ORDERS, orderInfo, layoutRoute } from './orders.js';
import { scoreRun, starsFor } from './scoring.js';
import { createStack } from './stack.js';
import { createTraffic } from './traffic.js';
import { createCollide } from './collide.js';
import { createWeather } from './weather.js';

const RAD = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const CRASH_TEXT = {
  rearEnd: 'Brake lights mean the column is stopping.',      // collide.js picks a closer line from what was hit
  door: 'Cabin light on, door ajar: the door opens.',
  blinker: 'Three blinks, then the car moves over.',
  bus: 'A bus that indicates at a shelter pulls in.',
  bikeSwap: 'A rider who looks back is about to swap seams.',
};
const CAUSE_LABEL = { swerve: 'swerve', brake: 'hard brake', pothole: 'pothole', puddle: 'puddle', scrape: 'scrape', bump: 'bump' };

export function createSim({ orderId = 1, double = false, seed = 1, tunables = {} } = {}) {
  const T = Object.freeze({ ...TUNABLES, ...tunables });
  orderId = clamp(orderId | 0, 1, ORDERS.length);
  seed = seed >>> 0;
  const order = ORDERS[orderId - 1];
  const info = { ...orderInfo(orderId, double, T.eventSpacingMul), seed };
  const layout = layoutRoute(orderId, T.eventSpacingMul);
  const rainT = info.rainT * T.rainTimeScale;

  const state = {
    phase: 'ready', outcome: null, clock: 0, tick: 0, progress: 0,
    district: { index: 0, name: info.districts[0].name, profile: info.districts[0].profile },
    bike: {
      s: info.startS, x: ROAD.startX, v: 0, vx: 0, ax: 0, along: 0, lean: 0, yaw: 0,
      targetX: ROAD.startX, throttle: 0, brake: 0, touching: false, steerPenalty: 0, down: 0, downSide: 1,
    },
    stack: { count: 0, total: 0, roll: 0, pitch: 0, lean: 0, creak: 0, crates: [], falling: [] },
    vehicles: [], aiBikes: [], props: info.props,
    rain: { T: rainT, remaining: rainT, stage: 'clear', intensity: 0, wetness: 0.35, fog: 0, wind: 0, flash: 0, wet: false, multiplier: 1.5, grip: 0 },
    light: { t: 0, lampsOn: false, lamps: 0 },
    finish: { doorS: info.doorS, bayS0: info.bay.s0, bayS1: info.bay.s1, inBayNow: false, overshoot: false },
    fx: { shake: 0, jolt: 0, dip: 0 },
    stats: { closeShaves: 0, scrapes: 0, bumps: 0, drops: 0, potholes: 0, topSpeed: 0, clean: true },
  };
  const bike = state.bike;

  let events = [];
  const dbg = { tells: [], moves: 0, movesAlongside: 0, playerClamps: 0, aiRearEnds: 0, shoves: 0, shovesStopped: 0 };
  function emit(type, payload) {
    const ev = { type, t: state.clock, s: bike.s };
    if (payload) for (const k in payload) ev[k] = payload[k];
    events.push(ev);
  }

  const gateProps = info.props.filter((p) => p.kind === 'gate');
  const doorProp = info.props.find((p) => p.kind === 'door');
  const custProp = info.props.find((p) => p.kind === 'customer');
  const holes = info.props.filter((p) => p.kind === 'pothole' || p.kind === 'puddle');
  let holeIdx = 0;

  const sim = {
    state, info, alpha: 0, T, order, layout, emit, dbg,
    rngTraffic: new RNG((seed ^ 0x51ED270B) >>> 0),
    rngMisc: new RNG((Math.imul(seed, 2246822519) ^ 0x7F4A7C15) >>> 0),
    lost: [], splits: [null, null, null],
    gatePassed: (i) => gateProps[i - 1].passed,
    stack: null,
    crash, loadLost,
    setInput, step, drainEvents, getResult,
    debug: dbg,
  };
  const stack = sim.stack = createStack(sim);
  const traffic = createTraffic(sim);
  const collide = createCollide(sim, traffic);
  const weather = createWeather(sim);
  traffic.init();
  sim.traffic = traffic;

  // ---------------------------------------------------------------- input
  let inThrottle = 0, inBrake = 0;
  function setInput(inp) {
    const ph = state.phase;
    if (ph !== 'ready' && ph !== 'riding') return;
    const o = inp || {};
    const touching = !!o.touching;
    if (ph === 'ready') {
      if (!touching) return;
      state.phase = 'riding';
      bike.v = T.startSpeed;
      traffic.setPlayer(true);
      emit('start', { orderId: info.orderId, double: info.double });
    }
    if (typeof o.targetX === 'number' && o.targetX === o.targetX) bike.targetX = clamp(o.targetX, ROAD.xMin, ROAD.xMax);
    else if (o.steerDx) bike.targetX = clamp(bike.targetX + o.steerDx * (bike.steerPenalty > 0 ? 0.5 : 1), ROAD.xMin, ROAD.xMax);
    bike.touching = touching;
    if (touching) {
      inBrake = clamp(+o.brake || 0, 0, 1);
      inThrottle = inBrake > 0 ? 0 : clamp(+o.throttle || 0, 0, 1);
    } else { inThrottle = 0; inBrake = 0; }
  }

  // ---------------------------------------------------------------- endings
  let endT = 0, slow = 0, result = null, overshootA = 0;
  let crashStop = null;
  function finalize(outcome, extra) {
    const delivered = outcome === 'delivered' ? state.stack.count : 0;
    const total = state.stack.total;
    const over = state.finish.overshoot;
    const time = state.clock + (outcome === 'delivered' && over ? T.overshootPenalty : 0);
    const dry = outcome === 'delivered' && time <= rainT;
    const inBay = outcome === 'delivered' && !over && bike.s >= info.bay.s0 && bike.s <= info.bay.s1 && bike.x >= FINISH.bayX0 && bike.x <= FINISH.bayX1;
    const clean = state.stats.clean;
    const pay = scoreRun({ delivered, total, time, T: rainT, clean, inBay });
    const stars = starsFor({ delivered, total, dry });
    const names = info.districts.map((d) => d.name);
    const lost = sim.lost.map((l) => ({ number: l.number, cause: l.cause, causeLabel: CAUSE_LABEL[l.cause] || l.cause, district: l.district, districtName: names[l.district], s: l.s, t: l.t }));
    let title, causeText, nearMiss = null;
    if (outcome === 'delivered') {
      sim.splits[2] = time;
      title = dry ? 'Delivered dry' : 'Delivered wet';
      const full = delivered === total;
      causeText = dry
        ? (full ? 'Dry and all there. Keep the change.' : 'Dry, but the count is short.')
        : (full ? 'All here, all soaked. Beat the rain next time.' : 'Late, wet and short. Bring more next time.');
      const nLost = total - delivered;
      if (!dry) nearMiss = `${Math.ceil(time - rainT)} s faster = dry`;
      else if (nLost > 0) nearMiss = `${nLost} crate${nLost === 1 ? '' : 's'} from 3 stars`;
      else if (!clean) nearMiss = 'No scrapes = +200';
      else if (!inBay) nearMiss = 'Stop in the bay = +100';
    } else {
      if (outcome === 'cancelled') { title = 'Cancelled'; causeText = 'You stood still too long after the rain.'; }
      else if (outcome === 'crashed') { title = 'Crashed'; causeText = `${extra.text} ${names[state.district.index]}.`; }
      else { title = 'Load lost'; causeText = 'Nothing left to deliver.'; }
      nearMiss = `${Math.max(0, Math.round(info.doorS - bike.s))} m short of the door`;
    }
    result = {
      orderId: info.orderId, double: info.double, key: info.key, seed,
      outcome, title, causeText,
      crates: { delivered, total, lost },
      time, rainT, margin: rainT - time, dry,
      pay, stars, clean, inBay, overshoot: over,
      splits: sim.splits.slice(),
      stats: { closeShaves: state.stats.closeShaves, scrapes: state.stats.scrapes, bumps: state.stats.bumps, drops: state.stats.drops, potholes: state.stats.potholes, topSpeed: state.stats.topSpeed, distance: bike.s - info.startS },
      nearMiss,
    };
    return { dry, time, inBay, delivered, total };
  }
  function toEnding(outcome, dur) {
    state.phase = 'ending'; state.outcome = outcome; endT = dur; slow = 0;
    inThrottle = 0; inBrake = 0; bike.touching = false;
  }
  function deliver() {
    const r = finalize('delivered');
    toEnding('delivered', 0.8);
    emit('delivered', { dry: r.dry, crates: r.delivered, total: r.total, time: r.time, inBay: r.inBay });
  }
  // stop: what the bike ran into ({ m, ds: where the bike's centre may get to, relative to m.s; v: its speed }), or null.
  // The bike goes down behind it and never slides through.
  function crash(cause, id, stop) {
    if (state.phase !== 'riding' && state.phase !== 'overshoot') return;
    const text = (stop && stop.text) || CRASH_TEXT[cause] || CRASH_TEXT.rearEnd;
    finalize('crashed', { text });
    toEnding('crashed', 1.0);
    bike.downSide = bike.vx < 0 ? -1 : 1;
    crashStop = stop || null;
    if (stop) { bike.v = Math.min(bike.v, stop.v); bike.vx *= 0.3; holdBehind(); }
    state.fx.shake = 1;
    emit('crashed', { cause, text, id, district: state.district.index });
  }
  function holdBehind() {
    if (!crashStop) return;
    const lim = crashStop.m.s + crashStop.ds;
    if (bike.s > lim) { bike.s = lim; if (bike.v > crashStop.m.v) bike.v = crashStop.m.v; }
  }
  function loadLost() {
    if (state.phase !== 'riding' && state.phase !== 'overshoot') return;
    finalize('loadLost');
    toEnding('loadLost', 0.8);
    emit('loadLost', {});
  }

  // Long after the rain a run only goes on while the bike does (a late delivery still counts).
  let markS = info.startS, markT = 0, cancelAt = -1;
  function stepCancel() {
    if (Math.abs(bike.s - markS) >= T.cancelStallDist) {
      markS = bike.s; markT = state.clock;
      if (cancelAt >= 0) { cancelAt = -1; emit('cancelClear', {}); }
    }
    if (cancelAt < 0) {
      if (state.clock >= rainT + T.cancelAfterRain - T.cancelWarn && state.clock - markT >= T.cancelStall - T.cancelWarn) {
        cancelAt = state.clock + T.cancelWarn;
        emit('cancelWarn', { seconds: T.cancelWarn });
      }
    } else if (state.clock >= cancelAt) {
      finalize('cancelled');
      toEnding('cancelled', 0.8);
      emit('cancelled', {});
    }
  }

  // ---------------------------------------------------------------- bike
  function stepBike() {
    const ph = state.phase;
    const g = state.rain.grip;
    const brakeMax = T.brakeDry + (T.brakeWet - T.brakeDry) * g;
    const latMax = T.latAccelDry + (T.latAccelWet - T.latAccelDry) * g;
    const v0 = bike.v;
    let along;
    if (ph === 'riding') {
      const sl = T.inputSlew * DT;
      bike.throttle += clamp(inThrottle - bike.throttle, -sl, sl);
      bike.brake += clamp(inBrake - bike.brake, -sl, sl);
      along = T.accel * (1 - T.accelFalloff * v0 / T.topSpeed) * bike.throttle - brakeMax * bike.brake - (bike.touching ? 0 : T.coastDecel);
    } else if (ph === 'overshoot') {
      // the game brakes the bike to a stop within overshootStop metres of the bay's end
      const rem = Math.max(0.4, info.bay.s1 + T.overshootStop - 0.6 - bike.s);
      const want = Math.max(2.0, v0 * v0 / (2 * rem));
      overshootA += clamp(want - overshootA, -40 * DT, 40 * DT);
      along = -overshootA;
      bike.throttle = 0; bike.brake = clamp(overshootA / brakeMax, 0, 1);
      bike.targetX = bike.x;
    } else {
      // ending
      const d = state.outcome === 'crashed' ? 14 : state.outcome === 'delivered' ? 4 : 3;
      along = -d;
      bike.throttle = 0; bike.brake += clamp((state.outcome === 'crashed' ? 0 : 0.5) - bike.brake, -6 * DT, 6 * DT);
      bike.targetX = bike.x;
      if (state.outcome === 'crashed') bike.down = Math.min(1, bike.down + DT / 0.45);
    }
    let v = v0 + along * DT;
    if (v < 0) v = 0; else if (v > T.topSpeed) v = T.topSpeed;
    bike.along = (v - v0) / DT;
    bike.v = v;
    bike.s += v * DT;
    // sideways: critically damped spring to targetX with acceleration and speed limits
    const w = T.springFreq;
    let a = w * w * (bike.targetX - bike.x) - 2 * w * bike.vx;
    if (a > latMax) a = latMax; else if (a < -latMax) a = -latMax;
    const vmax = clamp(T.latSpeedBase + T.latSpeedPerV * v, T.latSpeedBase, T.latSpeedMax);
    let nvx = bike.vx + a * DT;
    if (nvx > vmax) nvx = vmax; else if (nvx < -vmax) nvx = -vmax;
    let nx = bike.x + nvx * DT;
    if (nx < ROAD.xMin) { nx = ROAD.xMin; if (nvx < 0) nvx = 0; } else if (nx > ROAD.xMax) { nx = ROAD.xMax; if (nvx > 0) nvx = 0; }
    bike.ax = (nvx - bike.vx) / DT;
    bike.vx = nvx; bike.x = nx;
    if (bike.steerPenalty > 0) bike.steerPenalty = Math.max(0, bike.steerPenalty - DT);
    bike.lean = clamp(T.leanVisDegPerMs2 * bike.ax, -T.leanVisMaxDeg, T.leanVisMaxDeg) * RAD;
    bike.yaw = Math.atan2(bike.vx, v > 2 ? v : 2);
    if (v > state.stats.topSpeed) state.stats.topSpeed = v;
  }

  function stepHoles(prevS) {
    while (holeIdx < holes.length && holes[holeIdx].s <= prevS) holeIdx++;
    for (let i = holeIdx; i < holes.length; i++) {
      const h = holes[i];
      if (h.s > bike.s) break;
      if (Math.abs(bike.x - h.x) < h.r) {
        const k = Math.min(T.kickCap, bike.v / T.kickRefSpeed);
        if (k > 0.05) {
          const side = sim.rngMisc.chance(0.5) ? 1 : -1;
          stack.kick(side * T.kickPotholeRollDeg * k, T.kickPotholePitchDeg * k, h.kind);
          state.stats.potholes++;
          state.fx.jolt = 1;
          emit('pothole', { kind: h.kind, propId: h.id, strength: k });
        }
      }
    }
  }

  function stepRoute() {
    for (let i = 0; i < gateProps.length; i++) {
      const gp = gateProps[i];
      if (!gp.passed && bike.s >= gp.s) {
        gp.passed = true;
        sim.splits[gp.index - 1] = state.clock;
        emit('gate', { index: gp.index, name: gp.name, split: state.clock });
      }
    }
    const di = bike.s < info.gates[0].s ? 0 : bike.s < info.gates[1].s ? 1 : 2;
    if (di !== state.district.index) {
      state.district.index = di; state.district.name = info.districts[di].name; state.district.profile = info.districts[di].profile;
    }
    state.progress = clamp((bike.s - info.startS) / info.length, 0, 1);
    const f = state.finish;
    f.inBayNow = bike.s >= f.bayS0 && bike.s <= f.bayS1 && bike.x >= FINISH.bayX0 && bike.x <= FINISH.bayX1;
    const delivered = state.outcome === 'delivered';
    custProp.wave = !delivered && state.phase !== 'ending' && info.doorS - bike.s < 60 && bike.s < f.bayS1 + 6 ? 1 : 0;
    if (delivered) {
      custProp.out = Math.min(1, custProp.out + DT / 0.6);
      custProp.x = FINISH.customerX + 0.4 * custProp.out;
      doorProp.open = Math.min(1, doorProp.open + DT / 0.5);
    }
    if (state.phase === 'riding') {
      if (bike.s > f.bayS1) {
        state.phase = 'overshoot'; f.overshoot = true; overshootA = Math.max(0, -bike.along);
        inThrottle = 0; inBrake = 0;
        emit('overshoot', {});
      } else if (bike.v < T.stopSpeed && bike.s >= f.bayS0) deliver();
    } else if (state.phase === 'overshoot' && bike.v < 0.05) deliver();
  }

  function world() {
    const prevS = bike.s;
    stepBike();
    traffic.step();
    if (state.phase !== 'ending') collide.step(); else holdBehind();
    if (state.phase === 'riding' || state.phase === 'overshoot') stepHoles(prevS);
    stack.step();
    stepRoute();
    if (state.phase === 'riding') stepCancel();
    weather.step();
    const fx = state.fx;
    if (fx.shake > 0) fx.shake = Math.max(0, fx.shake - DT / 0.2);
    if (fx.jolt > 0) fx.jolt = Math.max(0, fx.jolt - DT / 0.25);
    if (fx.dip > 0) fx.dip = Math.max(0, fx.dip - DT / 0.3);
  }

  function tick() {
    state.tick++;
    if (state.phase === 'ending') {
      endT -= DT;
      if (endT <= 0) { state.phase = 'done'; emit('done', { outcome: state.outcome }); return; }
      if (state.outcome === 'crashed' && endT > 0.7) {        // first 0.3 s at 0.35x
        slow += 0.35;
        if (slow < 1) return;
        slow -= 1;
      }
    } else state.clock += DT;
    world();
  }

  let acc = 0;
  function step(dt) {
    if (state.phase === 'ready' || state.phase === 'done') { sim.alpha = 0; acc = 0; return 0; }
    dt = clamp(+dt || 0, 0, 1 / 30);
    acc += dt;
    let n = 0;
    while (acc >= DT) {
      acc -= DT; n++;
      tick();
      if (state.phase === 'done') { acc = 0; break; }
    }
    sim.alpha = acc / DT;
    return n;
  }
  function drainEvents() { const e = events; events = []; return e; }
  function getResult() { return state.phase === 'done' ? result : null; }

  void BIKE;
  return sim;
}
