// Weather: rain in two layers, splashes and the spray behind moving vehicles (one instanced batch, fully animated in
// the shader), lens drops
// (a texture handed to the post pass), a lightning bolt with its sky glow, and scraps blown over the road
// before the rain. Three draw calls at most.
import { litMaterial, disposeAll, clamp01 } from './kit.js';

// a third of the streaks fall close by, two thirds in a far layer that veils the street
const STREAKS = { high: 1800, medium: 1200, low: 600 }, SPLASH = { high: 900, medium: 500, low: 180 }, SPRAY = { high: 16, medium: 12, low: 6 };
const PUFFS = 4;                                // spray puffs per vehicle
const LITTER = 12;
const BOX = [15, 10, 24];                       // near rain volume round the camera; 24 m divides the 600 m wrap
const FAR = [44, 17, 60];                       // far volume, from about 14 m out

const glv = (b) => `vec3(${b.map((v) => v.toFixed(1)).join(', ')})`;
function rainMaterial(ctx, nM) {
  const T = ctx.THREE;
  return ctx.mkMat({
    uniforms: {
      uPRain: { value: 0 }, uPVel: { value: new T.Vector3(1, -9, 0) }, uPRel: { value: new T.Vector3(1, -9, 8) }, uPCam: { value: new T.Vector3() }, uPOff: { value: new T.Vector3() }, uPOffF: { value: new T.Vector3() },
      uPSpray: { value: Array.from({ length: nM }, () => new T.Vector4()) },      // x, z of the tail, half width, strength
    },
    transparent: true, depthWrite: false, side: T.DoubleSide,
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor,
    vs: /* glsl */`
      attribute vec4 aRnd; attribute float aKind;             // 0 near drop, 1 splash, 2 far drop, 3 spray puff
      uniform vec3 uPVel, uPRel, uPCam, uPOff, uPOffF; uniform float uPRain; uniform vec4 uPSpray[${nM}];
      varying vec2 vQ; varying vec3 vC; varying float vKind; varying vec2 vR;
      float h1(float n){ return fract(sin(n) * 43758.5453); }
      void main(){
        vQ = position.xy; vKind = aKind; vR = aRnd.xy;
        vec3 wp; float a = 1.0;
        if (aKind < 0.5 || (aKind > 1.5 && aKind < 2.5)) {
          // a drop: fixed lattice in the world, falling; the box follows the camera
          bool far = aKind > 1.0;
          vec3 bx = far ? ${glv(FAR)} : ${glv(BOX)};
          vec3 lo = uPCam + (far ? vec3(-0.5 * bx.x, -3.4, -bx.z - 6.0) : vec3(-0.5 * bx.x, -3.4, -bx.z + 1.5));
          vec3 p = lo + mod(aRnd.xyz * bx + (far ? uPOffF : uPOff) - lo, bx);
          vec3 dir = normalize(far ? mix(uPVel, uPRel, 0.55) : uPRel);
          vec3 toC = uPCam - p; float dist = length(toC);
          vec3 sd = normalize(cross(dir, toC));
          float len = (far ? 0.55 + 0.55 * aRnd.w : 0.30 + 0.35 * aRnd.w) * (0.6 + 0.5 * uPRain);
          float w = max(0.0035, dist * 0.00085);
          wp = p + dir * position.y * len * 0.5 + sd * position.x * w;
          a = far ? smoothstep(9.0, 17.0, dist) * (1.0 - smoothstep(48.0, 66.0, dist)) * (0.30 + 0.34 * aRnd.w)
                  : smoothstep(0.7, 2.4, dist) * (1.0 - smoothstep(0.62, 1.0, dist / bx.z)) * (0.55 + 0.45 * aRnd.w);
          a *= step(0.0, wp.y);
        } else if (aKind < 1.5) {
          // a splash: a small torn crown standing on the wet road for about 0.12 s, then a new place
          float cyc = uTime * (4.6 + aRnd.w * 1.6) + aRnd.x * 7.0, k = floor(cyc), t = fract(cyc) * 1.55;
          float hz = h1(k * 2.11 + aRnd.z * 57.0);
          float px = mix(-9.4, 5.2, h1(k * 1.37 + aRnd.y * 91.0)), pz = uPCam.z - 2.0 - 27.0 * hz * sqrt(hz);
          pz = floor(pz * 0.5) * 2.0 + aRnd.w * 2.0;           // steps in 2 m so splashes stay put while the bike moves
          float s = (0.030 + 0.045 * t) * (0.75 + 0.6 * aRnd.x);
          vQ = vec2(position.x, position.y); vR = vec2(aRnd.y * 6.28 + k, t);
          wp = vec3(px + position.x * s, (px < -5.7 ? 0.175 : 0.006) + (position.y * 0.5 + 0.5) * s * 1.25, pz);
          a = t < 1.0 ? (1.0 - t * t) * 0.95 : 0.0;
          if (t >= 1.0) wp = vec3(0.0, -9.0, uPCam.z);
        } else {
          // spray thrown up behind a moving vehicle: soft puffs that rise, widen and fade
          vec4 m = uPSpray[int(aRnd.x + 0.5)];
          float age = fract(uTime * 1.25 + aRnd.y + aRnd.x * 0.37);
          wp = vec3(m.x + position.x * m.z * (0.80 + 0.65 * age), 0.02 + (position.y * 0.5 + 0.5) * (0.40 + 0.75 * age), m.y + 0.15 + 2.6 * age);
          a = m.w * (1.0 - age) * smoothstep(0.0, 0.2, age);
          if (m.w < 0.01) wp = vec3(0.0, -9.0, uPCam.z);
        }
        vec3 b = bendWorld(wp);
        vec4 fg = fogAt(b);
        // drops pick up the sky and flare warm where a street lamp shines through them
        vec3 toL = vec3(3.65 - wp.x, 9.1 - wp.y, 0.0); if (wp.x > 6.35) toL.x = 9.05 - wp.x;
        vec3 lamp = lampAt(vec3(3.65 - abs(toL.x), wp.yz), normalize(vec3(abs(toL.x), toL.y, 0.0)));
        vec3 L = ambient(vec3(0.0, 1.0, 0.0)) * 0.55 + vec3(0.05, 0.055, 0.065);
        float gain = 0.62;
        if (aKind < 0.5) L += lamp * 1.7;
        else if (aKind < 1.5) { L += lamp * 0.9; gain = 0.95; }
        else if (aKind < 2.5) { L += min(lamp * 2.6, vec3(2.4)); gain = 0.95; }
        else { L += lamp * 0.55; gain = 0.26; }
        vC = L * a * gain * (1.0 - fg.a * (aKind > 1.5 ? 0.75 : 1.0));
        gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
      }`,
    fs: /* glsl */`
      uniform sampler2D uNoise;
      varying vec2 vQ; varying vec3 vC; varying float vKind; varying vec2 vR;
      void main(){
        float g;
        if (vKind < 0.5 || (vKind > 1.5 && vKind < 2.5)) g = (1.0 - vQ.x * vQ.x) * (1.0 - smoothstep(0.3, 1.0, abs(vQ.y)));
        else if (vKind < 1.5) {
          // crown: the near and far rim of a flat ring, torn open, and three droplets thrown up from it
          float t = vR.y; vec2 q = vec2(vQ.x, (vQ.y + 0.62) * 2.9);
          float r = length(q), an = atan(q.y, q.x), tear = 0.5 + 0.5 * sin(an * 2.0 + vR.x) * sin(an * 5.0 + vR.x * 3.0);
          g = (1.0 - smoothstep(0.05, 0.24, abs(r - 0.42 - 0.38 * t))) * smoothstep(0.25, 0.65, tear) * 0.6;
          for (int i = 0; i < 3; i++) {
            float f = float(i), x = sin(vR.x + f * 2.1) * (0.30 + 0.50 * t), y = -0.55 + (1.5 + 0.35 * sin(vR.x * 2.0 + f)) * t * (1.55 - t);
            vec2 d = vQ - vec2(x, y); g += exp(-dot(d, d) * 70.0) * 0.9;
          }
        } else {
          float n = texture2D(uNoise, vQ * vec2(0.16, 0.10) + vR.y * 0.7 + vR.x * 0.13).r;
          vec2 q = vec2(vQ.x, vQ.y * 0.5 + 0.5);
          g = (1.0 - smoothstep(0.35, 1.0, abs(q.x))) * smoothstep(0.0, 0.12, q.y) * (1.0 - smoothstep(0.25, 1.0, q.y)) * smoothstep(0.25, 0.75, n);
        }
        gl_FragColor = vec4(vC * g, 0.0);
      }`,
  });
}

