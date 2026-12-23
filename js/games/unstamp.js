// Unstamp: every board is a tile grid whose lit pattern was made by XOR-stamping k rectangles.
// Drag out rectangles to flip tiles back; you get exactly k flips to switch every tile off.
// No timer, three lives for the whole run; running out of flips costs one, except on the one-stamp practice boards.
// Follows the contract in ./registry.js.

import { PALETTE } from '../kit.js';

// ---------- Tuning ----------
// Grids (cols, rows) whenever the 7 x 9 one is not in use, best first: 6 x 8, or a shorter and wider one when the field is
// too short for thumb-sized tiles (small phones, landscape). The first whose tiles reach MIN_TILE wins, else the largest-tiled.
const SMALL_GRIDS = [6, 8, 6, 7, 7, 6, 8, 5, 8, 4];
const MIN_TILE = 36;                        // px
const CRAMPED_TILE = 30;                    // px; a resize that leaves a live board's tiles under this deals it again
const BIG_COLS = 7, BIG_ROWS = 9;           // boards 21+ (only if the tiles stay thumb-sized)
const BIG_FROM_BOARD = 21;
const BIG_MIN_TILE = 40;                    // px; below this the run stays on the small grid
const MAX_CELLS = BIG_COLS * BIG_ROWS;
const MAX_STAMPS = 6;
const LIVES = 3;

// Layout (fractions of the field width w unless noted)
const HINT_TOP_FRAC = 0.07;                 // the shell's "top" hint starts at 7% of the field height...
const HINT_BLOCK_PX = 80;                   // ...and is about this tall; that band is kept free of the board
const BOARD_W_FRAC = 0.90;                  // widest the board may get
const BOTTOM_MARGIN_FRAC = 0.035;           // of h, at least BOTTOM_MARGIN_MIN px: room to drag off the bottom and cancel
const BOTTOM_MARGIN_MIN = 18;
const SLACK_ABOVE = 0.6;                    // spare height goes mostly above the board (thumb reach)
const HEADER_GAP = 0.03;                    // gap between the pip/life row and the board
const TILE_INSET = 0.06;                    // of tile size
const TILE_RADIUS = 0.16;
const TILE_LINE = 2;                        // x s (s = w / 360)
const PIP_R = 0.022, PIP_GAP = 0.015;
const LIFE_SIDE = 0.045, LIFE_GAP = 0.015;
const BOX_LINE = 4;                         // x s
const BOX_RADIUS = 0.2;                     // of tile size
const DOT_R = 0.10;                         // preview dot, of tile size
const CANCEL_REACH = 0.6;                   // tiles outside the board before a drag is cancel-armed...
const CANCEL_EDGE = 6;                      // ...or sooner on a side with less room: the outer px of the gap always arm it
const TAP_SLOP = 0.3, TAP_SLOP_MIN = 12;    // of tile size / px: travel before a press counts as a drag
const CELL_STICK = 0.12;                    // of tile size: how far past a tile edge the box end must go to move on
const INERT_ALPHA = 0.5;                    // box that would do nothing if released (cancel-armed, or still on its first tile)
const OUTLINE_LINE = 3, OUTLINE_UNDER = 7;  // x s; dashed hint / reveal outline and the navy line under it
const OUTLINE_NEST = 2.4;                   // x s; extra inset per nesting level of a hint / reveal outline

// Timing (seconds)
const INTRO_DUR = 0.3;
const CLEAR_DUR = 0.6;
const SHAKE_DUR = 0.3;
const RESTORE_DUR = 0.3;
const HINT_PULSE = 1.5;                     // a hint outline pulses this long, then holds steady until the next flip
const REVEAL_STEP = 0.35;
const REVEAL_HOLD = 1.2;
const REVEAL_FILL = 0.3;                    // peak alpha of the wash that marks each stamp as it is revealed
const END_DELAY = 0.3;                      // sheet delay after the reveal has already been held
const FLIP_HALF = 0.045;                    // squash to nothing, swap, grow back
const FLIP_DUR = FLIP_HALF * 2;
const WAVE_STEP = 0.022;                    // per cell of Manhattan distance from the anchor
const FLASH_LEAD = 0.10;                    // the clear flash trails the flip wave by this much
const FLASH_DUR = 0.08;
const PIP_POP_DUR = 0.1, PIP_POP_SCALE = 1.4;
const CLEAN_STATUS_DUR = 0.8;
const SHAKE_AMP = 6;                        // x s
const SHAKE_HZ = 13;                        // not a divisor of 60: the rattle survives 20, 30 and 60 fps sampling
const LIFE_POP_DUR = 0.4, LIFE_POP_SCALE = 1.6, LIFE_FLASH_DUR = 0.18;
const CALLOUT_DUR = 1.1;
const DEMO_CYCLE = 2.8;                     // ready-state ghost drag

// Generation
const ROLL_TRIES = 300;
const STAMP_MAX_COVER = 0.6;
const MIN_LIT = 8;
const FREE_STAMPS = 1;                      // boards with this many stamps are practice: a miss costs no life
const FLAT_UNTIL_BOARD = 4;                 // the first two-stamp boards never overlap (L and T shapes)

