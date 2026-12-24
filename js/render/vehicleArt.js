// Vehicle specs and the painted texture atlas. Every vehicle type is described once (side profile
// stations + style parameters); the same numbers drive both the lofted body mesh (vehicleGeo.js) and
// the rear / side / top views painted here, so painted glass and lamps land on the right polygons.
// Atlas: albedo (sRGB) + half-res mask (R emissive, G gloss/glass, B body paint -> tinted per instance).
import * as THREE from '../../vendor/three.module.min.js';
import { makeCanvas, canvasTex, RNG } from './util.js';

const MK = 0.25;   // the mask atlas is a quarter of the albedo atlas resolution (albedo: 1536 x 1024 at detail 1)
const M = (e, g, p) => `rgb(${Math.round(e * 255)},${Math.round(g * 255)},${Math.round(p * 255)})`;
const PAINT = M(0, 0.45, 1), GLASS = M(0, 1, 0), MATTE = M(0, 0, 0), EMIT = M(1, 0, 0), CHROME = M(0, 0.7, 0);

// profile stations: [s from nose, top, belt, width factor, underside]  (metres; top == belt where there is no glass)
export const SPECS = {
  hatch: {
    kind: 'car', L: 3.9, W: 1.70, H: 1.50, tumble: 0.17, wheelR: 0.29, axles: [0.74, 3.20], track: 0.74,
    prof: [[0, 0.62, 0.62, 0.78, 0.32], [0.07, 0.72, 0.72, 0.92, 0.24], [0.35, 0.80, 0.80, 0.985, 0.18], [1.05, 0.94, 0.94, 1, 0.17],
      [1.85, 1.46, 0.96, 1, 0.17], [2.45, 1.50, 0.97, 1, 0.17], [3.20, 1.47, 0.99, 1, 0.17], [3.70, 1.07, 1.02, 0.985, 0.18],
      [3.84, 1.02, 1.02, 0.95, 0.22], [3.90, 0.96, 0.96, 0.86, 0.30]],
    glass: [1.05, 3.70], pillars: [2.05, 2.95], doors: [1.15, 2.05, 2.95],
    rear: { win: [1.11, 1.40, 0.70, 0.62], lamp: [0.50, 0.83, 0.80, 0.99], style: 'wrap', plateY: 0.56, bumperTop: 0.70, wiper: true },
    tail: [0.66, 0.90], ppmRear: 118, ppmSide: 88,
  },
  mpv: {
    kind: 'car', L: 4.4, W: 1.75, H: 1.70, tumble: 0.13, wheelR: 0.31, axles: [0.85, 3.55], track: 0.76,
    prof: [[0, 0.66, 0.66, 0.80, 0.33], [0.08, 0.80, 0.80, 0.93, 0.25], [0.45, 0.92, 0.92, 0.99, 0.19], [0.95, 1.04, 1.04, 1, 0.18],
      [1.75, 1.62, 1.04, 1, 0.18], [2.60, 1.69, 1.05, 1, 0.18], [3.95, 1.66, 1.07, 1, 0.18], [4.26, 1.14, 1.09, 0.985, 0.19],
      [4.36, 1.08, 1.08, 0.95, 0.24], [4.40, 1.00, 1.00, 0.87, 0.32]],
    glass: [0.95, 4.26], pillars: [1.95, 2.95, 3.75], doors: [1.05, 1.95, 2.95],
    rear: { win: [1.18, 1.57, 0.70, 0.64], lamp: [0.70, 0.865, 0.92, 1.52], style: 'tall', plateY: 0.86, bumperTop: 0.72, wiper: true, garnish: true },
    tail: [0.78, 1.22], ppmRear: 110, ppmSide: 84, rails: true,
  },
  suv: {
    kind: 'car', L: 4.6, W: 1.85, H: 1.75, tumble: 0.14, wheelR: 0.36, axles: [0.92, 3.72], track: 0.80, cladding: true,
    prof: [[0, 0.72, 0.72, 0.80, 0.38], [0.08, 0.90, 0.90, 0.93, 0.28], [0.50, 1.02, 1.02, 0.99, 0.23], [1.25, 1.10, 1.10, 1, 0.22],
      [1.95, 1.68, 1.10, 1, 0.22], [2.80, 1.74, 1.11, 1, 0.22], [4.05, 1.71, 1.13, 1, 0.22], [4.44, 1.20, 1.15, 0.985, 0.23],
      [4.55, 1.13, 1.13, 0.95, 0.28], [4.60, 1.04, 1.04, 0.87, 0.38]],
    glass: [1.25, 4.44], pillars: [2.2, 3.15, 3.85], doors: [1.32, 2.2, 3.15],
    rear: { win: [1.24, 1.62, 0.74, 0.68], lamp: [0.56, 0.915, 0.98, 1.20], style: 'bar', plateY: 0.84, bumperTop: 0.74, wiper: true },
    tail: [0.74, 1.09], ppmRear: 106, ppmSide: 82, rails: true,
  },
  taxi: {
    kind: 'car', L: 4.5, W: 1.75, H: 1.45, tumble: 0.18, wheelR: 0.30, axles: [0.85, 3.55], track: 0.76, taxi: true,
    prof: [[0, 0.60, 0.60, 0.78, 0.30], [0.08, 0.70, 0.70, 0.92, 0.22], [0.45, 0.78, 0.78, 0.985, 0.17], [1.30, 0.90, 0.90, 1, 0.16],
      [2.05, 1.40, 0.91, 1, 0.16], [2.60, 1.44, 0.92, 1, 0.16], [3.15, 1.40, 0.93, 1, 0.16], [3.80, 1.00, 0.95, 1, 0.16],
      [4.36, 0.97, 0.96, 0.985, 0.18], [4.46, 0.92, 0.92, 0.95, 0.22], [4.50, 0.86, 0.86, 0.87, 0.30]],
    glass: [1.30, 3.80], pillars: [2.35, 3.2], doors: [1.38, 2.35, 3.25],
    rear: { win: [1.03, 1.34, 0.68, 0.60], lamp: [0.40, 0.85, 0.73, 0.89], style: 'wide', plateY: 0.52, bumperTop: 0.66 },
    tail: [0.63, 0.81], ppmRear: 116, ppmSide: 84,
  },
  pickup: {
    kind: 'car', L: 5.2, W: 1.85, H: 1.80, tumble: 0.13, wheelR: 0.37, axles: [0.95, 4.15], track: 0.80, cladding: true, bed: [3.50, 5.10],
    prof: [[0, 0.75, 0.75, 0.80, 0.40], [0.08, 0.95, 0.95, 0.93, 0.30], [0.55, 1.06, 1.06, 0.99, 0.25], [1.30, 1.14, 1.14, 1, 0.24],
      [1.95, 1.72, 1.14, 1, 0.24], [2.60, 1.78, 1.15, 1, 0.24], [3.35, 1.76, 1.16, 1, 0.24], [3.47, 1.18, 1.16, 1, 0.24],
      [5.08, 1.17, 1.17, 1, 0.24], [5.16, 1.15, 1.15, 0.97, 0.27], [5.20, 1.10, 1.10, 0.90, 0.36]],
    glass: [1.30, 3.40], pillars: [2.25, 3.0], doors: [1.36, 2.25, 3.1],
    rear: { win: [1.27, 1.66, 0.66, 0.62], lamp: [0.75, 0.915, 0.74, 1.10], style: 'tall', plateY: 0.50, bumperTop: 0.60, tailgate: true },
    tail: [0.83, 0.92], ppmRear: 104, ppmSide: 74,
  },
  minibus: {
    kind: 'van', L: 5.4, W: 1.95, H: 2.30, tumble: 0.06, wheelR: 0.35, axles: [1.0, 4.25], track: 0.84,
    prof: [[0, 0.80, 0.80, 0.82, 0.36], [0.08, 1.05, 1.05, 0.94, 0.28], [0.40, 1.22, 1.22, 0.99, 0.24], [0.75, 1.30, 1.28, 1, 0.23],
      [1.45, 2.16, 1.30, 1, 0.23], [2.40, 2.28, 1.30, 1, 0.23], [5.20, 2.27, 1.30, 1, 0.23], [5.34, 2.20, 1.30, 0.985, 0.25], [5.40, 2.12, 1.30, 0.93, 0.34]],
    glass: [0.75, 5.36], pillars: [1.75, 2.9, 4.1], doors: [0.85, 1.75, 2.9],
    rear: { win: [1.36, 2.02, 0.80, 0.78], lamp: [0.80, 0.955, 0.74, 1.24], style: 'tall', plateY: 0.92, bumperTop: 0.62, split: true },
    tail: [0.88, 1.0], ppmRear: 100, ppmSide: 70,
  },
  truck: {
    kind: 'truck', L: 6.2, W: 2.2, H: 3.0, tumble: 0.05, wheelR: 0.42, axles: [1.0, 4.7], track: 0.92, cabW: 2.0, box: [1.85, 6.2, 0.98, 3.0],
    prof: [[0, 1.00, 1.00, 0.90, 0.48], [0.06, 1.36, 1.30, 0.97, 0.42], [0.32, 2.10, 1.32, 1, 0.42], [0.62, 2.22, 1.34, 1, 0.42],
      [1.62, 2.20, 1.34, 1, 0.42], [1.72, 2.08, 1.34, 0.96, 0.46]],
    glass: [0.06, 1.2], pillars: [], doors: [0.5, 1.45],
    tail: [0.84, 0.70], ppmRear: 84, ppmSide: 62,
  },
  bus: {
    kind: 'bus', L: 12, W: 2.5, H: 3.2, tumble: 0.035, wheelR: 0.49, axles: [2.6, 8.9], track: 1.03,
    prof: [[0, 2.92, 1.05, 0.93, 0.44], [0.10, 3.08, 1.05, 0.985, 0.37], [0.5, 3.14, 1.05, 1, 0.34], [11.5, 3.14, 1.05, 1, 0.34],
      [11.9, 3.08, 1.05, 0.985, 0.37], [12, 2.92, 1.05, 0.93, 0.46]],
    tail: [1.08, 1.05], ppmRear: 84, ppmSide: 60,
  },
};
export const TYPE_NAMES = Object.keys(SPECS);

