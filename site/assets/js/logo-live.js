/* HERONHOOD — the live HD logo for the nav: the bronze 3D "O", pre-rendered from heron-emblem.js as a seamless looping sprite
   (64 frames: a ±31° turn with a slight tilt, the copper rims flashing, the ember glow breathing). No WebGL: one canvas, drawImage. ES module.

   Markup: <span class="brand__o" data-logo-live></span>  and  <script type="module" src="/assets/js/logo-live.js"></script>
           every [data-logo-live] mounts by itself (give it a size, e.g. width/height 32px).
   Or:     import { mountLogo } from '/assets/js/logo-live.js'; const h = mountLogo(el, { fps: 24 }); … h.dispose();

   Until the sprite is decoded the element shows the static HD frame (assets/img/logo-o-3x.webp) as its background, so there is
   never an empty box. Plays at ~24 fps only while on screen and the tab is visible. prefers-reduced-motion → the static frame.
   Files: assets/img/logo-o-sprite.webp (+ .png fallback): 8 × 8 frames of 120 px (transparent); assets/img/logo-o-3x.(webp|png). */
const IMG = (n) => new URL('../img/' + n, import.meta.url).href;
export const LOGO_SPRITE = { frames: 64, cols: 8, file: 'logo-o-sprite' };
const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function mountLogo(el, opts = {}) {
  if (!el) throw new Error('logo-live: no element');
  const fps = +opts.fps || 24;
  const st = el.style;
  if (getComputedStyle(el).position === 'static') st.position = 'relative';
  if (getComputedStyle(el).display === 'inline') st.display = 'inline-block';
  st.backgroundImage = `url("${IMG('logo-o-3x.webp')}")`; st.backgroundSize = 'contain'; st.backgroundRepeat = 'no-repeat'; st.backgroundPosition = 'center';
  const noop = { mode: 'still', pause() {}, resume() {}, dispose() { st.backgroundImage = ''; } };
  if (REDUCED || opts.still) return noop;

  const cv = document.createElement('canvas');
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
  const ctx = cv.getContext('2d');
  if (!ctx) return noop;
  let img = null, S = 0, raf = 0, last = -1, t0 = 0, onScreen = true, tabOn = !document.hidden, paused = false, dead = false, shown = false;

  function size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const w = Math.max(1, Math.round((el.clientWidth || 32) * dpr)), h = Math.max(1, Math.round((el.clientHeight || 32) * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; last = -1; }
  }
  function draw(i) {
    size();
    const c = i % LOGO_SPRITE.cols, r = Math.floor(i / LOGO_SPRITE.cols);
    const d = Math.min(cv.width, cv.height);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, c * S, r * S, S, S, (cv.width - d) / 2, (cv.height - d) / 2, d, d);
    if (!shown) { shown = true; el.appendChild(cv); st.backgroundImage = 'none'; }
  }
  const want = () => !dead && !paused && onScreen && tabOn && !!img;
  function tick(now) {
    raf = 0;
    if (!want()) return;
    if (!t0) t0 = now;
    const i = Math.floor(((now - t0) / 1000) * fps) % LOGO_SPRITE.frames;
    if (i !== last) { last = i; draw(i); }
    raf = requestAnimationFrame(tick);
  }
  const kick = () => { if (want() && !raf) raf = requestAnimationFrame(tick); };
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; kick(); }) : null;
  if (io) io.observe(el);
  const vis = () => { tabOn = !document.hidden; kick(); };
  document.addEventListener('visibilitychange', vis);

  const load = (src) => new Promise((res, rej) => { const im = new Image(); im.decoding = 'async'; im.onload = () => res(im); im.onerror = rej; im.src = src; });
  load(IMG(LOGO_SPRITE.file + '.webp')).catch(() => load(IMG(LOGO_SPRITE.file + '.png'))).then((im) => {
    if (dead) return;
    img = im; S = Math.floor(im.naturalWidth / LOGO_SPRITE.cols);
    draw(0); kick();
  }).catch(() => { /* the static frame stays */ });

  return {
    mode: 'sprite',
    pause() { paused = true; if (raf) { cancelAnimationFrame(raf); raf = 0; } },
    resume() { paused = false; kick(); },
    dispose() { dead = true; if (raf) cancelAnimationFrame(raf); if (io) io.disconnect(); document.removeEventListener('visibilitychange', vis); cv.remove(); st.backgroundImage = ''; },
  };
}

// auto-mount every [data-logo-live]
if (typeof document !== 'undefined') {
  const run = () => document.querySelectorAll('[data-logo-live]').forEach((el) => { if (!el.__logoLive) el.__logoLive = mountLogo(el, { fps: +el.dataset.fps || 24 }); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true }); else run();
}
