// Dusk Stack sim: traffic. Car following with stop-go waves, lane changes with indicators, AI
// motorbikes filtering in the seams, the city bus, kerbside taxis and their doors, and the event
// director with the fairness rules (SPEC 7, 8; CONTRACT 2.6). No DOM, no three, seeded RNG only.
import { DT, ROAD, VEHICLES, DOOR, FINISH, BIKE } from './constants.js';
import { PROFILES } from './orders.js';

const LANE_MIX = [
  [['hatch', 3], ['mpv', 3], ['suv', 2], ['taxi', 2], ['pickup', 1], ['minibus', 2], ['truck', 2]],
  [['hatch', 4], ['mpv', 3], ['suv', 3], ['taxi', 3], ['pickup', 1], ['minibus', 1]],
  [['hatch', 3], ['mpv', 2], ['suv', 3], ['taxi', 2], ['pickup', 2], ['truck', 1]],
];
const SEAM_MIX = [[0, 40], [1, 35], [2, 25]];
// how far a driver may sit off the lane centre: biased so both seams stay wide enough to filter through
const LANE_OFF = [[-0.25, 0.05], [-0.15, 0.12], [0, 0.35]];
const LANE_MUL = [0.92, 1.0, 1.08];

// internal timings (seconds) and distances (metres) that are not contract tunables
const K = {
  laneChangeTime: 1.6, swapTime: 1.0, busPullTime: 1.8, busOutTime: 2.0, busDwell: 6.0, busSignalOut: 2.0,
  busIndicateDist: 40, busPullDist: 16, kerbStopGap: 6.0,
  doorOpenTime: 0.25, doorHold: 3.0, doorCloseTime: 0.3, taxiLeaveAfter: 15, taxiSignal: 2.0,
  boxedWait: 5.0,                   // s a boxed-in bike waits before what stands in front of it drives off
  letInAfter: 1.0,                  // s a bike waits behind something at the kerb before lane 0 lets it in
  parkClear: 0.20, parkLook: 40,    // lane-0 cars drift past a parked vehicle with this much room, from this far out
  fullStopTime: 4.0, fullStopLen: 32, cancelWait: 4.0, mergeLook: 75,
  motoSpeed: [6.94, 9.72],          // 25..35 km/h
  gutterMinX: -4.30,                // lane-0 vehicles keep their left side right of this (gutter and bay stay open)
  eventRange: 120,
  range: 45,
};
const HB = BIKE.len / 2, HW = BIKE.wid / 2;
const PLAYER = { id: -1 };
const smooth = (p) => p * p * (3 - 2 * p);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createTraffic(sim) {
  const { state, info, T, emit, dbg } = sim;
  const rng = sim.rngTraffic;
  const bike = state.bike;
  const cars = state.vehicles, motos = state.aiBikes;
  const all = [];
  let nextId = 1;
  let letIn = 0;                   // s the bike has been waiting behind something at the kerb
  let playerOn = false, eventsOn = false;

  const g1 = info.gates[0].s, g2 = info.gates[1].s;
  const profs = info.districts.map((d) => PROFILES[d.profile]);
  const order = sim.order;
  const laneX = ROAD.laneX;
  const wavePhase = [rng.range(0, 6.283), rng.range(0, 6.283), rng.range(0, 6.283)];
  const motoTarget = profs.map((p) => Math.min(T.maxAiBikes, rng.int(p.bikes[0], p.bikes[1])));
  const nextRand = [1, 1, 1], nextType = ['hatch', 'hatch', 'hatch'], rearRand = [1, 1, 1];
  let motoCd = 0;

  // fixed sites of this route
  const shelters = info.props.filter((p) => p.kind === 'shelter').map((p) => ({ prop: p, busSpawned: false }));
  const taxiSites = info.props.filter((p) => p.kind === 'parked' && !p.stays).map((p) => ({ prop: p, state: 0 }));   // 0 pending, 1 placed, 2 gone
  const parkSites = info.props.filter((p) => p.kind === 'parked' && p.stays).map((p) => ({ prop: p, state: 0 }));
  const sites = sim.layout.sites.filter((s) => s.kind === 'blinker' || s.kind === 'bikeSwap' || s.kind === 'fullStop')
    .map((s) => ({ s: s.s, kind: s.kind, done: false }));

  // ------------------------------------------------------------ profile blend and lane pace
  const PR = { low: 0, high: 0, spacing: 0 };
  function prof(s) {
    const i = s < g1 ? 0 : s < g2 ? 1 : 2;
    const P = profs[i];
    PR.low = P.low; PR.high = P.high; PR.spacing = P.spacing;
    const d1 = s - g1, d2 = s - g2;
    let a = -1, d = 0;
    if (d1 > -15 && d1 < 15) { a = 0; d = d1; } else if (d2 > -15 && d2 < 15) { a = 1; d = d2; }
    if (a >= 0) {
      const A = profs[a], B = profs[a + 1], t = smooth((d + 15) / 30);
      PR.low = A.low + (B.low - A.low) * t; PR.high = A.high + (B.high - A.high) * t; PR.spacing = A.spacing + (B.spacing - A.spacing) * t;
    }
    return PR;
  }
  const waveK = 2 * Math.PI / T.waveLength, waveW = 2 * Math.PI / T.wavePeriod;
  function pace(lane, s) {
    prof(s);
    const ph = waveW * state.clock + waveK * s + wavePhase[lane];
    return (PR.low + (PR.high - PR.low) * 0.5 * (1 + Math.sin(ph))) / 3.6 * LANE_MUL[lane];
  }
  const gateClear = (s, pad) => Math.abs(s - g1) >= pad && Math.abs(s - g2) >= pad;
  const actorOk = (s) => s >= info.startS + 60 && s <= info.doorS - 45 && gateClear(s, 15);

  // ------------------------------------------------------------ fairness helpers
  function needDist(closing) {
    return Math.max(T.tellMinDist, T.tellTimeGap * Math.max(0, closing)) * (state.rain.wet ? T.rainTellMul : 1);
  }
  const playerPast = (m) => bike.s - HB > m.s + m.len / 2 + 1;
  const playerAlong = (m) => Math.abs(bike.s - m.s) < (m.len + BIKE.len) / 2 + 1;
  // rule 1: a tell may start only when the bike is far enough short of the actor (or already past it)
  function tellAllowed(m) {
    if (!playerOn) return true;
    if (playerPast(m)) return true;
    const dist = (m.s - m.len / 2) - (bike.s + HB);
    return dist >= needDist(bike.v - m.v);
  }
  // A queue must be able to dissolve in front of a bike that has stopped in it, or both would wait for
  // ever: with the bike standing or at walking pace behind it, a waiting vehicle may signal and go.
  function calm(m) {
    return playerOn && bike.v < 1.2 && (m.s - m.len / 2) - (bike.s + HB) >= -0.02;
  }
  // a bike standing wholly behind it cannot be swung into: the vehicle only moves forward and across
  function standsBehind(m) {
    return bike.v < 0.3 && (m.s - m.len / 2) - (bike.s + HB) >= -0.02;
  }
  // a bike standing in the gutter beside a queue: a car that pulls out to the right only moves away from it
  function standsLeft(m) {
    return playerOn && bike.v < 1.2 && bx1 <= m.x - m.wid / 2;
  }
  function recordTell(kind, m, side) {
    const dist = (m.s - m.len / 2) - (bike.s + HB);
    const rec = { kind, id: m.id, t: state.clock, dist, need: needDist(bike.v - m.v), calm: calm(m), behind: !playerPast(m), away: side > 0, tMove: -1, ovl: false, wet: state.rain.wet };
    dbg.tells.push(rec);
    if (playerOn && dist > -8 && dist < K.eventRange + 10) emit('tell', { kind, id: m.id, side, dist: m.s - bike.s, dx: m.x - bike.x });
    return rec;
  }
  function markMove(rec, m) {
    if (rec) { rec.tMove = state.clock; rec.ovl = playerOn && playerAlong(m) && !standsBehind(m) && !(rec.away && standsLeft(m)); }
    dbg.moves++;
    if (playerOn && playerAlong(m) && !(m.wid && standsBehind(m)) && !(rec && rec.away && m.wid && standsLeft(m))) dbg.movesAlongside++;
  }
  // one hard event at a time (orders 1 and 2)
  function hardBusy(self) {
    for (let i = 0; i < cars.length; i++) {
      const m = cars[i], q = m._;
      if (m === self || !q.role) continue;
      if (q.role === 'taxi' && (q.rs === 'ajar' || q.rs === 'opening' || q.rs === 'open')) return true;
      if (q.role === 'bus' && (q.rs === 'ind' || q.rs === 'pull')) return true;
    }
    return false;
  }

  // ------------------------------------------------------------ spawn and remove
  function newInternal(moto) {
    return {
      moto, off: 0, role: null, rs: '', rt: 0, wait: 0, site: null,
      lcPhase: 0, lcDir: 0, lcTo: 0, lcT: 0, lcReason: '', rec: null, blocker: null,
      mv: false, p: 0, fromX: 0, toX: 0, t0: 0, t1: 0,
      x0: 0, x1: 0, c0: 0, c1: 0,
      acc: 0, stuckT: 0, boxT: 0, nudgeV: 0, hold: -1, cool: 0, leavers: 0, leaver: null, armed: false, doorV: 0,
      seam: 0, cruise: 0, blockT: 0,
      ps: false, px: false, nearMin: 1e9, touched: false, scd: 0, bcd: 0, inLine: -9,
    };
  }
  // offsets keep the gutter at least 1.4 m and the seam between lanes 1 and 2 at least 1.2 m wide, so an
  // open corridor remains even while a bus or a blinker crosses the other gaps
  function fitOffset(w, lane, off) {
    let lo = LANE_OFF[lane][0], hi = LANE_OFF[lane][1];
    if (lane === 0) { lo = Math.max(lo, K.gutterMinX + w / 2 - laneX[0]); if (w > 2) hi = 0.2; }
    else if (lane === 1) hi = Math.min(hi, 1.045 - w / 2);
    else { lo = Math.max(lo, 2.25 + w / 2 - laneX[2]); if (w > 2) hi = 0.25; }
    return clamp(off, lo, Math.max(lo, hi));
  }
  function laneOffset(type, lane) {
    return fitOffset(VEHICLES[type].wid, lane, rng.range(LANE_OFF[lane][0], LANE_OFF[lane][1]));
  }
  function spawnCar(type, lane, s, v) {
    const spec = VEHICLES[type];
    const off = laneOffset(type, lane);
    const m = {
      id: nextId++, type, s, x: laneX[lane] + off, v, vx: 0, yaw: 0,
      len: spec.len, wid: spec.wid, hgt: spec.hgt, lane, mode: 'drive', brake: 0,
      indL: false, indR: false, hazard: false, reverse: false, cabin: false, doorSide: 0, doorOpen: 0,
      paletteSeed: rng.uint(),
    };
    const q = newInternal(false);
    q.off = off;
    Object.defineProperty(m, '_', { value: q, enumerable: false });
    cars.push(m); all.push(m);
    return m;
  }
  function spawnMoto(seam, s, x, v) {
    const m = {
      id: nextId++, s, x, v, vx: 0, yaw: 0, lean: 0, len: 1.95, wid: 0.72, hgt: 1.65,
      brake: 0, indL: false, indR: false, headTurn: 0, mode: 'filter', paletteSeed: rng.uint(),
    };
    const q = newInternal(true);
    q.seam = seam; q.cruise = rng.range(K.motoSpeed[0], K.motoSpeed[1]);
    Object.defineProperty(m, '_', { value: q, enumerable: false });
    motos.push(m); all.push(m);
    return m;
  }
  function removeFrom(arr, m) { const i = arr.indexOf(m); if (i >= 0) { arr[i] = arr[arr.length - 1]; arr.pop(); } }
  function remove(m) {
    const q = m._;
    if ((q.role === 'taxi' || q.role === 'park') && q.site) { q.site.prop.vehicleId = -1; q.site.state = 2; }
    if (q.blocker && q.blocker._.leaver === m) q.blocker._.leaver = null;
    removeFrom(q.moto ? motos : cars, m);
    const i = all.indexOf(m); if (i >= 0) all.splice(i, 1);
    q.dead = true;
  }
  function drawGap(lane) { nextRand[lane] = rng.range(0.55, 1.45); nextType[lane] = rng.weighted(LANE_MIX[lane]); }

  function laneFree(lane, s0, s1) {
    const c0 = laneX[lane] - 1.3, c1 = laneX[lane] + 1.3;
    for (let i = 0; i < cars.length; i++) {
      const o = cars[i];
      if (o.s + o.len / 2 > s0 && o.s - o.len / 2 < s1 && o.x + o.wid / 2 > c0 && o.x - o.wid / 2 < c1) return false;
    }
    return true;
  }
  function placeTaxi(site) {
    const p = site.prop;
    const m = spawnCar('taxi', 0, p.s, 0);
    const q = m._;
    m.x = FINISH.taxiX; q.off = clamp(q.off, -0.2, 0.3);
    m.mode = 'stopped'; m.hazard = true; m.doorSide = 1; m.brake = 1;
    q.role = 'taxi'; q.rs = 'stand'; q.site = site;
    site.state = 1; p.vehicleId = m.id;
    return m;
  }
  // something that stands at the kerb for good: hazards on, half in the gutter; lane 0 drifts past it
  function placePark(site) {
    const p = site.prop;
    const m = spawnCar(p.type, 0, p.s, 0);
    const q = m._;
    m.x = p.x; m.mode = 'stopped'; m.hazard = true;
    q.role = 'park'; q.rs = 'spent'; q.site = site;
    site.state = 1; p.vehicleId = m.id;
    return m;
  }
  const parkIn = (s0, s1) => { for (let i = 0; i < parkSites.length; i++) { const t = parkSites[i]; if (t.state < 2 && t.prop.s > s0 && t.prop.s < s1) return true; } return false; };
  const taxiZone = (s) => { for (let i = 0; i < taxiSites.length; i++) { const t = taxiSites[i]; if (t.state < 2 && s > t.prop.s - 14 && s < t.prop.s + 9) return true; } return false; };
  function busDue(s) {
    for (let i = 0; i < shelters.length; i++) {
      const sh = shelters[i];
      if (!sh.busSpawned && s >= sh.prop.s - 80) { if (s <= sh.prop.s - 48) return sh; sh.busSpawned = true; }
    }
    return null;
  }
  function makeBus(m, sh) {
    const q = m._;
    q.role = 'bus'; q.rs = 'app'; q.site = sh; sh.busSpawned = true;
    q.off = Math.max(q.off, 0.15); m.x = laneX[0] + q.off;
  }

  function fill() {
    const rear = bike.s - T.windowBehind - 10, far = bike.s + T.windowAhead;
    for (let i = 0; i < taxiSites.length; i++) if (taxiSites[i].prop.s < far - 2 && cars.length < T.maxVehicles) placeTaxi(taxiSites[i]);
    for (let i = 0; i < parkSites.length; i++) if (parkSites[i].prop.s < far + 25 && cars.length < T.maxVehicles) placePark(parkSites[i]);
    for (let lane = 0; lane < 3; lane++) {
      drawGap(lane);
      let s = rear + rng.range(0, 10), prevLen = 0;
      while (s < far && cars.length < T.maxVehicles) {
        let type = nextType[lane];
        const sh = lane === 0 ? busDue(s) : null;
        if (sh) type = 'bus';
        const len = VEHICLES[type].len;
        if (lane === 0 && (taxiZone(s) || taxiZone(s - len / 2) || taxiZone(s + len / 2))) { s += 4; continue; }
        if (lane === 0 && parkIn(s - len / 2 - 4, s + len / 2 + 4)) { s += 3; continue; }
        const m = spawnCar(type, lane, s, pace(lane, s));
        if (sh) makeBus(m, sh);
        drawGap(lane);
        prevLen = len;
        prof(s);
        s += Math.max(PR.spacing * nextRand[lane], (prevLen + VEHICLES[nextType[lane]].len) / 2 + 3);
      }
      rearRand[lane] = rng.range(0.55, 1.45);
    }
    const n = motoTarget[0];
    for (let i = 0, tries = 0; i < n && tries < 40; tries++) {
      const seam = rng.weighted(SEAM_MIX);
      const s = info.startS + rng.range(50, 230);
      if (trySpawnMoto(seam, s)) i++;
    }
    sortAll();
  }
  function trySpawnMoto(seam, s) {
    if (motos.length >= T.maxAiBikes) return false;
    let L = ROAD.kerbL + 0.1, R = ROAD.kerbR - 0.1;
    const sx = ROAD.seams[seam];
    for (let i = 0; i < all.length; i++) {
      const o = all[i];
      if (o.s + o.len / 2 < s - 9 || o.s - o.len / 2 > s + 9) continue;
      if (o._.moto) { if (Math.abs(o.x - sx) < 1.2) return false; continue; }
      const a = o.x - o.wid / 2, b = o.x + o.wid / 2;
      if (o.x < sx) { if (b > L) L = b; } else if (a < R) R = a;
    }
    if (R - L < 1.15) return false;
    const x = clamp(sx, L + 0.56, R - 0.56);
    if (playerOn && Math.abs(bike.s - s) < 12 && Math.abs(bike.x - x) < 1.2) return false;
    const m = spawnMoto(seam, s, x, 0);
    m.v = m._.cruise;
    return true;
  }

  function maintain() {
    const rearEdge = bike.s - T.windowBehind, farEdge = bike.s + T.windowAhead;
    for (let i = cars.length - 1; i >= 0; i--) {
      const m = cars[i];
      if (m.s + m.len / 2 < rearEdge - 14 || m.s > farEdge + 30) remove(m);
    }
    for (let i = motos.length - 1; i >= 0; i--) {
      const m = motos[i];
      if (m.s < rearEdge - 8 || m.s > farEdge + 30) remove(m);
    }
    // taxis come into the window standing
    for (let i = 0; i < taxiSites.length; i++) {
      const t = taxiSites[i];
      if (t.state !== 0) continue;
      const ps = t.prop.s;
      if (ps > farEdge - 6) continue;
      if (ps < bike.s + 130) { t.state = 2; continue; }               // too late to appear fairly: no taxi this time
      if (cars.length < T.maxVehicles && laneFree(0, ps - 13, ps + 8)) placeTaxi(t);
    }
    for (let i = 0; i < parkSites.length; i++) {
      const t = parkSites[i];
      if (t.state !== 0) continue;
      const ps = t.prop.s;
      if (ps > farEdge + 25) continue;                                // stands there before anything is spawned behind it
      if (ps < bike.s + 130) { t.state = 2; continue; }
      if (cars.length < T.maxVehicles && laneFree(0, ps - 9, ps + 5)) placePark(t);
    }
    // lane heads and tails
    for (let lane = 0; lane < 3; lane++) {
      let head = null, tail = null;
      for (let i = 0; i < cars.length; i++) {
        const m = cars[i];
        if (m.lane !== lane || m._.role === 'park') continue;
        if (!head || m.s > head.s) head = m;
        if (!tail || m.s < tail.s) tail = m;
      }
      if (cars.length < T.maxVehicles) {
        // far edge
        let type = nextType[lane];
        const sh = lane === 0 ? busDue(farEdge) : null;
        if (sh) type = 'bus';
        const len = VEHICLES[type].len;
        prof(farEdge);
        const gap = head ? Math.max(PR.spacing * nextRand[lane], (head.len + len) / 2 + 3) : 0;
        if ((!head || farEdge - head.s >= gap) && !(lane === 0 && (taxiZone(farEdge - len / 2) || taxiZone(farEdge + len / 2))) &&
          laneFree(lane, farEdge - len / 2 - 1, farEdge + len / 2 + 1)) {
          let v = pace(lane, farEdge);
          if (head) v = Math.min(v, Math.sqrt(head.v * head.v + 5 * Math.max(0, farEdge - head.s - (head.len + len) / 2 - 2)));
          const m = spawnCar(type, lane, farEdge, v);
          if (sh) makeBus(m, sh);
          drawGap(lane);
        }
      }
      if (cars.length < T.maxVehicles && playerOn) {
        // from behind, only when the lane runs faster than the player
        const type = nextType[lane] === 'bus' ? 'hatch' : nextType[lane];
        const len = VEHICLES[type].len;
        const s = rearEdge - len / 2 - 1;
        const v = pace(lane, s);
        prof(s);
        const gap = tail ? Math.max(PR.spacing * rearRand[lane], (tail.len + len) / 2 + 3 + v) : 0;
        if (v > bike.v + 0.5 && (!tail || tail.s - s >= gap) && laneFree(lane, s - len / 2 - 1, s + len / 2 + 2)) {
          spawnCar(type, lane, s, tail ? Math.min(v, tail.v + 1) : v);
          rearRand[lane] = rng.range(0.55, 1.45);
          drawGap(lane);
        }
      }
    }
    // AI bikes
    motoCd -= DT * 8;
    const target = motoTarget[state.district.index];
    if (motos.length < target && motoCd <= 0) {
      const seam = rng.weighted(SEAM_MIX);
      const behind = playerOn && bike.v < 4 && rng.chance(0.5);
      const ok = trySpawnMoto(seam, behind ? rearEdge - 5 : farEdge - 2);
      motoCd = ok ? 2.5 : 0.4;
    }
    if (eventsOn) director();
  }

  function sortAll() {
    for (let i = 1; i < all.length; i++) {
      const m = all[i], s = m.s;
      let j = i - 1;
      while (j >= 0 && all[j].s < s) { all[j + 1] = all[j]; j--; }
      all[j + 1] = m;
    }
  }

  // ------------------------------------------------------------ leader search
  let ldGap = 0, ld = null;
  let bx0 = 0, bx1 = 0, bRear = 0, bFront = 0;
  function findLeader(i, m, q, mrgCar, mrgMoto, mrgPlayer) {
    let best = 1e9, bo = null;
    const pL = q.c0, pR = q.c1, hl = m.len / 2;
    const court = !q.moto && q.lcPhase === 0;
    for (let j = i - 1; j >= 0; j--) {
      const o = all[j], d = o.s - m.s;
      if (d - 6.5 - hl > (best < K.range ? best : K.range)) break;
      const oq = o._;
      const mrg = (q.moto || oq.moto) ? mrgMoto : mrgCar;
      if (oq.c1 <= pL - mrg || oq.c0 >= pR + mrg) {
        // courtesy: let a signalling car ahead into my lane
        if (!(court && oq.lcPhase === 1 && oq.lcTo === m.lane && !oq.moto && d - (o.len / 2 + hl) > 1.5)) continue;
      }
      const gap = d - (o.len / 2 + hl);
      if (gap < -0.6) continue;
      // a parked vehicle is no leader for a car that is clear of it, or still has room to drift clear
      if (oq.role === 'park' && !q.moto && (pL > oq.c1 + 0.06 || gap > 7 + m.v)) continue;
      if (gap < best) { best = gap; bo = o; }
    }
    if (playerOn && bx1 > pL - mrgPlayer && bx0 < pR + mrgPlayer) {
      const gap = bRear - (m.s + hl);
      if (gap > -0.6 && gap < best) { best = gap; bo = PLAYER; }
    }
    ldGap = best; ld = bo;
  }

  // longitudinal law shared by cars and AI bikes
  function follow(m, q, vDes, minGap) {
    let vT = vDes;
    const b = 2.5, tau = T.gapTime;
    let vL = 0;
    if (ld) {
      vL = ld === PLAYER ? bike.v : ld.v;
      const g = ldGap - minGap;
      const vSafe = g > 0 ? -b * tau + Math.sqrt(b * b * tau * tau + vL * vL + 2 * b * g) : Math.max(0, vL + g * 1.5);
      if (vSafe < vT) vT = vSafe;
    }
    let a = (vT - m.v) / 0.6;
    if (a > T.aiAccel) a = T.aiAccel; else if (a < -T.aiBrake) a = -T.aiBrake;
    if (ld && m.v > vL) {
      const room = Math.max(0.05, ldGap - 0.6);
      const need = (m.v * m.v - vL * vL) / (2 * room);
      if (need > T.aiBrake * 0.9 && -need < a) a = Math.max(-12, -need);
    }
    let v = m.v + a * DT;
    if (v < 0) v = 0;
    q.acc = (v - m.v) / DT;
    m.v = v;
    m.s += v * DT;
    // never drive into the leader
    if (ld) {
      const lim = ld === PLAYER ? bRear - 0.3 - m.len / 2 : ld.s - ld.len / 2 - 0.15 - m.len / 2;
      if (m.s > lim && ldGap > -0.3) {
        m.s = Math.max(lim, m.s - v * DT - 0.02);
        if (m.v > vL) m.v = vL;
        if (ld === PLAYER) dbg.playerClamps++;
      }
    }
    // lit when slowing or standing, and also while crawling: a slow car always shows it
    const bt = (q.acc < -0.8 || m.v < 0.83 || (m.v < 3 && q.acc < 0.5)) ? 1 : 0;
    m.brake += (bt - m.brake) * 0.12;
    if (m.brake < 0.004) m.brake = 0; else if (m.brake > 0.996) m.brake = 1;
  }

  // ------------------------------------------------------------ lane changes (cars)
  function targetExtent(m, q, toX) { q.t0 = toX - m.wid / 2; q.t1 = toX + m.wid / 2; }
  // is something standing at the kerb just ahead of s (or beside it)? nobody changes into lane 0 there
  function kerbBlocked(s) {
    for (let i = 0; i < cars.length; i++) {
      const o = cars[i], oq = o._;
      if ((oq.role === 'taxi' || (oq.role === 'bus' && oq.rs !== 'app')) && o.s - s > -14 && o.s - s < 60) return true;
    }
    return false;
  }
  function startBlinker(m, dir, reason, blocker) {
    const q = m._;
    q.lcPhase = 1; q.lcDir = dir; q.lcTo = m.lane + dir; q.lcT = 0; q.wait = 0; q.lcReason = reason;
    q.blocker = blocker || null;
    m.mode = 'blinker'; m.indL = dir < 0; m.indR = dir > 0;
    q.rec = recordTell('blinker', m, dir);
  }
  function cancelLc(m) {
    const q = m._;
    q.lcPhase = 0; q.mv = false; m.mode = 'drive'; m.indL = false; m.indR = false; q.cool = 2.0; q.rec = null;
    if (q.blocker && q.blocker._.leaver === m) q.blocker._.leaver = null;
    q.blocker = null;
  }
  // may this vehicle start moving sideways now? zone = lateral strip it will sweep, beyond its own body
  function sideClear(m, q, z0, z1, dir) {
    if (playerOn) {
      if (playerAlong(m) && !standsBehind(m) && !(dir > 0 && standsLeft(m))) return false;      // rule 2
      if (bx1 > z0 - 0.5 && bx0 < z1 + 0.5) {
        const ahead = bRear - (m.s + m.len / 2);
        if (ahead > -1 && ahead < 6 + m.v * 1.5) return false;                    // would cut across a bike just ahead
        const behind = (m.s - m.len / 2) - bFront;
        if (behind > -1 && behind < (standsBehind(m) ? -1 : bike.v < 0.3 ? 0.4 : 2) + Math.max(0, bike.v - m.v) * 0.6) return false;   // bike about to arrive alongside
      }
    }
    const rear = m.s - m.len / 2, front = m.s + m.len / 2;
    for (let i = 0; i < all.length; i++) {
      const o = all[i];
      if (o === m) continue;
      const oq = o._;
      if (oq.moto) {
        if (oq.c1 <= z0 - 0.15 || oq.c0 >= z1 + 0.15) continue;
        if (o.s + 0.98 > rear - 3 - Math.max(0, o.v - m.v) * 2.2 && o.s - 0.98 < front + 2.5) return false;
      } else {
        if (oq.c1 <= z0 - 0.2 || oq.c0 >= z1 + 0.2) continue;
        if (o.s >= m.s) { if ((o.s - o.len / 2) - front < 1.5 + Math.max(0, m.v - o.v) * 1.5) return false; }
        else if (rear - (o.s + o.len / 2) < (o.v < 0.3 ? (q.pressed ? -0.1 : 0.6) : 2) + 0.8 * o.v + Math.max(0, o.v - m.v) * 2) return false;
      }
    }
    return true;
  }
  // Near a parked vehicle the gutter is shut and lane 0 leans over: the seam between lanes 1 and 2 has to stay open.
  const parkSpan = (m, to) => (m.lane !== 0 || to === 0) && parkIn(m.s - 12, m.s + 14 + m.v * 2.6);
  // Drift sideways inside lane 0 to pass a parked vehicle, and back again.
  function nudge(m, q) {
    let want = laneX[0] + q.off;
    for (let i = 0; i < parkSites.length; i++) {
      const p = parkSites[i];
      if (p.state !== 1) continue;
      const d = p.prop.s - m.s, half = (VEHICLES[p.prop.type].len + m.len) / 2;
      if (d < -half - 0.5 || d > K.parkLook + half) continue;
      const need = p.prop.x + VEHICLES[p.prop.type].wid / 2 + K.parkClear + m.wid / 2;
      if (need > want) want = need;
    }
    const dx = want - m.x;
    let vT = 0;
    if (Math.abs(dx) > 0.01) {
      vT = clamp(dx * 1.4, -0.4, 0.4) * Math.min(1, (m.v + 0.5) / 2.5);
      // never into anyone who is beside it
      const z0 = dx > 0 ? q.x1 : want - m.wid / 2, z1 = dx > 0 ? want + m.wid / 2 : q.x0;
      if (playerOn && playerAlong(m) && bx1 > z0 - 0.3 && bx0 < z1 + 0.3) vT = 0;
      else {
        for (let i = 0; i < all.length; i++) {
          const o = all[i];
          if (o === m || Math.abs(o.s - m.s) > (o.len + m.len) / 2 + (o._.moto ? 0.8 : 0)) continue;
          if (o._.c1 > z0 - 0.02 && o._.c0 < z1 + 0.12) { vT = 0; break; }
        }
      }
    } else if (q.nudgeV === 0) { m.vx = 0; return; }
    q.nudgeV += clamp(vT - q.nudgeV, -1.2 * DT, 1.2 * DT);
    if (vT === 0 && Math.abs(dx) > 0.01) q.nudgeV = 0;
    if (vT === 0 && Math.abs(q.nudgeV) < 0.01) q.nudgeV = 0;
    m.vx = q.nudgeV; m.x += q.nudgeV * DT;
  }
  function stepLaneChange(m, q) {
    if (q.lcPhase === 1) {
      q.lcT += DT;
      if (q.lcT >= T.tellMinTime) {
        const toX = laneX[q.lcTo] + fitOffset(m.wid, q.lcTo, q.off);
        const z0 = q.lcDir > 0 ? q.x1 : toX - m.wid / 2, z1 = q.lcDir > 0 ? toX + m.wid / 2 : q.x0;
        if (!parkSpan(m, q.lcTo) && sideClear(m, q, z0, z1, q.lcDir)) {
          q.lcPhase = 2; q.nudgeV = 0; q.mv = true; q.p = 0; q.fromX = m.x; q.toX = toX; targetExtent(m, q, toX);
          q.off = toX - laneX[q.lcTo];
          m.mode = 'changing'; m.lane = q.lcTo;
          markMove(q.rec, m);
        } else {
          q.wait += DT;
          if (q.wait > K.cancelWait) cancelLc(m);
        }
      }
    } else if (q.lcPhase === 2) {
      const rate = clamp(0.4 + m.v / 4, 0.4, 1) / K.laneChangeTime;
      q.p += rate * DT;
      if (q.p >= 1) {
        m.x = q.toX; m.vx = 0; q.mv = false; q.lcPhase = 0; m.mode = 'drive'; m.indL = false; m.indR = false; q.cool = 4.0; q.rec = null;
        if (q.blocker && q.blocker._.leaver === m) q.blocker._.leaver = null;
        q.blocker = null;
      } else {
        const nx = q.fromX + (q.toX - q.fromX) * smooth(q.p);
        m.vx = (nx - m.x) / DT; m.x = nx;
      }
    }
  }

  // ------------------------------------------------------------ taxi and its door
  function playerBesideDoor(m) {
    return bike.s + HB + 1 > m.s - 1.0 && bike.s - HB - 1 < m.s - 0.1 && bike.x > m.x && bike.x - HW < m.x + m.wid / 2 + DOOR.reach + 0.2;
  }
  // The bike stands behind m and something else that is standing shuts the way out beside it.
  function boxedBehind(m, q) {
    if (!playerOn || state.phase !== 'riding' || bike.v > 0.5) return false;
    const tail = m.s - m.len / 2, gap = tail - bFront;
    if (gap < -0.1 || gap > 6 || bx0 > q.x1 || bx1 < q.x0) return false;
    const z0 = bx1 - 0.05, z1 = q.x1 + 2 * HW + 0.15;
    for (let i = 0; i < all.length; i++) {
      const o = all[i];
      if (o === m || o.v > 0.3) continue;
      if (o.s + o.len / 2 < bRear || o.s - o.len / 2 > tail || o._.x1 < z0 || o._.x0 > z1) continue;
      return true;
    }
    return false;
  }
  function stepTaxi(m, q) {
    q.doorV = 0;
    const rs = q.rs;
    if (rs === 'stand') {
      if (playerOn && eventsOn && state.phase === 'riding') {
        const dist = (m.s - 1.0) - (bike.s + HB);
        const need = needDist(bike.v);
        if (!q.armed) { if (dist > need + 0.5) q.armed = true; }
        else if (dist <= need) {
          if (dist < need - 1.0 || dist > K.eventRange || (!order.overlap && hardBusy(m))) q.rs = 'spent';
          else {
            q.rs = 'ajar'; q.rt = 0; q.wait = 0; m.cabin = true; m.doorOpen = DOOR.ajar;
            q.rec = recordTell('door', m, 1);
            q.rec.dist = dist; q.rec.need = need;
          }
        }
      }
    } else if (rs === 'ajar') {
      q.rt += DT;
      if (q.rt >= T.tellMinTime) {
        if (playerBesideDoor(m)) { q.wait += DT; if (q.wait > K.cancelWait) { q.rs = 'closing'; q.rt = 0; } }
        else { q.rs = 'opening'; markMove(q.rec, { s: m.s - 0.55, len: 0.9 }); }
      }
    } else if (rs === 'opening') {
      const r = (1 - DOOR.ajar) / K.doorOpenTime;
      m.doorOpen += r * DT; q.doorV = r * DOOR.reach;
      if (m.doorOpen >= 1) { m.doorOpen = 1; q.rs = 'open'; q.rt = 0; }
    } else if (rs === 'open') {
      q.rt += DT;
      if (q.rt >= K.doorHold) { q.rs = 'closing'; q.rt = 0; }
    } else if (rs === 'closing') {
      m.doorOpen -= DT / K.doorCloseTime; q.doorV = -DOOR.reach / K.doorCloseTime;
      if (m.doorOpen <= 0) { m.doorOpen = 0; m.cabin = false; q.rs = 'spent'; q.rec = null; }
    }
    // It stays until the bike has gone by: waiting behind it does not move it. The one exception is a bike that
    // cannot get out, shut in by standing traffic: then it drives off, or both would wait for ever.
    if (boxedBehind(m, q)) q.boxT += DT; else if (q.boxT > 0) q.boxT = Math.max(0, q.boxT - 0.5 * DT);
    if ((q.rs === 'stand' || q.rs === 'spent') && playerOn && ((q.role === 'taxi' && bike.s > m.s + K.taxiLeaveAfter) || q.boxT > K.boxedWait)) {
      q.rs = 'signal'; q.rt = 0; m.hazard = false; m.indR = true;
      q.rec = recordTell('blinker', m, 1);
    }
    if (q.rs === 'signal') {
      q.rt += DT;
      if (q.rt >= K.taxiSignal) {
        const toX = laneX[0] + Math.max(q.off, K.gutterMinX + m.wid / 2 - laneX[0]);
        q.pressed = q.rt > 4;                         // signalling for long: standing traffic close behind is no reason to wait
        if (sideClear(m, q, q.x1, toX + m.wid / 2, 1)) {
          q.rs = 'leave'; q.mv = true; q.p = 0; q.fromX = m.x; q.toX = toX; targetExtent(m, q, toX);
          q.off = toX - laneX[0]; m.mode = 'pullOut';
          markMove(q.rec, m);
        }
      }
    }
  }

  // ------------------------------------------------------------ bus
  function busSideClear(m, q, toX) {
    const z0 = Math.min(q.x0, toX - m.wid / 2), z1 = Math.max(q.x1, toX + m.wid / 2);
    const left = toX < m.x;
    return sideClear(m, q, left ? z0 : q.x1, left ? q.x0 : z1, left ? -1 : 1);
  }
  function busDesired(m, q, vDes) {
    const sh = q.site.prop;
    const stopS = sh.s + 1.0;
    const rs = q.rs;
    if (rs === 'app') {
      const r = (sh.s - K.busIndicateDist) - m.s;
      const gap = m.s - bike.s;
      if (r > 0) {
        if (playerOn && gap > 85) vDes = Math.min(vDes, Math.max(1.0, bike.v * r / (gap - 85 + r)));
        else if (!playerOn) vDes = Math.min(vDes, 1.0);
      } else if (m.s > stopS - 18 || (playerOn && !playerPast(m) && gap > K.eventRange + 10)) {
        q.role = null; q.rs = '';                                           // no stop this time
      } else if (playerOn && tellAllowed(m) && (order.overlap || !hardBusy(m))) {
        q.rs = 'ind'; q.rt = 0; q.wait = 0; m.indL = true; m.mode = 'blinker';
        q.rec = recordTell('bus', m, -1);
      }
      return vDes;
    }
    if (rs === 'ind' || rs === 'pull') {
      const d = stopS - m.s;
      vDes = Math.min(vDes, 6.5, d > 0 ? Math.sqrt(2 * 1.0 * d) + 0.15 : 0);
      if (rs === 'ind') {
        q.rt += DT;
        if (d <= K.busPullDist && q.rt >= T.tellMinTime) {
          if (busSideClear(m, q, FINISH.busStopX)) {
            q.rs = 'pull'; q.mv = true; q.p = 0; q.fromX = m.x; q.toX = FINISH.busStopX; targetExtent(m, q, q.toX); m.mode = 'pullIn';
            markMove(q.rec, m);
          } else {
            q.wait += DT;
            if (q.wait > K.cancelWait) { q.role = null; q.rs = ''; q.rec = null; m.indL = false; m.mode = 'drive'; }
          }
        }
      } else {
        q.p += DT / K.busPullTime * clamp(0.5 + m.v / 3, 0.5, 1);
        if (q.p >= 1) {
          m.x = q.toX; m.vx = 0; q.mv = false;
          if (m.v < 0.05 || d <= 0.3) {
            q.rs = 'dwell'; q.rt = 0; q.leavers = 2; m.mode = 'stopped'; m.hazard = true; m.indL = false; q.rec = null;
            sh.visits++;
          }
        } else {
          const nx = q.fromX + (q.toX - q.fromX) * smooth(q.p);
          m.vx = (nx - m.x) / DT; m.x = nx;
        }
      }
      return vDes;
    }
    if (rs === 'dwell') {
      q.rt += DT;
      if (q.rt >= K.busDwell && (tellAllowed(m) || calm(m))) {
        q.rs = 'sig'; q.rt = 0; m.hazard = false; m.indR = true;
        q.rec = recordTell('busOut', m, 1);
      }
      return 0;
    }
    if (rs === 'sig') {
      q.rt += DT;
      if (q.rt >= K.busSignalOut) {
        const toX = laneX[0] + q.off;
        if (busSideClear(m, q, toX)) {
          q.rs = 'out'; q.mv = true; q.p = 0; q.fromX = m.x; q.toX = toX; targetExtent(m, q, toX); m.mode = 'pullOut';
          markMove(q.rec, m);
        }
      }
      return q.rs === 'out' ? vDes : 0;
    }
    return vDes;   // 'out' is advanced in stepCar
  }

  // a lane-0 driver who sees something standing at the kerb ahead moves over while still rolling
  function mergeEarly(m, q) {
    let hit = null;
    for (let i = 0; i < cars.length; i++) {
      const o = cars[i], oq = o._;
      if (!((oq.role === 'taxi' && oq.rs !== 'leave' && oq.rs !== 'signal') || (oq.role === 'bus' && oq.rs === 'dwell'))) continue;
      const d = o.s - m.s;
      if (d > 12 && d < K.mergeLook) { hit = o; break; }
    }
    if (!hit || !tellAllowed(m)) return;
    if (playerOn && m.s < info.startS + 60) return;
    const z0 = q.x1, z1 = laneX[1] + m.wid / 2 + 0.2;
    if (sideClear(m, q, z0, z1, 1)) startBlinker(m, 1, 'early', null);
  }

  // ------------------------------------------------------------ one car
  function stepCar(i, m) {
    const q = m._;
    if (q.cool > 0) q.cool -= DT;
    if ((q.role === 'taxi' || q.role === 'park') && q.rs !== 'leave') {
      stepTaxi(m, q);
      if (q.rs !== 'leave') { m.v = 0; m.vx = 0; q.acc = 0; m.brake = q.role === 'taxi' ? 1 : 0; return; }
    }
    let vDes = pace(m.lane, m.s);
    if (q.hold > state.clock) vDes = 0;
    if (q.role === 'bus') vDes = busDesired(m, q, vDes);
    findLeader(i, m, q, 0.2, 0.05, letIn > K.letInAfter && m.lane === 0 ? 0.75 : 0.15);
    let minGap = T.gapBase;
    if (ld === PLAYER) minGap = 3.0;
    else if (ld) {
      const lq = ld._;
      if (lq.moto) minGap = 1.5;
      else if (lq.role === 'park') minGap = 2.5;
      else if (q.lcPhase === 2) minGap = 1.2;
      else if ((lq.role === 'taxi' && lq.rs !== 'leave') || (lq.role === 'bus' && (lq.rs === 'dwell' || lq.rs === 'sig'))) minGap = K.kerbStopGap;
      else if (q.lcPhase) minGap = 1.2;
    }
    follow(m, q, vDes, minGap);

    // lateral state machines
    if (q.lcPhase) stepLaneChange(m, q);
    else if (q.role === 'taxi' || q.role === 'park' || (q.role === 'bus' && q.rs === 'out')) {
      // pulling out of the kerb
      const rate = clamp(0.4 + m.v / 3, 0.4, 1) / (q.role === 'bus' ? K.busOutTime : K.laneChangeTime);
      q.p += rate * DT;
      if (q.p >= 1) {
        m.x = q.toX; m.vx = 0; q.mv = false; m.mode = 'drive'; m.indR = false; q.rec = null;
        if (q.role === 'taxi') m.doorSide = 0;
        if (q.site && q.role !== 'bus') { q.site.prop.vehicleId = -1; q.site.state = 2; q.site = null; }
        q.role = null; q.rs = '';
      } else {
        const nx = q.fromX + (q.toX - q.fromX) * smooth(q.p);
        m.vx = (nx - m.x) / DT; m.x = nx;
      }
    } else if (!q.role && q.cool <= 0 && m.v < 0.4 && ld && ldGap < 10) {
      // stuck behind something that is not going to move: signal and pull round it, one at a time
      let blocker = null, dir = 0, wait = 0.8;
      if (ld === PLAYER) { if (bike.v < 0.3) { blocker = PLAYER; wait = 2.5; } }
      else {
        const lq = ld._;
        if (lq.role === 'taxi' && lq.rs !== 'leave' && lq.rs !== 'signal') { if (!lq.leaver || lq.leaver._.dead) blocker = ld; }
        else if (lq.role === 'bus' && lq.rs === 'dwell' && lq.leavers > 0) blocker = ld;
      }
      if (blocker) {
        q.stuckT += DT;
        if (q.stuckT > wait) {
          dir = m.lane < 2 ? 1 : -1;
          if (tellAllowed(m) || calm(m) || (dir > 0 && standsLeft(m))) {
            q.stuckT = 0;
            if (blocker !== PLAYER) {
              if (blocker._.role === 'taxi') blocker._.leaver = m; else blocker._.leavers--;
              startBlinker(m, dir, 'queue', blocker);
            } else startBlinker(m, dir, 'queue', null);
          }
        }
      } else q.stuckT = 0;
    } else {
      q.stuckT = 0;
      if (m.lane === 0 && !q.role && q.cool <= 0 && m.mode === 'drive' && ((state.tick + m.id * 7) & 31) === 0) mergeEarly(m, q);
    }
    if (m.lane === 0 && !q.mv && q.lcPhase !== 2) nudge(m, q);
    m.yaw = Math.atan2(m.vx, m.v > 2 ? m.v : 2);
  }

  // ------------------------------------------------------------ AI bikes
  function seamTargetX(m, q, look) {
    let L = ROAD.kerbL + 0.08, R = ROAD.kerbR - 0.08;
    const sx = ROAD.seams[q.seam];
    const s0 = m.s - 1.4, s1 = m.s + 1.4 + look;
    for (let i = 0; i < cars.length; i++) {
      const o = cars[i];
      if (o.s + o.len / 2 < s0 || o.s - o.len / 2 > s1) continue;
      const oq = o._;
      if (oq.c0 < sx && oq.c1 > sx) continue;            // straddles the seam: it is a leader, not a wall
      if (o.x < sx) { if (oq.c1 > L) L = oq.c1; } else if (oq.c0 < R) R = oq.c0;
    }
    if (playerOn && bFront > s0 && bRear < s1 && !(bx0 < sx && bx1 > sx)) {
      if (bike.x < sx) { if (bx1 > L) L = bx1; } else if (bx0 < R) R = bx0;
    }
    const lo = L + 0.36 + 0.2, hi = R - 0.36 - 0.2;
    if (lo > hi) return (L + R) / 2;
    return clamp(sx, lo, hi);
  }
  function motoSwapClear(m, q, toSeam) {
    const tx = ROAD.seams[toSeam];
    const z0 = Math.min(m.x, tx) - 0.36, z1 = Math.max(m.x, tx) + 0.36;
    if (playerOn) {
      if (playerAlong(m)) return false;
      if (bx1 > z0 - 0.6 && bx0 < z1 + 0.6) {
        const d = bike.s - m.s;
        if (d <= 0 && d > -(12 + Math.max(0, bike.v - m.v) * 1.5) && !standsBehind(m)) return false;      // player within 12 m behind
        if (d > 0 && d < 8 + m.v) return false;
      }
    }
    const rear = m.s - 0.98, front = m.s + 0.98;
    for (let i = 0; i < all.length; i++) {
      const o = all[i];
      if (o === m) continue;
      const oq = o._;
      if (oq.moto) {
        if (Math.abs(o.x - tx) > 1.3 && !(oq.mv && Math.abs(oq.toX - tx) < 1.3)) continue;
        if (o.s + 0.98 > rear - 5 - Math.max(0, o.v - m.v) * 2 && o.s - 0.98 < front + 5 + Math.max(0, m.v - o.v) * 2) return false;
      } else {
        // only what stands in the lane being crossed, not the walls of either seam
        const zz0 = Math.min(m.x, tx), zz1 = Math.max(m.x, tx);
        if (oq.c1 <= zz0 || oq.c0 >= zz1) continue;
        if (o.s + o.len / 2 > rear - 1.5 - Math.max(0, o.v - m.v) * 1.3 && o.s - o.len / 2 < front + 2.0 + Math.max(0, m.v - o.v) * 1.3) return false;
      }
    }
    return true;
  }
  function kerbEnds(s) {
    for (let i = 0; i < cars.length; i++) {
      const r = cars[i]._.role;
      if ((r === 'taxi' || r === 'park') && cars[i].s - s > 10 && cars[i].s - s < 45) return true;
    }
    return false;
  }
  function startSwapTell(m, toSeam) {
    const q = m._;
    const dir = toSeam > q.seam ? 1 : -1;
    q.lcPhase = 1; q.lcDir = dir; q.lcTo = toSeam; q.lcT = 0; q.wait = 0;
    m.mode = 'tell'; m.indL = dir < 0; m.indR = dir > 0;
    q.rec = recordTell('bikeSwap', m, dir);
  }
  function stepMoto(i, m) {
    const q = m._;
    if (q.cool > 0) q.cool -= DT;
    findLeader(i, m, q, 0.08, 0.08, 0.12);
    const minGap = ld === PLAYER ? 2.5 : 1.0;
    follow(m, q, q.cruise, minGap);
    const leader = ld;
    let tgtHead = 0;
    if (q.lcPhase === 2) {
      q.p += DT / K.swapTime;
      if (q.p >= 1) {
        q.lcPhase = 0; q.mv = false; m.mode = 'filter'; m.indL = false; m.indR = false; q.cool = 3.0; q.rec = null; m.vx = 0;
      } else {
        const nx = q.fromX + (q.toX - q.fromX) * smooth(q.p);
        m.vx = (nx - m.x) / DT; m.x = nx;
      }
    } else {
      if (q.lcPhase === 1) {
        tgtHead = q.lcDir;
        q.lcT += DT;
        if (q.lcT >= T.tellMinTime) {
          const inFinish = q.lcTo === 0 && m.s > info.doorS - 45 && m.s < info.doorS + 12;
          if (!inFinish && motoSwapClear(m, q, q.lcTo)) {
            q.lcPhase = 2; q.mv = true; q.p = 0; q.fromX = m.x; q.seam = q.lcTo;
            q.toX = ROAD.seams[q.lcTo]; q.t0 = q.toX - 0.36; q.t1 = q.toX + 0.36;
            m.mode = 'swap';
            markMove(q.rec, m);
          } else {
            q.wait += DT;
            if (q.wait > 3.0) { q.lcPhase = 0; m.mode = 'filter'; m.indL = false; m.indR = false; q.cool = 2.5; q.rec = null; }
          }
        }
      } else if (q.seam === 0 && q.cool <= 0 && ((state.tick + m.id * 5) & 31) === 0 && kerbEnds(m.s) && tellAllowed(m)) {
        startSwapTell(m, 1);                    // the gutter ends ahead: out into the next seam in good time
      } else if (leader && m.v < q.cruise * 0.55 && ldGap < 8) {
        // boxed in: look for another seam
        q.blockT += DT;
        if (q.blockT > 1.5 && q.cool <= 0 && (tellAllowed(m) || calm(m))) {
          q.blockT = 0;
          const to = q.seam === 0 ? 1 : q.seam === 2 ? 1 : (rng.chance(0.5) ? 0 : 2);
          if (!(to === 0 && m.s > info.doorS - 60 && m.s < info.doorS + 12)) startSwapTell(m, to);
          else q.cool = 1.0;
        }
      } else q.blockT = 0;
      // hold the gap centre of the seam
      const tx = seamTargetX(m, q, 3 + m.v * 0.5);
      const dx = tx - m.x;
      const vx = clamp(dx * 4, -1.1, 1.1);
      m.vx = vx; m.x += vx * DT;
    }
    m.headTurn += clamp(tgtHead - m.headTurn, -DT / 0.15, DT / 0.15);
    m.lean += (clamp(m.vx * 0.12, -0.4, 0.4) - m.lean) * 0.1;
    m.yaw = Math.atan2(m.vx, m.v > 2 ? m.v : 2);
  }

  // ------------------------------------------------------------ event director (runs 15 times a second)
  function director() {
    for (let k = 0; k < sites.length; k++) {
      const site = sites[k];
      if (site.done) continue;
      if (bike.s < site.s - 80) break;
      if (bike.s > site.s) { site.done = true; continue; }
      if (site.kind === 'fullStop') {
        if (bike.s >= site.s - 70) { fullStop(site); site.done = true; }
      } else if (site.kind === 'blinker') { if (pickBlinker(site)) site.done = true; }
      else if (pickSwap(site)) site.done = true;
    }
  }
  function fullStop(site) {
    const until = state.clock + K.fullStopTime;
    let lead = null;
    for (let i = 0; i < cars.length; i++) {
      const m = cars[i], q = m._;
      if (q.role || m.s < site.s - 4 || m.s > site.s + K.fullStopLen) continue;
      q.hold = until;
      if (!lead || m.s > lead.s) lead = m;
    }
    if (lead) recordTell('fullStop', lead, 0);
  }
  function pickBlinker(site) {
    let best = null, bestScore = -1e9, bestDir = 0;
    const lo = site.s - 25, hi = site.s + 25;
    for (let i = 0; i < cars.length; i++) {
      const m = cars[i], q = m._;
      if (q.role || q.lcPhase || q.cool > 0 || m.mode !== 'drive' || q.hold > state.clock) continue;
      if (m.s < lo || m.s > hi || !actorOk(m.s) || m.v < 1.0) continue;
      const dist = (m.s - m.len / 2) - (bike.s + HB);
      if (dist < needDist(bike.v - m.v) + 3 || dist > K.eventRange - 20) continue;
      for (let dir = -1; dir <= 1; dir += 2) {
        const to = m.lane + dir;
        if (to < 0 || to > 2) continue;
        if (to === 0 && kerbBlocked(m.s)) continue;
        if ((to === 0 || m.lane !== 0) && parkIn(m.s - 14, m.s + 40)) continue;
        if (m.type === 'truck' && to === 1) continue;
        if (m.type === 'minibus' && to === 2) continue;
        const toX = laneX[to];
        const z0 = dir > 0 ? q.x1 : toX - m.wid / 2, z1 = dir > 0 ? toX + m.wid / 2 : q.x0;
        // rough gap check in the target lane now
        let ok = true;
        for (let j = 0; j < cars.length && ok; j++) {
          const o = cars[j];
          if (o === m) continue;
          const oq = o._;
          if (oq.c1 <= z0 - 0.2 || oq.c0 >= z1 + 0.2) continue;
          if (Math.abs(o.s - m.s) < (o.len + m.len) / 2 + 3) ok = false;
        }
        if (!ok) continue;
        let score = -Math.abs(m.s - site.s) * 0.05 + rng.next() * 0.5;
        if (bike.x + HW > z0 - 0.3 && bike.x - HW < z1 + 0.3) score += 3;       // crosses the player's line
        if (score > bestScore) { bestScore = score; best = m; bestDir = dir; }
      }
    }
    if (!best) return false;
    startBlinker(best, bestDir, 'event', null);
    return true;
  }
  function pickSwap(site) {
    let best = null, bestTo = 0, bestScore = -1e9;
    for (let i = 0; i < motos.length; i++) {
      const m = motos[i], q = m._;
      if (q.lcPhase || q.cool > 0) continue;
      if (m.s < site.s - 30 || m.s > site.s + 30 || !actorOk(m.s)) continue;
      const dist = (m.s - m.len / 2) - (bike.s + HB);
      if (dist < needDist(bike.v - m.v) + 3 || dist > K.eventRange - 20) continue;
      for (let dir = -1; dir <= 1; dir += 2) {
        const to = q.seam + dir;
        if (to < 0 || to > 2) continue;
        let score = -Math.abs(m.s - site.s) * 0.05 + rng.next() * 0.5;
        if (Math.abs(ROAD.seams[to] - bike.x) < 1.0) score += 3;                 // into the player's seam, well ahead
        if (score > bestScore) { bestScore = score; best = m; bestTo = to; }
      }
    }
    if (!best) return false;
    startSwapTell(best, bestTo);
    return true;
  }

  // ------------------------------------------------------------ step
  function step() {
    if ((state.tick & 7) === 0) maintain();
    sortAll();
    bx0 = bike.x - HW; bx1 = bike.x + HW; bRear = bike.s - HB; bFront = bike.s + HB;
    const n = all.length;
    for (let i = 0; i < n; i++) {
      const m = all[i], q = m._, hw = m.wid / 2;
      q.x0 = m.x - hw; q.x1 = m.x + hw;
      if (q.mv) { q.c0 = q.x0 < q.t0 ? q.x0 : q.t0; q.c1 = q.x1 > q.t1 ? q.x1 : q.t1; } else { q.c0 = q.x0; q.c1 = q.x1; }
      if (m.doorOpen > 0) q.c1 += DOOR.reach * m.doorOpen;
    }
    // waiting behind something at the kerb? lane 0 lets the bike in after a moment
    let wait = false;
    if (playerOn && state.phase === 'riding' && bike.v < 2.5) {
      for (let i = 0; i < cars.length && !wait; i++) {
        const m = cars[i], q = m._;
        if (q.role !== 'taxi' && q.role !== 'park') continue;
        const gap = m.s - m.len / 2 - bFront;
        wait = gap > -0.1 && gap < 12 && bx0 < q.x1 && bx1 > q.x0;
      }
    }
    letIn = wait ? letIn + DT : 0;
    for (let i = 0; i < n; i++) {
      const m = all[i];
      if (m._.moto) stepMoto(i, m); else stepCar(i, m);
    }
  }

  function init() {
    fill();
    // settle the columns before the player sees them (clock stays at 0, the player is not an obstacle yet)
    for (let k = 0; k < 720; k++) { state.tick = k; step(); }
    state.tick = 0;
    // a car caught mid-tell starts it again, so the player sees all of it
    for (let i = 0; i < all.length; i++) if (all[i]._.lcPhase === 1) all[i]._.lcT = 0;
    // the pick-up kerb is clear
    for (let i = cars.length - 1; i >= 0; i--) {
      const m = cars[i];
      if (m.lane === 0 && !m._.role && m.s + m.len / 2 > info.startS - 8 && m.s - m.len / 2 < info.startS + 12) remove(m);
    }
    for (let i = motos.length - 1; i >= 0; i--) {
      const m = motos[i];
      if (m.s > info.startS - 40 && m.s < info.startS + 25) remove(m);
    }
    sortAll();
  }

  return {
    init, step, all,
    setPlayer(on) { playerOn = on; eventsOn = on; },
  };
}