function rainGeometry(ctx, nS, nP, nM) {
  const T = ctx.THREE, rng = new ctx.util.RNG(4242), nQ = nM * PUFFS, n = nQ + nS + nP;
  const geo = new T.InstancedBufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const rnd = new Float32Array(n * 4), kind = new Float32Array(n);
  // spray puffs first (always drawn), then streaks and splashes evenly mixed, so any prefix (light rain) has its share of all
  let acc = 0, left = nP, st = 0;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 4; k++) rnd[i * 4 + k] = rng.next();
    if (i < nQ) { kind[i] = 3; rnd[i * 4] = Math.floor(i / PUFFS); rnd[i * 4 + 1] = (i % PUFFS) / PUFFS; continue; }
    acc += nP / (nS + nP);
    if (acc >= 1 && left > 0) { acc -= 1; left--; kind[i] = 1; } else kind[i] = st++ % 3 ? 2 : 0;
  }
  geo.setAttribute('aRnd', new T.InstancedBufferAttribute(rnd, 4));
  geo.setAttribute('aKind', new T.InstancedBufferAttribute(kind, 1));
  geo.instanceCount = 0;
  return geo;
}

// Lens drops, 256 x 256 tileable: RG = refraction offset (0.5 = none), B = mask. Each drop is a small
// inverting lens: the offset grows towards the rim and points outwards across the centre.
function lensTexture(ctx) {
  const T = ctx.THREE, N = 256, rng = new ctx.util.RNG(91), data = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) { data[i * 4] = data[i * 4 + 1] = 128; data[i * 4 + 2] = 0; data[i * 4 + 3] = 255; }
  const drops = [];
  const add = (r, tries) => {
    for (let t = 0; t < tries; t++) {
      const x = rng.range(0, N), y = rng.range(0, N);
      if (drops.every((d) => { let dx = Math.abs(d.x - x), dy = Math.abs(d.y - y); dx = Math.min(dx, N - dx); dy = Math.min(dy, N - dy); return Math.hypot(dx, dy) > (d.r + r) * 1.35 + 5; })) { drops.push({ x, y, r, sy: rng.range(1.0, 1.35), w: rng.range(0, 6.28) }); return; }
    }
  };
  for (let i = 0; i < 3; i++) add(rng.range(5.0, 6.8), 40);
  for (let i = 0; i < 9; i++) add(rng.range(3.0, 4.6), 40);
  for (let i = 0; i < 30; i++) add(rng.range(1.4, 2.8), 30);
  for (const d of drops) {
    const R = Math.ceil(d.r * 1.6);
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const an = Math.atan2(j, i), wob = 1 + 0.08 * Math.sin(an * 2 + d.w) + 0.05 * Math.sin(an * 3 + d.w * 2);
      const u = i / (d.r * wob), v = j / (d.r * d.sy * wob), q = Math.hypot(u, v);
      if (q > 1.05) continue;
      const e = clamp01((1.05 - q) / 0.62), m = e * e * (3 - 2 * e);          // the rim melts into the picture
      const x = ((Math.round(d.x) + i) % N + N) % N, y = ((Math.round(d.y) + j) % N + N) % N, o = (y * N + x) * 4;
      const k = (0.35 + 0.65 * q * q) * Math.min(1, 0.6 + d.r / 14);
      data[o] = 128 - u * k * 54; data[o + 1] = 128 - v * k * 54; data[o + 2] = Math.max(data[o + 2], m * 255);
    }
  }
  const tex = new T.DataTexture(data, N, N, T.RGBAFormat);
  tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.minFilter = tex.magFilter = T.LinearFilter; tex.needsUpdate = true;
  return tex;
}

