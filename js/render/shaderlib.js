// Global uniforms + GLSL chunks shared by every material: world bend (curves / rises applied in the
// vertex shader so game logic can stay on a straight road), endless wrap, dusk sky model, height fog
// with sky-matched colour (aerial perspective), ambient + street-lamp lighting.
// The render core (index.js) is the only writer of G. Weather and time of day arrive through
// setAtmosphere(): light 0..1 runs peach -> violet -> storm-dark, lamps switch on, rain wets the road.
import * as THREE from '../../vendor/three.module.min.js';

export const WORLD = {
  L: 600,            // recycling period of roadside content (m)
  behind: 40,        // how far behind the bike roadside objects stay alive before wrapping ahead
  lane: 3.2,
  laneX: [-3.2, 0, 3.2],
  roadL: -5.7,       // left kerb face (lanes -4.8..4.8, shoulder -5.7..-4.8)
  roadR: 5.25,       // median kerb face
  lampSpacing: 30,
};

const K1 = (Math.PI * 2) / WORLD.L;
// lateral curve fx(z) and elevation gy(z): periodic in L so the treadmill wrap is seamless
const BX = [[18, 1, 0.6], [4.0, 3, 2.1]];
const BY = [[2.4, 2, 1.0], [0.7, 5, 0.3]];
export function bendFx(z) { let s = 0; for (const [a, n, p] of BX) s += a * Math.sin(n * K1 * z + p); return s; }
export function bendDfx(z) { let s = 0; for (const [a, n, p] of BX) s += a * n * K1 * Math.cos(n * K1 * z + p); return s; }
export function bendD2fx(z) { let s = 0; for (const [a, n, p] of BX) s -= a * n * n * K1 * K1 * Math.sin(n * K1 * z + p); return s; }
export function bendGy(z) { let s = 0; for (const [a, n, p] of BY) s += a * Math.sin(n * K1 * z + p); return s; }
export function bendDgy(z) { let s = 0; for (const [a, n, p] of BY) s += a * n * K1 * Math.cos(n * K1 * z + p); return s; }

const sunElev = 2.6 * Math.PI / 180, sunAz = -11 * Math.PI / 180; // slightly left of the road axis
export const SUN_WORLD = new THREE.Vector3(Math.sin(sunAz) * Math.cos(sunElev), Math.sin(sunElev), -Math.cos(sunAz) * Math.cos(sunElev));

export const G = {
  uRide: { value: new THREE.Vector3(0, WORLD.behind, WORLD.L) },   // bike z, wrap margin, period
  uBend: { value: new THREE.Vector4() },                           // fx0, dfx0, gy0, dgy0 at the bike
  uSunDir: { value: SUN_WORLD.clone() },
  uTime: { value: 0 },
  uFogP: { value: new THREE.Vector3(0.0046, 60, 0.96) },           // density, scale height, max
  uFogTint: { value: new THREE.Color(0.46, 0.61, 0.72) },
  uHorWarm: { value: new THREE.Color(1.75, 0.92, 0.42) },
  uHorCool: { value: new THREE.Color(0.36, 0.42, 0.50) },
  uMidWarm: { value: new THREE.Color(0.98, 0.70, 0.50) },
  uMidCool: { value: new THREE.Color(0.26, 0.42, 0.54) },
  uZenith: { value: new THREE.Color(0.07, 0.16, 0.29) },
  uSunGlow: { value: new THREE.Color(9.0, 4.2, 1.3) },
  uAmbSky: { value: new THREE.Color(0.30, 0.45, 0.58) },
  uAmbGround: { value: new THREE.Color(0.11, 0.09, 0.075) },
  uSunLight: { value: new THREE.Color(1.5, 0.78, 0.36) },
  uLampCol: { value: new THREE.Color(1.55, 1.0, 0.48) },
  uNoise: { value: null },
  // weather and time of day (written by setAtmosphere)
  uWet: { value: 0.35 },       // road wetness: 0.35 damp (the look-test road), 1 = downpour
  uRain: { value: 0 },         // rain intensity 0..1
  uFlash: { value: 0 },        // lightning envelope 0..1
  uLamps: { value: 1 },        // street lamps 0..1 (they strike one by one on the way up)
  uDusk: { value: 0 },         // 0 peach, 0.5 violet, 1 storm-dark
  uFogGlow: { value: new THREE.Color(0, 0, 0) },   // city light scattered in rain haze
  uClear: { value: new THREE.Vector2(-1e6, 1e6) }, // z range (near, far) before the delivery door: no trees, poles or wires there
};

