// Lens and light: additive glow sprites (with mirrored streak twins for the wet road), soft contact
// shadows, and the single post pass (mip-chain bloom/veil, sun glare, filmic grade, vignette, grain).
import * as THREE from '../../vendor/three.module.min.js';
import { mkMat, G } from './shaderlib.js';

const quadGeo = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};

// Camera-facing additive light sprites. Each has a twin drawn in the mirror world as a vertical streak.
export class GlowBatch {
  constructor(capacity, { wrap = false, dynamic = true } = {}) {
    this.cap = capacity; this.n = 0;
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.par = new Float32Array(capacity * 3);
    this.limit = capacity;                 // soft cap (quality tiers lower it)
    const geo = quadGeo();
    const usage = dynamic ? THREE.DynamicDrawUsage : THREE.StaticDrawUsage;
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(usage);
    this.aCol = new THREE.InstancedBufferAttribute(this.col, 3).setUsage(usage);
    this.aPar = new THREE.InstancedBufferAttribute(this.par, 3).setUsage(usage);
    geo.setAttribute('aPos', this.aPos); geo.setAttribute('aCol', this.aCol); geo.setAttribute('aPar', this.aPar);
    this.geo = geo;
    const mk = (mirror) => mkMat({
      defines: Object.assign({}, wrap ? { WRAP: 1 } : {}, mirror ? { MIRROR: 1 } : {}),
      transparent: !mirror, depthWrite: false, blending: THREE.AdditiveBlending,
      vs: /* glsl */`
        attribute vec3 aPos; attribute vec3 aCol; attribute vec3 aPar;
        varying vec2 vQ; varying vec3 vC;
        void main(){
          vec3 wp = aPos;
          #ifdef WRAP
            wp.z = wrapZ(wp.z);
          #endif
          // aPar.z marks street-lamp sprites: they follow the lamps as they strike
          float inten = mix(1.0, lampOn(wp.z), aPar.z);
          #ifdef MIRROR
            wp.y = -wp.y;
          #endif
          vec3 b = bendWorld(wp);
          vec4 mv = viewMatrix * vec4(b, 1.0);
          float dist = max(-mv.z, 0.1);
          float size = aPar.x * (1.0 + dist * 0.010);     // halos swell in haze
          size = max(size, dist * 0.0030);                 // keep far lights alive as points
          vQ = position.xy;
          #ifdef MIRROR
            // streak hanging below the mirrored light; longer at grazing distance and for higher lamps
            float wetK = clamp((uWet - 0.35) / 0.65, 0.0, 1.0);
            float len = (size * 2.2 + aPos.y * 1.4 + dist * 0.035) * (1.0 + 0.8 * wetK);      // rain: streaks 1.8x longer
            mv.xy += vec2(position.x * size * 0.75, (position.y - 0.55) * len);
            inten *= aPar.y * 0.55 * smoothstep(1.5, 14.0, dist) * (1.0 + 0.25 * wetK);
          #else
            mv.xy += position.xy * size;
            mv.z += min(0.35, dist * 0.2);
          #endif
          vec4 fg = fogAt(b);
          vC = aCol * inten * pow(1.0 - fg.a, 0.55);
          gl_Position = projectionMatrix * mv;
        }`,
      fs: /* glsl */`
        varying vec2 vQ; varying vec3 vC;
        void main(){
          #ifdef MIRROR
            float g = exp(-vQ.x * vQ.x * 5.0) * exp(-vQ.y * vQ.y * 2.6) * (1.0 - abs(vQ.y)) ;
          #else
            float r = length(vQ);
            float g = exp(-r * r * 30.0) + exp(-r * 5.0) * 0.16;
            g *= smoothstep(1.0, 0.6, r);
          #endif
          gl_FragColor = vec4(vC * g, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mk(false)); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20;
    this.mirror = new THREE.Mesh(geo, mk(true)); this.mirror.frustumCulled = false; this.mirror.renderOrder = -40;
  }
  clear() { this.n = 0; }
  // size in metres (core radius ~ size/3), colour in linear HDR, refl scales the road reflection streak,
  // lamp = 1 for street-lamp sprites (dimmed while the lamps are off)
  add(x, y, z, size, r, g, b, refl = 1, lamp = 0) {
    if (this.n >= this.limit) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b;
    this.par[i * 3] = size; this.par[i * 3 + 1] = refl; this.par[i * 3 + 2] = lamp;
  }
  commit() {
    this.geo.instanceCount = this.n;
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aPar.needsUpdate = true;
  }
  setLimit(n) { this.limit = Math.max(0, Math.min(this.cap, n | 0)); }
  dispose() { this.geo.dispose(); this.mesh.material.dispose(); this.mirror.material.dispose(); }
}

// Soft dark blobs under vehicles (ambient occlusion on the road; also kills the sky reflection there).
export class ShadowBatch {
  constructor(capacity, light = false) {
    this.cap = capacity; this.n = 0;
    this.rect = new Float32Array(capacity * 4);
    this.par = new Float32Array(capacity * 2);
    const geo = quadGeo();
    this.aRect = new THREE.InstancedBufferAttribute(this.rect, 4).setUsage(THREE.DynamicDrawUsage);
    this.aPar = new THREE.InstancedBufferAttribute(this.par, 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aRect', this.aRect); geo.setAttribute('aPar', this.aPar);
    this.geo = geo;
    const mat = mkMat({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      defines: light ? { LIGHT: 1 } : {}, blending: light ? THREE.AdditiveBlending : THREE.NormalBlending,
      vs: /* glsl */`
        attribute vec4 aRect; attribute vec2 aPar; varying vec2 vQ; varying float vA;
        void main(){
          float c = cos(aPar.x), s = sin(aPar.x);
          vec2 l = vec2(position.x * aRect.z, position.y * aRect.w);
          vec3 wp = vec3(aRect.x + l.x * c + l.y * s, 0.015, aRect.y - l.x * s + l.y * c);
          vec3 b = bendWorld(wp);
          vQ = position.xy; vA = aPar.y * (1.0 - fogAt(b).a);
          gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
        }`,
      fs: /* glsl */`
        varying vec2 vQ; varying float vA;
        void main(){
          #ifdef LIGHT
            // headlight pool: brightest just ahead of the bumper, fading forward and sideways
            float fx = 1.0 - smoothstep(0.25, 1.0, abs(vQ.x));
            float fy = smoothstep(1.0, 0.55, vQ.y) * smoothstep(-1.0, 0.2, vQ.y);
            gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * fx * fx * fy * vA * 0.20, 1.0);
            return;
          #endif
          vec2 q = abs(vQ);
          float d = max(q.x, q.y);
          float core = 1.0 - smoothstep(0.50, 0.80, d);     // deep shadow under the body
          float soft = 1.0 - smoothstep(0.55, 1.0, length(max(q - 0.45, 0.0)) / 0.55 + 0.45);
          gl_FragColor = vec4(vec3(0.004, 0.005, 0.008), (core * 0.72 + soft * 0.42) * vA);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = light ? 3 : 2;
  }
  clear() { this.n = 0; }
  add(x, z, halfW, halfL, yaw = 0, strength = 1) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.rect[i * 4] = x; this.rect[i * 4 + 1] = z; this.rect[i * 4 + 2] = halfW; this.rect[i * 4 + 3] = halfL;
    this.par[i * 2] = yaw; this.par[i * 2 + 1] = strength;
  }
  commit() { this.geo.instanceCount = this.n; this.aRect.needsUpdate = this.aPar.needsUpdate = true; }
  dispose() { this.geo.dispose(); this.mesh.material.dispose(); }
}

// The one post pass. The scene target is linear HDR with a mip chain; bloom and veiling glare are
// read straight from its low mips, so there are no extra blur passes. Rain adds a lens-drop refraction
// (texture supplied by the weather module through setLens) and a slightly darker, greyer grade.
export class Post {
  constructor(renderer, opts = {}) {
    this.renderer = renderer;
    const gl = renderer.getContext();
    const hdr = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    this.hdr = hdr;
    this.samples = opts.samples ?? 4;
    this.w = 4; this.h = 4;
    this.uniforms = {
      tScene: { value: null }, uSun: { value: new THREE.Vector3() }, uTime: G.uTime,
      uAspect: { value: 1 }, uExposure: { value: 1.0 }, uHdr: { value: hdr ? 1 : 0 },
      tLens: { value: null }, uLens: { value: 0 }, uLensT: { value: 0 }, uRain: G.uRain, uFlash: G.uFlash,
    };
    this._makeTarget();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, depthTest: false, depthWrite: false,
      defines: { CHROMA: 1, GRAIN: 1, SHAFTS: 1 },
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tScene, tLens; uniform vec3 uSun; uniform float uTime, uAspect, uExposure, uHdr, uLens, uLensT, uRain, uFlash; varying vec2 vUv;
        vec3 filmic(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
        float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        void main(){
          vec2 uv = vUv;
          float drop = 0.0;
          // rain on the lens: two layers of drops (big slow ones, small quick ones) bend the picture behind them
          if (uLens > 0.004) {
            vec2 q = vec2(vUv.x * uAspect, vUv.y);
            vec4 d1 = textureLod(tLens, fract(q * 1.35 + vec2(0.13, uLensT * 0.010)), 0.0);
            vec4 d2 = textureLod(tLens, fract(q * 2.6 + vec2(0.61, uLensT * 0.055 + 0.3)), 0.0);
            // the middle column (bike, load, road ahead) stays clean: drops gather towards the edges of the glass
            float clear = smoothstep(0.16, 0.46, length((vUv - vec2(0.5, 0.42)) * vec2(1.0, 0.72)));
            float m1 = d1.b * smoothstep(0.0, 0.35, uLens) * clear;
            float m2 = d2.b * smoothstep(0.25, 0.9, uLens) * (0.35 + 0.65 * clear);
            uv += ((d1.rg - 0.5) * m1 * 0.085 + (d2.rg - 0.5) * m2 * 0.045) * vec2(1.0 / uAspect, 1.0);
            uv = clamp(uv, vec2(0.001), vec2(0.999));
            drop = max(m1, m2 * 0.7);
          }
          vec2 cc = vUv - 0.5;
          #ifdef CHROMA
            // slight lateral chromatic aberration towards the corners
            vec2 off = cc * dot(cc, cc) * 0.006;
            vec3 col = vec3(texture2D(tScene, uv - off).r, texture2D(tScene, uv).g, texture2D(tScene, uv + off).b);
          #else
            vec3 col = texture2D(tScene, uv).rgb;
          #endif
          // bloom + veiling glare from the mip pyramid (thresholds drop when the target is 8-bit)
          float th = mix(0.60, 1.0, uHdr);
          vec3 b1 = textureLod(tScene, uv, 2.0).rgb;
          vec3 b2 = textureLod(tScene, uv, 3.6).rgb;
          vec3 b3 = textureLod(tScene, uv, 5.2).rgb;
          vec3 b4 = textureLod(tScene, uv, 7.0).rgb;
          vec3 bloom = max(b1 - 1.1 * th, 0.0) * 0.30 + max(b2 - 0.75 * th, 0.0) * 0.42 + max(b3 - 0.45 * th, 0.0) * 0.40 + b4 * 0.035;
          col += bloom * (1.0 + 0.5 * drop);
          #ifdef SHAFTS
            // sun glare with faint shafts
            vec2 sp = (vUv - uSun.xy) * vec2(uAspect, 1.0);
            float sr = length(sp);
            float ang = atan(sp.y, sp.x);
            float rays = 0.72 + 0.28 * sin(ang * 9.0 + sin(ang * 4.0 + 1.3) * 2.2) * sin(ang * 23.0 + 0.7);
            // (dimmed when the sun itself is hidden behind buildings or trees)
            float sunSeen = smoothstep(0.5, 2.6, dot(textureLod(tScene, clamp(uSun.xy, 0.0, 1.0), 4.0).rgb, vec3(0.33)));
            col += vec3(1.0, 0.55, 0.22) * uSun.z * mix(0.35, 1.0, sunSeen) * (exp(-sr * 6.0) * 0.22 * rays + exp(-sr * 2.2) * 0.05);
          #endif
          col *= uExposure;
          // tone curve: part per-channel (film-like), part on the peak channel so saturated lamps keep their hue
          float pk = max(col.r, max(col.g, col.b));
          col = mix(filmic(col), col * (filmic(vec3(pk)).r / max(pk, 1e-4)), 0.55);
          // grade: teal shadows, amber highlights, gentle S-curve
          float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(l), col, 1.10 - 0.16 * uRain);
          col += (1.0 - l) * (1.0 - l) * vec3(-0.012, 0.002, 0.014);
          col += l * l * vec3(0.030, 0.008, -0.034);
          col = mix(col, col * col * (3.0 - 2.0 * col), 0.36);
          col *= 1.0 - 0.07 * uRain;
          col = pow(max(col, 0.0), vec3(1.0 / 2.2));
          // vignette (stronger at the bottom corners, like a hooded lens)
          float vg = dot(cc * vec2(1.25, 0.95), cc * vec2(1.25, 0.95));
          col *= 1.0 - smoothstep(0.08, 0.62, vg) * (0.50 + 0.10 * uRain);
          #ifdef GRAIN
            // film grain, stronger in the shadows
            float gr = hash(gl_FragCoord.xy + fract(uTime * 7.31) * 517.0) - 0.5;
            col += gr * mix(0.055, 0.022, l);
          #endif
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.scene = new THREE.Scene();
    const mesh = new THREE.Mesh(geo, this.mat); mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.cam = new THREE.Camera();
    this._v = new THREE.Vector3(); this._d = new THREE.Vector3();
    this.sunStrength = 1;
  }
  _makeTarget() {
    if (this.target) this.target.dispose();
    this.target = new THREE.WebGLRenderTarget(this.w, this.h, {
      type: this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, format: THREE.RGBAFormat,
      samples: this.samples, depthBuffer: true, stencilBuffer: false,
      generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    });
    this.uniforms.tScene.value = this.target.texture;
  }
  // tier switches: MSAA samples on the scene target and the optional parts of the grade
  setQuality({ samples = this.samples, chroma = true, grain = true, shafts = true } = {}) {
    if (samples !== this.samples) { this.samples = samples; this._makeTarget(); }
    const d = {};
    if (chroma) d.CHROMA = 1; if (grain) d.GRAIN = 1; if (shafts) d.SHAFTS = 1;
    const cur = this.mat.defines;
    if (!!cur.CHROMA !== !!d.CHROMA || !!cur.GRAIN !== !!d.GRAIN || !!cur.SHAFTS !== !!d.SHAFTS) { this.mat.defines = d; this.mat.needsUpdate = true; }
  }
  // lens drops: texture RG = refraction offset (0.5 = none), B = drop mask; amount 0 switches the lookup off
  setLens(texture, amount = 0, time = 0) {
    const u = this.uniforms;
    u.tLens.value = texture || null;
    u.uLens.value = texture ? Math.max(0, Math.min(1, amount || 0)) : 0;
    u.uLensT.value = time || 0;
  }
  setExposure(e) { this.uniforms.uExposure.value = e; }
  setSunStrength(k) { this.sunStrength = k; }
  setSize(w, h) { this.w = w; this.h = h; this.target.setSize(w, h); this.uniforms.uAspect.value = w / h; }
  render(scene, camera) {
    // sun position on screen for the glare
    const v = this._v.copy(G.uSunDir.value).multiplyScalar(1000).add(camera.position).project(camera);
    const front = G.uSunDir.value.dot(camera.getWorldDirection(this._d)) > 0;
    const vis = front ? Math.max(0, 1 - Math.max(0, Math.abs(v.x) - 1) * 1.2) : 0;
    this.uniforms.uSun.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, vis * this.sunStrength);
    const r = this.renderer;
    r.setRenderTarget(this.target); r.render(scene, camera);
    r.setRenderTarget(null); r.render(this.scene, this.cam);
  }
  dispose() { this.target.dispose(); this.geo.dispose(); this.mat.dispose(); }
}
