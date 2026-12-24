// Painted atlas for everything flat and lettered: shopfronts, billboards, projecting blade signs, banners. All names are invented.
import { makeCanvas, canvasTex, RNG } from './util.js';

const W = 1024, H = 512;

export function buildSignAtlas() {
  const [c, g] = makeCanvas(W, H);
  g.fillStyle = '#111'; g.fillRect(0, 0, W, H);
  const rng = new RNG(808);
  const R = {};
  // paint into a rect (pixel coords local to the rect) and remember its uv rect [u0, v0, u1, v1]
  const region = (name, x, y, w, h, fn) => {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); fn(w, h); g.restore();
    const e = 0.75;
    (R[name] = R[name] || []).push([(x + e) / W, 1 - (y + h - e) / H, (x + w - e) / W, 1 - (y + e) / H]);
  };
  const text = (s, x, y, size, col, weight = 'bold', align = 'center', sx = 1) => {
    g.save(); g.translate(x, y); g.scale(sx, 1);
    g.font = `${weight} ${size}px Arial, Helvetica, sans-serif`; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = col; g.fillText(s, 0, 0);
    g.restore();
  };
  // ---- billboards (12 x 6 m)
  const bb = [
    (w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#8e1414'); gr.addColorStop(1, '#4b0a10'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = '#f4d9a0'; g.beginPath(); g.ellipse(52, 70, 30, 40, 0, 0, 7); g.fill(); g.fillStyle = '#c0762a'; g.beginPath(); g.ellipse(52, 78, 22, 28, 0, 0, 7); g.fill();
      text('KIRANTI', 160, 50, 40, '#fbe9c8', 'bold', 'center', 0.92); text('iced jasmine tea', 160, 88, 17, '#f4d9a0', 'normal'); },
    (w, h) => { g.fillStyle = '#0f2444'; g.fillRect(0, 0, w, h); g.fillStyle = '#e8b93a'; g.beginPath(); g.arc(208, 40, 24, 0, 7); g.fill(); g.fillStyle = '#0f2444'; g.beginPath(); g.arc(216, 34, 20, 0, 7); g.fill();
      text('LUMARO', 20, 48, 42, '#ffffff', 'bold', 'left', 0.9); text('BANK', 22, 84, 22, '#e8b93a', 'bold', 'left'); text('save small, dream tall', 22, 108, 13, '#b9c6dc', 'normal', 'left'); },
    (w, h) => { const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#c2187a'); gr.addColorStop(1, '#f07a1c'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
      text('VELOQA', 128, 50, 46, '#ffffff', 'bold', 'center', 0.95); text('5G  ·  unlimited nights', 128, 92, 17, '#fff2d8', 'bold'); },
    (w, h) => { g.fillStyle = '#0c6a6e'; g.fillRect(0, 0, w, h); g.fillStyle = '#f6d23c'; g.fillRect(0, h - 26, w, 26);
      text('PAGORA', 128, 40, 44, '#f6d23c', 'bold', 'center', 0.95); text('M A L L', 128, 76, 20, '#ffffff', 'bold'); text('open till midnight', 128, 115, 15, '#0c3a3c', 'bold'); },
  ];
  bb.forEach((fn, i) => region('billboard', i * 256, 128, 256, 128, fn));

  // ---- shopfronts (6.4 x 4.4 m incl. fascia): lit interiors behind dark frames, a few with the shutter down.
  // [name, fascia, lettering, interior, warm light?]
  const shops = [['RAMU Minimart', '#d8322a', '#fff', 'shelves', 1], ['ZUVI Noodles', '#f2c230', '#2a1a08', 'counter', 1], ['SENTAL Hardware', '#1d4f91', '#fff', 'shut', 0], ['LIRIH Pharmacy', '#18915a', '#fff', 'pharmacy', 0],
    ['JAYO Motor', '#22252a', '#f2c230', 'bikes', 0], ['TIGA Coffee', '#5a3620', '#f6e6c8', 'cafe', 1], ['88 Laundry', '#3a9ad0', '#fff', 'laundry', 0], ['FONSEL Phones', '#7a2a9a', '#fff', 'phones', 0],
    ['NURI Tailor', '#1f5f62', '#f4e6c0', 'tailor', 1], ['BAKER LILO', '#e8dcc0', '#6a2a14', 'counter', 1], ['ORAN Optics', '#101820', '#8fd6ea', 'phones', 0], ['KEDAI PELITA', '#7c2130', '#ffd98a', 'shelves', 1],
    ['TAMAR Books', '#3a4a2a', '#f0e8c8', 'books', 1], ['GILAN Travel', '#d0641a', '#fff', 'shut', 0], ['SURI Flowers', '#8c2f5c', '#fde6ee', 'flowers', 1], ['ELOK Barber', '#f0f0ea', '#a01c24', 'barber', 0]];
  R.shutter = shops.map((q) => q[3] === 'shut');
  shops.forEach(([name, bg, fg, kind, warm], i) => region('shop', (i % 8) * 128, i < 8 ? 256 : 0, 128, 112, (w, h) => {
    const y0 = 36, H2 = h - y0, box = (x, y, ww, hh, c) => { g.fillStyle = c; g.fillRect(x, y, ww, hh); };
    const hue = (a, b, s0, s1, l0, l1) => `hsl(${rng.int(a, b)},${rng.int(s0, s1)}%,${rng.int(l0, l1)}%)`;
    box(0, 0, w, h, '#1b1917');
    if (kind === 'shut') {
      box(5, y0, w - 10, H2, '#6a6d70');
      for (let y = y0; y < h; y += 3) { box(5, y, w - 10, 1, 'rgba(0,0,0,0.38)'); box(5, y + 1, w - 10, 1, 'rgba(255,255,255,0.10)'); }
      box(w / 2 - 5, h - 6, 10, 3, '#2a2a2a'); g.globalAlpha = 0.5; text('CLOSED', w * 0.3, h * 0.66, 9, '#d8d4c8', 'normal'); g.globalAlpha = 1;
      for (let k = 0; k < 5; k++) box(rng.range(6, w - 12), y0 + rng.range(0, 40), rng.range(1, 3), rng.range(12, 34), 'rgba(70,44,24,0.35)');
    } else {
      const gr = g.createLinearGradient(0, y0, 0, h);
      if (warm) { gr.addColorStop(0, '#f0c680'); gr.addColorStop(0.6, '#a8743c'); gr.addColorStop(1, '#5a3a1e'); } else { gr.addColorStop(0, '#c4d4de'); gr.addColorStop(0.6, '#7c8f9a'); gr.addColorStop(1, '#48545c'); }
      g.fillStyle = gr; g.fillRect(4, y0, w - 8, H2);
      const row = (y, hh, fn) => { for (let x = 7; x < w - 9;) { const ww = rng.range(4, 9); fn(x, y - hh * rng.range(0.7, 1), ww, hh); x += ww + rng.range(0.6, 2.4); } box(5, y, w - 10, 2, 'rgba(38,24,14,0.75)'); };
      if (kind === 'shelves') for (let k = 0; k < 5; k++) row(47 + k * 13, 9, (x, y, a, b) => box(x, y, a, b, hue(0, 60, 25, 70, 25, 60)));
      if (kind === 'books') for (let k = 0; k < 5; k++) { for (let x = 6; x < w - 8; x += 2.6) { const b = rng.range(7, 10.5); box(x, 47 + k * 13 - b, 2.1, b, hue(0, 220, 20, 50, 22, 50)); } box(5, 47 + k * 13, w - 10, 2, '#4a3018'); }
      if (kind === 'pharmacy') { for (let k = 0; k < 4; k++) row(48 + k * 12, 7, (x, y, a, b) => box(x, y, a, b, hue(150, 220, 10, 40, 60, 90))); box(20, 88, w - 40, 24, '#e8efec'); box(w * 0.66, 42, 14, 4, '#18a05a'); box(w * 0.66 + 5, 37, 4, 14, '#18a05a'); }
      if (kind === 'counter') { box(6, 84, w - 12, 28, '#5a2f16'); box(6, 82, w - 12, 3, '#d8b070'); for (let k = 0; k < 9; k++) { g.fillStyle = hue(20, 45, 45, 70, 45, 65); g.beginPath(); g.ellipse(16 + k * 12, 79, 5, 3, 0, 0, 7); g.fill(); } box(14, 42, 48, 22, '#2c1c12'); for (let k = 0; k < 4; k++) box(18, 46 + k * 4.5, rng.range(22, 40), 1.6, '#e8d8b0'); }
      if (kind === 'cafe') { for (const x of [24, 52, 88, 110]) { box(x - 1, 36, 1.5, 12, '#241610'); g.fillStyle = '#fff0c0'; g.beginPath(); g.arc(x, 50, 4.5, 0, 7); g.fill(); } for (const x of [22, 60, 100]) { box(x - 11, 90, 22, 2.5, '#2c1a10'); box(x - 1, 92, 2, 20, '#2c1a10'); } }
      if (kind === 'laundry') for (let k = 0; k < 5; k++) { box(8 + k * 23, 60, 20, 26, '#e4eaec'); box(8 + k * 23, 88, 20, 24, '#d2dadd'); for (const y of [73, 100]) { g.fillStyle = '#33424c'; g.beginPath(); g.arc(18 + k * 23, y, 7, 0, 7); g.fill(); g.fillStyle = hue(190, 240, 20, 50, 45, 65); g.beginPath(); g.arc(18 + k * 23, y + 1.5, 4.6, 0, 7); g.fill(); } }
      if (kind === 'phones') { for (let k = 0; k < 3; k++) for (let q = 0; q < 8; q++) box(11 + q * 14, 44 + k * 17, 8, 12, q % 3 ? '#1c2430' : hue(180, 320, 60, 90, 55, 70)); box(8, 96, w - 16, 16, '#f0f2f4'); }
      if (kind === 'tailor') for (let k = 0; k < 13; k++) { const c2 = hue(0, 340, 25, 60, 28, 55); box(9 + k * 9, 46, 7, rng.range(24, 40), c2); box(9 + k * 9 + 2, 43, 3, 4, '#2a2018'); }
      if (kind === 'flowers') for (let k = 0; k < 70; k++) { const x = rng.range(9, w - 10), y = 66 + 40 * Math.sqrt(rng.next()); g.fillStyle = k % 3 ? hue(300, 400, 60, 85, 50, 72) : hue(95, 135, 30, 50, 22, 36); g.beginPath(); g.arc(x, y, rng.range(1.8, 4), 0, 7); g.fill(); }
      if (kind === 'barber') { for (const x of [22, 60, 98]) { box(x - 12, 44, 24, 26, '#dfeaf0'); box(x - 12, 44, 24, 2, '#30383c'); box(x - 7, 80, 14, 16, '#8e1f22'); box(x - 2, 96, 4, 14, '#9aa2a6'); } }
      if (kind === 'bikes') for (const x of [28, 66, 102]) { g.strokeStyle = '#15171a'; g.lineWidth = 3; for (const o of [-10, 10]) { g.beginPath(); g.arc(x + o, 100, 7, 0, 7); g.stroke(); } g.fillStyle = hue(0, 220, 60, 80, 35, 50); g.beginPath(); g.moveTo(x - 12, 92); g.lineTo(x + 2, 86); g.lineTo(x + 12, 82); g.lineTo(x + 8, 96); g.lineTo(x - 6, 98); g.fill(); }
      // ceiling tubes, one or two people
      for (const x of [w * 0.28, w * 0.72]) box(x - 12, y0 + 3, 24, 1.8, warm ? '#fff2cc' : '#f4fbff');
      for (let k = 0; k < rng.int(1, 2); k++) { const px = rng.range(16, w - 40), c2 = hue(0, 360, 10, 35, 14, 26); g.fillStyle = '#4a3022'; g.beginPath(); g.ellipse(px, 72, 3.2, 4, 0, 0, 7); g.fill(); g.fillStyle = c2; g.beginPath(); g.roundRect(px - 5.5, 76, 11, 20, 4); g.fill(); box(px - 4, 94, 8, 18, '#1a1a1e'); }
      // glazed door on the right, mullions, sill, transom, posters
      g.strokeStyle = '#14110f'; g.lineWidth = 3; g.strokeRect(w * 0.70, y0 + 9, 26, H2); box(w * 0.70 + 21, 80, 2, 10, '#c8b070');
      for (const x of [4, w * 0.35, w * 0.70 - 1, w - 8]) box(x, y0, 3.5, H2, '#14110f');
      box(4, y0, w - 8, 2.5, '#14110f'); box(4, y0 + 8, w - 8, 2, '#14110f'); box(4, h - 9, w * 0.70 - 4, 9, '#221c18');
      box(12, h - 32, 11, 15, hue(0, 360, 40, 80, 50, 75)); box(50, h - 30, 9, 13, hue(0, 360, 40, 80, 50, 75));
      const gl = g.createLinearGradient(0, y0, w, h); gl.addColorStop(0.2, 'rgba(255,255,255,0)'); gl.addColorStop(0.3, 'rgba(255,255,255,0.10)'); gl.addColorStop(0.42, 'rgba(255,255,255,0)'); g.fillStyle = gl; g.fillRect(4, y0, w - 8, H2);
    }
    box(2, 3, w - 4, 29, bg); box(2, 3, w - 4, 2, 'rgba(255,255,255,0.25)'); box(2, 29, w - 4, 3, 'rgba(0,0,0,0.30)');
    let fs = 15; g.font = `bold ${fs}px Arial, Helvetica, sans-serif`; while (g.measureText(name).width * 0.86 > w - 14) { fs -= 1; g.font = `bold ${fs}px Arial, Helvetica, sans-serif`; }
    text(name, w / 2, 18, fs, fg, 'bold', 'center', 0.86);
    box(0, 32, w, 3, '#0c0b0a');
  }));

  // ---- projecting blade signs (1.1 x 3.3 m), vertical lettering
  const blades = [['KOPI', '#d8322a', '#fff'], ['HOTEL', '#124a86', '#fff'], ['MIE', '#f2c230', '#2a1a08'], ['24H', '#18915a', '#fff'], ['SPA', '#c2187a', '#fff'], ['BAR', '#101214', '#ff5a3c'], ['TEH', '#e8e2d0', '#a01818'], ['GYM', '#f07a1c', '#fff']];
  blades.forEach(([s, bg, fg], i) => region('blade', i * 48, 368, 48, 144, (w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = fg; g.lineWidth = 2; g.strokeRect(3, 3, w - 6, h - 6);
    const n = s.length, step = (h - 24) / n;
    for (let k = 0; k < n; k++) text(s[k], w / 2, 14 + step * (k + 0.5), Math.min(34, step * 0.92), fg);
  }));
  // ---- banners / small panels
  region('banner', 384, 368, 384, 48, (w, h) => { g.fillStyle = '#f4efe2'; g.fillRect(0, 0, w, h); g.fillStyle = '#c3261a'; g.fillRect(0, 0, 60, h); text('LUMAYA NIGHT MARKET  ·  every evening', w / 2 + 30, h / 2 + 1, 19, '#20242a', 'bold', 'center', 0.9); });
  region('banner', 384, 416, 384, 48, (w, h) => { g.fillStyle = '#17324a'; g.fillRect(0, 0, w, h); text('SUTRA BAY CROSSING', w / 2, h / 2 + 1, 26, '#f1f5f0', 'bold', 'center', 0.95); });
  region('shelter', 768, 368, 72, 128, (w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#fff4d6'); gr.addColorStop(1, '#f0b860'); g.fillStyle = gr; g.fillRect(0, 0, w, h); text('ZUVI', w / 2, 34, 24, '#c3261a'); text('new!', w / 2, 60, 14, '#2a2a2a', 'normal'); g.fillStyle = '#c3261a'; g.beginPath(); g.ellipse(w / 2, 96, 22, 14, 0, 0, 7); g.fill(); });
  region('awning', 840, 368, 64, 32, (w, h) => { for (let k = 0; k < 8; k++) { g.fillStyle = k % 2 ? '#e9e2d2' : '#b83228'; g.fillRect(k * 8, 0, 8, h); } });
  region('white', 912, 368, 16, 16, (w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); });
  return { tex: canvasTex(c, { name: 'signs', aniso: 8 }), R, canvas: c };
}
