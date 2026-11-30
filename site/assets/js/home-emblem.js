/* HERONHOOD: the chrome "H" that travels down the page, and the candle scroll rail (ES module, used by home.js).
   One fixed emblem layer. Each section can hold a spot for it ([data-emblem-at]): the hero (big), Meet (small, top right),
   Coach (small, by the title), the token (big, behind the title), the end (small). While a spot is on screen the emblem rides with
   it; between two spots it flies across in a short arc, turning as it goes. It tilts toward the cursor and turns slowly at rest.
   heron-mark.js: mountEmblem(el, opts) → { ready, setSpin(rad), lookAt(nx, ny), pause, resume, dispose }.
   Until it is up (or without WebGL), the SVG "H" stands in (rotated in 3D with CSS). Reduced motion: it sits still at each spot. */
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, k) => a + (b - a) * k;
const ss = (x) => x * x * (3 - 2 * x);

export function initEmblem(H) {
  const D = document, $ = H.$, $$ = H.$$;
  const layer = $('.emblem'), pos = $('.emblem__pos'), el = $('#emblem'), still = $('.emblem__still', el);   // pos moves; el is where the 3D emblem mounts
  if (!layer || !el || !pos) return null;
  const BASE = 480;   // the layer's own size: the biggest spot, so the canvas is never scaled up (crisp rims)
  let spots = [], emb = null, embOn = true, raf = 0, mx = 0, my = 0, tx = 0, ty = 0, last = 0, spin = 0;
  function measure() {
    const y = scrollY;
    spots = $$('[data-emblem-at]').map((s) => { const r = s.getBoundingClientRect(); return r.width > 4 && r.height > 4 ? { s, x: r.left, y: r.top + y, w: r.width, h: r.height } : null; }).filter(Boolean);
    kick();
  }
  // the mascot agent's 3D emblem, when it is there
  const startGl = () => import('./heron-mark.js?v=ba870a508f').then((m) => {
    if (!m || !m.mountEmblem) return;
    emb = m.mountEmblem(el, { quality: H.Q.get('q') || 'auto', dpr: H.LOW ? 1.25 : undefined });
    Promise.resolve(emb && emb.ready).then(() => el.classList.add('is-3d'), () => {});
  }).catch(() => { /* the still stays */ });
  // text and buttons first: the 3D letter starts once the page has loaded and the main thread is idle
  const idle = () => ('requestIdleCallback' in window ? requestIdleCallback(startGl, { timeout: 1200 }) : setTimeout(startGl, 120));
  if (D.readyState === 'complete') idle(); else addEventListener('load', idle, { once: true });

  function place(now) {
    raf = 0;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; last = now;
    if (!spots.length) return;
    const y = scrollY, mid = innerHeight * 0.5;
    // which two spots are we between? (by their centres, in page space)
    const cy = spots.map((p) => p.y + p.h / 2 - y);
    let i = 0; while (i < spots.length - 1 && cy[i + 1] < mid) i++;
    let k = 0;
    if (i < spots.length - 1 && cy[i] < mid) { k = clamp((mid - cy[i]) / Math.max(1, cy[i + 1] - cy[i])); }
    const a = spots[i], b = spots[Math.min(spots.length - 1, i + 1)];
    const f = H.REDUCE ? (k > 0.5 ? 1 : 0) : ss(clamp((k - 0.3) / 0.4));   // stay with a spot, then fly to the next
    const ra = { x: a.x, y: a.y - y, w: a.w, h: a.h }, rb = { x: b.x, y: b.y - y, w: b.w, h: b.h };
    const sizeA = Math.min(ra.w, ra.h), sizeB = Math.min(rb.w, rb.h);
    const size = lerp(sizeA, sizeB, f);
    const cxA = ra.x + ra.w / 2, cyA = ra.y + ra.h / 2, cxB = rb.x + rb.w / 2, cyB = rb.y + rb.h / 2;
    let cx = lerp(cxA, cxB, f), cyy = lerp(cyA, cyB, f);
    cx += Math.sin(Math.PI * f) * (cxB > cxA ? -1 : 1) * innerWidth * 0.08;   // a little arc
    // cursor tilt + a slow turn at rest, a full turn while flying
    mx += (tx - mx) * (1 - Math.exp(-dt * 4)); my += (ty - my) * (1 - Math.exp(-dt * 4));
    spin += dt * 0.35;
    const turn = f * 360 * (i % 2 ? -1 : 1) * (f > 0 && f < 1 ? 1 : 0);
    const ry = (H.REDUCE ? 0 : Math.sin(spin) * 18 + mx * 22) + turn;
    const rx = H.REDUCE ? 0 : -my * 14;
    const s = size / BASE;
    pos.style.transform = `translate3d(${(cx - size / 2).toFixed(1)}px, ${(cyy - size / 2).toFixed(1)}px, 0) scale(${s.toFixed(4)})`;
    if (still) { still.style.setProperty('--ry', ry.toFixed(2) + 'deg'); still.style.setProperty('--rx', rx.toFixed(2) + 'deg'); }
    if (emb && emb.setSpin) try { emb.setSpin(turn * Math.PI / 180); } catch (e) { /* fine */ }
    if (emb && emb.lookAt) try { emb.lookAt(mx, my); } catch (e) { /* fine */ }
    // in flight it fades out over the page and back in at the next spot, so it never sits on top of the content
    const op = f > 0 && f < 1 ? clamp(Math.abs(f - 0.5) * 2.6 - 0.3) : 1;
    pos.style.opacity = op < 1 ? op.toFixed(3) : '';
    const visible = op > 0.01 && cyy > -size && cyy < innerHeight + size;
    pos.style.visibility = visible ? '' : 'hidden';
    if (emb && visible !== embOn) { embOn = visible; try { emb[visible ? 'resume' : 'pause'](); } catch (e) { /* fine */ } }   // no GPU work while it is out of sight
    if (!H.REDUCE) raf = requestAnimationFrame(place);
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(place); };
  addEventListener('pointermove', (e) => { tx = e.clientX / innerWidth * 2 - 1; ty = e.clientY / innerHeight * 2 - 1; }, { passive: true });
  addEventListener('scroll', kick, { passive: true });
  addEventListener('resize', () => setTimeout(measure, 60));
  if (D.fonts && D.fonts.ready) D.fonts.ready.then(measure);
  addEventListener('load', measure);
  setTimeout(measure, 1200);
  measure();
  // pause the loop while the tab is hidden
  D.addEventListener('visibilitychange', () => { if (D.visibilityState === 'visible') kick(); else if (raf) { cancelAnimationFrame(raf); raf = 0; } });
  return { measure };
}

