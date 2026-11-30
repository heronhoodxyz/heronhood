/* HERONHOOD — /verify boot: the verification page (window.BV.page) without the rest of the app; EXAMPLE banner on previews. */
(() => {
  'use strict';
  const go = () => {
    const X = window.BX, root = document.querySelector('[data-verify]'); if (!root || !window.BV) return;
    X.on('example', () => { const b = document.querySelector('[data-example]'); if (b) b.hidden = false; });
    window.BV.page(root);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
