// Saved data: one localStorage record, `duskstack.v1` (CONTRACT 6.2). Every storage call is guarded, and the game
// runs from memory when storage is blocked (private mode, sandboxed frame).

export const STORAGE_KEY = 'duskstack.v1';
const VERSION = 1;
const QUALITIES = ['auto', 'high', 'medium', 'low'];
const HINTS = ['touch', 'creak', 'amber', 'stop', 'noSave'];
const KEY_RE = /^[1-6]d?$/;

const fresh = () => ({
  v: VERSION,
  orders: {},
  unlocked: ['1'],
  lifetime: { cratesDelivered: 0, cratesDropped: 0, dryDeliveries: 0, runs: 0 },
  settings: { sound: true, haptics: true, sensitivity: 1, quality: 'auto' },
  hints: { touch: false, creak: false, amber: false, stop: false, noSave: false },
  last: { orderId: 1, double: false },
});

const num = (v, d = 0) => (Number.isFinite(v) && v >= 0 ? v : d);
const int = (v, d = 0) => Math.round(num(v, d));
const split = (v) => (Number.isFinite(v) && v >= 0 ? v : null);

function cleanEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const s = Array.isArray(e.splits) ? e.splits : [];
  return {
    stars: Math.min(3, int(e.stars)),
    bestPay: int(e.bestPay),
    bestTime: Number.isFinite(e.bestTime) && e.bestTime > 0 ? e.bestTime : null,
    mostCrates: int(e.mostCrates),
    clean: e.clean === true,
    splits: [split(s[0]), split(s[1]), split(s[2])],
    runs: int(e.runs),
  };
}

// Anything readable is kept; anything odd falls back to the default for that field.
function sanitize(raw) {
  const d = fresh();
  if (!raw || typeof raw !== 'object' || raw.v !== VERSION) return d;
  if (raw.orders && typeof raw.orders === 'object') {
    for (const k of Object.keys(raw.orders)) {
      if (!KEY_RE.test(k)) continue;
      const e = cleanEntry(raw.orders[k]);
      if (e) d.orders[k] = e;
    }
  }
  if (Array.isArray(raw.unlocked)) {
    for (const k of raw.unlocked) if (typeof k === 'string' && KEY_RE.test(k) && !d.unlocked.includes(k)) d.unlocked.push(k);
  }
  const lt = raw.lifetime;
  if (lt && typeof lt === 'object') for (const k of Object.keys(d.lifetime)) d.lifetime[k] = int(lt[k]);
  const st = raw.settings;
  if (st && typeof st === 'object') {
    if (typeof st.sound === 'boolean') d.settings.sound = st.sound;
    if (typeof st.haptics === 'boolean') d.settings.haptics = st.haptics;
    if (st.sensitivity === 0 || st.sensitivity === 1 || st.sensitivity === 2) d.settings.sensitivity = st.sensitivity;
    if (QUALITIES.includes(st.quality)) d.settings.quality = st.quality;
  }
  if (raw.hints && typeof raw.hints === 'object') for (const h of HINTS) d.hints[h] = raw.hints[h] === true;
  const la = raw.last;
  if (la && typeof la === 'object' && Number.isInteger(la.orderId) && la.orderId >= 1 && la.orderId <= 6) {
    d.last = { orderId: la.orderId, double: la.double === true };
  }
  if (!d.unlocked.includes(d.last.orderId + (d.last.double ? 'd' : ''))) d.last = { orderId: 1, double: false };
  return d;
}

// backend: anything with getItem/setItem/removeItem (tests). Default: window.localStorage, if it can be reached.
export function createStorage(backend) {
  let store = null;
  let available = false;
  try {
    store = backend || globalThis.localStorage || null;
    if (store) {
      const probe = STORAGE_KEY + '.probe';
      store.setItem(probe, '1');
      store.removeItem(probe);
      available = true;
    }
  } catch { store = null; available = false; }

  let data = fresh();
  if (available) {
    try { data = sanitize(JSON.parse(store.getItem(STORAGE_KEY) || 'null')); } catch { data = fresh(); }
  }

  function flush() {
    if (!available) return false;
    try { store.setItem(STORAGE_KEY, JSON.stringify(data)); return true; } catch { return false; }
  }

  return {
    get available() { return available; },
    get data() { return data; },
    settings() { return data.settings; },
    setSetting(key, value) {
      if (!(key in data.settings)) return;
      if (key === 'sound' || key === 'haptics') data.settings[key] = !!value;
      else if (key === 'sensitivity') data.settings.sensitivity = value === 0 || value === 2 ? value : 1;
      else if (key === 'quality') data.settings.quality = QUALITIES.includes(value) ? value : 'auto';
      flush();
    },
    isUnlocked(key) { return data.unlocked.includes(key); },
    entry(key) { return data.orders[key] || null; },
    hintSeen(id) { return data.hints[id] === true; },
    markHint(id) { if (id in data.hints && !data.hints[id]) { data.hints[id] = true; flush(); } },
    setLast(orderId, double) {
      const next = { orderId, double: !!double };
      if (data.last.orderId === next.orderId && data.last.double === next.double) return;
      data.last = next;
      flush();
    },

    // Fold one finished run into the record. Returns the entry after the run, the entry as it was before (prev,
    // null on a first run), whether the pay is a new best, and the keys this run opened.
    record(result) {
      const key = String(result.key);
      const before = data.orders[key] ? { ...data.orders[key], splits: data.orders[key].splits.slice() } : null;
      const e = data.orders[key] || { stars: 0, bestPay: 0, bestTime: null, mostCrates: 0, clean: false, splits: [null, null, null], runs: 0 };
      const delivered = result.outcome === 'delivered' ? int(result.crates && result.crates.delivered) : 0;
      const lostCount = result.crates && Array.isArray(result.crates.lost) ? result.crates.lost.length : 0;
      let newBest = false;

      e.runs += 1;
      data.lifetime.runs += 1;
      data.lifetime.cratesDropped += lostCount;
      if (delivered > 0) {
        data.lifetime.cratesDelivered += delivered;
        if (result.dry) data.lifetime.dryDeliveries += 1;
        const total = int(result.pay && result.pay.total);
        if (total > e.bestPay) {
          e.bestPay = total;
          const s = Array.isArray(result.splits) ? result.splits : [];
          e.splits = [split(s[0]), split(s[1]), split(s[2])];
          newBest = true;
        }
        if (Number.isFinite(result.time) && (e.bestTime === null || result.time < e.bestTime)) e.bestTime = result.time;
        e.stars = Math.max(e.stars, Math.min(3, int(result.stars)));
        e.mostCrates = Math.max(e.mostCrates, delivered);
        if (result.clean) e.clean = true;
      }
      data.orders[key] = e;

      const unlocked = [];
      const open = (k) => { if (!data.unlocked.includes(k)) { data.unlocked.push(k); unlocked.push(k); } };
      const n = result.orderId;
      if (delivered > 0 && n < 6) open(String(n + 1));
      if (delivered > 0 && !result.double && result.stars >= 3) open(n + 'd');

      flush();
      return { entry: e, prev: before, newBest, unlocked };
    },

    // Wipe everything (not wired to a button in v1; used by tests).
    clear() { data = fresh(); if (available) { try { store.removeItem(STORAGE_KEY); } catch { /* ignore */ } } },
  };
}
