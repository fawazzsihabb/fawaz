// Result card (SPEC section 16, CONTRACT 6.3): a receipt slip built from the sim's Result, with Again as the
// large lower part of the card and Orders as a small tab at the top left. Input is locked for 0.4 s after it appears.

import { orderInfo } from '../sim/index.js';
import { el, runTime, money, signed, stars, onTap, shopName } from './dom.js';

const LOCK_MS = 400;
const MAX_LOSS_LINES = 3;

function row(label, value, cls) {
  const r = el('p', 'row' + (cls ? ' ' + cls : ''));
  r.appendChild(el('span', 'lbl', label));
  r.appendChild(el('span', 'dots'));
  r.appendChild(el('span', 'val', value));
  return r;
}

export function createResultCard(root, { onAgain, onOrders, onNext } = {}) {
  const q = (id) => root.querySelector('#' + id);
  const title = q('result-title'), cause = q('result-cause'), body = q('result-body'), near = q('result-near');
  const starBox = q('result-stars'), again = q('result-again'), againSub = q('result-again-sub'), orders = q('result-orders');
  const next = q('result-next'), nextSub = q('result-next-sub');
  let nextId = 0;
  let shownAt = -1e9;
  let lockTimer = 0;
  const locked = () => performance.now() - shownAt < LOCK_MS;

  onTap(again, () => { if (onAgain) onAgain(); }, { locked });
  onTap(next, () => { if (onNext && nextId) onNext(nextId); }, { locked });
  onTap(orders, () => { if (onOrders) onOrders(); }, { locked });

  function show(result, saved) {
    const prev = saved && saved.prev ? saved.prev : null;
    const delivered = result.outcome === 'delivered';
    root.dataset.outcome = delivered ? (result.dry ? 'dry' : 'wet') : result.outcome;

    title.textContent = result.title;
    cause.textContent = result.causeText || '';
    starBox.textContent = '';
    starBox.appendChild(stars(result.stars || 0));
    body.textContent = '';

    // Crates, and where and why each one went.
    const cr = result.crates;
    const sec1 = el('div', 'sec');
    sec1.appendChild(row('Crates', `${cr.delivered} of ${cr.total}`));
    const lost = cr.lost || [];
    const stageEl = root.closest('.stage');
    const maxLines = stageEl && stageEl.classList.contains('short') ? MAX_LOSS_LINES - 1 : MAX_LOSS_LINES;
    for (let i = 0; i < lost.length && i < maxLines; i++) {
      if (i === maxLines - 1 && lost.length > maxLines) { sec1.appendChild(el('p', 'lossline', `and ${lost.length - i} more`)); break; }
      const l = lost[i];
      sec1.appendChild(el('p', 'lossline', `Crate ${l.number}: ${l.causeLabel}, ${l.districtName}`));
    }
    // Time and margin.
    sec1.appendChild(row('Time', runTime(result.time)));
    if (delivered) {
      const margin = result.margin >= 0 ? `${Math.floor(result.margin)} s before the rain` : `Rain +${Math.ceil(-result.margin)} s`;
      sec1.appendChild(el('p', 'row muted', margin + (result.overshoot ? ', past the bay +4 s' : '')));
    }
    body.appendChild(sec1);

    // Pay.
    const pay = result.pay || { multiplier: 0, crates: 0, time: 0, clean: 0, bay: 0, total: 0 };
    const sec2 = el('div', 'sec');
    if (delivered) {
      sec2.appendChild(row(`${cr.delivered} x 100 x ${pay.multiplier.toFixed(2).replace(/0$/, '')}`, money(pay.crates)));
      sec2.appendChild(row('Early', pay.time ? '+' + money(pay.time) : '0', pay.time ? '' : 'muted zero'));
      sec2.appendChild(row('Clean', pay.clean ? '+' + money(pay.clean) : '0', pay.clean ? '' : 'muted zero'));
      sec2.appendChild(row('Bay', pay.bay ? '+' + money(pay.bay) : '0', pay.bay ? '' : 'muted zero'));
    }
    const total = row('Pay', money(pay.total), 'total');
    if (saved && saved.newBest) total.querySelector('.lbl').appendChild(el('span', 'newbest', 'New best'));
    sec2.appendChild(total);
    const bestBefore = prev ? prev.bestPay : 0;
    if (bestBefore > 0 && !(saved && saved.newBest)) sec2.appendChild(row('Best', money(bestBefore), 'muted'));
    else if (bestBefore > 0) sec2.appendChild(row('Was', money(bestBefore), 'muted'));
    body.appendChild(sec2);

    // Gate splits against the best run.
    const sp = result.splits || [];
    if (sp.some((t) => typeof t === 'number')) {
      const sec3 = el('div', 'sec gates');
      const names = ['Gate 1', 'Gate 2'];        // the third split is the run time, shown above
      for (let i = 0; i < 2; i++) {
        if (typeof sp[i] !== 'number') continue;
        const b = prev && prev.splits ? prev.splits[i] : null;
        sec3.appendChild(row(names[i], runTime(sp[i]) + (typeof b === 'number' ? '  ' + signed(sp[i] - b) : ''), 'muted'));
      }
      if (sec3.children.length) body.appendChild(sec3);
    }

    // What this run opened.
    const opened = saved && saved.unlocked ? saved.unlocked : [];
    if (opened.length) {
      const sec4 = el('div', 'sec');
      for (const k of opened) {
        const d = /d$/.test(k);
        sec4.appendChild(el('p', 'opened', d ? `Order ${parseInt(k, 10)} Double is open.` : `Order ${k} is open.`));
      }
      body.appendChild(sec4);
    }

    if (result.nearMiss) { near.textContent = result.nearMiss; near.hidden = false; } else near.hidden = true;
    // The first delivery on an order opens the next one: offer it right here, above Again.
    const fresh = opened.find((k) => !/d$/.test(k));
    nextId = fresh ? parseInt(fresh, 10) : 0;
    next.hidden = !nextId;
    root.classList.toggle('has-next', !!nextId);
    if (nextId) nextSub.textContent = shopName(orderInfo(nextId).customer);
    againSub.textContent = delivered ? 'Same order, new traffic' : 'Same order, from the kerb';

    body.scrollTop = 0;
    root.hidden = false;
    shownAt = performance.now();
    root.classList.add('locked');
    clearTimeout(lockTimer);
    lockTimer = setTimeout(() => root.classList.remove('locked'), LOCK_MS);
  }

  return {
    show,
    hide() { root.hidden = true; clearTimeout(lockTimer); root.classList.remove('locked'); },
    get locked() { return locked(); },
  };
}
