/* HERONHOOD: the night desk behind every page with body[data-sky] (loaded by core.js after first paint). ES module, no dependencies.

   import { startSky } from './home-night.js?v=03548412ab';
   const sky = startSky({ mode: 'full' | 'calm', quality: 'high' | 'low' });
   sky.burst(x, y, n)      // a puff of sparks at a viewport point (gold buttons, the CA copy)
   sky.setDim(k)           // 0..1: 1 = something covers the whole screen, drawing stops
   sky.setLantern(x, y)    // where the light rests when there is no cursor (viewport px; null = top right)
   sky.pause(); sky.resume();

   One fixed canvas over the CSS layer (.sky: lantern glow + chart grid):
     - the candle light: a warm glow that follows the cursor with a little lag and a flame's flicker, and lights the chart grid
       lines near it (a few gradient strokes, only where the light falls);
     - embers that rise from the bottom and drift, brighter and pushed aside near the light;
     - fireflies (amber) that wander and blink.
   Sprites are drawn once; a frame is a few dozen drawImage calls. 30 fps on weak GPUs, paused on a hidden tab and on reduced
   motion (one still frame). Touch screens: the light rests at the lantern and drifts slowly. */

const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
function glow(rgb, n = 64, stops = [[0, 1], [0.2, 0.75], [0.45, 0.22], [1, 0]]) {
  const c = mk(n, n), x = c.getContext('2d'), g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  stops.forEach(([o, a]) => g.addColorStop(o, `rgba(${rgb},${a})`));
  x.fillStyle = g; x.fillRect(0, 0, n, n); return c;
}

