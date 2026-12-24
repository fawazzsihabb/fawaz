// Vehicle meshes: a lofted body shell per type textured by projecting the painted rear / side / top
// views, plus wheels and a few add-ons. Three levels of detail:
//   lo   (far traffic, road reflections)   8-point sections, 7-sided wheels            ~250 triangles
//   hi   (mid distance)                    16-point sections, door mirrors             ~600 triangles
//   near (the few vehicles next to the bike) rounded 22-point sections on a smoothed profile, cut wheel
//        arches with the wheels set inside them, lathed tyres with recessed rims, tail-lamp housings,
//        mirrors on stalks, roof rails, spoiler lip, exhaust                            ~2-2.5k triangles
import { Geo } from './util.js';
import { SPECS, TYPE_NAMES } from './vehicleArt.js';

// one cross-section of the shell at a profile station; hi = 16 points, lo = 8
function ring(S, st, hi, widthHalf) {
  const [s, top, belt, wf, bot] = st;
  const z = s - S.L / 2;
  const wb = widthHalf * wf;
  const g = Math.min(Math.max((top - belt) / 0.3, 0), 1);
  const wr = wb - 0.035 - S.tumble * (top - belt);
  const mix = (a, b) => [a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g];
  let half;
  if (hi) {
    half = [
      [wb * 0.78, bot], [wb - 0.02, bot + 0.09], [wb, bot + 0.45 * (belt - bot)], [wb, belt - 0.06],
      [wb - 0.03 - 0.02 * g, belt],
      mix([wb - 0.10, belt + 0.004], [wr + 0.02, top - 0.085]),
      mix([wb - 0.24, belt + 0.008], [wr - 0.11, top - 0.012]),
    ];
    const crown = 0.012 + 0.02 * g;
    const pts = [[0, bot, z]];
    for (const p of half) pts.push([p[0], p[1], z]);
    pts.push([0, top + crown, z]);
    for (let i = half.length - 1; i >= 0; i--) pts.push([-half[i][0], half[i][1], z]);
    return pts;
  }
  half = [[wb - 0.03, bot + 0.04], [wb, belt - 0.03], mix([wb - 0.16, belt + 0.005], [wr - 0.02, top - 0.03])];
  const pts = [[0, bot, z]];
  for (const p of half) pts.push([p[0], p[1], z]);
  pts.push([0, top + 0.01, z]);
  for (let i = half.length - 1; i >= 0; i--) pts.push([-half[i][0], half[i][1], z]);
  return pts;
}

function wheel(geo, cx, cy, cz, r, w, sgn, seg, tile, darkUv) {
  const xo = cx + sgn * w / 2, xi = cx - sgn * w / 2;
  const base = geo.n;
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    geo.v(xi, cy + c * r, cz + s * r, 0, c, s, 0xffffff, darkUv[0], darkUv[1]);
    geo.v(xo, cy + c * r, cz + s * r, sgn * 0.35, c * 0.93, s * 0.93, 0xffffff, darkUv[0], darkUv[1]);
  }
  for (let i = 0; i < seg; i++) {
    const k = base + i * 2, a = ((i + 0.5) / seg) * Math.PI * 2;
    geo.triN(k, k + 1, k + 2, 0, Math.cos(a), Math.sin(a)); geo.triN(k + 1, k + 3, k + 2, 0, Math.cos(a), Math.sin(a));
  }
  const cuv = tile.uv(0, 0.5);
  const c0 = geo.v(xo, cy, cz, sgn, 0, 0, 0xffffff, cuv[0], cuv[1]);
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const uv = tile.uv(s * 0.5 * sgn, 0.5 + c * 0.5);
    geo.v(xo, cy + c * r, cz + s * r, sgn, 0, 0, 0xffffff, uv[0], uv[1]);
  }
  for (let i = 0; i < seg; i++) geo.triN(c0, c0 + 1 + i, c0 + 2 + i, sgn, 0, 0);
}

