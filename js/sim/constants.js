// Dusk Stack sim: shared constants (CONTRACT 1.2, 2.3). Pure data, no logic.
export const DT = 1 / 120;
export const KMH = 3.6;
export const BLINK_HZ = 2.5;

export const ROAD = Object.freeze({
  facadeX: -9.8,
  sidewalk: Object.freeze([-9.7, -5.95]),
  kerbL: -5.7,
  shoulderLine: -4.8,
  laneX: Object.freeze([-3.2, 0, 3.2]),
  laneLines: Object.freeze([-1.6, 1.6]),
  kerbR: 5.25,
  xMin: -5.25,
  xMax: 4.80,
  seams: Object.freeze([-5.15, -1.6, 1.6]),
  startX: -5.0,
  lane: 3.2,
  period: 600,
});

const V = (len, wid, hgt, lanes) => Object.freeze({ len, wid, hgt, lanes: Object.freeze(lanes) });
export const VEHICLES = Object.freeze({
  hatch: V(3.9, 1.70, 1.50, [0, 1, 2]),
  mpv: V(4.4, 1.75, 1.70, [0, 1, 2]),
  suv: V(4.6, 1.85, 1.75, [0, 1, 2]),
  taxi: V(4.5, 1.75, 1.45, [0, 1, 2]),
  pickup: V(5.2, 1.85, 1.80, [0, 1, 2]),
  minibus: V(5.4, 1.95, 2.30, [0, 1]),
  truck: V(6.2, 2.20, 3.00, [0, 2]),
  bus: V(12.0, 2.50, 3.20, [0]),
  moto: V(1.95, 0.72, 1.65, []),
});

// Player collider (the stack has none).
export const BIKE = Object.freeze({ len: 1.9, wid: 0.70 });

export const STACK = Object.freeze({ crateW: 0.50, crateD: 0.40, crateH: 0.18, rackY: 0.90, rackBack: 0.84, rackW: 0.56, rackD: 0.46 });
export const DOOR = Object.freeze({ hingeDs: -0.10, len: 0.90, reach: 0.90, ajar: 0.167, y0: 0.35, y1: 1.40 });
export const FINISH = Object.freeze({
  bayBefore: 4, bayAfter: 4, bayX0: -5.65, bayX1: -4.30, doorX: -9.78, customerX: -6.45,
  shelterX: -8.9, taxiX: -4.65, busStopX: -4.35,
});
