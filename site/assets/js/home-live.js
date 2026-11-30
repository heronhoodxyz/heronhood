/* HERONHOOD home · "Live now": the open Beat the Heron round (the heron's calls + countdown), the desk pulse (latest fills, today's
   numbers) and the hold-to-unlock thresholds from /api/plans. Re-reads every 30 s while visible. Plain script, no deps. */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (t) => { const d = new Date(t * 1000); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ' UTC'; };
  const ago = (t) => { const s = Math.max(1, Math.round(Date.now() / 1000 - t)); return s < 60 ? s + ' s ago' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
  const left = (t) => { const s = Math.max(0, Math.round(t - Date.now() / 1000)); return Math.floor(s / 60) + ':' + pad(s % 60); };
  const px = (v) => { const a = Math.abs(v); return Number(v).toLocaleString('en-US', { maximumFractionDigits: a >= 1000 ? 1 : a >= 1 ? 2 : 4 }); };
  const big = (n) => (n >= 1e6 ? (n / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'M' : n >= 1e3 ? (n / 1e3).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'K' : String(n));
  const dir = (d) => d === 'up' ? '<span class="live__dir is-up">▲ UP</span>' : '<span class="live__dir is-down">▼ DOWN</span>';
  let beat = null;
  async function j(p) { const r = await fetch('/api' + p, { headers: { accept: 'application/json' }, cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return r.json(); }
  function paintRound() {
    const box = $('[data-live-round]'), meta = $('[data-live-meta]'); if (!box || !beat) return;
    box.innerHTML = beat.round.markets.map((m) => { const c = m.calls || { up: 0, down: 0 }, n = c.up + c.down; return `<a class="live__mk" href="/app#arena/beat"><b>${esc(m.sym)}</b><small>the heron calls</small>${dir(m.heron)}<em>${n ? n + ' call' + (n === 1 ? '' : 's') + ' · ' + Math.round((c.up / n) * 100) + '% up' : 'no calls yet'}</em></a>`; }).join('');
    paintMeta();
  }
  function paintMeta() {
    const meta = $('[data-live-meta]'); if (!meta || !beat) return;
    const open = beat.round.callsCloseAt * 1000 > Date.now();
    meta.innerHTML = open ? `Round for the <b>${hm(beat.round.candleOpensAt)}</b> candle · calls close in <b class="mono">${left(beat.round.callsCloseAt)}</b>` + (beat.last ? ` · last round: the heron got ${beat.last.markets.filter((m) => m.result && m.result === m.heron).length}/${beat.last.markets.length}` : '') : 'Calls closed · the next round opens in a moment';
  }
  async function load() {
    try { beat = await j('/beat'); paintRound(); } catch (e) { const m = $('[data-live-meta]'); if (m && !beat) m.textContent = 'The round is loading slowly. Open the Arena to play.'; }
    try {
      const p = await j('/pulse'), st = $('[data-live-stats]'), list = $('[data-live-feed]');
      if (st) st.innerHTML = `<div><small>Fills today</small><b>${p.today.fills}</b></div><div><small>Beat the Heron players</small><b>${p.today.beatPlayers}</b></div><div><small>Herons on the desk</small><b>${p.today.houseHerons + p.today.userHerons}</b></div>`;
      if (list) list.innerHTML = p.latest.slice(0, 6).map((t) => `<li><a href="/app#agent/${encodeURIComponent(t.agent)}"><span class="live__side is-${t.side}">${t.side === 'sell' ? 'Sell' : 'Buy'}</span><b>${esc(t.sym)}</b><span class="live__who">${esc(t.name)}</span><span class="live__px">${px(t.price)}${t.side === 'sell' && t.pnlPct != null ? ` <i class="${t.pnlPct >= 0 ? 'is-up' : 'is-down'}">${t.pnlPct >= 0 ? '+' : ''}${t.pnlPct.toFixed(2)}%</i>` : ''}</span><time>${ago(t.at)}</time><p>${esc(t.reason)}</p></a></li>`).join('') || '<li class="live__empty">The first fills appear after the next hourly close.</li>';
    } catch (e) {}
  }
  async function plans() {
    try { const p = await j('/plans'); const h = $('[data-unlock-holder]'), r = $('[data-unlock-pro]'); if (h) h.textContent = 'Holder · ' + big(p.holderMin) + '+'; if (r) r.textContent = 'Pro · ' + big(p.proMin) + '+'; } catch (e) {}
  }
  function boot() {
    if (!$('[data-live-round]')) return;
    load(); plans();
    setInterval(() => { if (!document.hidden) load(); }, 30000);
    setInterval(paintMeta, 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