// ---- time-of-day palettes: 0 = the look-tested peach dusk, 0.5 = grey-mauve afterglow with a warm horizon, 1 = storm-dark
const KEYS = [
  { uFogTint: [0.46, 0.61, 0.72], uHorWarm: [1.75, 0.92, 0.42], uHorCool: [0.36, 0.42, 0.50], uMidWarm: [0.98, 0.70, 0.50], uMidCool: [0.26, 0.42, 0.54],
    uZenith: [0.07, 0.16, 0.29], uSunGlow: [9.0, 4.2, 1.3], uAmbSky: [0.30, 0.45, 0.58], uAmbGround: [0.11, 0.09, 0.075], uSunLight: [1.5, 0.78, 0.36], uFogGlow: [0, 0, 0] },
  { uFogTint: [0.52, 0.60, 0.72], uHorWarm: [1.02, 0.56, 0.36], uHorCool: [0.235, 0.245, 0.315], uMidWarm: [0.40, 0.335, 0.375], uMidCool: [0.155, 0.19, 0.27],
    uZenith: [0.042, 0.064, 0.118], uSunGlow: [1.3, 0.50, 0.22], uAmbSky: [0.225, 0.275, 0.375], uAmbGround: [0.082, 0.070, 0.066], uSunLight: [0.52, 0.29, 0.19], uFogGlow: [0.004, 0.003, 0.003] },
  { uFogTint: [0.80, 0.86, 1.0], uHorWarm: [0.185, 0.165, 0.19], uHorCool: [0.085, 0.095, 0.13], uMidWarm: [0.085, 0.09, 0.125], uMidCool: [0.05, 0.062, 0.095],
    uZenith: [0.014, 0.019, 0.034], uSunGlow: [0, 0, 0], uAmbSky: [0.105, 0.125, 0.18], uAmbGround: [0.048, 0.044, 0.046], uSunLight: [0.0, 0.0, 0.0], uFogGlow: [0.020, 0.017, 0.015] },
];
const KEY_NAMES = Object.keys(KEYS[0]);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// Write the weather / light uniforms. All inputs 0..1 except wet (0.35..1).
// dusk 0 + wet 0.35 + lamps 1 + everything else 0 reproduces the look-test scene exactly.
export function setAtmosphere({ dusk = 0, wet = 0.35, rain = 0, flash = 0, lamps = 1, fog = 0 } = {}) {
  dusk = clamp01(dusk); fog = clamp01(fog);
  const seg = dusk < 0.5 ? 0 : 1, t = dusk < 0.5 ? dusk * 2 : dusk * 2 - 1, k = t * t * (3 - 2 * t);
  const a = KEYS[seg], b = KEYS[seg + 1];
  for (const n of KEY_NAMES) {
    const va = a[n], vb = b[n];
    G[n].value.setRGB(va[0] + (vb[0] - va[0]) * k, va[1] + (vb[1] - va[1]) * k, va[2] + (vb[2] - va[2]) * k);
  }
  // haze: fog 0 = the look-test air; fog 1 = bodies gone by about 140 m, lights still read to 200 m
  const f = fog * fog * (3 - 2 * fog);
  G.uFogP.value.set(0.0046 + (0.021 - 0.0046) * f, 60 + 80 * f, 0.96 + 0.03 * f);
  G.uWet.value = Math.max(0, wet); G.uRain.value = clamp01(rain); G.uFlash.value = clamp01(flash);
  G.uLamps.value = clamp01(lamps); G.uDusk.value = dusk;
}

