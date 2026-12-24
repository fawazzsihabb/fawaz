// Settings sheet (CONTRACT 6.3): sound, haptics, steering sensitivity (3 steps), picture quality.
// Each row is a segmented control; a change is reported at once through onChange(key, value).

import { el, onTap } from './dom.js';

const ROWS = {
  sound: [[true, 'On'], [false, 'Off']],
  haptics: [[true, 'On'], [false, 'Off']],
  sensitivity: [[0, 'Calm'], [1, 'Normal'], [2, 'Quick']],          // index into [0.8, 1.0, 1.25]
  quality: [['auto', 'Auto'], ['high', 'High'], ['medium', 'Mid'], ['low', 'Low']],
};

export function createSettings(root, { onChange, onClose } = {}) {
  const segs = {};
  let current = {};

  for (const group of root.querySelectorAll('.seg')) {
    const key = group.dataset.key;
    const opts = ROWS[key];
    if (!opts) continue;
    segs[key] = [];
    for (const [value, label] of opts) {
      const b = el('button', null, label);
      b.type = 'button';
      b.addEventListener('click', () => {
        if (current[key] === value) return;
        current[key] = value;
        paint(key);
        if (onChange) onChange(key, value);
      });
      group.appendChild(b);
      segs[key].push({ value, node: b });
    }
  }

  function paint(key) {
    for (const s of segs[key] || []) s.node.setAttribute('aria-pressed', s.value === current[key] ? 'true' : 'false');
  }

  const close = () => { root.hidden = true; if (onClose) onClose(); };
  onTap(root.querySelector('#settings-done'), close);
  root.addEventListener('pointerdown', (e) => { if (e.target === root) close(); });   // tap outside the sheet

  return {
    show(settings) {
      current = { ...settings };
      for (const key of Object.keys(segs)) paint(key);
      root.hidden = false;
    },
    hide() { root.hidden = true; },
    get open() { return !root.hidden; },
  };
}
