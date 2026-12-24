// Everything beside the road. Two kinds of meshes keep the draw-call count tiny:
//  - the "strip" mesh repeats every 30 m and simply snaps along with the bike (ground, kerbs, viaduct,
//    lamp posts, utility poles, median fence), so all its modules are alike;
//  - "scatter" meshes (and the wires) hold one 600 m period of unique objects; each vertex carries the z of its object
//    (aAnchor) and the vertex shader wraps whole objects ahead once they fall behind the camera.
// The sim relies on two rhythms kept free here: kerb slots (s mod 100 = 50, +-10 m: clear sidewalk, flat
// facade; shelters and the delivery door go there) and gate slots (s mod 30 = 21: no tree in the way).
// On top of that everything marked CLEAR (trees, poles, wires, blade signs) is left out inside G.uClear, the last
// stretch before the delivery door of the current order, so the lit door and its sign are never hidden.
import * as THREE from '../../vendor/three.module.min.js';
import { mkMat, WORLD } from './shaderlib.js';
import { RNG, Geo, makeCanvas, canvasTex } from './util.js';
import { buildSignAtlas } from './signs.js';

const L = WORLD.L, MOD = 30;
// a static thing built at z = -a is seen at every route distance s = a (mod 600)
const slotDist = (z) => Math.abs((((-z % 100) + 100) % 100) - 50);          // metres from the nearest kerb-slot centre
const inKerbSlot = (z, margin = 0) => slotDist(z) <= 10 + margin;
const nearGateSlot = (z, margin = 3) => Math.abs((((-z % 30) + 30) % 30) - 21) <= margin;

// ---------------------------------------------------------------- materials
// Vertex-coloured (optionally textured) world material. `lamps` is an internal extra: emissive parts follow the
// street lamps as they switch on.
export function propMaterial({ wrap = false, tex = null, mirror = false, a2c = false, lamps = false, leaf = null, paving = null, clear = 0 } = {}) {
  const defines = {};
  // more internals: `leaf` = leaf atlas (scatter mesh: foliage, shop light on the sidewalk); `paving` = the road's mirror
  // uniforms (strip mesh: slabs with a weak wet reflection); `clear` 1 = parts marked uv.y 1 vanish before the door, 2 = blade signs do
  const uniforms = {};
  if (tex) uniforms.uTex = { value: tex };
  if (leaf) { defines.LEAF = 1; uniforms.uLeaf = { value: leaf }; }
  if (paving) { defines.PAVING = 1; for (const k of ['uMirror', 'uPx', 'uHor']) uniforms[k] = paving[k]; }
  if (clear) defines.CLEAR = clear;
  if (lamps) defines.LAMPS = 1;
  if (wrap) defines.WRAP = 1;
  if (tex) defines.TEX = 1;
  if (mirror) defines.MIRROR = 1;
  const mat = mkMat({
    defines, uniforms,
    side: mirror ? THREE.BackSide : THREE.FrontSide,
    vs: /* glsl */`
      attribute vec4 color; attribute float aAnchor;
      varying vec3 vCol; varying float vEmit; varying vec3 vLight; varying vec4 vFog; varying vec3 vW; varying vec3 vN; varying vec2 vUv;
      void main(){
        vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
        #ifdef WRAP
          wp.z += wrapZ(aAnchor) - aAnchor;
        #endif
        #ifdef LEAF
          if (uv.x > 1.0) wp += vec3(0.05, 0.02, 0.03) * (1.0 + 1.5 * uRain) * sin(uTime * 1.7 + aAnchor + position.y * 1.3 + position.x) * smoothstep(3.0, 6.0, position.y);
        #endif
        vec3 lp = wp;
        #ifdef MIRROR
          wp.y = -wp.y;
        #endif
        vec3 b = bendWorld(wp);
        vFog = fogAt(b); vCol = pow(color.rgb, vec3(2.2)); vEmit = color.a;
        vLight = ambient(normal) + lampAt(lp, normal);
        #ifdef LEAF
          // shop windows light the sidewalk side of everything that stands on it; street light filters up through leaves
          float shopK = step(-9.75, lp.x) * step(lp.x, -5.9) * (1.0 - smoothstep(1.8, 4.6, lp.y));
          vLight += vec3(1.0, 0.68, 0.38) * shopK * (0.10 + 0.34 * max(-normal.x, 0.0) + 0.12 * abs(normal.z));
          if (uv.x > 1.0) { float dl = lp.x - 3.65; vLight += uLampCol * lampOn(lp.z) * 0.10 * (1.0 - 0.6 * normal.y) * (110.0 / (dl * dl + 60.0)); }
        #endif
        #ifdef LAMPS
          vEmit *= mix(0.02, 1.0, lampOn(lp.z));
        #endif
        vW = lp; vN = normal; vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
        #ifdef CLEAR
          #ifdef WRAP
            float az = wrapZ(aAnchor);
          #else
            float az = modelMatrix[3].z + aAnchor;
          #endif
          #if CLEAR == 1
            bool gone = (uv.x > 1.0 || uv.y > 0.5) && position.x < 0.0;           // our sidewalk only
          #else
            bool gone = normal.z > 0.5 && position.x > -9.8 && position.x < -5.9;
          #endif
          if (gone && cleared(az) > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        #endif
      }`,
    fs: /* glsl */`
      uniform sampler2D uNoise;
      #ifdef LEAF
      uniform sampler2D uLeaf;
      #endif
      #ifdef PAVING
      uniform sampler2D uMirror; uniform vec2 uPx; uniform float uHor;
      float slabHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      #endif
      #ifdef TEX
      uniform sampler2D uTex;
      #endif
      varying vec3 vCol; varying float vEmit; varying vec3 vLight; varying vec4 vFog; varying vec3 vW; varying vec3 vN; varying vec2 vUv;
      void main(){
        vec3 col; float alpha = 1.0;
        #ifdef TEX
          vec3 t = texture2D(uTex, vUv).rgb * vCol;
          col = t * vLight * (1.0 - vEmit * 0.7) + t * vEmit * 3.2;
        #else
          vec2 tuv = abs(vN.y) > 0.5 ? vW.xz : vec2(vW.x + vW.z, vW.y);
          float n = texture2D(uNoise, tuv * 0.17).r * 0.6 + texture2D(uNoise, tuv * 1.1).b * 0.4;
          col = vCol * (0.70 + 0.60 * n) * vLight + vCol * vEmit * 6.0;
          #ifdef LEAF
          if (vUv.x > 3.0) {
            // leaf card: a painted cluster; shade per leaf, occlusion per card, sky sheen on wet leaves
            vec2 lt = texture2D(uLeaf, vec2((vUv.x - 4.0) * 0.5, vUv.y)).rg;
            float px = fwidth(vUv.x) * 128.0;                                  // texels per pixel: far cards thin out in the mips, so the cut drops with them
            float thr = mix(0.46, 0.26, clamp(px * 0.35 - 0.3, 0.0, 1.0));
            alpha = clamp((lt.g - thr) / max(fwidth(lt.g), 0.02) + 0.5, 0.0, 1.0);
            if (alpha < 0.05) discard;
            float shade = lt.r / max(lt.g, 0.05);
            float wetK = clamp((uWet - 0.35) / 0.65, 0.0, 1.0);
            col = vCol * vLight * (0.25 + 1.05 * shade) * (0.18 + 0.92 * vEmit) * (1.0 - 0.25 * wetK);
            col += vLight * smoothstep(0.62, 0.9, shade) * 0.05 * wetK * vEmit;
          } else if (vUv.x > 1.0) col = vCol * vLight * 0.40 * (0.55 + 0.9 * texture2D(uNoise, tuv * 0.9).g);
          #endif
          #ifdef PAVING
          if (vN.y > 0.5 && vW.x > -9.72 && vW.x < -5.95) {
            // sidewalk: 0.6 m slabs with joints, a tactile guide strip, gum and drip stains, a thin wet shine
            vec2 sl = vec2(vW.x + 9.7, vW.z) / 0.6, id = vec2(floor(sl.x), mod(floor(sl.y), 1000.0)), f = fract(sl);
            vec2 aa = fwidth(sl) + 0.004;
            float fine = 1.0 - smoothstep(0.10, 0.45, aa.y);
            vec2 j = min(f, 1.0 - f);
            float joint = max(1.0 - smoothstep(0.012, 0.022 + aa.x, j.x), (1.0 - smoothstep(0.012, 0.022 + aa.y, j.y)) * fine);
            float h = slabHash(id);
            vec4 st = texture2D(uNoise, vW.xz * vec2(0.31, 0.24)), gr = texture2D(uNoise, vW.xz * 2.3);
            vec3 tint = mix(vec3(1.0), mix(vec3(0.80, 0.78, 0.76), vec3(1.18, 1.12, 1.04), h), 0.85 * fine + 0.10);
            float stain = smoothstep(0.52, 0.80, st.r * 0.7 + st.g * 0.4);
            float gum = smoothstep(0.80, 0.86, texture2D(uNoise, vW.xz * 1.1).b) * fine;
            vec3 alb = vCol * tint * (0.62 + 0.50 * st.g + 0.22 * gr.b) * (1.0 - 0.42 * stain) * (1.0 - 0.45 * gum) * (1.0 - 0.62 * joint);
            float tx = (vW.x + 7.90) / 0.60;                                     // tactile strip, one slab wide
            if (tx > 0.0 && tx < 1.0) {
              float bars = smoothstep(0.30, 0.42, abs(fract(tx * 4.0) - 0.5));
              float bar = mix(1.0, 1.0 - 0.45 * bars, 1.0 - smoothstep(0.10, 0.35, aa.x * 2.4));
              alb = vec3(0.42, 0.285, 0.07) * (0.55 + 0.45 * st.g + 0.3 * h * fine) * bar * (1.0 - 0.5 * joint) * (1.0 - 0.30 * stain);
            }
            float wetK = clamp((uWet - 0.35) / 0.65, 0.0, 1.0), film = (0.30 + 0.70 * wetK) * (0.45 + 0.75 * stain + 0.35 * st.b) * (1.0 - 0.35 * joint);
            vec3 L = vLight + vec3(1.0, 0.66, 0.36) * 0.30 * exp(-(vW.x + 9.7) * 0.75);          // shop windows
            col = alb * L * (1.0 - 0.34 * film);
            vec2 suv = gl_FragCoord.xy * uPx; float room = max(uHor - suv.y, 0.0);
            vec2 q = suv + vec2((gr.b - 0.5) * 0.012, 0.0);
            vec3 refl = (min(textureLod(uMirror, q + vec2(0.0, min(0.035, room * 0.5)), 2.6).rgb, vec3(5.0)) + min(textureLod(uMirror, q - vec2(0.0, 0.03), 2.6).rgb, vec3(5.0))) * 0.5;
            float slant = 1.0 - smoothstep(0.0, 0.9, room * 2.2);
            col = mix(col, refl, clamp(film * (0.10 + 0.34 * slant), 0.0, 0.6));
          }
          #endif
        #endif
        col = mix(col, vFog.rgb, vFog.a);
        gl_FragColor = vec4(col, alpha);
      }`,
  });
  mat.alphaToCoverage = a2c;
  return mat;
}