// forked bolt in a plane 900 m out, straight ahead; a ribbon per segment
function boltMesh(ctx) {
  const T = ctx.THREE, rng = new ctx.util.RNG(77), pos = [], idx = [], glow = [];
  const run = (x, y, dy, n, w, br) => {
    for (let i = 0; i < n; i++) {
      const nx = x + rng.range(-24, 24), ny = y - dy * rng.range(0.7, 1.3), w1 = w * (1 - 0.6 * (i + 1) / n), w0 = w * (1 - 0.6 * i / n), b = pos.length / 3;
      const l = Math.hypot(nx - x, ny - y), px = -(ny - y) / l, py = (nx - x) / l;
      for (const [cx, cy, ww] of [[x, y, w0], [nx, ny, w1]]) for (const s of [-1, 1]) { pos.push(cx + px * ww * s, cy + py * ww * s, 0); glow.push(s, br); }
      idx.push(b, b + 1, b + 3, b, b + 3, b + 2);
      x = nx; y = ny;
      if (br === 1 && (i === 3 || i === 6)) { const ox = x, oy = y; const s = i === 3 ? 1 : -1; let bx = ox, by = oy; for (let k = 0; k < 5; k++) { const qx = bx + s * rng.range(8, 30), qy = by - dy * 0.8, bb = pos.length / 3; for (const [cx, cy] of [[bx, by], [qx, qy]]) for (const e of [-1, 1]) { pos.push(cx + e * 2.6 * (1 - k / 6), cy, 0); glow.push(e, 0.4); } idx.push(bb, bb + 1, bb + 3, bb, bb + 3, bb + 2); bx = qx; by = qy; } }
    }
  };
  run(0, 400, 30, 14, 7.5, 1);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aB', new T.BufferAttribute(new Float32Array(glow), 2));
  g.setIndex(idx);
  const mat = ctx.mkMat({
    uniforms: { uPBolt: { value: new T.Vector3(0, 1, 0) } }, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
    vs: /* glsl */`
      attribute vec2 aB; uniform vec3 uPBolt; varying vec2 vB2;
      void main(){ vB2 = aB; vec3 wp = cameraPosition + vec3(uPBolt.x + position.x * uPBolt.y, position.y - 20.0, -900.0); gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0); }`,
    fs: /* glsl */`
      uniform vec3 uPBolt; varying vec2 vB2;
      void main(){ float e = 1.0 - abs(vB2.x); gl_FragColor = vec4(vec3(0.62, 0.74, 1.0) * uPBolt.z * vB2.y * (0.5 + 16.0 * e * e), 1.0); }`,
  });
  const m = new T.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 0; m.visible = false; ctx.scene.add(m);
  return m;
}