// interpolate the profile at s -> [top, belt, wf, bottom]
export function profAt(S, s) {
  const p = S.prof;
  if (s <= p[0][0]) return p[0].slice(1);
  for (let i = 1; i < p.length; i++) {
    if (s <= p[i][0]) { const a = p[i - 1], b = p[i], t = (s - a[0]) / (b[0] - a[0]); return [1, 2, 3, 4].map((k) => a[k] + (b[k] - a[k]) * t); }
  }
  return p[p.length - 1].slice(1);
}

// A rectangle of the atlas addressed in metres (y up), drawing into albedo and mask at once.
class Tile {
  constructor(atlas, wM, hM, ppm, ox = 0) {
    this.at = atlas; this.wM = wM; this.hM = hM; this.ppm = ppm; this.ox = ox;
    this.right = false;                     // a right-hand flank: seen with the nose on the right, so its lettering is painted reversed
    this.rect = atlas.alloc(Math.ceil(wM * ppm), Math.ceil(hM * ppm));
  }
  begin() {
    const { a, m } = this.at, r = this.rect;
    for (const [g, k] of [[a, 1], [m, MK]]) {
      g.save(); g.beginPath(); g.rect((r.x - 2) * k, (r.y - 2) * k, (r.w + 4) * k, (r.h + 4) * k); g.clip();
      g.transform(this.ppm * k, 0, 0, -this.ppm * k, (r.x + this.ox * this.ppm) * k, (r.y + r.h) * k);
      g.lineJoin = 'round'; g.lineCap = 'round';
    }
    return this;
  }
  end() { this.at.a.restore(); this.at.m.restore(); }
  uv(x, y) {
    const r = this.rect;
    const px = r.x + Math.min(Math.max((x + this.ox) * this.ppm, 0.6), r.w - 0.6);
    const py = r.y + r.h - Math.min(Math.max(y * this.ppm, 0.6), r.h - 0.6);
    return [px / this.at.W, 1 - py / this.at.H];      // valid once the atlas is finished (cropped to its used height)
  }
  _fill(path, alb, mask) {
    const { a, m } = this.at;
    if (alb) { a.beginPath(); path(a); a.fillStyle = alb; a.fill(); }
    if (mask) { m.beginPath(); path(m); m.fillStyle = mask; m.fill(); }
  }
  r(x, y, w, h, alb, mask) { this._fill((g) => g.rect(x, y, w, h), alb, mask); }
  rr(x, y, w, h, rad, alb, mask) { this._fill((g) => g.roundRect(x, y, w, h, rad), alb, mask); }
  p(pts, alb, mask) { this._fill((g) => { pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath(); }, alb, mask); }
  e(cx, cy, rx, ry, alb, mask) { this._fill((g) => g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2), alb, mask); }
  l(pts, width, alb, mask, closed = false) {
    const { a, m } = this.at;
    for (const [g, st] of [[a, alb], [m, mask]]) {
      if (!st) continue;
      g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
      if (closed) g.closePath();
      g.lineWidth = width; g.strokeStyle = st; g.stroke();
    }
  }
  // vertical (or horizontal) gradient overlay on the albedo only; stops [[t, css], ...] from y (or x) upward
  g(x, y, w, h, stops, horiz = false) {
    const a = this.at.a;
    const gr = horiz ? a.createLinearGradient(x, 0, x + w, 0) : a.createLinearGradient(0, y, 0, y + h);
    for (const [t, c] of stops) gr.addColorStop(t, c);
    a.fillStyle = gr; a.fillRect(x, y, w, h);
  }
  t(str, x, y, size, alb, mask, weight = 'bold', align = 'center') {
    const { a, m } = this.at;
    for (const [g, st] of [[a, alb], [m, mask]]) {
      if (!st) continue;
      g.save(); g.translate(x, y); g.scale(this.right ? -1 : 1, -1);
      g.font = `${weight} ${size}px Arial, Helvetica, sans-serif`; g.textAlign = align; g.textBaseline = 'middle';
      g.fillStyle = st; g.fillText(str, 0, 0); g.restore();
    }
  }
  // lettering on a roof, readable from behind the vehicle (tile y runs from nose to tail)
  roofText(str, x, y, size, css) {
    const a = this.at.a;
    a.save(); a.translate(x, y); a.font = `bold ${size}px Arial, Helvetica, sans-serif`; a.textAlign = 'center'; a.textBaseline = 'middle'; a.fillStyle = css; a.fillText(str, 0, 0); a.restore();
  }
  // draw fn twice, mirrored about x = 0 (tile must have a centred origin)
  sym(fn) {
    fn();
    const { a, m } = this.at; a.save(); m.save(); a.scale(-1, 1); m.scale(-1, 1); fn(); a.restore(); m.restore();
  }
}

class Atlas {
  constructor(W, H) {
    this.W = W; this.H = H;
    [this.c, this.a] = makeCanvas(W, H);
    [this.mc, this.m] = makeCanvas(W * MK, H * MK);
    this.a.fillStyle = '#777'; this.a.fillRect(0, 0, W, H);
    this.m.fillStyle = '#000'; this.m.fillRect(0, 0, W * MK, H * MK);
    this.sx = 4; this.sy = 4; this.rowH = 0;
  }
  alloc(w, h) {
    const pad = 6;
    if (this.sx + w + pad > this.W) { this.sx = 4; this.sy += this.rowH + pad; this.rowH = 0; }
    if (this.sy + h + pad > this.H) throw new Error('vehicle atlas overflow');
    const r = { x: this.sx, y: this.sy, w, h };
    this.sx += w + pad; this.rowH = Math.max(this.rowH, h);
    return r;
  }
  // crop to the rows actually used (keeps texture memory in step with the detail level)
  crop() {
    const used = Math.min(this.H, Math.ceil((this.sy + this.rowH + 6) / 16) * 16);
    if (used >= this.H) return;
    const [c, a] = makeCanvas(this.W, used); a.drawImage(this.c, 0, 0);
    const [mc, m] = makeCanvas(this.W * MK, used * MK); m.drawImage(this.mc, 0, 0);
    this.c = c; this.a = a; this.mc = mc; this.m = m; this.H = used;
  }
}