function buildingMaterial(mirror) {
  return mkMat({
    defines: mirror ? { MIRROR: 1 } : {}, side: mirror ? THREE.BackSide : THREE.FrontSide,
    vs: /* glsl */`
      attribute vec4 color; attribute float aAnchor; attribute vec4 aB;
      varying vec2 vUv; flat varying vec4 vB; varying vec3 vCol; varying vec3 vLight; varying vec4 vFog; varying vec3 vRefl; varying float vRoof;
      void main(){
        vec3 wp = position;
        wp.z += wrapZ(aAnchor) - aAnchor;
        #ifdef MIRROR
          wp.y = -wp.y;
        #endif
        vec3 b = bendWorld(wp);
        vFog = fogAt(b); vCol = pow(color.rgb, vec3(2.2)); vB = aB; vUv = uv;
        vLight = ambient(normal); vRoof = normal.y;
        vec3 v = normalize(b - cameraPosition);
        #ifdef MIRROR
          v.y = -v.y;
        #endif
        vRefl = skyGrad(reflect(v, normal));
        gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
      }`,
    fs: /* glsl */`
      uniform sampler2D uNoise;
      varying vec2 vUv; flat varying vec4 vB; varying vec3 vCol; varying vec3 vLight; varying vec4 vFog; varying vec3 vRefl; varying float vRoof;
      float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main(){
        vec3 col;
        float dirt = 0.72 + 0.5 * texture2D(uNoise, vUv * vec2(0.045, 0.012) + vB.x).r;
        vec3 wall = vCol * vLight * dirt;
        if (vRoof > 0.5 || vB.y > 2.5) {
          col = wall * (vRoof > 0.5 ? 0.55 : 1.0);
        } else {
          vec2 cell = vec2(vUv.x / vB.z, vUv.y / vB.w);
          vec2 id = floor(cell), f = fract(cell);
          float h1 = hash(id + vB.x * 91.7), h2 = hash(id * 1.7 + vB.x * 13.1);
          vec2 aa = fwidth(cell) * 1.2 + 0.002;
          // detail inside a window (blinds, mullions, brightness steps) fades out well before the window itself
          float fine = 1.0 - smoothstep(0.05, 0.16, max(aa.x, aa.y));
          vec2 lo = vec2(0.22, 0.30), hi = vec2(0.80, 0.82);
          if (vB.y > 1.5) { lo = vec2(0.04, 0.07); hi = vec2(0.96, 0.93); }
          else if (vB.y > 0.5) { lo = vec2(0.0, 0.36); hi = vec2(1.0, 0.80); }
          vec2 w2 = smoothstep(lo - aa, lo + aa, f) * (1.0 - smoothstep(hi - aa, hi + aa, f));
          float win = w2.x * w2.y;
          if (vB.y > 0.5 && vB.y < 1.5) win *= step(0.5, mod(id.x, 5.0));          // piers between ribbon bays
          vec2 q = (f - lo) / (hi - lo);
          float litFrac = (0.07 + 0.24 * fract(vB.x * 7.31)) * (1.0 + 1.25 * uDusk);     // more rooms light up as it gets dark
          // offices light runs of bays on some floors; flats light scattered rooms
          float floorLit = hash(vec2(id.y, vB.x * 5.0));
          float on = vB.y > 1.5 ? step(1.0 - litFrac * 1.7, floorLit) * step(0.42, h1) : step(1.0 - litFrac, h1);
          vec3 warm = vec3(1.0, 0.70, 0.36), cool = vec3(0.78, 0.90, 1.0);
          vec3 lit = mix(warm, cool, step(0.66, h2)) * (0.35 + 0.9 * h2) * (0.5 + 0.7 * q.y);
          float blind = smoothstep(-aa.y, aa.y, q.y - (h1 * 0.8 + 0.1)) + step(0.5, h2) * 0.5;        // half-drawn blinds
          lit *= mix(0.80, mix(0.55, 1.0, min(blind, 1.0)), fine);
          vec3 glass = vRefl * 0.34 + vec3(0.006, 0.008, 0.012);
          vec3 pane = mix(glass, lit, on);
          // frames / mullions
          float bars = vB.y < 0.5 ? max(1.0 - smoothstep(0.03, 0.05, abs(q.x - 0.5)), 1.0 - smoothstep(0.02, 0.04, abs(q.y - 0.66)))
                                  : 1.0 - smoothstep(0.035, 0.06, abs(fract(q.x * (vB.y > 1.5 ? 1.0 : 3.0)) - 0.5) * (vB.y > 1.5 ? 0.0 : 1.0) + (vB.y > 1.5 ? 1.0 : 0.0));
          pane = mix(pane, vCol * vLight * 0.35, bars * fine);
          // wall details: floor slab line, sill shadow, air-conditioner boxes under some windows
          wall *= 1.0 - 0.22 * (1.0 - smoothstep(0.03, 0.06, f.y));
          wall *= 1.0 - 0.28 * smoothstep(lo.y, lo.y - 0.16, f.y) * step(vB.y, 1.5);
          if (vB.y < 0.5 && h2 > 0.42) {
            vec2 a0 = vec2(0.50, 0.07), a1 = vec2(0.76, 0.24);
            vec2 ab = step(a0, f) * step(f, a1);
            wall = mix(wall, vLight * (0.20 + 0.10 * step(0.5, fract(f.y * 40.0)) * fine), ab.x * ab.y * fine);
          }
          col = mix(wall, pane, win);
          // far away: fade to the average so sub-pixel windows do not shimmer
          float lod = clamp(max(aa.x, aa.y) * 2.0 - 0.28, 0.0, 1.0);
          vec2 ext = hi - lo;
          vec3 avg = mix(wall, mix(glass, mix(warm, cool, 0.35) * 0.62, litFrac * (vB.y > 1.5 ? 0.8 : 1.0)), ext.x * ext.y);
          col = mix(col, avg, lod);
          col *= 0.50 + 0.50 * smoothstep(0.0, 10.0, vUv.y);                      // grime + occlusion near the street
        }
        col = mix(col, vFog.rgb, vFog.a);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

function wireMaterial() {
  return mkMat({
    side: THREE.DoubleSide,
    vs: /* glsl */`
      attribute float aSide; attribute float aAnchor; varying vec4 vFog;
      void main(){
        vec3 wp = position; float az = wrapZ(aAnchor);
        wp.z += az - aAnchor;
        vec3 b = bendWorld(wp);
        vec4 mv = viewMatrix * vec4(b, 1.0);
        mv.y += aSide * max(0.008, -mv.z * 0.00055);       // never thinner than about a pixel
        vFog = fogAt(b);
        gl_Position = projectionMatrix * mv;
        // a span whose pole (this one or the next) is left out before the delivery door goes with it
        if (cleared(az) + cleared(az - 30.0) > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fs: /* glsl */`
      varying vec4 vFog;
      void main(){ gl_FragColor = vec4(mix(vec3(0.012, 0.013, 0.016), vFog.rgb, vFog.a), 1.0); }`,
  });
}

// uv marks on the untextured strip and scatter meshes: u 0 plain, 2 the dark heart of a canopy, 4..6 a leaf card (atlas
// u = (u - 4) / 2); v 1 on everything that leaves the kept-clear stretch before the delivery door (leaf cards always do).
const PLAIN = [0, 0, 0, 0], CLEAR = [0, 1, 0, 1];

// ---------------------------------------------------------------- strip (30 m modules, all alike: the mesh snaps along)
function buildStrip() {
  const g = new Geo();
  g.quadUv = PLAIN;
  const concrete = 0x8d8a84, paving = 0x76726b, kerb = 0x9a978f, soil = 0x26301f, dark = 0x2a2b2d, steel = 0x44484b;
  for (let zb = 60; zb > -570; zb -= MOD) {
    // ground rows every 5 m
    for (let k = 0; k < 6; k++) {
      const z0 = zb - k * 5, z1 = z0 - 5;
      const flat = (xa, xb, y, c) => g.quad([xa, y, z0], [xb, y, z0], [xb, y, z1], [xa, y, z1], c);
      const wallX = (x, ya, yb, c, face) => (face > 0 ? g.quad([x, ya, z0], [x, ya, z1], [x, yb, z1], [x, yb, z0], c) : g.quad([x, ya, z1], [x, ya, z0], [x, yb, z0], [x, yb, z1], c));
      flat(-260, -9.7, 0.17, dark);
      flat(-9.7, -5.95, 0.17, paving);
      flat(-5.95, -5.7, 0.17, k % 2 ? 0x1c1c1d : 0xb9b6ae);        // kerb stones, alternately painted
      wallX(-5.7, 0, 0.17, k % 2 ? 0x1c1c1d : 0xb9b6ae, 1);
      wallX(WORLD.roadR, 0, 0.24, kerb, -1);
      flat(WORLD.roadR, 5.5, 0.24, kerb); flat(5.5, 7.2, 0.24, soil); flat(7.2, 7.45, 0.24, kerb);
      wallX(7.45, 0, 0.24, kerb, 1);
      wallX(17.6, 0, 0.17, kerb, -1);
      flat(17.6, 260, 0.17, dark);
      // viaduct: box girder deck with parapets
      wallX(19.6, 8.9, 10.9, concrete, -1);                                                       // side facing us
      g.quad([19.6, 8.9, z1], [30.5, 8.9, z1], [30.5, 8.9, z0], [19.6, 8.9, z0], 0x4a4946);          // soffit
      g.quad([19.6, 10.9, z0], [19.6, 10.9, z1], [20.0, 10.9, z1], [20.0, 10.9, z0], concrete);
      // median fence rails
      for (const y of [0.75, 1.15]) g.box(6.33, y, z1, 6.37, y + 0.05, z0, 0x39453f, 'kf');
    }
    for (let k = 0; k < 12; k++) g.box(6.32, 0.24, zb - k * 2.5 - 0.03, 6.38, 1.25, zb - k * 2.5 + 0.03, 0x39453f, 'b');
    // viaduct pier with hammerhead
    const zp = zb - 15;
    g.box(23.9, 0.17, zp - 1.1, 26.1, 7.3, zp + 1.1, concrete, 'bt');
    g.box(20.2, 7.3, zp - 1.3, 29.9, 8.9, zp + 1.3, concrete, 't');
    // median lamp post: tapered pole, twin arms, luminaires (lit underside)
    g.cyl([6.35, 0.24, zb], [6.35, 9.2, zb], 0.13, 0.075, 6, steel, false);
    for (const s of [-1, 1]) {
      g.cyl([6.35, 9.15, zb], [6.35 + s * 1.6, 9.42, zb], 0.05, 0.04, 5, steel, false);
      g.cyl([6.35 + s * 1.6, 9.42, zb], [6.35 + s * 2.75, 9.32, zb], 0.04, 0.04, 5, steel, false);
      g.box(6.35 + s * 2.7 - 0.42, 9.20, zb - 0.16, 6.35 + s * 2.7 + 0.42, 9.34, zb + 0.16, 0x55595c, 'b');
      g.emit = 1; g.quad([6.35 + s * 2.7 - 0.36, 9.2, zb - 0.13], [6.35 + s * 2.7 + 0.36, 9.2, zb - 0.13], [6.35 + s * 2.7 + 0.36, 9.2, zb + 0.13], [6.35 + s * 2.7 - 0.36, 9.2, zb + 0.13], 0xffd9a0); g.emit = 0;
    }
    // utility pole on the kerb line with cross-arms (transformers differ from pole to pole: they are in the scatter mesh)
    const zu = zb - 15, px = -6.2;
    g.anchor = zu;
    g.cyl([px, 0.17, zu], [px, 9.4, zu], 0.14, 0.10, 6, 0x57524a, true, CLEAR);
    g.box(px - 1.1, 8.55, zu - 0.05, px + 1.1, 8.67, zu + 0.05, 0x4a463f, '', CLEAR);
    g.box(px - 0.8, 7.75, zu - 0.05, px + 0.8, 7.85, zu + 0.05, 0x4a463f, '', CLEAR);
    for (const ix of [-1.0, -0.35, 0.35, 1.0]) g.cyl([px + ix, 8.67, zu], [px + ix, 8.85, zu], 0.045, 0.03, 5, 0x9a9c98, true, CLEAR);
    g.anchor = 0;
  }
  return g;
}

// 20 spans of 30 m, wrapped like the scatter mesh, so every span keeps its own sag wherever the bike is
function buildWires(rng) {
  const pos = [], side = [], idx = [], anc = [];
  let anchor = 0;
  const span = (ax, ay, az, bx, by, bz, sag, n = 8) => {
    const base = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const t = i / n, y = ay + (by - ay) * t - sag * 4 * t * (1 - t);
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      pos.push(x, y, z, x, y, z); side.push(-1, 1); anc.push(anchor, anchor);
    }
    for (let i = 0; i < n; i++) { const k = base + i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  };
  for (let zb = 0; zb > -L; zb -= MOD) {
    const za = zb - 15, zc = za - MOD, px = -6.2;
    anchor = za;
    for (const ix of [-1.0, -0.35, 0.35, 1.0]) span(px + ix, 8.85, za, px + ix, 8.85, zc, rng.range(0.45, 0.8));
    for (const ix of [-0.7, 0.7]) span(px + ix, 7.86, za, px + ix, 7.86, zc, rng.range(0.6, 1.0));
    span(px + 0.05, 6.4, za, px + 0.05, 6.4, zc, 1.1); span(px - 0.08, 6.25, za, px - 0.08, 6.25, zc, 1.25); span(px + 0.1, 6.1, za, px + 0.1, 6.1, zc, 0.95);
    // service drops to the shop-houses, and now and then a line across the road to the median lamp
    span(px, 7.8, za, -9.9, rng.range(5.5, 8), za - rng.range(3, 12), 0.4, 4);
    span(px, 6.3, za, -9.9, rng.range(4.5, 6.5), za + rng.range(2, 9), 0.5, 4);
    if (rng.chance(0.45)) span(px, 7.7, za, 6.35, 8.3, za - 15, 0.9, 10);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('aAnchor', new THREE.BufferAttribute(new Float32Array(anc), 1));
  geo.setAttribute('aSide', new THREE.BufferAttribute(new Float32Array(side), 1));
  geo.setIndex(idx);
  return geo;
}

// ---------------------------------------------------------------- buildings
function buildBuildings(rng, glow) {
  const P = [], N = [], C = [], UV = [], A = [], B = [], I = [];
  const col = new THREE.Color();
  let n = 0;
  const vert = (x, y, z, nx, ny, nz, u, v, hex, anchor, bb) => {
    col.setHex(hex, THREE.LinearSRGBColorSpace);
    P.push(x, y, z); N.push(nx, ny, nz); UV.push(u, v); C.push(col.r * 255, col.g * 255, col.b * 255, 255); A.push(anchor); B.push(bb[0], bb[1], bb[2], bb[3]);
    return n++;
  };
  const face = (p, nrm, uv, hex, anchor, bb) => {
    const i0 = n;
    for (let k = 0; k < 4; k++) vert(p[k][0], p[k][1], p[k][2], nrm[0], nrm[1], nrm[2], uv[k][0], uv[k][1], hex, anchor, bb);
    I.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  };
  const box = (x0, x1, y0, y1, z0, z1, hex, style, cw, fh, anchor) => {
    const bb = [rng.range(0, 10), style, cw, fh];
    const w = x1 - x0, d = z1 - z0, h = y1 - y0;
    face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], [[0, 0], [d, 0], [d, h], [0, h]], hex, anchor, bb);
    face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], [[0, 0], [d, 0], [d, h], [0, h]], hex, anchor, bb);
    face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], [[0, 0], [w, 0], [w, h], [0, h]], hex, anchor, bb);
    face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], [[0, 0], [w, 0], [w, h], [0, h]], hex, anchor, bb);
    face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [[0, 0], [w, 0], [w, d], [0, d]], hex, anchor, bb);
  };
  const facades = [0xb9b1a2, 0xa7a59e, 0xc4b79f, 0x8f9aa0, 0x9c8f84, 0xb0a48f, 0x7f8a8c, 0xc9c2b4, 0x8a7f78, 0xa9b0ae];
  const glassT = [0x4f6272, 0x5a6a70, 0x6b7884, 0x4a5560, 0x73807f];
  const shops = [];
  // row A: shop-houses along the left sidewalk
  for (let z = 0; z > -L;) {
    const w = rng.range(6, 13);
    const slotHere = (len) => inKerbSlot(z, 0.5) || inKerbSlot(z - len, 0.5) || inKerbSlot(z - len / 2, 0.5);
    if (rng.chance(0.08)) { const gap = rng.range(3, 6); if (!slotHere(gap)) { z -= gap; continue; } }            // alley
    const tall = rng.chance(0.14);
    const h = tall ? rng.range(26, 46) : rng.range(8.5, 19);
    const d = rng.range(11, 17), zc = z - w / 2, setback = tall && !slotHere(w) ? rng.range(0, 2.5) : 0;
    box(-9.8 - setback - d, -9.8 - setback, 0, h, z - w, z, rng.pick(facades), tall ? rng.int(1, 2) : rng.int(0, 1), rng.range(1.7, 2.5), tall ? 3.5 : rng.range(3.0, 3.4), zc);
    if (rng.chance(0.6)) box(-9.8 - setback - d * 0.6, -9.8 - setback - d * 0.25, h, h + rng.range(1.5, 3.2), zc - w * 0.2, zc + w * 0.2, 0x7b7a76, 3, 3, 3, zc);   // roof hut / tank
    shops.push({ z0: z - w, z1: z, h, setback });
    z -= w;
  }
  // row B: mid-rises behind; row C: towers; right side beyond the viaduct
  for (let z = -10; z > -L; z -= rng.range(26, 46)) {
    const w = rng.range(18, 32), d = rng.range(18, 30), h = rng.range(34, 82), x1 = -30 - rng.range(0, 14);
    box(x1 - d, x1, 0, h, z - w, z, rng.pick(facades), rng.int(0, 2), rng.range(1.7, 2.6), 3.3, z - w / 2);
    if (rng.chance(0.5)) box(x1 - d * 0.7, x1 - d * 0.3, h, h + rng.range(3, 6), z - w * 0.7, z - w * 0.3, 0x77756f, 3, 3, 3, z - w / 2);
  }
  for (let z = -30; z > -L; z -= rng.range(55, 95)) {
    const w = rng.range(26, 40), d = rng.range(26, 38), h = rng.range(105, 195), x1 = -75 - rng.range(0, 70), zc = z - w / 2;
    box(x1 - d, x1, 0, h, z - w, z, rng.pick(glassT), 2, rng.range(1.5, 2.2), 3.9, zc);
    if (rng.chance(0.6)) box(x1 - d * 0.8, x1 - d * 0.2, h, h + rng.range(6, 16), z - w * 0.8, z - w * 0.2, rng.pick(glassT), 2, 1.8, 3.9, zc);
    glow.add(x1 - d / 2, h + 17, zc, 0.9, 2.2, 0.12, 0.06, 0);         // aircraft warning light
  }
  for (let z = -5; z > -L; z -= rng.range(28, 60)) {
    const tower = rng.chance(0.3);
    const w = rng.range(20, 36), d = rng.range(20, 34), h = tower ? rng.range(90, 170) : rng.range(24, 64), x0 = 34 + rng.range(0, tower ? 60 : 16), zc = z - w / 2;
    box(x0, x0 + d, 0, h, z - w, z, tower ? rng.pick(glassT) : rng.pick(facades), tower ? 2 : rng.int(0, 2), tower ? 1.9 : rng.range(1.7, 2.6), tower ? 3.9 : 3.3, zc);
    if (tower) glow.add(x0 + d / 2, h + 3, zc, 0.9, 2.2, 0.12, 0.06, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(UV), 2));
  geo.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(C), 4, true));
  geo.setAttribute('aAnchor', new THREE.BufferAttribute(new Float32Array(A), 1));
  geo.setAttribute('aB', new THREE.BufferAttribute(new Float32Array(B), 4));
  geo.setIndex(I);
  return { geo, shops, tris: I.length / 3 };
}