// flat-sided box with softened edges, textured by the same projections as the shell
function crate(geo, x0, x1, y0, y1, z0, z1, uv, e = 0.03) {
  const rg = (z, k) => [[x0 + e, y0 + k, z], [x1 - e, y0 + k, z], [x1 - k, y0 + e, z], [x1 - k, y1 - e, z], [x1 - e, y1 - k, z], [x0 + e, y1 - k, z], [x0 + k, y1 - e, z], [x0 + k, y0 + e, z]];
  geo.loft([rg(z0, e), rg(z0 + e, 0), rg(z1 - e, 0), rg(z1, e)], 0xffffff, { capA: true, capB: true, uv });
}

export function buildVehicleGeometry(name, art, hi) {
  const S = SPECS[name], T = art.tiles[name], sw = art.sw;
  const geo = new Geo();
  const L = S.L, hw = S.W / 2;
  const uv = (x, y, z, nx, ny, nz) => {
    const s = z + L / 2;
    if (nz > 0.30 && Math.abs(nx) < 0.82) return T.rear.uv(x, y);
    if (ny > 0.55) return T.top.uv(x, s);
    if (ny < -0.7) return [sw.dark[0], sw.dark[1]];
    if (nz < -0.5 && Math.abs(nx) < 0.7) return ny > 0.2 ? T.top.uv(x, s) : [sw.paint[0], sw.paint[1]];
    return (x > 0 && T.sideR ? T.sideR : T.side).uv(s, y);
  };
  const bodyHalf = S.kind === 'truck' ? S.cabW / 2 : hw;
  geo.loft(S.prof.map((st) => ring(S, st, hi, bodyHalf)), 0xffffff, { capA: true, capB: true, uv });

  if (S.kind === 'truck') {
    const [s0, s1, y0, y1] = S.box;
    crate(geo, -hw, hw, y0, y1, s0 - L / 2, s1 - L / 2, uv);
    // chassis and tail board (carries the painted lamps, plate and mud flaps)
    geo.box(-0.8, 0.45, 1.6 - L / 2, 0.8, y0, L / 2 - 0.08, 0x0c0c0d, 'tk', sw.plain);
    const a = T.rear.uv(-hw, 0.14), b = T.rear.uv(hw, y0);
    geo.quad([-hw, 0.14, L / 2 - 0.02], [hw, 0.14, L / 2 - 0.02], [hw, y0, L / 2 - 0.02], [-hw, y0, L / 2 - 0.02], 0xffffff, [a[0], a[1], b[0], b[1]]);
  }
  if (S.kind === 'bus' && hi) crate(geo, -0.9, 0.9, 3.12, 3.36, 2.2, 4.9, () => [sw.gloss[0], sw.gloss[1]]);
  if (S.taxi) {
    const a = art.taxiT.uv(-0.22, 0), b = art.taxiT.uv(0.22, 0.15), y0 = S.H - 0.01, y1 = S.H + 0.13, zs = -0.02;
    geo.box(-0.2, y0, zs - 0.07, 0.2, y1, zs + 0.07, 0xd8cfae, 'bkf', sw.emit);
    geo.quad([-0.2, y0, zs + 0.07], [0.2, y0, zs + 0.07], [0.2, y1, zs + 0.07], [-0.2, y1, zs + 0.07], 0xffffff, [a[0], a[1], b[0], b[1]]);
    geo.quad([0.2, y0, zs - 0.07], [-0.2, y0, zs - 0.07], [-0.2, y1, zs - 0.07], [0.2, y1, zs - 0.07], 0xffffff, [a[0], a[1], b[0], b[1]]);
  }
  if (hi && S.kind !== 'bus') {
    // door mirrors
    const ms = S.glass[0] + 0.12 - L / 2, my = S.prof.find((p) => p[0] >= S.glass[0])[2] + 0.06;
    for (const sg of [-1, 1]) geo.ellipsoid(sg * (bodyHalf + 0.06), my + 0.045, ms, 0.085, 0.052, 0.04, 0x161618, 6, 4, { uv: () => [sw.gloss[0], sw.gloss[1]] });
  }
  // wheels
  const seg = hi ? 14 : 7, ww = S.kind === 'bus' || S.kind === 'truck' ? 0.30 : 0.21;
  const wt = art.wheels[S.kind === 'bus' || S.kind === 'truck' ? 1 : 0];
  for (const ax of S.axles) for (const sg of [-1, 1]) wheel(geo, sg * (hw - ww / 2 - 0.005), S.wheelR, ax - L / 2, S.wheelR, ww, sg, seg, wt, sw.dark);
  const g = geo.build(true, false);
  g.userData.tris = geo.tris;
  return g;
}

