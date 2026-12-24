// Vehicle material (atlas albedo + mask, per-instance paint tint, brake and indicator state, sky-reflecting
// paint and glass, mirrored variant for the wet road) and the state-driven instancer: every frame it turns
// simState.vehicles, simState.aiBikes and simState.bike into instance buffers (one batch per type and level
// of detail), tail / indicator / headlight glows, contact shadows and headlight pools. No gameplay logic here.
import * as THREE from '../../vendor/three.module.min.js';
import { mkMat } from './shaderlib.js';
import { SPECS } from './vehicleArt.js';
import { buildVehicleGeometry, buildNearVehicleGeometry } from './vehicleGeo.js';
import { buildRiderGeometry } from './rider.js';

// Needs an InstancedMesh whose geometry has position, normal, uv (atlas), color (vec4) and the instanced
// attributes aTint (vec4: rgb paint, a = brake 0..1) and aLit (float: 0..1 headlight wash from the vehicle
// behind; the instancer adds 2 for a lit left indicator and 4 for a lit right one). Optional instanced attribute aFx
// (vec2, zero when absent): x = how far a vehicle that stands in the view is faded (0..1 upper body, 1..2 the rest too;
// only the `ghost` variant looks at it), y = a rider's head turn (-1 left .. 1 right; vertices with colour alpha 1).
export function createVehicleMaterial(art, mirror, ghost = false) {
  return mkMat({
    uniforms: { uAtlas: { value: art.atlasTex }, uMask: { value: art.maskTex } },
    defines: mirror ? { MIRROR: 1 } : ghost ? { GHOST: 1 } : {},
    transparent: ghost, depthWrite: true,
    side: mirror ? THREE.BackSide : THREE.FrontSide,
    vs: /* glsl */`
      attribute vec4 aTint; attribute float aLit; attribute vec4 color; attribute vec2 aFx;
      #ifdef GHOST
      varying float vHide;
      #endif
      varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec4 vFog; varying vec4 vTint; varying vec3 vCol; varying vec3 vLamp; varying float vH; varying vec3 vLd; varying float vLit; varying float vBlink;
      #ifdef MIRROR
      varying vec3 vSky;
      #endif
      void main(){
        vec3 op = position, on = normal;
        if (color.a > 0.5) {                                    // the head turns about the neck
          float ha = -1.22 * aFx.y, hc = cos(ha), hs = sin(ha);
          op.z -= 0.115;
          op.xz = vec2(op.x * hc + op.z * hs, op.z * hc - op.x * hs); on.xz = vec2(on.x * hc + on.z * hs, on.z * hc - on.x * hs);
          op.z += 0.115 - 0.02 * abs(aFx.y);
        }
        #ifdef GHOST
          vHide = aFx.x;
        #endif
        vec3 lp = (instanceMatrix * vec4(op, 1.0)).xyz;
        vec3 n = normalize(mat3(instanceMatrix) * on);
        vec3 wp = lp;
        #ifdef MIRROR
          wp.y = -wp.y * 1.5;
        #endif
        vec3 b = bendWorld(wp);
        vFog = fogAt(b);
        #ifdef MIRROR
          vV = vec3(cameraPosition.x, -cameraPosition.y, cameraPosition.z) - bendWorld(lp);
          vSky = skyGrad(normalize(b - cameraPosition));
        #else
          vV = cameraPosition - b;
        #endif
        vN = n; vUv = uv; vTint = aTint; vCol = pow(color.rgb, vec3(2.2)); vH = lp.y;
        float code = floor(aLit * 0.5 + 0.0005);                 // 0 none, 1 left, 2 right, 3 both
        vLit = aLit - code * 2.0;
        vBlink = position.x < 0.0 ? mod(code, 2.0) : floor(code * 0.5);
        vLamp = lampAt(lp, n);
        vLd = vec3(3.65 - lp.x, 9.1 - lp.y, -(mod(lp.z + 15.0, 30.0) - 15.0));
        gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
      }`,
    fs: /* glsl */`
      uniform sampler2D uAtlas, uMask, uNoise;
      #ifdef GHOST
      varying float vHide;
      #endif
      varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec4 vFog; varying vec4 vTint; varying vec3 vCol; varying vec3 vLamp; varying float vH; varying vec3 vLd; varying float vLit; varying float vBlink;
      #ifdef MIRROR
      varying vec3 vSky;
      #endif
      void main(){
        vec3 alb = texture2D(uAtlas, vUv).rgb; vec3 m = texture2D(uMask, vUv).rgb;
        vec3 base = alb * vCol;
        vec3 lc = base;                                   // lens colour before the paint tint
        base = mix(base, base * vTint.rgb, m.b);
        vec3 n = normalize(vN), v = normalize(vV);
        float ao = mix(0.30, 1.0, smoothstep(0.05, 0.80, vH));
        // headlights of the vehicle queued behind wash over the lower tail
        vec3 head = vec3(1.0, 0.88, 0.66) * vLit * max(n.z, 0.0) * (1.0 - smoothstep(0.35, 1.45, vH)) * 0.85;
        #ifdef MIRROR
          head *= 0.0;
        #endif
        vec3 dif = base * (ambient(n) * ao + vLamp + head);
        float nv = max(dot(n, v), 0.0);
        float fres = pow(1.0 - nv, 4.0);
        float gloss = m.g;
        #ifndef MIRROR
          // rain: cloth, rubber and bare panels soak and darken; close by, water beads on roofs and glass and runs down the sides
          float wetK = clamp((uWet - 0.35) / 0.65, 0.0, 1.0), bead = 0.0;
          float nearK = 1.0 - smoothstep(5.0, 15.0, length(vV));
          if (wetK * nearK > 0.01) {
            vec4 bn = texture2D(uNoise, vUv * 97.0), bn2 = texture2D(uNoise, vUv * 31.0 + 0.4);
            bead = smoothstep(0.60, 0.80, bn.b * 0.75 + bn2.b * 0.25) * wetK * nearK;
            n = normalize(n + vec3(bn.b - 0.5, 0.0, bn2.g - 0.5) * (0.05 + 0.18 * bead) * nearK * wetK);
          }
          dif *= mix(1.0, 0.56, wetK * (1.0 - smoothstep(0.0, 0.4, gloss)));
          gloss = max(gloss, 0.22 * wetK);
        #endif
        vec3 r = reflect(-v, n);
        // near-horizontal reflections see the dark street canyon, except straight down the road where the
        // sunset is open to the horizon; below the horizon they see the wet road
        float corridor = smoothstep(0.80, 0.985, -r.z / max(length(r.xz), 1e-3));
        float open = mix(0.14, 1.0, smoothstep(-0.10, 0.05, r.y)) * mix(mix(0.30, 1.0, corridor), 1.0, smoothstep(0.02, 0.38, r.y));
        vec3 env = (skyGrad(r) + sunGlow(r) * 0.5) * open;
        float k = mix(mix(0.0, 0.05 + 0.70 * pow(1.0 - nv, 3.0), smoothstep(0.0, 0.45, gloss)), 0.12 + 0.80 * fres, smoothstep(0.5, 1.0, m.g));
        vec3 col = dif * (1.0 - k) + env * k * mix(1.0, ao, 0.5);
        // back-light: soft warm rim on matte cloth and plastic from the glow ahead
        col += base * uSunLight * pow(1.0 - nv, 3.0) * (1.0 - gloss) * smoothstep(-0.2, 0.9, -r.z) * 0.55;
        // glint of the nearest street lamp in the clear-coat and glass (rain beads sharpen it a little)
        float gl = smoothstep(0.1, 0.6, gloss);
        float sp = pow(max(dot(r, normalize(vLd)), 0.0), 90.0);
        #ifndef MIRROR
          col += (skyGrad(vec3(r.x, abs(r.y), r.z)) * 0.10 + vLamp * 0.035) * bead;
        #endif
        col += uLampCol * lampOn(vLd.z) * sp * gl * (140.0 / (dot(vLd, vLd) + 30.0)) * (1.0 + 0.6 * uRain);
        // lamps: red ones follow the brake state, everything else glows steadily
        float isRed = clamp((lc.r - max(lc.g, lc.b) * 2.2) * 4.0, 0.0, 1.0);
        float em = mix(1.3, 0.8 + vTint.a * 3.4, isRed) * 1.7;
        #ifdef MIRROR
          em *= 0.14;                     // the lamp's own reflection is carried by the glow streaks
        #endif
        col += lc * m.r * em;
        // amber lenses on the indicating side burn while the blink is on
        float isAmb = clamp((lc.r - 0.30) * 6.0, 0.0, 1.0) * step(lc.b * 4.0, lc.r) * smoothstep(0.08 * lc.r, 0.14 * lc.r, lc.g) * (1.0 - smoothstep(0.50 * lc.r, 0.64 * lc.r, lc.g));
        isAmb *= smoothstep(0.22, 0.34, m.g) * (1.0 - smoothstep(0.63, 0.69, m.g)) * (1.0 - smoothstep(0.10, 0.30, m.b)) * (1.0 - smoothstep(0.10, 0.30, m.r));
        #ifdef MIRROR
          col += vec3(1.0, 0.40, 0.03) * isAmb * vBlink * 1.2;
        #else
          col += vec3(1.0, 0.40, 0.03) * isAmb * vBlink * 9.0;
        #endif
        #ifdef MIRROR
          col = mix(col * 0.8, vSky, clamp(0.25 + smoothstep(0.1, 3.0, vH) * 0.65, 0.0, 1.0));
        #endif
        col = mix(col, vFog.rgb, vFog.a);
        #ifdef GHOST
          // the body thins out above the wheels; panel edges turned away from the eye stay a little more solid so the shape still reads
          float body = min(vHide, 1.0) * smoothstep(0.75, 1.25, vH), all = clamp(vHide - 1.0, 0.0, 1.0);
          gl_FragColor = vec4(col, (1.0 - body * (0.84 - 0.30 * fres)) * (1.0 - 0.80 * all * (1.0 - 0.75 * body)));
        #else
          gl_FragColor = vec4(col, 1.0);
        #endif
      }`,
  });
}