// ---------------------------------------------------------------- scatter (unique objects, wrapped)
// Street tree: trunk, two limbs and many small leaf cards: a third of them fill the heart of the crown, in deep shade. Card normals point out of the
// canopy, so light and shade follow the crown and not the single card.
function tree(g, rng, x, z, scale = 1, cards = 58) {
  g.anchor = z;
  const h = rng.range(3.5, 4.3) * scale, lean = rng.range(-0.4, 0.4), bark = 0x3b332b;
  const tx = x + lean * 0.4, tz = z + rng.range(-0.3, 0.3), rx = rng.range(1.75, 2.15) * scale, ry = rng.range(1.45, 1.85) * scale, cy = h + ry * 0.72;
  g.cyl([x, 0.17, z], [tx, h + 0.2, tz], 0.17 * scale, 0.11 * scale, 6, bark, false, CLEAR);
  for (let k = 0; k < 2; k++) { const an = rng.range(0, 6.28); g.cyl([tx, h - 0.5 * scale, tz], [tx + Math.cos(an) * rx * 0.55, h + ry * 0.55, tz + Math.sin(an) * rx * 0.55], 0.07 * scale, 0.035 * scale, 4, bark, false, CLEAR); }
  // the crown is three overlapping lobes; cards sit on their skin, golden-angle spread so no side goes bald
  const lobes = [[0, 0, 0, 1]];
  for (let k = 0, a0 = rng.range(0, 6.28); k < 2; k++) { const an = a0 + k * 2.7 + rng.range(-0.4, 0.4); lobes.push([Math.cos(an) * rx * 0.55, ry * rng.range(-0.1, 0.45), Math.sin(an) * rx * 0.55, rng.range(0.60, 0.74)]); }
  const greens = [0x5c7040, 0x66794a, 0x526636, 0x70804a, 0x4b5d33];
  const inner = Math.round(cards * 0.3);
  for (let i = 0; i < cards; i++) {
    const heart = i >= cards - inner;
    const L2 = lobes[heart || i % 5 < 3 ? 0 : (i % 5) - 2], u = heart ? 0.8 - 1.6 * ((i - cards + inner + 0.5) / inner) : 1 - 1.88 * ((i + 0.5) / (cards - inner)), an = i * 2.39996 + rng.range(-0.3, 0.3), r = Math.sqrt(Math.max(0, 1 - u * u)), kr = heart ? rng.range(0.15, 0.5) : rng.range(0.74, 1.02) * L2[3];
    const dx = Math.cos(an) * r, dy = u, dz = Math.sin(an) * r;
    const px = tx + L2[0] + dx * rx * kr, py = cy + L2[1] + dy * ry * kr, pz = tz + L2[2] + dz * rx * kr;
    // light normal: out of the whole crown
    let nx = (px - tx) / rx, ny = (py - cy) / ry + 0.15, nz = (pz - tz) / rx; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    // card plane: roughly facing out, tumbled
    const fx = dx + rng.range(-0.7, 0.7), fy = dy + rng.range(-0.5, 0.7), fz = dz + rng.range(-0.7, 0.7), fl = Math.hypot(fx, fy, fz) || 1;
    let ax = fz / fl, az = -fx / fl; const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
    const bx = (fy / fl) * az, by = (fz / fl) * ax - (fx / fl) * az, bz = -(fy / fl) * ax;
    const sz = rng.range(0.48, 0.74) * scale * (0.8 + 0.4 * L2[3]) * (cards < 40 ? 1.35 : 1) * (heart ? 1.15 : 1), ro = rng.range(0, 6.28), c = Math.cos(ro) * sz, q = Math.sin(ro) * sz;
    const col = greens[rng.int(0, 4)], uo = 4 + rng.int(0, 1), vo = rng.int(0, 1) * 0.5;
    // darker underneath and inside: carried in the emit byte (the foliage branch reads it as occlusion)
    g.emit = heart ? 0.10 : Math.max(0.15, Math.min(1, 0.50 + 0.42 * (py - cy) / ry + 0.35 * (kr / L2[3] - 0.86)));
    const at = (e, f) => [px + ax * (e * c - f * q) + bx * (e * q + f * c), py + by * (e * q + f * c), pz + az * (e * c - f * q) + bz * (e * q + f * c)];
    const P = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], UV = [[uo, vo], [uo + 1, vo], [uo + 1, vo + 0.5], [uo, vo + 0.5]];
    const i0 = g.n;
    for (let k = 0; k < 4; k++) g.v(P[k][0], P[k][1], P[k][2], nx, ny, nz, col, UV[k][0], UV[k][1]);
    g.triN(i0, i0 + 1, i0 + 2, 0.25, -0.1, 1); g.triN(i0, i0 + 2, i0 + 3, 0.25, -0.1, 1);              // one face, turned to the traffic: nobody sees a tree from its far side
  }
  g.emit = 0;
}