// Update per-frame globals. z0 is the bike position on the straight logical road.
export function updateGlobals(z0, time) {
  G.uRide.value.x = z0;
  const dfx = bendDfx(z0);
  G.uBend.value.set(bendFx(z0), dfx, bendGy(z0), bendDgy(z0));
  G.uTime.value = time;
  // the bent world is expressed relative to the bike's tangent, so far-field things (sun, skyline) rotate instead
  const a = Math.atan(dfx), c = Math.cos(a), s = Math.sin(a);
  G.uSunDir.value.set(SUN_WORLD.x * c - SUN_WORLD.z * s, SUN_WORLD.y, SUN_WORLD.x * s + SUN_WORLD.z * c);
  return a;
}

// Bent position of a logical point (for placing the camera target etc.)
export function bendPoint(v, z0) {
  const dz = v.z - z0;
  v.x += bendFx(v.z) - bendFx(z0) - bendDfx(z0) * dz;
  v.y += bendGy(v.z) - bendGy(z0) - bendDgy(z0) * dz;
  return v;
}

const f = (n) => n.toFixed(6);
export const COMMON = /* glsl */`
uniform vec3 uRide; uniform vec4 uBend; uniform vec3 uSunDir; uniform float uTime; uniform vec3 uFogP;
uniform vec3 uFogTint; uniform vec3 uHorWarm, uHorCool, uMidWarm, uMidCool, uZenith, uSunGlow, uAmbSky, uAmbGround, uSunLight, uLampCol;
uniform float uWet, uRain, uFlash, uLamps, uDusk; uniform vec3 uFogGlow; uniform vec2 uClear;
const float K1 = ${f(K1)};
float bendFx(float z){ return ${BX.map(([a, n, p]) => `${f(a)}*sin(${f(n)}*K1*z+${f(p)})`).join(' + ')}; }
float bendGy(float z){ return ${BY.map(([a, n, p]) => `${f(a)}*sin(${f(n)}*K1*z+${f(p)})`).join(' + ')}; }
vec3 bendWorld(vec3 p){
  float dz = p.z - uRide.x;
  p.x += bendFx(p.z) - uBend.x - uBend.y * dz;
  p.y += bendGy(p.z) - uBend.z - uBend.w * dz;
  return p;
}
float cleared(float z){ return step(uClear.y, z) * step(z, uClear.x); }        // 1 inside the kept-clear stretch
float wrapZ(float a){ return uRide.x + uRide.y - mod(uRide.x + uRide.y - a, uRide.z); }
// Analytic dusk sky: warm glow around the low sun, mauve-grey opposite, teal above. Mirrored below the
// horizon so it doubles as the reflection seen in the wet road. Lightning lifts the whole dome.
vec3 skyGrad(vec3 d){
  float y = abs(d.y);
  vec2 h = normalize(d.xz + vec2(1e-5));
  float s = dot(h, normalize(uSunDir.xz)) * 0.5 + 0.5;
  float s2 = s * s;
  vec3 hor = mix(uHorCool, uHorWarm, s2 * s2);
  vec3 mid = mix(uMidCool, uMidWarm, s2 * s);
  vec3 c = mix(uZenith, mid, exp(-y * 5.2));
  c = mix(c, hor, exp(-y * 13.0));
  return c + uFlash * vec3(0.34, 0.40, 0.58) * (0.30 + 0.70 * exp(-y * 2.2));
}
// glow of the low sun (added for the sky itself and for glossy reflections, not for fog)
vec3 sunGlow(vec3 d){
  float cs = max(dot(normalize(vec3(d.x, abs(d.y), d.z)), uSunDir), 0.0);
  float cs2 = cs * cs; float cs8 = cs2 * cs2; cs8 *= cs8; float cs64 = cs8 * cs8; cs64 *= cs64; cs64 *= cs64;
  return uSunGlow * (cs8 * cs8 * 0.018 + cs64 * 0.14 + cs64 * cs64 * cs64 * cs64 * 0.8);
}
// Exponential height fog; colour follows the sky behind the point so silhouettes melt into it.
vec4 fogAt(vec3 wp){
  vec3 d = wp - cameraPosition; float dist = length(d);
  float H = uFogP.y, ya = cameraPosition.y, dy = wp.y - ya;
  float k = abs(dy) > 0.05 ? (exp(-ya / H) - exp(-wp.y / H)) / (dy / H) : exp(-ya / H);
  float a = (1.0 - exp(-uFogP.x * dist * max(k, 0.0))) * uFogP.z;
  vec3 dir = d / max(dist, 1e-3); dir.y = abs(dir.y) * 0.7 + 0.02;
  return vec4(skyGrad(normalize(dir)) * uFogTint + uFogGlow, a);
}
vec3 ambient(vec3 n){
  vec3 a = mix(uAmbGround, uAmbSky, n.y * 0.5 + 0.5);
  vec3 sf = normalize(vec3(uSunDir.x, 0.0, uSunDir.z));
  float f = dot(n, sf);
  float s = max(f + 0.25 * n.y, 0.0);
  a *= 1.0 - 0.38 * max(-f, 0.0);            // faces turned away from the glow sit in cooler, deeper shade
  return a + uSunLight * s * s + uFlash * vec3(0.50, 0.58, 0.80) * (0.45 + 0.55 * max(n.y, 0.0));
}
// 0..1 state of the street lamp nearest to z: lamps strike one after another and stutter while they warm up
float lampOn(float z){
  float id = mod(floor((z + ${f(WORLD.lampSpacing / 2)}) / ${f(WORLD.lampSpacing)}), ${f(WORLD.L / WORLD.lampSpacing)});      // same lamp, same hash after the 600 m wrap
  float h = fract(sin(id * 12.9898) * 43758.5453);
  float a = clamp(uLamps * 2.0 - h, 0.0, 1.0);
  float fl = step(0.38, fract(sin(floor(uTime * 17.0) * 3.7 + id * 7.13) * 9631.7));
  return a * mix(0.15 + 0.85 * fl, 1.0, smoothstep(0.55, 1.0, a));
}
// nearest street lamp (median side, 9 m up); p is the un-bent world position
vec3 lampAt(vec3 p, vec3 n){
  float dz = mod(p.z + ${f(WORLD.lampSpacing / 2)}, ${f(WORLD.lampSpacing)}) - ${f(WORLD.lampSpacing / 2)};
  vec3 r = vec3(3.65 - p.x, 9.1 - p.y, -dz);
  float d2 = dot(r, r);
  float nl = max(dot(n, r) / sqrt(d2), 0.0);
  float cone = clamp(r.y / sqrt(d2), 0.0, 1.0);
  return uLampCol * lampOn(p.z) * (81.0 / d2) * nl * cone;
}
`;

// ShaderMaterial wired to the shared globals.
export function mkMat(o) {
  const m = new THREE.ShaderMaterial({
    uniforms: Object.assign({}, G, o.uniforms || {}),
    vertexShader: (o.vsHead || '') + COMMON + o.vs,
    fragmentShader: (o.fsHead || '') + COMMON + o.fs,
    defines: o.defines || {},
  });
  for (const k of ['transparent', 'depthWrite', 'depthTest', 'blending', 'side', 'blendSrc', 'blendDst', 'blendEquation', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'vertexColors']) {
    if (o[k] !== undefined) m[k] = o[k];
  }
  return m;
}
