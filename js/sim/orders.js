// Dusk Stack sim: orders, district profiles and the fixed route layout (CONTRACT 2.5, 2.6).
// Everything here is a pure function of the order id (plus the event-spacing multiplier).
import { FINISH, ROAD, VEHICLES } from './constants.js';
import { RNG } from './rng.js';

export const PROFILES = Object.freeze({
  crawl: Object.freeze({
    name: 'crawl', spacing: 12, low: 4, high: 18, bikes: Object.freeze([3, 6]), eventGap: Object.freeze([45, 70]),
    mix: Object.freeze({ taxiDoor: 30, pothole: 25, blinker: 20, bikeSwap: 15, fullStop: 10 }),
  }),
  flow: Object.freeze({
    name: 'flow', spacing: 14.5, low: 5, high: 30, bikes: Object.freeze([2, 5]), eventGap: Object.freeze([60, 90]),
    mix: Object.freeze({ blinker: 40, bikeSwap: 20, fullStop: 15, pothole: 15, busStop: 10 }),
  }),
  rush: Object.freeze({
    name: 'rush', spacing: 19, low: 14, high: 38, bikes: Object.freeze([2, 4]), eventGap: Object.freeze([55, 80]),
    mix: Object.freeze({ blinker: 35, bikeSwap: 20, pothole: 20, busStop: 15, taxiDoor: 10 }),
  }),
});

const RAW = [
  { id: 1, crates: 4, goods: 'egg', customer: "Mama Odile's Bakery", to: "Mama Odile's Bakery", address: 'Lantern Row',
    startS: 350, g1: 591, g2: 981, doorS: 1250, rainT: 130, parKmh: 25, spacingMul: 1.30, busStops: false, overlap: false,
    d: [['Tinpot Market', 'crawl'], ['Ninth Canal Road', 'flow'], ['Lantern Row', 'rush']] },
  { id: 2, crates: 4, goods: 'ice', customer: 'Blue Heron Fish Bar', to: 'the Blue Heron Fish Bar', address: 'Kettle Wharf',
    startS: 50, g1: 501, g2: 741, doorS: 1050, rainT: 135, parKmh: 27, spacingMul: 1.15, busStops: true, overlap: false,
    d: [['Ninth Canal Road', 'flow'], ['Saltgate Market', 'crawl'], ['Kettle Wharf', 'rush']] },
  { id: 3, crates: 5, goods: 'mango', customer: "Uncle Rafo's Juice Cart", to: "Uncle Rafo's Juice Cart", address: 'Pepper Steps',
    startS: 50, g1: 351, g2: 861, doorS: 1150, rainT: 135, parKmh: 29, spacingMul: 1.00, busStops: true, overlap: true,
    d: [['Copra Yard', 'crawl'], ['Tide Clock Road', 'flow'], ['Pepper Steps', 'rush']] },
  { id: 4, crates: 5, goods: 'tea-glass', customer: 'Brass Kettle Tea House', to: 'the Brass Kettle Tea House', address: 'Monsoon Gate',
    startS: 200, g1: 501, g2: 1101, doorS: 1350, rainT: 130, parKmh: 32, spacingMul: 0.90, busStops: true, overlap: true,
    d: [['Heron Reach', 'rush'], ['Long Quay Road', 'flow'], ['Monsoon Gate', 'crawl']] },
  { id: 5, crates: 6, goods: 'soda', customer: 'Three Bells Canteen', to: 'Three Bells Canteen', address: 'Gull Arcade',
    startS: 250, g1: 651, g2: 1011, doorS: 1450, rainT: 130, parKmh: 33, spacingMul: 0.85, busStops: true, overlap: true,
    d: [['Ropewalk Road', 'flow'], ['Sampan Reach', 'rush'], ['Gull Arcade', 'flow']] },
  { id: 6, crates: 6, goods: 'glassware', customer: 'Paper Moon Hotel', to: 'the Paper Moon Hotel', address: 'Cinder Hill',
    startS: 350, g1: 651, g2: 1191, doorS: 1550, rainT: 120, parKmh: 36, spacingMul: 0.80, busStops: true, overlap: true,
    d: [['Fishbone Market', 'crawl'], ['Harbour Spine', 'flow'], ['Cinder Hill', 'rush']] },
];

function orderText(o, crates) {
  return `${crates} ${o.goods} crates to ${o.to}, ${o.address}.`;
}