// median shrub: a dark heart with a dozen leaf cards
function bush(g, rng, x, z, r) {
  const greens = [0x5c7040, 0x526636, 0x66794a], y0 = 0.24 + r * 0.45;
  g.ellipsoid(x, y0, z, r * 0.62, r * 0.55, r * 0.95, 0x1c2414, 5, 3, { uv: () => [2, 0] });
  for (let i = 0; i < 12; i++) {
    const an = i * 2.39996 + rng.range(-0.3, 0.3), up = 0.15 + 0.85 * ((i * 5) % 12) / 12, q = Math.sqrt(1 - up * up * 0.9);
    const nx = Math.cos(an) * q, nz = Math.sin(an) * q, px = x + nx * r * 0.62, pz = z + nz * r * 1.05, py = y0 + up * r * 0.50, sz = r * rng.range(0.62, 0.85), t = rng.range(-0.5, 0.5);
    const ax = nz, az = -nx, l = Math.hypot(ax, az) || 1, dx = ax / l * sz, dz = az / l * sz, ux = -nx * 0.5 * sz, uz = -nz * 0.5 * sz, uy = sz * 0.85, uo = 4 + rng.int(0, 1), vo = rng.int(0, 1) * 0.5;
    g.emit = 0.45 + 0.5 * up; const col = greens[i % 3], i0 = g.n;
    g.v(px - dx - ux, py - uy, pz - dz - uz, nx, 0.6, nz, col, uo, vo); g.v(px + dx - ux, py - uy + t * sz * 0.3, pz + dz - uz, nx, 0.6, nz, col, uo + 1, vo);
    g.v(px + dx + ux, py + uy, pz + dz + uz, nx, 0.8, nz, col, uo + 1, vo + 0.5); g.v(px - dx + ux, py + uy + t * sz * 0.3, pz - dz + uz, nx, 0.8, nz, col, uo, vo + 0.5);
    g.triN(i0, i0 + 1, i0 + 2, -0.3, 0.3, 1); g.triN(i0, i0 + 2, i0 + 3, -0.3, 0.3, 1);
  }
  g.emit = 0;
}

