// Shared helpers for the prop families (siblings only; three.js comes in through ctx.THREE).
//  - litMaterial: the one opaque material most props use. Same lighting model as the world
//    (ambient + nearest street lamp + sky-matched fog, world bend), plus: normals that follow the
//    mesh / part / instance rotation, an optional texture, two small local lights (a doorway, a
//    shelter strip light) and an emission gain the family can drive.
//  - small canvas + lookup helpers.

const VS = /* glsl */`
  attribute vec4 color;
  #ifdef PARTS
    attribute float aPart; uniform mat4 uPart[PARTS];
  #endif
  uniform vec4 uPLp[2]; uniform vec3 uPLc[2]; uniform float uPFill;
  varying vec3 vCol; varying float vEmit; varying vec3 vLight; varying vec4 vFog; varying vec3 vW; varying vec3 vN; varying vec2 vUv;
  void main(){
    vec4 p = vec4(position, 1.0); vec3 n = normal;
    #ifdef PARTS
      mat4 pm = uPart[int(aPart + 0.5)]; p = pm * p; n = mat3(pm) * n;
    #endif
    #ifdef USE_INSTANCING
      p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
    #endif
    vec3 wp = (modelMatrix * p).xyz; n = normalize(mat3(modelMatrix) * n);
    vec3 lp = wp;
    #ifdef MIRROR
      wp.y = -wp.y;
    #endif
    vec3 b = bendWorld(wp);
    vFog = fogAt(b); vCol = pow(color.rgb, vec3(2.2)); vEmit = color.a;
    vec3 L = ambient(n) + lampAt(lp, n);
    for (int i = 0; i < 2; i++) {
      vec3 r = uPLp[i].xyz - lp; float d2 = dot(r, r);
      float nl = dot(n, r) / sqrt(d2 + 1e-4);
      L += uPLc[i] * (nl * 0.6 + 0.4) * step(-0.35, nl) / (1.0 + d2 / (uPLp[i].w * uPLp[i].w));
    }
    L += vec3(1.0, 0.88, 0.66) * uPFill * max(n.z, 0.0);      // headlights of whoever follows
    vLight = L; vW = lp; vN = n; vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
  }`;

const FS = /* glsl */`
  uniform sampler2D uNoise; uniform float uPEmit;
  #ifdef TEX
    uniform sampler2D uTex;
  #endif
  varying vec3 vCol; varying float vEmit; varying vec3 vLight; varying vec4 vFog; varying vec3 vW; varying vec3 vN; varying vec2 vUv;
  void main(){
    vec3 alb = vCol; float grain = 1.0;
    #ifdef TEX
      if (vUv.x >= 0.0) alb *= texture2D(uTex, vUv).rgb; else
    #endif
    {
      vec2 tuv = abs(vN.y) > 0.5 ? vW.xz : vec2(vW.x + vW.z, vW.y);
      grain = 0.74 + 0.52 * (texture2D(uNoise, tuv * 0.17).r * 0.6 + texture2D(uNoise, tuv * 1.1).b * 0.4);
    }
    vec3 col = alb * grain * vLight * (1.0 - vEmit * 0.7) + alb * vEmit * uPEmit;
    col = mix(col, vFog.rgb, vFog.a);
    gl_FragColor = vec4(col, 1.0);
  }`;

// o: { tex, parts (count of part matrices), mirror, emit (gain, default 6), fill }
export function litMaterial(ctx, o = {}) {
  const T = ctx.THREE, defines = {};
  const uniforms = {
    uPLp: { value: [new T.Vector4(0, -999, 0, 1), new T.Vector4(0, -999, 0, 1)] },
    uPLc: { value: [new T.Vector3(), new T.Vector3()] },
    uPFill: { value: o.fill || 0 }, uPEmit: { value: o.emit === undefined ? 6 : o.emit },
  };
  if (o.tex) { defines.TEX = 1; uniforms.uTex = { value: o.tex }; }
  if (o.parts) {
    defines.PARTS = o.parts;
    uniforms.uPart = { value: Array.from({ length: o.parts }, () => new T.Matrix4()) };
  }
  if (o.mirror) defines.MIRROR = 1;
  const mat = ctx.mkMat({ defines, uniforms, vs: VS, fs: FS, side: o.mirror ? T.BackSide : T.FrontSide });
  return mat;
}

// a mesh that never culls, parked out of sight until its family shows it
export function addMesh(ctx, geo, mat, order = 1) {
  const m = new ctx.THREE.Mesh(geo, mat);
  m.frustumCulled = false; m.renderOrder = order; m.visible = false; m.matrixAutoUpdate = false;
  ctx.scene.add(m);
  return m;
}

// Geo -> BufferGeometry with uv and, when asked, a per-vertex part index (set g.part before adding vertices via mark()).
export function buildGeo(ctx, g, parts = null) {
  const geo = g.build(true, false);
  if (parts) geo.setAttribute('aPart', new ctx.THREE.BufferAttribute(new Float32Array(parts), 1));
  geo.userData.tris = g.tris;
  return geo;
}

// tracks which part each vertex of a Geo belongs to: const pm = partMarker(g); pm.set(1); ...add...; pm.done() -> array
export function partMarker(g) {
  const out = []; let cur = 0;
  return {
    set(i) { while (out.length < g.n) out.push(cur); cur = i; },
    done() { while (out.length < g.n) out.push(cur); return out; },
  };
}

export const NOUV = [-1, 0, -1, 0];          // uv rect that marks "untextured" for litMaterial with a texture

export function disposeAll(ctx, list) {
  for (const o of list) {
    if (!o) continue;
    if (o.isObject3D) { ctx.scene.remove(o); if (o.geometry) o.geometry.dispose(); if (o.dispose && o.isInstancedMesh) o.dispose(); }
    else if (o.dispose) o.dispose();
  }
}

// text fitted to a width on a 2D canvas; returns the font size used
export function fitText(g, text, x, y, maxW, size, font = 'Arial, Helvetica, sans-serif', weight = 'bold') {
  let s = size;
  g.font = `${weight} ${s}px ${font}`;
  const w = g.measureText(text).width;
  if (w > maxW) { s = Math.max(6, Math.floor(s * maxW / w)); g.font = `${weight} ${s}px ${font}`; }
  g.fillText(text, x, y);
  return s;
}

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth01 = (v) => { v = clamp01(v); return v * v * (3 - 2 * v); };
