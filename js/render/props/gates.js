// District gates: up to two banner gantries. A steel box truss over the road carries a cloth banner with the
// district name and a string of warm bulbs. Draw calls: both trusses (1), both banners (1, swaying in the shader).
import { litMaterial, addMesh, buildGeo, partMarker, disposeAll, fitText, NOUV } from './kit.js';

const TW = 1024, TH = 256;                      // one 1024 x 128 strip per gate
const XL = -6.6, XR = 6.35, B = { x0: -5.2, x1: 5.0, y0: 5.5, y1: 6.7, z: 0.60 };
const BULBS = 10;
const CLOTH = [['#0f4f57', '#0a3a42', '#ffcf6a'], ['#7c2130', '#5c1522', '#ffd98a']];

function paintBanner(g, row, name) {
  const w = TW, h = TH / 2, [c0, c1, gold] = CLOTH[row];
  g.save(); g.translate(0, row * h); g.beginPath(); g.rect(0, 0, w, h); g.clip();
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, c0); gr.addColorStop(1, c1);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = gold; g.fillRect(0, 7, w, 4); g.fillRect(0, h - 11, w, 4);
  // a plain woven motif at both ends: stacked chevrons
  for (const s of [0, 1]) {
    g.save(); if (s) { g.translate(w, 0); g.scale(-1, 1); }
    for (let i = 0; i < 3; i++) { g.strokeStyle = gold; g.globalAlpha = 1 - i * 0.28; g.lineWidth = 9; g.beginPath(); g.moveTo(26 + i * 22, 30); g.lineTo(48 + i * 22, h / 2); g.lineTo(26 + i * 22, h - 30); g.stroke(); }
    g.restore();
  }
  g.globalAlpha = 1; g.fillStyle = '#fff6e2'; g.textAlign = 'center'; g.textBaseline = 'middle';
  fitText(g, name.toUpperCase(), w / 2, h / 2 + 4, w - 250, 84);
  g.restore();
}

function buildTruss(ctx) {
  const g = new ctx.util.Geo(), pm = partMarker(g), N = NOUV, steel = 0x6a7176, pale = 0x8f8c84;
  for (let k = 0; k < 2; k++) {
    pm.set(k);
    for (const x of [XL, XR]) {
      g.box(x - 0.20, 0.17, -0.20, x + 0.20, 8.2, 0.20, steel, 'b', N);
      g.box(x - 0.42, 0.17, -0.42, x + 0.42, 0.62, 0.42, pale, 'b', N);
      g.box(x - 0.205, 0.62, -0.205, x + 0.205, 1.5, 0.205, 0xc9a22c, 'tb', N);        // hazard-yellow sleeve at bumper height
    }
    for (const [y, z] of [[6.78, -0.45], [6.78, 0.45], [8.05, -0.45], [8.05, 0.45]]) g.box(XL, y - 0.06, z - 0.06, XR, y + 0.06, z + 0.06, steel, 'lr', N);
    const n = 9, dx = (XR - XL) / n;
    for (let i = 0; i < n; i++) {
      const a = XL + i * dx, b = a + dx, up = i % 2;
      for (const z of [-0.45, 0.45]) g.cyl([a, up ? 6.78 : 8.05, z], [b, up ? 8.05 : 6.78, z], 0.035, 0.035, 4, steel, false, N);
      if (i) g.cyl([a, 6.78, -0.45], [a, 6.78, 0.45], 0.03, 0.03, 4, steel, false, N);
    }
    // banner rods and lashings
    for (const y of [B.y1 + 0.02, B.y0 - 0.0]) g.box(B.x0 - 0.12, y - 0.022, B.z - 0.03, B.x1 + 0.12, y + 0.022, B.z - 0.01, 0x2a2f33, 'f', N);
    for (const x of [B.x0 - 0.08, -0.1, B.x1 + 0.08]) g.box(x - 0.02, B.y0 - 0.02, B.z - 0.05, x + 0.02, 8.05, B.z - 0.03, 0x2a2f33, 'fb', N);
    g.emit = 1;
    for (let i = 0; i < BULBS; i++) { const x = B.x0 + 0.3 + i * (B.x1 - B.x0 - 0.6) / (BULBS - 1); g.box(x - 0.045, 6.80, B.z, x + 0.045, 6.91, B.z + 0.09, 0xffd08a, '', N); }
    g.emit = 0;
  }
  return buildGeo(ctx, g, pm.done());
}

