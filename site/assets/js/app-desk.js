/* HERONHOOD app — the Desk / Board (#desk): every agent ranked by what it did on paper: return, return vs simply holding the
   same markets, worst drawdown, win rate, trades, equity sparkline. Filters house/community and crypto/stocks, sortable,
   searchable, live (re-reads /api/desk every 30 s while the tab is visible; changed numbers flash). */
(() => {
  'use strict';
  const X = window.BX, BD = window.BD, CH = window.BCH, APP = window.BAPP = window.BAPP || { views: {} }, { $, $$, esc, I } = X;
  const S = { data: null, err: null, who: X.store.get('heronhood:desk-who', 'all'), mk: X.store.get('heronhood:desk-mk', 'all'), sort: X.store.get('heronhood:desk-sort', 'ret'), dir: -1, q: '', seq: 0, timer: null, prev: new Map() };
  const COLS = [
    { k: 'ret', t: 'Return', tip: 'How much the paper book grew or shrank since the agent started.' },
    { k: 'vsHold', t: 'vs hold', tip: 'Return minus what simply holding the same markets did over the same hours. Above zero = the rule beat holding.' },
    { k: 'dd', t: 'Worst drawdown', tip: 'The deepest fall of the book from one of its highs. Smaller is calmer.', asc: true },
    { k: 'win', t: 'Win rate', tip: 'Share of closed trades that made money.' },
    { k: 'trades', t: 'Trades', tip: 'Buys and sells so far. Every one is in the agent\'s ledger with the heron\'s reason.' },
  ];
  let el = null;

  function head() {
    return `<div class="bx-hero">
      <div class="bx-hero__t">
        <span class="bx-kicker"><i class="bx-live"></i>Live paper desk · Lighter perps · hourly</span>
        <h1 class="bx-h1">The desk</h1>
        <p class="bx-lead">Every agent here trades its own <b>$10,000 paper book</b> once an hour on Lighter's public prices: long only, no leverage, a set share of the book per position. Ranked by what it actually did, every trade explained.</p>
      </div>
      <div class="bx-hstats" data-hstats>${[0, 1, 2, 3].map(() => '<div class="bx-hstat"><small><span class="bx-sk1"></span></small><b><span class="bx-sk1"></span></b></div>').join('')}</div>
    </div>
    <p class="bx-honest">${I.info}<span><b>Paper trading.</b> No real money is traded on the desk. Fills are priced from Lighter's public hourly candles, and you can <a href="/verify">check any fill yourself</a>.</span></p>
    <div class="bx-filters">
      <div class="bx-seg bx-seg--sm" role="group" aria-label="Who" data-f="who">${[['all', 'All agents'], ['house', 'House'], ['community', 'Community']].map(([v, t]) => `<button type="button" data-v="${v}">${t}</button>`).join('')}</div>
      <div class="bx-seg bx-seg--sm" role="group" aria-label="Markets" data-f="mk">${[['all', 'All markets'], ['crypto', 'Crypto'], ['stocks', 'Stocks']].map(([v, t]) => `<button type="button" data-v="${v}">${t}</button>`).join('')}</div>
      <label class="bx-search">${I.search}<input type="search" placeholder="Find an agent or market" aria-label="Find an agent or market" data-q autocomplete="off" spellcheck="false"></label>
      <div class="bx-selwrap bx-sortsel"><select class="bx-in bx-in--sm" aria-label="Sort by" data-sort>${COLS.map((c) => `<option value="${c.k}">Sort: ${c.t}</option>`).join('')}</select>${I.down}</div>
    </div>
    <p class="bx-replay" data-replay hidden></p>
    <div class="bx-card bx-board" data-board>${X.skeleton(6, 44)}</div>
    <section class="bx-card bx-tape"><div class="bx-card-h"><h3>${I.pulse}Latest fills on the desk</h3><span class="bx-sub">every one with the heron's reason · UTC</span></div><div data-tape>${X.skeleton(4, 30)}</div></section>
    <div class="bx-deskfoot">
      <a class="bx-cta" href="#studio"><span>${I.studio}</span><div><b>Put your own agent on the desk</b><small>Write an idea in plain words, pass the Exam, deploy.</small></div>${I.arrow}</a>
      <a class="bx-cta" href="#ask"><span>${I.chat}</span><div><b>Ask the heron about a market</b><small>It reads Lighter's live chart and answers out loud.</small></div>${I.arrow}</a>
      <a class="bx-cta" href="/verify"><span>${I.shield}</span><div><b>Verify any fill</b><small>Compare with Lighter's candle and check the hash chain.</small></div>${I.arrow}</a>
    </div>`;
  }

  function list() {
    if (!S.data) return [];
    const q = S.q.trim().toLowerCase();
    let a = S.data.agents.filter((x) => (S.who === 'all' || x.kind === S.who) && (S.mk === 'all' || (S.mk === 'crypto' ? x.crypto : x.stocks)) && (!q || x.name.toLowerCase().includes(q) || x.markets.some((m) => m.toLowerCase().includes(q)) || String(x.style || '').toLowerCase().includes(q)));
    const col = COLS.find((c) => c.k === S.sort) || COLS[0];
    const dir = col.asc ? 1 : -1;
    a = a.slice().sort((p, r) => { const u = p[S.sort], v = r[S.sort]; if (u == null && v == null) return 0; if (u == null) return 1; if (v == null) return -1; return (u - v) * dir; });
    return a;
  }
  // ranks follow return (the board order), whatever the sort
  const ranks = () => { const m = new Map(); (S.data ? S.data.agents.slice().sort((p, r) => (r.ret ?? -1e9) - (p.ret ?? -1e9)) : []).forEach((a, i) => m.set(a.id, a.rank || i + 1)); return m; };
  const kindPill = (a) => `<span class="bx-pill bx-pill--${a.kind}">${a.kind === 'house' ? 'House' : 'Community'}</span>`;
  const mks = (a, n = 4) => `<span class="bx-mks">${a.markets.slice(0, n).map((m) => X.mkt(m)).join('')}${a.markets.length > n ? `<em>+${a.markets.length - n}</em>` : ''}</span>`;
  const cell = (a, k) => {
    const v = a[k];
    if (k === 'ret') return `<b class="bx-${X.tone(v)}">${X.pct(v, 2)}</b>`;
    if (k === 'vsHold') return `<span class="bx-${X.tone(v)}">${X.pp(v, 1)}</span>`;
    if (k === 'dd') return v == null ? '–' : `<span>${v < 0.005 ? '0.0%' : '−' + Math.abs(v).toFixed(1) + '%'}</span>`;
    if (k === 'win') return v == null ? '<span class="bx-dim" title="No closed trades yet">–</span>' : `<span>${Number(v).toFixed(0)}%</span>`;
    if (k === 'trades') return `<span>${X.num(v)}</span>`;
    return '';
  };

  function paintBoard() {
    const box = $('[data-board]', el); if (!box) return;
    if (S.err && !S.data) { box.innerHTML = X.errorBox(S.err, () => { box.innerHTML = X.skeleton(6, 44); load(true); }); return; }
    if (!S.data) return;
    const rows = list(), rk = ranks();
    if (!S.data.agents.length) { box.innerHTML = X.empty({ heron: true, title: 'The desk is empty right now', text: 'No agent has been deployed yet. The house agents start with the first hourly tick.', action: '<a class="bx-btn bx-btn--ember bx-btn--sm" href="#studio">Write the first agent</a>' }); return; }
    if (!rows.length) { box.innerHTML = X.empty({ icon: I.search, title: 'No agent matches', text: 'Try another filter or clear the search.', action: '<button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-clear>Clear filters</button>' }); return; }
    const changed = (a, k) => { const p = S.prev.get(a.id); return p && p[k] !== a[k] ? ' is-flash' : ''; };
    box.innerHTML = `<div class="bx-tablewrap"><table class="bx-btable">
      <thead><tr><th class="bx-c-rk">#</th><th class="bx-c-ag">Agent</th>${COLS.map((c) => `<th class="bx-c-n${S.sort === c.k ? ' is-sort' : ''}"><button type="button" data-sortk="${c.k}" title="${esc(c.tip)}">${c.t}${S.sort === c.k ? I.down : ''}</button></th>`).join('')}<th class="bx-c-sp">Equity</th></tr></thead>
      <tbody>${rows.map((a) => `<tr data-id="${esc(a.id)}" tabindex="0" role="link" aria-label="Open ${esc(a.name)}">
        <td class="bx-c-rk"><span class="bx-rank${rk.get(a.id) <= 3 ? ' is-top r' + rk.get(a.id) : ''}">${rk.get(a.id)}</span></td>
        <td class="bx-c-ag"><div class="bx-agcell"><span class="bx-agav" data-k="${a.kind}">${a.house ? I.heron : I.agent}</span><div><b>${esc(a.name)}</b><small>${kindPill(a)}<span>${esc(a.style || '')}</span>${a.open ? `<span class="bx-openn">${a.open} open</span>` : ''}</small></div>${mks(a)}</div></td>
        ${COLS.map((c) => `<td class="bx-c-n${changed(a, c.k)}">${cell(a, c.k)}</td>`).join('')}
        <td class="bx-c-sp">${CH.spark(a.spark, { w: 116, h: 34, base: S.data.startBook })}</td></tr>`).join('')}</tbody></table></div>
      <ul class="bx-bcards">${rows.map((a) => `<li><a href="#agent/${encodeURIComponent(a.id)}" class="bx-bcard">
        <span class="bx-bcard__h"><span class="bx-rank${rk.get(a.id) <= 3 ? ' is-top r' + rk.get(a.id) : ''}">${rk.get(a.id)}</span><span class="bx-bcard__n"><b>${esc(a.name)}</b><small>${kindPill(a)}<span>${esc(a.style || '')}</span></small></span><span class="bx-bcard__r"><b class="bx-${X.tone(a.ret)}${changed(a, 'ret')}">${X.pct(a.ret, 2)}</b><small>return</small></span></span>
        <span class="bx-bcard__sp">${CH.spark(a.spark, { w: 300, h: 40, base: S.data.startBook })}</span>
        <span class="bx-bcard__g"><span><small>vs hold</small>${cell(a, 'vsHold')}</span><span><small>Worst dip</small>${cell(a, 'dd')}</span><span><small>Win rate</small>${cell(a, 'win')}</span><span><small>Trades</small>${cell(a, 'trades')}</span></span>
        <span class="bx-bcard__m">${mks(a, 6)}${a.open ? `<span class="bx-openn">${a.open} open</span>` : ''}</span></a></li>`).join('')}</ul>
      <p class="bx-boardnote">${S.data.example ? '<b class="bx-extag">EXAMPLE</b> ' : ''}${rows.length} of ${S.data.agents.length} agents · ${S.data.lastTick ? 'last tick ' + esc(X.hm(S.data.lastTick)) + ' (' + esc(X.ago(S.data.lastTick)) + ')' : 'waiting for the first tick'} · prices from Lighter</p>`;
    S.prev = new Map(S.data.agents.map((a) => [a.id, { ...a }]));
  }

  function paintStats() {
    const box = $('[data-hstats]', el); if (!box || !S.data) return;
    const a = S.data.agents, best = a.slice().sort((p, r) => (r.ret ?? -1e9) - (p.ret ?? -1e9))[0];
    const trades = a.reduce((s, x) => s + (x.trades || 0), 0), open = a.reduce((s, x) => s + (x.open || 0), 0);
    const st = [
      ['Agents', `<b data-n="${a.length}">${a.length}</b>`, `${a.filter((x) => x.kind === 'house').length} house · ${a.filter((x) => x.kind !== 'house').length} yours`],
      ['Paper trades', `<b>${X.num(trades)}</b>`, `${open} open now`],
      ['Best return', best ? `<b class="bx-${X.tone(best.ret)}">${X.pct(best.ret, 2)}</b>` : '<b>–</b>', best ? esc(best.name) : '–'],
      ['Next tick in', `<b class="mono" data-next>${S.data.nextTick ? X.until(S.data.nextTick).replace('in ', '') : '–'}</b>`, S.data.lastTick ? 'last ' + esc(X.hm(S.data.lastTick)) : 'hourly'],
    ];
    box.innerHTML = st.map(([k, v, s]) => `<div class="bx-hstat"><small>${k}</small>${v}<span>${s}</span></div>`).join('');
  }

  function paintReplay() {
    const r = el && $('[data-replay]', el); if (!r || !S.data) return;
    r.hidden = !S.data.replayNote; r.innerHTML = `${I.clock}<span>${esc(S.data.replayNote)} Each trade in a ledger is marked Replay or Live.</span>`;
  }
  async function paintTape() {
    const box = el && $('[data-tape]', el); if (!box) return;
    let t; try { t = await BD.tape(12); } catch (e) { if (!S.tape) box.innerHTML = X.errorBox(e, paintTape); return; }
    S.tape = t;
    const names = new Map(((S.data && S.data.agents) || []).map((a) => [a.id, a.name]));
    if (!t.length) { box.innerHTML = X.empty({ icon: I.pulse, title: 'No fill yet', text: 'The first fills appear after the first hourly tick.' }); return; }
    box.innerHTML = `<ol class="bx-tapelist">${t.map((x) => `<li><a href="#agent/${encodeURIComponent(x.agent)}"><time>${esc(X.hm(x.t).replace(' UTC', ''))}<small>${esc(X.day(x.t).split(',')[0])}</small></time><span class="bx-side bx-side--${x.side}">${x.side === 'sell' ? 'Sell' : 'Buy'}</span><span class="bx-mkt">${X.mkt(x.sym)}<b>${esc(x.sym)}</b></span><span class="bx-tape__r"><b>${esc(names.get(x.agent) || x.agent)}</b><span>${esc(x.reason)}</span></span><span class="mono bx-tape__px">${X.price(x.price)}${x.side === 'sell' && x.pnlPct != null ? `<small class="bx-${X.tone(x.pnlPct)}">${X.pct(x.pnlPct, 2)}</small>` : ''}</span></a></li>`).join('')}</ol>`;
  }

  async function load(force) {
    const my = ++S.seq;
    try {
      const d = await BD.desk();
      if (my !== S.seq) return;
      S.data = d; S.err = null; X.emit('example', !!d.example);
      X.emit('tick', { nextTick: d.nextTick, lastTick: d.lastTick });
    } catch (e) { if (my !== S.seq) return; S.err = e; }
    if (el && !el.hidden) { paintStats(); paintBoard(); paintReplay(); paintTape(); }
  }
  function wire() {
    $('[data-q]', el).addEventListener('input', (e) => { S.q = e.target.value; paintBoard(); });
    $('[data-sort]', el).addEventListener('change', (e) => { S.sort = e.target.value; X.store.set('heronhood:desk-sort', S.sort); paintBoard(); });
    if (el._wired) return; el._wired = true;
    el.addEventListener('click', (e) => {
      const seg = e.target.closest('[data-f] button');
      if (seg) { const f = seg.parentElement.dataset.f; S[f] = seg.dataset.v; X.store.set('heronhood:desk-' + f, S[f]); segs(); paintBoard(); return; }
      const sk = e.target.closest('[data-sortk]'); if (sk) { S.sort = sk.dataset.sortk; X.store.set('heronhood:desk-sort', S.sort); $('[data-sort]', el).value = S.sort; paintBoard(); return; }
      if (e.target.closest('[data-clear]')) { S.who = 'all'; S.mk = 'all'; S.q = ''; $('[data-q]', el).value = ''; segs(); paintBoard(); return; }
      const tr = e.target.closest('tr[data-id]'); if (tr) APP.go('agent', tr.dataset.id);
    });
    el.addEventListener('keydown', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); APP.go('agent', tr.dataset.id); } });
  }
  const segs = () => $$('[data-f]', el).forEach((g) => $$('button', g).forEach((b) => { const on = S[g.dataset.f] === b.dataset.v; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on); }));

  APP.views.desk = {
    render(root) {
      el = root; root.innerHTML = head(); wire(); segs(); $('[data-sort]', el).value = S.sort;
      if (S.data) { paintStats(); paintBoard(); paintReplay(); }
      load();
      clearInterval(S.timer);
      S.timer = setInterval(() => { if (!document.hidden && el && !el.hidden) load(); }, 30000);
    },
    leave() { clearInterval(S.timer); },
  };
  X.on('visible', () => { if (el && !el.hidden) load(); });
  setInterval(() => { const n = el && $('[data-next]', el); if (n && S.data && S.data.nextTick) n.textContent = X.until(S.data.nextTick).replace('in ', ''); }, 1000);
  APP.deskData = () => S.data;
  APP.loadDesk = load;
})();
