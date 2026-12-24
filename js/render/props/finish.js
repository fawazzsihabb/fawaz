// The finish: a warmly lit shop doorway in the left shopfront row, light spilling over the sidewalk and
// kerb, a painted loading bay on the road and the customer who waves, then steps to the kerb.
//   draw calls: shopfront + customer (1, five part matrices) + decals (1: bay paint, light spill, door light on the wet
//   lane, and the soft amber light column over the arrow sign that marks the stop from far off, even in heavy rain)
//   glows: doorway, lantern, and eight chase bulbs on the arrow sign that hangs out over the sidewalk (the far-off landmark)
import { litMaterial, addMesh, buildGeo, partMarker, disposeAll, fitText, clamp01, smooth01, NOUV } from './kit.js';

const TW = 512, TH = 512;
// texture regions (px): sign board, hanging banner (name runs down it), interior, window, awning cloth
const R_SIGN = [0, 0, 512, 128], R_BANNER = [0, 132, 160, 380], R_ROOM = [164, 132, 204, 380], R_WIN = [372, 132, 136, 220], R_AWN = [372, 356, 136, 60];
// arrow sign: 1.3 m wide, 3.09 m tall (the lower 0.8 m is the arrow head), square to the traffic
const ARROW = { x0: -9.45, x1: -8.15, y0: 3.72, yb: 4.52, y1: 6.81, z: 2.12 };
const uvOf = (r, e = 1.5) => [(r[0] + e) / TW, 1 - (r[1] + r[3] - e) / TH, (r[0] + r[2] - e) / TW, 1 - (r[1] + e) / TH];

const THEMES = [
  { wall: '#f3e6c8', ink: '#7a1f16', accent: '#c9482c', cloth: ['#b8402c', '#f1e6cc'] },
  { wall: '#e9f0ee', ink: '#12506a', accent: '#1f86a8', cloth: ['#1e6f8c', '#eef2ec'] },
  { wall: '#f6e7b8', ink: '#2f5a22', accent: '#e58a1c', cloth: ['#3f7a34', '#f4e9c6'] },
  { wall: '#f1e2c6', ink: '#5a3312', accent: '#b9862e', cloth: ['#8a5a22', '#f1e2c6'] },
  { wall: '#f5ead8', ink: '#8a1c3a', accent: '#d8a02a', cloth: ['#a22a46', '#f5ead8'] },
  { wall: '#ece6f0', ink: '#2c2a5e', accent: '#c9a23a', cloth: ['#3a3878', '#eee8d8'] },
];

