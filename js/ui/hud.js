// In-run HUD (CONTRACT 6.3, SPEC section 13): progress bar, rain clock, speed, crate pips, gate banner,
// the order docket shown at the kerb, short notes and the hint line. Text nodes are rewritten only when they change.

import { KMH } from '../sim/index.js';
import { el, clock, signed } from './dom.js';

const GATE_SECONDS = 2.0;
const NOTE_SECONDS = 1.8;
const CARD_SECONDS = 2.0;
const DROP_WORDS = { swerve: 'swerve', brake: 'hard brake', pothole: 'pothole', puddle: 'puddle', scrape: 'scrape', bump: 'bump' };

export function createHud(root) {
  const q = (id) => root.querySelector('#' + id);
  const hud = q('hud'), bar = q('hud-progress'), fill = bar.querySelector('.progress-fill'), ticks = bar.querySelector('.progress-ticks');
  const plate = q('hud-clock'), rainEl = q('hud-rain'), speedEl = q('hud-speed'), pipsEl = q('hud-pips');
  const gateEl = q('hud-gate'), gateName = gateEl.querySelector('.gate-name'), gateSplit = gateEl.querySelector('.gate-split');
  const noteEl = q('hud-note'), card = q('order-card'), cardNo = q('order-no'), cardRain = q('order-rain'), cardText = q('order-text');
  const hintEl = q('hint');

  let info = null;
  let shown = false;
  let asText = false;         // "4/6" instead of pips on narrow or short stages
  let total = 0, count = -1;
  let pips = [], pipsText = null;
  let lastRain = '', lastSpeed = '', lastMood = '', lastProg = -1;
  let gateUntil = -1, noteUntil = -1, cardUntil = -1;   // in run-clock seconds
  let lastClock = 0;
  let cardTimer = 0;

  function buildPips() {
    pipsEl.textContent = '';
    pips = []; pipsText = null;
    pipsEl.classList.toggle('as-text', asText);
    if (asText) {
      pipsText = el('span', 'pips-text');
      pipsEl.appendChild(pipsText);
    } else {
      for (let i = 0; i < total; i++) { const p = el('i', 'pip'); pips.push(p); pipsEl.appendChild(p); }
    }
    count = -1;
  }
  function setCount(n) {
    if (n === count) return;
    count = n;
    if (asText) {
      pipsText.textContent = n + '/' + total;
      pipsEl.classList.toggle('lost', n < total);
    } else {
      for (let i = 0; i < pips.length; i++) pips[i].classList.toggle('gone', i >= n);
    }
    pipsEl.setAttribute('aria-label', `${n} of ${total} crates on the bike`);
  }

  function setRain(state) {
    const r = state.rain;
    let text, mood;
    if (r.wet) { text = 'WET x' + r.multiplier.toFixed(2); mood = 'wet'; }
    else { text = 'RAIN ' + clock(r.remaining); mood = r.stage === 'warn' || r.stage === 'drizzle' ? 'amber' : ''; }
    if (text !== lastRain) { lastRain = text; rainEl.textContent = text; }
    if (mood !== lastMood) {
      lastMood = mood;
      plate.classList.toggle('amber', mood === 'amber');
      plate.classList.toggle('wet', mood === 'wet');
    }
  }

  function note(text, clockNow, below = false, seconds = NOTE_SECONDS) {
    hideCard(true);                      // a note never sits on top of the docket
    noteEl.textContent = text;
    noteEl.classList.toggle('below', below);
    noteEl.hidden = false;
    noteUntil = clockNow + seconds;
  }

  function hideCard(now) {
    clearTimeout(cardTimer);
    if (card.hidden) return;
    if (now) { card.hidden = true; card.classList.remove('leaving'); return; }
    card.classList.add('leaving');
    cardTimer = setTimeout(() => { card.hidden = true; card.classList.remove('leaving'); }, 420);
  }

  return {
    // New run: orderInfo and the saved entry for this order (or undefined).
    show(orderInfo, bestEntry) {
      info = orderInfo;
      total = info.crates;
      shown = true;
      hud.hidden = false;
      // district ticks
      ticks.textContent = '';
      for (const g of info.gates) {
        const t = el('i');
        t.style.left = (100 * (g.s - info.startS) / info.length).toFixed(2) + '%';
        ticks.appendChild(t);
      }
      buildPips(); setCount(total);
      lastRain = lastSpeed = lastMood = ''; lastProg = -1;
      plate.classList.remove('amber', 'wet');
      rainEl.textContent = lastRain = 'RAIN ' + clock(info.rainT);
      speedEl.textContent = lastSpeed = '0 km/h';
      fill.style.transform = 'scaleX(0)';
      gateEl.hidden = true; noteEl.hidden = true;
      gateUntil = noteUntil = cardUntil = -1; lastClock = 0;
      // the docket
      clearTimeout(cardTimer);
      cardNo.textContent = 'Order ' + info.orderId + (info.double ? ' Double' : '');
      cardRain.textContent = 'Rain in ' + clock(info.rainT);
      cardText.textContent = info.text;
      card.classList.remove('leaving');
      card.hidden = false;
      void bestEntry;
    },

    update(state) {
      if (!shown || !info) return;
      lastClock = state.clock;
      setRain(state);
      const sp = Math.round(state.bike.v * KMH) + ' km/h';
      if (sp !== lastSpeed) { lastSpeed = sp; speedEl.textContent = sp; }
      setCount(state.stack.count);
      const pr = Math.round(state.progress * 1000);
      if (pr !== lastProg) {
        lastProg = pr;
        fill.style.transform = `scaleX(${(pr / 1000).toFixed(3)})`;
        bar.setAttribute('aria-valuenow', String(Math.round(pr / 10)));
      }
      if (gateUntil >= 0 && state.clock >= gateUntil) { gateEl.hidden = true; gateUntil = -1; }
      if (noteUntil >= 0 && state.clock >= noteUntil) { noteEl.hidden = true; noteUntil = -1; }
      if (cardUntil >= 0 && state.clock >= cardUntil) { cardUntil = -1; hideCard(false); }
    },

    onEvent(ev, bestEntry) {
      if (!shown || !ev) return;
      switch (ev.type) {
        case 'start':
          cardUntil = CARD_SECONDS;
          break;
        case 'gate': {
          gateName.textContent = ev.name;
          const best = bestEntry && Array.isArray(bestEntry.splits) ? bestEntry.splits[ev.index - 1] : null;
          gateSplit.classList.remove('ahead', 'behind');
          if (typeof best === 'number' && Number.isFinite(ev.split)) {
            const d = ev.split - best;
            gateSplit.textContent = signed(d);
            gateSplit.classList.add(d <= 0 ? 'ahead' : 'behind');
            gateSplit.hidden = false;
          } else { gateSplit.textContent = ''; gateSplit.hidden = true; }
          gateEl.hidden = false;
          gateUntil = ev.t + GATE_SECONDS;
          const tk = ticks.children[ev.index - 1];
          if (tk) tk.classList.add('passed');
          hideCard(true);
          noteEl.hidden = true; noteUntil = -1;
          break;
        }
        case 'drop':
          note(`Crate lost: ${DROP_WORDS[ev.cause] || ev.cause}`, ev.t, !gateEl.hidden);
          break;
        case 'overshoot':
          note('Past the bay: +4 s', ev.t, !gateEl.hidden);
          break;
        case 'rainStart':
          note('Rain. Pay is falling.', ev.t, !gateEl.hidden);
          break;
        case 'cancelWarn':
          note('Order ends soon. Ride on.', ev.t, false, ev.seconds);
          break;
        case 'cancelClear':
          noteEl.hidden = true; noteUntil = -1;
          break;
        default: break;
      }
    },

    // One-line hint 30% up from the bottom; null hides it.
    hint(text) {
      if (!text) { hintEl.hidden = true; return; }
      if (hintEl.textContent !== text) hintEl.textContent = text;
      hintEl.hidden = false;
    },

    hide() {
      shown = false;
      hud.hidden = true; gateEl.hidden = true; noteEl.hidden = true; hintEl.hidden = true;
      hideCard(true);
    },

    // Stage size changed: pips collapse to "4/6" on stages under 320 px wide or 480 px tall.
    layout(w, h) {
      const t = w < 320 || h < 480;
      if (t !== asText) { asText = t; if (info) { const c = count; buildPips(); setCount(c < 0 ? total : c); } }
      root.style.setProperty('--hud-h', Math.ceil(hud.hidden ? 0 : hud.getBoundingClientRect().height) + 'px');
    },
    // Height of the top band in CSS px (touches above it do not steer).
    bandHeight() {
      if (hud.hidden) return 0;
      const r = hud.getBoundingClientRect(), s = root.getBoundingClientRect();
      return Math.ceil(r.bottom - s.top);
    },
    get clock() { return lastClock; },
  };
}