export const ORDERS = Object.freeze(RAW.map((o) => {
  const bounds = [o.startS, o.g1, o.g2, o.doorS + 60];
  return Object.freeze({
    id: o.id, crates: o.crates, goods: o.goods, customer: o.customer, address: o.address,
    text: orderText(o, o.crates),
    startS: o.startS, doorS: o.doorS, length: o.doorS - o.startS, rainT: o.rainT, parKmh: o.parKmh, spacingMul: o.spacingMul,
    busStops: o.busStops, overlap: o.overlap,
    districts: Object.freeze(o.d.map((d, i) => Object.freeze({ name: d[0], profile: d[1], s0: bounds[i], s1: bounds[i + 1] }))),
    gates: Object.freeze([
      Object.freeze({ index: 1, s: o.g1, name: o.d[1][0] }),
      Object.freeze({ index: 2, s: o.g2, name: o.d[2][0] }),
    ]),
  });
}));

const rawOf = (id) => RAW[id - 1];

// ---------------------------------------------------------------- route layout
// Event sites are laid out once per order: position and kind. Fixed things (shelters, taxi stands,
// potholes, puddles) become props; blinker, bikeSwap and fullStop sites pick their actors per attempt.
const inKerbSlot = (s, pad) => { const m = ((s % 100) + 100) % 100; return m >= 50 - pad && m <= 50 + pad; };

function drawKind(rng, mix, allowBus) {
  const pairs = [];
  for (const k in mix) pairs.push([k === 'busStop' && !allowBus ? 'blinker' : k, mix[k]]);
  return rng.weighted(pairs);
}