const stampsFor = (board) => (board <= 2 ? 1 : board <= 6 ? 2 : board <= 12 ? 3 : board <= 20 ? 4 : board <= 30 ? 5 : 6);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Adds a rounded-rectangle subpath (no beginPath, so many can share one fill or stroke).
function roundRect(g, x, y, w, h, r) {
  if (r > w / 2) r = w / 2;
  if (r > h / 2) r = h / 2;
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// Tile size for a grid of cols x rows in a field of w x h: everything below the hint band, minus the header row.
function tileSize(w, h, cols, rows) {
  const band = HINT_TOP_FRAC * h + HINT_BLOCK_PX;
  const header = (2 * PIP_R + HEADER_GAP) * w;
  const margin = Math.max(BOTTOM_MARGIN_MIN, BOTTOM_MARGIN_FRAC * h);
  return Math.max(4, Math.min((BOARD_W_FRAC * w) / cols, (h - margin - band - header) / rows));
}

export default {
  id: 'unstamp',
  title: 'Unstamp',
  tagline: 'Undo the overlapping stamps',
  hint: 'Drag a box to flip all off',
  hintAt: 'top',
  accent: '#7ef0c5',

  // Menu emblem: two overlapping stamps on a 4x4 grid, boxed and flipped off one after the other.
  // t = 0 (reduced motion) shows the box sitting on the first stamp.
  icon(g, size, t) {
    const n = 4;
    const pad = size * 0.1;
    const ts = (size - 2 * pad) / n;
    const inset = ts * 0.09;
    const u = (t + 1) % 4.4;
    g.lineJoin = 'round';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const inA = c <= 2 && r <= 1;           // stamp A: 3x2 top-left
        const inB = c >= 1 && r >= 1;           // stamp B: 3x3 bottom-right
        const relight = 3.7 + (c + r) * 0.06;   // the pattern comes back in a diagonal wave
        let lit = inA !== inB;
        let since = 9;                           // seconds since this tile last flipped
        if (u < relight) {
          if (inA && u >= 1.4) { lit = !lit; since = u - 1.4; }
          if (inB && u >= 2.8) { lit = !lit; since = u - 2.8; }
        } else if (lit) since = u - relight;
        // The flip squashes for 0.1 s before the swap and grows for 0.1 s after it.
        let sy = 1;
        if (since < 0.1) sy = since / 0.1;
        else if (u < relight) {
          const next = inA && u < 1.4 ? 1.4 - u : inB && u < 2.8 ? 2.8 - u : 9;
          if (next < 0.1) sy = next / 0.1;
        } else if (!lit && inA !== inB && relight - u < 0.1 && relight - u > 0) sy = (relight - u) / 0.1;
        const hh = (ts - 2 * inset) * sy;
        if (hh < 0.6) continue;
        const x = pad + c * ts + inset;
        const y = pad + r * ts + ts / 2 - hh / 2;
        g.beginPath();
        roundRect(g, x, y, ts - 2 * inset, hh, ts * 0.2);
        if (lit) { g.fillStyle = PALETTE.mint; g.fill(); }
        else { g.strokeStyle = PALETTE.cobalt; g.lineWidth = size * 0.03; g.stroke(); }
      }
    }
    // The drag box: grows over stamp A, then over stamp B.
    let c0 = -1, r0 = 0, c1 = 0, r1 = 0;
    if (u >= 0.3 && u < 1.4) {
      const p = clamp((u - 0.3) / 0.6, 0, 1);
      c0 = 0; r0 = 0; c1 = Math.round(p * 2); r1 = Math.round(p);
    } else if (u >= 1.8 && u < 2.8) {
      const p = clamp((u - 1.8) / 0.6, 0, 1);
      c0 = 1; r0 = 1; c1 = 1 + Math.round(p * 2); r1 = 1 + Math.round(p * 2);
    }
    if (c0 >= 0) {
      g.strokeStyle = PALETTE.white;
      g.lineWidth = size * 0.05;
      g.beginPath();
      roundRect(g, pad + c0 * ts, pad + r0 * ts, (c1 - c0 + 1) * ts, (r1 - r0 + 1) * ts, ts * 0.26);
      g.stroke();
    }
  },

  create(api) {
    const pal = api.colors;

    // ----- Board (cell index = r * cols + c) -----
    let cols = SMALL_GRIDS[0], rows = SMALL_GRIDS[1], cells = cols * rows;
    const grid = new Uint8Array(MAX_CELLS);        // logical state, changes instantly at commit
    const orig = new Uint8Array(MAX_CELLS);        // the pattern as generated, for restores
    const vis = new Uint8Array(MAX_CELLS);         // what is painted; catches up through flip animations
    const flipOn = new Uint8Array(MAX_CELLS);
    const flipT = new Float32Array(MAX_CELLS);     // < 0 while waiting for the wave to arrive
    const stamps = new Int8Array(MAX_STAMPS * 4);  // x0, y0, x1, y1 on the vertex lattice (x1, y1 exclusive as cells)
    let k = 1;
    let cramped = false;                           // the field changed size under a live run and left small tiles

    // Generator scratch
    const depth = new Uint8Array(MAX_CELLS);
    const lattice = new Uint8Array((BIG_COLS + 1) * (BIG_ROWS + 1));

    // ----- Run state -----
    let board = 1, score = 0, lives = LIVES, pips = 1, missesOnBoard = 0;
    let phase = 'play';                            // intro | play | clear | miss | reveal | ended
    let phaseT = 0;
    let restored = false;                          // miss / reveal: has the pattern been put back yet
    let cleanClear = false;
    let waveC = 0, waveR = 0;                      // anchor of the last commit; the clear flash radiates from it
    let ended = false;                             // api.end() has been called
    let started = false;                           // false until the first touch (ready state)
    let clock = 0;
    let demoShift = 0;                             // keeps the ghost drag in step when it moves from wall clock to game clock
    let cleanT = 0;
    let hintN = 0, hintAge = 0;                    // stamp outlines shown after a miss, until the next flip
    let popIdx = -1, popT = 0;
    let lifeT = 9;                                 // seconds since a life was last lost
    let announced = false;                         // reveal: the "The stamps" callout is up
    let calloutText = '', calloutT = 0, calloutMint = false, calloutHold = false;
    let statusKey = -1;

    // px, py: where the thumb went down. live: it has travelled far enough to be a drag rather than a tap.
    const drag = { on: false, ac: 0, ar: 0, ec: 0, er: 0, armed: false, live: false, px: 0, py: 0 };
    const sameTile = () => drag.ec === drag.ac && drag.er === drag.ar;

    // ----- Layout cache (pure function of w, h and the grid; not game state) -----
    const L = { w: 0, h: 0, cols: 0, rows: 0, s: 1, ts: 40, bx: 0, by: 0, bw: 0, bh: 0, headY: 0, bandMid: 0, font: '',
      reachX: 0, reachTop: 0, reachBottom: 0 };
    const DASH = [8, 6];
    const SOLID = [];

    function layout(w, h) {
      if (w === L.w && h === L.h && cols === L.cols && rows === L.rows) return;
      L.w = w; L.h = h; L.cols = cols; L.rows = rows;
      L.s = w / 360;
      const band = HINT_TOP_FRAC * h + HINT_BLOCK_PX;
      const header = (2 * PIP_R + HEADER_GAP) * w;
      const margin = Math.max(BOTTOM_MARGIN_MIN, BOTTOM_MARGIN_FRAC * h);
      L.ts = tileSize(w, h, cols, rows);
      L.bw = L.ts * cols;
      L.bh = L.ts * rows;
      const slack = Math.max(0, h - margin - band - header - L.bh);
      L.bx = (w - L.bw) / 2;
      L.by = band + header + slack * SLACK_ABOVE;
      L.headY = L.by - (HEADER_GAP + PIP_R) * w;
      L.bandMid = (L.headY - PIP_R * w) * 0.56;
      L.font = api.display(Math.round(clamp(22 * L.s, 18, 30)));
      DASH[0] = L.ts * 0.22;
      DASH[1] = L.ts * 0.16;
      // How far past each board edge the thumb must go to arm a cancel. The shell clamps the pointer to the field, so
      // the reach never exceeds the room on that side: a thumb that leaves the field always arms it.
      const far = CANCEL_REACH * L.ts;
      const reach = (gap) => Math.min(far, Math.max(gap - CANCEL_EDGE, gap / 2));
      L.reachX = reach(L.bx);
      L.reachTop = reach(L.by);
      L.reachBottom = reach(h - L.by - L.bh);
    }

    // ----- Board generation -----
    const randInt = (n) => Math.min(n - 1, (api.rand() * n) | 0);

    function touching(a, b) {
      const ax0 = stamps[a * 4], ay0 = stamps[a * 4 + 1], ax1 = stamps[a * 4 + 2], ay1 = stamps[a * 4 + 3];
      const bx0 = stamps[b * 4], by0 = stamps[b * 4 + 1], bx1 = stamps[b * 4 + 2], by1 = stamps[b * 4 + 3];
      const xLap = Math.min(ax1, bx1) - Math.max(ax0, bx0);
      const yLap = Math.min(ay1, by1) - Math.max(ay0, by0);
      // Overlap, or a shared edge segment of positive length (a touching corner does not count).
      return (xLap > 0 && yLap >= 0) || (yLap > 0 && xLap >= 0);
    }

    // One attempt. tier 0 = every rule; 1 drops the isolated-tile rule; 2 also drops the depth rule;
    // 3 (emergency) keeps only the two rules that are never dropped: distinct corners and stamp sizes.
    function roll(tier) {
      const minSide = board === 1 ? 3 : board <= 12 ? 2 : 1;
      const maxArea = STAMP_MAX_COVER * cells;
      const lw = cols + 1;
      lattice.fill(0);
      for (let i = 0; i < k; i++) {
        let placed = false;
        for (let a = 0; a < 24 && !placed; a++) {
          let x0 = randInt(cols + 1), x1 = randInt(cols + 1), y0 = randInt(rows + 1), y1 = randInt(rows + 1);
          if (x0 > x1) { const t = x0; x0 = x1; x1 = t; }
          if (y0 > y1) { const t = y0; y0 = y1; y1 = t; }
          const area = (x1 - x0) * (y1 - y0);
          if (x1 - x0 < minSide || y1 - y0 < minSide || area < 2 || area > maxArea) continue;
          // Rule 1: all 4k corners are distinct lattice points. This is what makes k flips the exact minimum.
          const p0 = y0 * lw + x0, p1 = y0 * lw + x1, p2 = y1 * lw + x0, p3 = y1 * lw + x1;
          if (lattice[p0] | lattice[p1] | lattice[p2] | lattice[p3]) continue;
          lattice[p0] = lattice[p1] = lattice[p2] = lattice[p3] = 1;
          stamps[i * 4] = x0; stamps[i * 4 + 1] = y0; stamps[i * 4 + 2] = x1; stamps[i * 4 + 3] = y1;
          placed = true;
        }
        if (!placed) return false;
      }

      // Rule 3: the stamps form one connected group (flood from stamp 0 over a bitmask).
      if (k > 1 && tier < 3) {
        let seen = 1, grew = true;
        while (grew) {
          grew = false;
          for (let i = 0; i < k; i++) {
            if (!(seen & (1 << i))) continue;
            for (let j = 0; j < k; j++) {
              if (!(seen & (1 << j)) && touching(i, j)) { seen |= 1 << j; grew = true; }
            }
          }
        }
        if (seen !== (1 << k) - 1) return false;
      }

      depth.fill(0);
      for (let i = 0; i < k; i++) {
        for (let r = stamps[i * 4 + 1]; r < stamps[i * 4 + 3]; r++) {
          for (let c = stamps[i * 4]; c < stamps[i * 4 + 2]; c++) depth[r * cols + c]++;
        }
      }
      const maxDepth = board <= FLAT_UNTIL_BOARD ? 1 : board <= 12 ? 2 : 3;
      let lit = 0, lonely = 0;
      for (let i = 0; i < cells; i++) {
        if (tier < 2 && depth[i] > maxDepth) return false;                 // rule 4
        if (!(depth[i] & 1)) continue;
        lit++;
        const c = i % cols, r = (i / cols) | 0;
        const near = (c > 0 && (depth[i - 1] & 1)) || (c < cols - 1 && (depth[i + 1] & 1))
          || (r > 0 && (depth[i - cols] & 1)) || (r < rows - 1 && (depth[i + cols] & 1));
        if (!near) lonely++;
      }
      if (tier < 3 && lit < MIN_LIT) return false;                         // rule 5 (board 1 is >= 9 by size)
      if (tier < 1 && lonely > (board <= 20 ? 1 : 2)) return false;        // rule 6
      return lit > 0;
    }

    // The grid for the current board number and field size.
    function pickGrid() {
      if (board >= BIG_FROM_BOARD && tileSize(api.w, api.h, BIG_COLS, BIG_ROWS) >= BIG_MIN_TILE) {
        cols = BIG_COLS; rows = BIG_ROWS;
      } else {
        let best = 0;
        for (let i = 0; i < SMALL_GRIDS.length; i += 2) {
          const ts = tileSize(api.w, api.h, SMALL_GRIDS[i], SMALL_GRIDS[i + 1]);
          if (ts > best) { best = ts; cols = SMALL_GRIDS[i]; rows = SMALL_GRIDS[i + 1]; }
          if (ts >= MIN_TILE) break;
        }
      }
      cells = cols * rows;
    }

    function generate() {
      k = stampsFor(board);
      pickGrid();

      let ok = false;
      for (let tier = 0; tier < 3 && !ok; tier++) {
        for (let n = 0; n < ROLL_TRIES && !ok; n++) ok = roll(tier);
      }
      for (let n = 0; n < 4000 && !ok; n++) ok = roll(3);
      if (!ok) {
        // Never reached in practice: 1x2 stamps side by side, every other one a row lower, share no corner on any grid.
        for (let i = 0; i < k; i++) {
          stamps[i * 4] = i; stamps[i * 4 + 1] = i & 1; stamps[i * 4 + 2] = i + 1; stamps[i * 4 + 3] = (i & 1) + 2;
        }
      }

      // Largest first: that is the order hints and the end reveal use.
      for (let i = 1; i < k; i++) {
        for (let j = i; j > 0 && stampArea(j) > stampArea(j - 1); j--) {
          for (let q = 0; q < 4; q++) {
            const t = stamps[j * 4 + q]; stamps[j * 4 + q] = stamps[(j - 1) * 4 + q]; stamps[(j - 1) * 4 + q] = t;
          }
        }
      }

      grid.fill(0);
      for (let i = 0; i < k; i++) {
        for (let r = stamps[i * 4 + 1]; r < stamps[i * 4 + 3]; r++) {
          for (let c = stamps[i * 4]; c < stamps[i * 4 + 2]; c++) grid[r * cols + c] ^= 1;
        }
      }
      orig.set(grid);
      pips = k;
      missesOnBoard = 0;
      hintN = 0; hintAge = 0;
      popIdx = -1;
      drag.on = false;
    }

    const stampArea = (i) => (stamps[i * 4 + 2] - stamps[i * 4]) * (stamps[i * 4 + 3] - stamps[i * 4 + 1]);

    // ----- Flip animation -----
    // A flip is cosmetic: at its midpoint the tile simply adopts whatever the logical grid says by then.
    function flip(i, delay) {
      if (!flipOn[i]) { flipOn[i] = 1; flipT[i] = -delay; }
      else if (flipT[i] >= FLIP_HALF) flipT[i] = -delay;          // already swapped: run another one
      else if (flipT[i] < -delay) flipT[i] = -delay;              // still waiting: do not make it wait longer
    }

    // Bring the painted board to the logical grid with a diagonal wave from the top-left, lasting `dur`.
    function waveToGrid(dur) {
      const span = Math.max(1, cols + rows - 2);
      for (let i = 0; i < cells; i++) {
        // A tile that has not reached its midpoint yet will pick up the new state by itself.
        if (vis[i] !== grid[i] && (!flipOn[i] || flipT[i] >= FLIP_HALF)) {
          flip(i, ((i % cols) + ((i / cols) | 0)) / span * (dur - FLIP_DUR));
        }
      }
    }

    // ----- Status line -----
    function syncStatus() {
      let kind = 3, a = board, b = k;
      if (drag.on && (drag.armed || (drag.live && sameTile()))) { kind = 4; a = 0; b = 0; }
      else if (drag.on && !sameTile()) { kind = 0; a = Math.abs(drag.ec - drag.ac) + 1; b = Math.abs(drag.er - drag.ar) + 1; }
      else if (cleanT > 0) { kind = 1; a = 0; b = 0; }
      else if (lives === 1) { kind = 2; b = 0; }
      const key = kind * 1e6 + a * 100 + b;
      if (key === statusKey) return;
      statusKey = key;
      api.setStatus(kind === 0 ? `${a}x${b}`
        : kind === 4 ? 'Let go to cancel'
        : kind === 1 ? 'Clean +1'
        : kind === 2 ? `Board ${board} - last life`
        : `Board ${board} - ${k} ${k === 1 ? 'stamp' : 'stamps'}`);
    }

    // hold = stays up until the next callout or reset
    function callout(text, mint, hold) {
      calloutText = text; calloutT = 0; calloutMint = mint; calloutHold = !!hold;
    }

    // ----- Rules -----
    function commit() {
      const c0 = Math.min(drag.ac, drag.ec), c1 = Math.max(drag.ac, drag.ec);
      const r0 = Math.min(drag.ar, drag.er), r1 = Math.max(drag.ar, drag.er);
      let lit = 0;
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const i = r * cols + c;
          grid[i] ^= 1;
          flip(i, WAVE_STEP * (Math.abs(c - drag.ac) + Math.abs(r - drag.ar)));
        }
      }
      for (let i = 0; i < cells; i++) lit += grid[i];
      waveC = drag.ac; waveR = drag.ar;
      pips--;
      popIdx = pips; popT = 0;
      hintN = 0;                                     // the outlines were for this flip; the pattern is different now

      const missed = lit > 0 && pips === 0;
      if (!missed) {                                 // the rising commit cue never plays over the miss cue
        api.tone(440, 0.04, { type: 'triangle', vol: 0.14 });
        api.tone(554, 0.04, { type: 'triangle', vol: 0.14, delay: 0.04 });
        api.tone(659, 0.04, { type: 'triangle', vol: 0.14, delay: 0.08 });
      }
      if (lit === 0) {
        phase = 'clear'; phaseT = 0;
        cleanClear = missesOnBoard === 0;
        api.tone(523, 0.07, { type: 'triangle', vol: 0.18, delay: 0.12 });
        api.tone(659, 0.07, { type: 'triangle', vol: 0.18, delay: 0.19 });
        api.tone(784, 0.07, { type: 'triangle', vol: 0.18, delay: 0.26 });
        if (cleanClear) api.tone(1047, 0.1, { type: 'triangle', vol: 0.18, delay: 0.33 });
        api.buzz(20);
      } else if (missed) {
        missesOnBoard++;
        restored = false;
        phaseT = 0;
        if (k > FREE_STAMPS) { lives--; lifeT = 0; }  // one-stamp boards are practice: put back, outlined, no life lost
        api.tone(330, 0.12, { type: 'square', vol: 0.12 });
        api.tone(220, 0.12, { type: 'square', vol: 0.12, delay: 0.12 });
        api.buzz(40);
        callout('Out of flips', false);
        if (lives > 0) {
          phase = 'miss';
        } else {
          phase = 'reveal';
          announced = false;
          api.tone(220, 0.18, { type: 'square', vol: 0.14, delay: 0.3 });
          api.tone(110, 0.18, { type: 'square', vol: 0.14, delay: 0.48 });
        }
      } else {
        api.buzz(8);
      }
    }

    function nextBoard() {
      const gain = k + (cleanClear ? 1 : 0);
      score += gain;
      api.setScore(score);
      if (cleanClear) cleanT = CLEAN_STATUS_DUR;
      callout(`+${gain}`, true);
      board++;
      generate();
      // The cleared board is already dark, so the new pattern can flip on over it.
      vis.fill(0);
      flipOn.fill(0);
      phase = 'intro'; phaseT = 0;
      waveToGrid(INTRO_DUR);
    }

    // The field shrank under a live board (the phone was turned): deal this board again on a grid that fits it.
    // Nothing is lost but the flips already made on it.
    function redeal() {
      const c = cols, r = rows;
      pickGrid();
      if (cols === c && rows === r) return;
      generate();
      vis.fill(0);
      flipOn.fill(0);
      phase = 'intro'; phaseT = 0;
      waveToGrid(INTRO_DUR);
    }

    function restore() {
      restored = true;
      grid.set(orig);
      waveToGrid(RESTORE_DUR);
      if (phase === 'miss') pips = k;
      popIdx = -1;
    }

    // ----- Pointer -----
    // The cell under x along one axis, sticking to `cur` until the thumb is clearly past that tile's edge, so the box
    // does not flicker on a boundary and the small slide of a lifting thumb cannot change it.
    function stickyCell(pos, cur, n) {
      const f = pos / L.ts;
      if (f >= cur - CELL_STICK && f < cur + 1 + CELL_STICK) return cur;
      return clamp(Math.floor(f), 0, n - 1);
    }

    function aim(x, y) {
      layout(api.w, api.h);
      if (!drag.live) {
        // Still a tap: the box stays on its first tile, where letting go does nothing.
        const dx = x - drag.px, dy = y - drag.py, need = Math.max(TAP_SLOP_MIN, TAP_SLOP * L.ts);
        if (dx * dx + dy * dy < need * need) return;
        drag.live = true;
      }
      if (x < L.bx - L.reachX || x > L.bx + L.bw + L.reachX || y < L.by - L.reachTop || y > L.by + L.bh + L.reachBottom) {
        drag.armed = true;
        return;
      }
      const c = stickyCell(x - L.bx, drag.ec, cols);
      const r = stickyCell(y - L.by, drag.er, rows);
      const changed = drag.armed || c !== drag.ec || r !== drag.er;
      drag.armed = false;
      drag.ec = c; drag.er = r;
      if (changed) {
        const n = (Math.abs(c - drag.ac) + 1) * (Math.abs(r - drag.ar) + 1);
        api.tone(Math.min(1200, 500 + 20 * n), 0.012, { type: 'sine', vol: 0.05 });
      }
    }

    function begin() {
      if (started) return;
      started = true;
      demoShift = (performance.now() / 1000) % DEMO_CYCLE;
    }

    function pointer(type, x, y) {
      begin();
      if (ended) return;
      if (type === 'down') {
        // A press during the 0.3 s intro wave is kept (it cannot commit until the wave ends) so an eager thumb is not ignored.
        if (drag.on || (phase !== 'play' && phase !== 'intro')) return;
        layout(api.w, api.h);
        if (x < L.bx || x >= L.bx + L.bw || y < L.by || y >= L.by + L.bh) return;
        drag.on = true;
        drag.armed = false;
        drag.live = false;
        drag.px = x; drag.py = y;
        drag.ac = drag.ec = clamp(Math.floor((x - L.bx) / L.ts), 0, cols - 1);
        drag.ar = drag.er = clamp(Math.floor((y - L.by) / L.ts), 0, rows - 1);
        api.tone(520, 0.012, { type: 'sine', vol: 0.05 });
      } else if (!drag.on) {
        return;
      } else if (type === 'move') {
        aim(x, y);
      } else if (type === 'up') {
        aim(x, y);
        drag.on = false;
        if (drag.armed) { /* dragged off the board: nothing happens */ }
        else if (phase !== 'play' || sameTile()) {
          api.tone(200, 0.02, { type: 'sine', vol: 0.08 });        // same tile (or too early): no flip, no pip spent
        } else commit();
      } else {
        drag.on = false;                                            // cancel
      }
      syncStatus();
    }

    // ----- Simulation -----
    function update(dt) {
      begin();
      clock += dt;
      for (let i = 0; i < cells; i++) {
        if (!flipOn[i]) continue;
        const before = flipT[i];
        const now = before + dt;
        flipT[i] = now;
        if (before < FLIP_HALF && now >= FLIP_HALF) vis[i] = grid[i];
        if (now >= FLIP_DUR) flipOn[i] = 0;
      }
      if (popIdx >= 0) { popT += dt; if (popT >= PIP_POP_DUR) popIdx = -1; }
      if (cleanT > 0) cleanT -= dt;
      hintAge += dt;
      lifeT += dt;
      if (calloutText) { calloutT += dt; if (calloutT >= CALLOUT_DUR && !calloutHold) calloutText = ''; }

      phaseT += dt;
      if (cramped && phase === 'play' && !drag.on) {
        cramped = false;
        layout(api.w, api.h);
        if (L.ts < CRAMPED_TILE) redeal();
      }
      if (phase === 'intro') {
        if (phaseT >= INTRO_DUR) { phase = 'play'; phaseT = 0; }
      } else if (phase === 'clear') {
        if (phaseT >= CLEAR_DUR) nextBoard();
      } else if (phase === 'miss') {
        if (!restored && phaseT >= SHAKE_DUR) restore();
        if (phaseT >= SHAKE_DUR + RESTORE_DUR) {
          phase = 'play'; phaseT = 0;
          // Largest stamps first, never the whole answer - except on a practice board, where the answer is the lesson.
          hintN = k <= FREE_STAMPS ? k : Math.min(missesOnBoard, k - 1);
          hintAge = 0;
        }
      } else if (phase === 'reveal') {
        if (!restored && phaseT >= SHAKE_DUR) restore();
        if (!announced && phaseT >= SHAKE_DUR + RESTORE_DUR) { announced = true; callout('The stamps', false, true); }
        if (phaseT >= SHAKE_DUR + RESTORE_DUR + REVEAL_STEP * k + REVEAL_HOLD) {
          phase = 'ended';
          if (!ended) {
            ended = true;
            api.end({ headline: `Stumped on board ${board}`, delay: END_DELAY });
          }
        }
      }
      syncStatus();
    }

    // ----- Drawing -----
    function drawTile(g, i, x, lit, sy, lineW) {
      const ts = L.ts;
      const inset = ts * TILE_INSET + (lit ? 0 : lineW / 2);      // the stroke stays inside the lit footprint
      const side = ts - 2 * inset;
      const hh = side * sy;
      if (hh < 0.5) return;
      const y = L.by + ((i / cols) | 0) * ts + ts / 2 - hh / 2;
      roundRect(g, x + (i % cols) * ts + inset, y, side, hh, ts * TILE_RADIUS);
    }

    function stampPath(g, i, m) {
      const ts = L.ts;
      g.beginPath();
      roundRect(g, L.bx + stamps[i * 4] * ts + m, L.by + stamps[i * 4 + 1] * ts + m,
        (stamps[i * 4 + 2] - stamps[i * 4]) * ts - 2 * m, (stamps[i * 4 + 3] - stamps[i * 4 + 1]) * ts - 2 * m, ts * BOX_RADIUS);
    }

    // Dashed off-white over a solid navy line, so the outline reads on lit tiles as well as on the dark field.
    function drawStampOutline(g, i, alpha) {
      if (alpha <= 0) return;
      // Stamps may share an edge line, so each outline sits at one of three depths and they nest instead of merging.
      stampPath(g, i, (1.5 + OUTLINE_NEST * (i % 3)) * L.s);
      g.globalAlpha = alpha;
      g.setLineDash(SOLID);
      g.strokeStyle = pal.navy;
      g.lineWidth = OUTLINE_UNDER * L.s;
      g.stroke();
      g.setLineDash(DASH);
      g.strokeStyle = pal.white;
      g.lineWidth = OUTLINE_LINE * L.s;
      g.stroke();
    }

    // The selection box over cells (c0, r0)..(c1, r1), with a preview dot on every covered tile.
    // inert = letting go now would flip nothing: dashed, dimmed, no dots.
    function drawBox(g, c0, r0, c1, r1, alpha, armed) {
      const ts = L.ts;
      g.globalAlpha = armed ? INERT_ALPHA * alpha : alpha;
      g.strokeStyle = pal.white;
      g.lineWidth = BOX_LINE * L.s;
      g.setLineDash(armed ? DASH : SOLID);
      g.beginPath();
      roundRect(g, L.bx + c0 * ts, L.by + r0 * ts, (c1 - c0 + 1) * ts, (r1 - r0 + 1) * ts, ts * BOX_RADIUS);
      g.stroke();
      g.setLineDash(SOLID);
      if (armed) { g.globalAlpha = 1; return; }
      const rad = ts * DOT_R;
      for (let pass = 0; pass < 2; pass++) {           // 0: off-white dots on unlit tiles, 1: navy dots on lit tiles
        g.fillStyle = pass ? pal.navy : pal.white;
        g.beginPath();
        for (let r = r0; r <= r1; r++) {
          for (let c = c0; c <= c1; c++) {
            if (grid[r * cols + c] !== pass) continue;
            const x = L.bx + (c + 0.5) * ts, y = L.by + (r + 0.5) * ts;
            g.moveTo(x + rad, y);
            g.arc(x, y, rad, 0, Math.PI * 2);
          }
        }
        g.fill();
      }
      g.globalAlpha = 1;
    }

    // Until the first flip of a run: a ghost thumb drags the box across the single stamp of board 1, again and again.
    // Runs off the wall clock in the ready state, because update() is not called before the first touch, and off the
    // game clock after it, so it freezes with a pause.
    function drawDemo(g) {
      const c0 = stamps[0], r0 = stamps[1], c1 = stamps[2] - 1, r1 = stamps[3] - 1;
      const ts = L.ts;
      let p = 1, alpha = 0.9;
      if (!api.reducedMotion) {
        const u = (started ? demoShift + clock : performance.now() / 1000) % DEMO_CYCLE;
        p = clamp((u - 0.35) / 1.2, 0, 1);
        p = p * p * (3 - 2 * p);
        alpha = 0.9 * clamp(u / 0.2, 0, 1) * clamp((DEMO_CYCLE - u) / 0.45, 0, 1);
      }
      const fx = c0 + (c1 - c0) * p, fy = r0 + (r1 - r0) * p;
      drawBox(g, c0, r0, Math.round(fx), Math.round(fy), alpha, false);
      const x = L.bx + (fx + 0.5) * ts, y = L.by + (fy + 0.5) * ts;
      g.beginPath();
      g.arc(x, y, ts * 0.36, 0, Math.PI * 2);
      g.globalAlpha = alpha * 0.3;
      g.fillStyle = pal.white;
      g.fill();
      g.globalAlpha = alpha;
      g.strokeStyle = pal.white;
      g.lineWidth = 2 * L.s;
      g.stroke();
      g.globalAlpha = 1;
    }

    function draw(g, w, h) {
      layout(w, h);
      const s = L.s, ts = L.ts;
      const calm = api.reducedMotion;
      const lineW = TILE_LINE * s;
      const missing = (phase === 'miss' || phase === 'reveal') && phaseT < SHAKE_DUR;
      g.lineJoin = 'round';
      g.lineCap = 'butt';

      // Lit tiles rattle sideways right after a miss.
      let shake = 0;
      if (missing && !calm) {
        shake = SHAKE_AMP * s * (1 - 0.6 * phaseT / SHAKE_DUR) * ((Math.floor(phaseT * SHAKE_HZ * 2) & 1) ? 1 : -1);
      }

      // Resting tiles in two batches, then the few that are mid-flip one by one.
      g.strokeStyle = pal.cobalt;
      g.lineWidth = lineW;
      g.beginPath();
      for (let i = 0; i < cells; i++) if (!flipOn[i] && !vis[i]) drawTile(g, i, L.bx, false, 1, lineW);
      g.stroke();

      g.fillStyle = pal.mint;
      if (missing && calm) g.globalAlpha = 0.55;       // reduced motion: dim instead of shaking
      g.beginPath();
      for (let i = 0; i < cells; i++) if (!flipOn[i] && vis[i]) drawTile(g, i, L.bx + shake, true, 1, lineW);
      g.fill();
      g.globalAlpha = 1;

      for (let i = 0; i < cells; i++) {
        if (!flipOn[i]) continue;
        const t = flipT[i];
        const sy = t < 0 ? 1 : t < FLIP_HALF ? 1 - t / FLIP_HALF : (t - FLIP_HALF) / FLIP_HALF;
        g.beginPath();
        drawTile(g, i, L.bx + (vis[i] ? shake : 0), !!vis[i], sy, lineW);
        if (vis[i]) g.fill(); else g.stroke();
      }

      // Clear: every tile flashes off-white once, in the same wave order as the flip that finished the board.
      if (phase === 'clear') {
        g.fillStyle = pal.white;
        g.strokeStyle = pal.white;
        g.beginPath();
        for (let i = 0; i < cells; i++) {
          const d = FLASH_LEAD + WAVE_STEP * (Math.abs((i % cols) - waveC) + Math.abs(((i / cols) | 0) - waveR));
          if (phaseT >= d && phaseT < d + FLASH_DUR) drawTile(g, i, L.bx, !calm, 1, lineW);
        }
        if (calm) g.stroke(); else g.fill();           // reduced motion: outlines brighten, nothing fills
        g.strokeStyle = pal.cobalt;
      }

      // Stamp outlines: hints after a miss (until the next flip), or the full answer at the end of the run.
      if (phase === 'reveal' || phase === 'ended') {
        const t0 = SHAKE_DUR + RESTORE_DUR;
        for (let i = 0; i < k; i++) {
          const age = phase === 'ended' ? 9 : phaseT - t0 - REVEAL_STEP * i;
          if (age <= 0) continue;
          if (age < REVEAL_STEP) {                     // a wash over the newest stamp, so each can be told apart
            stampPath(g, i, 0);
            g.globalAlpha = REVEAL_FILL * (calm ? 0.6 : 1 - age / REVEAL_STEP);
            g.fillStyle = pal.white;
            g.fill();
          }
          drawStampOutline(g, i, clamp(age / 0.18, 0, 1));
        }
        g.setLineDash(SOLID);
        g.globalAlpha = 1;
      } else if (hintN > 0 && phase === 'play') {
        const swing = calm ? 0 : 0.2 * clamp((HINT_PULSE - hintAge) / 0.4, 0, 1) * Math.sin(hintAge * Math.PI * 4);
        const a = (0.8 + swing) * clamp(hintAge / 0.2, 0, 1);
        for (let i = 0; i < hintN; i++) drawStampOutline(g, i, a);
        g.setLineDash(SOLID);
        g.globalAlpha = 1;
      }

      if (drag.on) {
        drawBox(g, Math.min(drag.ac, drag.ec), Math.min(drag.ar, drag.er),
          Math.max(drag.ac, drag.ec), Math.max(drag.ar, drag.er), 1, drag.armed || sameTile());
      } else if (board === 1 && pips === k && missesOnBoard === 0 && phase === 'play') {
        drawDemo(g);                                   // nothing has been flipped yet: keep showing how
      }

      // Flip pips, left-aligned to the board.
      const pr = PIP_R * w;
      for (let i = 0; i < k; i++) {
        const cx = L.bx + pr + i * (2 * pr + PIP_GAP * w);
        const grow = i === popIdx ? 1 + (PIP_POP_SCALE - 1) * (1 - popT / PIP_POP_DUR) : 1;
        g.beginPath();
        if (i < pips) {
          g.arc(cx, L.headY, pr, 0, Math.PI * 2);
          g.fillStyle = pal.white;
          g.fill();
        } else {
          g.arc(cx, L.headY, (pr - lineW / 2) * grow, 0, Math.PI * 2);
          g.strokeStyle = pal.cobalt;
          g.lineWidth = lineW;
          g.stroke();
        }
      }

      // Life marks, right-aligned to the board. The last one beats once a second; one just lost pops off-white first.
      const side = LIFE_SIDE * w, step = side + LIFE_GAP * w;
      for (let i = 0; i < LIVES; i++) {
        const cx = L.bx + L.bw - side / 2 - (LIVES - 1 - i) * step;
        const lost = i === lives && lifeT < LIFE_POP_DUR;
        g.beginPath();
        if (i < lives || (lost && lifeT < LIFE_FLASH_DUR)) {
          const beat = lost ? (calm ? 1 : 1 + (LIFE_POP_SCALE - 1) * (1 - lifeT / LIFE_POP_DUR))
            : lives === 1 && !calm ? 1 + 0.18 * Math.sin(clock * Math.PI * 2) : 1;
          const half = (side / 2) * beat;
          roundRect(g, cx - half, L.headY - half, half * 2, half * 2, side * 0.2);
          g.fillStyle = lost ? pal.white : pal.mint;
          g.fill();
        } else {
          const half = (side / 2 - lineW / 2) * (lost && !calm ? 1 + (LIFE_POP_SCALE - 1) * (1 - lifeT / LIFE_POP_DUR) : 1);
          roundRect(g, cx - half, L.headY - half, half * 2, half * 2, side * 0.2);
          g.moveTo(cx - half, L.headY + half);
          g.lineTo(cx + half, L.headY - half);
          g.strokeStyle = lost ? pal.white : pal.cobalt;
          g.lineWidth = lineW;
          g.stroke();
        }
      }

      // One short word in the free band above the board, where no thumb covers it.
      if (calloutText) {
        const a = clamp(calloutT / 0.08, 0, 1) * (calloutHold ? 1 : clamp((CALLOUT_DUR - calloutT) / 0.3, 0, 1));
        g.globalAlpha = a;
        g.font = L.font;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = calloutMint ? pal.mint : pal.white;
        g.fillText(calloutText, w / 2, L.bandMid + (calm ? 0 : 8 * s * (1 - Math.min(1, calloutT / 0.2))));
        g.globalAlpha = 1;
      }
    }

    // ----- Contract -----
    function reset() {
      board = 1; score = 0; lives = LIVES;
      ended = false; started = false; restored = false; cleanClear = false;
      clock = 0; cleanT = 0; popT = 0; lifeT = 9; demoShift = 0;
      announced = false; cramped = false;
      waveC = 0; waveR = 0;
      calloutText = ''; calloutT = 0; calloutHold = false; calloutMint = false;
      generate();
      // No intro wave on board 1: nothing ticks before the first touch, and that touch may already start a drag.
      vis.set(grid);
      flipOn.fill(0);
      phase = 'play'; phaseT = 0;
      statusKey = -1;
      api.setScore(0);
      syncStatus();
    }

    function peek() {
      layout(api.w, api.h);
      const list = [];
      for (let i = 0; i < k; i++) {
        list.push({ c0: stamps[i * 4], r0: stamps[i * 4 + 1], c1: stamps[i * 4 + 2] - 1, r1: stamps[i * 4 + 3] - 1 });
      }
      return {
        phase, phaseT, board, k, cols, rows, pips, lives, score, missesOnBoard, started, ended,
        inputOpen: !ended && phase === 'play',
        grid: Array.from(grid.subarray(0, cells)),
        orig: Array.from(orig.subarray(0, cells)),
        shown: Array.from(vis.subarray(0, cells)),
        flipping: flipOn.subarray(0, cells).reduce((n, v) => n + v, 0),
        stamps: list,
        hints: phase === 'play' ? hintN : 0,
        callout: calloutText,
        drag: drag.on ? { ac: drag.ac, ar: drag.ar, ec: drag.ec, er: drag.er, armed: drag.armed, live: drag.live } : null,
        layout: { x: L.bx, y: L.by, w: L.bw, h: L.bh, ts: L.ts, headY: L.headY, fieldW: L.w, fieldH: L.h,
          reachX: L.reachX, reachTop: L.reachTop, reachBottom: L.reachBottom },
      };
    }

    function resize(w, h) {
      layout(w, h);
      if (started && !ended && L.ts < CRAMPED_TILE) cramped = true;
    }

    return { reset, update, draw, pointer, resize, peek };
  },
};
