/* HERONHOOD: home page entry (ES module, after core.js and render.js).
   home-intro.js   the gate: the heron in fine dots, standing in still water, "Meet Heronhood", a spoken hello
   home-emblem.js  the chrome "H" (heron-mark.js) that travels down the page + the candle rail on the right
   home-globe.js   "What it watches": the 32 markets as a turning globe
   home-coach.js   "Coach it": the breakout rule backtested live, a stop slider
   here            the stat strip, the ticker with logos, the desk list, the latest trade + ledger, the playbook, plans, the
                   agents terminal, line-by-line title reveals. Data: /api/desk (fixtures labelled EXAMPLE until the engine
                   answers), Lighter for prices and candles. Reduced motion / no GSAP: plain flow, same content. */
import { initIntro, mountHeron } from './home-intro.js?v=0b45403e14';
import { initEmblem, initRail } from './home-emblem.js?v=efb961c2b1';
import { startField } from './home-field.js?v=84a262fa03';
import { initGlobe } from './home-globe.js?v=43b044489e';
import { initCoach } from './home-coach.js?v=6169293a20';
import { markets, candles as getCandles, lighterCandle, px, pct, CRYPTO, MARKETS } from './home-lighter.js?v=052eab082d';
import { layout, paintChart, fit } from './home-candles.js?v=15e8873c20';
import { typeOut } from './home-type.js?v=b863f3af3d';
import { tradeHash } from './home-verify.js?v=00e0f34d54';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const utc = (s, day = true) => { const d = new Date(s * 1000); return `${day ? MON[d.getUTCMonth()] + ' ' + d.getUTCDate() + ' · ' : ''}${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`; };
const COIN = new Set(['BTC', 'ETH', 'SOL', 'HYPE', 'ZEC', 'XRP', 'LIT', 'NEAR']);
const STOCK_LOGO = new Set(['AAPL', 'AMD', 'AMZN', 'BABA', 'BE', 'COIN', 'CRCL', 'CRWV', 'GOOGL', 'INTC', 'META', 'MSFT', 'MU', 'NVDA', 'ORCL', 'PLTR', 'QQQ', 'SNDK', 'SPCX', 'SPY', 'TSLA', 'USAR', 'USO']);
export function logo(sym, esc) {
  if (COIN.has(sym)) return `<img src="/assets/coins/${esc(sym)}.png" alt="" width="18" height="18" loading="lazy" decoding="async">`;
  if (STOCK_LOGO.has(sym)) return `<img src="/assets/stocks/${esc(sym)}.png" alt="" width="18" height="18" loading="lazy" decoding="async">`;
  return `<span class="cg" style="background:#2E3766">${esc(String(sym).slice(0, 1))}</span>`;
}

