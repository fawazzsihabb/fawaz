// The stack: a steel rack behind the rider and up to nine strapped crates that lean as one flexible
// column. Crate poses come straight from simState.stack (crates[] in the rack frame, falling[] in the
// route frame); this file only draws them.
//   draw calls: rack (1) + crates, instanced, capacity 18 (1) [+ mirrored crates on tier high (1)]
import { litMaterial, addMesh, buildGeo, disposeAll, clamp01 } from './kit.js';

const AW = 1024, AH = 512, COL = 256, PPM = 500;     // atlas: four crate kinds side by side, 500 px per metre
const KINDS = { wood: 0, plastic: 1, foam: 2, carton: 3 };
const CAP = 18;

// which crates an order carries: kinds by crate id, plastic colours, what is inside, stencil
const LOADS = [
  { re: /egg/i, word: 'EGGS', fill: 'eggs', kinds: [0, 0, 3, 0, 0, 3, 0, 0, 3], plastic: [[0.55, 0.62, 0.25]] },
  { re: /ice/i, word: 'ICE', fill: 'ice', kinds: [2, 2, 1, 2, 2, 1, 2, 2, 2], plastic: [[0.10, 0.36, 0.72]] },
  { re: /mango/i, word: 'MANGO', fill: 'mango', kinds: [1, 0, 1, 1, 0, 1, 1, 0, 1], plastic: [[0.16, 0.50, 0.22], [0.80, 0.42, 0.08]] },
  { re: /tea/i, word: 'TEA GLASS', fill: 'glass', kinds: [0, 3, 0, 0, 3, 0, 3, 0, 0], plastic: [[0.60, 0.12, 0.10]] },
  { re: /soda/i, word: 'SODA', fill: 'bottles', kinds: [1, 1, 1, 3, 1, 1, 1, 3, 1], plastic: [[0.72, 0.10, 0.08], [0.10, 0.30, 0.66], [0.82, 0.60, 0.06]] },
  { re: /glass/i, word: 'GLASSWARE', fill: 'glass', kinds: [3, 0, 3, 3, 0, 3, 3, 0, 3], plastic: [[0.30, 0.34, 0.38]] },
  { re: /./, word: 'GOODS', fill: 'straw', kinds: [0, 3, 1, 0, 3, 0, 1, 0, 3], plastic: [[0.16, 0.42, 0.50]] },
];

