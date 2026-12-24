// Pause sheet (CONTRACT 6.3, 7.3): "Touch to ride" over the dimmed street, with small Orders, Restart and Settings
// buttons along the top. A touch anywhere else resumes, and that same touch becomes the steering thumb.

import { onTap } from './dom.js';

const ARM_MS = 350;      // a second tap of a double tap on the pause button must not resume
const REASONS = {
  pause: 'Paused',
  hidden: 'Paused while you were away',
  rotate: 'Paused',
  lost: 'The picture stopped. Reload to carry on.',
};

export function createPause(root, { onResume, onOrders, onAgain, onSettings, onReload } = {}) {
  const q = (id) => root.querySelector('#' + id);
  const reasonEl = q('pause-reason'), go = q('pause-go'), reload = q('pause-reload');
  let shownAt = -1e9;
  let reason = 'pause';
  const armed = () => performance.now() - shownAt >= ARM_MS;

  root.addEventListener('pointerdown', (e) => {
    if (root.hidden || reason === 'lost') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest && e.target.closest('button')) return;
    if (!armed()) return;
    if (onResume) onResume(e);
  });
  root.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target === root && reason !== 'lost' && armed() && onResume) { e.preventDefault(); onResume(null); }
  });
  onTap(q('pause-orders'), () => { if (onOrders) onOrders(); }, { locked: () => !armed() });
  onTap(q('pause-again'), () => { if (onAgain) onAgain(); }, { locked: () => !armed() });
  onTap(q('pause-settings'), () => { if (onSettings) onSettings(); }, { locked: () => !armed() });
  onTap(reload, () => { if (onReload) onReload(); });

  return {
    show(why = 'pause') {
      reason = REASONS[why] ? why : 'pause';
      reasonEl.textContent = REASONS[reason];
      go.hidden = reason === 'lost';
      reload.hidden = reason !== 'lost';
      root.hidden = false;
      shownAt = performance.now();
    },
    hide() { root.hidden = true; },
    get reason() { return reason; },
  };
}
