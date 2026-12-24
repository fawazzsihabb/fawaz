// Road damage: potholes and puddles as one instanced decal batch (one draw call).
// A pothole is a broken patch with real depth (the view ray is offset to the hole's floor), chipped pale
// edges and cracked asphalt; a puddle is a still pool that mirrors the sky. Both carry the worn orange
// spray ring a road crew leaves around damage: that ring is what the rider reads first at speed.

const CAP = 48;
const POT = { hw: 0.66, hl: 1.55 }, POOL = { mw: 0.24, ml: 0.55 };      // quad half sizes; margins round the pool

const VS = /* glsl */`
  attribute vec4 aPos; attribute vec4 aSize;                 // x, z, seed, kind (0 pothole, 1 puddle); quad half size, shape half size
  varying vec2 vQ; varying vec3 vB; varying vec4 vFog; varying vec3 vL; varying vec4 vS; varying vec2 vK;
  void main(){
    vec2 q = position.xy * aSize.xy;
    vec3 wp = vec3(aPos.x + q.x, 0.013, aPos.y + q.y);
    vec3 b = bendWorld(wp), up = vec3(0.0, 1.0, 0.0);
    vQ = q; vB = b; vFog = fogAt(b); vS = aSize; vK = aPos.zw;
    // the bike's own headlight picks out the damage ahead of it (spray paint throws it back)
    float ahead = uRide.x - wp.z;
    float head = smoothstep(0.5, 4.0, ahead) * (1.0 - smoothstep(10.0, 46.0, ahead));
    vL = ambient(up) + lampAt(wp, up) + vec3(1.0, 0.86, 0.62) * head * 0.42;
    gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
  }`;

const FS = /* glsl */`
  uniform sampler2D uNoise; uniform float uPRain;
  varying vec2 vQ; varying vec3 vB; varying vec4 vFog; varying vec3 vL; varying vec4 vS; varying vec2 vK;
  vec4 nz(vec2 p){ return texture2D(uNoise, p + vec2(vK.x, vK.x * 1.7)); }
  // outline of the damage: 0 in the middle, 1 on the broken edge
  float shape(vec2 q){
    vec2 k = q / vS.zw;
    float n = nz(q * 0.80).r * 0.8 + nz(q * 0.55).g * 0.2;          // lumps of 5 cm and up: a broken edge, not lace
    return length(k) + (n - 0.5) * 0.72 + 0.10 * sin(atan(k.y, k.x) * 3.0 + vK.x * 40.0);
  }
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  // expanding rings where drops land
  float rings(vec2 q){
    float s = 0.0;
    for (int i = 0; i < 2; i++) {
      vec2 g = q * (5.0 + float(i) * 2.3) + float(i) * 3.7, c = floor(g), f = fract(g) - 0.5;
      float h = hash(c + float(i) * 17.0), t = fract(uTime * (1.1 + h * 0.6) + h * 9.0);
      float d = length(f + (vec2(h, fract(h * 57.0)) - 0.5) * 0.3) - t * 0.42;
      s += exp(-d * d * 420.0) * (1.0 - t) * step(0.25, h);
    }
    return s;
  }
  void main(){
    vec3 V = normalize(cameraPosition - vB);
    vec3 r = vec3(-V.x, V.y, -V.z);
    float F = 0.10 + 0.90 * pow(1.0 - clamp(V.y, 0.0, 1.0), 3.4);
    vec3 sky = skyGrad(r) + sunGlow(r) * 0.35;
    float px = max(length(fwidth(vQ)), 0.002);
    float e = shape(vQ);
    vec4 g = nz(vQ * 1.05);
    // close up the white-noise channel would show its texels as black and white static: it gives way to smooth pebbles
    float close = 1.0 - smoothstep(9.0, 16.0, length(cameraPosition - vB));     // (the camera itself rides 6 m behind the bike)
    float peb = nz(vQ * 0.62 + 0.13).b * 0.65 + nz(vQ.yx * 0.47 + 0.57).b * 0.35;
    float grit = mix(nz(vQ * 2.6).a * 0.35 + g.b * 0.65, 0.5 + (peb - 0.5) * 0.75, close);
    float far = smoothstep(0.02, 0.14, px);                                    // detail below a pixel fades into its average
    vec3 c = vec3(0.0); float a = 0.0;

    // broken surface round the edge: darker crazed asphalt, pale chips of aggregate on the lip
    float ringE = e;
    float crazed = 1.0 - smoothstep(1.15, 1.75, ringE);
    float line = abs(nz(vQ * 0.95 + 0.31).g - 0.5);
    float crack = (1.0 - smoothstep(0.010, 0.030 + px * 0.4, line)) * crazed;
    a = max(crazed * 0.30, crack * 0.75); c = vec3(0.012) * vL * a;
    float lip = smoothstep(0.92, 1.02, e) * (1.0 - smoothstep(1.10, 1.42, e));
    float chips = lip * mix(smoothstep(mix(0.42, 0.26, close), mix(0.60, 0.70, close), grit), 0.55, far);
    vec3 stone = vec3(0.25, 0.235, 0.215) * mix(0.6 + 0.8 * grit, 0.35 + 0.75 * grit, close) * vL;
    chips = mix(chips, lip * (0.45 + 0.55 * chips), close);                     // underfoot the lip is one broken band, not single chips
    c = mix(c, stone, chips * 0.9); a = mix(a, 1.0, chips * 0.9);

    float edge = 1.0 - smoothstep(0.95 - px, 1.03 + px, e);
    if (vK.y < 0.5) {
      // depth: where does the ray land 8 cm further down?
      vec2 sh = -V.xz / max(V.y, 0.12) * 0.085;
      sh *= min(1.0, 0.24 / max(length(sh), 1e-3));
      float e2 = shape(vQ + sh);
      float wall = smoothstep(0.90, 1.08, e2);
      float floorWet = smoothstep(0.75, 0.35, e2 + (g.r - 0.5) * 0.5);
      vec3 bed = vec3(0.034, 0.030, 0.026) * (0.55 + 0.6 * grit) * vL * 0.60;
      bed = mix(bed, sky * F * 0.55 + vec3(0.004), floorWet * 0.75);
      vec3 side = vec3(0.17, 0.142, 0.115) * (0.45 + 0.75 * grit) * vL * 0.46;
      vec3 hole = mix(bed, side, wall);
      hole *= 0.25 + 0.75 * smoothstep(1.02, 0.55, e);                          // soft shade under the lip
      hole *= 0.70 + 0.30 * smoothstep(-0.5, 0.6, vQ.y / vS.w);                 // the far wall lies in the shadow of the edge
      c = mix(c, hole, edge); a = mix(a, 1.0, edge);
    } else {
      // still water: keeps what the road already mirrors and adds a clean strip of sky
      float rg = rings(vQ) * uPRain;
      float depth = smoothstep(1.0, 0.72, e);
      vec3 water = sky * (0.10 + 0.90 * F) * (0.80 + 0.60 * rg) * mix(0.45, 1.0, depth) + vec3(0.006, 0.006, 0.007) * vL;
      water += vL * rg * 0.05;
      float glint = pow(max(1.0 - abs(e - 0.93) * 9.0, 0.0), 2.0);
      water += sky * glint * 0.14;
      c = mix(c, water, edge); a = mix(a, 0.86, edge);
    }

    // the crew's spray ring: a worn dashed loop of road-marking orange
    vec2 rr = vS.xy - vec2(0.075, 0.12);
    vec2 k = abs(vQ) / rr;
    float sq = pow(pow(k.x, 3.0) + pow(k.y, 3.0), 1.0 / 3.0);
    float dr = abs(sq - 1.0) * mix(rr.x, rr.y, smoothstep(0.35, 0.9, k.y) * (1.0 - smoothstep(0.55, 0.95, k.x)));
    // bright enough to read from far, old and dull underfoot. Hand-sprayed: the line wanders, its edge is soft overspray, traffic has scrubbed gaps into it
    dr += (nz(vQ * 0.45).g - 0.5) * 0.10 + (g.b - 0.5) * 0.03;
    float w = 0.022 + 0.03 * smoothstep(0.55, 0.95, k.y);
    float ring = 1.0 - smoothstep(w * 0.5 - px * 0.3, w + 0.035 + px * 0.6, abs(dr));
    float wear = mix(smoothstep(0.30, 0.62, nz(vQ * 0.55 + 0.6).r * 0.62 + grit * 0.38), 0.78, far);
    ring *= wear * mix(0.80, 0.94, far);
    vec3 paint = mix(vec3(0.52, 0.20, 0.075), vec3(0.95, 0.29, 0.06), far) * (0.65 + 0.45 * grit) * (vL * 0.95 + vec3(0.10, 0.09, 0.08));
    c = mix(c, paint, ring); a = mix(a, 1.0, ring);

    c = mix(c, vFog.rgb * a, vFog.a);
    gl_FragColor = vec4(c, a);
  }`;