// ---------------------------------------------------------------- paint
const PAINTS = [
  [[0.80, 0.80, 0.78], 26], [[0.46, 0.48, 0.50], 20], [[0.17, 0.18, 0.20], 14], [[0.022, 0.022, 0.026], 14],
  [[0.36, 0.022, 0.02], 6], [[0.03, 0.09, 0.26], 5], [[0.38, 0.31, 0.22], 5], [[0.06, 0.16, 0.14], 3], [[0.62, 0.22, 0.03], 2], [[0.55, 0.50, 0.42], 5],
];
const JACKETS = [[0.03, 0.035, 0.05], [0.10, 0.12, 0.18], [0.30, 0.04, 0.04], [0.42, 0.36, 0.26], [0.05, 0.18, 0.30], [0.55, 0.55, 0.52], [0.50, 0.24, 0.03], [0.20, 0.21, 0.22]];
const TAXI = [0.74, 0.47, 0.04];
const BUS = [[0.84, 0.84, 0.80], [0.80, 0.82, 0.84]];
const TRUCK = [[0.78, 0.78, 0.76], [0.05, 0.14, 0.34], [0.55, 0.10, 0.04], [0.70, 0.52, 0.06]];
const PLAYER_TINT = [0.045, 0.085, 0.13];
// first value of mulberry32(seed): one cheap, stable random number per vehicle
function hash01(seed) {
  let t = ((seed >>> 0) + 0x6D2B79F5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
// paint from (type, paletteSeed): weighted body colours; taxis and buses keep their liveries
export function paintFor(type, seed) {
  const h = hash01(seed);
  if (type === 'taxi') return TAXI;
  if (type === 'moto') return JACKETS[Math.floor(h * JACKETS.length) % JACKETS.length];
  if (type === 'bus') return BUS[Math.floor(h * BUS.length) % BUS.length];
  if (type === 'truck') return TRUCK[Math.floor(h * TRUCK.length) % TRUCK.length];
  let t = h * 100;
  for (let i = 0; i < PAINTS.length; i++) { if ((t -= PAINTS[i][1]) < 0) return PAINTS[i][0]; }
  return PAINTS[0][0];
}

const AI = { helmet: 0x353a42 };           // other riders wear dark shells: the pale shield shows when they look back
const MOTO = { L: 1.95, W: 0.72, H: 1.65, tail: [0.0, 0.78], kind: 'moto' };
const dimsOf = (t) => (t === 'moto' ? MOTO : SPECS[t]);
const TYPES = Object.keys(SPECS).concat('moto');
const CAP = { ghost: 3, near: 6, hi: 24, lo: 84, mi: 84 };
const AMBER = [4.6, 1.75, 0.10];

// cosmetic traffic on the far carriageway (beyond the median): a pure function of time, never in the sim
const FAR_LANES = [{ x: 9.3, v: 8.5 }, { x: 12.5, v: 10 }, { x: 15.7, v: 11.5 }];
const FAR_SPAN = 320;
function buildFar() {
  const names = ['hatch', 'mpv', 'suv', 'taxi', 'hatch', 'pickup', 'mpv', 'bus', 'suv', 'taxi', 'hatch', 'truck'];
  return names.map((type, i) => {
    const lane = FAR_LANES[type === 'bus' || type === 'truck' ? 0 : i % 3];
    return { type, x: lane.x + (hash01(i * 97 + 5) - 0.5) * 0.3, v: lane.v, s0: (i * 0.618034 * FAR_SPAN + hash01(i * 13 + 1) * 40) % FAR_SPAN, tint: paintFor(type, i * 7919 + 3) };
  });
}

export class Vehicles {
  constructor(scene, art, glow, shadows, pools, consts = {}) {
    this.scene = scene; this.glow = glow; this.shadows = shadows; this.pools = pools;
    this.DT = consts.DT || 1 / 120; this.BLINK_HZ = consts.BLINK_HZ || 2.5;
    const mat = createVehicleMaterial(art, false), matM = createVehicleMaterial(art, true), matG = createVehicleMaterial(art, false, true);
    this.mat = mat; this.matM = matM; this.matG = matG;
    this.meshes = [];
    const mk = (g, m, order, n) => {
      const tint = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
      const lit = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
      const fx = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aTint', tint); g.setAttribute('aLit', lit); g.setAttribute('aFx', fx);
      const mesh = new THREE.InstancedMesh(g, m, n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false; mesh.renderOrder = order; mesh.count = 0; mesh.visible = false;
      scene.add(mesh); this.meshes.push(mesh);
      return { mesh, tint, lit, fx, n: 0, cap: n };
    };
    const share = (src) => {
      const g = new THREE.BufferGeometry();
      for (const k of ['position', 'normal', 'uv', 'color']) g.setAttribute(k, src.getAttribute(k));
      g.setIndex(src.getIndex());
      return g;
    };
    this.types = {};
    for (const name of TYPES) {
      const moto = name === 'moto';
      const gNear = moto ? buildRiderGeometry(art, 0, AI) : buildNearVehicleGeometry(name, art);
      const gHi = moto ? buildRiderGeometry(art, 1, AI) : buildVehicleGeometry(name, art, true);
      const gLo = moto ? buildRiderGeometry(art, 2, AI) : buildVehicleGeometry(name, art, false);
      this.types[name] = {
        near: mk(gNear, mat, 5, CAP.near), hi: mk(gHi, mat, 5, CAP.hi), lo: mk(gLo, mat, 5, CAP.lo), mi: mk(share(gLo), matM, -50, CAP.mi),
        ghost: moto ? null : mk(share(gNear), matG, 5, CAP.ghost),
        tris: { near: gNear.userData.tris, hi: gHi.userData.tris, lo: gLo.userData.tris }, d: dimsOf(name),
      };
    }
    // the player: hero rider + scooter, and a simpler twin in the mirror world
    const hero = buildRiderGeometry(art, 0, { helmet: 0xe7e3d8 });
    this.player = mk(hero, mat, 5, 1); this.playerMirror = mk(buildRiderGeometry(art, 1, { helmet: 0xe7e3d8 }), matM, -50, 1);
    this.heroTris = hero.userData.tris;
    this.far = buildFar();
    this.cfg = { nearDist: 12, hiDist: 58, mirrorDist: 130, bodyDist: 270, farCount: 12, glowDist: 260, poolDist: 160, shadowDist: 220 };
    this._m = new THREE.Matrix4(); this._r = new THREE.Matrix4();
    this.bikeMatrix = new THREE.Matrix4();
    this._lit = new Float32Array(96);
    // how far each vehicle is faded out of the view, eased over time; slots are keyed by vehicle id
    this._hideId = new Int32Array(256).fill(-1); this._hide = new Float32Array(256);
    this.stats = { near: 0, hi: 0, lo: 0, mirror: 0 };
  }
  setTier(cfg) { Object.assign(this.cfg, cfg); }
  // new run: forget the fades, so whatever already stands in the view starts faded
  reset() { this._hideId.fill(-1); }
  // A tall vehicle in the next lane between the camera and the road beside the bike (it would fill half the screen), or
  // anything right behind the bike that the camera would be inside of: 0 = solid, 1 = upper body thinned out, 2 = all of it.
  _fade(v, d, s, x, view) {
    const nose = s + d.L / 2 - view.sBike, tail = s - d.L / 2 - view.sBike, dx = Math.abs(x - view.xBike);
    let want = 0;
    const along = Math.min(1, Math.max(0, nose + 7.2)) * Math.min(1, Math.max(0, (2.4 - tail) / 1.6));
    if (along > 0) {
      if (d.H > 2.2 && dx < 4.4) want = along * Math.min(1, (4.4 - dx) / 0.4);
      const side = Math.abs(x - 0.85 * view.xBike);
      if (s < view.sBike && side < d.W / 2 + 0.55) want = Math.max(want, 2 * along * Math.min(1, (d.W / 2 + 0.55 - side) / 0.4));
    }
    const k = v.id & 255;
    if (this._hideId[k] !== v.id) { this._hideId[k] = v.id; this._hide[k] = want; }
    else { const m = 3.4 * (view.dt || 0), e = want - this._hide[k]; this._hide[k] += Math.max(-m, Math.min(m, e)); }
    return this._hide[k];
  }
  _put(slot, x, z, ry, roll, tint, brake, lit, hide = 0, head = 0) {
    if (slot.n >= slot.cap) return false;
    const m = this._m;
    m.makeRotationY(ry);
    if (roll) m.multiply(this._r.makeRotationZ(roll));
    m.setPosition(x, 0, z);
    m.toArray(slot.mesh.instanceMatrix.array, slot.n * 16);
    const t = slot.tint.array, k = slot.n * 4;
    t[k] = tint[0]; t[k + 1] = tint[1]; t[k + 2] = tint[2]; t[k + 3] = brake;
    slot.lit.array[slot.n] = lit;
    slot.fx.array[slot.n * 2] = hide; slot.fx.array[slot.n * 2 + 1] = head;
    slot.n++;
    return true;
  }
  // Write instance buffers, glows, shadows and pools for this frame. view = { sBike, xBike, z0, zOf, alpha, time }.
  write(st, view) {
    const T = this.types, cfg = this.cfg, glow = this.glow, sh = this.shadows, pools = this.pools;
    for (const k in T) { const t = T[k]; t.near.n = t.hi.n = t.lo.n = t.mi.n = 0; if (t.ghost) t.ghost.n = 0; }
    const stats = this.stats; stats.near = stats.hi = stats.lo = stats.mirror = 0;
    const ext = view.alpha * this.DT, sB = view.sBike, z0 = view.z0;
    const blink = ((st.clock || 0) * this.BLINK_HZ) % 1 < 0.5;
    const vs = st.vehicles || [], n = Math.min(vs.length, this._lit.length);
    const bike = st.bike;

    // how strongly the headlights of whatever is queued behind reach each tail
    const lit = this._lit;
    for (let i = 0; i < n; i++) {
      const v = vs[i]; let best = 99;
      const tail = v.s - v.len / 2;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const o = vs[j];
        if (o.s >= v.s || Math.abs(o.x - v.x) > 1.3) continue;
        const gap = tail - (o.s + o.len / 2);
        if (gap < best) best = gap;
      }
      let l = Math.min(1, Math.max(0, 1 - (best - 2.5) / 9));
      if (bike && bike.s < v.s && Math.abs(bike.x - v.x) < 1.0) l = Math.max(l, 0.5 * Math.min(1, Math.max(0, 1 - (tail - bike.s - 1 - 2.5) / 9)));
      lit[i] = Math.min(l, 0.98);
    }

    for (let i = 0; i < n; i++) {
      const v = vs[i], t = T[v.type];
      if (!t) continue;
      const d = t.d;
      const s = v.s + v.v * ext, x = v.x + (v.vx || 0) * ext, z = view.zOf(s), ahead = s - sB;
      if (ahead < -34 || ahead > cfg.bodyDist + 30) continue;
      const ry = -(v.yaw || 0), cy = Math.cos(ry), sy = Math.sin(ry);
      const tint = paintFor(v.type, v.paletteSeed), brake = v.brake || 0;
      const left = blink && (v.indL || v.hazard), right = blink && (v.indR || v.hazard);
      const code = lit[i] + (left ? 2 : 0) + (right ? 4 : 0);
      const hl = d.L / 2;
      if (ahead + hl > -7.5 && ahead < cfg.bodyDist) {
        let slot = t.lo;
        const hide = ahead - hl < 4 ? this._fade(v, d, s, x, view) : 0;
        if (hide > 0.01 && t.ghost.n < t.ghost.cap) slot = t.ghost;
        else if (ahead - hl < cfg.nearDist && t.near.n < t.near.cap) slot = t.near;
        else if (ahead < cfg.hiDist && t.hi.n < t.hi.cap) slot = t.hi;
        if (this._put(slot, x, z, ry, 0, tint, brake, code, hide)) { if (slot === t.near || slot === t.ghost) stats.near++; else if (slot === t.hi) stats.hi++; else stats.lo++; }
        if (ahead < cfg.mirrorDist && ahead > -6 && this._put(t.mi, x, z, ry, 0, tint, brake, code)) stats.mirror++;
      }
      if (ahead < cfg.shadowDist) sh.add(x, z, d.W / 2 + 0.38, hl + 0.42, ry, 1);
      if (ahead < cfg.poolDist && ahead > -22) {
        const reach = 3.6, o = hl + reach * 0.86;
        pools.add(x - sy * o, z - cy * o, d.W / 2 + 0.5, reach, Math.PI + ry, 1);
      }
      if (ahead < -8 || ahead > cfg.glowDist) continue;
      // local (ox, oz) -> render frame
      const px = (ox, oz) => x + ox * cy + oz * sy, pz = (ox, oz) => z - ox * sy + oz * cy;
      const zt = hl + 0.02;
      // halos belong to small distant lamps; close up the lit lens itself carries the light
      const fade = Math.min(1, Math.max(0.3, ahead / 16)), b = (0.55 + brake * 2.0) * fade;
      const ts = d.kind === 'bus' ? 0.55 : 0.40;
      glow.add(px(-d.tail[0], zt), d.tail[1], pz(-d.tail[0], zt), ts, 1.1 * b, 0.028 * b, 0.011 * b, 1);
      glow.add(px(d.tail[0], zt), d.tail[1], pz(d.tail[0], zt), ts, 1.1 * b, 0.028 * b, 0.011 * b, 1);
      if (left || right) {
        // indicators and hazards: hard, oversized amber, front and rear corner (and mid-side on long vehicles)
        const k = Math.min(1, Math.max(0.55, ahead / 12)), ix = d.W / 2 - 0.10, big = d.L > 6;
        const size = big ? 1.0 : 0.8, yr = Math.max(0.55, d.tail[1] - (d.kind === 'bus' ? 0.12 : 0.02));
        for (let sgn = -1; sgn <= 1; sgn += 2) {
          if (sgn < 0 ? !left : !right) continue;
          glow.add(px(sgn * ix, zt + 0.03), yr, pz(sgn * ix, zt + 0.03), size, AMBER[0] * k, AMBER[1] * k, AMBER[2] * k, 1.3);
          glow.add(px(sgn * (ix + 0.12), -hl + 0.25), 0.74, pz(sgn * (ix + 0.12), -hl + 0.25), size * 0.75, AMBER[0] * k, AMBER[1] * k, AMBER[2] * k, 1.0);
          if (big) glow.add(px(sgn * (ix + 0.14), 0), 0.95, pz(sgn * (ix + 0.14), 0), 0.7, AMBER[0] * k, AMBER[1] * k, AMBER[2] * k, 0.8);
        }
      }
      if (v.reverse) {
        const rx = Math.max(0.2, d.tail[0] - 0.22);
        glow.add(px(-rx, zt), d.tail[1] - 0.06, pz(-rx, zt), 0.5, 2.6, 2.5, 2.3, 1);
        glow.add(px(rx, zt), d.tail[1] - 0.06, pz(rx, zt), 0.5, 2.6, 2.5, 2.3, 1);
      }
    }

    // AI motorbikes
    const bikes = st.aiBikes || [], tm = T.moto;
    for (let i = 0; i < bikes.length; i++) {
      const v = bikes[i];
      const s = v.s + v.v * ext, x = v.x + (v.vx || 0) * ext, z = view.zOf(s), ahead = s - sB;
      if (ahead < -34 || ahead > cfg.bodyDist + 30) continue;
      const ry = -(v.yaw || 0), roll = -(v.lean || 0), cy = Math.cos(ry), sy = Math.sin(ry);
      const tint = paintFor('moto', v.paletteSeed), brake = v.brake || 0;
      const left = blink && v.indL, right = blink && v.indR;
      const code = (left ? 2 : 0) + (right ? 4 : 0);
      if (ahead > -8 && ahead < cfg.bodyDist) {
        let slot = tm.lo;
        if (ahead < cfg.nearDist && tm.near.n < tm.near.cap) slot = tm.near;
        else if (ahead < cfg.hiDist && tm.hi.n < tm.hi.cap) slot = tm.hi;
        if (this._put(slot, x, z, ry, roll, tint, brake, code, 0, v.headTurn || 0)) { if (slot === tm.near) stats.near++; else if (slot === tm.hi) stats.hi++; else stats.lo++; }
        if (ahead < cfg.mirrorDist && ahead > -6 && this._put(tm.mi, x, z, ry, roll, tint, brake, code, 0, v.headTurn || 0)) stats.mirror++;
      }
      if (ahead < cfg.shadowDist) sh.add(x, z + 0.05, 0.55, 1.25, ry, 0.6);
      if (ahead < cfg.poolDist && ahead > -22) pools.add(x - sy * 3.2, z - cy * 3.2, 0.86, 2.6, Math.PI + ry, 0.6);
      if (ahead < -8 || ahead > cfg.glowDist) continue;
      const fade = Math.min(1, Math.max(0.3, ahead / 16)), b = (0.55 + brake * 2.0) * fade;
      glow.add(x + sy * 1.0, 0.78, z + cy * 1.0, 0.30, 1.4 * b, 0.035 * b, 0.014 * b, 0.9);
      if (left || right) {
        const k = Math.min(1, Math.max(0.55, ahead / 12));
        for (let sgn = -1; sgn <= 1; sgn += 2) {
          if (sgn < 0 ? !left : !right) continue;
          glow.add(x + sgn * 0.17 * cy + 0.96 * sy, 0.76, z - sgn * 0.17 * sy + 0.96 * cy, 0.62, AMBER[0] * k, AMBER[1] * k, AMBER[2] * k, 1.2);
        }
      }
    }

    // cosmetic oncoming traffic beyond the median
    for (let i = 0; i < cfg.farCount && i < this.far.length; i++) {
      const f = this.far[i], t = T[f.type], d = t.d;
      const rel = ((((f.s0 - f.v * view.time - sB + 30) % FAR_SPAN) + FAR_SPAN) % FAR_SPAN) - 30;
      const z = z0 - rel;
      if (this._put(rel < cfg.hiDist * 0.7 && rel > -10 ? t.hi : t.lo, f.x, z, Math.PI, 0, f.tint, 0.2, 0)) stats.lo++;
      if (rel < cfg.mirrorDist && rel > -6 && this._put(t.mi, f.x, z, Math.PI, 0, f.tint, 0.2, 0)) stats.mirror++;
      sh.add(f.x, z, d.W / 2 + 0.38, d.L / 2 + 0.42, 0, 1);
      pools.add(f.x, z + d.L / 2 + 3.6 * 0.86, d.W / 2 + 0.5, 3.6, 0, 1);
      const zf = z + d.L / 2 + 0.05, hx = d.W / 2 - 0.28;
      glow.add(f.x - hx, 0.70, zf, 0.62, 3.6, 3.3, 2.7, 1);
      glow.add(f.x + hx, 0.70, zf, 0.62, 3.6, 3.3, 2.7, 1);
    }

    // the player
    if (bike) {
      const xB = view.xBike, yaw = bike.yaw || 0, roll = -((bike.lean || 0) + (bike.down || 0) * 1.35 * (bike.downSide || 1));
      const m = this.bikeMatrix.makeRotationY(-yaw);
      if (roll) m.multiply(this._r.makeRotationZ(roll));
      m.setPosition(xB, 0, z0);
      const brake = bike.brake || 0;
      for (const slot of [this.player, this.playerMirror]) {
        m.toArray(slot.mesh.instanceMatrix.array, 0);
        const t = slot.tint.array; t[0] = PLAYER_TINT[0]; t[1] = PLAYER_TINT[1]; t[2] = PLAYER_TINT[2]; t[3] = brake;
        slot.lit.array[0] = 0; slot.n = 1;
      }
      const cy = Math.cos(yaw), sy = Math.sin(yaw), up = Math.cos(roll), b = 0.75 + brake * 1.5;
      glow.add(xB - sy * 1.02 + Math.sin(roll) * -0.775, 0.775 * up, z0 + cy * 1.02, 0.30, 1.5 * b, 0.04 * b, 0.016 * b, 0.8);
      sh.add(xB, z0 + 0.05, 0.55 + (bike.down || 0) * 0.5, 1.25, -yaw, 0.75);
      if (!(bike.down > 0.5)) pools.add(xB + sy * 4.6, z0 - cy * 4.6, 1.1, 3.6, Math.PI - yaw, 0.9);     // our own headlight on the road ahead
    } else { this.player.n = this.playerMirror.n = 0; }

    const mirrorOn = cfg.mirrorDist > 0;
    for (const k in T) {
      const t = T[k];
      for (const s of [t.near, t.hi, t.lo, t.mi]) this._commit(s, s !== t.mi || mirrorOn);
      if (t.ghost) this._commit(t.ghost, true);
    }
    this._commit(this.player, true); this._commit(this.playerMirror, mirrorOn);
  }
  _commit(s, on) {
    s.mesh.count = s.n; s.mesh.visible = on && s.n > 0;
    if (s.n > 0) { s.mesh.instanceMatrix.needsUpdate = true; s.tint.needsUpdate = true; s.lit.needsUpdate = true; s.fx.needsUpdate = true; }
  }
  triangleReport() {
    const o = {};
    for (const k in this.types) o[k] = this.types[k].tris;
    o.hero = this.heroTris;
    return o;
  }
  dispose() {
    for (const m of this.meshes) { this.scene.remove(m); m.geometry.dispose(); m.dispose(); }
    this.mat.dispose(); this.matM.dispose(); this.matG.dispose();
  }
}
