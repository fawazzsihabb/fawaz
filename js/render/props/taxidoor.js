// The stopped taxi's rear door on the road side: a panel cut from the taxi's own side art, hinged at its
// front edge, plus the dark door opening with the back seat behind it. Two draw calls, two taxis at most.
import { litMaterial, disposeAll, buildGeo, clamp01, NOUV } from './kit.js';

const CAP = 2;
const TAXI_TINT = [0.74, 0.47, 0.04];

export function create(ctx) {
  const T = ctx.THREE, D = ctx.consts.DOOR, S = ctx.SPECS.taxi, { Geo } = ctx.util;
  const side = ctx.art.tiles.taxi.sideR || ctx.art.tiles.taxi.side, sw = ctx.art.sw;
  const hinge = S.L / 2 - D.hingeDs;                               // metres from the nose
  // body side at height y, relative to wid/2 (the glasshouse leans in above the belt line)
  const STN = [[D.y0, -0.012], [0.56, 0], [0.86, 0], [0.925, -0.048], [1.13, -0.080], [1.33, -0.115]];
  const rows = STN.length;
  // the roof falls away towards the back, so the last upper corner is cut lower
  const topAt = (z, y) => Math.min(y, 1.35 - 0.10 * Math.max(0, z / D.len - 0.55));

  // ---- panel: local origin on the hinge line, +x outwards, +z towards the tail
  const p = new Geo(), W = 0xffffff, TH = 0.055;
  const U = (z, y) => side.uv(hinge + z, y);
  const cols = 3, zAt = (i) => 0.008 + (D.len - 0.016) * i / cols;
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols; i++) {
    const za = zAt(i), zb = zAt(i + 1), [y0, x0] = STN[j], [y1, x1] = STN[j + 1];
    const P = [[x0, topAt(zb, y0), zb], [x0, topAt(za, y0), za], [x1, topAt(za, y1), za], [x1, topAt(zb, y1), zb]];
    const l = Math.hypot(y1 - y0, x1 - x0), nx = (y1 - y0) / l, ny = -(x1 - x0) / l;
    const id = P.map((q) => { const u = U(q[2], q[1]); return p.v(q[0] + 0.006, q[1], q[2], nx, ny, 0, W, u[0], u[1]); });
    p.triN(id[0], id[1], id[2], nx, ny, 0); p.triN(id[0], id[2], id[3], nx, ny, 0);
  }
  // inside of the door (what a rider coming up behind sees): paint frame, grey trim card, arm rest, glass
  const inner = (z0, z1, y0, y1, c, uv, off = 0) => {
    const xOf = (y) => { for (let j = 1; j < rows; j++) if (y <= STN[j][0]) { const a = STN[j - 1], b = STN[j]; return a[1] + (b[1] - a[1]) * (y - a[0]) / (b[0] - a[0]); } return STN[rows - 1][1]; };
    const q = [[xOf(y0) - TH - off, topAt(z0, y0), z0], [xOf(y0) - TH - off, topAt(z1, y0), z1], [xOf(y1) - TH - off, topAt(z1, y1), z1], [xOf(y1) - TH - off, topAt(z0, y1), z0]];
    const id = q.map((v) => p.v(v[0], v[1], v[2], -1, 0, 0, c, uv[0], uv[1]));
    p.triN(id[0], id[1], id[2], -1, 0, 0); p.triN(id[0], id[2], id[3], -1, 0, 0);
  };
  const Z1 = D.len - 0.008;
  inner(0.008, Z1, D.y0, 0.90, W, sw.paint); inner(0.008, Z1, 0.90, 1.33, W, sw.paint);
  inner(0.06, Z1 - 0.06, D.y0 + 0.05, 0.87, 0x6e675c, sw.plain, 0.012);
  inner(0.10, Z1 - 0.12, 0.96, 1.27, 0x2a3a48, sw.glass, 0.012);
  inner(0.10, Z1 - 0.14, 0.66, 0.72, 0xb8ad98, sw.plain, 0.05);
  inner(0.12, Z1 - 0.30, 0.42, 0.52, 0x2c2925, sw.plain, 0.03);
  // trailing edge with a red marker lamp, and the lower edge
  const ex = (y, k) => { let a = STN[0]; for (const s of STN) if (s[0] <= y + 1e-6) a = s; return a[1] + (k ? 0.006 : -TH); };
  for (let j = 0; j < rows - 1; j++) {
    const y0 = topAt(Z1, STN[j][0]), y1 = topAt(Z1, STN[j + 1][0]);
    p.quad([ex(STN[j][0], 0), y0, Z1], [ex(STN[j][0], 1), y0, Z1], [ex(STN[j + 1][0], 1), y1, Z1], [ex(STN[j + 1][0], 0), y1, Z1], W, sw.paint);
  }
  p.box(-TH + 0.006, 0.50, Z1, 0.0, 0.80, Z1 + 0.006, 0xff1408, 'f', sw.emit);
  p.box(-TH - 0.022, 0.40, Z1 - 0.24, -TH - 0.012, 0.47, Z1 - 0.06, 0xff2a10, 'r', sw.emit);
  const pg = p.build(true, false); pg.userData.tris = p.tris;
  const tint = new T.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(T.DynamicDrawUsage);
  const lit = new T.InstancedBufferAttribute(new Float32Array(CAP), 1).setUsage(T.DynamicDrawUsage);
  for (let i = 0; i < CAP; i++) { tint.setXYZW(i, TAXI_TINT[0], TAXI_TINT[1], TAXI_TINT[2], 1); }
  pg.setAttribute('aTint', tint); pg.setAttribute('aLit', lit);

  // ---- opening on the body: dark cabin, back seat, sill light; origin at the hinge too
  const a = new Geo(), N = NOUV;
  const strip = (z0, z1, y0, y1, c, em, off) => {
    const xOf = (y) => { for (let j = 1; j < rows; j++) if (y <= STN[j][0]) { const q = STN[j - 1], b = STN[j]; return q[1] + (b[1] - q[1]) * (y - q[0]) / (b[0] - q[0]); } return STN[rows - 1][1]; };
    a.emit = em;
    const ys = [y0]; for (const s of STN) if (s[0] > y0 + 0.01 && s[0] < y1 - 0.01) ys.push(s[0]); ys.push(y1);
    for (let j = 0; j < ys.length - 1; j++) { const x0 = xOf(ys[j]) + off, x1 = xOf(ys[j + 1]) + off; a.quad([x0, topAt(z1, ys[j]), z1], [x0, topAt(z0, ys[j]), z0], [x1, topAt(z0, ys[j + 1]), z0], [x1, topAt(z1, ys[j + 1]), z1], c, N); }
    a.emit = 0;
  };
  strip(0.0, D.len, D.y0 + 0.02, 1.33, 0x0b0908, 0, 0.010);
  strip(0.06, D.len - 0.05, 0.62, 1.28, 0x6a4a2a, 0.5, 0.014);       // lit far trim
  strip(0.24, D.len - 0.05, 0.60, 0.76, 0x8a5a34, 0.65, 0.017);      // seat cushion
  strip(0.60, D.len - 0.05, 0.76, 1.16, 0xa06a3c, 0.65, 0.017);      // seat back
  strip(0.06, D.len - 0.05, 1.20, 1.28, 0xffe2b0, 1.0, 0.018);       // roof lamp seen through the gap
  const amat = litMaterial(ctx, { emit: 0 });
  const mk = (geo, mat, order) => {
    const m = new T.InstancedMesh(geo, mat, CAP);
    m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.frustumCulled = false; m.renderOrder = order; m.count = 0; m.visible = false;
    ctx.scene.add(m); return m;
  };
  const panel = mk(pg, ctx.vehicleMaterial, 5), hole = mk(buildGeo(ctx, a), amat, 5);
  const _m = new T.Matrix4(), _b = new T.Matrix4(), _r = new T.Matrix4();
  const DT = ctx.consts.DT;

  return {
    update(state, view) {
      const vs = state.vehicles;
      let n = 0, cabin = 0;
      for (let i = 0; i < vs.length && n < CAP; i++) {
        const v = vs[i];
        if (!v.cabin && !(v.doorSide !== 0 && v.doorOpen > 0.01)) continue;
        const s = v.s + v.v * view.alpha * DT;
        if (!view.visible(s)) continue;
        const z = view.zOf(s), x = v.x + (v.vx || 0) * view.alpha * DT, open = clamp01(v.doorOpen || 0);
        const ahead = s - view.sBike;
        if (v.cabin || open > 0.01) {
          cabin = 1;
          const tell = 1 + 2.6 * (1 - open);                        // strongest while the door is only ajar: that is the warning
          ctx.glow.add(x + 0.10, 1.12, z + 0.9, 1.0, 0.50, 0.32, 0.13, 0.4);                                // through the back window
          ctx.glow.add(x + v.wid / 2 - 0.02, 1.24, z + 0.45, 1.5 - 0.5 * open, 0.85 * tell, 0.54 * tell, 0.22 * tell, 1.6 / tell);     // roof lamp, out of the gap
        }
        if (v.doorSide !== 0 && open > 0.01) {
          const sg = v.doorSide;
          _b.makeRotationY(-(v.yaw || 0)); _b.setPosition(x, 0, z);
          _b.multiply(_r.makeTranslation(sg * v.wid / 2, 0, -D.hingeDs));
          if (sg < 0) _b.multiply(_r.makeScale(-1, 1, 1));
          _b.toArray(hole.instanceMatrix.array, n * 16);
          _m.copy(_b).multiply(_r.makeRotationY(Math.asin(open)));
          _m.toArray(panel.instanceMatrix.array, n * 16);
          lit.array[n] = ahead > 1 && ahead < 40 ? 0.9 * (1 - ahead / 48) : 0;
          ctx.pools.add(x + sg * (v.wid / 2 + 0.6), z + 0.6, 1.1, 0.9, -Math.PI / 2 * sg, 1.6 * open);
          if (open > 0.3) ctx.shadows.add(x + sg * (v.wid / 2 + D.reach * open * 0.5), z - D.hingeDs + 0.05, D.reach * open * 0.55, 0.22, 0, 0.6);
          n++;
        }
      }
      amat.uniforms.uPEmit.value = cabin * 1.9;
      panel.count = hole.count = n; panel.visible = hole.visible = n > 0;
      if (n) { panel.instanceMatrix.needsUpdate = hole.instanceMatrix.needsUpdate = true; lit.needsUpdate = true; }
    },
    dispose() { disposeAll(ctx, [panel, hole, amat]); },              // vehicleMaterial belongs to the renderer
  };
}
