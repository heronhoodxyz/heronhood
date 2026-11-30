/* HERONHOOD: the home background (ES module, 2D canvas, one fixed layer behind the page).
   A valley of glowing candlesticks receding in perspective toward a green horizon glow, over a faint grid floor. The candles
   breathe up and down like a live market, the camera leans with the cursor, thin price feeds flow toward the "O" with sparks
   running along them, and a little dust floats. Darker behind the headline (a soft vignette keeps the text clean), brighter
   round the emblem. Below the hero the same field stays on, calmer (fewer feeds, lower light), so no section feels empty.

   Cheap by design: candles are batched into a few stroked paths per depth band (about a dozen strokes a frame), 30 fps on weak
   GPUs / 45 on strong ones, drawn only while the tab is visible, quality steps down by itself if frames run long.
   Reduced motion: one still frame, redrawn on resize.

   import { startField } from './home-field.js?v=26422118b5';  const f = startField({ quality: 'high' | 'low', target: () => ({x, y}) | null }) */

const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function sprite(rgb, n = 48, stops = [[0, 1], [0.25, 0.6], [0.6, 0.12], [1, 0]]) {
  const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'), g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  stops.forEach(([o, a]) => g.addColorStop(o, `rgba(${rgb},${a})`)); x.fillStyle = g; x.fillRect(0, 0, n, n); return c;
}