// ---------------------------------------------------------------- near level of detail
const lerp = (a, b, t) => a + (b - a) * t;

// The side profile with its corners rounded off (quadratic blend around every interior station), so the
// roof line, screen bases and deck edges curve instead of kinking. Stays within about 2 cm of the painted outline.
function profSmooth(S, s) {
  const p = S.prof, n = p.length;
  if (s <= p[0][0]) return p[0].slice(1);
  if (s >= p[n - 1][0]) return p[n - 1].slice(1);
  let i = 1; while (p[i][0] < s) i++;
  const rad = (j) => (j <= 0 || j >= n - 1 ? 0 : Math.min(0.14, 0.42 * Math.min(p[j][0] - p[j - 1][0], p[j + 1][0] - p[j][0])));
  const at = (a, b, sv) => { const t = (sv - a[0]) / (b[0] - a[0]); return [1, 2, 3, 4].map((k) => a[k] + (b[k] - a[k]) * t); };
  const corner = (j) => {
    const d = rad(j), c = p[j], A = at(p[j - 1], c, c[0] - d), B = at(c, p[j + 1], c[0] + d), u = (s - (c[0] - d)) / (2 * d);
    return [0, 1, 2, 3].map((k) => (1 - u) * (1 - u) * A[k] + 2 * u * (1 - u) * c[k + 1] + u * u * B[k]);
  };
  const a = p[i - 1], b = p[i];
  if (s < a[0] + rad(i - 1)) return corner(i - 1);
  if (s > b[0] - rad(i)) return corner(i);
  return at(a, b, s);
}

// wheel-arch opening height above the road at station s (0 outside the arches)
function archAt(S, s, s0, s1) {
  for (const ax of S.axles) {
    const Ra = S.wheelR + 0.07, d = s - ax;
    if (ax - Ra < s0 + 0.02 || ax + Ra > s1 - 0.02) continue;          // axle not under this shell (truck rear axle)
    if (Math.abs(d) < Ra - 1e-4) return S.wheelR + Math.sqrt(Ra * Ra - d * d);
  }
  return 0;
}

// stations for the near shell: rounded ends, softened corners, and a fan of stations over each wheel arch
function nearStations(S) {
  const p = S.prof, s0 = p[0][0], s1 = p[p.length - 1][0], E = 0.26;
  const list = [];
  const add = (s) => { if (s < s0 - 1e-6 || s > s1 + 1e-6) return; for (const q of list) if (Math.abs(q - s) < 0.009) return; list.push(s); };
  for (const d of [0, 0.025, 0.07, 0.14, 0.24]) add(s1 - d);            // tail: what the rider looks at
  for (const d of [0, 0.07, 0.24]) add(s0 + d);
  for (const ax of S.axles) {
    const Ra = S.wheelR + 0.07;
    if (ax - Ra < s0 + 0.02 || ax + Ra > s1 - 0.02) continue;
    for (const k of [-1, -0.965, -0.80, -0.45, 0, 0.45, 0.80, 0.965, 1]) add(ax + k * Ra);
  }
  for (let j = 1; j < p.length - 1; j++) {
    const s = p[j][0];
    if (s < s0 + E || s > s1 - E) continue;
    const bend = Math.abs((p[j + 1][1] - p[j][1]) / (p[j + 1][0] - s) - (p[j][1] - p[j - 1][1]) / (s - p[j - 1][0]));
    const d = Math.min(0.14, 0.42 * Math.min(s - p[j - 1][0], p[j + 1][0] - s));
    if (bend > 0.25) { add(s - d * 0.62); add(s + d * 0.62); } else add(s);
  }
  return list.sort((a, b) => a - b);
}

