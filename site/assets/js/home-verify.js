/* HERONHOOD: the Verify section (ES module, used by home.js). Both checks run for real, in the browser.
   1. Check a fill: the desk's latest fill names a Lighter market + hour. We fetch that candle straight from Lighter (not from us)
      and compare: close fills = the close, open fills = the open, stop/take fills must lie inside the candle's low–high.
   2. The hash chain: the latest rows of that agent's ledger, re-hashed here with SHA-256 exactly as API.md says:
        hash = sha256(JSON.stringify(["heron1", prevHash, agent, seq, mode, sym, marketId, side, kind, hour, price, qty, value, fee, pnl, template]))
      "Change one price" edits a row in this page only: its hash no longer matches, and every link after it breaks. */
import { lighterCandle, px } from './home-lighter.js?v=052eab082d';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const utc = (s) => { const d = new Date(s * 1000); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`; };

async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
export const tradeHash = (t, prev) => sha256(JSON.stringify(['heron1', prev, t.agent, t.seq, t.mode, t.sym, t.marketId, t.side, t.kind, t.hour, t.price, t.qty, t.value, t.fee, t.pnl, t.template]));

export function initVerify(H) {
  const $ = H.$, esc = H.esc;
  const fillEl = $('[data-fc-fill]'), candEl = $('[data-fc-candle]'), resEl = $('[data-fc-res]'), runBtn = $('[data-fc-run]');
  const chainEl = $('[data-chain]'), statusEl = $('[data-chain-status]'), tamperBtn = $('[data-chain-tamper]');
  let trade = null, rows = [], tampered = false, started = false, pendingTrade = null;

  /* ---------------------------------------------------------------- 1. the fill against Lighter's candle */
  function candleSvg(c, price, ok) {
    const lo = Math.min(c.l, price), hi = Math.max(c.h, price), pad = (hi - lo) * 0.18 || hi * 0.002, a = lo - pad, b = hi + pad;
    const Y = (v) => 8 + (1 - (v - a) / (b - a)) * 104, up = c.c >= c.o, col = up ? '#FF6F61' : '#FF6F61';
    const top = Y(Math.max(c.o, c.c)), bot = Math.max(Y(Math.min(c.o, c.c)), top + 1.5);
    const lab = (v, t, y) => `<text x="${t}" y="${y}" font-size="11" fill="rgba(245, 243, 255,.6)" font-family="JetBrains Mono, monospace">${esc(px(v))}</text>`;
    return `<svg viewBox="0 0 320 120" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Lighter candle and our fill">
      <line x1="60" x2="60" y1="${Y(c.h)}" y2="${Y(c.l)}" stroke="${col}" stroke-width="2"/>
      <rect x="48" y="${top}" width="24" height="${bot - top}" rx="2" ${up ? `fill="none" stroke="${col}" stroke-width="2"` : `fill="${col}"`}/>
      ${lab(c.h, 84, Y(c.h) + 4)}${lab(c.l, 84, Y(c.l) + 4)}
      <line x1="20" x2="300" y1="${Y(price)}" y2="${Y(price)}" stroke="${ok ? '#27E0C6' : '#FF5A4E'}" stroke-width="1.5" stroke-dasharray="4 4"/>
      <text x="300" y="${Y(price) - 6}" text-anchor="end" font-size="11" font-weight="600" fill="${ok ? '#27E0C6' : '#FF5A4E'}" font-family="JetBrains Mono, monospace">our fill ${esc(px(price))}</text>
    </svg>`;
  }
  async function checkFill() {
    if (!trade) return;
    const t = trade, cdl = t.candle || { market_id: t.marketId, t: t.hour, field: 'c' };
    fillEl.textContent = `${t.sym} ${t.side} ${px(t.price)} · ${utc(cdl.t)}`;
    resEl.innerHTML = '<span class="muted">Asking Lighter for that candle…</span>';
    runBtn.disabled = true;
    try {
      const { url, candle } = await lighterCandle(cdl.market_id, cdl.t);
      if (!candle) throw new Error('no candle');
      const field = cdl.field || 'c', p = Number(t.price);
      let ok, text;
      if (field === 'c' || field === 'o') {
        const want = field === 'c' ? candle.c : candle.o, diff = Math.abs(p - want);
        ok = diff <= Math.max(1e-9, Math.abs(want) * 1e-9);
        text = ok ? `Our fill equals the ${field === 'c' ? 'close' : 'open'} of Lighter's ${esc(t.sym)} 1h candle that opened ${utc(cdl.t)}.` : `Lighter's ${field === 'c' ? 'close' : 'open'} is ${esc(px(want))}; our fill is ${esc(px(p))} (off by ${esc(px(diff))}).`;
      } else {
        ok = p >= candle.l && p <= candle.h;
        text = ok ? `Our ${esc(field)} fill lies inside the candle's range (${esc(px(candle.l))} – ${esc(px(candle.h))}).` : `Our ${esc(field)} fill is outside the candle's range (${esc(px(candle.l))} – ${esc(px(candle.h))}).`;
      }
      candEl.innerHTML = candleSvg(candle, p, ok);
      resEl.innerHTML = `<span class="${ok ? 'ok' : 'bad'}">${ok ? '✓ Matches.' : '✗ Does not match.'}</span> ${text}<small>${esc(url.replace('https://', ''))}</small>`;
    } catch (e) {
      resEl.innerHTML = '<span class="bad">Lighter did not answer.</span> Some networks drop its connections now and then. Press the button to try again.';
    } finally { runBtn.disabled = false; }
  }
  runBtn.addEventListener('click', checkFill);

  /* ---------------------------------------------------------------- 2. the chain */
  async function loadChain(agentId) {
    try {
      let j = null;
      try { j = await H.api('/agents/' + encodeURIComponent(agentId), { timeout: 12000, fallback: false }); } catch (e) {
        const r = await fetch('/fixtures/agent-' + agentId + '.json', { cache: 'no-store' }).catch(() => null);
        if (r && r.ok) j = await r.json();
      }
      const list = (j && j.trades || []).slice().sort((a, b) => a.seq - b.seq);
      if (list.length < 2) { statusEl.textContent = 'This agent has too few rows to show a chain yet.'; return; }
      rows = list.slice(-4).map((t) => ({ ...t, orig: t.price }));
      tampered = false; tamperBtn.textContent = 'Change one price';
      await paintChain();
    } catch (e) { statusEl.textContent = 'Could not load the ledger right now.'; }
  }
  async function paintChain() {
    // recompute every hash from the row data; a row is good when its stored hash matches AND it points at the row before it
    const calc = [];
    for (let i = 0; i < rows.length; i++) calc.push(await tradeHash(rows[i], rows[i].prevHash));
    let firstBad = -1;
    chainEl.innerHTML = rows.map((t, i) => {
      const selfOk = calc[i] === t.hash, linkOk = i === 0 || t.prevHash === calc[i - 1];
      const ok = selfOk && linkOk && firstBad < 0; if (!ok && firstBad < 0) firstBad = i;
      const why = ok ? '✓ hash ok' : !selfOk ? '✗ hash mismatch' : !linkOk ? '✗ link broken' : '✗ after the break';
      return `<li class="${ok ? '' : 'is-broken'} ${t.edited ? 'is-edited' : ''}">
        <span class="chain__trade">#${t.seq} · ${esc(t.sym)} ${esc(t.side)} <span class="chain__px">${esc(px(t.price))}</span></span>
        <span class="chain__ok">${why}</span>
        <span class="chain__h">prev <b>${esc(t.prevHash.slice(0, 10))}…</b> · hash <b>${esc(t.hash.slice(0, 10))}…</b>${selfOk ? '' : ` · now <b>${esc(calc[i].slice(0, 10))}…</b>`}</span>
      </li>`;
    }).join('');
    statusEl.className = 'chain__status ' + (firstBad < 0 ? 'ok' : 'bad');
    statusEl.textContent = firstBad < 0 ? `Chain intact: ${rows.length} of ${rows.length} rows re-hashed in your browser and they match.` : `Broken from #${rows[firstBad].seq}: one edit and the history no longer adds up.`;
  }
  tamperBtn.addEventListener('click', async () => {
    if (rows.length < 2) return;
    const r = rows[rows.length - 3] || rows[0];
    tampered = !tampered;
    r.price = tampered ? Math.round(r.orig * 1.01 * 100) / 100 : r.orig; r.edited = tampered;
    tamperBtn.textContent = tampered ? 'Undo the change' : 'Change one price';
    await paintChain();
  });

  function setTrade(t) {
    if (!t) return;
    const first = !trade; trade = t;
    if (started && first) { checkFill(); loadChain(t.agent); }
    else pendingTrade = t;
  }
  const io = new IntersectionObserver((es) => {
    if (es[es.length - 1].isIntersecting && !started) { started = true; io.disconnect(); if (trade) { checkFill(); loadChain(trade.agent); } }
  }, { rootMargin: '200px 0px' });
  io.observe($('.vf'));
  return { setTrade };
}