// Leaf clusters, 2 x 2 variants: G = coverage, R = leaf shade x coverage (so mips never bleed a dark rim)
function leafTexture() {
  const S = 128, [c, g] = makeCanvas(S * 2, S * 2), rng = new RNG(616);
  g.fillStyle = '#000'; g.fillRect(0, 0, S * 2, S * 2);
  for (let q = 0; q < 4; q++) {
    g.save(); g.beginPath(); g.rect((q & 1) * S, (q >> 1) * S, S, S); g.clip(); g.translate((q & 1) * S + S / 2, (q >> 1) * S + S / 2);
    const n = 62;
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996 + q, r = Math.sqrt((i + 0.5) / n) * S * 0.40 * rng.range(0.82, 1.08), l = rng.range(9, 15), w = l * rng.range(0.36, 0.5), v = Math.round(rng.range(95, 235) * (0.75 + 0.25 * i / n));
      g.save(); g.translate(Math.cos(a) * r, Math.sin(a) * r); g.rotate(a + rng.range(-0.9, 0.9));
      g.fillStyle = `rgb(${v},255,0)`;
      g.beginPath(); g.moveTo(-l * 0.6, 0); g.quadraticCurveTo(0, -w, l * 0.7, 0); g.quadraticCurveTo(0, w, -l * 0.6, 0); g.fill();
      g.strokeStyle = `rgb(${Math.round(v * 0.72)},255,0)`; g.lineWidth = 1; g.beginPath(); g.moveTo(-l * 0.5, 0); g.lineTo(l * 0.6, 0); g.stroke();
      g.restore();
    }
    g.restore();
  }
  return canvasTex(c, { data: true, name: 'leaves', aniso: 4 });
}

