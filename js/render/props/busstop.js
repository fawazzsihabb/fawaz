// Bus shelters: up to two, one instanced draw call. The end panel that faces the traffic is a lit poster box
// and the stop flag at the kerb is lit too, so the stop is a landmark from far down the road.
import { litMaterial, buildGeo, disposeAll, fitText, NOUV } from './kit.js';

const TW = 256, TH = 256;
const R_AD = [0, 0, 146, 214], R_FLAG = [150, 0, 64, 96], R_MAP = [150, 100, 100, 112], R_FASCIA = [0, 218, 256, 36];
const uvOf = (r, e = 1) => [(r[0] + e) / TW, 1 - (r[1] + r[3] - e) / TH, (r[0] + r[2] - e) / TW, 1 - (r[1] + e) / TH];

function paint(g) {
  g.fillStyle = '#10181c'; g.fillRect(0, 0, TW, TH);
  const region = (r, fn) => { g.save(); g.beginPath(); g.rect(r[0], r[1], r[2], r[3]); g.clip(); g.translate(r[0], r[1]); fn(r[2], r[3]); g.restore(); };
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // poster: an invented lime soda
  region(R_AD, (w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#0f8f86'); bg.addColorStop(0.6, '#3cc79a'); bg.addColorStop(1, '#f3e27a');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,250,210,0.35)'; g.beginPath(); g.arc(w / 2, h * 0.58, 62, 0, 7); g.fill();
    // glass with ice and a slice of lime
    g.fillStyle = 'rgba(240,255,235,0.9)'; g.beginPath(); g.moveTo(44, 76); g.lineTo(102, 76); g.lineTo(94, 176); g.lineTo(52, 176); g.closePath(); g.fill();
    g.fillStyle = '#9fd63a'; g.beginPath(); g.moveTo(47, 96); g.lineTo(99, 96); g.lineTo(92.5, 172); g.lineTo(53.5, 172); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.65)'; for (const [x, y] of [[58, 104], [76, 116], [62, 132]]) { g.save(); g.translate(x + 8, y + 8); g.rotate(x * 0.3); g.fillRect(-8, -8, 16, 16); g.restore(); }
    g.fillStyle = '#4f9a1e'; g.beginPath(); g.arc(103, 78, 20, 0, 7); g.fill(); g.fillStyle = '#e9f7b0'; g.beginPath(); g.arc(103, 78, 16, 0, 7); g.fill();
    g.strokeStyle = '#8ec63f'; g.lineWidth = 3; for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g.beginPath(); g.moveTo(103, 78); g.lineTo(103 + Math.cos(a) * 15, 78 + Math.sin(a) * 15); g.stroke(); }
    g.fillStyle = '#ffffff'; fitText(g, 'MIRABU', w / 2, 34, w - 20, 38);
    g.fillStyle = '#17493f'; fitText(g, 'lime soda, ice cold', w / 2, h - 18, w - 16, 15);
  });
  // stop flag: bus pictogram and route numbers
  region(R_FLAG, (w, h) => {
    g.fillStyle = '#1257a8'; g.fillRect(0, 0, w, h); g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect(15, 12, 34, 38, 6); g.fill();
    g.fillStyle = '#1257a8'; g.fillRect(19, 18, 26, 15); g.beginPath(); g.arc(22, 42, 3, 0, 7); g.arc(42, 42, 3, 0, 7); g.fill();
    g.fillStyle = '#ffffff'; g.fillRect(19, 49, 6, 6); g.fillRect(39, 49, 6, 6);
    g.font = 'bold 17px Arial, Helvetica, sans-serif'; g.fillText('12 40', w / 2, 76);
  });
  // route map on the back glass
  region(R_MAP, (w, h) => {
    g.fillStyle = '#eef0ea'; g.fillRect(0, 0, w, h); g.fillStyle = '#1257a8'; g.fillRect(0, 0, w, 16);
    const line = (c, p) => { g.strokeStyle = c; g.lineWidth = 4; g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.stroke(); g.fillStyle = '#fff'; for (const q of p) { g.beginPath(); g.arc(q[0], q[1], 3, 0, 7); g.fill(); g.lineWidth = 1.5; g.stroke(); } };
    line('#d4452c', [[10, 34], [40, 34], [62, 56], [90, 56]]); line('#2f8a4a', [[14, 96], [40, 70], [62, 56], [70, 28]]); line('#d79a1c', [[24, 54], [40, 70], [78, 92]]);
  });
  region(R_FASCIA, (w, h) => {
    g.fillStyle = '#1257a8'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffffff';
    fitText(g, 'BUS  12  40', 80, h / 2 - 1, 140, 25); fitText(g, 'NIGHT 77', 208, h / 2 - 1, 84, 20); g.fillStyle = '#ffc83a'; g.fillRect(0, h - 4, w, 4);
  });
}

