// Wet asphalt. The "mirror world" (mirrored sky, vehicles, buildings and light streaks, scene layer 1) is
// drawn first into a small target; the road samples it at its own screen position, smeared vertically and
// broken up by the roughness of the surface. Standing water keeps a clear image, damp asphalt only a glow.
import * as THREE from '../../vendor/three.module.min.js';
import { mkMat, WORLD } from './shaderlib.js';
import { RNG, makeCanvas, canvasTex, packRGB } from './util.js';

const TEX_W = 512, TEX_H = 1024, SPAN_X = 12.8, SPAN_Z = 24;

// R: paint (worn), G: asphalt tone (0.5 neutral: patches, seams, oil), B: puddles / standing water
function paintRoadMap(noise) {
  const sx = TEX_W / SPAN_X, sz = TEX_H / SPAN_Z;
  const X = (x) => (x + SPAN_X / 2) * sx, Z = (z) => z * sz;
  const rng = new RNG(977);
  const tiled = (g, fn) => { for (const o of [-TEX_H, 0, TEX_H]) { g.save(); g.translate(0, o); fn(); g.restore(); } };
  const blob = (g, x, z, rx, rz, a) => {
    g.save(); g.translate(X(x), Z(z)); g.scale(rx * sx, rz * sz);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.6, `rgba(255,255,255,${a * 0.75})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(-1, -1, 2, 2); g.restore();
  };

  // ---- paint
  const [cr, r] = makeCanvas(TEX_W, TEX_H);
  r.fillStyle = '#000'; r.fillRect(0, 0, TEX_W, TEX_H);
  r.fillStyle = '#fff';
  r.fillRect(X(-4.8) - 3, 0, 6, TEX_H);            // shoulder line
  r.fillRect(X(4.86) - 3, 0, 6, TEX_H);            // median edge line (tinted yellow in the shader)
  for (const lx of [-1.6, 1.6]) for (let k = 0; k < 3; k++) r.fillRect(X(lx) - 2.6, Z(0.6 + k * 8), 5.2, Z(3.0));
  // wear: multiply by contrasty noise, plus tyre scuffing across the dashes
  r.globalCompositeOperation = 'multiply';
  r.globalAlpha = 0.85; r.drawImage(noise.mid, 0, 0, TEX_W, TEX_H);
  r.globalAlpha = 0.55; r.drawImage(noise.grain, 0, 0, TEX_W * 2, TEX_H * 2);
  r.globalAlpha = 1; r.globalCompositeOperation = 'source-over';
  r.fillStyle = 'rgba(0,0,0,0.5)';
  for (let i = 0; i < 26; i++) { const x = rng.range(-5.2, 5.2), z = rng.range(0, 24); tiled(r, () => r.fillRect(X(x), Z(z), rng.range(2, 9), rng.range(10, 70))); }
  r.globalCompositeOperation = 'lighter'; r.fillStyle = 'rgba(255,255,255,0.22)';
  r.fillRect(X(-4.8) - 3, 0, 6, TEX_H); r.fillRect(X(4.86) - 3, 0, 6, TEX_H);
  for (const lx of [-1.6, 1.6]) for (let k = 0; k < 3; k++) r.fillRect(X(lx) - 2.6, Z(0.6 + k * 8), 5.2, Z(3.0));
  r.globalCompositeOperation = 'source-over';

  // ---- tone
  const [cg, g] = makeCanvas(TEX_W, TEX_H);
  g.fillStyle = '#808080'; g.fillRect(0, 0, TEX_W, TEX_H);
  for (const lx of WORLD.laneX) {
    // oil / drip stripe in the lane centre, lighter polished wheel paths
    let gr = g.createLinearGradient(X(lx - 0.55), 0, X(lx + 0.55), 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.30)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(X(lx - 0.55), 0, sx * 1.1, TEX_H);
    for (const w of [-0.82, 0.82]) {
      gr = g.createLinearGradient(X(lx + w - 0.3), 0, X(lx + w + 0.3), 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.10)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(X(lx + w - 0.3), 0, sx * 0.6, TEX_H);
    }
  }
  // repair patches with tar seams
  const patches = [[-3.9, 2.5, 1.9, 4.2, 0.36], [0.6, 9.5, 1.5, 2.2, 0.62], [2.3, 15.0, 2.4, 5.5, 0.40], [-2.4, 19.2, 1.2, 3.0, 0.58], [-5.5, 11, 0.9, 6, 0.44]];
  for (const [x, z, w, l, tone] of patches) tiled(g, () => {
    const v = Math.round(tone * 255);
    g.fillStyle = `rgba(${v},${v},${v},0.75)`; g.fillRect(X(x), Z(z), w * sx, l * sz);
    g.strokeStyle = 'rgba(20,20,20,0.85)'; g.lineWidth = 2.2; g.strokeRect(X(x), Z(z), w * sx, l * sz);
  });
  // sealed cracks: wandering dark lines
  g.strokeStyle = 'rgba(15,15,15,0.8)'; g.lineWidth = 1.6;
  for (let i = 0; i < 9; i++) {
    let x = rng.range(-5.4, 5), z = rng.range(0, 24);
    const pts = [[x, z]];
    const along = rng.chance(0.6);
    for (let k = 0; k < 9; k++) { x += along ? rng.range(-0.18, 0.18) : rng.range(0.2, 0.6); z += along ? rng.range(0.4, 1.3) : rng.range(-0.15, 0.15); pts.push([x, z]); }
    tiled(g, () => { g.beginPath(); pts.forEach((p, k) => (k ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1])))); g.stroke(); });
  }
  // transverse joints and manholes
  g.fillStyle = 'rgba(25,25,25,0.6)'; g.fillRect(0, Z(6.9), TEX_W, 2); g.fillRect(0, Z(18.4), TEX_W, 1.5);
  for (const [x, z] of [[-0.9, 5.2], [3.9, 13.3], [-3.0, 21.0]]) {
    g.fillStyle = 'rgba(30,30,30,0.9)'; g.beginPath(); g.ellipse(X(x), Z(z), 0.36 * sx, 0.36 * sz, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(190,190,190,0.7)'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(X(x), Z(z), 0.30 * sx, 0.30 * sz, 0, 0, 7); g.stroke();
  }
  g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.32; g.drawImage(noise.blotch, 0, 0, TEX_W, TEX_H); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';

  // ---- puddles
  const [cb, b] = makeCanvas(TEX_W, TEX_H);
  b.fillStyle = '#000'; b.fillRect(0, 0, TEX_W, TEX_H);
  for (let z = 0; z < 24; z += 1.2) tiled(b, () => blob(b, -5.35 + rng.range(-0.15, 0.2), z, rng.range(0.35, 0.75), 1.3, 0.9));   // gutter
  for (let z = 0; z < 24; z += 1.6) tiled(b, () => blob(b, 5.0 + rng.range(-0.1, 0.15), z, rng.range(0.25, 0.5), 1.5, 0.8));
  for (let i = 0; i < 22; i++) {
    const lx = rng.pick(WORLD.laneX) + rng.pick([-0.85, 0.85]) + rng.range(-0.15, 0.15), z = rng.range(0, 24);
    const rx = rng.range(0.25, 0.6), rz = rng.range(1.0, 3.4), a = rng.range(0.45, 1);
    tiled(b, () => blob(b, lx, z, rx, rz, a));
  }
  for (let i = 0; i < 10; i++) { const x = rng.range(-5, 5), z = rng.range(0, 24), rx = rng.range(0.5, 1.3), rz = rng.range(0.6, 1.6); tiled(b, () => blob(b, x, z, rx, rz, 0.8)); }
  b.globalCompositeOperation = 'multiply'; b.globalAlpha = 0.6; b.drawImage(noise.mid, 0, 0, TEX_W, TEX_H);

  return canvasTex(packRGB(cr, cg, cb), { data: true, name: 'roadmap', wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.RepeatWrapping, aniso: 8 });
}

// Small colour target for the mirror world. No MSAA: the road never shows it sharper than its roughness.
export class Mirror {
  constructor(hdr) {
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, format: THREE.RGBAFormat, samples: 0, depthBuffer: true, stencilBuffer: false,
      generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    });
  }
  setSize(w, h) { this.target.setSize(Math.max(4, Math.round(w)), Math.max(4, Math.round(h))); }
  render(renderer, scene, camera) {
    camera.layers.set(MIRROR_LAYER);
    renderer.setRenderTarget(this.target); renderer.render(scene, camera); renderer.setRenderTarget(null);
    camera.layers.set(0);
  }
  dispose() { this.target.dispose(); }
}
export const MIRROR_LAYER = 1;

export function createRoad(noise, mirrorTex) {
  const uniforms = {
    uMap: { value: paintRoadMap(noise) }, uMirror: { value: mirrorTex },
    uPx: { value: new THREE.Vector2(1, 1) },       // 1 / size of the scene target
    uHor: { value: 0.7 },                          // horizon height on screen, 0..1
  };
  // strips: our carriageway and the opposite one beyond the median. Rows sit on the same 5 m grid as the kerbs
  // (both are bent per vertex) and the edges run 0.1 m under the kerb faces, so no gap can open between them.
  const strips = [[WORLD.roadL - 0.1, WORLD.roadR + 0.1, 0], [7.35, 17.7, 12.5]];
  const z0 = 60, z1 = -570, step = 5;
  const pos = [], off = [], idx = [];
  for (const [xa, xb, o] of strips) {
    const base = pos.length / 3;
    let rows = 0;
    for (let z = z0; z >= z1; z -= step, rows++) { pos.push(xa, 0, z, xb, 0, z); off.push(o, o); }
    for (let i = 0; i < rows - 1; i++) { const k = base + i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('aOff', new THREE.BufferAttribute(new Float32Array(off), 1));
  geo.setIndex(idx);
  const mat = mkMat({
    uniforms,
    defines: { TAPS: 7 },
    vs: /* glsl */`
      attribute float aOff; varying vec3 vW; varying vec3 vB; varying vec4 vFog; varying float vOff;
      void main(){
        vec3 w = (modelMatrix * vec4(position, 1.0)).xyz;
        vW = w; vOff = aOff;
        vec3 b = bendWorld(w); vB = b; vFog = fogAt(b);
        gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
      }`,
    fs: /* glsl */`
      uniform sampler2D uMap, uNoise, uMirror; uniform vec2 uPx; uniform float uHor; varying vec3 vW; varying vec3 vB; varying vec4 vFog; varying float vOff;
      void main(){
        float lx = vOff > 1.0 ? vOff - vW.x : vW.x;           // opposite carriageway reuses the map mirrored
        vec3 mk = texture2D(uMap, vec2(lx / ${SPAN_X.toFixed(1)} + 0.5, vW.z / ${SPAN_Z.toFixed(1)})).rgb;
        vec4 n1 = texture2D(uNoise, vW.xz * 0.43);
        vec4 n2 = texture2D(uNoise, vW.xz * vec2(0.035, 0.020) + 0.37);
        vec4 n3 = texture2D(uNoise, vW.xz * vec2(1.9, 1.7));
        // aggregate: 3 to 8 mm stones from the white-noise channel at two scales and angles (mips fade it out)
        float st1 = texture2D(uNoise, mat2(0.8, -0.6, 0.6, 0.8) * vW.xz * 0.575).a;                // every z scale here is whole over the 600 m wrap
        float stone = st1 * 0.6 + n3.a * 0.4;
        float grain = stone * 0.8 + n1.g * 0.2;
        // wheel paths are polished darker and hold more water; an oil-stained stripe runs down each lane centre
        float lanePos = abs(mod(lx + 1.6, 3.2) - 1.6);
        float track = smoothstep(0.50, 0.08, abs(lanePos - 0.80)) * (0.55 + 0.9 * n2.g);
        float oil = smoothstep(0.38, 0.0, lanePos) * n2.b;
        // uWet 0.35 = damp evening road (the look-test value); 1 = running with water
        float wetK = clamp((uWet - 0.35) / 0.65, 0.0, 1.0);
        float wet = clamp((0.62 + (n2.r - 0.5) * 1.0 + mk.b * 0.9 + track * 0.22) * min(uWet / 0.35, 1.0) + wetK * 0.42, 0.0, 1.0);
        // dark binder with barely paler stones and small dark pits: low contrast, gone within a few car lengths
        float near = 1.0 - smoothstep(4.0, 26.0, length(cameraPosition - vB));
        vec3 asphalt = vec3(0.080, 0.079, 0.080) * (0.55 + 0.9 * mk.g);
        asphalt *= mix(1.0, (0.52 + 0.90 * stone) * (0.62 + 0.38 * smoothstep(0.26, 0.42, stone)), near);
        asphalt *= 1.0 - 0.26 * track - 0.20 * oil;
        asphalt *= mix(1.0, 0.50, wet);
        vec3 paintC = lx > 4.4 ? vec3(0.80, 0.60, 0.14) : vec3(0.80, 0.80, 0.76);
        float paint = smoothstep(0.08, 0.5, mk.r) * (0.75 + 0.25 * n1.g);
        vec3 alb = mix(asphalt, paintC * (0.72 + 0.28 * grain), paint);
        vec3 up = vec3(0.0, 1.0, 0.0);
        vec3 lamp = lampAt(vW, up);
        vec3 lit = alb * (ambient(up) + lamp);
        vec3 V = normalize(cameraPosition - vB);
        float cosT = clamp(V.y, 0.0, 1.0);
        float F = 0.085 + 0.915 * pow(1.0 - cosT, 4.2);
        // water film sits in the pores: reflection is broken up by grain close by, smooth at grazing distance
        float film = wet * mix(0.62, 1.0, smoothstep(0.30, 0.70, grain * 0.4 + n1.r * 0.6 + (wet - 0.6) * 0.9 + mk.b * 0.6));
        film = mix(film, 1.0, wetK * 0.6);
        // falling rain breaks the mirror up into moving speckle close to the camera
        float rip = texture2D(uNoise, vW.xz * 2.3 + uTime * vec2(1.7, 2.9)).a * texture2D(uNoise, vW.xz * 1.1 - uTime * vec2(2.3, 1.1)).a;
        float ripK = uRain * near;
        float R = clamp(F * film * (1.2 + 0.45 * wetK) * (1.0 - 0.45 * ripK * rip), 0.0, 0.93 + 0.04 * wetK) * (1.0 - 0.6 * paint * (1.0 - 0.5 * wetK));
        // splash glints in the rain
        lit += (lamp + ambient(up)) * smoothstep(0.55, 0.85, rip) * ripK * 0.7;
        // ---- reflection: the mirror world seen through a rough film
        float pud = clamp(smoothstep(0.30, 0.80, mk.b * (0.75 + 0.5 * n1.r)) + 0.25 * wetK * smoothstep(0.45, 0.7, n2.r), 0.0, 1.0);
        float rough = mix(1.0, 0.07, pud) * (1.0 - 0.30 * wetK) + 0.25 * uRain * near;
        vec2 suv = gl_FragCoord.xy * uPx;
        float room = max(uHor - suv.y, 0.0);                    // never reach above the horizon
        vec2 facet = vec2(stone, n1.b * 0.5 + st1 * 0.5) - 0.5; // stones and undulation tilt the film
        float spread = 0.105 * rough;
        vec2 base = suv + vec2(facet.x * 0.020 * (0.25 + rough) * (0.3 + 0.7 * near), 0.0);
        vec3 refl = vec3(0.0); float wSum = 0.0;
        for (int i = 0; i < TAPS; i++) {
          float t = (float(i) + 0.5 + facet.y * 1.1) / float(TAPS) * 2.0 - 1.0;
          float dy = t * spread;
          if (dy > 0.0) dy = min(dy, room * 0.85 * t);
          float w = exp(-2.4 * t * t);
          refl += min(textureLod(uMirror, base + vec2(0.0, dy), 0.35 + 2.3 * rough).rgb, vec3(7.0)) * w; wSum += w;
        }
        refl /= wSum;
        // dry stone tops poke through the film where it is thin
        R *= mix(1.0, 0.35 + 1.15 * stone, near * (1.0 - pud) * (1.0 - 0.6 * wetK));
        R *= mix(0.78, 1.25, pud);
        vec3 c = mix(lit, vFog.rgb, vFog.a);
        gl_FragColor = vec4(mix(c, refl, clamp(R, 0.0, 0.97)), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 6;          // after vehicles and buildings: the costly shader runs only where the road is seen
  return {
    mesh, uniforms,
    dispose() { geo.dispose(); mat.dispose(); uniforms.uMap.value.dispose(); },
    // taps along the vertical smear (fewer on the lower tiers)
    setTaps(n) { if (mat.defines.TAPS !== n) { mat.defines.TAPS = n; mat.needsUpdate = true; } },
    setView(w, h, horizon) { uniforms.uPx.value.set(1 / w, 1 / h); uniforms.uHor.value = horizon; },
    update(zBike) { mesh.position.z = Math.round(zBike / 30) * 30; },
  };
}