export function create(ctx) {
  const T = ctx.THREE;
  const geo = new T.InstancedBufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, 1, 0, 1, 1, 0, 1, -1, 0, -1, -1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const pos = new T.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(T.DynamicDrawUsage);
  const size = new T.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('aPos', pos); geo.setAttribute('aSize', size);
  geo.instanceCount = 0;
  const mat = ctx.mkMat({
    uniforms: { uPRain: { value: 0 } }, vs: VS, fs: FS,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
  });
  const mesh = new T.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 1.5; mesh.visible = false;
  ctx.scene.add(mesh);

  return {
    update(state, view) {
      const props = state.props, P = pos.array, S = size.array;
      let n = 0;
      for (let i = 0; i < props.length && n < CAP; i++) {
        const p = props[i], pool = p.kind === 'puddle';
        if (!pool && p.kind !== 'pothole') continue;
        if (p.s < view.sBike - 9 || p.s > view.sBike + 170) continue;
        const o = n * 4, sd = (p.seed % 997) / 997;
        P[o] = p.x; P[o + 1] = view.zOf(p.s); P[o + 2] = sd; P[o + 3] = pool ? 1 : 0;
        if (pool) { S[o] = p.halfW + POOL.mw; S[o + 1] = p.halfL + POOL.ml; S[o + 2] = p.halfW; S[o + 3] = p.halfL; }
        else { S[o] = POT.hw; S[o + 1] = POT.hl; S[o + 2] = p.r * (1.16 + 0.14 * sd); S[o + 3] = 0.86 + 0.16 * sd; }
        n++;
      }
      geo.instanceCount = n; mesh.visible = n > 0;
      if (n) { pos.needsUpdate = true; size.needsUpdate = true; }
      mat.uniforms.uPRain.value = state.rain.intensity;
    },
    dispose() { ctx.scene.remove(mesh); geo.dispose(); mat.dispose(); },
  };
}