export function startField(o = {}) {
  const D = document, REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let LOW = o.quality !== 'high';
  const cv = D.createElement('canvas'); cv.className = 'field'; cv.setAttribute('aria-hidden', 'true');
  D.body.prepend(cv);
  const c = cv.getContext('2d', { alpha: true });
  const SPARK = sprite('255,201,77', 32, [[0, 1], [0.2, 0.8], [0.5, 0.2], [1, 0]]);
  const MOTE = sprite('39,224,198', 24, [[0, 0.9], [0.3, 0.4], [1, 0]]);
  const GLOW = sprite('39,224,198', 128, [[0, 0.5], [0.35, 0.18], [0.7, 0.04], [1, 0]]);

  // the candle field: a grid of candles in world space (x across, z away), each with its own slow market
  let candles = [], motes = [], W = 1, H = 1, dpr = 1, budget = 1;
  function build() {
    const r = rng(42), small = W < 700;
    const cols = small ? 13 : 23, rows = (LOW ? 13 : 17) * budget | 0;
    candles = [];
    for (let zi = 0; zi < rows; zi++) {
      for (let xi = 0; xi < cols; xi++) {
        if (r() < 0.18) continue;   // gaps, so it reads as a skyline, not a wall
        const z = 3.4 + zi * 1.05 + r() * 0.4, x = (xi - (cols - 1) / 2) * 1.15 + (r() - 0.5) * 0.5;
        candles.push({ x, z, base: 0.25 + r() * 1.6, amp: 0.15 + r() * 0.55, ph: r() * TAU, sp: 0.15 + r() * 0.35, wick: 0.2 + r() * 0.6, neon: r() < 0.35 });
      }
    }
    candles.sort((a, b) => b.z - a.z);   // far first
    motes = Array.from({ length: small ? 14 : 26 }, () => ({ x: r(), y: r(), v: 0.004 + r() * 0.01, s: 0.6 + r() * 1.4, ph: r() * TAU }));
  }
  function size() {
    W = innerWidth; H = innerHeight;
    dpr = Math.min(devicePixelRatio || 1, LOW ? 1 : 1.5) * (budget < 1 ? 0.85 : 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    build(); frame(performance.now(), true);
  }

  let mx = 0, my = 0, tmx = 0, tmy = 0, k = 1, raf = 0, last = 0, acc = 0, slow = 0, frames = 0;
  const FPS = LOW ? 30 : 45;
  function draw(t) {
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const small = W < 700;
    const hz = H * (small ? 0.64 : 0.6) + my * 10;          // horizon line
    const camX = mx * 0.9, f = Math.min(W, H * 1.4) * 0.55, camH = 1.25 - my * 0.15;
    const tgt = o.target ? o.target() : null;
    const gx = tgt ? tgt.x : W * 0.72;
    const intensity = 0.42 + 0.58 * k;                     // hero: full; further down: calm
    // horizon glow (brighter toward the emblem's side)
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.55 * intensity; c.drawImage(GLOW, gx - W * 0.6, hz - H * 0.32, W * 1.2, H * 0.64);
    c.globalAlpha = 0.25 * intensity; c.drawImage(GLOW, -W * 0.2, hz - H * 0.2, W * 1.4, H * 0.4);
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    // the grid floor: lines across (constant z) and lines toward the vanishing point
    c.lineWidth = 1;
    c.strokeStyle = `rgba(39, 224, 198,${(0.09 * intensity).toFixed(3)})`;
    c.beginPath();
    for (let z = 1.6; z < 22; z *= 1.16) { const y = hz + camH * f / z; if (y > H) continue; c.moveTo(0, y); c.lineTo(W, y); }
    for (let xi = -16; xi <= 16; xi++) { const x0 = W / 2 + (xi * 1.15 - camX) * f / 1.6, x1 = W / 2 + (xi * 1.15 - camX) * f / 40; c.moveTo(x0, hz + camH * f / 1.6); c.lineTo(x1, hz + camH * f / 40); }
    c.stroke();
    // candles, far → near, batched by depth band and colour
    const BANDS = 6, paths = [];
    for (let i = 0; i < BANDS * 2; i++) paths.push({ body: new Path2D(), wick: new Path2D(), fill: new Path2D() });
    for (const cd of candles) {
      const s = f / cd.z, sx = W / 2 + (cd.x - camX) * s;
      if (sx < -40 || sx > W + 40) continue;
      const floorY = hz + camH * s;
      const v = cd.base + Math.sin(t * cd.sp + cd.ph) * cd.amp, open = cd.base + Math.sin(t * cd.sp + cd.ph - 0.9) * cd.amp;
      if (floorY > H + 60) continue;
      const top = floorY - Math.max(v, open) * s * 0.6, bot = floorY - Math.min(v, open) * s * 0.6 + 0.5;
      const w = Math.max(1.2, s * 0.13), wick = cd.wick * s * 0.3;
      const band = Math.min(BANDS - 1, Math.floor((cd.z - 3.4) / 18 * BANDS)), p = paths[band + (cd.neon ? BANDS : 0)];
      p.body.rect(sx - w / 2, top, w, Math.max(1, bot - top));
      p.wick.moveTo(sx, top - wick); p.wick.lineTo(sx, top); p.wick.moveTo(sx, bot); p.wick.lineTo(sx, bot + wick * 0.6);
      if (v < open) p.fill.rect(sx - w / 2, top, w, Math.max(1, bot - top));   // falling candles are filled, rising ones hollow
    }
    for (let i = 0; i < paths.length; i++) {
      const band = i % BANDS, neon = i >= BANDS, a = (band === 0 ? 0.38 : 0.6 - band * 0.08) * intensity, rgb = neon ? '255,111,97' : (i % 3 ? '39,224,198' : '142,108,255');
      c.fillStyle = `rgba(${rgb},${(a * 0.22).toFixed(3)})`; c.fill(paths[i].fill);
      c.strokeStyle = `rgba(${rgb},${(a * 0.75).toFixed(3)})`; c.lineWidth = band < 2 ? 1.3 : 1; c.stroke(paths[i].body); c.stroke(paths[i].wick);
    }
    // price feeds flowing toward the emblem, sparks running along them (hero only, they fade out below it)
    if (tgt && k > 0.05) {
      const n = small ? 3 : 6, a = 0.22 * k;
      c.lineWidth = 1;
      for (let i = 0; i < n; i++) {
        const sx = (i / (n - 1)) * W * 0.55 - W * 0.05, sy = H * (0.78 + 0.18 * Math.sin(i * 1.7)), c1x = sx + W * 0.25, c1y = sy - H * (0.15 + 0.1 * Math.cos(i)), c2x = tgt.x - W * 0.12, c2y = tgt.y + H * (0.12 * Math.sin(i * 2.3));
        const g = c.createLinearGradient(sx, sy, tgt.x, tgt.y); g.addColorStop(0, 'rgba(39, 224, 198,0)'); g.addColorStop(0.7, `rgba(39, 224, 198,${a.toFixed(3)})`); g.addColorStop(1, 'rgba(255, 111, 97,0)');
        c.strokeStyle = g; c.beginPath(); c.moveTo(sx, sy); c.bezierCurveTo(c1x, c1y, c2x, c2y, tgt.x, tgt.y); c.stroke();
        // two sparks per feed
        c.globalCompositeOperation = 'lighter';
        for (let j = 0; j < 2; j++) {
          const u = ((t * (0.08 + i * 0.013) + j * 0.5 + i * 0.17) % 1), iu = 1 - u;
          const px = iu * iu * iu * sx + 3 * iu * iu * u * c1x + 3 * iu * u * u * c2x + u * u * u * tgt.x;
          const py = iu * iu * iu * sy + 3 * iu * iu * u * c1y + 3 * iu * u * u * c2y + u * u * u * tgt.y;
          c.globalAlpha = Math.sin(Math.PI * u) * k; c.drawImage(SPARK, px - 7, py - 7, 14, 14);
        }
        c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
      }
    }
    // dust
    c.globalCompositeOperation = 'lighter';
    for (const m of motes) {
      const y = ((m.y - t * m.v) % 1 + 1) % 1, x = m.x + Math.sin(t * 0.3 + m.ph) * 0.01 + mx * 0.01 * m.s;
      c.globalAlpha = (0.25 + 0.35 * Math.sin(t + m.ph) ** 2) * intensity; c.drawImage(MOTE, x * W - 6 * m.s, y * H - 6 * m.s, 12 * m.s, 12 * m.s);
    }
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    // keep the headline clean: a soft dark pool behind the copy (left on desktop, top on phones)
    const vx = small ? W * 0.5 : W * 0.28, vy = small ? H * 0.42 : H * 0.42, vr = small ? W * 0.9 : W * 0.42;
    const vg = c.createRadialGradient(vx, vy, vr * 0.1, vx, vy, vr);
    vg.addColorStop(0, `rgba(9, 11, 22,${(0.78 * k + 0.25).toFixed(3)})`); vg.addColorStop(0.65, `rgba(9, 11, 22,${(0.4 * k + 0.1).toFixed(3)})`); vg.addColorStop(1, 'rgba(9, 11, 22,0)');
    c.fillStyle = vg; c.fillRect(0, 0, W, H);
    // and fade the very top into the nav
    const tg = c.createLinearGradient(0, 0, 0, H * 0.25); tg.addColorStop(0, 'rgba(9, 11, 22,.9)'); tg.addColorStop(1, 'rgba(9, 11, 22,0)');
    c.fillStyle = tg; c.fillRect(0, 0, W, H * 0.25);
  }
  function frame(now, force) {
    raf = 0;
    if (D.visibilityState !== 'visible' && !force) { last = 0; return; }
    const dt = last ? (now - last) / 1000 : 0; last = now; acc += dt;
    mx += (tmx - mx) * Math.min(1, dt * 3); my += (tmy - my) * Math.min(1, dt * 3);
    if (force || acc >= 1 / FPS - 0.002) {
      const t0 = performance.now(); draw(REDUCE ? 3 : now / 1000); const cost = performance.now() - t0; acc = 0;
      // adaptive quality: if drawing keeps costing more than 9 ms, thin the field once
      frames++; if (cost > 9) slow++;
      if (frames === 60) { if (slow > 25 && budget > 0.6) { budget = 0.6; LOW = true; size(); } frames = 0; slow = 0; }
    }
    if (!REDUCE) raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf && !REDUCE) { last = 0; raf = requestAnimationFrame(frame); } };
  addEventListener('pointermove', (e) => { tmx = (e.clientX / innerWidth - 0.5) * 2; tmy = (e.clientY / innerHeight - 0.5) * 2; }, { passive: true });
  let rw = 0; addEventListener('resize', () => { if (Math.abs(innerWidth - rw) < 2 && innerWidth < 1000) return; rw = innerWidth; size(); });
  D.addEventListener('visibilitychange', () => { if (D.visibilityState === 'visible') kick(); });
  rw = innerWidth; size(); kick();
  return {
    setIntensity(v) { k = clamp(v); if (REDUCE) draw(3); },
    pause() { if (raf) cancelAnimationFrame(raf); raf = 0; },
    resume: kick,
  };
}