function paint(g, rng, name, theme) {
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#20160e'; g.fillRect(0, 0, TW, TH);
  const region = (r, fn) => { g.save(); g.beginPath(); g.rect(r[0], r[1], r[2], r[3]); g.clip(); g.translate(r[0], r[1]); fn(r[2], r[3]); g.restore(); };
  // sign board: painted timber board, name in a clean bold face, thin keyline
  region(R_SIGN, (w, h) => {
    g.fillStyle = theme.wall; g.fillRect(0, 0, w, h);
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(255,255,255,0.20)'); gr.addColorStop(1, 'rgba(120,70,20,0.22)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = theme.accent; g.lineWidth = 5; g.strokeRect(9, 9, w - 18, h - 18);
    g.strokeStyle = theme.ink; g.lineWidth = 1.5; g.strokeRect(16, 16, w - 32, h - 32);
    g.fillStyle = theme.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    const words = name.toUpperCase();
    fitText(g, words, w / 2, h / 2 + 3, w - 60, 54, 'Georgia, "Times New Roman", serif');
  });
  // arrow sign: dark panel, the name running down it, an amber arrow head pointing at the door, bulbs round the edge
  region(R_BANNER, (w, h) => {
    const hb = h * (ARROW.y1 - ARROW.yb) / (ARROW.y1 - ARROW.y0);          // body height in px; the arrow head is below it
    g.fillStyle = '#0c0f14'; g.fillRect(0, 0, w, h);
    g.fillStyle = theme.cloth[0]; g.fillRect(6, 6, w - 12, hb - 8);
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(6, 6, w - 12, hb - 8);
    g.strokeStyle = '#ffd98a'; g.lineWidth = 3; g.strokeRect(13, 13, w - 26, hb - 22);
    g.save(); g.translate(w / 2 + 3, hb / 2 + 4); g.rotate(Math.PI / 2);
    g.fillStyle = '#fff3d6'; g.textAlign = 'center'; g.textBaseline = 'middle';
    fitText(g, name.toUpperCase(), 0, 0, hb - 56, 74, '"Arial Narrow", Arial, Helvetica, sans-serif');
    g.restore();
    g.fillStyle = '#ffb52e'; g.beginPath(); g.moveTo(4, hb + 2); g.lineTo(w - 4, hb + 2); g.lineTo(w / 2, h - 3); g.closePath(); g.fill();
    g.fillStyle = '#7a3a06'; g.beginPath(); g.moveTo(34, hb + 14); g.lineTo(w - 34, hb + 14); g.lineTo(w / 2, h - 34); g.closePath(); g.fill();
    g.fillStyle = '#ffe6ae'; g.beginPath(); g.moveTo(56, hb + 24); g.lineTo(w - 56, hb + 24); g.lineTo(w / 2, h - 58); g.closePath(); g.fill();
    g.fillStyle = '#fff6d8';
    for (let y = 16; y < hb - 6; y += 22) for (const x of [9.5, w - 9.5]) { g.beginPath(); g.arc(x, y, 3.6, 0, 7); g.fill(); }
  });
  // the room behind the door: warm light, shelves along the back, a counter, a hanging lamp
  region(R_ROOM, (w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#ffe2a6'); gr.addColorStop(0.55, '#f2b866'); gr.addColorStop(1, '#a9682c');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let s = 0; s < 4; s++) {
      const y = 46 + s * 44;
      g.fillStyle = 'rgba(96,52,20,0.9)'; g.fillRect(14, y + 30, w - 28, 5);
      for (let x = 20; x < w - 30;) {
        const bw = rng.range(10, 26), bh = rng.range(14, 28);
        g.fillStyle = rng.pick(['#8e3a22', '#d9a441', '#5d7a3a', '#f4e2b8', '#b9642c', '#3f6a7a', '#e8c98a', '#7a4a2a']);
        g.beginPath(); g.roundRect(x, y + 30 - bh, bw, bh, 3); g.fill();
        x += bw + rng.range(2, 7);
      }
    }
    g.fillStyle = '#6a3c18'; g.fillRect(0, h * 0.70, w, h * 0.30);                                      // counter
    g.fillStyle = '#8a5424'; g.fillRect(0, h * 0.70, w, 9);
    g.fillStyle = 'rgba(40,20,8,0.35)'; for (let x = 18; x < w; x += 46) g.fillRect(x, h * 0.74, 3, h * 0.26);
    const lg = g.createRadialGradient(w / 2, 26, 2, w / 2, 26, 120); lg.addColorStop(0, 'rgba(255,250,225,1)'); lg.addColorStop(0.25, 'rgba(255,226,160,0.55)'); lg.addColorStop(1, 'rgba(255,210,130,0)');
    g.fillStyle = lg; g.fillRect(0, 0, w, h);
    g.fillStyle = '#3a2412'; g.fillRect(w / 2 - 1, 0, 2, 16); g.beginPath(); g.moveTo(w / 2 - 18, 26); g.lineTo(w / 2 + 18, 26); g.lineTo(w / 2 + 8, 14); g.lineTo(w / 2 - 8, 14); g.closePath(); g.fill();
    const vg = g.createLinearGradient(0, 0, w, 0); vg.addColorStop(0, 'rgba(60,24,6,0.55)'); vg.addColorStop(0.16, 'rgba(60,24,6,0)'); vg.addColorStop(0.84, 'rgba(60,24,6,0)'); vg.addColorStop(1, 'rgba(60,24,6,0.55)');
    g.fillStyle = vg; g.fillRect(0, 0, w, h);
  });
  // shop window: lit, a half curtain, things on the sill
  region(R_WIN, (w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#ffe7b0'); gr.addColorStop(1, '#e09a48');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,246,220,0.75)'; g.fillRect(0, 0, w, h * 0.30);
    for (let x = 0; x < w; x += 9) { g.fillStyle = 'rgba(190,120,50,0.25)'; g.fillRect(x, 0, 3, h * 0.30); }
    for (let x = 10; x < w - 14;) { const bw = rng.range(14, 28), bh = rng.range(24, 60); g.fillStyle = rng.pick(['#7a3a1e', '#4f6a3a', '#b9642c', '#3f5a6a', '#8a5a2a']); g.beginPath(); g.roundRect(x, h - 10 - bh, bw, bh, 5); g.fill(); x += bw + rng.range(4, 10); }
    g.fillStyle = '#2c1a0e'; g.fillRect(0, h - 10, w, 10); g.fillRect(w / 2 - 3, 0, 6, h); g.fillRect(0, h * 0.42, w, 5);
    g.strokeStyle = '#2c1a0e'; g.lineWidth = 10; g.strokeRect(0, 0, w, h);
  });
  // awning cloth: broad stripes
  region(R_AWN, (w, h) => {
    for (let i = 0; i < 8; i++) { g.fillStyle = theme.cloth[i % 2]; g.fillRect(i * w / 8, 0, w / 8 + 1, h); }
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,0.25)'); gr.addColorStop(0.5, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.18)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}

// parts: 0 fixed shopfront, 1 customer body, 2 customer's road-side arm (waves), 3 door leaf, 4 customer's other arm
function buildFront(ctx) {
  const { Geo } = ctx.util;
  const g = new Geo(), pm = partMarker(g);
  const XW = -9.78, XF = -9.60;                         // wall plane, front face of the shopfront
  const timber = 0x2f4a44, trim = 0x1d2f2b, stone = 0x8c867a, wood = 0x3a2616;
  const uS = uvOf(R_SIGN), uB = uvOf(R_BANNER), uR = uvOf(R_ROOM), uW = uvOf(R_WIN), uA = uvOf(R_AWN);
  const N = NOUV;
  // quad on a wall facing +x: z from za (viewer's left = larger z... the wall is seen from the road) to zb, y0..y1
  const wallQuad = (x, zHi, zLo, y0, y1, c, uv) => g.quad([x, y0, zHi], [x, y0, zLo], [x, y1, zLo], [x, y1, zHi], c, uv);

  pm.set(0);
  // surround: piers, head, plinth
  for (const [za, zb] of [[1.2, 2.3], [-2.3, -1.2]]) g.box(XW, 0.17, za, XF, 3.2, zb, timber, 'bl', N);
  g.box(XW, 3.2, -2.3, XF, 4.55, 2.3, timber, 'bl', N);
  g.box(XW, 4.55, -2.4, XF + 0.10, 4.68, 2.4, trim, 'bl', N);                      // cornice
  g.box(XW, 0.17, -2.3, XF + 0.04, 0.55, -1.2, trim, 'bl', N); g.box(XW, 0.17, 1.2, XF + 0.04, 0.55, 2.3, trim, 'bl', N);
  // the lit room seen through the opening, door frame, transom
  g.emit = 0.85; wallQuad(XW + 0.03, 1.2, -1.2, 0.17, 3.2, 0xffffff, uR); g.emit = 0;
  for (const z of [1.2, -1.2]) g.box(XF - 0.10, 0.17, z - 0.07, XF + 0.035, 3.2, z + 0.07, wood, 'bl', N);
  g.box(XF - 0.10, 3.06, -1.2, XF + 0.035, 3.2, 1.2, wood, 'l', N);
  g.box(XF - 0.06, 2.62, -1.2, XF + 0.01, 2.70, 1.2, wood, 'l', N);
  g.box(XF - 0.04, 2.70, -0.03, XF, 3.06, 0.03, wood, 'l', N);
  // windows either side
  for (const zc of [1.75, -1.75]) {
    g.emit = 0.8; wallQuad(XF + 0.006, zc + 0.42, zc - 0.42, 1.0, 2.55, 0xffffff, uW); g.emit = 0;
    g.box(XF, 0.93, zc - 0.5, XF + 0.07, 1.0, zc + 0.5, stone, 'l', N);            // sill
  }
  // sign board on the fascia, in a dark frame
  g.box(XF, 3.42, -1.72, XF + 0.035, 4.38, 1.72, trim, 'l', N);
  g.emit = 0.62; wallQuad(XF + 0.04, 1.64, -1.64, 3.49, 4.31, 0xffffff, uS); g.emit = 0;
  // step, mat
  g.box(XF, 0.17, -1.35, XF + 0.42, 0.235, 1.35, stone, 'bl', N);
  g.quad([XF + 0.46, 0.176, 0.55], [XF + 1.06, 0.176, 0.55], [XF + 1.06, 0.176, -0.55], [XF + 0.46, 0.176, -0.55], 0x4a2a1c, N);
  // awning: sloping cloth, valance, underside, two arms
  const ax0 = XF + 0.02, ax1 = XF + 1.42, ay0 = 3.34, ay1 = 2.92, az = 1.75;
  g.quad([ax1, ay1, az], [ax1, ay1, -az], [ax0, ay0, -az], [ax0, ay0, az], 0xffffff, [uA[0], uA[1], uA[2], uA[3]]);
  g.quad([ax1, ay1 - 0.24, az], [ax1, ay1 - 0.24, -az], [ax1, ay1, -az], [ax1, ay1, az], 0xffffff, [uA[0], uA[1], uA[2], uA[1] + (uA[3] - uA[1]) * 0.3]);
  g.quad([ax0, ay0 - 0.02, -az], [ax1, ay1 - 0.02, -az], [ax1, ay1 - 0.02, az], [ax0, ay0 - 0.02, az], 0x8a5a36, N);     // underside catches the door light
  for (const z of [az, -az]) {
    const s = z > 0 ? 1 : -1;
    const a = [ax0, ay0, z], b = [ax1, ay1, z], c = [ax1, ay1 - 0.24, z], d = [ax0, ay1 - 0.24, z];
    if (s > 0) g.quad(d, c, b, a, 0xb9a48a, N); else g.quad(a, b, c, d, 0xb9a48a, N);
    g.cyl([XF, ay1 - 0.5, z * 0.96], [ax1, ay1 - 0.04, z * 0.96], 0.016, 0.016, 4, 0x24282a, false, N);
  }
  // arrow sign on two brackets, square to the traffic so it reads from far down the road
  const A = ARROW, bh = (A.y1 - A.yb) / (A.y1 - A.y0), vb = uB[3] - (uB[3] - uB[1]) * bh, um = (uB[0] + uB[2]) / 2, xm = (A.x0 + A.x1) / 2;
  for (const y of [A.y1 - 0.25, A.yb + 0.25]) g.cyl([XW, y, A.z - 0.05], [A.x0 + 0.1, y, A.z - 0.05], 0.03, 0.03, 5, 0x24282a, false, N);
  g.box(A.x0 - 0.03, A.yb, A.z - 0.10, A.x1 + 0.03, A.y1 + 0.03, A.z - 0.005, 0x14171a, 'k', N);
  g.emit = 0.9;
  g.quad([A.x0, A.yb, A.z], [A.x1, A.yb, A.z], [A.x1, A.y1, A.z], [A.x0, A.y1, A.z], 0xffffff, [uB[0], vb, uB[2], uB[3]]);
  { const i0 = g.v(A.x0, A.yb, A.z, 0, 0, 1, 0xffffff, uB[0], vb), i1 = g.v(xm, A.y0, A.z, 0, 0, 1, 0xffffff, um, uB[1]), i2 = g.v(A.x1, A.yb, A.z, 0, 0, 1, 0xffffff, uB[2], vb); g.tri(i0, i1, i2); }
  g.emit = 0;
  { const i0 = g.v(A.x0, A.yb, A.z - 0.10, 0, 0, -1, 0x14171a, -1, 0), i1 = g.v(xm, A.y0, A.z - 0.10, 0, 0, -1, 0x14171a, -1, 0), i2 = g.v(A.x1, A.yb, A.z - 0.10, 0, 0, -1, 0x14171a, -1, 0); g.tri(i0, i2, i1); }
  // lantern under the awning by the door
  g.cyl([XF + 0.95, ay1 + 0.1, 1.38], [XF + 0.95, 2.56, 1.38], 0.006, 0.006, 3, 0x24282a, false, N);
  g.emit = 1; g.ellipsoid(XF + 0.95, 2.44, 1.38, 0.13, 0.16, 0.13, 0xffd28a, 7, 4, { uv: () => [-1, 0] }); g.emit = 0;
  // potted plants
  for (const z of [1.62, -1.62]) {
    g.cyl([XF + 0.34, 0.17, z], [XF + 0.34, 0.55, z], 0.15, 0.20, 7, 0x8a4a2c, true, N);
    g.ellipsoid(XF + 0.34, 0.95, z, 0.30, 0.46, 0.30, 0x35502c, 6, 4, { uv: () => [-1, 0], warp: (p, i, j) => [p[0] + 0.05 * Math.sin(j * 2.1 + i), p[1], p[2] + 0.05 * Math.cos(j * 1.7 + i * 2)] });
  }
  // near door leaf stays shut (frame bars over the lit room)
  const leaf = (z0, z1) => {
    const x0 = XF - 0.045, x1 = XF - 0.005, lo = Math.min(z0, z1), hi = Math.max(z0, z1);
    g.box(x0, 0.19, lo, x1, 2.62, lo + 0.085, wood, '', N); g.box(x0, 0.19, hi - 0.085, x1, 2.62, hi, wood, '', N);
    g.box(x0, 2.50, lo, x1, 2.62, hi, wood, '', N); g.box(x0, 0.19, lo, x1, 0.62, hi, wood, '', N);
    g.box(x0, 1.20, lo, x1, 1.27, hi, wood, '', N);
    g.box(x1, 1.0, hi - 0.16, x1 + 0.05, 1.32, hi - 0.13, 0xb89a4a, '', N);        // handle
  };
  leaf(0.01, 1.13);
  pm.set(3);
  leaf(-1.13, -0.01);

  // ---- customer, standing at the origin facing +z (towards the traffic that rides up)
  pm.set(1);
  const skin = 0x8a5a3c, shirt = 0xd8452c, apron = 0xf1e8d4, trousers = 0x27303c, hair = 0x1c1512, shoe = 0x15120f;
  const U = () => [-1, 0];
  for (const s of [-1, 1]) {
    g.tube([[s * 0.10, 0.05, 0.0], [s * 0.095, 0.46, 0.01], [s * 0.09, 0.90, 0.0]], [[0.058, 0.062], [0.066, 0.07], [0.082, 0.085]], 6, trousers, { uv: U });
    g.ellipsoid(s * 0.10, 0.04, 0.045, 0.055, 0.04, 0.12, shoe, 5, 3, { uv: U });
  }
  // torso with an apron bib on the front; apron skirt wrapped round the hips
  const seg = 8, front = (j) => j >= 1 && j <= 2;          // ring points whose quads face +z
  g.tube([[0, 0.88, 0], [0, 1.06, 0.005], [0, 1.26, 0], [0, 1.40, -0.005], [0, 1.47, -0.01]], [[0.165, 0.11], [0.17, 0.118], [0.185, 0.118], [0.175, 0.10], [0.07, 0.06]], seg,
    (i, j) => (front(j) && i < 2 ? apron : shirt), { uv: U });
  g.tube([[0, 0.52, 0.01], [0, 0.70, 0.01], [0, 0.90, 0.005], [0, 0.97, 0.0]], [[0.20, 0.135], [0.195, 0.13], [0.18, 0.122], [0.172, 0.116]], seg, apron, { uv: U, caps: false });
  g.cyl([0, 1.45, -0.005], [0, 1.53, 0], 0.048, 0.045, 6, skin, false, N);
  g.ellipsoid(0, 1.625, 0.005, 0.092, 0.112, 0.10, skin, 8, 5, { uv: U });
  g.ellipsoid(0, 1.668, -0.022, 0.100, 0.095, 0.105, hair, 8, 4, { uv: U });
  g.ellipsoid(0, 1.60, -0.10, 0.07, 0.07, 0.06, hair, 6, 3, { uv: U });       // bun
  // arms hang from shoulders at the part origin; the family swings them
  const arm = () => {
    g.tube([[0, 0, 0], [0.0, -0.28, 0.012], [0.0, -0.53, 0.035]], [0.053, 0.045, 0.037], 6, (i) => (i < 1 ? shirt : skin), { uv: U });
    g.ellipsoid(0.0, -0.60, 0.04, 0.043, 0.075, 0.03, skin, 5, 3, { uv: U });
  };
  pm.set(2); arm();
  pm.set(4); arm();
  return buildGeo(ctx, g, pm.done());
}

function decalMaterial(ctx) {
  const T = ctx.THREE;
  return ctx.mkMat({
    uniforms: { uPBay: { value: new T.Vector4(-5.65, -4.3, -4, 4) }, uPSpill: { value: 0.5 }, uPBeam: { value: 1 }, uPGlow: { value: 0 }, uPWet: { value: 0 } },
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: T.DoubleSide,
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
    vs: /* glsl */`
      attribute float aKind; uniform vec4 uPBay; uniform float uPBeam;
      varying vec2 vQ; varying float vKind; varying vec4 vFog; varying vec3 vW; varying vec3 vL;
      void main(){
        vec3 p = position;
        if (aKind > 2.5) {
          // light column: a ribbon turned to the camera, never thinner than a few pixels
          vec4 mv = viewMatrix * vec4(bendWorld((modelMatrix * vec4(position.xy * vec2(0.0, 1.0) + vec2(${((ARROW.x0 + ARROW.x1) / 2).toFixed(2)}, 0.0), ${ARROW.z.toFixed(2)}, 1.0)).xyz), 1.0);
          float dist = -mv.z;
          mv.x += position.x * max(0.55, dist * 0.013);
          vFog = vec4(0.0); vKind = aKind; vW = vec3(0.0); vQ = uv;
          vL = vec3(1.0, 0.60, 0.20) * uPBeam * smoothstep(12.0, 42.0, dist) * (1.0 - smoothstep(200.0, 290.0, dist));
          gl_Position = projectionMatrix * mv; return;
        }
        if (aKind < 0.5) p = vec3(mix(uPBay.x, uPBay.y, position.x), 0.012, mix(uPBay.z, uPBay.w, position.z));
        vec3 wp = (modelMatrix * vec4(p, 1.0)).xyz;
        vec3 b = bendWorld(wp);
        vFog = fogAt(b); vKind = aKind; vW = wp;
        vQ = aKind < 0.5 ? vec2(p.x - uPBay.x, p.z - uPBay.z) : uv;
        vec3 up = vec3(0.0, 1.0, 0.0);
        vL = ambient(up) + lampAt(wp, up);
        gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
      }`,
    fs: /* glsl */`
      uniform sampler2D uNoise; uniform vec4 uPBay; uniform float uPSpill, uPGlow, uPWet;
      varying vec2 vQ; varying float vKind; varying vec4 vFog; varying vec3 vW; varying vec3 vL;
      void main(){
        if (vKind < 0.5) {
          // loading bay: outline box and diagonal hatching in worn road paint
          vec2 size = vec2(uPBay.y - uPBay.x, uPBay.w - uPBay.z);
          vec2 e = min(vQ, size - vQ);
          float aa = fwidth(vQ.y) * 1.2 + 0.004;
          float edge = 1.0 - smoothstep(0.15 - aa, 0.15 + aa, min(e.x, e.y));
          float d = (vQ.x + vQ.y) * 0.7071;
          float hatch = 1.0 - smoothstep(0.085 - aa, 0.085 + aa, abs(mod(d, 0.60) - 0.30));
          float inside = step(0.0, min(e.x, e.y));
          float n = texture2D(uNoise, vW.xz * 0.9).g * 0.6 + texture2D(uNoise, vW.xz * 3.1).a * 0.4;
          float wear = smoothstep(0.18, 0.55, n);
          float a = max(edge, hatch * 0.85) * (0.6 + 0.4 * wear);
          a = max(a, 0.20 * smoothstep(0.03, 0.16, aa)) * inside;       // far away the lines merge into a yellow box
          vec3 c = vec3(0.92, 0.70, 0.14) * (0.8 + 0.3 * n) * (vL + vec3(0.05, 0.04, 0.025));
          c = mix(c, vFog.rgb, vFog.a);
          // reflective paint: it throws the headlights back, so the box reads through dusk and rain
          c += vec3(1.0, 0.70, 0.12) * uPGlow * max(edge, 0.45) * (1.0 - 0.45 * vFog.a);
          gl_FragColor = vec4(c * a, a);
        } else if (vKind > 2.5) {
          float e = 1.0 - vQ.x * vQ.x;
          gl_FragColor = vec4(vL * e * e * (0.35 * exp(-vQ.y * 2.2) + 0.65 * exp(-vQ.y * 7.0)) * smoothstep(0.0, 0.05, vQ.y) * (1.0 - vQ.y), 0.0);
        } else if (vKind > 1.5) {
          // the lit doorway mirrored in the wet lane: a long warm streak running from the kerb out across the road
          float wetK = uPWet, n = texture2D(uNoise, vW.xz * vec2(0.45, 1.3)).g, n2 = texture2D(uNoise, vW.xz * vec2(0.23, 0.62)).r;
          float s = abs(vQ.y) / (0.62 + 0.38 * vQ.x);
          float g = exp(-s * s * 3.6) * pow(1.0 - vQ.x, 1.6) * smoothstep(0.0, 0.03, vQ.x) * (0.62 + 0.45 * smoothstep(0.15, 0.85, n * 0.4 + n2 * 0.6));
          gl_FragColor = vec4(vec3(1.0, 0.56, 0.20) * g * wetK * uPSpill * 0.95 * (1.0 - vFog.a), 0.0);
        } else {
          // door light on the paving: a fan opening from the doorway, fading towards the kerb
          float out_ = vQ.x, side = abs(vQ.y);
          float fan = 1.0 - smoothstep(0.55, 1.0, side / (0.36 + 0.64 * out_));
          float fall = (1.0 - smoothstep(0.25, 1.0, out_)) * smoothstep(0.0, 0.05, out_);
          float n = 0.8 + 0.4 * texture2D(uNoise, vW.xz * 0.6).r;
          vec3 c = vec3(1.0, 0.60, 0.24) * fan * fan * (0.25 + 0.75 * fall) * (1.0 - smoothstep(0.62, 1.0, out_)) * uPSpill * n * (1.0 - vFog.a);
          gl_FragColor = vec4(c, 0.0);
        }
      }`,
  });
}

function decalGeometry(T) {
  // kind 0: unit quad stretched to the bay by uniforms; kind 1: light fan on the sidewalk (uv.x 0 at the door .. 1 beyond the kerb) and on the road
  const pos = [], uv = [], kind = [], idx = [];
  const quad = (p, u, k) => { const b = pos.length / 3; for (let i = 0; i < 4; i++) { pos.push(...p[i]); uv.push(...u[i]); kind.push(k); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  quad([[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [[0, 0], [1, 0], [1, 1], [0, 1]], 0);
  const X0 = -9.6, XK = -5.95, X1 = -4.0, ZH = 4.2, f = (x) => (x - X0) / (X1 - X0);
  quad([[X0, 0.181, ZH], [XK, 0.181, ZH], [XK, 0.181, -ZH], [X0, 0.181, -ZH]], [[0, 1], [f(XK), 1], [f(XK), -1], [0, -1]], 1);       // sidewalk
  quad([[XK, 0.181, ZH], [-5.70, 0.181, ZH], [-5.70, 0.181, -ZH], [XK, 0.181, -ZH]], [[f(XK), 1], [f(-5.7), 1], [f(-5.7), -1], [f(XK), -1]], 1);   // kerb stone
  quad([[-5.70, 0.014, ZH], [X1, 0.014, ZH], [X1, 0.014, -ZH], [-5.70, 0.014, -ZH]], [[f(-5.7), 1], [1, 1], [1, -1], [f(-5.7), -1]], 1);   // gutter
  // kind 2: door light on the wet lane (uv.x 0 at the kerb .. 1 far out); kind 3: the light column over the arrow sign
  quad([[-5.70, 0.014, 2.6], [2.6, 0.014, 4.4], [2.6, 0.014, -2.6], [-5.70, 0.014, -2.6]], [[0, 1], [1, 1], [1, -1], [0, -1]], 2);
  quad([[-1, ARROW.y1 + 0.05, 0], [1, ARROW.y1 + 0.05, 0], [1, ARROW.y1 + 17, 0], [-1, ARROW.y1 + 17, 0]], [[-1, 0], [1, 0], [1, 1], [-1, 1]], 3);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('aKind', new T.BufferAttribute(new Float32Array(kind), 1));
  g.setIndex(idx);
  return g;
}

export function create(ctx) {
  const T = ctx.THREE, F = ctx.consts.FINISH;
  const [canvas, g2d] = ctx.util.makeCanvas(TW, TH);
  paint(g2d, new ctx.util.RNG(3), 'Open late', THEMES[0]);
  const tex = ctx.util.canvasTex(canvas, { name: 'finish', aniso: 8 });
  const mat = litMaterial(ctx, { tex, parts: 5, emit: 3.2 });
  const front = addMesh(ctx, buildFront(ctx), mat, 1);
  const dmat = decalMaterial(ctx);
  const decals = addMesh(ctx, decalGeometry(T), dmat, 1.5);
  const parts = mat.uniforms.uPart.value, pl = mat.uniforms.uPLp.value, plc = mat.uniforms.uPLc.value;
  const _a = new T.Matrix4(), _b = new T.Matrix4();
  const XF = -9.60;

  dmat.forceSinglePass = true;
  return {
    reset(orderInfo) {
      const id = (orderInfo && orderInfo.orderId) || 1;
      const name = (orderInfo && orderInfo.customer) || 'Open late';
      paint(g2d, new ctx.util.RNG(id * 131 + 7), name, THEMES[(id - 1 + THEMES.length * 8) % THEMES.length]);
      tex.needsUpdate = true;
    },
    update(state, view) {
      let door = null, bay = null, cust = null;
      const props = state.props;
      for (let i = 0; i < props.length; i++) { const p = props[i]; if (p.kind === 'door') door = p; else if (p.kind === 'bay') bay = p; else if (p.kind === 'customer') cust = p; }
      if (!door || !view.visible(door.s, 12)) { front.visible = decals.visible = false; return; }
      const z = view.zOf(door.s), open = clamp01(door.open || 0);
      front.visible = decals.visible = true;
      front.matrix.makeTranslation(0, 0, z); decals.matrix.makeTranslation(0, 0, z);

      // door leaf: ajar while waiting, wide open on delivery
      const ang = (0.16 + 1.5 * smooth01(open));
      parts[3].makeTranslation(XF - 0.025, 0, -1.13).multiply(_a.makeRotationY(ang)).multiply(_a.makeTranslation(-(XF - 0.025), 0, 1.13));
      // customer
      if (cust) {
        const wave = clamp01(cust.wave || 0), out = clamp01(cust.out || 0), t = view.time;
        const bob = (wave * 0.012 + out * 0.01) * Math.sin(t * 5.2);
        const yaw = 0.45 + 0.85 * out;                                      // turns from the traffic to the bike at the kerb
        parts[1].makeTranslation(cust.x, 0.17 + Math.abs(bob), -(cust.s - door.s)).multiply(_a.makeRotationY(yaw));
        if (out > 0.01) parts[1].multiply(_a.makeRotationX(0.10 * out));    // leans in to take the crates
        // road-side arm: up and waving, then both arms reach forward for the load
        const up = wave * (1 - out), swing = Math.sin(t * 7.6);
        _b.makeTranslation(0.215, 1.385, 0);
        _b.multiply(_a.makeRotationZ(up * (2.62 + 0.36 * swing) + (1 - up) * 0.06));
        _b.multiply(_a.makeRotationX(-out * 1.15 - up * 0.12));
        parts[2].copy(parts[1]).multiply(_b);
        _b.makeTranslation(-0.215, 1.385, 0);
        _b.multiply(_a.makeRotationZ(-0.06 - 0.25 * up));
        _b.multiply(_a.makeRotationX(-out * 1.15));
        parts[4].copy(parts[1]).multiply(_b);
      } else { parts[1].makeScale(0, 0, 0); parts[2].makeScale(0, 0, 0); parts[4].makeScale(0, 0, 0); }

      // light: the room spills more as the door opens
      const lit = 0.55 + 0.45 * open, flick = 1 + 0.03 * Math.sin(view.time * 9.0);
      mat.uniforms.uPEmit.value = 3.4 * lit;
      pl[0].set(XF + 0.75, 2.0, z, 2.6); plc[0].set(2.6 * lit, 1.65 * lit, 0.75 * lit);
      pl[1].set(XF + 0.95, 2.44, z + 1.38, 1.3); plc[1].set(1.3, 0.85, 0.4);
      const wet = clamp01((state.rain.wetness - 0.35) / 0.65), dark = clamp01(state.light.t * 1.2);
      dmat.uniforms.uPWet.value = clamp01((state.rain.wetness - 0.20) / 0.80);
      dmat.uniforms.uPSpill.value = (0.42 + 0.55 * open + 0.16 * dark) * flick;
      const ahead = door.s - view.sBike, pulse = view.reducedMotion ? 1 : 0.88 + 0.12 * Math.sin(view.time * 2.6);
      dmat.uniforms.uPBeam.value = (0.62 + 0.50 * wet) * pulse * clamp01((ahead + 2) / 10);
      dmat.uniforms.uPGlow.value = (0.16 + 0.16 * dark + 0.22 * wet) * (view.reducedMotion ? 1 : 0.9 + 0.1 * Math.sin(view.time * 4.0));
      if (bay) dmat.uniforms.uPBay.value.set(bay.x0, bay.x1, -(bay.s1 - door.s), -(bay.s0 - door.s));

      // glows: strong from far (this is the landmark), eased close up so the shopfront is not washed out
      const cam = view.camera.position, dist = Math.hypot(cam.x - XF, cam.z - z);
      const near = 0.6 + 0.4 * clamp01((dist - 6) / 20);
      const gl = ctx.glow, k = lit * near;
      gl.add(XF + 0.35, 1.75, z, 3.8 + 1.6 * open, 2.6 * k, 1.6 * k, 0.66 * k, 1.5);              // doorway
      gl.add(XF + 0.95, 2.44, z + 1.38, 1.3, 2.4 * near, 1.6 * near, 0.7 * near, 0.5);              // lantern
      // chase bulbs running down both edges of the arrow sign to its tip
      for (let i = 0; i < 4; i++) {
        const y = ARROW.y1 - 0.25 - i * 0.62, ph = view.time * 1.6 - i * 0.25;
        const on = view.reducedMotion ? 1 : 0.35 + 0.65 * smooth01(1.6 - 3.2 * Math.abs((ph - Math.floor(ph)) - 0.5));
        const xa = i < 3 ? ARROW.x0 : ARROW.x0 + 0.22, xb = i < 3 ? ARROW.x1 : ARROW.x1 - 0.22;
        gl.add(xa, y, z + ARROW.z + 0.03, 0.9, 3.4 * on, 2.1 * on, 0.7 * on, 0.5);
        gl.add(xb, y, z + ARROW.z + 0.03, 0.9, 3.4 * on, 2.1 * on, 0.7 * on, 0.5);
      }
      // warm wash on the road inside the bay
      ctx.pools.add((F.bayX0 + F.bayX1) / 2 - 0.2, z, 3.2, 1.9, Math.PI / 2, 1.4 * (0.4 + 0.6 * open));
    },
    dispose() { disposeAll(ctx, [front, decals, mat, dmat, tex]); },
  };
}
