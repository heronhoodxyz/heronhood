/* HERONHOOD: candlesticks drawn in light (ES module). One geometry, three painters:
     paintChart(ctx, geo, o)        the finished chart (glow baked in with shadowBlur; call once per data change / resize)
     paintIgnite(ctx, geo, k, t)    the same candles catching fire one by one, k = 0..1 (cheap: no shadows, sprites only)
     layout(candles, box, o)        → geometry in the box's pixel space
   Up candles are hollow amber outlines, down candles are filled ember: the heron's lantern colours, not a trading terminal's. */

const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const seg = (v, a, b) => clamp((v - a) / (b - a));
export const UP = '39,224,198', DOWN = '255,90,78';

let GLOW = null;
function glowSprite() {
  if (GLOW) return GLOW;
  const n = 64, c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d'), g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  g.addColorStop(0, 'rgba(255, 148, 136,1)'); g.addColorStop(0.25, 'rgba(255, 111, 97,.55)'); g.addColorStop(0.6, 'rgba(255, 111, 97,.12)'); g.addColorStop(1, 'rgba(255, 111, 97,0)');
  x.fillStyle = g; x.fillRect(0, 0, n, n); return (GLOW = c);
}

/** box = {x, y, w, h}; o.axis (px reserved on the right for labels), o.padY */
export function layout(candles, box, o = {}) {
  const list = (candles || []).filter((c) => Number.isFinite(c.h) && Number.isFinite(c.l));
  const axis = o.axis == null ? 56 : o.axis, padY = o.padY == null ? 14 : o.padY;
  if (list.length < 2) return { box, items: [], lo: 0, hi: 1, axis };
  let lo = Infinity, hi = -Infinity;
  list.forEach((c) => { lo = Math.min(lo, c.l); hi = Math.max(hi, c.h); });
  const span = hi - lo || hi * 0.01 || 1; lo -= span * 0.06; hi += span * 0.06;
  const iw = Math.max(10, box.w - axis), ih = Math.max(10, box.h - padY * 2), n = list.length;
  const step = iw / n, bw = Math.max(1.5, Math.min(14, step * 0.62));
  const Y = (v) => box.y + padY + (1 - (v - lo) / (hi - lo)) * ih;
  const items = list.map((c, i) => {
    const cx = box.x + step * (i + 0.5), up = c.c >= c.o;
    const yo = Y(c.o), yc = Y(c.c);
    return { cx, bw, up, top: Math.min(yo, yc), bot: Math.max(Math.max(yo, yc), Math.min(yo, yc) + 1.2), hy: Y(c.h), ly: Y(c.l), live: !!c.live, c };
  });
  return { box, items, lo, hi, Y, axis, step, padY, ih };
}

function grid(ctx, geo, alpha, o) {
  const { box, lo, hi, Y, axis } = geo;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.font = `500 ${o.fontPx || 10.5}px 'JetBrains Mono', ui-monospace, monospace`;
  ctx.textBaseline = 'middle';
  for (let k = 0; k <= 4; k++) {
    const v = lo + (hi - lo) * (k / 4), y = Math.round(Y(v)) + 0.5;
    ctx.strokeStyle = `rgba(245, 243, 255,${0.06 * alpha})`;
    ctx.beginPath(); ctx.moveTo(box.x, y); ctx.lineTo(box.x + box.w - axis + 6, y); ctx.stroke();
    if (o.labels !== false) { ctx.fillStyle = `rgba(245, 243, 255,${0.42 * alpha})`; ctx.fillText(fmtAxis(v), box.x + box.w - axis + 10, y); }
  }
  ctx.restore();
}
function fmtAxis(v) { const a = Math.abs(v); return a >= 10000 ? Math.round(v).toLocaleString('en-US') : a >= 100 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toFixed(4); }

function candle(ctx, it, a, lw) {
  const x = Math.round(it.cx) + 0.5;
  ctx.globalAlpha = a;
  ctx.strokeStyle = `rgb(${it.up ? UP : DOWN})`;
  ctx.lineWidth = lw;
  ctx.beginPath(); ctx.moveTo(x, it.hy); ctx.lineTo(x, it.top); ctx.moveTo(x, it.bot); ctx.lineTo(x, it.ly); ctx.stroke();
  const w = it.bw, h = it.bot - it.top;
  if (it.up) { ctx.strokeRect(Math.round(it.cx - w / 2) + 0.5, it.top, Math.max(1, Math.round(w) - 1), h); }
  else { ctx.fillStyle = `rgb(${DOWN})`; ctx.fillRect(Math.round(it.cx - w / 2), it.top, Math.max(1, Math.round(w)), h); }
}

