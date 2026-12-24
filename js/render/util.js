// Shared helpers: seeded RNG, canvas/texture bookkeeping, tileable noise, and a small
// merged-geometry builder (boxes, cylinders, lofts) used by every procedural mesh.
import * as THREE from '../../vendor/three.module.min.js';

export class RNG {
  constructor(seed = 1) { this.s = seed >>> 0; }
  next() {
    let t = (this.s += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p) { return this.next() < p; }
}

// ---------------------------------------------------------------- textures
export const texBudget = { bytes: 0, items: [] };
function track(name, w, h, mips, tex) {
  const bytes = Math.round(w * h * 4 * (mips ? 4 / 3 : 1)), item = { name, w, h, bytes };
  texBudget.bytes += bytes;
  texBudget.items.push(item);
  // a disposed texture leaves the budget (once)
  const gone = () => {
    tex.removeEventListener('dispose', gone);
    const i = texBudget.items.indexOf(item);
    if (i >= 0) { texBudget.items.splice(i, 1); texBudget.bytes -= bytes; }
  };
  tex.addEventListener('dispose', gone);
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

export function canvasTex(canvas, o = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = o.data ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = o.wrapS || (o.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping);
  t.wrapT = o.wrapT || (o.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping);
  const mips = o.mips !== false;
  t.generateMipmaps = mips;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.anisotropy = o.aniso || 4;
  track(o.name || 'canvas', canvas.width, canvas.height, mips, t);
  return t;
}

// Tileable fractal value noise. R: soft blotches, G: mid detail, B: fine grain, A: white noise.
export function makeNoise(size = 256, seed = 11) {
  const rng = new RNG(seed);
  const data = new Uint8Array(size * size * 4);
  const acc = [new Float32Array(size * size), new Float32Array(size * size), new Float32Array(size * size)];
  const layers = [[4, 8, 16, 32], [8, 16, 32, 64], [32, 64, 128]];
  for (let ch = 0; ch < 3; ch++) {
    let amp = 1, norm = 0;
    for (const cells of layers[ch]) {
      const g = new Float32Array(cells * cells);
      for (let i = 0; i < g.length; i++) g[i] = rng.next();
      const k = cells / size, out = acc[ch];
      for (let y = 0; y < size; y++) {
        const fy = y * k, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
        const r0 = (y0 % cells) * cells, r1 = ((y0 + 1) % cells) * cells;
        for (let x = 0; x < size; x++) {
          const fx = x * k, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
          const c0 = x0 % cells, c1 = (x0 + 1) % cells;
          const a = g[r0 + c0] + (g[r0 + c1] - g[r0 + c0]) * sx;
          const b = g[r1 + c0] + (g[r1 + c1] - g[r1 + c0]) * sx;
          out[y * size + x] += (a + (b - a) * sy) * amp;
        }
      }
      norm += amp; amp *= 0.55;
    }
    const out = acc[ch];
    for (let i = 0; i < out.length; i++) {
      const v = (out[i] / norm - 0.5) * 1.9 + 0.5;
      data[i * 4 + ch] = Math.max(0, Math.min(255, v * 255));
    }
  }
  for (let i = 0; i < size * size; i++) data[i * 4 + 3] = rng.next() * 255;
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  track('noise', size, size, true, tex);
  // grey canvas copies (blotch + grain) for 2D painting overlays
  const mk = (ch) => {
    const [c, g] = makeCanvas(size, size);
    const img = g.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const v = data[i * 4 + ch];
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  };
  return { tex, data, size, blotch: mk(0), mid: mk(1), grain: mk(2) };
}

// ---------------------------------------------------------------- geometry builder
const _c = new THREE.Color();
const colCache = new Map();
function colBytes(hex) {
  let v = colCache.get(hex);
  if (!v) { _c.setHex(hex, THREE.LinearSRGBColorSpace); v = [Math.round(_c.r * 255), Math.round(_c.g * 255), Math.round(_c.b * 255)]; colCache.set(hex, v); }
  return v;
}
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();

// Accumulates indexed triangles with position / normal / colour(+emit in alpha) / uv / anchor.
// Colours are sRGB hex numbers; `emit` (0..1) marks self-lit surfaces; `anchor` is the z of the
// object a vertex belongs to, used by the shader to recycle roadside objects without tearing them.
export class Geo {
  constructor() {
    this.pos = []; this.nor = []; this.col = []; this.uv = []; this.anc = []; this.idx = [];
    this.anchor = 0; this.emit = 0; this.m = null; this.n = 0;
    this.quadUv = [0, 0, 1, 1];       // uv of quads and boxes that do not bring their own
  }
  v(x, y, z, nx, ny, nz, c, u = 0, w = 0) {
    if (this.m) {
      _v.set(x, y, z).applyMatrix4(this.m); x = _v.x; y = _v.y; z = _v.z;
      _n.set(nx, ny, nz).transformDirection(this.m); nx = _n.x; ny = _n.y; nz = _n.z;
    }
    const cb = colBytes(c);
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz);
    this.col.push(cb[0], cb[1], cb[2], Math.round(this.emit * 255));
    this.uv.push(u, w); this.anc.push(this.anchor);
    return this.n++;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  // triangle wound so that it faces the given direction
  triN(a, b, c, nx, ny, nz) {
    const p = this.pos, A = a * 3, B = b * 3, C = c * 3;
    const ux = p[B] - p[A], uy = p[B + 1] - p[A + 1], uz = p[B + 2] - p[A + 2];
    const vx = p[C] - p[A], vy = p[C + 1] - p[A + 1], vz = p[C + 2] - p[A + 2];
    const d = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
    if (d >= 0) this.idx.push(a, b, c); else this.idx.push(a, c, b);
  }
  // quad with corners in counter-clockwise order seen from the front; uv = [u0,v0,u1,v1]
  quad(p0, p1, p2, p3, c, uv) {
    _a.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    _b.set(p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]);
    _a.cross(_b).normalize();
    const nx = _a.x, ny = _a.y, nz = _a.z;
    const u = uv || this.quadUv;
    const i0 = this.v(p0[0], p0[1], p0[2], nx, ny, nz, c, u[0], u[1]);
    this.v(p1[0], p1[1], p1[2], nx, ny, nz, c, u[2], u[1]);
    this.v(p2[0], p2[1], p2[2], nx, ny, nz, c, u[2], u[3]);
    this.v(p3[0], p3[1], p3[2], nx, ny, nz, c, u[0], u[3]);
    this.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  }
  // axis-aligned box from min corner to max corner; skip is a string of faces to omit: 'b' bottom, 't' top, etc.
  box(x0, y0, z0, x1, y1, z1, c, skip = '', uv) {
    if (!skip.includes('r')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], c, uv);
    if (!skip.includes('l')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], c, uv);
    if (!skip.includes('t')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], c, uv);
    if (!skip.includes('b')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], c, uv);
    if (!skip.includes('k')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], c, uv); // +z (towards camera)
    if (!skip.includes('f')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], c, uv); // -z
  }
  // cylinder / cone between two points
  cyl(a, b, ra, rb, seg, c, caps = true, uv) {
    const ax = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = ax.length(); ax.normalize();
    const u = new THREE.Vector3(0, 1, 0);
    if (Math.abs(ax.y) > 0.9) u.set(1, 0, 0);
    const s = new THREE.Vector3().crossVectors(ax, u).normalize();
    const t = new THREE.Vector3().crossVectors(s, ax).normalize();
    const slope = (ra - rb) / len;
    const base = this.n, uu = uv ? uv[0] : 0, vv = uv ? uv[1] : 0;
    for (let i = 0; i <= seg; i++) {
      const an = (i / seg) * Math.PI * 2, cs = Math.cos(an), sn = Math.sin(an);
      const dx = s.x * cs + t.x * sn, dy = s.y * cs + t.y * sn, dz = s.z * cs + t.z * sn;
      _n.set(dx + ax.x * slope, dy + ax.y * slope, dz + ax.z * slope).normalize();
      this.v(a[0] + dx * ra, a[1] + dy * ra, a[2] + dz * ra, _n.x, _n.y, _n.z, c, uu, vv);
      this.v(b[0] + dx * rb, b[1] + dy * rb, b[2] + dz * rb, _n.x, _n.y, _n.z, c, uu, vv);
    }
    for (let i = 0; i < seg; i++) {
      const k = base + i * 2;
      const nx = this.nor[k * 3], ny = this.nor[k * 3 + 1], nz = this.nor[k * 3 + 2];
      this.triN(k, k + 1, k + 2, nx, ny, nz); this.triN(k + 1, k + 3, k + 2, nx, ny, nz);
    }
    if (caps) {
      for (const [p, r, sgn] of [[a, ra, -1], [b, rb, 1]]) {
        if (r < 1e-4) continue;
        const c0 = this.v(p[0], p[1], p[2], ax.x * sgn, ax.y * sgn, ax.z * sgn, c, uu, vv);
        for (let i = 0; i <= seg; i++) {
          const an = (i / seg) * Math.PI * 2, cs = Math.cos(an), sn = Math.sin(an);
          this.v(p[0] + (s.x * cs + t.x * sn) * r, p[1] + (s.y * cs + t.y * sn) * r, p[2] + (s.z * cs + t.z * sn) * r, ax.x * sgn, ax.y * sgn, ax.z * sgn, c, uu, vv);
        }
        for (let i = 0; i < seg; i++) this.triN(c0, c0 + 1 + i, c0 + 2 + i, this.nor[c0 * 3], this.nor[c0 * 3 + 1], this.nor[c0 * 3 + 2]);
      }
    }
  }
  // Loft a grid of rings (each ring a closed loop of [x,y,z]) with smooth outward normals.
  // opts.capA / capB close the ends with fans; opts.color may be fn(i, j) -> hex; opts.uv fn(x,y,z,nx,ny,nz,i,j) -> [u,v]
  // (i, j = ring and point index of the quad; -1, -1 on the caps)
  // (when uv is given every quad gets its own vertices so UVs can be chosen per face).
  loft(rings, color, opts = {}) {
    const R = rings.length, K = rings[0].length;
    const cen = rings.map((r) => { let x = 0, y = 0, z = 0; for (const p of r) { x += p[0]; y += p[1]; z += p[2]; } return [x / K, y / K, z / K]; });
    const N = [];
    for (let i = 0; i < R; i++) {
      const row = [];
      const ia = Math.max(0, i - 1), ib = Math.min(R - 1, i + 1);
      for (let j = 0; j < K; j++) {
        const ja = (j + K - 1) % K, jb = (j + 1) % K;
        _a.set(rings[ib][j][0] - rings[ia][j][0], rings[ib][j][1] - rings[ia][j][1], rings[ib][j][2] - rings[ia][j][2]);
        _b.set(rings[i][jb][0] - rings[i][ja][0], rings[i][jb][1] - rings[i][ja][1], rings[i][jb][2] - rings[i][ja][2]);
        _n.crossVectors(_a, _b);
        if (_n.lengthSq() < 1e-12) _n.set(rings[i][j][0] - cen[i][0], rings[i][j][1] - cen[i][1], rings[i][j][2] - cen[i][2]);
        _n.normalize();
        const ox = rings[i][j][0] - cen[i][0], oy = rings[i][j][1] - cen[i][1], oz = rings[i][j][2] - cen[i][2];
        if (_n.x * ox + _n.y * oy + _n.z * oz < 0) _n.negate();
        row.push([_n.x, _n.y, _n.z]);
      }
      N.push(row);
    }
    const colAt = (i, j) => (typeof color === 'function' ? color(i, j) : color);
    const emitQuad = (pa, pb, pc, pd, na, nb, nc, nd, c, qi, qj) => {
      // face normal decides winding and (optionally) uv projection
      _a.set(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]);
      _b.set(pd[0] - pa[0], pd[1] - pa[1], pd[2] - pa[2]);
      _n.crossVectors(_a, _b);
      if (_n.lengthSq() < 1e-14) { _a.set(pc[0] - pb[0], pc[1] - pb[1], pc[2] - pb[2]); _b.set(pd[0] - pb[0], pd[1] - pb[1], pd[2] - pb[2]); _n.crossVectors(_a, _b); }
      const sx = na[0] + nb[0] + nc[0] + nd[0], sy = na[1] + nb[1] + nc[1] + nd[1], sz = na[2] + nb[2] + nc[2] + nd[2];
      const flip = _n.x * sx + _n.y * sy + _n.z * sz < 0;
      let fn = [sx, sy, sz]; const fl = Math.hypot(sx, sy, sz) || 1; fn = [sx / fl, sy / fl, sz / fl];
      const P = [pa, pb, pc, pd], NN = [na, nb, nc, nd];
      const base = this.n;
      for (let k = 0; k < 4; k++) {
        const uvk = opts.uv ? opts.uv(P[k][0], P[k][1], P[k][2], fn[0], fn[1], fn[2], qi, qj) : [0, 0];
        this.v(P[k][0], P[k][1], P[k][2], NN[k][0], NN[k][1], NN[k][2], c, uvk[0], uvk[1]);
      }
      if (flip) this.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      else this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    for (let i = 0; i < R - 1; i++) {
      for (let j = 0; j < K; j++) {
        const jb = (j + 1) % K;
        emitQuad(rings[i][j], rings[i][jb], rings[i + 1][jb], rings[i + 1][j], N[i][j], N[i][jb], N[i + 1][jb], N[i + 1][j], colAt(i, j), i, j);
      }
    }
    const cap = (i, dir) => {
      const r = rings[i], c = cen[i];
      // cap normal: away from the neighbouring ring
      const o = cen[i + dir] || c;
      _n.set(c[0] - o[0], c[1] - o[1], c[2] - o[2]);
      if (_n.lengthSq() < 1e-10) _n.set(0, 0, dir > 0 ? -1 : 1);
      _n.normalize();
      const nx = _n.x, ny = _n.y, nz = _n.z;
      const cc = colAt(Math.min(i, R - 2), 0);
      const uvc = opts.uv ? opts.uv(c[0], c[1], c[2], nx, ny, nz, -1, -1) : [0, 0];
      const c0 = this.v(c[0], c[1], c[2], nx, ny, nz, cc, uvc[0], uvc[1]);
      for (let j = 0; j < K; j++) {
        const u = opts.uv ? opts.uv(r[j][0], r[j][1], r[j][2], nx, ny, nz, -1, -1) : [0, 0];
        // blend ring normal with the cap normal for a soft pillow edge
        const rn = N[i][j];
        _a.set(rn[0] * 0.5 + nx, rn[1] * 0.5 + ny, rn[2] * 0.5 + nz).normalize();
        this.v(r[j][0], r[j][1], r[j][2], _a.x, _a.y, _a.z, cc, u[0], u[1]);
      }
      for (let j = 0; j < K; j++) {
        const p = r[j], q = r[(j + 1) % K];
        _a.set(p[0] - c[0], p[1] - c[1], p[2] - c[2]); _b.set(q[0] - c[0], q[1] - c[1], q[2] - c[2]);
        _a.cross(_b);
        if (_a.x * nx + _a.y * ny + _a.z * nz > 0) this.idx.push(c0, c0 + 1 + j, c0 + 1 + ((j + 1) % K));
        else this.idx.push(c0, c0 + 1 + ((j + 1) % K), c0 + 1 + j);
      }
    };
    if (opts.capA) cap(0, 1);
    if (opts.capB) cap(R - 1, -1);
  }
  // Tube along a path with elliptical sections: pts [[x,y,z]], radii [[rx, ry]] (rx across, ry "up" of the frame)
  tube(pts, radii, seg, color, opts = {}) {
    const rings = [];
    // parallel-transported frame so the section never twists, whatever the path direction
    const s = new THREE.Vector3(), t = new THREE.Vector3(), u = new THREE.Vector3();
    if (opts.side) s.set(opts.side[0], opts.side[1], opts.side[2]); else s.set(1, 0, 0);
    const pw = opts.power || 1;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      t.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      s.addScaledVector(t, -s.dot(t));
      if (s.lengthSq() < 1e-6) s.set(0, 0, 1).addScaledVector(t, -t.z);
      s.normalize();
      u.crossVectors(s, t).normalize();
      const r = radii[Math.min(i, radii.length - 1)];
      const rx = Array.isArray(r) ? r[0] : r, ry = Array.isArray(r) ? r[1] : r;
      const ring = [];
      for (let j = 0; j < seg; j++) {
        const an = (j / seg) * Math.PI * 2;
        let cs = Math.cos(an), sn = Math.sin(an);
        if (pw !== 1) { cs = Math.sign(cs) * Math.pow(Math.abs(cs), pw); sn = Math.sign(sn) * Math.pow(Math.abs(sn), pw); }
        cs *= rx; sn *= ry;
        ring.push([pts[i][0] + s.x * cs + u.x * sn, pts[i][1] + s.y * cs + u.y * sn, pts[i][2] + s.z * cs + u.z * sn]);
      }
      rings.push(ring);
    }
    this.loft(rings, color, { capA: opts.caps !== false, capB: opts.caps !== false, uv: opts.uv });
  }
  ellipsoid(cx, cy, cz, rx, ry, rz, color, segU = 10, segV = 6, opts = {}) {
    const rings = [];
    for (let i = 0; i <= segV; i++) {
      const ph = -Math.PI / 2 + (i / segV) * Math.PI;
      const r = Math.max(Math.cos(ph), 0.02), y = Math.sin(ph);
      const ring = [];
      for (let j = 0; j < segU; j++) {
        const an = (j / segU) * Math.PI * 2;
        let p = [cx + Math.cos(an) * r * rx, cy + y * ry, cz + Math.sin(an) * r * rz];
        if (opts.warp) p = opts.warp(p, i, j);
        ring.push(p);
      }
      rings.push(ring);
    }
    this.loft(rings, color, { capA: true, capB: true, uv: opts.uv });
  }
  build(withUv = false, withAnchor = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.col), 4, true));
    if (withUv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    if (withAnchor) g.setAttribute('aAnchor', new THREE.BufferAttribute(new Float32Array(this.anc), 1));
    g.setIndex(this.n > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.idx), 1) : new THREE.BufferAttribute(new Uint16Array(this.idx), 1));
    this.tris = this.idx.length / 3;
    return g;
  }
}

// Pack three grey canvases into the R, G and B channels of one canvas (native compositing, no pixel loops).
export function packRGB(cr, cg, cb) {
  const w = cr.width, h = cr.height;
  const [c, g] = makeCanvas(w, h);
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  const [t, tg] = makeCanvas(w, h);
  for (const [src, col] of [[cr, '#f00'], [cg, '#0f0'], [cb, '#00f']]) {
    if (!src) continue;
    tg.globalCompositeOperation = 'copy'; tg.drawImage(src, 0, 0);
    tg.globalCompositeOperation = 'multiply'; tg.fillStyle = col; tg.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter'; g.drawImage(t, 0, 0);
  }
  return c;
}