function bannerGeometry(T) {
  const pos = [], uv = [], gate = [], idx = [], NX = 14, NY = 2;
  for (let k = 0; k < 2; k++) {
    const base = pos.length / 3;
    for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
      pos.push(B.x0 + (B.x1 - B.x0) * i / NX, B.y0 + (B.y1 - B.y0) * j / NY, B.z);
      uv.push(0.002 + 0.996 * i / NX, (k ? 0 : 0.5) + 0.008 + 0.484 * j / NY); gate.push(k);
    }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = base + j * (NX + 1) + i, b = a + NX + 1; idx.push(a, a + 1, b + 1, a, b + 1, b); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('aGate', new T.BufferAttribute(new Float32Array(gate), 1));
  g.setIndex(idx);
  return g;
}

export function create(ctx) {
  const T = ctx.THREE;
  const [canvas, g2d] = ctx.util.makeCanvas(TW, TH);
  paintBanner(g2d, 0, 'District'); paintBanner(g2d, 1, 'District');
  const tex = ctx.util.canvasTex(canvas, { name: 'gates', aniso: 8 });
  const tmat = litMaterial(ctx, { parts: 2, emit: 5 });
  const truss = addMesh(ctx, buildTruss(ctx), tmat, 1);
  const bmat = ctx.mkMat({
    uniforms: { uTex: { value: tex }, uPGateZ: { value: new T.Vector2() }, uPWind: { value: 0 } }, side: T.DoubleSide,
    vs: /* glsl */`
      attribute float aGate; uniform vec2 uPGateZ; uniform float uPWind;
      varying vec2 vUv; varying vec4 vFog; varying vec3 vL;
      void main(){
        float ph = position.x * 0.95 + uTime * (1.5 + 1.2 * uPWind) + aGate * 2.0;
        float loose = 1.0 - pow(abs(position.y - 6.1) / 0.6, 2.0);                       // held by a rod top and bottom, bellies in between
        float amp = (0.05 + 0.16 * uPWind) * loose;
        float gz = aGate < 0.5 ? uPGateZ.x : uPGateZ.y;
        vec3 wp = vec3(position.xy, position.z + gz + amp * (sin(ph) + 0.5 * sin(ph * 2.3 + 1.0)) + amp * 0.8);
        vec3 n = normalize(vec3(-amp * 1.6 * (cos(ph) + 1.1 * cos(ph * 2.3 + 1.0)), 0.0, 1.0));
        vec3 b = bendWorld(wp);
        vUv = uv; vFog = fogAt(b);
        // the bulbs above wash the top of the cloth
        float wash = smoothstep(5.5, 6.7, position.y);
        vL = ambient(n) + lampAt(wp, n) + vec3(1.0, 0.72, 0.38) * (0.25 + 0.75 * wash * wash) * (0.75 + 0.35 * n.x);
        gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
      }`,
    fs: /* glsl */`
      uniform sampler2D uTex; varying vec2 vUv; varying vec4 vFog; varying vec3 vL;
      void main(){
        vec3 t = texture2D(uTex, vUv).rgb;
        vec3 c = t * (vL + 0.38);
        gl_FragColor = vec4(mix(c, vFog.rgb, vFog.a), 1.0);
      }`,
  });
  const cloth = addMesh(ctx, bannerGeometry(T), bmat, 1);
  const parts = tmat.uniforms.uPart.value, gz = bmat.uniforms.uPGateZ.value;
  const step = ctx.tier === 'low' ? 2 : 1;

  return {
    reset(orderInfo) {
      const gs = (orderInfo && orderInfo.gates) || [];
      for (let k = 0; k < 2; k++) paintBanner(g2d, k, (gs[k] && gs[k].name) || 'District');
      tex.needsUpdate = true;
    },
    update(state, view) {
      const props = state.props;
      let any = false;
      for (let k = 0; k < 2; k++) { parts[k].makeScale(0, 0, 0); gz.setComponent(k, 60000); }     // parked far behind the camera
      for (let i = 0; i < props.length; i++) {
        const p = props[i];
        if (p.kind !== 'gate' || !view.visible(p.s, 2)) continue;
        const k = p.index === 2 ? 1 : 0, z = view.zOf(p.s);
        any = true;
        parts[k].makeTranslation(0, 0, z); gz.setComponent(k, z);
        for (let b = 0; b < BULBS; b += step) {
          const tw = view.reducedMotion ? 1 : 0.9 + 0.1 * Math.sin(view.time * 3.1 + b * 2.4);
          ctx.glow.add(B.x0 + 0.3 + b * (B.x1 - B.x0 - 0.6) / (BULBS - 1), 6.85, z + B.z + 0.1, 0.85, 1.9 * tw, 1.15 * tw, 0.46 * tw, 0.45);
        }
      }
      truss.visible = cloth.visible = any;
      bmat.uniforms.uPWind.value = state.rain.wind;
    },
    dispose() { disposeAll(ctx, [truss, cloth, tmat, bmat, tex]); },
  };
}
