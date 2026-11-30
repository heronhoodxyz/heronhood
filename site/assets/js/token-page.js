/* HERONHOOD: the token page extras (ES module; an inline script would be blocked by the CSP).
   1. Our wallets: renders config.js devWallets ({ address, role, rule }) into [data-wallets], each linked to the explorer.
   2. The hero's chrome "H": heron-mark.js mounts in .tk-hero__art once the page is idle; the SVG stays without WebGL. */
const D = document;
function wallets() {
  const c = window.HERONHOOD || {}, u = D.querySelector('[data-wallets]'), w = c.devWallets || [];
  if (!u || !w.length) return;
  u.textContent = '';
  for (const x of w) {
    const li = D.createElement('li'), b = D.createElement('b'), a = D.createElement('a'), p = D.createElement('span');
    b.textContent = x.role || 'Wallet'; a.textContent = x.address; a.href = (c.explorer || '') + '/address/' + x.address; a.target = '_blank'; a.rel = 'noopener noreferrer';
    p.textContent = x.rule || '';
    li.append(b, a, p); u.append(li);
  }
}
function emblem() {
  const el = D.querySelector('.tk-hero__art');
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const go = () => import('./heron-mark.js?v=ba870a508f').then((m) => {
    const box = D.createElement('div'); box.style.cssText = 'position:relative;width:min(380px,80vw);height:340px';
    el.appendChild(box);
    const h = m.mountEmblem(box, { quality: new URLSearchParams(location.search).get('q') || 'auto' });
    Promise.resolve(h && h.ready).then(() => { const svg = el.querySelector('svg'); if (svg && h.mode === 'webgl') svg.remove(); else box.remove(); });
  }).catch(() => { /* the SVG stays */ });
  ('requestIdleCallback' in window) ? requestIdleCallback(go, { timeout: 1200 }) : setTimeout(go, 150);
}
if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', () => { wallets(); emblem(); }); else { wallets(); emblem(); }
