// Order board (CONTRACT 6.3): six orders and their Doubles as paper slips, lifetime counters, and one large Ride
// button for the selected order. Tapping a slip selects it; Ride starts it.

import { ORDERS, orderInfo } from '../sim/index.js';
import { el, clock, money, shopName, stars, onTap } from './dom.js';

export function createBoard(root, { onRide, onSettings } = {}) {
  const q = (id) => root.querySelector('#' + id);
  const list = q('board-list'), life = q('board-life'), saveNote = q('board-note');
  const ride = q('board-ride'), rideSub = q('board-ride-sub'), gear = q('board-settings');
  const rideMain = ride.querySelector('.bigbtn-main');
  const cards = new Map();     // key -> { node, orderId, double }
  let storage = null;
  let selected = '1';
  let shownAt = 0;
  let noteShown = false;

  const km = (m) => (m / 1000).toFixed(m % 100 ? 2 : 1) + ' km';

  function build() {
    list.textContent = '';
    cards.clear();
    for (const o of ORDERS) {
      const row = el('div', 'order-row');

      const card = el('button', 'order-card is-order');
      card.type = 'button';
      card.dataset.key = String(o.id);
      card.appendChild(el('span', 'oc-no', String(o.id)));
      const main = el('span', 'oc-main');
      main.appendChild(el('span', 'oc-name', shopName(o.customer)));
      const line = el('span', 'oc-line');
      line.appendChild(el('span', 'oc-sub'));
      line.appendChild(el('span', 'oc-score'));
      main.appendChild(line);
      card.appendChild(main);
      row.appendChild(card);
      cards.set(String(o.id), { node: card, orderId: o.id, double: false });

      const dbl = el('button', 'order-card is-double');
      dbl.type = 'button';
      dbl.dataset.key = o.id + 'd';
      dbl.appendChild(el('span', 'od-top', 'Double'));
      const n = el('span', 'od-n');
      n.appendChild(el('b', null, String(o.crates + 3)));
      n.appendChild(el('span', 'od-w', ' crates'));
      dbl.appendChild(n);
      row.appendChild(dbl);
      cards.set(o.id + 'd', { node: dbl, orderId: o.id, double: true });

      list.appendChild(row);
    }
    for (const [key, c] of cards) c.node.addEventListener('click', () => pick(key));
  }

  function lockReason(c) {
    if (c.double) return `3 stars on order ${c.orderId} opens its Double.`;
    return `Deliver order ${c.orderId - 1} to open this one.`;
  }

  function pick(key) {
    const c = cards.get(key);
    if (!c || !storage) return;
    if (!storage.isUnlocked(key)) {
      c.node.classList.remove('nudge'); void c.node.offsetWidth; c.node.classList.add('nudge');
      rideSub.textContent = lockReason(c);
      return;
    }
    selected = key;
    paintSelection();
  }

  function paintSelection() {
    for (const [key, c] of cards) c.node.setAttribute('aria-pressed', key === selected ? 'true' : 'false');
    const c = cards.get(selected);
    const info = orderInfo(c.orderId, c.double);
    rideMain.textContent = 'Ride';
    rideSub.textContent = `Order ${c.orderId}${c.double ? ' Double' : ''} \u00b7 ${info.crates} ${info.goods} crates \u00b7 rain in ${clock(info.rainT)}`;
    ride.setAttribute('aria-label', `Ride order ${c.orderId}${c.double ? ' Double' : ''}`);
  }

  function paint() {
    for (const [key, c] of cards) {
      const open = storage.isUnlocked(key);
      const e = storage.entry(key);
      const o = ORDERS[c.orderId - 1];
      c.node.classList.toggle('is-locked', !open);
      c.node.setAttribute('aria-disabled', open ? 'false' : 'true');
      if (c.double) {
        const old = c.node.querySelector('.stars');
        if (old) old.remove();
        if (open) c.node.appendChild(stars(e ? e.stars : 0));
        c.node.setAttribute('aria-label', `Order ${c.orderId} Double, ${o.crates + 3} crates${open ? '' : ', locked'}`);
      } else {
        const sub = c.node.querySelector('.oc-sub');
        sub.textContent = '';
        if (open) {
          sub.appendChild(el('span', null, `${o.crates} crates`));
          sub.appendChild(el('span', 'oc-km', ` \u00b7 ${km(o.length)}`));
        } else sub.textContent = `After order ${c.orderId - 1}`;
        const score = c.node.querySelector('.oc-score');
        score.textContent = '';
        if (open) {
          score.appendChild(stars(e ? e.stars : 0));
          score.appendChild(el('span', 'oc-best', e && e.bestPay > 0 ? money(e.bestPay) : 'new'));
        }
        c.node.setAttribute('aria-label', `Order ${c.orderId}, ${shopName(o.customer)}${open ? '' : ', locked'}`);
      }
    }
    const lt = storage.data.lifetime;
    life.textContent = '';
    const part = (n, label) => { life.appendChild(el('b', null, money(n))); life.appendChild(document.createTextNode(' ' + label)); };
    part(lt.cratesDelivered, 'delivered \u00b7 ');
    part(lt.cratesDropped, 'dropped \u00b7 ');
    part(lt.dryDeliveries, lt.dryDeliveries === 1 ? 'dry run' : 'dry runs');
  }

  build();
  onTap(ride, () => {
    const c = cards.get(selected);
    if (c && onRide) onRide(c.orderId, c.double);
  }, { locked: () => performance.now() - shownAt < 350 });
  onTap(gear, () => { if (onSettings) onSettings(); });

  return {
    show(store, lastKey) {
      storage = store;
      selected = store.isUnlocked(String(lastKey)) ? String(lastKey) : '1';
      paint();
      paintSelection();
      // Said once: saving is off (private mode, blocked storage, sandboxed frame).
      if (!store.available && !noteShown && !store.hintSeen('noSave')) { saveNote.hidden = false; noteShown = true; store.markHint('noSave'); }
      else if (noteShown && root.hidden) saveNote.hidden = true;
      root.hidden = false;
      shownAt = performance.now();
      const node = cards.get(selected).node;
      if (node.scrollIntoView && list.scrollHeight > list.clientHeight + 1) node.scrollIntoView({ block: 'nearest' });
    },
    hide() { root.hidden = true; },
    get selected() { return selected; },
    select: pick,
  };
}