// Layout seeds picked so that every route shows a good spread of event kinds (each order meets a taxi
// door, orders 2+ a bus stop, no run of full stops).
const LAYOUT_SALT = [30, 12, 18, 28, 141, 165];
const GUTTER_HOLE_X = -4.95;      // centre of the strip a bike can use in the gutter
export function layoutRoute(orderId, spacingMul = 1, salt = LAYOUT_SALT[orderId - 1]) {
  const o = ORDERS[orderId - 1];
  const rng = new RNG((0x9E3779B1 ^ Math.imul(o.id + 6 * salt, 2654435761)) >>> 0);
  const gates = [o.gates[0].s, o.gates[1].s];
  const districtAt = (s) => (s < gates[0] ? 0 : s < gates[1] ? 1 : 2);
  const gateClear = (s, pad) => Math.abs(s - gates[0]) >= pad && Math.abs(s - gates[1]) >= pad;
  const end = o.doorS - 40;
  const sites = [];      // { s, kind, district }
  const shelters = [];   // s
  const taxis = [];      // s
  const holes = [];      // { s, x, kind, seed }
  const shelterIn = [0, 0, 0], taxiIn = [0, 0, 0];

  const shelterOk = (c) => c >= o.startS + 80 && c <= o.doorS - 80 && gateClear(c, 30) && !shelterIn[districtAt(c)] &&
    taxis.every((t) => t < c - 75 || t > c + 35) && shelters.every((q) => Math.abs(q - c) >= 150);
  const firstTaxi = o.overlap ? 100 : 140;      // room to leave the pick-up kerb before the gutter is blocked
  const taxiOk = (s) => s <= end && s >= o.startS + firstTaxi && !inKerbSlot(s, 15) && gateClear(s, 15) && taxiIn[districtAt(s)] < 2 &&
    shelters.every((c) => s < c - 75 || s > c + 35) && taxis.every((t) => Math.abs(t - s) >= 45);

  const addHoles = (pos) => {
    const n = rng.int(1, 3);
    let seam = rng.weighted([[0, 5], [1, 3], [2, 2]]);
    let s = pos;
    for (let i = 0; i < n; i++) {
      if (i > 0) { s += rng.range(5, 9); if (rng.chance(0.25)) seam = Math.min(2, Math.max(0, seam + (rng.chance(0.5) ? 1 : -1))); }
      let x = ROAD.seams[seam] + rng.range(-0.3, 0.3);
      if (seam === 0) x = GUTTER_HOLE_X + (x - ROAD.seams[0]) * 0.4;
      const kind = rng.chance(0.45) ? 'puddle' : 'pothole';
      const seed = rng.uint();
      if (s > end || !gateClear(s, 15)) continue;
      holes.push({ s: Math.round(s * 100) / 100, x: Math.round(x * 100) / 100, kind, seed });
    }
  };

  let s = o.startS + 60 + rng.range(0, 15);
  let guard = 0;
  while (s <= end && guard++ < 200) {
    let pos = s;
    for (const g of gates) if (Math.abs(pos - g) < 16) pos = g + 16 + rng.range(0, 4);
    if (pos > end) break;
    const di = districtAt(pos);
    const prof = PROFILES[o.districts[di].profile];
    let kind = drawKind(rng, prof.mix, o.busStops);
    if (kind === 'busStop') {
      // snap to the nearest free kerb-slot centre
      const base = Math.floor(pos / 100) * 100 + 50;
      let c = null;
      for (const cand of [base, base + 100, base - 100]) if (Math.abs(cand - pos) <= 70 && shelterOk(cand)) { c = cand; break; }
      if (c !== null) { shelters.push(c); shelterIn[districtAt(c)]++; sites.push({ s: c, kind: 'busStop', district: districtAt(c) }); }
      else kind = 'blinker';
    }
    if (kind === 'taxiDoor') {
      let p = pos;
      if (inKerbSlot(p, 15)) p = Math.floor(p / 100) * 100 + 66 + rng.range(0, 6);
      p = Math.round(p * 10) / 10;
      if (taxiOk(p)) {
        taxis.push(p); taxiIn[districtAt(p)]++; sites.push({ s: p, kind: 'taxiDoor', district: districtAt(p) });
        pos = Math.max(pos, p);
        if (o.overlap && rng.chance(0.4)) {
          const q = p + rng.range(15, 25);
          if (q <= end && gateClear(q, 15)) {
            const k2 = rng.weighted([['blinker', 2], ['bikeSwap', 2], ['pothole', 1]]);
            if (k2 === 'pothole') addHoles(q); else sites.push({ s: q, kind: k2, district: districtAt(q) });
          }
        }
      } else kind = 'blinker';
    }
    if (kind === 'pothole') { addHoles(pos); sites.push({ s: pos, kind: 'pothole', district: di }); }
    if (kind === 'blinker' || kind === 'bikeSwap' || kind === 'fullStop') sites.push({ s: pos, kind, district: di });
    s = pos + rng.range(prof.eventGap[0], prof.eventGap[1]) * o.spacingMul * spacingMul;
  }

  // The gutter is the open road past every queue, so it is rough: a patch every 70..130 m that a rider
  // has to steer out for or slow down over. Fixed per order, so it can be learned.
  for (let q = o.startS + 45 + rng.range(0, 25); q <= end - 12; q += rng.range(70, 130) * o.spacingMul) {
    const n = rng.int(1, 2);
    for (let i = 0; i < n; i++) {
      const hs = q + i * rng.range(4.5, 7), hx = GUTTER_HOLE_X + rng.range(-0.12, 0.12), kind = rng.chance(0.6) ? 'puddle' : 'pothole', seed = rng.uint();
      if (hs < o.startS + 60 || hs > end || !gateClear(hs, 15) || holes.some((h) => Math.abs(h.s - hs) < 4)) continue;
      holes.push({ s: Math.round(hs * 100) / 100, x: Math.round(hx * 100) / 100, kind, seed });
    }
  }

  // Orders from 2 on always have at least one shelter.
  if (o.busStops && shelters.length === 0) {
    let best = null;
    for (let c = Math.ceil((o.startS + 80) / 100) * 100 - 50; c <= o.doorS - 80; c += 100) {
      if (c < o.startS + 80 || !shelterOk(c)) continue;
      const pr = o.districts[districtAt(c)].profile;
      const score = (pr === 'crawl' ? 0 : 100) - Math.abs(c - (o.startS + o.length * 0.55)) * 0.05;
      if (!best || score > best.score) best = { c, score };
    }
    if (best) { shelters.push(best.c); sites.push({ s: best.c, kind: 'busStop', district: districtAt(best.c) }); }
  }

  // Holes never sit under a standing taxi or in the bus bay; with overlap off they also keep clear of the door zone.
  const taxiPad = o.overlap ? 9 : 16;
  const keep = holes.filter((h) => taxis.every((t) => Math.abs(h.s - t) > taxiPad || (o.overlap && h.x > -2.2)) &&
    shelters.every((c) => !(h.x < -4 && h.s > c - 22 && h.s < c + 12)));

  // The gutter ends: something stands at the kerb for good every so often, so nobody rides it from the pick-up
  // to the door. Own random stream, so the rest of the route is the same with or without these.
  const prng = new RNG((0x3C6EF372 ^ Math.imul(o.id, 2654435761)) >>> 0);
  const parks = [];      // { s, type }
  const parkOk = (s) => gateClear(s, 16) && taxis.every((t) => Math.abs(t - s) >= 60) && shelters.every((c) => s < c - 55 || s > c + 40);
  let from = o.startS + firstTaxi - 5;
  for (let guard2 = 0; guard2 < 40; guard2++) {
    let p = from + prng.range(0, 25);
    while (p <= o.doorS - 70 && !parkOk(p)) p += 4;
    if (p > o.doorS - 70) break;
    parks.push({ s: Math.round(p * 10) / 10, type: prng.weighted([['mpv', 3], ['hatch', 3], ['pickup', 2]]) });
    // a taxi stand further on ends the gutter just as well: count on from there
    const t = taxis.find((q) => q > p && q < p + 150);
    from = (t || p) + (o.id < 5 ? prng.range(125, 155) : prng.range(165, 205));      // the last two orders are tight enough without
  }
  const holes2 = keep.filter((h) => h.x > -4 || parks.every((p) => Math.abs(h.s - p.s) > 8));

  sites.sort((a, b) => a.s - b.s);
  return { sites, parks, shelters: shelters.slice().sort((a, b) => a - b), taxis: taxis.slice().sort((a, b) => a - b), holes: holes2 };
}