/** the finished chart. o: { glow (true), labels (true), alpha (1), lastTag (true), fontPx } */
export function paintChart(ctx, geo, o = {}) {
  const a = o.alpha == null ? 1 : o.alpha;
  if (!geo.items.length) return;
  grid(ctx, geo, a, o);
  ctx.save();
  const lw = o.lw || (geo.step > 9 ? 1.4 : 1.1);
  if (o.glow !== false) { ctx.shadowBlur = o.blur || 10; }
  for (const it of geo.items) { if (o.glow !== false) ctx.shadowColor = `rgba(${it.up ? UP : DOWN},.85)`; candle(ctx, it, a * (it.live ? 0.75 : 1), lw); }
  ctx.restore();
  if (o.lastTag !== false) lastTag(ctx, geo, a, o);
}
function lastTag(ctx, geo, a, o) {
  const it = geo.items[geo.items.length - 1], v = it.c.c, y = Math.round(geo.Y(v)) + 0.5, { box, axis } = geo;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(255, 111, 97,.55)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(box.x, y); ctx.lineTo(box.x + box.w - axis + 4, y); ctx.stroke(); ctx.setLineDash([]);
  if (o.labels !== false) {
    const txt = fmtAxis(v); ctx.font = `600 ${o.fontPx || 10.5}px 'JetBrains Mono', ui-monospace, monospace`;
    const tw = ctx.measureText(txt).width + 10, x = box.x + box.w - axis + 4, h = 18;
    ctx.fillStyle = 'rgb(255, 111, 97)'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y - h / 2, tw, h, 4) : ctx.rect(x, y - h / 2, tw, h); ctx.fill();
    ctx.fillStyle = '#0C1024'; ctx.textBaseline = 'middle'; ctx.fillText(txt, x + 5, y + 0.5);
  }
  ctx.restore();
}

/** the candles catching fire left → right. k 0..1 over the whole set; t = seconds (flicker). o: { alpha, labels } */
export function paintIgnite(ctx, geo, k, t = 0, o = {}) {
  const n = geo.items.length; if (!n) return;
  const A = o.alpha == null ? 1 : o.alpha, G = glowSprite();
  grid(ctx, geo, A * seg(k, 0, 0.25), { ...o, labels: o.labels !== false && k > 0.2 });
  const lw = geo.step > 9 ? 1.4 : 1.1;
  const span = 0.78, win = 0.22;   // each candle's own window inside k
  for (let i = 0; i < n; i++) {
    const it = geo.items[i], u = seg(k, (i / n) * span, (i / n) * span + win);
    if (u <= 0) continue;
    const x = Math.round(it.cx) + 0.5;
    // 1) a spark climbs the lower wick and lights it, 2) the body fills with light, 3) a flash that settles
    const fuse = seg(u, 0, 0.45), body = seg(u, 0.35, 0.8), flash = Math.max(0, 1 - Math.abs(u - 0.62) / 0.3);
    ctx.globalAlpha = A;
    ctx.strokeStyle = `rgb(${it.up ? UP : DOWN})`; ctx.lineWidth = lw;
    const wy = it.ly + (it.hy - it.ly) * fuse;
    ctx.beginPath(); ctx.moveTo(x, it.ly); ctx.lineTo(x, Math.max(wy, it.hy)); ctx.stroke();
    if (body > 0) {
      ctx.globalAlpha = A * body;
      const w = it.bw, h = (it.bot - it.top);
      if (it.up) ctx.strokeRect(Math.round(it.cx - w / 2) + 0.5, it.bot - h * body, Math.max(1, Math.round(w) - 1), h * body);
      else { ctx.fillStyle = `rgb(${DOWN})`; ctx.fillRect(Math.round(it.cx - w / 2), it.bot - h * body, Math.max(1, Math.round(w)), h * body); }
    }
    ctx.globalCompositeOperation = 'lighter';
    if (fuse < 1) { const s = 10 + 6 * Math.sin(t * 20 + i); ctx.globalAlpha = A; ctx.drawImage(G, x - s, wy - s, s * 2, s * 2); }
    if (flash > 0) { const s = Math.max(14, it.bw * 2.6) * (0.8 + flash * 0.6); ctx.globalAlpha = A * flash * 0.9; ctx.drawImage(G, x - s, (it.top + it.bot) / 2 - s, s * 2, s * 2); }
    // a settled candle keeps a soft halo (the baked shadow of paintChart, faked cheaply)
    if (u >= 1) { const s = Math.max(8, it.bw * 1.4); ctx.globalAlpha = A * 0.14; ctx.drawImage(G, x - s, it.top - 4, s * 2, (it.bot - it.top) + 8); }
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.globalAlpha = 1;
  if (k >= 0.98) lastTag(ctx, geo, A * seg(k, 0.98, 1), o);
}

/** a geometry part-way between a and b (same candles): the big ignition settling into the chart panel */
export function blendGeo(a, b, k) {
  if (k <= 0) return a; if (k >= 1) return b;
  const L = (x, y) => x + (y - x) * k;
  const items = a.items.map((it, i) => { const jt = b.items[i] || it; return { ...it, cx: L(it.cx, jt.cx), bw: L(it.bw, jt.bw), top: L(it.top, jt.top), bot: L(it.bot, jt.bot), hy: L(it.hy, jt.hy), ly: L(it.ly, jt.ly) }; });
  const box = { x: L(a.box.x, b.box.x), y: L(a.box.y, b.box.y), w: L(a.box.w, b.box.w), h: L(a.box.h, b.box.h) };
  return { ...b, box, items, axis: L(a.axis, b.axis), step: L(a.step, b.step), Y: (v) => L(a.Y(v), b.Y(v)) };
}

/** size a canvas to its CSS box at the device pixel ratio (≤ cap); returns { ctx, w, h, dpr } in CSS px */
export function fit(cv, cap = 2) {
  const r = cv.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, cap);
  const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  return { ctx, w, h, dpr };
}