const start = () => {
  const H = window.HD, R = window.HDR; if (!H || !R) return setTimeout(start, 30);
  const { $, $$, esc } = H, D = document, g = window.gsap, FX = !H.REDUCE && !!g && !!window.ScrollTrigger;
  const FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (H.REDUCE) D.documentElement.classList.add('reduce');
  H.fixtures['/desk'] = 'desk'; H.fixtures['/plans'] = 'plans';

  /* ---------------------------------------------------------------- title lines rise in (h2 split at <br>) */
  $$('.reveal-lines').forEach((h) => {
    const parts = h.innerHTML.split(/<br\s*\/?>/i);
    h.innerHTML = parts.map((p) => `<span class="rl"><span>${p.trim()}</span></span>`).join('');
    if (!FX) return;
    g.set($$('.rl > span', h), { yPercent: 110 });
    window.ScrollTrigger.create({ trigger: h, start: 'top 88%', once: true, onEnter: () => g.to($$('.rl > span', h), { yPercent: 0, duration: 1.1, ease: 'expo.out', stagger: 0.09 }) });
  });

  /* ---------------------------------------------------------------- intro gate → hero entrance */
  // the background: a valley of glowing candles behind the hero, calmer further down (home-field.js). It replaces the night
  // layer on this page (that one stays paused). While the intro is up nothing else draws.
  let emblem = null, introOn = false, field = null;
  const pauseSky = () => { if (H.sky && H.sky.pause) H.sky.pause(); };
  const heroEl = $('.hero'), artEl = $('.hero__art');
  const startBg = () => {
    if (field) return;
    field = startField({ quality: H.quality() === 'high' ? 'high' : 'low', target: () => { const r = artEl && artEl.getBoundingClientRect(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; } });
    const onScroll = () => { const h = heroEl.offsetHeight || innerHeight; field.setIntensity(1 - Math.min(1, scrollY / (h * 0.9))); };
    addEventListener('scroll', onScroll, { passive: true }); onScroll();
  };
  D.addEventListener('hd:sky', pauseSky);
  const heroIn = () => { if (FX) g.from('[data-hero]', { y: 26, opacity: 0, duration: 1.1, ease: 'expo.out', stagger: 0.07, clearProps: 'transform,opacity' }); };
  const gate = initIntro(H, () => {
    introOn = false; startBg();
    if (!emblem) emblem = initEmblem(H);
    heroIn(); setTimeout(() => emblem && emblem.measure(), 500);
  });
  introOn = !!gate; pauseSky();
  if (!gate) { startBg(); if (!emblem) emblem = initEmblem(H); heroIn(); }
  initRail(H);

  /* ---------------------------------------------------------------- the ticker with logos */
  const track = $('[data-ticker]'), cells = new Map();
  let tickerSeen = true;
  async function paintTicker() {
    try {
      const list = await markets(true);
      if (!cells.size) {
        const one = list.map((m) => `<span class="tk" data-sym="${esc(m.sym)}">${logo(m.sym, esc)}<b>${esc(m.sym)}</b><span>${esc(px(m.last))}</span><small class="${m.change24h >= 0 ? 'up' : 'down'}">${esc(pct(m.change24h))}</small></span>`).join('');
        track.innerHTML = one + one;
        $$('.tk', track).forEach((el) => { const s = el.dataset.sym; if (!cells.has(s)) cells.set(s, []); cells.get(s).push(el); });
        track.style.animationDuration = Math.max(70, list.length * 3.4) + 's';
      } else {
        list.forEach((m) => (cells.get(m.sym) || []).forEach((el) => {
          const p = el.querySelector('span:not(.cg)'), ch = el.querySelector('small'), txt = px(m.last);
          if (p && p.textContent !== txt) { const up = m.last >= (el._last || m.last); p.textContent = txt; p.classList.remove('flash-up', 'flash-down'); void p.offsetWidth; p.classList.add(up ? 'flash-up' : 'flash-down'); setTimeout(() => p.classList.remove('flash-up', 'flash-down'), 1400); }
          el._last = m.last; if (ch) { ch.textContent = pct(m.change24h); ch.className = m.change24h >= 0 ? 'up' : 'down'; }
        }));
      }
    } catch (e) {
      if (!cells.size) { track.innerHTML = '<span class="tk tk--wait">Lighter did not answer. Retrying…</span>'; setTimeout(paintTicker, 8000); }
    }
  }
  if (track) {
    track.innerHTML = '<span class="tk tk--wait">Reading Lighter…</span>';
    paintTicker();
    new IntersectionObserver((es) => { tickerSeen = es[es.length - 1].isIntersecting; }).observe($('.ticker'));
    setInterval(() => { if (tickerSeen && D.visibilityState === 'visible') paintTicker(); }, 30000);
  }

  /* ---------------------------------------------------------------- the desk: stat strip, KPIs, the agent list */
  let desk = null, lastTrade = null;
  async function loadDesk() {
    let j = null, example = false;
    try { j = await H.api('/desk', { timeout: 12000, fallback: false }); if (!j || !Array.isArray(j.agents)) throw new Error('shape'); example = !!j.__example; }
    catch (e) { const r = await fetch('/fixtures/desk.json', { cache: 'no-store' }).catch(() => null); if (r && r.ok) { j = await r.json(); example = true; } }
    if (!j) return;
    desk = j;
    $('[data-desk-example]').hidden = !example;
    if (example) H.markExample(true, 'Sample desk. The live Heronhood engine is not connected to this preview yet; the page switches to live data by itself.');
    paintDesk(j);
    paintTerminal();
  }
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const tone = (v) => (v == null || !Number.isFinite(v) ? '–' : `<span class="${v >= 0 ? 'up' : 'down'}">${pct(v)}</span>`);
  function paintDesk(j) {
    const agents = (j.agents || []).slice().sort((a, b) => (a.rank || 99) - (b.rank || 99));
    const house = agents.filter((a) => a.house), pool = house.length ? house : agents;
    const deskRet = avg(pool.map((a) => Number(a.stats && a.stats.returnPct)).filter(Number.isFinite));
    const holdRet = avg(pool.map((a) => Number(a.stats && a.stats.holdPct)).filter(Number.isFinite));
    const trades = agents.reduce((s, a) => s + (Number(a.stats && a.stats.trades) || 0), 0);
    const since = j.recordFrom || Math.min(...agents.map((a) => a.recordFrom || Infinity));
    const sinceTxt = Number.isFinite(since) ? MON[new Date(since * 1000).getUTCMonth()] + ' ' + new Date(since * 1000).getUTCDate() : '–';
    $('[data-stat="trades"]').textContent = trades.toLocaleString('en-US');
    $('[data-stat-note="trades"]').textContent = `paper trades since ${sinceTxt}, each with its reason`;
    $('[data-stat="desk"]').innerHTML = tone(deskRet);
    $('[data-stat-note="desk"]').innerHTML = `the desk, against ${holdRet == null ? '–' : `<span class="${holdRet >= 0 ? 'up' : 'down'}">${esc(pct(holdRet))}</span>`} for simply holding`;
    $('[data-stat="agents"]').textContent = house.length || agents.length;
    $('[data-kpi="desk"]').innerHTML = tone(deskRet); $('[data-kpi="hold"]').innerHTML = tone(holdRet); $('[data-kpi="since"]').textContent = sinceTxt;
    $('[data-desk-note]').textContent = j.replayNote ? 'Paper money. ' + j.replayNote : "Paper money, on Lighter's real prices.";
    const list = (house.length >= 5 ? house : agents).slice(0, 5);
    $('[data-board]').innerHTML = list.map((a) => {
      const s = a.stats || {}, sp = (a.spark || []).map((p) => (Array.isArray(p) ? p[1] : p));
      const kinds = new Set((a.markets || []).map((m) => (CRYPTO.has(m) ? 'crypto' : 'stock')));
      const why = a.lastTrade ? String(a.lastTrade.reason || a.lastTrade.template || '') : (a.strategy ? `Runs ${a.strategy}. Waiting for its signal.` : '');
      const short = why.length > 110 ? why.slice(0, why.lastIndexOf(' ', 106)) + '…' : why;
      const vs = Number(s.vsHoldPts);
      return `<li class="ag-row">
        <span class="ag-row__who"><b>${esc(a.name)} <i>· ${esc(a.strategy || 'custom rule')}</i></b><small>${esc(a.strategy || 'custom rule')} · ${[...kinds].join(' & ') || 'mixed'} perps · ${Number(s.trades) || 0} trades</small></span>
        <span class="ag-row__why">${esc(short)}</span>
        <span class="ag-row__nums">${tone(Number(s.returnPct))}${Number.isFinite(vs) ? `<span class="${vs >= 0 ? 'up' : 'down'}">${vs >= 0 ? '+' : '−'}${Math.abs(vs).toFixed(1)} pts</span>` : ''}</span>
        <span>${H.spark(sp, { w: 110, h: 34 })}</span>
      </li>`;
    }).join('');
    // the desk's slim lastTrade has no agent/candle: fill them in from the agent and the market list (the fill check needs the candle)
    const all = agents.map((a) => {
      if (!a.lastTrade) return null;
      const t = Object.assign({}, a.lastTrade); t.agentName = a.name; t.agent = t.agent || a.id;
      if (!t.candle && MARKETS[t.sym] != null) t.candle = { market_id: MARKETS[t.sym], t: t.hour, field: t.kind === 'stop' || t.kind === 'take' ? t.kind : 'c' };
      return t;
    }).filter(Boolean).sort((a, b) => (b.hour - a.hour) || ((b.recordedAt || 0) - (a.recordedAt || 0)));
    if (all[0] && (!lastTrade || lastTrade.id !== all[0].id)) { lastTrade = all[0]; paintTradeCard(lastTrade); checkChain(lastTrade.agent); }
    const kind = (t) => ({ entry: 'Long', stop: 'Stop', take: 'Target', exit: 'Close', maxhold: 'Max hold' }[t.kind] || (t.side === 'sell' ? 'Close' : 'Long'));
    $('[data-tradelist]').innerHTML = all.slice(0, 4).map((t) => `<li><div class="tradelist__top">${logo(t.sym, esc)}<b>${esc(t.sym)}</b><span class="chip">${esc(kind(t))}</span><time>${esc(utc(t.hour))}</time></div><p><b>${esc(t.agentName || t.agent)}</b> ${esc(String(t.reason || t.template || '').slice(0, 150))}</p></li>`).join('');
    const hq = $('[data-how-q]'), ha = $('[data-how-a]');
    if (lastTrade && hq && ha) { hq.textContent = `Why did ${lastTrade.agentName || 'the desk'} ${lastTrade.side === 'buy' ? 'buy' : 'sell'} ${lastTrade.sym}?`; ha.textContent = String(lastTrade.reason || lastTrade.template || '').slice(0, 160); }
  }

  /* ---------------------------------------------------------------- the latest trade card: its market's candles, the fill, the check */
  async function paintTradeCard(t) {
    $('[data-tc-sym]').innerHTML = `${logo(t.sym, esc)}${esc(t.sym)}`;
    $('[data-tc-kind]').textContent = t.side === 'buy' ? 'Long entry' : ({ stop: 'Stop', take: 'Target', exit: 'Exit rule', maxhold: 'Max hold' }[t.kind] || 'Close');
    const side = $('[data-tc-side]'); side.textContent = t.mode === 'replay' ? 'replay' : 'paper'; side.className = 'tradecard__side ' + (t.side === 'buy' ? 'up' : 'down');
    $('[data-tc-agent]').textContent = t.agentName || t.agent;
    $('[data-tc-price]').textContent = px(t.price);
    $('[data-tc-candle]').textContent = utc((t.candle && t.candle.t) || t.hour, true);
    $('[data-tc-when]').textContent = t.recordedAt ? utc(t.recordedAt) : utc(t.hour + 3600);
    const why = $('[data-tc-why]');
    const io = new IntersectionObserver((es) => { if (es[es.length - 1].isIntersecting) { io.disconnect(); typeOut(why, String(t.reason || t.template || ''), { cps: 60 }); } }, { threshold: 0.3 });
    io.observe(why);
    try {
      const cs = await getCandles(t.sym, 72, { live: true });
      const cv = $('[data-tc-cv]');
      const draw = () => {
        const { ctx, w, h } = fit(cv, 2), geo = layout(cs, { x: 0, y: 0, w, h }, { axis: 58, padY: 10 });
        paintChart(ctx, geo, { glow: false, alpha: 0.9, fontPx: 10, lastTag: false });
        const k = cs.findIndex((c) => c.t === ((t.candle && t.candle.t) || t.hour)), y = Math.round(geo.Y(Number(t.price))) + 0.5;
        ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(255, 111, 97,.8)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w - geo.axis + 4, y); ctx.stroke(); ctx.setLineDash([]);
        if (k >= 0) { const it = geo.items[k]; ctx.fillStyle = 'rgba(255, 111, 97,.12)'; ctx.fillRect(it.cx - geo.step / 2, 0, geo.step, h); ctx.fillStyle = '#FF6F61'; ctx.beginPath(); ctx.arc(it.cx, y, 3.5, 0, Math.PI * 2); ctx.fill(); }
      };
      draw(); let rw = innerWidth; addEventListener('resize', () => { if (Math.abs(innerWidth - rw) > 4) { rw = innerWidth; draw(); } });
    } catch (e) { /* the chart stays empty; the rest of the card is there */ }
  }
  $('[data-fc-run]').addEventListener('click', async () => {
    const t = lastTrade, res = $('[data-fc-res]'), btn = $('[data-fc-run]'); if (!t) return;
    const cd = t.candle || { market_id: t.marketId, t: t.hour, field: 'c' };
    btn.disabled = true; res.textContent = 'Asking Lighter for that candle…';
    try {
      const { candle } = await lighterCandle(cd.market_id, cd.t);
      if (!candle) throw new Error('none');
      const p = Number(t.price), f = cd.field || 'c';
      let ok, txt;
      if (f === 'c' || f === 'o') { const want = f === 'c' ? candle.c : candle.o; ok = Math.abs(p - want) <= Math.abs(want) * 1e-9; txt = ok ? `equals the ${f === 'c' ? 'close' : 'open'} of Lighter's ${t.sym} candle (${px(want)}).` : `Lighter's ${f === 'c' ? 'close' : 'open'} is ${px(want)}.`; }
      else { ok = p >= candle.l && p <= candle.h; txt = ok ? `sits inside the candle's range ${px(candle.l)}–${px(candle.h)}.` : `is outside the candle's range ${px(candle.l)}–${px(candle.h)}.`; }
      res.innerHTML = `<span class="${ok ? 'ok' : 'bad'}">${ok ? '✓ Matches:' : '✗ Mismatch:'}</span> our ${esc(px(p))} ${esc(txt)}`;
    } catch (e) { res.textContent = "Lighter didn't answer just now. Try again in a moment."; }
    btn.disabled = false;
  });
  async function checkChain(agentId) {
    const line = $('[data-chain-line]'), st = $('[data-chain-status]');
    try {
      let j = null;
      try { j = await H.api('/agents/' + encodeURIComponent(agentId), { timeout: 12000, fallback: false }); } catch (e) { const r = await fetch('/fixtures/agent-' + agentId + '.json', { cache: 'no-store' }).catch(() => null); if (r && r.ok) j = await r.json(); }
      const rows = ((j && j.trades) || []).slice().sort((a, b) => a.seq - b.seq).slice(-6);
      if (rows.length < 2) { st.textContent = 'The ledger is too short to show a chain yet.'; return; }
      let ok = true;
      for (let i = 0; i < rows.length; i++) { const h = await tradeHash(rows[i], rows[i].prevHash); if (h !== rows[i].hash || (i && rows[i].prevHash !== rows[i - 1].hash)) { ok = false; break; } }
      line.classList.toggle('ok', ok);
      st.textContent = ok ? `Chain intact: the last ${rows.length} rows of ${agentId}'s ledger, re-hashed in your browser, all match.` : 'A row does not match its hash. The verifier shows where.';
    } catch (e) { st.textContent = 'Could not load the ledger right now.'; }
  }

  /* ---------------------------------------------------------------- the playbook (GET /api/playbook; our own copy until it answers) */
  const PB = [
    { id: 'breakout20', name: 'Breakout 20', tag: 'Breakout', entry: ['A close above the highest high of the 20 hours before it'], exit: ['Stop below the entry', 'Take profit above it'] },
    { id: 'breakout50', name: 'Breakout 50', tag: 'Breakout', entry: ['A close above the 50-hour high'], exit: ['Fewer signals, bigger moves'] },
    { id: 'ema_cross', name: 'EMA 20/50 cross', tag: 'Trend', entry: ['The 20-hour EMA crosses above the 50-hour'], exit: ['The cross back down'] },
    { id: 'momentum72', name: 'Momentum 72', tag: 'Trend', entry: ['The market climbed over the last 72 hours'], exit: ['The climb fades', 'A stop under the entry'] },
    { id: 'pullback', name: 'Pullback', tag: 'Dip in a trend', entry: ['Above the 50-hour EMA', 'RSI 14 dips under 35'], exit: ['RSI back at 60'] },
    { id: 'bb_revert', name: 'Band reversion', tag: 'Reversion', entry: ['A close under the lower Bollinger band'], exit: ['Back at the middle band'] },
    { id: 'rsi_revert', name: 'RSI 30 → 50', tag: 'Reversion', entry: ['RSI 14 falls under 30'], exit: ['RSI recovers to 50'] },
    { id: 'donchian', name: 'Donchian 20/10', tag: 'Channel', entry: ['A new 20-hour high'], exit: ['A new 10-hour low'] },
  ];
  function paintPlaybook(list) {
    const el = $('[data-playbook]'); if (!el) return;
    el.innerHTML = list.map((p, i) => {
      const local = PB.find((x) => x.id === p.id) || {}, plain = p.plain || {};
      const entry = (plain.entry && plain.entry.length ? plain.entry : local.entry) || [], exit = (plain.exit && plain.exit.length ? plain.exit : local.exit) || [];
      const nums = [p.stopPct != null && `Stop ${p.stopPct}%`, p.takePct != null && `Take ${p.takePct}%`, p.maxHold != null && `Max ${p.maxHold} h`].filter(Boolean);
      return `<article class="pbc" data-reveal><span class="pbc__tag ${i === 0 ? 'pbc__tag--hot' : ''}">${esc(local.tag || 'Rule')}</span><h3>${esc(p.name || local.name)}</h3><ul>${entry.map((x) => `<li>Enter: ${esc(x)}</li>`).join('')}${exit.map((x) => `<li>Exit: ${esc(x)}</li>`).join('')}${nums.length ? `<li>${esc(nums.join(' · '))}</li>` : ''}</ul></article>`;
    }).join('');
    H.reveals(el);
  }
  paintPlaybook(PB);
  H.api('/playbook', { timeout: 10000, fallback: false }).then((j) => { if (j && Array.isArray(j.playbook) && j.playbook.length) paintPlaybook(j.playbook); }).catch(() => {});

  /* ---------------------------------------------------------------- plans line (GET /api/plans; thresholds from config) */
  const planLine = (t) => { const h = t.find((x) => x.id === 'holder'), p = t.find((x) => x.id === 'pro'); const el = $('[data-plans-line]'); if (el && h && p) el.textContent = `Free for everyone · Holder from ${R.compact(h.min)} · Pro from ${R.compact(p.min)} $HERONHOOD, summed across your linked wallets.`; };
  planLine(R.TIERS);
  H.api('/plans', { timeout: 10000, fallback: false }).then((j) => { if (j && Array.isArray(j.tiers)) planLine(j.tiers); }).catch(() => {});

  /* ---------------------------------------------------------------- for AI agents: a little terminal */
  const ORIGIN = /\.pages\.dev$|^localhost$|^127\./.test(location.hostname) ? 'https://heronhood.xyz' : location.origin;
  const termBody = $('[data-term-body]');
  let termTab = 'rest';
  function termText(tab) {
    const a = desk && desk.agents && desk.agents.slice().sort((x, y) => (x.rank || 9) - (y.rank || 9))[0], st = a ? a.stats || {} : {};
    if (tab === 'rest') return [['c', '# the board, no key needed'], ['p', `$ curl -s ${ORIGIN}/api/v1/desk | jq '.agents[0]'`], ['', '{'], ['', `  "name": "${a ? a.name : 'Goliath'}",`], ['', `  "strategy": "${a ? a.strategy : 'Breakout 20'}",`], ['', `  "stats": { "returnPct": ${st.returnPct ?? 0}, "vsHoldPts": ${st.vsHoldPts ?? 0}, "trades": ${st.trades ?? 0} },`], ['', '  "paper": true'], ['', '}'], ['', ''], ['c', '# any fill, checked against Lighter by the server'], ['p', `$ curl -s ${ORIGIN}/api/v1/verify/fill/${a && a.lastTrade ? a.lastTrade.id : '<trade id>'}`]];
    if (tab === 'mcp') return [['c', '# MCP over HTTP: JSON-RPC 2.0, no key'], ['p', `$ curl -s ${ORIGIN}/mcp -H 'content-type: application/json' \\`], ['', `  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'`], ['', ''], ['k', 'tools: '], ['s', 'desk  markets  agent{id}  exam{rule}  playbook'], ['', ''], ['p', `$ curl -s ${ORIGIN}/mcp -H 'content-type: application/json' \\`], ['', `  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"desk","arguments":{}}}'`]];
    return [['c', '// add Heronhood to an MCP client (streamable HTTP)'], ['', '{'], ['', '  "mcpServers": {'], ['', `    "heronhood": { "type": "http", "url": "${ORIGIN}/mcp" }`], ['', '  }'], ['', '}']];
  }
  function renderTerm(animate) {
    if (!termBody) return;
    const lines = termText(termTab);
    const html = lines.map((ln) => { let s = ''; for (let i = 0; i < ln.length; i += 2) s += ln[i] ? `<span class="${ln[i]}">${esc(ln[i + 1])}</span>` : esc(ln[i + 1]); return s; }).join('\n');
    if (!animate || H.REDUCE) { termBody.innerHTML = html; return; }
    const plain = lines.map((ln) => ln.filter((_, i) => i % 2).join('')).join('\n');
    typeOut(termBody, plain, { cps: 420 }).then(() => { termBody.innerHTML = html; });
  }
  function paintTerminal() { if (termBody && !termBody.dataset.seen) renderTerm(false); }
  renderTerm(false);
  $$('[data-term]').forEach((b) => b.addEventListener('click', () => { termTab = b.dataset.term; termBody.dataset.seen = '1'; $$('[data-term]').forEach((x) => x.setAttribute('aria-selected', String(x === b))); renderTerm(true); }));

  /* ---------------------------------------------------------------- the Meet section: the heron in dots again, only once it is near */
  const meet = $('#meetHeron');
  if (meet) { let m = false; new IntersectionObserver((es) => { if (es[es.length - 1].isIntersecting && !m) { m = true; mountHeron(meet, { fit: 0.95, anchor: [0.5, 0.5], intro: true }).catch(() => {}); } }, { rootMargin: '900px 0px' }).observe(meet); }   // mount early: the shader compiles before it scrolls in

  initGlobe(H);
  initCoach(H);
  loadDesk();
  setInterval(() => { if (D.visibilityState === 'visible') loadDesk(); }, 60000);
  if (FINE) D.addEventListener('pointermove', (e) => { const c = e.target.closest && e.target.closest('[data-lit]'); if (!c) return; const r = c.getBoundingClientRect(); c.style.setProperty('--mx', (e.clientX - r.left).toFixed(0) + 'px'); c.style.setProperty('--my', (e.clientY - r.top).toFixed(0) + 'px'); }, { passive: true });
  $$('.faq details').forEach((d) => d.addEventListener('toggle', () => { if (window.ScrollTrigger) window.ScrollTrigger.refresh(); if (emblem) emblem.measure(); }));
  window.__home = { get emblem() { return emblem; }, get desk() { return desk; } };
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