function palm(g, rng, x, z) {
  g.anchor = z;
  const h = rng.range(6.5, 9.5), lx = rng.range(-0.7, 0.7), lz = rng.range(-0.7, 0.7);
  g.tube([[x, 0.24, z], [x + lx * 0.25, h * 0.4, z + lz * 0.25], [x + lx * 0.7, h * 0.8, z + lz * 0.7], [x + lx, h, z + lz]], [0.19, 0.15, 0.12, 0.11], 5, 0x4a4338, { caps: false });
  const tx = x + lx, tz = z + lz, n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.28 + rng.range(-0.2, 0.2), len = rng.range(2.6, 3.6), droop = rng.range(0.9, 1.9), rise = rng.range(0.2, 1.0);
    const pts = [], rad = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5, r = len * t;
      pts.push([tx + Math.cos(a) * r, h + rise * Math.sin(t * 3.1) - droop * t * t, tz + Math.sin(a) * r]);
      rad.push([0.05 + 0.42 * Math.sin(Math.min(1, t * 1.25) * 3.14) * (1 - t * 0.35), 0.03]);
    }
    g.tube(pts, rad, 3, i % 2 ? 0x45582f : 0x3a4c2a, { caps: false, side: [-Math.sin(a), 0, Math.cos(a)] });
  }
  g.ellipsoid(tx, h - 0.15, tz, 0.3, 0.35, 0.3, 0x3a3020, 5, 3);
}

function person(g, rng, x, z) {
  g.anchor = z;
  const h = rng.range(1.52, 1.78), top = rng.pick([0x5d6f8c, 0xa8503f, 0x6d8c98, 0xc9c0ac, 0x8f8a96, 0xb0935a, 0x5f8a6c]), legs = rng.pick([0x3a4664, 0x4c4238, 0x66666a]);
  const y0 = 0.17, k = h / 1.7, skin = rng.pick([0x8a5c42, 0x9c6a4c, 0xa87556, 0x74503a]), step = rng.range(0.03, 0.15), turn = rng.range(-0.35, 0.35);
  const c = Math.cos(turn), n = Math.sin(turn), at = (dx, y, dz) => [x + dx * k * c + dz * k * n, y0 + y * k, z - dx * k * n + dz * k * c];
  for (const s of [-1, 1]) {
    g.tube([at(s * 0.10, 0.0, s * step), at(s * 0.10, 0.45, s * step * 0.45), at(s * 0.09, 0.88, 0)], [[0.05, 0.055], [0.062, 0.068], [0.09, 0.095]], 4, legs, { caps: false });
    g.tube([at(s * 0.185, 1.40, 0), at(s * 0.235, 1.13, -s * step * 0.3), at(s * 0.225, 0.86, 0.05 - s * step * 0.8)], [[0.055, 0.06], [0.042, 0.045], [0.032, 0.035]], 4, top, { caps: false });
    g.ellipsoid(...at(s * 0.225, 0.81, 0.06 - s * step * 0.8), 0.035, 0.05, 0.035, skin, 4, 2);
    g.ellipsoid(...at(s * 0.170, 1.375, 0), 0.075 * k, 0.072 * k, 0.080 * k, top, 5, 2);                            // shoulder: closes the joint
  }
  g.tube([at(0, 0.82, 0), at(0, 1.02, 0), at(0, 1.28, 0), at(0, 1.42, 0), at(0, 1.47, 0)], [[0.185, 0.118], [0.155, 0.105], [0.185, 0.115], [0.165, 0.09], [0.06, 0.055]], 6, top);
  g.cyl(at(0, 1.44, 0), at(0, 1.54, 0.01), 0.048 * k, 0.045 * k, 5, skin, false);
  g.ellipsoid(...at(0, 1.60, 0.015), 0.078 * k, 0.105 * k, 0.092 * k, skin, 6, 3);
  g.ellipsoid(...at(0, 1.635, -0.012), 0.086 * k, 0.092 * k, 0.095 * k, rng.pick([0x14100e, 0x1d1713, 0x2a2622]), 6, 3);    // hair
}

function stall(g, rng, x, z, glow) {
  g.anchor = z;
  const canopy = rng.pick([0xb83228, 0x2a5a8a, 0xd8a020, 0x2a7a54, 0xcfc8b8]);
  g.box(x - 0.9, 0.17, z - 0.6, x + 0.9, 1.05, z + 0.6, 0x6a5a48);
  g.box(x - 0.95, 1.05, z - 0.65, x + 0.95, 1.10, z + 0.65, 0xa8a49a);
  for (const [sx, sz] of [[-0.85, -0.55], [0.85, -0.55], [-0.85, 0.55], [0.85, 0.55]]) g.cyl([x + sx, 1.1, z + sz], [x + sx, 2.25, z + sz], 0.025, 0.025, 4, 0x55595c, false);
  // pitched canopy
  g.quad([x - 1.25, 2.2, z + 0.95], [x + 1.25, 2.2, z + 0.95], [x + 1.25, 2.62, z], [x - 1.25, 2.62, z], canopy);
  g.quad([x + 1.25, 2.2, z - 0.95], [x - 1.25, 2.2, z - 0.95], [x - 1.25, 2.62, z], [x + 1.25, 2.62, z], canopy);
  g.quad([x - 1.25, 2.2, z + 0.95], [x - 1.25, 2.62, z], [x + 1.25, 2.62, z], [x + 1.25, 2.2, z + 0.95], 0x2a2420);   // underside
  g.quad([x + 1.25, 2.2, z - 0.95], [x + 1.25, 2.62, z], [x - 1.25, 2.62, z], [x - 1.25, 2.2, z - 0.95], 0x2a2420);
  g.emit = 1; g.box(x - 0.5, 1.1, z - 0.3, x + 0.5, 1.45, z + 0.3, 0xffcf8a); g.emit = 0;      // lit display case
  g.emit = 1; g.ellipsoid(x + 0.3, 2.05, z + 0.5, 0.06, 0.08, 0.06, 0xfff0c0, 5, 3); g.emit = 0;
  glow.add(x + 0.3, 2.05, z + 0.5, 1.5, 2.6, 1.7, 0.75, 0.6);
  glow.add(x - 0.3, 1.5, z, 1.9, 1.0, 0.62, 0.26, 0.0);
}