const layoutCache = new Map();
function cachedLayout(orderId, spacingMul) {
  const key = orderId + ':' + spacingMul;
  let l = layoutCache.get(key);
  if (!l) { l = layoutRoute(orderId, spacingMul); layoutCache.set(key, l); }
  return l;
}

// Build the fixed prop list (fresh objects every call).
function buildProps(o, layout) {
  const raw = rawOf(o.id);
  const list = [];
  for (const g of o.gates) list.push({ kind: 'gate', s: g.s, x: 0, index: g.index, name: g.name, passed: false });
  for (const c of layout.shelters) list.push({ kind: 'shelter', s: c, x: FINISH.shelterX, visits: 0 });
  for (const t of layout.taxis) list.push({ kind: 'parked', s: t, x: FINISH.taxiX, type: 'taxi', stays: false, vehicleId: -1 });
  for (const p of layout.parks) list.push({ kind: 'parked', s: p.s, x: ROAD.kerbL + 0.05 + VEHICLES[p.type].wid / 2, type: p.type, stays: true, vehicleId: -1 });
  for (const h of layout.holes) {
    if (h.kind === 'puddle') list.push({ kind: 'puddle', s: h.s, x: h.x, r: 0.30, halfW: 0.45, halfL: 1.2, seed: h.seed });
    else list.push({ kind: 'pothole', s: h.s, x: h.x, r: 0.30, seed: h.seed });
  }
  list.push({ kind: 'bay', s: o.doorS, x: (FINISH.bayX0 + FINISH.bayX1) / 2, s0: o.doorS - FINISH.bayBefore, s1: o.doorS + FINISH.bayAfter, x0: FINISH.bayX0, x1: FINISH.bayX1 });
  list.push({ kind: 'door', s: o.doorS, x: FINISH.doorX, name: raw.customer, open: 0.35 });
  list.push({ kind: 'customer', s: o.doorS, x: FINISH.customerX, wave: 0, out: 0 });
  list.sort((a, b) => a.s - b.s);
  return list.map((p, i) => ({ id: i, ...p }));
}

export function orderInfo(orderId, double = false, spacingMul = 1) {
  const o = ORDERS[Math.min(ORDERS.length, Math.max(1, orderId | 0)) - 1];
  const raw = rawOf(o.id);
  const crates = o.crates + (double ? 3 : 0);
  const layout = cachedLayout(o.id, spacingMul);
  return {
    orderId: o.id, double: !!double, key: o.id + (double ? 'd' : ''),
    text: orderText(raw, crates), goods: o.goods, customer: o.customer, address: o.address,
    crates,
    startS: o.startS, doorS: o.doorS, length: o.length, rainT: o.rainT, parPace: o.length / o.rainT, spacingMul: o.spacingMul,
    districts: o.districts.map((d) => ({ ...d })), gates: o.gates.map((g) => ({ ...g })),
    bay: { s0: o.doorS - FINISH.bayBefore, s1: o.doorS + FINISH.bayAfter, x0: FINISH.bayX0, x1: FINISH.bayX1 },
    door: { s: o.doorS, x: FINISH.doorX },
    props: buildProps(o, layout),
  };
}
