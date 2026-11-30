/* HERONHOOD: "What it watches" (ES module). The 32 Lighter perps as a slowly turning globe of linked nodes (2D canvas).
   Nodes sit on a sphere (crypto round the top, stocks below), each linked to its nearest neighbours; size follows the size of
   today's move, colour its direction (green up, ember down). Drag to turn it, hover a node for its live price.
   Only draws while on screen; reduced motion: a still frame that still turns when dragged. */
import { markets as getMarkets, ORDER, CRYPTO, px, pct } from './home-lighter.js?v=052eab082d';

const TAU = Math.PI * 2;
export function initGlobe(H) {
  const $ = H.$, cv = $('[data-globe]'); if (!cv) return null;
  const box = cv.parentElement, hoverEl = $('[data-globe-hover]');
  const c = cv.getContext('2d');
  // node positions: Fibonacci points, crypto first so they gather near the top
  const syms = ORDER.slice().sort((a, b) => (CRYPTO.has(b) ? 1 : 0) - (CRYPTO.has(a) ? 1 : 0));
  const N = syms.length;
  const nodes = syms.map((s, i) => {
    const y = 1 - (i + 0.5) / N * 2, r = Math.sqrt(1 - y * y), th = i * Math.PI * (3 - Math.sqrt(5));
    return { s, x: Math.cos(th) * r, y, z: Math.sin(th) * r, ch: 0, last: null, sx: 0, sy: 0, sz: 0, sc: 1 };
  });
  const links = [];
  nodes.forEach((a, i) => {
    const d = nodes.map((b, j) => ({ j, d: (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 })).filter((o) => o.j !== i).sort((p, q) => p.d - q.d).slice(0, 3);
    d.forEach((o) => { if (!links.some((l) => (l[0] === o.j && l[1] === i))) links.push([i, o.j]); });
  });
  let W = 1, Hh = 1, dpr = 1, rotY = 0.4, rotX = -0.32, vy = 0.12, drag = null, hover = -1, raf = 0, on = false, last = 0;
  function size() { const r = box.getBoundingClientRect(); dpr = Math.min(devicePixelRatio || 1, 2); W = Math.max(1, r.width); Hh = Math.max(1, r.height); cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr); draw(); }
  function project() {
    const R = Math.min(W, Hh) * 0.4, cx = W / 2, cy = Hh / 2;
    const cyR = Math.cos(rotY), syR = Math.sin(rotY), cxR = Math.cos(rotX), sxR = Math.sin(rotX);
    for (const n of nodes) {
      const x1 = n.x * cyR + n.z * syR, z1 = -n.x * syR + n.z * cyR;
      const y2 = n.y * cxR - z1 * sxR, z2 = n.y * sxR + z1 * cxR;
      const p = 1 / (1 - z2 * 0.28);
      n.sx = cx + x1 * R * p; n.sy = cy - y2 * R * p; n.sz = z2; n.sc = p;
    }
    return R;
  }
  function draw() {
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, Hh);
    const R = project();
    // the sphere's faint outline and a soft ember glow behind it
    const g = c.createRadialGradient(W / 2, Hh / 2, R * 0.2, W / 2, Hh / 2, R * 1.25);
    g.addColorStop(0, 'rgba(255, 111, 97,.06)'); g.addColorStop(1, 'rgba(255, 111, 97,0)');
    c.fillStyle = g; c.fillRect(0, 0, W, Hh);
    c.strokeStyle = 'rgba(245, 243, 255,.06)'; c.lineWidth = 1; c.beginPath(); c.arc(W / 2, Hh / 2, R * 1.02, 0, TAU); c.stroke();
    // links, back to front
    for (const [i, j] of links) {
      const a = nodes[i], b = nodes[j], depth = (a.sz + b.sz) / 2, al = 0.06 + 0.22 * (depth + 1) / 2;
      const hi = hover === i || hover === j;
      c.strokeStyle = hi ? 'rgba(255, 111, 97,.7)' : `rgba(245, 243, 255,${al.toFixed(3)})`; c.lineWidth = hi ? 1.4 : 1;
      c.beginPath(); c.moveTo(a.sx, a.sy); c.lineTo(b.sx, b.sy); c.stroke();
    }
    const order = nodes.map((n, i) => i).sort((p, q) => nodes[p].sz - nodes[q].sz);
    c.font = "500 10.5px 'Geist Mono', ui-monospace, monospace"; c.textBaseline = 'middle';
    for (const i of order) {
      const n = nodes[i], front = (n.sz + 1) / 2, mv = Math.min(1, Math.abs(n.ch) / 3);
      const r = (2.4 + mv * 4.2) * n.sc, up = n.ch >= 0;
      const col = up ? '39,224,198' : '255,90,78';
      if (front > 0.35 || hover === i) {   // a halo on the near side
        c.fillStyle = `rgba(${col},${(0.12 + 0.18 * front).toFixed(3)})`; c.beginPath(); c.arc(n.sx, n.sy, r * 3.2, 0, TAU); c.fill();
      }
      c.fillStyle = hover === i ? '#fff' : `rgba(${up ? '243,244,236' : '255,120,110'},${(0.35 + 0.65 * front).toFixed(3)})`;
      c.beginPath(); c.arc(n.sx, n.sy, r, 0, TAU); c.fill();
      if (front > 0.55 || hover === i) { c.fillStyle = `rgba(245, 243, 255,${(0.25 + 0.6 * front).toFixed(3)})`; c.fillText(n.s, n.sx + r + 6, n.sy); }
    }
  }
  function frame(now) {
    raf = 0; if (!on) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; last = now;
    if (!drag) { rotY += vy * dt; vy += (0.12 - vy) * (1 - Math.exp(-dt * 1.5)); }
    draw();
    if (!H.REDUCE || drag) raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf && on) { last = 0; raf = requestAnimationFrame(frame); } };
  box.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, ry: rotY, rx: rotX, t: performance.now() }; box.setPointerCapture(e.pointerId); kick(); });
  box.addEventListener('pointermove', (e) => {
    const r = box.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; rotY = drag.ry + dx * 0.008; rotX = Math.max(-1.1, Math.min(1.1, drag.rx + dy * 0.006)); vy = dx * 0.0006; kick(); }
    let best = -1, bd = 18 * 18;
    nodes.forEach((n, i) => { const d = (n.sx - x) ** 2 + (n.sy - y) ** 2; if (d < bd && n.sz > -0.2) { bd = d; best = i; } });
    if (best !== hover) {
      hover = best;
      if (hoverEl) { const n = nodes[best]; hoverEl.innerHTML = n ? `<b>${H.esc(n.s)}</b> ${n.last != null ? H.esc(px(n.last)) : ''} <span class="${n.ch >= 0 ? 'up' : 'down'}">${H.esc(pct(n.ch))}</span>` : 'Hover a node for its price'; }
      if (H.REDUCE) draw();
    }
  });
  box.addEventListener('pointerup', () => { drag = null; });
  box.addEventListener('pointerleave', () => { if (!drag) { hover = -1; if (H.REDUCE) draw(); } });
  new IntersectionObserver((es) => { on = es[es.length - 1].isIntersecting; if (on) kick(); }, { rootMargin: '100px 0px' }).observe(box);
  addEventListener('resize', size);
  size();
  async function load() {
    try {
      const list = await getMarkets();
      list.forEach((m) => { const n = nodes.find((x) => x.s === m.sym); if (n) { n.ch = m.change24h; n.last = m.last; } });
      draw();
    } catch (e) { setTimeout(load, 15000); }
  }
  load(); setInterval(() => { if (on && document.visibilityState === 'visible') load(); }, 60000);
  return { draw };
}