/* the candle rail: one small candle per section on the right edge; the current one glows ember */
export function initRail(H) {
  const D = document, $ = H.$, $$ = H.$$, rail = $('[data-rail]');
  if (!rail) return;
  const secs = $$('[data-sec]');
  rail.innerHTML = secs.map((s, i) => { const bh = 6 + ((i * 7) % 9), bt = 2 + ((i * 5) % (18 - bh)); return `<a href="#${s.id || ''}" style="--bh:${bh}px;--bt:${bt}px" aria-label="${H.esc(s.dataset.sec)}"><span>${H.esc(s.dataset.sec)}</span></a>`; }).join('');
  const links = $$('a', rail);
  links.forEach((a, i) => a.addEventListener('click', (e) => { e.preventDefault(); const t = secs[i]; if (window.lenis) window.lenis.scrollTo(t, { offset: -60 }); else t.scrollIntoView({ behavior: H.REDUCE ? 'auto' : 'smooth' }); }));
  let cur = -1;
  const paint = () => {
    const mid = innerHeight * 0.45; let k = 0;
    secs.forEach((s, i) => { if (s.getBoundingClientRect().top <= mid) k = i; });
    if (k !== cur) { cur = k; links.forEach((a, i) => a.classList.toggle('is-on', i === k)); }
  };
  addEventListener('scroll', () => requestAnimationFrame(paint), { passive: true });
  paint();
}