// ---------------------------------------------------------------- painters
const BODY = '#ffffff';
const PLATES = ['KM◆4071', 'TS◆9258', 'RA◆3360', 'VE◆7714', 'LU◆5082', 'DN◆1936', 'HB◆6405', 'PX◆2847'];

function plate(T, x, y, w, h, txt) {
  T.rr(x - w / 2 - 0.012, y - h / 2 - 0.012, w + 0.024, h + 0.024, 0.012, '#15171a', MATTE);
  T.rr(x - w / 2, y - h / 2, w, h, 0.01, '#d9dccf', M(0.09, 0, 0));
  T.r(x - w / 2, y - h / 2, w * 0.09, h, '#1f8a7a', M(0.06, 0, 0));
  T.t(txt, x + w * 0.04, y - h * 0.02, h * 0.74, '#16181c', null);
}

// see-through glass: you look through the cabin at the bright sky ahead, with head-rest silhouettes
function rearGlass(T, y0, y1, hw0, hw1, o = {}) {
  const pts = [[-hw0, y0], [hw0, y0], [hw1, y1], [-hw1, y1]];
  T.l(pts, 0.05, '#0b0c0e', GLASS, true);
  T.p(pts, '#07090b', GLASS);
  const h = y1 - y0;
  if (!o.solid) {
    const k = 0.78;
    T.p([[-hw0 * k, y0 + h * 0.34], [hw0 * k, y0 + h * 0.34], [hw1 * k * 0.96, y1 - h * 0.14], [-hw1 * k * 0.96, y1 - h * 0.14]], '#7d6c5a', M(0.20, 1, 0));
    T.g(-hw0, y0 + h * 0.3, hw0 * 2, h * 0.6, [[0, 'rgba(7,9,11,0.80)'], [0.55, 'rgba(7,9,11,0.05)'], [1, 'rgba(7,9,11,0.45)']]);
    for (const hx of o.heads || [-0.36, 0.36]) {
      T.rr(hx * hw0 / 0.7 - 0.11, y0 + h * 0.18, 0.22, h * 0.50, 0.05, '#07090b', GLASS);
    }
    // driver + mirror
    T.e(-hw0 * 0.42, y0 + h * 0.60, 0.085, 0.10, '#07090b', GLASS);
    T.r(-0.07, y1 - h * 0.25, 0.14, 0.035, '#07090b', GLASS);
  }
  // sky sheen on the upper glass
  T.g(-hw0, y0, hw0 * 2, h, [[0, 'rgba(120,140,170,0.0)'], [1, 'rgba(120,140,170,0.16)']]);
}

function tailLamps(T, S, r) {
  const [x0, x1, y0, y1] = r.lamp;
  const lens = '#4a0705', hot = '#ff1206', core = '#ff6a3a', amber = '#b4530c', clear = '#b9b9b4';
  T.sym(() => {
    if (r.style === 'wrap') {
      T.p([[x0, y0 + 0.03], [x1, y0], [x1 + 0.02, y1], [x0 + 0.05, y1], [x0, y1 - 0.05]], lens, M(0.10, 0.4, 0));
      T.rr(x0 + 0.05, y0 + 0.085, x1 - x0 - 0.08, y1 - y0 - 0.12, 0.02, hot, EMIT);
      T.rr(x0 + 0.10, y0 + 0.115, x1 - x0 - 0.18, y1 - y0 - 0.18, 0.015, core, EMIT);
      T.rr(x0 + 0.03, y0 + 0.03, (x1 - x0) * 0.42, 0.045, 0.01, amber, M(0, 0.4, 0));
      T.rr(x0 + 0.05 + (x1 - x0) * 0.45, y0 + 0.03, (x1 - x0) * 0.4, 0.045, 0.01, clear, M(0, 0.4, 0));
    } else if (r.style === 'tall') {
      T.rr(x0, y0, x1 - x0, y1 - y0, 0.03, lens, M(0.10, 0.4, 0));
      const h = y1 - y0;
      T.rr(x0 + 0.025, y0 + h * 0.42, x1 - x0 - 0.05, h * 0.50, 0.02, hot, EMIT);
      T.rr(x0 + 0.055, y0 + h * 0.50, x1 - x0 - 0.11, h * 0.34, 0.015, core, EMIT);
      T.rr(x0 + 0.03, y0 + h * 0.22, x1 - x0 - 0.06, h * 0.15, 0.015, amber, M(0, 0.4, 0));
      T.rr(x0 + 0.03, y0 + h * 0.05, x1 - x0 - 0.06, h * 0.13, 0.015, clear, M(0, 0.4, 0));
    } else if (r.style === 'bar') {
      T.p([[x0, y0 + 0.04], [x1, y0], [x1, y1], [x0, y1 - 0.02]], lens, M(0.10, 0.4, 0));
      T.rr(x0 + 0.04, y0 + 0.10, x1 - x0 - 0.07, 0.07, 0.02, hot, EMIT);
      T.rr(x0 + 0.08, y0 + 0.118, x1 - x0 - 0.15, 0.034, 0.012, core, EMIT);
      T.rr(x0 + 0.04, y0 + 0.03, (x1 - x0) * 0.4, 0.045, 0.01, amber, M(0, 0.4, 0));
      T.r(0, y1 - 0.075, x0 + 0.02, 0.03, '#b01208', M(0.55, 0.3, 0));           // light bar across the tailgate
    } else if (r.style === 'wide') {
      T.p([[x0, y0 + 0.02], [x1, y0], [x1 + 0.015, y1], [x0, y1 - 0.02]], lens, M(0.10, 0.4, 0));
      T.rr(x0 + 0.16, y0 + 0.035, x1 - x0 - 0.19, y1 - y0 - 0.07, 0.02, hot, EMIT);
      T.rr(x0 + 0.20, y0 + 0.06, x1 - x0 - 0.27, y1 - y0 - 0.12, 0.012, core, EMIT);
      T.rr(x0 + 0.02, y0 + 0.035, 0.12, y1 - y0 - 0.07, 0.01, clear, M(0, 0.4, 0));
    }
  });
}

function grime(T, x, w, h, top = 0.55) {
  T.g(x, 0, w, h * top, [[0, 'rgba(18,14,10,0.78)'], [0.35, 'rgba(24,19,14,0.34)'], [1, 'rgba(30,24,18,0)']]);
}