// one cross-section of the near shell: 22 points (bottom centre, 10 up the right side, roof centre, 10 down the left)
function ringNear(S, s, widthHalf, s0, s1) {
  let [top, belt, wf, bot] = profSmooth(S, s);
  // plan view: quarter super-ellipse corners at both ends instead of two chamfers
  const E = 0.24, n = 2.5;
  const round = (d, wEnd) => (d >= E ? 1 : wEnd + (1 - wEnd) * Math.pow(1 - Math.pow(1 - d / E, n), 1 / n));
  wf = Math.max(wf, s1 - s < s - s0 ? round(s1 - s, S.prof[S.prof.length - 1][3]) : round(s - s0, S.prof[0][3]));
  const car = S.kind === 'car';
  const z = s - S.L / 2, wb = widthHalf * wf;
  const g = Math.min(Math.max((top - belt) / 0.3, 0), 1);
  const wr = wb - 0.035 - S.tumble * (top - belt);
  const inset = car ? 0.045 : 0.012, bulge = car ? 0.012 : 0.0;
  const mix = (a, b) => [lerp(a[0], b[0], g), lerp(a[1], b[1], g)];
  const x6 = wb - inset - 0.02 * g;
  const half = [
    [wb * 0.80, bot],                                                      // 1 underside edge
    [wb - 0.012, bot + 0.05],                                              // 2 sill
    [wb + bulge, bot + 0.50 * (belt - bot)],                               // 3 body side, slightly barrelled
    [wb + 0.003, belt - 0.085],                                            // 4
    [wb - 0.014, belt - 0.022],                                            // 5 shoulder
    [x6, belt + 0.004],                                                    // 6 glass base / deck edge
    mix([wb - inset - 0.09, belt + 0.007], [lerp(x6, wr, 0.55) + 0.006, belt + 0.55 * (top - belt)]),   // 7 glass, a touch convex
    mix([wb - inset - 0.19, belt + 0.011], [wr - 0.012, top - 0.075]),     // 8 cant rail
    mix([wb - inset - 0.32, belt + 0.014], [wr - 0.075, top - 0.020]),     // 9 roof corner
    mix([wb * 0.45, belt + 0.018], [wr - 0.21, top - 0.002]),              // 10 roof edge
  ];
  let yBot = bot;
  const arch = archAt(S, s, s0, s1);
  if (arch > 0) {
    // lift the underside into a tunnel over the wheel: the body side now ends at a real arch edge
    yBot = arch;
    half[0] = [wb - 0.03, arch]; half[1] = [wb - 0.004, arch + 0.004];
    const off = [0, 0, 0.035, 0.06, 0.08, 0.095];
    for (let k = 2; k < 6; k++) half[k][1] = Math.max(half[k][1], arch + off[k]);
  }
  const crown = 0.012 + 0.02 * g;
  const pts = [[0, yBot, z]];
  for (const q of half) pts.push([q[0], q[1], z]);
  pts.push([0, Math.max(top, half[9][1]) + crown, z]);
  for (let i = half.length - 1; i >= 0; i--) pts.push([-half[i][0], half[i][1], z]);
  return pts;
}

// lathed wheel: rounded tyre, rim lip and a recessed rim face carrying the painted wheel
function wheelNear(geo, cx, cy, cz, r, w, sgn, seg, tile, sw) {
  const xo = cx + sgn * w / 2;
  const tyre = [[0.0, 0.66 * r, 1, 0], [0.012, 0.80 * r, 0.97, 0.24], [0.004, 0.94 * r, 0.72, 0.69], [-0.032, r, 0.22, 0.975], [-(w - 0.02), r, -0.2, 0.98]];
  const lathe = (prof, col, uv) => {
    const base = geo.n, K = prof.length;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      for (const [ao, rad, na, nr] of prof) geo.v(xo + sgn * ao, cy + c * rad, cz + s * rad, sgn * na, c * nr, s * nr, col, uv[0], uv[1]);
    }
    for (let i = 0; i < seg; i++) for (let k = 0; k < K - 1; k++) {
      const p = base + i * K + k, q = p + K;
      const nx = geo.nor[p * 3] + geo.nor[(q + 1) * 3], ny = geo.nor[p * 3 + 1] + geo.nor[(q + 1) * 3 + 1], nz = geo.nor[p * 3 + 2] + geo.nor[(q + 1) * 3 + 2];
      geo.triN(p, q, p + 1, nx, ny, nz); geo.triN(p + 1, q, q + 1, nx, ny, nz);
    }
  };
  lathe(tyre, 0x1a1a1b, sw.plain);
  const rr = 0.625 * r, deep = -0.03;
  lathe([[0.0, 0.66 * r, 0.5, -0.86], [deep, rr, 0.5, -0.86]], 0x9a9ea2, sw.gloss);          // rim lip
  const cuv = tile.uv(0, 0.5);
  const c0 = geo.v(xo + sgn * deep, cy, cz, sgn, 0, 0, 0xffffff, cuv[0], cuv[1]);
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const uv = tile.uv(s * 0.345 * sgn, 0.5 + c * 0.345);
    geo.v(xo + sgn * deep, cy + c * rr, cz + s * rr, sgn, 0, 0, 0xffffff, uv[0], uv[1]);
  }
  for (let i = 0; i < seg; i++) geo.triN(c0, c0 + 1 + i, c0 + 2 + i, sgn, 0, 0);
}

