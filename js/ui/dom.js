// Small DOM and text helpers shared by the UI parts.

export const $ = (id) => document.getElementById(id);

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

// 102 -> "1:42". Rounds up, so the clock never shows 0:00 while time is left.
export function clock(sec) {
  const s = Math.max(0, Math.ceil(sec - 1e-6));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

// A run time to the tenth: 98.36 -> "1:38.4"
export function runTime(sec) {
  const t = Math.max(0, Math.round(sec * 10) / 10);
  const m = Math.floor(t / 60);
  return m + ':' + (t - m * 60).toFixed(1).padStart(4, '0');
}

export const money = (n) => Math.round(n || 0).toLocaleString('en-US');

// +1.8 s / −0.6 s
export function signed(sec) {
  const v = Math.round(sec * 10) / 10;
  return (v > 0 ? '+' : v < 0 ? '\u2212' : '\u00b1') + Math.abs(v).toFixed(1) + ' s';
}

// "the Blue Heron Fish Bar" -> "Blue Heron Fish Bar" (for headings)
export function shopName(customer) {
  const s = String(customer || '').replace(/^the\s+/i, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function stars(n, cls = 'stars') {
  const wrap = el('span', cls);
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', `${n} of 3 stars`);
  for (let i = 0; i < 3; i++) wrap.appendChild(el('i', i < n ? 'star on' : 'star'));
  return wrap;
}

// Run fn on a tap, but not on the second tap of a double tap and not while `locked()` says so.
export function onTap(node, fn, { gap = 350, locked = null } = {}) {
  let last = -1e9;
  node.addEventListener('click', (e) => {
    const now = performance.now();
    if (now - last < gap || (locked && locked())) { e.preventDefault(); return; }
    last = now;
    fn(e);
  });
}