// low-poly waiting figure at (x, z), facing yaw; sit = on the bench
function person(ctx, g, x, z, yaw, c, sit = false) {
  const T = ctx.THREE, U = { uv: () => [-1, 0] }, y0 = 0.17;
  g.m = new T.Matrix4().makeTranslation(x, y0 - (sit ? 0.42 : 0), z).multiply(new T.Matrix4().makeRotationY(yaw));
  const hip = 0.90;
  for (const s of [-1, 1]) {
    if (sit) g.tube([[s * 0.09, hip, 0], [s * 0.10, hip + 0.01, 0.40], [s * 0.10, 0.45, 0.44]], [[0.08, 0.08], [0.07, 0.07], [0.05, 0.05]], 5, c.legs, U);
    else g.tube([[s * 0.09, 0.03, 0.02 + s * 0.05], [s * 0.09, 0.47, 0.03], [s * 0.085, hip, 0]], [[0.055, 0.08], [0.062, 0.066], [0.082, 0.085]], 5, c.legs, U);
    g.tube([[s * 0.21, 1.38, 0], [s * 0.235, 1.12, 0.03], [s * 0.15, sit ? 1.0 : 1.08, 0.24]], [[0.05, 0.05], [0.042, 0.042], [0.034, 0.034]], 5, c.top, U);
    g.ellipsoid(s * 0.185, 1.365, 0, 0.075, 0.075, 0.075, c.top, 6, 3, U);        // shoulder: closes the joint
  }
  g.tube([[0, hip - 0.04, 0], [0, 1.18, 0], [0, 1.40, -0.01], [0, 1.47, -0.01]], [[0.16, 0.11], [0.165, 0.115], [0.18, 0.10], [0.06, 0.05]], 7, c.top, U);
  g.cyl([0, 1.44, 0], [0, 1.54, 0.01], 0.045, 0.045, 5, c.skin, false, NOUV);
  g.ellipsoid(0, 1.625, 0.015, 0.088, 0.112, 0.10, c.skin, 7, 4, U);
  g.ellipsoid(0, 1.665, -0.015, 0.098, 0.092, 0.105, c.hair, 7, 3, U);
  if (c.bag) g.box(-0.13, 1.02, -0.27, 0.13, 1.40, -0.10, c.bag, '', NOUV);
  if (c.phone) { g.emit = 0.8; g.box(-0.035, 1.09, 0.25, 0.035, 1.21, 0.262, 0xbfd8ff, '', NOUV); g.emit = 0; }
  g.m = null;
}