export function startSky({ mode = 'full', quality = 'low' } = {}) {
  const D = document, host = D.querySelector('.sky');
  if (!host) return null;
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const LOW = quality !== 'high';
  if (!host.querySelector('.sky__grid')) { const gEl = D.createElement('div'); gEl.className = 'sky__grid'; host.prepend(gEl); }
  const cv = D.createElement('canvas'); host.appendChild(cv);
  const c = cv.getContext('2d');
  const GRID = 64;
  const LIGHT = glow('39,224,198', 256, [[0, 0.5], [0.25, 0.22], [0.55, 0.07], [1, 0]]);
  const CORE = glow('226,255,102', 128, [[0, 0.55], [0.3, 0.2], [1, 0]]);
  const EMBER = glow('39,224,198', 32, [[0, 1], [0.18, 0.9], [0.4, 0.25], [1, 0]]);
  const EMBER_HOT = glow('226,255,102', 32, [[0, 1], [0.2, 0.85], [0.45, 0.2], [1, 0]]);
  const FLY = glow('255,201,77', 32, [[0, 1], [0.15, 0.9], [0.4, 0.2], [1, 0]]);

  let W = 0, H = 0, dpr = 1, dim = 0, paused = false, raf = 0, last = 0, acc = 0;
  let mx = -1, my = -1, lx = 0, ly = 0, hasPointer = false, rest = null, moved = 0;
  const calm = mode === 'calm';
  const nE = calm ? 6 : (LOW ? 10 : 14), nF = 0;
  const embers = [], flies = [], sparks = [];
  const rnd = Math.random;
  function spawnEmber(e, initial) {
    e.x = rnd() * W; e.y = initial ? rnd() * H : H + 10 + rnd() * 40;
    e.vy = -(14 + rnd() * 34); e.sw = 10 + rnd() * 30; e.ph = rnd() * TAU; e.fr = 0.4 + rnd() * 1.1;
    e.s = 2.2 + rnd() * 4.2; e.life = 0; e.max = (H + 60) / -e.vy * (0.55 + rnd() * 0.5); e.hot = rnd() < 0.3; e.px = 0;
    return e;
  }
  function spawnFly(f) { f.x = rnd() * W; f.y = H * (0.2 + rnd() * 0.75); f.a = rnd() * TAU; f.sp = 8 + rnd() * 14; f.ph = rnd() * TAU; f.bl = 0.25 + rnd() * 0.5; return f; }

  function size() {
    W = innerWidth; H = innerHeight;
    dpr = Math.min(devicePixelRatio || 1, LOW ? 1 : 1.5);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    if (!embers.length) { for (let i = 0; i < nE; i++) embers.push(spawnEmber({}, true)); for (let i = 0; i < nF; i++) flies.push(spawnFly({})); }
    if (!hasPointer) { const r = restAt(); lx = r.x; ly = r.y; }
    draw(0, 0);
  }
  const restAt = () => rest || { x: W * 0.78, y: H * 0.26 };

  function litGrid(x, y, R, a) {
    // the chart grid (.sky__grid: rows every 64 px, columns every 64 px) lit only where the light falls
    c.lineWidth = 1;
    const y0 = Math.ceil((y - R) / GRID) * GRID, y1 = y + R;
    for (let gy = y0; gy <= y1; gy += GRID) {
      const dy = Math.abs(gy - y), half = Math.sqrt(Math.max(0, R * R - dy * dy)); if (half < 8) continue;
      const al = a * (1 - dy / R) * 0.34;
      const g = c.createLinearGradient(x - half, 0, x + half, 0);
      g.addColorStop(0, 'rgba(255, 111, 97,0)'); g.addColorStop(0.5, `rgba(255, 111, 97,${al})`); g.addColorStop(1, 'rgba(255, 111, 97,0)');
      c.strokeStyle = g; c.beginPath(); c.moveTo(x - half, gy + 0.5); c.lineTo(x + half, gy + 0.5); c.stroke();
    }
    const x0 = Math.ceil((x - R) / GRID) * GRID, x1 = x + R;
    for (let gx = x0; gx <= x1; gx += GRID) {
      const dx = Math.abs(gx - x), half = Math.sqrt(Math.max(0, R * R - dx * dx)); if (half < 8) continue;
      const al = a * (1 - dx / R) * 0.22;
      const g = c.createLinearGradient(0, y - half, 0, y + half);
      g.addColorStop(0, 'rgba(255, 111, 97,0)'); g.addColorStop(0.5, `rgba(255, 111, 97,${al})`); g.addColorStop(1, 'rgba(255, 111, 97,0)');
      c.strokeStyle = g; c.beginPath(); c.moveTo(gx + 0.5, y - half); c.lineTo(gx + 0.5, y + half); c.stroke();
    }
  }

  function draw(t, dt) {
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    if (dim >= 0.999) return;
    c.globalAlpha = 1 - dim;
    // the light: follows the cursor (or rests at the lantern and drifts), flickers like a flame
    let tx, ty;
    if (hasPointer && mx >= 0) { tx = mx; ty = my; }
    else { const r = restAt(); tx = r.x + Math.sin(t * 0.21) * W * 0.04; ty = r.y + Math.sin(t * 0.17 + 1) * H * 0.03; }
    const k = dt ? 1 - Math.exp(-dt * (hasPointer ? 7 : 1.5)) : 1;
    lx += (tx - lx) * k; ly += (ty - ly) * k;
    const fl = 0.86 + 0.08 * Math.sin(t * 7.3) + 0.05 * Math.sin(t * 13.1 + 1.3) + 0.04 * Math.sin(t * 2.1);
    const R = (FINE ? 520 : 380) * (calm ? 0.85 : 1);
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = (1 - dim) * fl * 0.26;
    c.drawImage(LIGHT, lx - R, ly - R, R * 2, R * 2);
    c.globalCompositeOperation = 'source-over';
    c.globalCompositeOperation = 'lighter';
    // embers
    for (const e of embers) {
      if (dt) {
        e.life += dt; e.y += e.vy * dt;
        const dx = e.x - lx, dy = e.y - ly, d2 = dx * dx + dy * dy;
        if (d2 < 48400) { const d = Math.sqrt(d2) || 1, f = (1 - d / 220) * 60 * dt; e.px += dx / d * f; }
        e.px *= 1 - Math.min(1, dt * 1.5);
        e.x += e.px * dt * 6;
        if (e.y < -20 || e.life > e.max) spawnEmber(e, false);
      }
      const x = e.x + Math.sin(t * e.fr + e.ph) * e.sw, fade = clamp(e.life / 1.2) * clamp((e.max - e.life) / 1.6);
      const dx = x - lx, dy = e.y - ly, near = clamp(1 - Math.sqrt(dx * dx + dy * dy) / 260);
      const tw = 0.55 + 0.45 * Math.sin(t * (4 + e.fr * 3) + e.ph);
      const a = fade * (0.12 + 0.25 * tw + 0.4 * near) * (1 - dim);
      if (a < 0.02) continue;
      const s = e.s * (1 + near * 0.8) * 2.4;
      c.globalAlpha = Math.min(1, a);
      c.drawImage(e.hot || near > 0.5 ? EMBER_HOT : EMBER, x - s, e.y - s, s * 2, s * 2);
    }
    // fireflies
    for (const f of flies) {
      if (dt) {
        f.a += (Math.sin(t * 0.7 + f.ph) * 0.9) * dt; f.x += Math.cos(f.a) * f.sp * dt; f.y += Math.sin(f.a) * f.sp * dt * 0.6;
        if (f.x < -30 || f.x > W + 30 || f.y < H * 0.1 || f.y > H + 30) spawnFly(f);
      }
      const b = Math.pow(Math.max(0, Math.sin(t * f.bl * 2.2 + f.ph)), 6);
      if (b < 0.03) continue;
      c.globalAlpha = b * 0.9 * (1 - dim);
      c.drawImage(FLY, f.x - 9, f.y - 9, 18, 18);
    }
    // sparks from bursts
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      if (dt) { s.life += dt; s.vx *= 1 - dt * 1.8; s.vy = s.vy * (1 - dt * 1.8) - 40 * dt; s.x += s.vx * dt; s.y += s.vy * dt; }
      const u = s.life / s.max; if (u >= 1) { sparks.splice(i, 1); continue; }
      c.globalAlpha = (1 - u) * (1 - dim);
      const z = s.s * (1 - u * 0.5) * 2.4;
      c.drawImage(u < 0.3 ? EMBER_HOT : EMBER, s.x - z, s.y - z, z * 2, z * 2);
    }
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  }

  const STEP = LOW ? 1 / 30 : 1 / 60;
  function frame(now) {
    raf = 0;
    if (paused || dim >= 0.999 || D.visibilityState !== 'visible') { last = 0; return; }
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
    acc += dt;
    if (acc >= STEP - 0.002 || !dt) { draw(now / 1000, Math.min(0.1, acc || STEP)); acc = 0; }
    raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf && !REDUCE) raf = requestAnimationFrame(frame); };

  addEventListener('resize', () => { size(); });
  if (FINE) addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; mx = e.clientX; my = e.clientY; if (!hasPointer) { hasPointer = true; } moved = performance.now(); }, { passive: true });
  D.addEventListener('pointerleave', () => { hasPointer = false; mx = -1; });
  D.addEventListener('visibilitychange', () => { if (D.visibilityState === 'visible') kick(); });
  size();
  host.classList.add('is-live');
  if (REDUCE) { draw(2.2, 0); addEventListener('resize', () => draw(2.2, 0)); }
  else kick();

  return {
    burst(x, y, n = 14) {
      if (REDUCE) return;
      for (let i = 0; i < n; i++) { const a = rnd() * TAU, v = 60 + rnd() * 180; sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, s: 1.6 + rnd() * 2.6, life: 0, max: 0.7 + rnd() * 0.7 }); }
      kick();
    },
    setDim(k) { const was = dim; dim = clamp(k); if (dim >= 0.999 && was < 0.999) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); } if (dim < 0.999) kick(); },
    setLantern(x, y) { rest = x == null ? null : { x, y }; },
    get light() { return { x: lx, y: ly }; },
    pause() { paused = true; },
    resume() { paused = false; kick(); },
  };
}