// Close-up mesh for one vehicle type (used only for the few vehicles within about 14 m of the bike).
export function buildNearVehicleGeometry(name, art) {
  const S = SPECS[name], T = art.tiles[name], sw = art.sw;
  const geo = new Geo();
  const L = S.L, hw = S.W / 2;
  const sw2 = (k) => [sw[k][0], sw[k][1]];
  // texture projection chosen from the true face normal (same rules as the simpler shells)
  const proj = (x, y, z, nx, ny, nz) => {
    const s = z + L / 2;
    if (nz > 0.30 && Math.abs(nx) < 0.82) return T.rear.uv(x, y);
    if (ny > 0.55) return T.top.uv(x, s);
    if (ny < -0.7) return sw2('dark');
    if (nz < -0.5 && Math.abs(nx) < 0.7) return ny > 0.2 ? T.top.uv(x, s) : sw2('paint');
    return (x > 0 && T.sideR ? T.sideR : T.side).uv(s, y);
  };
  const bodyHalf = S.kind === 'truck' ? S.cabW / 2 : hw;
  const s0 = S.prof[0][0], s1 = S.prof[S.prof.length - 1][0];
  const st = nearStations(S);
  const rings = st.map((s) => ringNear(S, s, bodyHalf, s0, s1));
  const K = rings[0].length;
  // true face normals per quad (i = station span, j = point span), oriented outwards
  const fN = [];
  for (let i = 0; i < rings.length - 1; i++) {
    const row = [];
    for (let j = 0; j < K; j++) {
      const a = rings[i][j], b = rings[i][(j + 1) % K], c = rings[i + 1][(j + 1) % K], d = rings[i + 1][j];
      const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const mx = (a[0] + b[0] + c[0] + d[0]) / 4, my = (a[1] + b[1] + c[1] + d[1]) / 4 - (S.H * 0.45);
      if (nx * mx + ny * my < 0 && Math.abs(nz) < 0.9) { nx = -nx; ny = -ny; nz = -nz; }
      row.push([nx, ny, nz]);
    }
    fN.push(row);
  }
  // fix the sign of mostly fore-aft normals (nose and tail tapers) from the direction the shell narrows
  for (let i = 0; i < fN.length; i++) for (let j = 0; j < K; j++) {
    const n = fN[i][j];
    if (Math.abs(n[2]) >= 0.9) { const mid = (st[i] + st[i + 1]) / 2 > (s0 + s1) / 2 ? 1 : -1; if (n[2] * mid < 0) { n[0] = -n[0]; n[1] = -n[1]; n[2] = -n[2]; } }
  }
  geo.loft(rings, 0xffffff, {
    capA: true, capB: true,
    uv: (x, y, z, nx, ny, nz, i, j) => {
      if (i < 0) return proj(x, y, z, nx, ny, nz);                       // end caps
      if (j === 0 || j === K - 1) return sw2('dark');                    // underside and arch tunnels
      const n = fN[i][j];
      return proj(x, y, z, n[0], n[1], n[2]);
    },
  });

  const heavy = S.kind === 'bus' || S.kind === 'truck';
  if (S.kind === 'truck') {
    const [bs0, bs1, y0, y1] = S.box;
    crate(geo, -hw, hw, y0, y1, bs0 - L / 2, bs1 - L / 2, (x, y, z, nx, ny, nz) => proj(x, y, z, nx, ny, nz));
    geo.box(-0.8, 0.45, 1.6 - L / 2, 0.8, y0, L / 2 - 0.08, 0x0c0c0d, 'tk', sw.plain);
    const a = T.rear.uv(-hw, 0.14), b = T.rear.uv(hw, y0);
    geo.quad([-hw, 0.14, L / 2 - 0.02], [hw, 0.14, L / 2 - 0.02], [hw, y0, L / 2 - 0.02], [-hw, y0, L / 2 - 0.02], 0xffffff, [a[0], a[1], b[0], b[1]]);
    // underride bar, side guard rails and the fuel tank
    geo.box(-hw + 0.04, 0.50, L / 2 - 0.05, hw - 0.04, 0.60, L / 2 + 0.03, 0x232527, '', sw.gloss);
    for (const sg of [-1, 1]) {
      geo.box(sg * (hw - 0.03) - 0.02, 0.50, 1.95 - L / 2, sg * (hw - 0.03) + 0.02, 0.58, S.axles[1] - S.wheelR - 0.2 - L / 2, 0x3a3d40, '', sw.gloss);
      geo.box(sg * (hw - 0.03) - 0.02, 0.74, 1.95 - L / 2, sg * (hw - 0.03) + 0.02, 0.82, S.axles[1] - S.wheelR - 0.2 - L / 2, 0x3a3d40, '', sw.gloss);
    }
    geo.cyl([-hw + 0.30, 0.60, 2.4 - L / 2], [-hw + 0.30, 0.60, 3.3 - L / 2], 0.24, 0.24, 10, 0x4a4d50, true, sw.gloss);
  }
  if (S.kind === 'bus') {
    crate(geo, -0.9, 0.9, 3.12, 3.36, 2.2, 4.9, () => sw2('gloss'));
    crate(geo, -0.7, 0.7, 3.12, 3.30, -3.4, -1.9, () => sw2('gloss'));
    // long-arm mirrors at the front corners
    for (const sg of [-1, 1]) {
      geo.cyl([sg * (hw - 0.05), 2.55, -L / 2 + 0.25], [sg * (hw + 0.26), 2.40, -L / 2 + 0.12], 0.02, 0.02, 5, 0x151517, false, sw.gloss);
      geo.ellipsoid(sg * (hw + 0.28), 2.22, -L / 2 + 0.12, 0.05, 0.20, 0.09, 0x121214, 8, 4, { uv: () => sw2('gloss') });
    }
  }
  if (S.taxi) {
    const a = art.taxiT.uv(-0.22, 0), b = art.taxiT.uv(0.22, 0.15), y0 = S.H - 0.01, y1 = S.H + 0.13, zs = -0.02;
    crate(geo, -0.2, 0.2, y0, y1, zs - 0.07, zs + 0.07, () => sw2('emit'));
    geo.quad([-0.19, y0 + 0.012, zs + 0.072], [0.19, y0 + 0.012, zs + 0.072], [0.19, y1 - 0.012, zs + 0.072], [-0.19, y1 - 0.012, zs + 0.072], 0xffffff, [a[0], a[1], b[0], b[1]]);
    geo.quad([0.19, y0 + 0.012, zs - 0.072], [-0.19, y0 + 0.012, zs - 0.072], [-0.19, y1 - 0.012, zs - 0.072], [0.19, y1 - 0.012, zs - 0.072], 0xffffff, [a[0], a[1], b[0], b[1]]);
  }
  if (S.kind !== 'bus') {
    // door mirrors: body-colour housing on a stalk, glass facing back
    const ms = S.glass[0] + 0.12 - L / 2, my = profSmooth(S, S.glass[0] + 0.12)[1] + 0.07;
    for (const sg of [-1, 1]) {
      const mx = sg * (bodyHalf + 0.085);
      geo.box(sg * (bodyHalf - 0.04) - 0.03, my - 0.012, ms - 0.03, sg * (bodyHalf + 0.05) + 0.03, my + 0.02, ms + 0.03, 0x131315, '', sw.plain);
      geo.ellipsoid(mx, my + 0.05, ms, 0.10, 0.062, 0.05, 0xffffff, 8, 5, { uv: () => sw2('paintGloss') });
      geo.quad([mx - 0.078, my + 0.012, ms + 0.047], [mx + 0.078, my + 0.012, ms + 0.047], [mx + 0.078, my + 0.092, ms + 0.047], [mx - 0.078, my + 0.092, ms + 0.047], 0x3a4450, sw.glass);
    }
  }
  if (S.kind === 'car' || S.kind === 'van') {
    const r = S.rear;
    // tail-lamp housings: lens blocks standing proud of the tailgate and filling the rounded corners
    if (r && r.lamp) {
      const [x0, x1, y0, y1] = r.lamp;
      for (const sg of [-1, 1]) {
        const xa = sg * (x0 + 0.012), xb = sg * Math.min(x1 + 0.004, hw - 0.012);
        crate(geo, Math.min(xa, xb), Math.max(xa, xb), y0 + 0.012, y1 - 0.012, L / 2 - 0.22, L / 2 + 0.016, (x, y, z, nx, ny, nz) => {
          if (Math.abs(nx) > 0.5) return (x > 0 && T.sideR ? T.sideR : T.side).uv(Math.min(z + L / 2, L - 0.02), Math.min(Math.max(y, y0 + 0.03), y1 - 0.03));
          return T.rear.uv(sg * Math.min(Math.max(sg * x, x0 + 0.03), x1 - 0.03), Math.min(Math.max(y, y0 + 0.03), y1 - 0.03));
        }, 0.014);
      }
    }
    // roof rails
    if (S.rails) {
      const stn = S.prof.filter((q) => q[1] - q[2] > 0.3), rf = stn[0][0] + 0.2, rb = stn[stn.length - 1][0] - 0.15;
      for (const sg of [-1, 1]) {
        const pts = [];
        for (let k = 0; k <= 4; k++) { const s = lerp(rf, rb, k / 4), pr = profSmooth(S, s); pts.push([sg * (hw - 0.22 - S.tumble * (pr[0] - pr[1])), pr[0] + (k === 0 || k === 4 ? 0.0 : 0.055), s - L / 2]); }
        geo.tube(pts, [0.017], 5, 0x1b1c1e, { uv: () => sw2('gloss') });
      }
    }
    // spoiler lip over the rear screen (hatchbacks, people carriers, off-roaders)
    const roofEnd = S.prof.filter((q) => q[1] - q[2] > 0.3).pop();
    if (roofEnd && r && r.wiper) {
      const zs = roofEnd[0] - L / 2, ys = roofEnd[1];
      crate(geo, -hw + 0.24, hw - 0.24, ys - 0.012, ys + 0.03, zs - 0.10, zs + 0.11, (x, y, z, nx, ny, nz) => (ny < -0.5 ? sw2('dark') : sw2('paint')));
      const ya = profSmooth(S, roofEnd[0] - 0.35)[0] + 0.028;
      geo.box(-0.025, ya, zs - 0.42, 0.025, ya + 0.035, zs - 0.28, 0x121314, 'b', sw.gloss);              // aerial pod
    }
    // exhaust tip under the bumper
    const ex = hw * (TYPE_NAMES.indexOf(name) % 2 ? 0.55 : -0.55);
    geo.cyl([ex, r.bumperTop - 0.30, L / 2 - 0.16], [ex, r.bumperTop - 0.305, L / 2 + 0.012], 0.034, 0.038, 8, 0x8a8e92, false, sw.gloss);
    geo.cyl([ex, r.bumperTop - 0.305, L / 2 + 0.006], [ex, r.bumperTop - 0.305, L / 2 - 0.05], 0.03, 0.03, 8, 0x050505, true, sw.plain);
    // mud flaps behind the rear wheels
    for (const sg of [-1, 1]) geo.box(sg * (hw - 0.13) - 0.10, S.wheelR * 0.45, S.axles[1] + S.wheelR + 0.075 - L / 2, sg * (hw - 0.13) + 0.10, S.wheelR + 0.10, S.axles[1] + S.wheelR + 0.09 - L / 2, 0x070708, '', sw.plain);
  }
  // wheels, set 3 cm inside the arches
  const ww = heavy ? 0.30 : 0.215, wt = art.wheels[heavy ? 1 : 0];
  for (const ax of S.axles) for (const sg of [-1, 1]) wheelNear(geo, sg * (hw - ww / 2 - 0.03), S.wheelR, ax - L / 2, S.wheelR, ww, sg, 14, wt, sw);
  const g = geo.build(true, false);
  g.userData.tris = geo.tris;
  return g;
}