function billboard(g, s, rng, x, z, signs, idx, glow) {
  g.anchor = z; s.anchor = z;
  const h = rng.range(15, 21), w = 11.5, ph = 5.6, steel = 0x4f5356;
  g.cyl([x, 0.17, z], [x, h, z], 0.42, 0.34, 8, steel, false);
  g.box(x - w / 2, h, z - 0.35, x + w / 2, h + 0.3, z + 0.35, steel);
  g.box(x - w / 2 - 0.12, h + 0.3, z - 0.02, x + w / 2 + 0.12, h + 0.3 + ph + 0.2, z + 0.20, 0x1c1d1f, 'k');
  s.emit = 1;
  s.quad([x - w / 2, h + 0.4, z + 0.21], [x + w / 2, h + 0.4, z + 0.21], [x + w / 2, h + 0.4 + ph, z + 0.21], [x - w / 2, h + 0.4 + ph, z + 0.21], 0xdcdcdc, signs.billboard[idx % signs.billboard.length]);
  s.emit = 0;
  for (let k = 0; k < 4; k++) g.cyl([x - w / 2 + 1.4 + k * 2.9, h + 0.3, z + 0.2], [x - w / 2 + 1.4 + k * 2.9, h + 0.15, z + 1.3], 0.03, 0.05, 4, steel, true);   // light arms
  glow.add(x, h + 0.4 + ph / 2, z + 0.6, 7.5, 0.34, 0.28, 0.22, 0.25);
}

function footbridge(g, s, z, signs, glow) {
  g.anchor = z; s.anchor = z;
  const conc = 0x86837d, steel = 0x4c5356, x0 = -8.9, x1 = 18.9, yd = 5.75;
  g.box(x0, yd - 0.55, z - 1.5, x1, yd, z + 1.5, conc);                               // deck girder
  for (const x of [-8.3, 6.35, 18.3]) g.box(x - 0.45, 0.17, z - 0.7, x + 0.45, yd - 0.55, z + 0.7, conc, 'bt');
  for (const dz of [-1.5, 1.45]) g.box(x0, yd, z + dz, x1, yd + 1.15, z + dz + 0.05, 0x39453f);    // solid balustrade
  // roof on posts
  for (let x = x0 + 0.4; x < x1; x += 3.4) for (const dz of [-1.42, 1.42]) g.cyl([x, yd + 1.15, z + dz], [x, yd + 2.75, z + dz], 0.045, 0.045, 4, steel, false);
  g.box(x0 - 0.2, yd + 2.75, z - 1.8, x1 + 0.2, yd + 2.87, z + 1.8, 0x2f3a3c);
  // stairs down to the left sidewalk (along the road)
  for (let k = 0; k < 12; k++) g.box(-9.5, yd - 0.55 - k * 0.45, z + 1.5 + k * 0.62, -7.6, yd - k * 0.45, z + 1.5 + (k + 1) * 0.62, conc, 'b');
  g.box(-9.5, 0.17, z + 1.5 + 12 * 0.62, -7.6, yd - 0.55 - 11 * 0.45, z + 1.5 + 12 * 0.62 + 0.3, conc, 'b');
  // lit banners on the balustrade facing the traffic
  s.emit = 0.85;
  s.quad([-4.6, yd + 0.05, z + 1.56], [3.4, yd + 0.05, z + 1.56], [3.4, yd + 1.05, z + 1.56], [-4.6, yd + 1.05, z + 1.56], 0xe6e6e6, signs.banner[1]);
  s.quad([8.4, yd + 0.05, z + 1.56], [16.4, yd + 0.05, z + 1.56], [16.4, yd + 1.05, z + 1.56], [8.4, yd + 1.05, z + 1.56], 0xe6e6e6, signs.banner[0]);
  s.emit = 0;
  // strip lights under the roof
  for (let x = x0 + 2; x < x1; x += 3.4) { g.emit = 1; g.box(x - 0.5, yd + 2.68, z - 0.06, x + 0.5, yd + 2.75, z + 0.06, 0xdfeaff); g.emit = 0; glow.add(x, yd + 2.6, z, 1.1, 0.9, 1.0, 1.15, 0.15); }
  glow.add(-0.6, yd + 0.6, z + 1.8, 5.0, 0.22, 0.24, 0.26, 0.4);
}