// shelter in local coordinates: x is the world x, z = 0 at the prop's s
function buildShelter(ctx, cx) {
  const g = new ctx.util.Geo(), N = NOUV;
  const steel = 0x59636a, dark = 0x20272c, xb = cx - 0.05, xf = cx + 1.42;
  const ad = uvOf(R_AD), fl = uvOf(R_FLAG), mp = uvOf(R_MAP), fa = uvOf(R_FASCIA);
  for (const z of [-2.2, 2.2]) for (const x of [xb, xf - 0.15]) g.box(x - 0.045, 0.17, z - 0.045, x + 0.045, 2.55, z + 0.045, steel, 'bt', N);
  // roof: thin slab, light underside, strip light, lettered fascia to the road and to the traffic
  g.box(cx - 0.2, 2.68, -2.5, cx + 1.6, 2.74, 2.5, dark, 'b', N);
  g.box(cx - 0.2, 2.42, -2.5, cx - 0.16, 2.68, 2.5, dark, '', N);
  g.quad([cx - 0.2, 2.55, -2.5], [cx + 1.58, 2.55, -2.5], [cx + 1.58, 2.55, 2.5], [cx - 0.2, 2.55, 2.5], 0xb9b4a6, N);
  g.emit = 0.42;
  g.quad([cx + 1.6, 2.44, 2.5], [cx + 1.6, 2.44, -2.5], [cx + 1.6, 2.74, -2.5], [cx + 1.6, 2.74, 2.5], 0xffffff, fa);
  g.quad([cx - 0.2, 2.44, 2.5], [cx + 1.6, 2.44, 2.5], [cx + 1.6, 2.74, 2.5], [cx - 0.2, 2.74, 2.5], 0xffffff, [fa[0], fa[1], fa[0] + (fa[2] - fa[0]) * 0.62, fa[3]]);
  g.emit = 1; g.box(cx + 0.62, 2.49, -2.0, cx + 0.74, 2.545, 1.8, 0xfff0cf, 't', N); g.emit = 0;
  // back: framed glass with the route map
  g.box(xb - 0.015, 0.55, -2.15, xb + 0.015, 2.42, 2.15, 0x39505a, 'tb', N);
  for (const z of [-0.75, 0.75]) g.box(xb - 0.03, 0.5, z - 0.025, xb + 0.03, 2.5, z + 0.025, steel, 'tb', N);
  g.emit = 0.25; g.quad([xb + 0.02, 1.15, 0.55], [xb + 0.02, 1.15, -0.55], [xb + 0.02, 2.2, -0.55], [xb + 0.02, 2.2, 0.55], 0xffffff, mp); g.emit = 0;
  // bench
  g.box(cx + 0.20, 0.58, -1.75, cx + 0.62, 0.64, 1.35, 0x9a7a4c, 'b', N);
  for (const z of [-1.5, 1.1]) g.box(cx + 0.26, 0.17, z - 0.04, cx + 0.56, 0.58, z + 0.04, dark, 'bt', N);
  // poster box closing the end that faces the traffic
  g.box(cx - 0.02, 0.36, 2.24, cx + 1.24, 2.38, 2.42, 0x15191c, 'k', N);
  g.box(cx - 0.02, 0.36, 2.40, cx + 1.24, 0.44, 2.45, steel, 'f', N); g.box(cx - 0.02, 2.30, 2.40, cx + 1.24, 2.38, 2.45, steel, 'f', N);
  for (const x of [cx - 0.02, cx + 1.16]) g.box(x, 0.44, 2.40, x + 0.08, 2.30, 2.45, steel, 'f', N);
  g.emit = 0.42; g.quad([cx + 0.06, 0.44, 2.425], [cx + 1.16, 0.44, 2.425], [cx + 1.16, 2.30, 2.425], [cx + 0.06, 2.30, 2.425], 0xffffff, ad); g.emit = 0;
  // stop pole at the kerb with a lit flag
  const px = -6.0, pz = 3.4;
  g.cyl([px, 0.17, pz], [px, 3.25, pz], 0.035, 0.03, 6, steel, false, N);
  g.box(px - 0.66, 2.24, pz - 0.05, px - 0.02, 3.16, pz + 0.05, dark, 'k', N);
  g.emit = 0.5; g.quad([px - 0.64, 2.26, pz + 0.052], [px - 0.04, 2.26, pz + 0.052], [px - 0.04, 3.14, pz + 0.052], [px - 0.64, 3.14, pz + 0.052], 0xffffff, fl); g.emit = 0;
  // people
  person(ctx, g, -6.72, 1.5, 0.35, { top: 0xc8a23a, legs: 0x2a3240, skin: 0x7a4c30, hair: 0x14100e, bag: 0x3a4a6a });
  person(ctx, g, -7.25, -0.6, 1.2, { top: 0xb84a5a, legs: 0x3b2f3c, skin: 0x9a6a48, hair: 0x201612, phone: true });
  person(ctx, g, cx + 0.40, -1.1, Math.PI / 2, { top: 0x4e8a86, legs: 0x5a5348, skin: 0x6e452c, hair: 0x9a948c }, true);
  return buildGeo(ctx, g);
}

export function create(ctx) {
  const T = ctx.THREE, cx = ctx.consts.FINISH.shelterX;
  const [canvas, g2d] = ctx.util.makeCanvas(TW, TH);
  paint(g2d);
  const tex = ctx.util.canvasTex(canvas, { name: 'busstop', aniso: 8 });
  const mat = litMaterial(ctx, { tex, emit: 3.0 });
  const mesh = new T.InstancedMesh(buildShelter(ctx, cx), mat, 2);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled = false; mesh.renderOrder = 1; mesh.count = 0; mesh.visible = false;
  ctx.scene.add(mesh);
  const pl = mat.uniforms.uPLp.value, plc = mat.uniforms.uPLc.value, _m = new T.Matrix4();

  return {
    update(state, view) {
      const props = state.props;
      let n = 0;
      for (let i = 0; i < props.length && n < 2; i++) {
        const p = props[i];
        if (p.kind !== 'shelter' || !view.visible(p.s, 6)) continue;
        const z = view.zOf(p.s);
        _m.makeTranslation(0, 0, z).toArray(mesh.instanceMatrix.array, n * 16);
        pl[n].set(cx + 0.68, 2.35, z, 1.9); plc[n].set(1.7, 1.55, 1.2);
        // eased close up, full strength from far
        const d = Math.abs(p.s - view.sBike), k = 0.45 + 0.55 * Math.min(1, d / 45);
        ctx.glow.add(cx + 0.61, 1.4, z + 2.6, 3.4, 0.55 * k, 0.72 * k, 0.55 * k, 0.8);          // poster
        ctx.glow.add(-6.34, 2.7, z + 3.5, 1.8, 0.55 * k, 0.95 * k, 1.9 * k, 0.9);                 // stop flag
        ctx.glow.add(cx + 0.68, 2.45, z, 3.6, 1.5 * k, 1.3 * k, 0.9 * k, 0.6);                    // strip light
        ctx.pools.add(-5.0, z, 2.6, 1.5, Math.PI / 2, 0.8);
        n++;
      }
      for (let i = n; i < 2; i++) pl[i].set(0, -999, 0, 1);
      mesh.count = n; mesh.visible = n > 0;
      if (n) mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() { disposeAll(ctx, [mesh, mat, tex]); },
  };
}
