// Sky: one full-screen triangle drawn first. Analytic dusk gradient + sun, streaky lit clouds and two
// layers of hazy far skyline painted in the shader (no geometry). Below the horizon the same picture
// is mirrored: that is what the wet road reflects.
import * as THREE from '../../vendor/three.module.min.js';
import { mkMat } from './shaderlib.js';
import { RNG, makeCanvas, canvasTex } from './util.js';

function paintSkyline() {
  const W = 1024, H = 128;
  const [c, g] = makeCanvas(W, H);
  const rng = new RNG(4242);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const tower = (x, w, h, style) => {
    g.fillStyle = '#f00';
    g.fillRect(x, H - h, w, h);
    if (style === 1) { g.fillRect(x + w * 0.2, H - h - 6, w * 0.6, 6); g.fillRect(x + w * 0.45, H - h - 16, 1.5, 10); }
    if (style === 2) { g.beginPath(); g.moveTo(x, H - h); g.lineTo(x + w * 0.5, H - h - w * 0.8); g.lineTo(x + w, H - h); g.fill(); }
    if (style === 3) { g.fillRect(x + w * 0.1, H - h - 3, w * 0.8, 3); g.fillRect(x + w * 0.3, H - h - 7, w * 0.4, 4); }
    if (style === 4) { g.fillRect(x - 2, H - h * 0.6, w + 4, h * 0.6); }
    // lit windows: sparse yellow-green dots (G channel)
    g.fillStyle = '#ff0';
    const cols = Math.floor(w / 3), rows = Math.floor(h / 4);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      if (rng.chance(0.2)) g.fillRect(x + 1 + i * 3, H - h + 2 + j * 4, 1.5, 1.6);
    }
  };
  // low dense carpet, then mid, then a few tall towers; periodic in x
  for (let x = 0; x < W;) { const w = rng.range(8, 26); tower(x, w, rng.range(10, 30), rng.int(0, 4) === 0 ? 3 : 0); x += w + rng.range(-2, 3); }
  for (let i = 0; i < 46; i++) { const w = rng.range(9, 20); tower(rng.range(0, W - 24), w, rng.range(30, 62), rng.int(0, 4)); }
  for (let i = 0; i < 13; i++) { const w = rng.range(10, 18); tower(rng.range(10, W - 30), w, rng.range(70, 118), rng.int(1, 3)); }
  // a couple of construction cranes
  g.strokeStyle = '#f00'; g.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    const x = rng.range(40, W - 60), h = rng.range(60, 100);
    g.beginPath(); g.moveTo(x, H); g.lineTo(x, H - h); g.moveTo(x - 10, H - h + 4); g.lineTo(x + 30, H - h + 4); g.moveTo(x, H - h - 4); g.lineTo(x + 30, H - h + 4); g.stroke();
  }
  return canvasTex(c, { data: true, name: 'skyline', wrapS: THREE.RepeatWrapping, aniso: 1 });
}

export function createSky(noiseTex) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const uniforms = {
    uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
    uSkyline: { value: paintSkyline() }, uHeading: { value: 0 },
  };
  const mat = mkMat({
    uniforms, depthTest: false, depthWrite: false,
    vs: /* glsl */`
      uniform mat4 uProjInv, uCamWorld; varying vec3 vDir;
      void main(){
        vec4 v = uProjInv * vec4(position.xy, 1.0, 1.0);
        vDir = mat3(uCamWorld) * (v.xyz / v.w);
        gl_Position = vec4(position.xy, 1.0, 1.0);
      }`,
    fs: /* glsl */`
      uniform sampler2D uSkyline, uNoise; uniform float uHeading; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float y = abs(d.y);
        vec3 c = skyGrad(d) + sunGlow(d);
        vec3 hz = skyGrad(vec3(d.x, 0.012, d.z));
        float ch = cos(uHeading), sh = sin(uHeading);
        vec3 w = vec3(d.x * ch + d.z * sh, y, -d.x * sh + d.z * ch);   // world-fixed direction
        float sunP = max(dot(normalize(vec3(d.x, y, d.z)), uSunDir), 0.0);
        // streaky clouds, under-lit by the low sun
        vec2 cuv = w.xz / (y + 0.10);
        float n = texture2D(uNoise, cuv * vec2(0.06, 0.22) + vec2(0.37, 0.11)).r * 0.65
                + texture2D(uNoise, cuv * vec2(0.17, 0.6)).g * 0.35;
        // the deck thickens and closes over as the storm comes in (uDusk 0.5 -> 1)
        float d1 = clamp(uDusk * 2.0, 0.0, 1.0), d2 = clamp(uDusk * 2.0 - 1.0, 0.0, 1.0);
        n += d2 * 0.10 * texture2D(uNoise, cuv * vec2(0.021, 0.05) + vec2(uTime * 0.0015, 0.0)).r;
        float den = smoothstep(0.44 - 0.30 * d2, 0.72 - 0.22 * d2, n) * smoothstep(0.015, 0.10, y) * (1.0 - smoothstep(0.55, 0.95, y) * (1.0 - d2));
        vec3 base = mix(mix(vec3(0.34, 0.31, 0.40), vec3(0.150, 0.150, 0.195), d1), vec3(0.030, 0.034, 0.048), d2);
        vec3 under = mix(mix(vec3(2.1, 0.86, 0.46), vec3(0.80, 0.42, 0.30), d1), vec3(0.06, 0.06, 0.075), d2);
        vec3 lit = mix(base, under, pow(sunP, 5.0));
        lit += uFlash * vec3(0.55, 0.62, 0.85) * (0.35 + 0.65 * n);          // lightning inside the deck
        lit = mix(lit, hz, exp(-y * 9.0));
        c = mix(c, lit, den * mix(0.72, 0.90, d2));
        // far skyline, two haze layers
        float az = atan(w.x, -w.z) / 1.5707963;
        float v = y / 0.105;
        vec4 s1 = texture2D(uSkyline, vec2(az * 1.9 + 0.31, 1.0 - v * 1.45));
        vec4 s2 = texture2D(uSkyline, vec2(az * 1.15 + 0.07, 1.0 - v));
        float m1 = s1.r * step(v * 1.45, 1.0), m2 = s2.r * step(v, 1.0);
        vec3 far = mix(hz * 0.80, hz, exp(-v * 5.0));
        c = mix(c, far, m1 * 0.80);
        vec3 near = mix(hz * vec3(0.50, 0.55, 0.64), hz * 0.92, exp(-v * 4.0));
        near += vec3(1.5, 1.05, 0.55) * s2.g * (1.0 - s2.b) * 0.22 * m2 * (1.0 + 2.2 * uDusk);
        c = mix(c, near, m2 * 0.92);
        if (d.y < 0.0) c *= 0.92;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = -100;
  return {
    mesh,
    dispose() { geo.dispose(); mat.dispose(); uniforms.uSkyline.value.dispose(); },
    update(camera, heading) {
      uniforms.uProjInv.value.copy(camera.projectionMatrixInverse);
      uniforms.uCamWorld.value.copy(camera.matrixWorld);
      uniforms.uHeading.value = heading;
    },
  };
}