export function createRoadside(scene, noise, glow, roadUniforms) {
  const rng = new RNG(2024), rng2 = new RNG(3107), leaves = leafTexture();
  const atlas = buildSignAtlas(), signs = atlas.R;
  const matStrip = propMaterial({ lamps: true, paving: roadUniforms, clear: 1 }), matScatter = propMaterial({ wrap: true, a2c: true, leaf: leaves, clear: 1 }), matSign = propMaterial({ wrap: true, tex: atlas.tex, clear: 2 });
  const meshes = [];
  const add = (geo, mat, order) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = order; scene.add(m); meshes.push(m); return m; };

  // strip + wires
  const sg = buildStrip();
  const strip = add(sg.build(true, true), matStrip, 1);
  add(buildWires(rng2), wireMaterial(), 5);
  for (let i = 0; i < 252; i++) rng.next();                                  // keeps the street layout below as it was tuned

  // buildings (+ mirrored twin for the road reflection)
  const b = buildBuildings(rng, glow);
  add(b.geo, buildingMaterial(false), 1);
  const buildingsMirror = add(b.geo, buildingMaterial(true), -60);

  // scatter
  const g = new Geo(), s = new Geo();
  g.quadUv = PLAIN;
  for (let z = -15; z > -L; z -= MOD) {                                      // pole transformers
    if (!rng2.chance(0.4)) continue;
    g.anchor = z;
    g.cyl([-5.82, 6.6, z], [-5.82, 7.5, z], 0.26, 0.26, 8, 0x5c6266, true, CLEAR); g.box(-6.3, 6.5, z - 0.12, -5.6, 6.6, z + 0.12, 0x3a3d40, '', CLEAR);
  }
  // shopfronts, blade signs and awnings on the shop-houses
  b.shops.forEach((sh, i) => {
    const zc = (sh.z0 + sh.z1) / 2, x = -9.78 - sh.setback;
    s.anchor = zc; g.anchor = zc;
    // lettered fascia over a dimmer window front (the atlas tile holds both)
    const r = signs.shop[i % signs.shop.length], shut = signs.shutter[i % signs.shop.length], vm = r[3] - (r[3] - r[1]) * (34.5 / 112), ym = 4.6 - 4.43 * (34.5 / 112);
    s.emit = 0.62; s.quad([x, ym, sh.z1 - 0.15], [x, ym, sh.z0 + 0.15], [x, 4.6, sh.z0 + 0.15], [x, 4.6, sh.z1 - 0.15], 0xffffff, [r[0], vm, r[2], r[3]]);
    s.emit = shut ? 0.03 : 0.50; s.quad([x, 0.17, sh.z1 - 0.15], [x, 0.17, sh.z0 + 0.15], [x, ym, sh.z0 + 0.15], [x, ym, sh.z1 - 0.15], 0xffffff, [r[0], r[1], r[2], vm]);
    s.emit = 0;
    if (!shut) glow.add(x + 1.2, 2.0, zc, 5.0, 0.36, 0.27, 0.16, 0.5);     // light spilling onto the sidewalk
    // nothing may hang over the middle of a kerb slot: the delivery door and the bus shelters stand there
    const clear = (z) => slotDist(z) > 4.5;
    if (rng.chance(0.55)) {
      const y = rng.range(4.9, 7.2), zb = rng.range(sh.z0 + 1, sh.z1 - 1), rb = signs.blade[rng.int(0, signs.blade.length - 1)];
      if (clear(zb)) {
        g.anchor = s.anchor = zb;
        g.box(x, y - 0.1, zb - 0.07, x + 1.3, y + 3.5, zb + 0.07, 0x1a1b1d, 'k', CLEAR);
        s.emit = 1; s.quad([x + 0.12, y, zb + 0.08], [x + 1.22, y, zb + 0.08], [x + 1.22, y + 3.3, zb + 0.08], [x + 0.12, y + 3.3, zb + 0.08], 0xd0d0d0, rb); s.emit = 0;
        g.anchor = s.anchor = zc;
        glow.add(x + 0.7, y + 1.65, zb + 0.3, 2.6, 0.5, 0.36, 0.26, 0.3);
      }
    }
    if (rng.chance(0.3)) {
      const c = rng.pick([0x8a3a30, 0x3a5a7a, 0x4a6a4a, 0x9a8a6a]);
      if (clear(sh.z0) && clear(sh.z1) && clear(zc)) {
        g.quad([x, 4.75, sh.z1 - 0.3], [x + 1.3, 4.35, sh.z1 - 0.3], [x + 1.3, 4.35, sh.z0 + 0.3], [x, 4.75, sh.z0 + 0.3], c);
        g.quad([x, 4.73, sh.z0 + 0.3], [x + 1.3, 4.33, sh.z0 + 0.3], [x + 1.3, 4.33, sh.z1 - 0.3], [x, 4.73, sh.z1 - 0.3], 0x3a332c);
      }
    }
  });
  // trees along the sidewalk (kept out of kerb slots and away from gate slots), palms on the median
  for (let z = -6; z > -L; z -= rng.range(9, 15)) {
    if (rng.chance(0.12)) continue;
    let zt = z;
    if (nearGateSlot(zt, 4.2)) zt += 6;                                   // step clear of a banner gantry
    if (inKerbSlot(zt, 2.2) || nearGateSlot(zt, 4.2)) continue;
    tree(g, rng2, -7.2 + rng2.range(-0.3, 0.3), zt, rng2.range(0.9, 1.2), 88);
  }
  for (let z = -15; z > -L; z -= 30) { if (rng.chance(0.8)) palm(g, rng, 6.35, z + rng.range(-1.5, 4)); }
  // street life: stalls, people, bollards (none of them inside a kerb slot). People are many small triangles, so they get
  // a mesh of their own of which only the stretch near the bike is drawn.
  const gp = new Geo(), crowd = [];
  gp.quadUv = PLAIN;
  const passer = (x, z) => { const i0 = gp.idx.length; person(gp, rng, x, z); crowd.push({ s: -z, i0, i1: gp.idx.length }); };
  for (let z = -20; z > -L; z -= rng.range(22, 60)) {
    let zs = z;
    if (inKerbSlot(zs, 2.5)) zs += (((-zs % 100) + 100) % 100) > 50 ? -13 : 13;    // slide out of the slot instead of dropping the stall
    if (inKerbSlot(zs, 2.5)) continue;
    stall(g, rng, -8.6, zs, glow);
    for (let k = 0; k < rng.int(1, 3); k++) passer(-7.4 + rng.range(-0.3, 0.5), zs + rng.range(-1.6, 1.6));
  }
  for (let z = -8; z > -L; z -= rng.range(8, 24)) { if (!inKerbSlot(z, 0.6)) passer(rng.range(-9.2, -6.4), z); }
  for (let z = -4; z > -L; z -= 6) { if (inKerbSlot(z, 0.3)) continue; g.anchor = z; g.cyl([-5.95, 0.17, z], [-5.95, 0.95, z], 0.06, 0.06, 4, 0x2a2c2e, false); }
  // landmarks: a footbridge and billboards (shelters and banner gantries are props placed by the route)
  footbridge(g, s, -300, signs, glow);
  [[-12.6, -70], [19.0, -125], [-12.6, -235], [19.0, -345], [-12.6, -390], [19.0, -490], [-12.6, -540]].forEach(([x, z], i) => billboard(g, s, rng, x, z, signs, i, glow));
  // ---- from here on: far-side and median dressing that the low tier leaves out
  const essentialIndices = g.idx.length;
  for (let z = -3; z > -L; z -= rng.range(4.5, 9)) {
    g.anchor = z; const r = rng.range(0.45, 0.8), x = rng.pick([5.9, 6.8]);
bush(g, rng2, x, z, r);
  }
  for (let z = -10; z > -L; z -= rng.range(24, 46)) tree(g, rng2, 18.6, z, rng2.range(1.0, 1.45), 32);
  // street-lamp glows (wrapped copies of the 30 m rhythm); flagged so they follow the lamps switching on
  for (let z = 0; z > -L; z -= MOD) { glow.add(3.65, 9.14, z, 1.25, 3.0, 1.95, 0.9, 1, 1); glow.add(9.05, 9.14, z, 1.25, 3.0, 1.95, 0.9, 1, 1); }
  glow.commit();

  const scatterGeo = g.build(true, true), signGeo = s.build(true, true);
  add(scatterGeo, matScatter, 1);
  add(signGeo, matSign, 1);
  // people sorted along the route, listed twice, so any window of the 600 m loop is one run of indices
  for (const c of crowd) c.s = ((c.s % L) + L) % L;
  crowd.sort((a, b) => a.s - b.s);
  const pIdx = [], pAt = [], pS = [];
  for (let k = 0; k < 2; k++) for (const c of crowd) { pS.push(c.s + k * L); pAt.push(pIdx.length); for (let i = c.i0; i < c.i1; i++) pIdx.push(gp.idx[i]); }
  pAt.push(pIdx.length); gp.idx = pIdx;
  const crowdGeo = gp.build(true, true), crowdMesh = add(crowdGeo, matScatter, 1);
  let crowdAhead = 300;
  const crowdFrom = (sv) => { let i = 0; while (i < pS.length && pS[i] < sv) i++; return i; };
  const tris = { strip: sg.tris, scatter: g.tris, scatterEssential: essentialIndices / 3, signs: s.tris, buildings: b.tris };
  return {
    tris, signCanvas: atlas.canvas,
    update(zBike) { strip.position.z = Math.round(zBike / MOD) * MOD;
      const s0 = (((-zBike - 12) % L) + L) % L, a = pAt[crowdFrom(s0)], b2 = pAt[crowdFrom(s0 + 12 + crowdAhead)];
      crowdGeo.setDrawRange(a, b2 - a); crowdMesh.visible = b2 > a;
    },
    // quality tiers: the low tier drops the mirrored buildings and the far-side dressing
    setDetail({ mirror = true, dressing = true, people = 300 } = {}) {
      crowdAhead = people;                                                    // metres ahead that passers-by are drawn
      buildingsMirror.visible = mirror;
      scatterGeo.setDrawRange(0, dressing ? Infinity : essentialIndices);
    },
    dispose() {
      for (const m of meshes) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
      atlas.tex.dispose(); leaves.dispose();
    },
  };
}