function paintCarRear(T, S, idx) {
  const r = S.rear, W = S.W, H = S.H, hw = W / 2;
  T.begin();
  T.r(-hw - 0.1, -0.1, W + 0.2, H + 0.2, BODY, PAINT);
  // form shading: tailgate catches cool sky above, turns under towards the bumper
  T.g(-hw, 0, W, H, [[0, 'rgba(0,0,0,0.42)'], [0.30, 'rgba(0,0,0,0.20)'], [0.52, 'rgba(0,0,0,0.05)'], [0.62, 'rgba(255,255,255,0.0)'], [1, 'rgba(0,0,0,0.10)']]);
  T.g(-hw, 0, W, H, [[0, 'rgba(0,0,0,0.30)'], [0.10, 'rgba(0,0,0,0)'], [0.90, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.30)']], true);
  // bumper: body colour upper, black plastic valance
  T.r(-hw, 0, W, r.bumperTop - 0.24, '#0b0b0c', MATTE);
  T.l([[-hw, r.bumperTop], [hw, r.bumperTop]], 0.014, 'rgba(0,0,0,0.6)', null);
  T.l([[-hw, r.bumperTop - 0.012], [hw, r.bumperTop - 0.012]], 0.008, 'rgba(255,255,255,0.25)', null);
  T.sym(() => {
    T.rr(hw * 0.52, r.bumperTop - 0.19, 0.20, 0.04, 0.01, '#7a0c08', M(0.10, 0.3, 0));     // reflector
  });
  T.e(hw * (idx % 2 ? 0.55 : -0.55), r.bumperTop - 0.30, 0.055, 0.035, '#020202', MATTE);  // exhaust
  // tailgate shut line
  const [wy0, wy1, whw0, whw1] = r.win;
  if (r.tailgate) {
    T.l([[-hw + 0.20, 0.64], [-hw + 0.20, 1.12], [hw - 0.20, 1.12], [hw - 0.20, 0.64], [-hw + 0.20, 0.64]], 0.014, 'rgba(0,0,0,0.6)', null);
    T.rr(-0.13, 0.98, 0.26, 0.05, 0.015, '#0c0c0d', MATTE);                                 // handle
    T.r(-hw, 1.115, W, 0.05, '#0d0d0e', MATTE);                                             // bed rail caps
    T.r(-hw, 1.20, W, 0.6, '#0a0a0b', MATTE);                                               // dark behind/above the bed (cab back)
    T.r(-hw + 0.06, 1.20, W - 0.12, 0.6, BODY, PAINT);
    T.g(-hw, 1.2, W, 0.6, [[0, 'rgba(0,0,0,0.55)'], [1, 'rgba(0,0,0,0.25)']]);
  } else {
    const gx = Math.max(whw0 + 0.09, r.lamp[0] - 0.02);
    T.l([[-gx, r.bumperTop + 0.015], [-gx, wy0 - 0.03], [-whw1 - 0.09, wy1 + 0.03], [whw1 + 0.09, wy1 + 0.03], [gx, wy0 - 0.03], [gx, r.bumperTop + 0.015]], 0.013, 'rgba(0,0,0,0.55)', null);
  }
  rearGlass(T, wy0, wy1, whw0, whw1, { solid: !!r.tailgate && false });
  if (r.split) T.l([[0, r.bumperTop], [0, S.H - 0.2]], 0.02, 'rgba(0,0,0,0.75)', MATTE);
  if (r.wiper) T.l([[0.02, wy0 + 0.02], [-whw0 * 0.62, wy0 + 0.07]], 0.016, '#050505', MATTE);
  T.rr(-0.17, wy1 - 0.045, 0.34, 0.024, 0.008, '#c0150a', M(0.75, 0.3, 0));                 // high-mount stop lamp
  tailLamps(T, S, r);
  // plate, with a recess / chrome garnish
  const py = r.plateY;
  T.rr(-0.34, py - 0.11, 0.68, 0.22, 0.03, 'rgba(0,0,0,0.30)', null);
  if (r.garnish || S.taxi) T.rr(-0.40, py + 0.10, 0.80, 0.035, 0.012, '#aeb2b6', CHROME);
  plate(T, 0, py, 0.46, 0.125, PLATES[idx % PLATES.length]);
  if (S.taxi) { T.r(-hw, 0.60, W, 0.06, '#1a7a54', MATTE); }
  grime(T, -hw, W, H, 0.5);
  T.end();
}

function greenhouse(S) {
  // outline of the side glass area following the roof profile
  const [s0, s1] = S.glass, up = [], lo = [];
  for (const st of S.prof) if (st[0] > s0 - 1e-3 && st[0] < s1 + 1e-3) { up.push([st[0], st[1] - 0.035]); lo.push([st[0], st[2] + 0.015]); }
  return lo.concat(up.reverse());
}

function wheelArches(T, S) {
  for (const ax of S.axles) {
    if (S.cladding) T.e(ax, S.wheelR, S.wheelR + 0.15, S.wheelR + 0.15, '#0d0d0e', MATTE);
    T.e(ax, S.wheelR, S.wheelR + 0.075, S.wheelR + 0.085, '#030303', MATTE);
  }
}

function paintCarSide(T, S) {
  const L = S.L, H = S.H;
  const belt = (s) => profAt(S, s)[1];
  T.begin();
  T.r(-0.1, -0.1, L + 0.2, H + 0.2, BODY, PAINT);
  // side form: sky-lit shoulder, darker turn-under
  const b0 = belt(L * 0.5);
  T.g(0, 0, L, H, [[0, 'rgba(0,0,0,0.50)'], [(b0 * 0.45) / H, 'rgba(0,0,0,0.26)'], [(b0 * 0.80) / H, 'rgba(0,0,0,0.08)'], [b0 / H, 'rgba(255,255,255,0)'], [1, 'rgba(0,0,0,0.06)']]);
  T.l([[0.25, b0 * 0.80], [L - 0.2, b0 * 0.84]], 0.018, 'rgba(255,255,255,0.20)', null);     // character line
  T.l([[0.25, b0 * 0.775], [L - 0.2, b0 * 0.815]], 0.022, 'rgba(0,0,0,0.20)', null);
  // glass area, then roof rail + pillars stroked back in body colour
  const gh = greenhouse(S);
  T.p(gh, '#06080a', GLASS);
  T.g(S.glass[0], b0, S.glass[1] - S.glass[0], H - b0, [[0, 'rgba(110,130,160,0)'], [1, 'rgba(110,130,160,0.22)']]);
  // faint cabin: seats seen against the far windows
  T.at.a.save(); T.at.a.beginPath(); gh.forEach((q, i) => (i ? T.at.a.lineTo(q[0], q[1]) : T.at.a.moveTo(q[0], q[1]))); T.at.a.clip();
  for (const ps of S.pillars) T.rr(ps - 0.62, b0 - 0.1, 0.34, 0.36, 0.08, 'rgba(60,58,54,0.55)', null);
  T.at.a.restore();
  T.l(gh, S.kind === 'van' ? 0.10 : 0.085, BODY, PAINT, true);
  T.l(gh, 0.02, 'rgba(0,0,0,0.5)', null, true);
  for (const ps of S.pillars) { const pr = profAt(S, ps); T.l([[ps, pr[1]], [ps, pr[0] - 0.05]], 0.07, '#08090a', M(0, 0.6, 0)); }
  // doors
  for (const d of S.doors) { const pr = profAt(S, d); T.l([[d, pr[3] + 0.10], [d, pr[1]]], 0.013, 'rgba(0,0,0,0.55)', null); }
  for (let i = 1; i < S.doors.length; i++) T.rr(S.doors[i] - 0.22, belt(S.doors[i]) - 0.13, 0.15, 0.035, 0.012, 'rgba(10,10,12,0.75)', M(0, 0.5, 0.3));
  if (S.doors.length) T.rr(S.doors[S.doors.length - 1] + 0.75, belt(L * 0.8) - 0.13, 0.15, 0.035, 0.012, 'rgba(10,10,12,0.75)', M(0, 0.5, 0.3));
  // sill, bumpers, arches
  const und = profAt(S, L * 0.5)[3];
  T.r(0, 0, L, und + 0.07, '#0a0a0b', MATTE);
  if (S.cladding) T.r(0, 0, L, und + 0.16, '#0d0d0e', MATTE);
  wheelArches(T, S);
  // lamps wrapping round the corners
  const [ly, lh] = [S.tail[1] - 0.10, 0.2];
  T.p([[L - 0.26, ly + 0.02], [L, ly - 0.02], [L, ly + lh], [L - 0.20, ly + lh]], '#5a0806', M(0.35, 0.4, 0));
  T.rr(L - 0.16, ly + 0.03, 0.14, lh - 0.07, 0.02, '#ff1206', EMIT);
  T.p([[0, ly - 0.08], [0.42, ly + 0.02], [0.36, ly + 0.14], [0, ly + 0.10]], '#aeb4b8', M(0, 0.8, 0));
  T.e(S.glass[0] + 0.1, belt(S.glass[0]) + 0.10, 0.11, 0.07, '#0b0b0c', M(0, 0.6, 0));        // door mirror
  T.rr(S.axles[0] + S.wheelR + 0.16, b0 * 0.80 + 0.035, 0.10, 0.034, 0.012, '#b4530c', M(0, 0.4, 0));   // amber side repeater on the front wing
  T.rr(L - 0.115, ly - 0.035, 0.10, 0.05, 0.012, '#b4530c', M(0, 0.4, 0));                     // rear indicator wrapping the corner
  if (S.taxi) { T.r(0.3, b0 * 0.52, L - 0.6, 0.10, '#1a7a54', MATTE); T.t('TAXI', L * 0.52, b0 * 0.70, 0.17, '#14161a', null); }
  if (S.bed) { T.l([[S.bed[0], b0 + 0.0], [S.bed[1], b0 + 0.0]], 0.05, '#0d0d0e', MATTE); T.l([[S.bed[0] - 0.02, und + 0.1], [S.bed[0] - 0.02, b0]], 0.016, 'rgba(0,0,0,0.6)', null); }
  grime(T, 0, L, H, 0.42);
  T.end();
}

// Dirt that lies on every roof: rain-washed streaks along the length, dust blotches and leaf specks. `n` marks per square metre.
function roofDirt(T, hw, y0, y1, seed, n = 5, dark = 0.10) {
  const rng = new RNG(seed), a = T.at.a, area = (y1 - y0) * hw * 2;
  for (let i = 0; i < area * n; i++) {
    const x = rng.range(-hw, hw), y = rng.range(y0, y1), l = rng.range(0.12, 0.7), w = rng.range(0.02, 0.09);
    const gr = a.createLinearGradient(0, y, 0, y + l), c = rng.chance(0.6) ? '34,28,20' : '215,205,185';
    gr.addColorStop(0, `rgba(${c},0)`); gr.addColorStop(0.35, `rgba(${c},${rng.range(0.4, 1) * dark})`); gr.addColorStop(1, `rgba(${c},0)`);
    a.fillStyle = gr; a.fillRect(x, y, w, Math.min(l, y1 - y));
  }
  for (let i = 0; i < area * n * 1.6; i++) { a.fillStyle = `rgba(30,24,16,${rng.range(0.05, 0.3)})`; a.beginPath(); a.ellipse(rng.range(-hw, hw), rng.range(y0, y1), rng.range(0.006, 0.02), rng.range(0.006, 0.026), rng.range(0, 3), 0, 7); a.fill(); }
}
// a pressed line: shadow on one side, light on the other
function crease(T, pts, w = 0.014, k = 1) {
  T.l(pts, w, `rgba(0,0,0,${0.42 * k})`, null);
  T.l(pts.map(([x, y]) => [x + w * 0.9, y + w * 0.9]), w * 0.8, `rgba(255,255,255,${0.26 * k})`, null);
}
function carRoof(T, S) {
  const hw = S.W / 2, st = S.prof.filter((p) => p[1] - p[2] > 0.3), rf = st[0][0], rr = st[st.length - 1][0], ro = hw - 0.24, seed = Math.round(S.L * 1000);
  // roof skin: gutters along both sides, stiffening swages, a highlight on the rounded shoulders
  T.sym(() => { crease(T, [[ro, rf + 0.03], [ro, rr - 0.02]], 0.018); T.l([[ro + 0.045, rf], [ro + 0.045, rr]], 0.022, 'rgba(255,255,255,0.20)', null); });
  if (S.kind !== 'van') for (const x of [-0.36, -0.12, 0.12, 0.36]) crease(T, [[x, rf + 0.28], [x, rr - 0.22]], 0.016, 0.75);
  if (seed % 3 === 0) {                                                            // tilt-and-slide roof on some
    T.rr(-0.36, rf + 0.16, 0.72, 0.50, 0.05, 'rgba(0,0,0,0.55)', null); T.rr(-0.34, rf + 0.18, 0.68, 0.46, 0.04, '#0a0d11', GLASS);
  }
  T.l([[-ro, rf + 0.01], [ro, rf + 0.01]], 0.016, 'rgba(0,0,0,0.5)', null); T.l([[-ro, rr], [ro, rr]], 0.018, 'rgba(0,0,0,0.5)', null);
  // bonnet: shut lines, two swages, washer jets, wipers resting on the screen base
  const g0 = S.glass[0];
  crease(T, [[-hw + 0.16, 0.30], [-hw + 0.13, g0 - 0.10]], 0.012); crease(T, [[hw - 0.16, 0.30], [hw - 0.13, g0 - 0.10]], 0.012);
  crease(T, [[-0.34, 0.34], [-0.44, g0 - 0.12]], 0.02, 0.7); crease(T, [[0.34, 0.34], [0.44, g0 - 0.12]], 0.02, 0.7);
  roofDirt(T, hw - 0.12, 0.2, S.L - 0.15, seed);
}

function paintCarTop(T, S) {
  const W = S.W, L = S.L, hw = W / 2;
  T.begin();
  T.r(-hw - 0.1, -0.1, W + 0.2, L + 0.2, BODY, PAINT);
  T.g(-hw, 0, W, L, [[0, 'rgba(0,0,0,0.22)'], [0.14, 'rgba(0,0,0,0)'], [0.86, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.22)']], true);
  carRoof(T, S);
  const [g0, g1] = S.glass;
  const st = S.prof.filter((p) => p[1] - p[2] > 0.3);
  const rf = st[0][0], rr = st[st.length - 1][0];
  if (S.kind !== 'truck') {
    T.p([[-hw + 0.10, g0 + 0.04], [hw - 0.10, g0 + 0.04], [hw - 0.20, rf - 0.02], [-hw + 0.20, rf - 0.02]], '#07090b', GLASS);   // windscreen
    T.p([[-hw + 0.20, rr + 0.03], [hw - 0.20, rr + 0.03], [hw - 0.12, g1 - 0.03], [-hw + 0.12, g1 - 0.03]], '#07090b', GLASS);   // rear glass
    T.l([[-hw + 0.3, 0.2], [-hw + 0.24, g0 - 0.05]], 0.012, 'rgba(0,0,0,0.4)', null);
    T.l([[hw - 0.3, 0.2], [hw - 0.24, g0 - 0.05]], 0.012, 'rgba(0,0,0,0.4)', null);
  }
  if (S.rails) T.sym(() => T.rr(hw - 0.24, rf + 0.15, 0.04, rr - rf - 0.3, 0.02, '#101112', MATTE));
  if (S.bed) {
    T.r(-hw + 0.02, S.bed[0], W - 0.04, S.bed[1] - S.bed[0], '#0d0d0e', MATTE);
    T.r(-hw + 0.12, S.bed[0] + 0.08, W - 0.24, S.bed[1] - S.bed[0] - 0.14, '#1b1c1e', MATTE);
    T.rr(-hw + 0.2, S.bed[0] + 0.25, W - 0.4, 1.0, 0.1, '#2c4a66', MATTE);                    // tarp-covered load
  }
  if (S.kind === 'van') for (let s = 2.0; s < 5; s += 0.5) T.l([[-hw + 0.25, s], [hw - 0.25, s]], 0.02, 'rgba(0,0,0,0.12)', null);
  T.end();
}

function paintTruckRear(T, S, idx) {
  const W = S.W, hw = W / 2, [, , by0, by1] = S.box;
  T.begin();
  T.r(-hw - 0.1, -0.1, W + 0.2, S.H + 0.2, '#101012', MATTE);
  // roller door in a frame
  T.r(-hw, by0, W, by1 - by0, '#b9bcbd', MATTE);
  T.r(-hw + 0.07, by0 + 0.07, W - 0.14, by1 - by0 - 0.16, '#cfd1d0', MATTE);
  for (let y = by0 + 0.12; y < by1 - 0.12; y += 0.105) T.l([[-hw + 0.08, y], [hw - 0.08, y]], 0.014, 'rgba(0,0,0,0.30)', null);
  T.g(-hw, by0, W, by1 - by0, [[0, 'rgba(40,32,24,0.55)'], [0.25, 'rgba(40,32,24,0.12)'], [0.8, 'rgba(0,0,0,0.0)'], [1, 'rgba(0,0,0,0.25)']]);
  T.g(-hw, by0, W, by1 - by0, [[0, 'rgba(0,0,0,0.35)'], [0.07, 'rgba(0,0,0,0)'], [0.93, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.35)']], true);
  T.rr(-0.08, by0 + 0.10, 0.16, 0.20, 0.02, '#2a2b2d', MATTE);     // latch
  T.l([[-hw + 0.15, by0 + 0.5], [-hw + 0.15, by1 - 0.4]], 0.03, '#77797a', CHROME);   // lock rods
  T.l([[hw - 0.15, by0 + 0.5], [hw - 0.15, by1 - 0.4]], 0.03, '#77797a', CHROME);
  // marker lamps top corners
  T.sym(() => T.rr(hw - 0.22, by1 - 0.065, 0.14, 0.04, 0.01, '#ff1206', M(0.8, 0, 0)));
  // reflective chevron tape along the sill
  for (let i = 0; i < 16; i++) T.p([[-hw + i * 0.14, by0 + 0.0], [-hw + i * 0.14 + 0.07, by0 + 0.0], [-hw + i * 0.14 + 0.13, by0 + 0.07], [-hw + i * 0.14 + 0.06, by0 + 0.07]], i % 2 ? '#d8d8d2' : '#c41a10', M(0.12, 0, 0));
  // chassis tail: underride bar, lamps, plate, mud flaps
  T.r(-hw + 0.02, 0.56, W - 0.04, 0.10, '#1d1e20', MATTE);
  T.sym(() => {
    T.rr(hw - 0.50, 0.66, 0.38, 0.13, 0.02, '#4a0705', M(0.2, 0.3, 0));
    T.rr(hw - 0.36, 0.68, 0.22, 0.09, 0.02, '#ff1206', EMIT);
    T.rr(hw - 0.48, 0.68, 0.10, 0.09, 0.02, '#b4530c', M(0, 0.4, 0));
    T.r(hw - 0.40, 0.16, 0.34, 0.40, '#070708', MATTE);             // mud flap
  });
  plate(T, -0.25, 0.75, 0.44, 0.12, PLATES[idx % PLATES.length]);
  grime(T, -hw, W, S.H, 0.3);
  T.end();
}

function paintTruckSide(T, S) {
  const L = S.L, H = S.H, [bs0, bs1, by0, by1] = S.box;
  T.begin();
  T.r(-0.1, -0.1, L + 0.2, H + 0.2, '#0c0c0d', MATTE);
  // cab (painted) and box (livery)
  T.p([[0, 0.5], [0, 1.0], [0.06, 1.36], [0.32, 2.10], [0.62, 2.22], [1.74, 2.2], [1.74, 0.5]], BODY, PAINT);
  T.g(0, 0.4, 1.74, 1.9, [[0, 'rgba(0,0,0,0.45)'], [0.5, 'rgba(0,0,0,0.1)'], [1, 'rgba(0,0,0,0)']]);
  T.p([[0.16, 1.38], [0.40, 2.04], [1.2, 2.06], [1.2, 1.38]], '#06080a', GLASS);
  T.l([[0.5, 0.62], [0.5, 1.36], [0.5, 2.05]], 0.014, 'rgba(0,0,0,0.6)', null);
  T.l([[1.45, 0.62], [1.45, 2.1]], 0.014, 'rgba(0,0,0,0.6)', null);
  T.rr(1.26, 1.22, 0.14, 0.035, 0.01, '#0b0b0c', MATTE);
  T.p([[0, 0.86], [0.2, 0.9], [0.2, 1.04], [0, 1.0]], '#aeb4b8', M(0, 0.8, 0));
  T.r(bs0, by0, bs1 - bs0, by1 - by0, '#c9cbca', MATTE);
  T.g(bs0, by0, bs1 - bs0, by1 - by0, [[0, 'rgba(40,32,24,0.5)'], [0.3, 'rgba(40,32,24,0.1)'], [1, 'rgba(0,0,0,0.1)']]);
  for (let s = bs0 + 0.6; s < bs1; s += 0.62) T.l([[s, by0 + 0.03], [s, by1 - 0.03]], 0.012, 'rgba(0,0,0,0.22)', null);
  T.r(bs0, by0 + 0.75, bs1 - bs0, 0.42, '#1f6f8f', MATTE);
  T.t('SUMBRA FREIGHT', (bs0 + bs1) / 2, by0 + 0.95, 0.27, '#eef0ee', null);
  T.r(bs0, by0, bs1 - bs0, 0.06, '#c41a10', M(0.08, 0, 0));
  T.r(L - 0.05, by1 - 0.07, 0.05, 0.05, '#ff1206', M(0.8, 0, 0));
  T.r(1.7, 0.5, L - 1.75, 0.48, '#151517', MATTE);                  // chassis rails, tank
  T.rr(2.4, 0.42, 0.9, 0.42, 0.08, '#2a2c2e', M(0, 0.3, 0));
  for (const ax of S.axles) T.e(ax, S.wheelR, S.wheelR + 0.09, S.wheelR + 0.10, '#030303', MATTE);
  T.r(S.axles[1] + S.wheelR + 0.12, 0.16, 0.06, 0.5, '#070708', MATTE);
  grime(T, 0, L, H, 0.3);
  T.end();
}

function paintBusRear(T, S, idx) {
  const W = S.W, hw = W / 2, H = S.H;
  T.begin();
  T.r(-hw - 0.1, -0.1, W + 0.2, H + 0.2, BODY, PAINT);
  T.g(-hw, 0, W, H, [[0, 'rgba(0,0,0,0.40)'], [0.3, 'rgba(0,0,0,0.12)'], [1, 'rgba(0,0,0,0.05)']]);
  T.g(-hw, 0, W, H, [[0, 'rgba(0,0,0,0.30)'], [0.07, 'rgba(0,0,0,0)'], [0.93, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.30)']], true);
  // livery band
  T.r(-hw, 1.02, W, 0.30, '#e2681c', MATTE); T.r(-hw, 0.97, W, 0.05, '#17324a', MATTE);
  // big rear window with route display above
  rearGlass(T, 1.62, 2.52, 1.02, 1.0, { heads: [-0.62, -0.2, 0.2, 0.62] });
  T.rr(-0.86, 2.60, 1.72, 0.26, 0.03, '#050505', GLASS);
  T.t('27  SUTRA BAY', 0, 2.725, 0.19, '#ffa21c', M(0.9, 0, 0));
  // engine hatch + grille
  T.rr(-0.95, 0.52, 1.9, 0.42, 0.03, 'rgba(0,0,0,0.16)', null);
  T.l([[-0.95, 0.52], [-0.95, 0.94], [0.95, 0.94], [0.95, 0.52], [-0.95, 0.52]], 0.014, 'rgba(0,0,0,0.55)', null);
  for (let y = 0.58; y < 0.9; y += 0.05) T.l([[-0.55, y], [0.55, y]], 0.02, '#0a0a0b', MATTE);
  // advert panel (invented brand)
  T.r(-0.80, 1.36, 1.60, 0.22, '#f2e9d0', M(0.05, 0, 0));
  T.t('ZUVI', -0.42, 1.47, 0.17, '#c3261a', null); T.t('noodle bar', 0.28, 1.465, 0.105, '#2a2a2a', null, 'normal');
  // lamp stacks
  T.sym(() => {
    T.rr(1.0, 0.72, 0.19, 0.66, 0.03, '#4a0705', M(0.10, 0.4, 0));
    T.rr(1.02, 1.06, 0.15, 0.28, 0.03, '#ff1206', EMIT);
    T.e(1.095, 0.94, 0.06, 0.06, '#b4530c', M(0, 0.4, 0));
    T.e(1.095, 0.81, 0.06, 0.06, '#b9b9b4', M(0, 0.4, 0));
    T.rr(1.02, 2.80, 0.16, 0.045, 0.01, '#ff1206', M(0.8, 0, 0));
  });
  T.r(-hw, 0, W, 0.50, '#0c0c0d', MATTE);
  T.sym(() => T.rr(0.55, 0.36, 0.3, 0.05, 0.01, '#7a0c08', M(0.1, 0.3, 0)));
  plate(T, 0, 0.40, 0.46, 0.125, PLATES[idx % PLATES.length]);
  T.e(-0.85, 0.3, 0.06, 0.05, '#020202', MATTE);
  grime(T, -hw, W, H, 0.3);
  T.end();
}

function paintBusSide(T, S) {
  const L = S.L, H = S.H;
  T.begin();
  T.r(-0.1, -0.1, L + 0.2, H + 0.2, BODY, PAINT);
  T.g(0, 0, L, H, [[0, 'rgba(0,0,0,0.45)'], [0.25, 'rgba(0,0,0,0.14)'], [0.5, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.08)']]);
  T.r(0, 1.02, L, 0.30, '#e2681c', MATTE); T.r(0, 0.97, L, 0.05, '#17324a', MATTE);
  T.p([[6.0, 1.02], [9.5, 1.02], [10.6, 1.32], [7.1, 1.32]], '#17324a', MATTE);
  // window band: lit interior (buses run their cabin lights at dusk)
  T.rr(0.25, 1.48, L - 0.5, 1.12, 0.08, '#06080a', GLASS);
  T.r(0.3, 1.9, L - 0.6, 0.66, '#5d5a4c', M(0.16, 0.8, 0));
  T.g(0.3, 1.5, L - 0.6, 1.08, [[0, 'rgba(6,8,10,0.9)'], [0.45, 'rgba(6,8,10,0.25)'], [1, 'rgba(6,8,10,0.1)']]);
  for (let s = 1.0; s < L - 0.6; s += 0.78) T.rr(s, 1.56, 0.34, 0.52, 0.08, '#090a0c', GLASS);   // seated passengers / seat backs
  for (let s = 1.6; s < L - 0.3; s += 1.45) T.l([[s, 1.5], [s, 2.6]], 0.06, '#08090a', M(0, 0.6, 0));
  T.r(0.3, 2.66, 2.4, 0.22, '#050505', GLASS); T.t('27 SUTRA BAY', 1.5, 2.77, 0.16, '#ffa21c', M(0.9, 0, 0));
  // doors
  if (!T.right) for (const d of [1.0, 6.2]) { T.rr(d, 0.42, 1.2, 2.2, 0.04, '#07090b', GLASS); T.l([[d + 0.6, 0.44], [d + 0.6, 2.6]], 0.03, '#1a1b1d', MATTE); T.r(d + 0.05, 1.5, 1.1, 1.05, '#55523f', M(0.14, 0.8, 0)); }
  T.r(0, 0, L, 0.44, '#0c0c0d', MATTE);
  for (const ax of S.axles) T.e(ax, S.wheelR, S.wheelR + 0.09, S.wheelR + 0.11, '#030303', MATTE);
  T.rr(L - 0.12, 1.06, 0.12, 0.28, 0.02, '#ff1206', EMIT);
  T.rr(L - 0.12, 0.88, 0.12, 0.12, 0.02, '#b4530c', M(0, 0.4, 0));
  T.rr(2.2, 0.60, 0.16, 0.06, 0.02, '#b4530c', M(0, 0.4, 0));
  T.rr(9.9, 0.5, 1.6, 0.42, 0.02, 'rgba(0,0,0,0.25)', null);
  for (let y = 0.56; y < 0.9; y += 0.06) T.l([[10.0, y], [11.4, y]], 0.02, '#0a0a0b', MATTE);
  T.t('LUMAYA CITY TRANSIT', 4.2, 1.17, 0.17, '#fff6e8', null);
  grime(T, 0, L, H, 0.3);
  T.end();
}

function paintBoxTop(T, S, col) {
  const W = S.W, L = S.L, hw = W / 2;
  T.begin();
  T.r(-hw - 0.1, -0.1, W + 0.2, L + 0.2, col, S.kind === 'bus' ? PAINT : MATTE);
  T.g(-hw, 0, W, L, [[0, 'rgba(0,0,0,0.25)'], [0.1, 'rgba(0,0,0,0)'], [0.9, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.25)']], true);
  if (S.kind === 'bus') {
    // ribbed skin panels, gutters, two escape hatches, aerial, fleet number for the depot cameras
    for (let s = 0.55; s < L - 0.3; s += 1.2) crease(T, [[-hw + 0.10, s], [hw - 0.10, s]], 0.022);
    for (const x of [-0.72, -0.24, 0.24, 0.72]) crease(T, [[x, 0.4], [x, L - 0.4]], 0.018, 0.55);
    T.sym(() => { crease(T, [[hw - 0.17, 0.2], [hw - 0.17, L - 0.2]], 0.03); T.l([[hw - 0.07, 0.1], [hw - 0.07, L - 0.1]], 0.05, 'rgba(255,255,255,0.30)', null); });
    for (const s of [1.2, 8.9]) {
      T.rr(-0.52, s - 0.02, 1.04, 0.78, 0.06, 'rgba(0,0,0,0.45)', null); T.rr(-0.48, s + 0.02, 0.96, 0.70, 0.05, '#8d9192', MATTE);
      T.rr(-0.40, s + 0.10, 0.80, 0.54, 0.04, '#6c7072', MATTE); crease(T, [[-0.40, s + 0.37], [0.40, s + 0.37]], 0.018);
    }
    roofDirt(T, hw - 0.05, 0.1, L - 0.1, 4711, 4, 0.16);
    T.roofText('214', 0, 10.62, 0.72, 'rgba(23,50,74,0.85)');
  }
  if (S.kind === 'truck') {
    // box roof: riveted edge capping, cross ribs, patched panel, drain stains, a ventilator
    const [bs0, bs1] = S.box;
    for (let s = bs0 + 0.42; s < bs1 - 0.2; s += 0.44) crease(T, [[-hw + 0.09, s], [hw - 0.09, s]], 0.026);
    for (const x of [-0.37, 0.37]) crease(T, [[x, bs0 + 0.06], [x, bs1 - 0.06]], 0.014, 0.7);
    T.l([[-hw + 0.045, bs0 + 0.04], [hw - 0.045, bs0 + 0.04], [hw - 0.045, bs1 - 0.045], [-hw + 0.045, bs1 - 0.045]], 0.085, '#8f9596', CHROME, true);
    T.l([[-hw + 0.095, bs0 + 0.09], [hw - 0.095, bs0 + 0.09], [hw - 0.095, bs1 - 0.095], [-hw + 0.095, bs1 - 0.095]], 0.012, 'rgba(0,0,0,0.55)', null, true);
    for (let s = bs0 + 0.12; s < bs1; s += 0.16) for (const x of [-hw + 0.045, hw - 0.045]) T.e(x, s, 0.011, 0.011, 'rgba(20,20,20,0.7)', null);
    for (let x = -hw + 0.12; x < hw; x += 0.16) T.e(x, bs1 - 0.045, 0.011, 0.011, 'rgba(20,20,20,0.7)', null);
    T.r(0.28, 3.05, 0.62, 0.80, 'rgba(120,128,132,0.65)', null); T.l([[0.28, 3.05], [0.90, 3.05], [0.90, 3.85], [0.28, 3.85]], 0.012, 'rgba(0,0,0,0.5)', null, true);
    T.rr(-0.72, 4.55, 0.40, 0.40, 0.04, 'rgba(0,0,0,0.5)', null); T.rr(-0.70, 4.53, 0.36, 0.36, 0.04, '#d6d8d6', MATTE); T.rr(-0.64, 4.59, 0.24, 0.24, 0.03, '#9da2a3', MATTE);
    roofDirt(T, hw - 0.06, bs0 + 0.1, bs1 - 0.1, 977, 7, 0.22);
    T.r(-hw, 0, W, 1.8, BODY, PAINT); T.p([[-hw + 0.15, 0.1], [hw - 0.15, 0.1], [hw - 0.2, 0.5], [-hw + 0.2, 0.5]], '#07090b', GLASS); }
  T.end();
}

function paintWheel(T, style) {
  T.r(-0.6, -0.6, 1.2, 1.2, '#050505', MATTE);
  T.e(0, 0, 0.5, 0.5, '#0b0b0c', MATTE);
  T.e(0, 0, 0.46, 0.46, '#111112', MATTE);
  if (style === 0) {
    T.e(0, 0, 0.335, 0.335, '#8f9498', CHROME);
    T.e(0, 0, 0.29, 0.29, '#0a0a0b', MATTE);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.3; T.l([[Math.cos(a) * 0.07, Math.sin(a) * 0.07], [Math.cos(a) * 0.31, Math.sin(a) * 0.31]], 0.085, '#8f9498', CHROME); }
    T.e(0, 0, 0.085, 0.085, '#6d7175', CHROME);
  } else {
    T.e(0, 0, 0.30, 0.30, '#3d3f41', MATTE); T.e(0, 0, 0.22, 0.22, '#2a2b2d', MATTE);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; T.e(Math.cos(a) * 0.15, Math.sin(a) * 0.15, 0.022, 0.022, '#9a9c9e', MATTE); }
    T.e(0, 0, 0.09, 0.09, '#57595b', MATTE);
  }
  T.end();
}

// Back of a riding jacket, x across the shoulders, y up from the hem: seams, darker side panels and soft
// creases. White cloth so the per-rider tint colours it; the outer margins double as wrinkled sleeves.
function paintJacket(T) {
  const CLOTH = M(0, 0, 1), sh = (a) => `rgba(0,0,0,${a})`;
  T.r(-1, -1, 3, 3, '#ffffff', CLOTH);
  T.g(-0.38, 0, 0.76, 0.58, [[0, sh(0.30)], [0.35, sh(0.08)], [1, sh(0)]]);
  for (const s of [-1, 1]) {
    T.p([[s * 0.165, 0], [s * 0.27, 0], [s * 0.27, 0.36], [s * 0.20, 0.33]], sh(0.20), null);
    T.l([[s * 0.165, 0.0], [s * 0.20, 0.33], [s * 0.235, 0.41]], 0.005, sh(0.45), null);
    for (let k = 0; k < 7; k++) {                                   // sleeve creases
      const y = 0.16 + k * 0.045 + 0.012 * Math.sin(k * 5.1 + s);
      T.l([[s * 0.275, y], [s * 0.32, y + 0.02], [s * 0.375, y - 0.012]], 0.012, sh(0.16), null);
      T.l([[s * 0.275, y + 0.017], [s * 0.32, y + 0.037], [s * 0.375, y + 0.005]], 0.006, 'rgba(255,255,255,0.10)', null);
    }
  }
  // shoulder yoke and centre seams, hem band
  T.l([[-0.24, 0.405], [-0.12, 0.425], [0, 0.43], [0.12, 0.425], [0.24, 0.405]], 0.006, sh(0.5), null);
  T.l([[-0.24, 0.396], [-0.12, 0.416], [0, 0.421], [0.12, 0.416], [0.24, 0.396]], 0.004, 'rgba(255,255,255,0.14)', null);
  T.l([[0, 0.02], [0, 0.42]], 0.004, sh(0.35), null);
  T.r(-0.38, 0, 0.76, 0.035, sh(0.28), null);
  // soft creases where the jacket bunches at the waist and under the arms
  for (let k = 0; k < 16; k++) {
    const x = -0.24 + 0.48 * ((k * 0.618) % 1), y = 0.04 + 0.30 * ((k * 0.381) % 1), d = 0.03 + 0.05 * ((k * 0.277) % 1);
    T.l([[x - d, y + d * 0.5], [x, y], [x + d, y + d * 0.35]], 0.014, sh(0.10), null);
    T.l([[x - d, y + d * 0.5 - 0.012], [x, y - 0.012], [x + d, y + d * 0.35 - 0.012]], 0.006, 'rgba(255,255,255,0.07)', null);
  }
}

// detail 1 = the look-test atlas (1536 x 1024). Higher detail paints the rear and side views at more pixels
// per metre for the close-up level of detail; the atlas then grows to 2048 wide and is cropped to what it uses.
export function buildVehicleAtlas({ detail = 1 } = {}) {
  const kRear = detail, kSide = 1 + (detail - 1) * 0.6;
  const at = new Atlas(detail > 1.001 ? 2048 : 1536, 2048);
  const tiles = {};
  TYPE_NAMES.forEach((name, i) => {
    const S = SPECS[name];
    const rear = new Tile(at, S.W, S.H, S.ppmRear * kRear, S.W / 2);
    tiles[name] = { rear };
    if (S.kind === 'truck') paintTruckRear(rear, S, i); else if (S.kind === 'bus') paintBusRear(rear, S, i); else paintCarRear(rear, S, i);
  });
  TYPE_NAMES.forEach((name) => {
    const S = SPECS[name];
    const side = new Tile(at, S.L, S.H, S.ppmSide * kSide, 0);
    tiles[name].side = side;
    if (S.kind === 'truck') paintTruckSide(side, S); else if (S.kind === 'bus') paintBusSide(side, S); else paintCarSide(side, S);
    // lettered flanks get a right-hand twin, so the words read the right way round from both sides
    if (S.taxi || S.kind === 'truck' || S.kind === 'bus') {
      const r = new Tile(at, S.L, S.H, S.ppmSide * kSide, 0);
      r.right = true; tiles[name].sideR = r;
      if (S.kind === 'truck') paintTruckSide(r, S); else if (S.kind === 'bus') paintBusSide(r, S); else paintCarSide(r, S);
    }
  });
  TYPE_NAMES.forEach((name) => {
    const S = SPECS[name];
    const top = new Tile(at, S.W, S.L, (S.kind === 'bus' ? 48 : 60) * (detail > 1.001 ? 1 : 0.6), S.W / 2);
    tiles[name].top = top;
    if (S.kind === 'truck') paintBoxTop(top, S, '#b9bcbd'); else if (S.kind === 'bus') paintBoxTop(top, S, BODY); else paintCarTop(top, S);
  });
  // wheels + flat swatches for vertex-coloured parts (rider, scooter, mirrors...)
  const wheels = [0, 1].map((st) => { const t = new Tile(at, 1, 1, 56 * kRear, 0.5); const b = t.begin(); t.at.a.translate(0, 0.5); t.at.m.translate(0, 0.5); paintWheel(b, st); return t; });
  const swT = {};
  for (const [k, alb, mask] of [['plain', '#fff', MATTE], ['paint', '#fff', M(0, 0.45, 1)], ['emit', '#fff', EMIT], ['gloss', '#fff', M(0, 0.6, 0)], ['glass', '#fff', GLASS], ['dark', '#060606', MATTE], ['paintGloss', '#fff', M(0, 0.45, 1)], ['cloth', '#fff', M(0, 0, 1)], ['lens', '#fff', M(0, 0.4, 0)]]) {
    const t = new Tile(at, 1, 1, 10, 0); t.begin(); t.r(-1, -1, 3, 3, alb, mask); t.end();
    swT[k] = t;
  }
  const plateT = new Tile(at, 0.5, 0.2, 110 * kRear, 0.25); plateT.begin(); plateT.r(-1, -1, 3, 3, '#15171a', MATTE); plate(plateT, 0, 0.1, 0.46, 0.125, 'QF◆8213'); plateT.end();
  const taxiT = new Tile(at, 0.44, 0.15, 150, 0.22); taxiT.begin(); taxiT.r(-1, -1, 3, 3, '#f4e9c4', M(0.55, 0, 0)); taxiT.r(-0.22, 0, 0.44, 0.03, '#1a1b1d', MATTE); taxiT.t('TAXI', 0, 0.09, 0.10, '#1c1d20', M(0.05, 0, 0)); taxiT.end();
  const jacketT = new Tile(at, 0.76, 0.58, 190, 0.38); jacketT.begin(); paintJacket(jacketT); jacketT.end();
  at.crop();
  // flat swatches: [u, v, u, v] (uv rects of zero size); 'lens' is an unlit lamp lens (amber parts blink through it)
  const sw = {};
  for (const k in swT) { const uv = swT[k].uv(0.5, 0.5); sw[k] = [uv[0], uv[1], uv[0], uv[1]]; }
  const atlasTex = canvasTex(at.c, { name: 'vehicle-albedo', aniso: 8 });
  const maskTex = canvasTex(at.mc, { name: 'vehicle-mask', data: true, aniso: 4 });
  return { atlasTex, maskTex, tiles, wheels, sw, plateT, taxiT, jacketT, canvas: at.c, maskCanvas: at.mc, detail };
}
