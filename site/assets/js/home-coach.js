/* HERONHOOD: "Coach it" (ES module). The Breakout 20 rule, backtested live in the browser on the last 20 days of a market's real
   hourly Lighter candles, and re-run on every move of the stop slider:
     entry  a close above the highest high of the 20 candles before it, filled at that close (one position, all of the paper book)
     exits  stop = entry × (1 − s), take = entry × (1 + 2s), checked from the next candle; a gap through a level fills at the open;
            a candle that touches both counts the stop first (the desk's own fill rules)
   The last third of the window is "unseen": the rule is shown there against buy & hold, the way the exam scores it. */
import { candles as getCandles, pct } from './home-lighter.js?v=052eab082d';
import { typeOut } from './home-type.js?v=b863f3af3d';

function run(cs, stopPct) {
  const s = stopPct / 100, t = 2 * s, n = cs.length, from = 20, cut = from + Math.floor((n - from) * 2 / 3);
  let cash = 1, qty = 0, entry = 0, stop = 0, take = 0, peak = 1, dd = 0, wins = 0, trades = 0, eqAtCut = 1;
  const eq = [], hold = [];
  const hi = (i) => { let m = -Infinity; for (let j = i - 20; j < i; j++) m = Math.max(m, cs[j].h); return m; };
  for (let i = from; i < n; i++) {
    const c = cs[i];
    if (qty > 0) {
      let exit = null;
      if (c.l <= stop) exit = c.o < stop ? c.o : stop;
      else if (c.h >= take) exit = c.o > take ? c.o : take;
      if (exit != null) { cash = qty * exit; trades++; if (exit > entry) wins++; qty = 0; }
    }
    if (qty === 0 && c.c > hi(i)) { qty = cash / c.c; entry = c.c; stop = entry * (1 - s); take = entry * (1 + t); cash = 0; }
    const e = cash + qty * c.c; eq.push(e); hold.push(c.c / cs[from].c);
    peak = Math.max(peak, e); dd = Math.max(dd, (peak - e) / peak);
    if (i === cut) eqAtCut = e;
  }
  const last = eq[eq.length - 1], holdLast = hold[hold.length - 1];
  const unseen = (last / eqAtCut - 1) * 100, unseenHold = (cs[n - 1].c / cs[cut].c - 1) * 100;
  if (qty > 0) trades++;   // the open position counts as a trade
  return { eq, hold, cutIx: cut - from, ret: (last - 1) * 100, holdRet: (holdLast - 1) * 100, unseen, unseenHold, trades, wins, dd: dd * 100 };
}