// ---------------------------------------------------------------- atlas painting
function paintAtlas(g, rng, load, noise) {
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#3a3026'; g.fillRect(0, 0, AW, AH);
  const m = (v) => v * PPM;
  // tile rects inside a column (px): long side, short side, top
  const TL = { x: 3, y: 3, w: 250, h: 90 }, TS = { x: 3, y: 99, w: 200, h: 90 }, TT = { x: 3, y: 195, w: 250, h: 200 };
  const tile = (k, t, fn) => {
    g.save(); g.translate(k * COL + t.x, t.y);
    g.beginPath(); g.rect(-3, -3, t.w + 6, t.h + 6); g.clip();
    fn(t.w, t.h); g.restore();
  };
  const speck = (w, h, n, a, dark = true) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = dark ? `rgba(0,0,0,${a * rng.next()})` : `rgba(255,255,255,${a * rng.next()})`;
      g.fillRect(rng.range(-3, w + 3), rng.range(-3, h + 3), rng.range(1, 5), rng.range(1, 2.5));
    }
  };
  const edge = (w, h, a = 0.45) => {            // dark seam round a face + a light catch on the top edge: separates the crates
    g.strokeStyle = `rgba(0,0,0,${a})`; g.lineWidth = 5; g.strokeRect(0, 0, w, h);
    g.fillStyle = `rgba(0,0,0,${a * 0.9})`; g.fillRect(-3, h - 7, w + 6, 10);
    g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(3, 3, w - 6, 2.5);
  };
  const label = (x, y, w, h, word, accent = '#b3261c') => {
    g.save(); g.translate(x, y); g.rotate(rng.range(-0.035, 0.035));
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(1.5, 2, w, h);
    g.fillStyle = '#f1ecdd'; g.fillRect(0, 0, w, h);
    g.fillStyle = accent; g.fillRect(0, 0, w, h * 0.30);
    g.fillStyle = '#f6f1e4'; g.font = `bold ${Math.round(h * 0.22)}px Arial, Helvetica, sans-serif`; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText('LUMAYA COURIER', 4, h * 0.16, w - 8);
    g.fillStyle = '#20242a'; g.font = `bold ${Math.round(h * 0.30)}px Arial, Helvetica, sans-serif`;
    g.fillText(word, 4, h * 0.50, w - 8);
    g.fillStyle = 'rgba(30,34,40,0.75)';
    for (let i = 0; i < 2; i++) g.fillRect(4, h * (0.70 + i * 0.13), w * rng.range(0.45, 0.8), 1.6);
    for (let i = 0; i < 9; i++) g.fillRect(w - 26 + i * 2.4, h * 0.68, rng.chance(0.5) ? 1.6 : 0.8, h * 0.24);     // bar code
    g.restore();
  };
  const stencil = (word, cx, cy, size, col, maxW) => {
    g.save(); g.font = `bold ${size}px "Arial Narrow", Arial, Helvetica, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = col; g.fillText(word, cx, cy, maxW); g.restore();
  };

  // ---- what is inside an open crate (seen from above), drawn into a w x h box
  const contents = (kind, w, h) => {
    g.fillStyle = '#17120d'; g.fillRect(0, 0, w, h);
    if (kind === 'eggs') {
      g.fillStyle = '#8f8a7c'; g.fillRect(4, 4, w - 8, h - 8);
      for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) {
        const x = 24 + c * (w - 48) / 5, y = 22 + r * (h - 44) / 4;
        g.fillStyle = 'rgba(40,36,30,0.55)'; g.beginPath(); g.ellipse(x + 2, y + 3, 15, 15, 0, 0, 7); g.fill();
        const gr = g.createRadialGradient(x - 4, y - 5, 1, x, y, 14);
        const brown = rng.chance(0.4);
        gr.addColorStop(0, brown ? '#f3dcc0' : '#fffaf0'); gr.addColorStop(1, brown ? '#b98a5e' : '#d9cdb8');
        g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, 12.5, 13.5, 0, 0, 7); g.fill();
      }
    } else if (kind === 'mango') {
      for (let i = 0; i < 26; i++) {
        const x = rng.range(18, w - 18), y = rng.range(18, h - 18), a = rng.range(0, 3.1), rx = rng.range(24, 30), ry = rng.range(16, 20);
        g.save(); g.translate(x, y); g.rotate(a);
        g.fillStyle = 'rgba(0,0,0,0.45)'; g.beginPath(); g.ellipse(2, 4, rx + 1, ry + 1, 0, 0, 7); g.fill();
        const gr = g.createLinearGradient(-rx, -ry, rx, ry);
        gr.addColorStop(0, '#f7c531'); gr.addColorStop(0.55, '#f29a1f'); gr.addColorStop(1, rng.chance(0.5) ? '#c8421c' : '#7e9a2a');
        g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(-rx * 0.35, -ry * 0.35, rx * 0.3, ry * 0.2, -0.5, 0, 7); g.fill();
        g.restore();
      }
    } else if (kind === 'bottles') {
      g.fillStyle = '#0d0c0b'; g.fillRect(0, 0, w, h);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
        const x = 24 + c * (w - 48) / 5, y = 28 + r * (h - 56) / 3;
        g.fillStyle = '#2d1a10'; g.beginPath(); g.arc(x, y, 16, 0, 7); g.fill();
        g.fillStyle = (r + c) % 3 ? '#d9d4c8' : '#d43a22'; g.beginPath(); g.arc(x, y, 9.5, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.arc(x - 3, y - 3, 3, 0, 7); g.fill();
      }
      g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 3;
      for (let c = 1; c < 6; c++) { const x = 24 + (c - 0.5) * (w - 48) / 5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    } else if (kind === 'ice') {
      g.fillStyle = '#5d7f93'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) {
        const x = rng.range(4, w - 4), y = rng.range(4, h - 4), s = rng.range(14, 30);
        g.save(); g.translate(x, y); g.rotate(rng.range(0, 1.6));
        g.fillStyle = `rgba(${rng.int(205, 245)},${rng.int(232, 250)},255,${rng.range(0.55, 0.95)})`; g.fillRect(-s / 2, -s / 2, s, s * rng.range(0.7, 1));
        g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1.5; g.strokeRect(-s / 2, -s / 2, s, s * 0.8);
        g.restore();
      }
    } else {
      // straw / wood wool, with glass rims nested in it when the order is glass
      g.fillStyle = '#6e5a34'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 520; i++) {
        const x = rng.range(0, w), y = rng.range(0, h), a = rng.range(0, 6.3), l = rng.range(8, 26);
        g.strokeStyle = `rgba(${rng.int(170, 235)},${rng.int(140, 200)},${rng.int(70, 120)},${rng.range(0.4, 0.9)})`; g.lineWidth = rng.range(1, 2.2);
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + rng.range(-5, 5), y + Math.sin(a) * l * 0.5 + rng.range(-5, 5), x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
      }
      if (kind === 'glass') for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) {
        const x = 30 + c * (w - 60) / 4, y = 34 + r * (h - 68) / 2;
        g.fillStyle = 'rgba(20,26,30,0.55)'; g.beginPath(); g.arc(x, y, 17, 0, 7); g.fill();
        g.strokeStyle = 'rgba(225,240,245,0.95)'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 17, 0, 7); g.stroke();
        g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 12, 3.6, 4.9); g.stroke();
      }
    }
    // the walls shade what is inside
    const sh = g.createLinearGradient(0, 0, 0, h);
    sh.addColorStop(0, 'rgba(0,0,0,0.55)'); sh.addColorStop(0.22, 'rgba(0,0,0,0.05)'); sh.addColorStop(0.8, 'rgba(0,0,0,0.05)'); sh.addColorStop(1, 'rgba(0,0,0,0.5)');
    g.fillStyle = sh; g.fillRect(0, 0, w, h);
    const sv = g.createLinearGradient(0, 0, w, 0);
    sv.addColorStop(0, 'rgba(0,0,0,0.5)'); sv.addColorStop(0.12, 'rgba(0,0,0,0)'); sv.addColorStop(0.88, 'rgba(0,0,0,0)'); sv.addColorStop(1, 'rgba(0,0,0,0.5)');
    g.fillStyle = sv; g.fillRect(0, 0, w, h);
  };
  const RIM = m(0.022);
  const openTop = (w, h, rimPaint) => {
    g.save(); g.translate(RIM, RIM); g.beginPath(); g.rect(0, 0, w - 2 * RIM, h - 2 * RIM); g.clip(); contents(load.fill, w - 2 * RIM, h - 2 * RIM); g.restore();
    g.save(); g.beginPath(); g.rect(-3, -3, w + 6, h + 6); g.rect(RIM, RIM, w - 2 * RIM, h - 2 * RIM); g.clip('evenodd'); rimPaint(); g.restore();
  };

  // ---- 0 wood: slatted crate
  const woodFace = (w, h, withLabel) => {
    g.fillStyle = '#17120c'; g.fillRect(-3, -3, w + 6, h + 6);                    // dark gaps
    const slats = 3, gap = 5, sh = (h - gap * (slats - 1)) / slats;
    for (let i = 0; i < slats; i++) {
      const y = i * (sh + gap), tone = rng.range(0.9, 1.08);
      g.fillStyle = `rgb(${Math.round(196 * tone)},${Math.round(160 * tone)},${Math.round(108 * tone)})`; g.fillRect(-3, y, w + 6, sh);
      g.strokeStyle = 'rgba(92,62,30,0.34)'; g.lineWidth = 1;
      for (let k = 0; k < 7; k++) { const yy = y + rng.range(2, sh - 2); g.beginPath(); g.moveTo(-3, yy); g.bezierCurveTo(w * 0.3, yy + rng.range(-3, 3), w * 0.6, yy + rng.range(-3, 3), w + 3, yy + rng.range(-2, 2)); g.stroke(); }
      if (rng.chance(0.6)) { g.fillStyle = 'rgba(80,50,24,0.5)'; g.beginPath(); g.ellipse(rng.range(40, w - 40), y + sh / 2, 5, 3, 0, 0, 7); g.fill(); }
      g.fillStyle = 'rgba(255,255,255,0.20)'; g.fillRect(-3, y, w + 6, 2);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(-3, y + sh - 3, w + 6, 3);
    }
    for (const x of [0, w - 24]) {                                                // corner posts
      g.fillStyle = '#a88452'; g.fillRect(x, -3, 24, h + 6);
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(x, -3, 2, h + 6);
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x + 22, -3, 2, h + 6);
      g.fillStyle = '#2a2622';
      for (let i = 0; i < slats; i++) { g.beginPath(); g.arc(x + 12, i * (sh + gap) + sh / 2, 2.3, 0, 7); g.fill(); }
    }
    if (withLabel) { stencil(load.word, w * 0.335, sh + gap + sh / 2 + 1, 21, 'rgba(46,30,18,0.82)', 62); label(w * 0.5 + 4, 5, 70, 42, load.word); }
    else stencil(load.word, w * 0.5, sh + gap + sh / 2 + 1, 21, 'rgba(46,30,18,0.82)', w * 0.5);
    speck(w, h, 60, 0.18);
    edge(w, h, 0.35);
  };
  tile(0, TL, (w, h) => woodFace(w, h, true));
  tile(0, TS, (w, h) => woodFace(w, h, false));
  tile(0, TT, (w, h) => openTop(w, h, () => {
    g.fillStyle = '#b9945f'; g.fillRect(-3, -3, w + 6, h + 6);
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(-3, h - RIM, w + 6, RIM + 3); g.fillRect(-3, -3, w + 6, 4);
    g.fillStyle = '#2a2622'; for (const [x, y] of [[6, 6], [w - 6, 6], [6, h - 6], [w - 6, h - 6]]) { g.beginPath(); g.arc(x, y, 2.2, 0, 7); g.fill(); }
  }));

  // ---- 1 plastic produce crate: painted neutral, tinted per crate
  const plasticFace = (w, h) => {
    g.fillStyle = '#d6d6d6'; g.fillRect(-3, -3, w + 6, h + 6);
    const band = 20;                                                               // solid rim band on top, foot band below
    const cols = Math.round(w / 25), rows = 2, x0 = 12, y0 = band + 5, cw = (w - 2 * x0) / cols, ch = (h - y0 - 14) / rows;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      g.fillStyle = '#141414'; g.beginPath(); g.roundRect(x0 + c * cw + 3, y0 + r * ch + 3, cw - 6, ch - 6, 2.5); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.30)'; g.fillRect(x0 + c * cw + 3, y0 + r * ch + ch - 3, cw - 6, 1.5);
    }
    g.fillStyle = '#101010'; g.beginPath(); g.roundRect(w / 2 - 34, 5, 68, 11, 5); g.fill();      // hand slot
    g.fillStyle = 'rgba(255,255,255,0.42)'; g.fillRect(-3, 0, w + 6, 3);
    g.fillStyle = 'rgba(0,0,0,0.20)'; g.fillRect(-3, band, w + 6, 2);
    for (const x of [0, w - 9]) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x, -3, 9, h + 6); }
    edge(w, h, 0.42);
  };
  tile(1, TL, plasticFace); tile(1, TS, plasticFace);
  tile(1, TT, (w, h) => openTop(w, h, () => {
    g.fillStyle = '#dedede'; g.fillRect(-3, -3, w + 6, h + 6);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(-3, h - RIM * 0.5, w + 6, RIM);
  }));

  // ---- 2 foam box with a lid
  const foamFace = (w, h, withLabel) => {
    g.fillStyle = '#eceee9'; g.fillRect(-3, -3, w + 6, h + 6);
    speck(w, h, 140, 0.07);
    g.fillStyle = 'rgba(40,50,60,0.55)'; g.fillRect(-3, 25, w + 6, 2.5);          // lid seam
    g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(-3, 28, w + 6, 2);
    const gr = g.createLinearGradient(0, 30, 0, h); gr.addColorStop(0, 'rgba(120,140,160,0)'); gr.addColorStop(1, 'rgba(90,110,135,0.30)');
    g.fillStyle = gr; g.fillRect(-3, 30, w + 6, h);
    g.fillStyle = 'rgba(28,104,170,0.92)'; g.fillRect(w * 0.5 - 14, -3, 28, h + 6);                // tape round the box
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(w * 0.5 - 14, -3, 3, h + 6);
    if (withLabel) { label(52, 38, 66, 42, load.word, '#1c68aa'); stencil('KEEP COLD', w * 0.71, h * 0.68, 14, 'rgba(28,104,170,0.85)', 62); }
    edge(w, h, 0.30);
  };
  tile(2, TL, (w, h) => foamFace(w, h, true)); tile(2, TS, (w, h) => foamFace(w, h, false));
  tile(2, TT, (w, h) => {
    g.fillStyle = '#f1f3ee'; g.fillRect(-3, -3, w + 6, h + 6);
    speck(w, h, 200, 0.06);
    g.strokeStyle = 'rgba(60,70,80,0.30)'; g.lineWidth = 3; g.strokeRect(9, 9, w - 18, h - 18);    // moulded lid step
    g.fillStyle = 'rgba(28,104,170,0.92)'; g.fillRect(w * 0.5 - 14, -3, 28, h + 6);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(w * 0.5 - 14, -3, 3, h + 6);
    edge(w, h, 0.22);
  });

  // ---- 3 carton
  const cartonFace = (w, h, withLabel) => {
    g.fillStyle = '#b48c5e'; g.fillRect(-3, -3, w + 6, h + 6);
    g.strokeStyle = 'rgba(70,45,20,0.10)'; g.lineWidth = 1;
    for (let x = 0; x < w; x += 4) { g.beginPath(); g.moveTo(x, -3); g.lineTo(x, h + 3); g.stroke(); }
    speck(w, h, 80, 0.12);
    g.fillStyle = 'rgba(214,190,150,0.85)'; g.fillRect(-3, h * 0.5 - 13, w + 6, 26);                // packing tape
    g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(-3, h * 0.5 - 13, w + 6, 2);
    if (withLabel) {
      label(52, 22, 68, 42, load.word);
      // "this way up" arrows and a fragile glass
      g.strokeStyle = 'rgba(120,24,16,0.9)'; g.fillStyle = 'rgba(120,24,16,0.9)'; g.lineWidth = 4;
      for (const x of [w - 104, w - 84]) { g.beginPath(); g.moveTo(x, 66); g.lineTo(x, 34); g.stroke(); g.beginPath(); g.moveTo(x - 9, 38); g.lineTo(x, 22); g.lineTo(x + 9, 38); g.closePath(); g.fill(); }
      g.lineWidth = 3; g.beginPath(); g.moveTo(w - 72, 24); g.lineTo(w - 56, 24); g.lineTo(w - 60, 44); g.lineTo(w - 68, 44); g.closePath(); g.stroke();
      g.beginPath(); g.moveTo(w - 64, 44); g.lineTo(w - 64, 62); g.moveTo(w - 72, 64); g.lineTo(w - 56, 64); g.stroke();
    } else stencil(load.word, w / 2, h * 0.24, 17, 'rgba(60,34,18,0.8)', w - 30);
    edge(w, h, 0.36);
  };
  tile(3, TL, (w, h) => cartonFace(w, h, true)); tile(3, TS, (w, h) => cartonFace(w, h, false));
  tile(3, TT, (w, h) => {
    g.fillStyle = '#b9925f'; g.fillRect(-3, -3, w + 6, h + 6);
    speck(w, h, 120, 0.10);
    g.fillStyle = 'rgba(50,30,14,0.55)'; g.fillRect(-3, h / 2 - 1.5, w + 6, 3);                      // flap seam
    g.fillStyle = 'rgba(216,194,156,0.88)'; g.fillRect(-3, h / 2 - 16, w + 6, 32);
    g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(-3, h / 2 - 16, w + 6, 2.5);
    edge(w, h, 0.25);
  });

  // ---- swatches in every column: inner wall (x 3..63), strap webbing (x 70..130), at y 401..440
  for (let k = 0; k < 4; k++) {
    g.save(); g.translate(k * COL, 398);
    g.fillStyle = ['#6e5636', '#8a8a8a', '#c9cbc6', '#7a5c3a'][k]; g.fillRect(0, 0, 66, 46);
    g.fillStyle = '#f26a1b'; g.fillRect(67, 0, 66, 46);
    g.fillStyle = '#7a2c08'; g.fillRect(67, 0, 9, 46); g.fillRect(124, 0, 9, 46);                      // stitched edges
    g.fillStyle = 'rgba(255,255,255,0.25)'; for (let y = 2; y < 46; y += 6) g.fillRect(78, y, 44, 2);     // weave
    g.restore();
  }
  // soften everything with a little noise so no face is flat
  if (noise && noise.grain) { g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.16; g.drawImage(noise.grain, 0, 0, AW, AH); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
}

// ---------------------------------------------------------------- geometry
// One crate, centred on its own centre. aK: 0 shell (tinted), 1 strap up the back, 2 strap over the top,
// 3 the recessed inside (floor + lower edge of the inner walls), 4 inner wall top edge (tinted, not moved).
function crateGeometry(T, S) {
  const w = S.crateW / 2, h = S.crateH / 2, d = S.crateD / 2, rim = 0.022;
  const pos = [], nor = [], uv = [], kk = [], idx = [];
  const px = (x, y, wpx, hpx) => [(x + 0.5) / AW, 1 - (y + 0.5) / AH, (x + wpx - 0.5) / AW, 1 - (y + hpx - 0.5) / AH];
  const TL = px(3, 3, 250, 90), TS = px(3, 99, 200, 90), TT = px(3, 195, 250, 200), INNER = px(10, 404, 50, 30), STRAP = px(72, 402, 56, 38);
  const quad = (p, n, r, k, uvs) => {
    const b = pos.length / 3;
    for (let i = 0; i < 4; i++) { pos.push(p[i][0], p[i][1], p[i][2]); nor.push(n[0], n[1], n[2]); kk.push(Array.isArray(k) ? k[i] : k); }
    if (uvs) for (const q of uvs) uv.push(q[0], q[1]); else uv.push(r[0], r[3], r[2], r[3], r[2], r[1], r[0], r[1]);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  // shell: corners listed bottom-left, bottom-right, top-right, top-left as seen from outside (uv v: bottom = r[3])
  quad([[-w, -h, d], [w, -h, d], [w, h, d], [-w, h, d]], [0, 0, 1], TL, 0);                 // back (faces the camera)
  quad([[w, -h, -d], [-w, -h, -d], [-w, h, -d], [w, h, -d]], [0, 0, -1], TL, 0);            // front
  quad([[w, -h, d], [w, -h, -d], [w, h, -d], [w, h, d]], [1, 0, 0], TS, 0);                 // right
  quad([[-w, -h, -d], [-w, -h, d], [-w, h, d], [-w, h, -d]], [-1, 0, 0], TS, 0);            // left
  quad([[-w, -h, -d], [w, -h, -d], [w, -h, d], [-w, -h, d]], [0, -1, 0], INNER, 0);         // bottom
  // top: rim ring + inside floor, both mapped onto the top tile by position (x -> u, z -> v, back edge at the tile's bottom)
  const tu = (x) => TT[0] + (TT[2] - TT[0]) * (x + w) / (2 * w), tv = (z) => TT[1] + (TT[3] - TT[1]) * (d - z) / (2 * d);
  const top = (x0, z0, x1, z1, k) => quad([[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]], [0, 1, 0], null, k,
    [[tu(x0), tv(z1)], [tu(x1), tv(z1)], [tu(x1), tv(z0)], [tu(x0), tv(z0)]]);
  const xi = w - rim, zi = d - rim;
  top(-w, zi, w, d, 0); top(-w, -d, w, -zi, 0); top(-w, -zi, -xi, zi, 0); top(xi, -zi, w, zi, 0);
  top(-xi, -zi, xi, zi, 3);
  // inner walls (top edge fixed, lower edge follows the floor)
  quad([[-xi, h, zi], [xi, h, zi], [xi, h, zi], [-xi, h, zi]], [0, 0, -1], INNER, [3, 3, 4, 4]);
  quad([[xi, h, -zi], [-xi, h, -zi], [-xi, h, -zi], [xi, h, -zi]], [0, 0, 1], INNER, [3, 3, 4, 4]);
  quad([[xi, h, zi], [xi, h, -zi], [xi, h, -zi], [xi, h, zi]], [-1, 0, 0], INNER, [3, 3, 4, 4]);
  quad([[-xi, h, -zi], [-xi, h, zi], [-xi, h, zi], [-xi, h, -zi]], [1, 0, 0], INNER, [3, 3, 4, 4]);
  // straps: two bands up the back and over the top
  const sw = 0.019, e = 0.004;
  for (const sx of [-0.172, 0.172]) {
    quad([[sx - sw, -h, d + e], [sx + sw, -h, d + e], [sx + sw, h + e, d + e], [sx - sw, h + e, d + e]], [0, 0, 1], STRAP, 1);
    quad([[sx - sw, h + e, d + e], [sx + sw, h + e, d + e], [sx + sw, h + e, -d - e], [sx - sw, h + e, -d - e]], [0, 1, 0], STRAP, 2);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new T.BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2));
  geo.setAttribute('aK', new T.BufferAttribute(new Float32Array(kk), 1));
  geo.setIndex(idx);
  geo.userData.tris = idx.length / 3;
  return geo;
}

function crateMaterial(ctx, tex, mirror) {
  const T = ctx.THREE;
  return ctx.mkMat({
    uniforms: { uTex: { value: tex }, uPFill: { value: 0.42 }, uPWet: { value: 0 } },
    defines: mirror ? { MIRROR: 1 } : {},
    side: mirror ? T.BackSide : T.FrontSide,
    vs: /* glsl */`
      attribute float aK; attribute vec4 aInfo; attribute vec3 aTint;      // aInfo: kind, straps (0 none, 1 back, 2 back + top), fade, recess
      uniform float uPFill;
      varying vec2 vUv; varying vec3 vLight; varying vec3 vTint; varying vec4 vFog; varying float vFade; varying vec3 vRim; varying float vAo; varying vec3 vN; varying vec3 vV; varying vec3 vLd;
      void main(){
        vec3 p = position;
        if (aK > 2.5 && aK < 3.5) p.y -= aInfo.w;
        if ((aK > 0.5 && aK < 1.5 && aInfo.y < 0.5) || (aK > 1.5 && aK < 2.5 && aInfo.y < 1.5)) p *= 0.0;
        vec3 lp = (instanceMatrix * vec4(p, 1.0)).xyz;
        vec3 n = normalize(mat3(instanceMatrix) * normal);
        vec3 wp = lp;
        #ifdef MIRROR
          wp.y = -wp.y * 1.5;
        #endif
        vec3 b = bendWorld(wp);
        vFog = fogAt(b);
        vUv = uv + vec2(aInfo.x * ${(COL / AW).toFixed(4)}, 0.0);
        bool body = aK < 0.5 || aK > 3.5;
        vTint = body ? aTint : vec3(1.0);
        vec3 L = ambient(n) + lampAt(lp, n);
        L += vec3(1.0, 0.88, 0.66) * uPFill * max(n.z, 0.0) * (1.0 - smoothstep(1.2, 3.2, lp.y));   // headlights of whoever follows
        // inside of an open crate sits in its own shade
        vAo = (aK > 2.5 && aK < 3.5) ? mix(1.0, 0.62, step(0.01, aInfo.w)) : 1.0;
        vLight = L;
        // soft warm rim from the glow ahead, as on the rider's jacket
        vec3 v = normalize(cameraPosition - b);
        vRim = uSunLight * pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.35;
        vFade = aInfo.z; vN = n; vV = cameraPosition - b;
        vLd = vec3(3.65 - lp.x, 9.1 - lp.y, -(mod(lp.z + 15.0, 30.0) - 15.0));
        gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
      }`,
    fs: /* glsl */`
      uniform sampler2D uTex, uNoise; uniform float uPWet;
      varying vec2 vUv; varying vec3 vLight; varying vec3 vTint; varying vec4 vFog; varying float vFade; varying vec3 vRim; varying float vAo; varying vec3 vN; varying vec3 vV; varying vec3 vLd;
      float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main(){
        if (vFade < 0.999 && hash(floor(gl_FragCoord.xy)) > vFade) discard;
        vec3 alb = texture2D(uTex, vUv).rgb * vTint, film = vec3(0.0);
        #ifndef MIRROR
        if (uPWet > 0.01) {
          // soaked: darker boards with a film on them, water running down the sides and beading on the lids
          vec2 ruv = vUv * vec2(4.0, 2.0);
          float run = texture2D(uNoise, vec2(ruv.x * 2.6, ruv.y * 0.35 + uTime * 0.10 * step(abs(vN.y), 0.5))).g;
          float bead = texture2D(uNoise, ruv * 3.1).b;
          float w = uPWet * vAo;
          alb *= mix(1.0, 0.50 + 0.22 * smoothstep(0.35, 0.65, run), w);
          vec3 n = normalize(vN + vec3(bead - 0.5, 0.0, run - 0.5) * 0.35), v = normalize(vV), r = reflect(-v, n);
          float fr = 0.05 + 0.55 * pow(1.0 - max(dot(n, v), 0.0), 3.0);
          film = skyGrad(r) * fr * w * (0.55 + 0.9 * smoothstep(0.45, 0.7, bead));
          film += uLampCol * lampOn(vLd.z) * pow(max(dot(r, normalize(vLd)), 0.0), 26.0) * w * (90.0 / (dot(vLd, vLd) + 30.0));
        }
        #endif
        vec3 col = alb * (vLight * vAo + vRim) + film;
        #ifdef MIRROR
          col *= 0.8;
        #endif
        col = mix(col, vFog.rgb, vFog.a);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

function rackGeometry(ctx) {
  const { Geo } = ctx.util, S = ctx.consts.STACK;
  const g = new Geo();
  const w = S.rackW / 2, d = S.rackD / 2, y = S.rackY, z = S.rackBack;
  const steel = 0x8f969b, dark = 0x2b2e31, ply = 0x6b5a44;
  g.box(-w, y - 0.022, z - d, w, y - 0.004, z + d, ply);                                   // deck board
  g.box(-w - 0.012, y - 0.034, z - d - 0.012, w + 0.012, y - 0.020, z + d + 0.012, dark);   // frame under it
  // side rails and a rear lip of round bar, on short posts
  for (const sx of [-1, 1]) {
    const x = sx * (w + 0.004);
    g.cyl([x, y + 0.075, z - d], [x, y + 0.075, z + d], 0.011, 0.011, 5, steel, true);
    for (const dz of [-d + 0.02, 0, d - 0.02]) g.cyl([x, y - 0.02, z + dz], [x, y + 0.075, z + dz], 0.009, 0.009, 4, steel, false);
    // struts down to the frame of the scooter
    g.cyl([sx * 0.20, y - 0.03, z + 0.12], [sx * 0.155, 0.63, 0.52], 0.012, 0.012, 5, dark, false);
    g.cyl([sx * 0.20, y - 0.03, z - 0.16], [sx * 0.15, 0.80, 0.56], 0.012, 0.012, 5, dark, false);
    // strap hooks at the rear corners
    g.box(x - 0.012, y - 0.07, z + d - 0.05, x + 0.012, y - 0.02, z + d - 0.02, steel);
  }
  g.cyl([-w, y + 0.045, z + d + 0.004], [w, y + 0.045, z + d + 0.004], 0.010, 0.010, 5, steel, true);
  // back-rest ladder between the rider and the load
  for (const sx of [-1, 1]) g.cyl([sx * 0.20, y - 0.02, z - d - 0.006], [sx * 0.20, y + 0.30, z - d - 0.006], 0.011, 0.011, 5, steel, true);
  for (const yy of [0.12, 0.29]) g.cyl([-0.20, y + yy, z - d - 0.006], [0.20, y + yy, z - d - 0.006], 0.009, 0.009, 4, steel, true);
  // red reflector under the rear lip
  g.emit = 0.10; g.box(-0.11, y - 0.062, z + d + 0.006, 0.11, y - 0.036, z + d + 0.016, 0xc8281a); g.emit = 0;
  return buildGeo(ctx, g);
}

export function create(ctx) {
  const T = ctx.THREE, S = ctx.consts.STACK;
  const [canvas, g2d] = ctx.util.makeCanvas(AW, AH);
  const rng0 = new ctx.util.RNG(7);
  paintAtlas(g2d, rng0, LOADS[LOADS.length - 1], ctx.noise);
  const tex = ctx.util.canvasTex(canvas, { name: 'crates', aniso: 8 });

  // rack
  const rackMat = litMaterial(ctx, { fill: 0.25 });
  const rack = addMesh(ctx, rackGeometry(ctx), rackMat, 5);

  // crates (+ mirrored twin for the wet road on the top tier)
  const base = crateGeometry(T, S);
  const info = new T.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(T.DynamicDrawUsage);
  const tint = new T.InstancedBufferAttribute(new Float32Array(CAP * 3), 3).setUsage(T.DynamicDrawUsage);
  base.setAttribute('aInfo', info); base.setAttribute('aTint', tint);
  const mk = (mirror, order) => {
    const mesh = new T.InstancedMesh(base, crateMaterial(ctx, tex, mirror), CAP);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.frustumCulled = false; mesh.renderOrder = order; mesh.count = 0;
    ctx.scene.add(mesh);
    return mesh;
  };
  const crates = mk(false, 5);
  const mirror = ctx.tier === 'high' ? mk(true, -50) : null;
  if (mirror) mirror.instanceMatrix = crates.instanceMatrix;

  // per crate id: kind, tint, recess. Rebuilt for each order.
  const look = Array.from({ length: CAP }, () => ({ kind: 0, tint: [1, 1, 1], recess: 0.05 }));
  function setLoad(load, seed) {
    const rng = new ctx.util.RNG(seed * 7919 + 13);
    for (let i = 0; i < CAP; i++) {
      const k = load.kinds[i % load.kinds.length], L = look[i];
      L.kind = k;
      if (k === KINDS.plastic) { const c = load.plastic[rng.int(0, load.plastic.length - 1)]; L.tint = [c[0], c[1], c[2]]; }
      else { const t = rng.range(0.86, 1.06), warm = rng.range(-0.04, 0.04); L.tint = [t + warm, t, t - warm]; }
      L.recess = k === KINDS.wood ? 0.050 : k === KINDS.plastic ? 0.060 : 0;
    }
  }
  setLoad(LOADS[LOADS.length - 1], 1);

  const _m = new T.Matrix4(), _a = new T.Matrix4(), _e = new T.Euler();
  const put = (n, id, straps, fade) => {
    const L = look[((id % CAP) + CAP) % CAP], a = info.array, t = tint.array;
    a[n * 4] = L.kind; a[n * 4 + 1] = straps; a[n * 4 + 2] = fade; a[n * 4 + 3] = L.recess;
    t[n * 3] = L.tint[0]; t[n * 3 + 1] = L.tint[1]; t[n * 3 + 2] = L.tint[2];
    _m.toArray(crates.instanceMatrix.array, n * 16);
  };

  return {
    reset(orderInfo) {
      const key = (orderInfo && orderInfo.goods) || '';                    // goods only: customer names hold words like 'Juice'
      const load = LOADS.find((l) => l.re.test(key)) || LOADS[LOADS.length - 1];
      const seed = (orderInfo && orderInfo.orderId) || 1;
      paintAtlas(g2d, new ctx.util.RNG(seed * 31 + 5), load, ctx.noise);
      tex.needsUpdate = true;
      setLoad(load, seed);
    },
    update(state, view) {
      const st = state.stack;
      crates.material.uniforms.uPWet.value = clamp01((state.rain.wetness - 0.35) / 0.65);
      rack.matrix.copy(view.bikeMatrix); rack.visible = true;
      let n = 0;
      const cs = st.crates, top = Math.min(st.count, cs.length) - 1;
      for (let i = 0; i <= top && n < CAP; i++) {
        const c = cs[i];
        _m.copy(view.bikeMatrix);
        _m.multiply(_a.makeTranslation(c.dx, S.rackY + c.dy, S.rackBack - c.ds));
        if (c.yaw) _m.multiply(_a.makeRotationY(-c.yaw));
        if (c.roll) _m.multiply(_a.makeRotationZ(c.roll));
        if (c.pitch) _m.multiply(_a.makeRotationX(-c.pitch));
        put(n++, c.id, i === top ? 2 : 1, 1);
      }
      const fs = st.falling;
      for (let i = 0; i < fs.length && n < CAP; i++) {
        const f = fs[i];
        if (f.alpha <= 0.01) continue;
        const z = view.zOf(f.s);
        _m.makeRotationFromEuler(_e.set(f.rx, f.ry, f.rz)); _m.setPosition(f.x, f.y, z);
        put(n++, f.id, 0, clamp01(f.alpha));
        const lift = clamp01(1 - (f.y - 0.1) / 1.4);
        if (lift > 0) ctx.shadows.add(f.x, z, 0.36, 0.33, f.ry, 0.75 * lift * clamp01(f.alpha));
      }
      crates.count = n; crates.instanceMatrix.needsUpdate = true; info.needsUpdate = true; tint.needsUpdate = true;
      if (mirror) mirror.count = n;
    },
    dispose() {
      disposeAll(ctx, [rack, crates, mirror, rackMat, crates.material, mirror && mirror.material, tex]);
    },
  };
}
