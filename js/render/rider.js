// Rider on a small scooter, built from lofted tubes and ellipsoids. Three levels of detail:
// 0 = the player (hero), 1 = nearby motorbikes in traffic, 2 = distant ones and road reflections.
// Shares the vehicle material: UVs point at flat swatches of the vehicle atlas
// (paint = tinted per instance, emit = self-lit, gloss, plain).
import { Geo } from './util.js';

// Catmull-Rom resampling of a centre line and its radii (k points per original span).
function smooth(pts, rad, k) {
  const P = [], R = [], n = pts.length, at = (i) => pts[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < k; j++) {
      const t = j / k, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
      P.push([0, 1, 2].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t)));
      R.push(rad[i] + (rad[i + 1] - rad[i]) * t);
    }
  }
  P.push(pts[n - 1]); R.push(rad[n - 1]);
  return [P, R];
}

export function buildRiderGeometry(art, lod = 0, opt = {}) {
  const g = new Geo();
  const sw = art.sw;
  const U = (s) => () => [s[0], s[1]];
  const seg = [12, 8, 5][lod], segS = [8, 6, 4][lod];
  const hero = lod === 0, far = lod === 2;
  const helmet = opt.helmet ?? 0xdedbd2;
  const trousers = opt.trousers ?? 0x232c3c, plastic = 0x131315, metal = 0x6f7377;

  // ---------------- scooter
  const wheelAt = (z, w) => {
    if (far) { g.cyl([-w / 2, 0.25, z], [w / 2, 0.25, z], 0.25, 0.25, 7, 0x0b0b0c, true, sw.plain); return; }
    const pts = [], n = hero ? 16 : 10;
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; pts.push([0, 0.25 + Math.sin(a) * 0.185, z + Math.cos(a) * 0.185]); }
    g.tube(pts, [[w / 2, 0.065]], hero ? 8 : 5, 0x0b0b0c, { caps: false, side: [1, 0, 0], uv: U(sw.plain) });
    g.cyl([-w * 0.45, 0.25, z], [w * 0.45, 0.25, z], 0.13, 0.13, hero ? 10 : 6, 0x3a3c3f, true, sw.gloss);
  };
  wheelAt(0.66, 0.125); wheelAt(-0.64, 0.10);
  // body shell (tinted paint), tapering to the tail
  const shell = [[0, 0.47, -0.12], [0, 0.55, 0.12], [0, 0.615, 0.42], [0, 0.675, 0.70], [0, 0.735, 0.89], [0, 0.772, 0.985]];
  const shellR = [[0.165, 0.20], [0.20, 0.205], [0.205, 0.17], [0.175, 0.125], [0.135, 0.08], [0.09, 0.045]];
  const pick = (a) => (far ? [a[0], a[2], a[4], a[5]] : a);
  g.tube(pick(shell), pick(shellR), seg, 0xffffff, { uv: U(sw.paintGloss), power: 0.8 });
  // seat
  const seat = [[0, 0.775, -0.14], [0, 0.795, 0.12], [0, 0.815, 0.42], [0, 0.84, 0.68], [0, 0.848, 0.80]];
  const seatR = [[0.12, 0.045], [0.165, 0.06], [0.17, 0.06], [0.145, 0.05], [0.09, 0.03]];
  g.tube(far ? [seat[0], seat[2], seat[4]] : seat, far ? [seatR[0], seatR[2], seatR[4]] : seatR, seg, 0x0d0d0e, { uv: U(sw.plain) });
  // tail lamp (lit), indicators, plate hanger with plate, rear mudguard
  if (far) g.box(-0.09, 0.745, 0.97, 0.09, 0.80, 1.02, 0xff2412, 'b', sw.emit);
  else g.ellipsoid(0, 0.772, 0.995, 0.095, 0.036, 0.03, 0xff2412, hero ? 10 : 6, hero ? 4 : 3, { uv: U(sw.emit) });
  const pa = art.plateT.uv(-0.25, 0), pb = art.plateT.uv(0.25, 0.2);
  g.quad([-0.115, 0.505, 1.03], [0.115, 0.505, 1.03], [0.115, 0.625, 1.012], [-0.115, 0.625, 1.012], 0xffffff, [pa[0], pa[1], pb[0], pb[1]]);
  if (!far) {
    for (const s of [-1, 1]) g.ellipsoid(s * 0.15, 0.755, 0.955, 0.035, 0.022, 0.03, 0xb85a10, 6, 3, { uv: U(sw.gloss) });
    g.box(-0.045, 0.60, 0.975, 0.045, 0.745, 1.0, plastic, '', sw.plain);
    g.quad([0.115, 0.505, 1.028], [-0.115, 0.505, 1.028], [-0.115, 0.625, 1.01], [0.115, 0.625, 1.01], plastic, sw.plain);
    const fender = [];
    for (let i = 0; i <= 6; i++) { const a = (-12 + i * 19) * Math.PI / 180; fender.push([0, 0.25 + Math.sin(a) * 0.295, 0.66 + Math.cos(a) * 0.295]); }
    g.tube(fender, [[0.078, 0.012]], hero ? 8 : 4, plastic, { side: [1, 0, 0], uv: U(sw.plain) });
    // engine / transmission case (left)
    g.tube([[-0.135, 0.29, 0.12], [-0.14, 0.27, 0.40], [-0.135, 0.255, 0.68]], [[0.045, 0.10], [0.05, 0.085], [0.04, 0.07]], segS, 0x2c2e31, { uv: U(sw.gloss) });
  }
  // exhaust (right)
  if (!far) g.cyl([0.17, 0.29, 0.22], [0.175, 0.33, 0.52], 0.03, 0.058, segS, 0x2a2b2d, true, sw.gloss);
  g.cyl([0.175, 0.33, 0.52], [0.185, 0.375, 0.99], 0.058, 0.062, segS, 0x2a2b2d, true, sw.gloss);
  if (hero) {
    g.cyl([0.185, 0.375, 0.99], [0.186, 0.378, 1.02], 0.045, 0.04, segS, 0x0a0a0a, true, sw.plain);
    g.box(0.225, 0.325, 0.56, 0.245, 0.40, 0.92, 0x8d9195, '', sw.gloss);                       // heat shield
    for (const s of [-1, 1]) g.cyl([s * 0.155, 0.60, 0.50], [s * 0.15, 0.30, 0.64], 0.022, 0.022, 6, s < 0 ? 0xa02018 : 0x5a5d60, false, sw.gloss);
    // grab rail
    g.tube([[-0.15, 0.80, 0.52], [-0.175, 0.85, 0.84], [-0.11, 0.868, 1.0], [0.11, 0.868, 1.0], [0.175, 0.85, 0.84], [0.15, 0.80, 0.52]], [0.013], 5, 0x1a1b1d, { uv: U(sw.gloss) });
  }
  // floorboard, belly, leg shield, front mudguard, fork, bars
  g.box(-0.225, 0.265, -0.52, 0.225, 0.315, -0.06, plastic, far ? 'b' : '', sw.plain);
  if (!far) g.box(-0.16, 0.13, -0.46, 0.16, 0.27, 0.10, 0x0c0c0d, '', sw.plain);
  const shield = [[0, 0.30, -0.53], [0, 0.55, -0.585], [0, 0.82, -0.60], [0, 0.97, -0.57]], shieldR = [[0.225, 0.05], [0.215, 0.07], [0.17, 0.085], [0.11, 0.07]];
  g.tube(far ? [shield[0], shield[2], shield[3]] : shield, far ? [shieldR[0], shieldR[2], shieldR[3]] : shieldR, seg, 0xffffff, { uv: U(sw.paintGloss), side: [1, 0, 0] });
  if (!far) {
    g.ellipsoid(0, 0.47, -0.66, 0.068, 0.055, 0.27, 0xffffff, segS, 4, { uv: U(sw.paintGloss) });
    for (const s of [-1, 1]) g.cyl([s * 0.065, 0.25, -0.64], [s * 0.055, 0.90, -0.585], 0.02, 0.02, 5, metal, false, sw.gloss);
    g.ellipsoid(0, 1.0, -0.555, 0.17, 0.065, 0.085, plastic, segS, 4, { uv: U(sw.gloss) });
  }
  g.cyl([-0.335, 1.035, -0.50], [0.335, 1.035, -0.50], 0.015, 0.015, far ? 4 : 5, metal, false, sw.gloss);
  if (!far) for (const s of [-1, 1]) {
    g.cyl([s * 0.24, 1.035, -0.50], [s * 0.365, 1.035, -0.495], 0.022, 0.022, 6, 0x0b0b0c, true, sw.plain);
    g.cyl([s * 0.25, 1.04, -0.505], [s * 0.345, 1.225, -0.47], 0.007, 0.007, 4, 0x151517, false, sw.plain);
    g.ellipsoid(s * 0.37, 1.25, -0.462, 0.062, 0.04, 0.014, 0x2a3038, segS, 4, { uv: U(sw.glass) });
  }

  // ---------------- rider
  const J = 0xffffff, jT = art.jacketT;
  const jUv = far ? U(sw.cloth) : (x, y, z, nx, ny, nz) => (nz > -0.25 ? jT.uv(x, y - 0.83) : [sw.cloth[0], sw.cloth[1]]);
  // legs (seated, feet on the floorboard)
  for (const s of [-1, 1]) {
    const th = [[s * 0.095, 0.845, 0.26], [s * 0.15, 0.80, 0.02], [s * 0.175, 0.765, -0.215]], thR = [[0.092, 0.085], [0.078, 0.074], [0.064, 0.064]];
    g.tube(far ? [th[0], th[2]] : th, far ? [thR[0], thR[2]] : thR, segS, trousers, { uv: U(sw.plain) });
    const sh = [[s * 0.175, 0.775, -0.215], [s * 0.168, 0.56, -0.25], [s * 0.16, 0.37, -0.275]], shR = [0.062, 0.052, 0.042];
    g.tube(far ? [sh[0], sh[2]] : sh, far ? [shR[0], shR[2]] : shR, segS, trousers, { uv: U(sw.plain) });
    if (!far) g.ellipsoid(s * 0.16, 0.345, -0.325, 0.05, 0.04, 0.125, 0x18181a, segS, 4, { uv: U(sw.plain) });
  }
  if (!far) g.ellipsoid(0, 0.855, 0.255, 0.195, 0.095, 0.165, trousers, seg, 5, { uv: U(sw.plain) });
  // torso: horizontal super-elliptic rings along a slightly forward-leaning spine; jacket with darker side panels and hem
  let torso = [[0.83, 0.262, 0.195, 0.140], [0.92, 0.252, 0.190, 0.137], [1.01, 0.238, 0.180, 0.128], [1.12, 0.214, 0.200, 0.134],
    [1.215, 0.188, 0.224, 0.138], [1.285, 0.165, 0.236, 0.126], [1.332, 0.150, 0.185, 0.106], [1.368, 0.14, 0.092, 0.080]];
  if (far) torso = [torso[0], torso[2], torso[4], torso[5], torso[7]];
  const ts = far ? 6 : seg;
  const rings = torso.map(([y, zc, rx, rz]) => {
    const r = [];
    for (let j = 0; j < ts; j++) {
      const a = (j / ts) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      r.push([Math.sign(c) * Math.pow(Math.abs(c), 0.8) * rx, y, zc + Math.sign(s) * Math.pow(Math.abs(s), 0.8) * rz]);
    }
    return r;
  });
  const jacketCol = (i, j) => {
    if (far) return J;
    if (i === 0) return 0x8a8a8a;                                     // hem band
    const side = j === 0 || j === ts - 1 || j === ts / 2 - 1 || j === ts / 2;
    return side && i < torso.length - 3 ? 0xa8a8a8 : J;
  };
  g.loft(rings, jacketCol, { capA: true, capB: true, uv: jUv });
  // arms: elbows a little out, hands on the grips
  for (const s of [-1, 1]) {
    const arm = [[s * 0.232, 1.290, 0.165], [s * 0.300, 1.20, 0.075], [s * 0.338, 1.115, -0.06], [s * 0.335, 1.07, -0.25], [s * 0.318, 1.052, -0.42]];
    const armR = [0.074, 0.068, 0.060, 0.050, 0.042];
    if (hero) {
      // the hero's sleeves are resampled along a smooth curve so the elbows do not facet
      const [sp, sr] = smooth(arm, armR, 3);
      g.tube(sp, sr, 10, (i) => (i >= sp.length - 4 ? 0xb4b4b4 : J), { uv: jUv });
    } else g.tube(far ? [arm[0], arm[2], arm[4]] : arm, far ? [armR[0], armR[2], armR[4]] : armR, segS, (i) => (!far && i >= 3 ? 0xb4b4b4 : J), { uv: jUv });
    if (!far) g.ellipsoid(s * 0.318, 1.05, -0.475, 0.047, 0.042, 0.062, 0x0e0e10, segS, 4, { uv: U(sw.plain) });
  }
  // neck, collar and helmet (gloss shell, dark rim and neck roll; a small reflector sticker on the hero)
  if (!far) {
    g.cyl([0, 1.35, 0.14], [0, 1.43, 0.125], 0.052, 0.05, segS, 0x7a4e34, false, sw.plain);
    g.cyl([0, 1.352, 0.142], [0, 1.385, 0.138], 0.082, 0.066, seg, 0x9a9a9a, false, sw.cloth);     // collar
  }
  const hu = [16, 9, 6][lod], hv = [9, 5, 3][lod];
  const hy = 1.515, hz = 0.108;
  g.emit = 1;                             // marks the head: the vehicle shader turns these vertices about the neck (riders who look back)
  g.ellipsoid(0, hy, hz, 0.134, 0.142, 0.156, (i) => (i < (hero ? 2 : 1) ? 0x0c0c0e : (hero && !opt.helmet ? [0x8f8d87, 0xa9a7a0, 0xc2bfb7, 0xd3d0c8, helmet, helmet, helmet, helmet, helmet, helmet][Math.max(0, i - 2)] : helmet)), hu, hv,
    { uv: U(sw.gloss), warp: (p) => { if (p[1] < hy) { const t = (hy - p[1]) / 0.142; p[1] = hy - t * 0.112; p[2] += t * 0.012; p[0] *= 1 - t * t * 0.10; p[2] = hz + (p[2] - hz) * (1 - t * t * 0.08); } return p; } });
  if (hero) {
    // neck roll, rear vent ridge, reflector sticker
    const roll = []; for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI * 2; roll.push([Math.cos(a) * 0.098, 1.408, hz + 0.01 + Math.sin(a) * 0.112]); }
    g.tube(roll, [0.022], 5, 0x0c0c0e, { caps: false, uv: U(sw.plain), side: [0, 1, 0] });
    g.ellipsoid(0, 1.60, hz + 0.105, 0.05, 0.016, 0.045, 0x0c0c0e, 6, 3, { uv: U(sw.gloss) });
    g.quad([-0.04, 1.432, hz + 0.1445], [0.04, 1.432, hz + 0.1445], [0.04, 1.456, hz + 0.148], [-0.04, 1.456, hz + 0.148], 0xc02a18, sw.gloss);
  }
  // face shield, wrapped round the front of the shell: pale, so a turned head shows from well back
  {
    const na = [10, 8, 6][lod], ny = far ? 1 : 2, y0 = 1.468, y1 = 1.578, id = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= na; i++) {
      const a = (-82 + 164 * i / na) * Math.PI / 180, y = y0 + (y1 - y0) * j / ny, k = 1.05 * Math.sqrt(1 - Math.pow((y - hy) / 0.15, 2));
      const nx = Math.sin(a), nz = -Math.cos(a);
      id.push(g.v(nx * 0.134 * k, y, hz + nz * 0.156 * k, nx, 0.15, nz, opt.visor ?? 0xf6f9fb, sw.gloss[0], sw.gloss[1]));
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < na; i++) { const p = j * (na + 1) + i, q = p + na + 1, a = (-82 + 164 * (i + 0.5) / na) * Math.PI / 180; g.triN(id[p], id[p + 1], id[q + 1], Math.sin(a), 0, -Math.cos(a)); g.triN(id[p], id[q + 1], id[q], Math.sin(a), 0, -Math.cos(a)); }
  }
  g.emit = 0;
  // small backpack: body, front pocket, top handle, reflective strip
  const bn = far ? 6 : (hero ? 12 : 8);
  const packRing = (y, hx, hzz, zc) => {
    const r = [];
    for (let j = 0; j < bn; j++) {
      const a = (j / bn) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      r.push([Math.sign(c) * Math.pow(Math.abs(c), 0.5) * hx, y, zc + Math.sign(s) * Math.pow(Math.abs(s), 0.5) * hzz]);
    }
    return r;
  };
  let bpS = [[0.94, 0.085, 0.04], [0.98, 0.135, 0.072], [1.19, 0.14, 0.078], [1.245, 0.115, 0.055], [1.262, 0.06, 0.02]];
  if (far) bpS = [bpS[1], bpS[3]];
  g.loft(bpS.map(([y, hx, hzz]) => packRing(y, hx, hzz, 0.375 - (y - 0.93) * 0.08)), opt.pack ?? 0x4a4e52, { capA: true, capB: true, uv: U(sw.plain) });
  if (!far) {
    g.loft([[0.985, 0.08, 0.02], [1.0, 0.105, 0.03], [1.10, 0.105, 0.03], [1.115, 0.08, 0.02]].map(([y, hx, hzz]) => packRing(y, hx, hzz, 0.452 - (y - 0.93) * 0.08)), 0x35393d, { capA: true, capB: true, uv: U(sw.plain) });
    g.quad([-0.085, 1.150, 0.4375], [0.085, 1.150, 0.4375], [0.085, 1.170, 0.435], [-0.085, 1.170, 0.435], 0x9da1a6, sw.gloss);
  }
  const geo = g.build(true, false);
  geo.userData.tris = g.tris;
  return geo;
}