export function initCoach(H) {
  const $ = H.$, $$ = H.$$, card = $('.coachcard'); if (!card) return null;
  const cv = $('[data-coach-cv]'), range = $('[data-coach-range]'), out = (k) => $(`[data-cs="${k}"]`);
  let sym = 'TSLA', data = null, seq = 0, typed = '';
  function chart(r) {
    const box = cv.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2), W = Math.max(1, box.width), Hh = Math.max(1, box.height);
    cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr);
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, Hh);
    const all = r.eq.concat(r.hold), lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * 0.1 || 0.01;
    const X = (i) => i / (r.eq.length - 1) * W, Y = (v) => 6 + (1 - (v - lo + pad) / (hi - lo + pad * 2)) * (Hh - 12);
    const cx = X(r.cutIx);
    c.fillStyle = 'rgba(245, 243, 255,.035)'; c.fillRect(cx, 0, W - cx, Hh);
    c.strokeStyle = 'rgba(245, 243, 255,.12)'; c.lineWidth = 1; c.beginPath(); c.moveTo(cx + 0.5, 0); c.lineTo(cx + 0.5, Hh); c.stroke();
    c.setLineDash([3, 4]); c.strokeStyle = 'rgba(245, 243, 255,.42)'; c.lineWidth = 1.2; c.beginPath();
    r.hold.forEach((v, i) => (i ? c.lineTo(X(i), Y(v)) : c.moveTo(X(i), Y(v)))); c.stroke(); c.setLineDash([]);
    c.strokeStyle = '#FF6F61'; c.lineWidth = 1.8; c.lineJoin = 'round'; c.beginPath();
    r.eq.forEach((v, i) => (i ? c.lineTo(X(i), Y(v)) : c.moveTo(X(i), Y(v)))); c.stroke();
    const lx = X(r.eq.length - 1), ly = Y(r.eq[r.eq.length - 1]);
    c.fillStyle = '#FF6F61'; c.beginPath(); c.arc(lx - 2, ly, 3.2, 0, Math.PI * 2); c.fill();
  }
  function paint() {
    if (!data) return;
    const s = Number(range.value), r = run(data, s);
    range.style.setProperty('--fill', ((s - 1) / 9 * 100).toFixed(1) + '%');
    $('[data-coach-stop]').textContent = s.toFixed(2) + '%';
    $('[data-coach-take]').textContent = 'take profit ' + (2 * s).toFixed(2) + '%';
    const tone = (v) => `<span class="${v >= 0 ? 'up' : 'down'}">${pct(v, 1)}</span>`;
    out('rule').innerHTML = tone(r.ret); out('hold').innerHTML = tone(r.holdRet);
    out('unseen').innerHTML = tone(r.unseen); out('unseenvs').textContent = 'vs ' + pct(r.unseenHold, 1);
    out('trades').textContent = r.trades; out('won').textContent = r.trades ? Math.round(r.wins / Math.max(1, r.trades - (r.trades > r.wins ? 0 : 0)) * 100) + '% won' : '';
    out('dd').innerHTML = `<span class="down">−${r.dd.toFixed(1)}%</span>`;
    chart(r);
    const beat = r.unseen > r.unseenHold, made = r.ret > 0;
    let line;
    if (!r.trades) line = `With a ${s.toFixed(2)}% stop the rule never got a signal in these 20 days. Nothing to judge yet.`;
    else if (made && beat) line = `With a ${s.toFixed(2)}% stop the rule made ${pct(r.ret, 1)} and stayed ahead of holding on hours it never trained on. That one is worth an exam.`;
    else if (made) line = `With a ${s.toFixed(2)}% stop it made ${pct(r.ret, 1)}, but on the unseen hours it trailed simply holding. Not good enough yet.`;
    else if (s < 2.5) line = `A ${s.toFixed(2)}% stop is tight: it was shaken out ${r.trades - r.wins} times and ended ${pct(r.ret, 1)}. Give it more room.`;
    else line = `With a ${s.toFixed(2)}% stop it ended ${pct(r.ret, 1)} against ${pct(r.holdRet, 1)} for holding. I'd leave this one in the drawer.`;
    if (line !== typed) { typed = line; typeOut(out('say'), line, { cps: 70 }); }
  }
  async function load(s) {
    sym = s; const my = ++seq;
    $$('[data-coach]', card).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.coach === s)));
    out('say').textContent = `Reading 20 days of ${s} candles…`;
    try {
      const cs = (await getCandles(s, 480, { live: false })).filter((c) => !c.live);
      if (my !== seq) return;
      data = cs; paint();
      if (cs.snapshot) $('.coachcard .mono-cap').textContent = 'Last 20 days · hourly · saved snapshot';
    } catch (e) { if (my === seq) out('say').textContent = "Lighter didn't answer just now. Pick the market again in a moment."; }
  }
  card.addEventListener('click', (e) => { const b = e.target.closest('[data-coach]'); if (b) load(b.dataset.coach); });
  let rq = 0; range.addEventListener('input', () => { if (!rq) rq = requestAnimationFrame(() => { rq = 0; paint(); }); });
  let started = false;
  new IntersectionObserver((es) => { if (es[es.length - 1].isIntersecting && !started) { started = true; load(sym); } }, { rootMargin: '300px 0px' }).observe(card);
  let rw = innerWidth; addEventListener('resize', () => { if (Math.abs(innerWidth - rw) > 4) { rw = innerWidth; paint(); } });
  return { load };
}