export function create(ctx) {
  const T = ctx.THREE, tier = STREAKS[ctx.tier] ? ctx.tier : 'high';
  const nS = STREAKS[tier], nP = SPLASH[tier], nM = SPRAY[tier];
  const rmat = rainMaterial(ctx, nM), rgeo = rainGeometry(ctx, nS, nP, nM);
  const rain = new T.Mesh(rgeo, rmat); rain.frustumCulled = false; rain.renderOrder = 25; rain.visible = false; ctx.scene.add(rain);
  const lens = lensTexture(ctx), bolt = boltMesh(ctx);
  const ru = rmat.uniforms, off = ru.uPOff.value, offF = ru.uPOffF.value, spray = ru.uPSpray.value, sprayId = new Int32Array(nM).fill(-1);

  // ---- litter: leaves, paper, a plastic bag or two
  let litter = null, lmat = null;
  const bits = [], rng = new ctx.util.RNG(505);
  if (tier !== 'low') {
    const g = new ctx.util.Geo(), N = [-1, 0, -1, 0];
    // a curled sheet, both faces
    const rows = [[-1, 0.0], [-0.35, 0.22], [0.35, 0.18], [1, -0.12]];
    for (let i = 0; i < 3; i++) { const [a, ya] = rows[i], [b, yb] = rows[i + 1]; g.quad([a, ya, 0.7], [b, yb, 0.7], [b, yb, -0.7], [a, ya, -0.7], 0xffffff, N); g.quad([a, ya, -0.7], [b, yb, -0.7], [b, yb, 0.7], [a, ya, 0.7], 0xffffff, N); }
    const geo = buildLitter(T, g);
    lmat = litMaterial(ctx, {});
    litter = new T.InstancedMesh(geo, lmat, LITTER);
    litter.instanceMatrix.setUsage(T.DynamicDrawUsage); litter.frustumCulled = false; litter.renderOrder = 5; litter.count = 0; litter.visible = false;
    ctx.scene.add(litter);
    for (let i = 0; i < LITTER; i++) bits.push({ s: 0, x: 99, y: 0, v: 0, ph: 0, sp: 0, size: 0.1, wait: i * 0.28, hop: 0 });
  }
  const _m = new T.Matrix4(), _e = new T.Euler(), _s = new T.Matrix4();
  let prevFlash = 0, bx = 0, flip = 1, lensOn = false;
  // spray slots stay with their vehicle, so its puffs never jump; strength is zero at both ends of the range
  const reach = (v, sBike) => { const d = v.s - v.len / 2 - sBike; return d < -7 || d > 62 ? 0 : Math.min(1, (d + 7) / 3) * Math.min(1, (62 - d) / 16); };
  function updateSpray(state, view, it) {
    const V = state.vehicles;
    for (let i = 0; i < nM; i++) {
      let v = null;
      if (sprayId[i] >= 0) for (let j = 0; j < V.length; j++) if (V[j].id === sprayId[i]) { v = V[j]; break; }
      const k = v ? reach(v, view.sBike) * clamp01((v.v - 2.5) / 8) : 0;
      if (!(k > 0)) { sprayId[i] = -1; spray[i].w = 0; continue; }
      spray[i].set(v.x, view.zOf(v.s - v.len / 2), v.wid * 0.5, k * it * (v.hgt > 2.2 ? 1.35 : 1));
    }
    for (let j = 0; j < V.length; j++) {
      const v = V[j];
      if (v.v <= 2.5 || !(reach(v, view.sBike) > 0)) continue;
      let free = -1, has = false;
      for (let i = 0; i < nM; i++) { if (sprayId[i] === v.id) { has = true; break; } if (free < 0 && sprayId[i] < 0) free = i; }
      if (!has && free >= 0) sprayId[free] = v.id;                              // drawn from the next frame on
    }
  }
  const clearLitter = () => { for (let i = 0; i < bits.length; i++) { bits[i].x = 99; bits[i].wait = i * 0.28; } };

  return {
    reset() { clearLitter(); prevFlash = 0; off.set(0, 0, 0); offF.set(0, 0, 0); sprayId.fill(-1); },
    update(state, view) {
      const R = state.rain, cam = view.camera.position, dt = Math.min(view.dt || 0, 0.05), wind = R.wind;
      // ---- rain
      const it = clamp01(R.intensity);
      rain.visible = it > 0.002;
      if (rain.visible) {
        const vel = ru.uPVel.value.set(2.6 * wind + 0.5, -9.5, 0.6);
        // the box works on the straight road; drops drift by the wind, streaks lean with the bike's own speed
        const time = view.time;
        for (let k = 0; k < 3; k++) { const c = k === 0 ? 'x' : k === 1 ? 'y' : 'z'; off[c] = (vel[c] * time) % BOX[k]; offF[c] = (vel[c] * time) % FAR[k]; }
        ru.uPRel.value.set(vel.x, vel.y, vel.z + state.bike.v * 0.75);
        ru.uPCam.value.set(cam.x, cam.y, view.z0 + 6.0);
        ru.uPRain.value = it;
        updateSpray(state, view, it);
        rgeo.instanceCount = nM * PUFFS + Math.round((nS + nP) * Math.min(1, it));
      }
      // ---- lens drops
      if (it > 0.002 || lensOn) { ctx.post.setLens(lens, it * 0.6, view.time); lensOn = it > 0.002; }
      // ---- lightning
      const fl = clamp01(R.flash);
      if (fl > prevFlash + 0.12) { bx = rng.range(-210, 210); flip = rng.chance(0.5) ? 1 : -1; }
      prevFlash = fl;
      bolt.visible = fl > 0.12;
      if (fl > 0.02) {
        if (bolt.visible) bolt.material.uniforms.uPBolt.value.set(bx, flip, fl * fl);
        const k = fl * (view.reducedMotion ? 0.5 : 1);
        ctx.glow.add(cam.x + bx * 0.30, 78, view.z0 - 262, 120, 1.2 * k, 1.5 * k, 2.2 * k, 0);
      }
      // ---- litter
      if (litter) {
        const blow = wind * (1 - 0.8 * it);
        let n = 0;
        const col = litter.geometry.getAttribute('color');
        for (let i = 0; i < LITTER; i++) {
          const b = bits[i];
          if (b.x > 9 || b.s < view.sBike - 6) {
            b.wait -= dt;
            if (blow < 0.05 || b.wait > 0) continue;
            b.x = -9.2; b.s = view.sBike + rng.range(4, 26) + state.bike.v * 1.2; b.v = rng.range(3.2, 6.2); b.ph = rng.range(0, 6.28); b.sp = rng.range(4, 9);
            b.kind = rng.int(0, 3); b.size = b.kind === 3 ? 0.30 : b.kind === 2 ? 0.24 : rng.range(0.11, 0.17); b.hop = b.kind === 3 ? rng.range(0.6, 1.5) : rng.range(0.15, 0.7); b.wait = rng.range(0.3, 2.0);
          }
          const gust = 0.75 + 0.5 * Math.sin(view.time * 1.3 + i * 0.4);
          b.x += b.v * gust * (0.5 + wind) * dt; b.s -= 1.2 * dt; b.ph += b.sp * dt;
          const u = b.ph * 0.36, y = 0.05 + b.size * 0.6 + b.hop * Math.abs(Math.sin(u)) + (b.x < -5.8 ? 0.17 : 0);
          _m.makeRotationFromEuler(_e.set(b.ph * 0.8, b.ph * 0.35, b.ph)); _m.setPosition(b.x, y, view.zOf(b.s));
          _m.multiply(_s.makeScale(b.size, b.size, b.size * (b.kind < 2 ? 0.7 : 1)));
          _m.toArray(litter.instanceMatrix.array, n * 16);
          const c = LCOL[b.kind]; col.setXYZW(n, c[0], c[1], c[2], 0);
          if (y < 0.6) ctx.shadows.add(b.x, view.zOf(b.s), b.size * 0.9, b.size * 0.8, 0, 0.35 * (1 - y / 0.6));
          n++;
        }
        litter.count = n; litter.visible = n > 0;
        if (n) { litter.instanceMatrix.needsUpdate = true; col.needsUpdate = true; }
      }
    },
    dispose() { ctx.post.setLens(null, 0, 0); disposeAll(ctx, [rain, bolt, litter, rmat, bolt.material, lmat, lens]); },
  };
}

const LCOL = [[0.42, 0.40, 0.14], [0.62, 0.36, 0.14], [0.92, 0.89, 0.80], [0.86, 0.90, 0.95]];     // green leaf, dry leaf, paper, plastic bag

// sheet geometry whose colour is per instance
function buildLitter(T, g) {
  const geo = g.build(true, false);
  geo.setAttribute('color', new T.InstancedBufferAttribute(new Float32Array(LITTER * 4), 4).setUsage(T.DynamicDrawUsage));
  return geo;
}
