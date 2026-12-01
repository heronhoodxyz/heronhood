/* HERONHOOD engine · API handlers, MCP server, router. Contract: ../API.md */

// ---------------- data ----------------
const RES = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };
function symParam(url) {
  const s = (url.searchParams.get('sym') || '').toUpperCase().replace(/^\$/, ''), id = url.searchParams.get('market_id');
  const m = s ? HERON.MARKET_BY_SYM[s] : id != null && /^\d{1,5}$/.test(id) ? HERON.MARKET_BY_ID[Number(id)] : null;
  if (!m) throw new HErr(400, 'bad_market', 'Unknown market. Use sym= with one of the 32 symbols (see /api/markets).');
  return m;
}
async function apiMarkets() {
  return rcached('markets', 20, async () => {
    const j = await lighter({ n: 0, max: 2 }, '/orderBookDetails', null, 15);
    const byId = new Map(((j && j.order_book_details) || []).map((d) => [d.market_id, d]));
    const num = (x) => (x == null || x === '' ? null : Number(x));
    return {
      at: nowS(), source: LIGHTER + '/orderBookDetails',
      markets: HERON.MARKETS.map((m) => {
        const d = byId.get(m.id), ok = !!(d && d.symbol === m.sym);
        return { sym: m.sym, marketId: m.id, kind: m.kind, name: m.name, listed: ok, status: ok ? d.status : 'missing',
          last: ok ? num(d.last_trade_price) : null, mark: ok ? num(d.mark_price) : null, index: ok ? num(d.index_price) : null,
          change24h: ok ? rnd2(num(d.daily_price_change)) : null, high24h: ok ? num(d.daily_price_high) : null, low24h: ok ? num(d.daily_price_low) : null,
          volume24h: ok ? rnd2(num(d.daily_quote_token_volume)) : null, openInterest: ok ? num(d.open_interest) : null, takerFee: ok ? num(d.taker_fee) : null };
      }),
    };
  });
}
async function formingCandle(m) {
  const now = nowS(), h = hourOf(now);
  const j = await lighter({ n: 0, max: 2 }, '/candles', { market_id: m.id, resolution: '1h', start_timestamp: h - HR, end_timestamp: now, count_back: 2 }, 10);
  const c = ((j && j.c) || []).find((x) => Math.round(x.t / 1000) === h);
  return c ? { t: h, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v, live: true } : null;
}
async function apiCandles(env, url) {
  const m = symParam(url), res = url.searchParams.get('res') || '1h';
  if (!RES[res]) throw new HErr(400, 'bad_res', 'res must be one of ' + Object.keys(RES).join(', ') + '.');
  const cap = res === '1h' ? 1500 : 500;
  const n = Math.max(1, Math.min(cap, Number(url.searchParams.get('n')) || 200));
  const live = url.searchParams.get('live') === '1';
  if (res === '1h') {
    const to = lastClosedHour(nowS());
    const cs = (await candlesFor(env, [m.sym], to - (n - 1) * HR, to))[m.sym] || [];
    const out = { sym: m.sym, marketId: m.id, res, closedOnly: !live, source: 'engine D1 cache of ' + LIGHTER + '/candles', candles: cs };
    if (live) { const f = await formingCandle(m).catch(() => null); if (f) out.candles = cs.concat([f]); }
    return out;
  }
  const sec = RES[res], now = nowS();
  const j = await lighter({ n: 0, max: 2 }, '/candles', { market_id: m.id, resolution: res, start_timestamp: now - (n + 1) * sec, end_timestamp: now, count_back: n + 1 }, 20);
  const curOpen = Math.floor(now / sec) * sec;
  let cs = ((j && j.c) || []).map((c) => ({ t: Math.round(c.t / 1000), o: c.o, h: c.h, l: c.l, c: c.c, v: c.v }));
  if (!live) cs = cs.filter((c) => c.t < curOpen); else cs = cs.map((c) => (c.t >= curOpen ? { ...c, live: true } : c));
  return { sym: m.sym, marketId: m.id, res, closedOnly: !live, source: LIGHTER + '/candles', candles: cs.slice(-n) };
}
async function fundingOf(m, n) {
  const now = nowS();
  const j = await lighter({ n: 0, max: 2 }, '/fundings', { market_id: m.id, resolution: '1h', start_timestamp: now - (n + 1) * HR, end_timestamp: now, count_back: n }, 60);
  return ((j && j.fundings) || []).map((f) => ({ t: Number(f.timestamp), rate: Number(f.rate), direction: f.direction, value: Number(f.value) })).slice(-n);
}
async function apiFunding(url) {
  const m = symParam(url), n = Math.max(1, Math.min(168, Number(url.searchParams.get('n')) || 24));
  return { sym: m.sym, marketId: m.id, source: LIGHTER + '/fundings', fundings: await fundingOf(m, n) };
}
function apiPlaybook() { return { playbook: HERON.PLAYBOOK.map((p) => ({ id: p.id, name: p.name, short: p.short, about: p.about, plain: p.plain, rule: p.rule, stopPct: p.stopPct, takePct: p.takePct, maxHold: p.maxHold })) }; }

// ---------------- desk reads ----------------
const AGENT_ID = /^[a-z0-9-]{2,24}$/;
async function apiAgent(env, id) {
  if (!AGENT_ID.test(id)) throw new HErr(400, 'bad_id', 'Not an agent id.');
  return rcached('agent|' + id, 10, async () => {
    const [a, tr, meta] = await Promise.all([
      env.DB.prepare('SELECT id, name, house, owner_addr, playbook, rule, status, created, live_since, start_h, st, card FROM agents WHERE id = ?').bind(id).first(),
      env.DB.prepare(`SELECT ${TCOLS} FROM trades WHERE agent = ? ORDER BY seq DESC LIMIT 100`).bind(id).all(),
      loadMeta(env.DB),
    ]);
    if (!a) throw new HErr(404, 'not_found', 'No agent with this id.');
    const st = jp(a.st, {}), rule = jp(a.rule, null), row = agentRow(a, meta.S || {}, nowS());
    const trades = (tr.results || []).map(tradeOut);
    const minSeq = trades.length ? trades[trades.length - 1].seq : null;
    let ai;
    if (rule && rule.ai) {
      const [dc, n] = await Promise.all([
        env.DB.prepare('SELECT h, agent, model, sys, input, ihash, output, raw, at FROM ai_calls ORDER BY h DESC LIMIT 6').all(),
        env.DB.prepare('SELECT COUNT(*) AS n FROM ai_calls').first(),
      ]);
      ai = { model: AI_BIG, decisions: n ? n.n : 0, every: 'hour', all: '/api/ai/calls',
        latest: (dc.results || []).map(aiCallOut).map((c) => ({ hour: c.hour, view: c.view, hold: c.hold, sell: c.sell, buy: c.buy, inputSha256: c.inputSha256, call: '/api/ai/calls/' + c.hour })) };
    }
    return {
      paper: true, note: PAPER_NOTE, agent: { ...row, rule, plain: rule ? (rule.ai ? AI_PLAIN : HERON.rulePlain(rule)) : null }, ...(ai ? { ai } : {}),
      equity: st.curve || [], trades, nextBefore: minSeq && minSeq > 1 ? minSeq : null,
      chain: { length: st.seq || 0, head: st.head || HERON.GENESIS, genesis: HERON.GENESIS },
    };
  });
}
async function apiAgentTrades(env, id, url) {
  if (!AGENT_ID.test(id)) throw new HErr(400, 'bad_id', 'Not an agent id.');
  const lim = Math.max(1, Math.min(500, Number(url.searchParams.get('limit')) || 100));
  if (url.searchParams.get('all') === '1' || url.searchParams.get('after') != null) {
    const after = Math.max(0, Number(url.searchParams.get('after')) || 0);
    const r = await env.DB.prepare(`SELECT ${TCOLS} FROM trades WHERE agent = ? AND seq > ? ORDER BY seq ASC LIMIT ?`).bind(id, after, lim).all();
    const t = (r.results || []).map(tradeOut);
    return { trades: t, order: 'asc', nextAfter: t.length === lim ? t[t.length - 1].seq : null };
  }
  const before = Number(url.searchParams.get('before')) || 1e12;
  const r = await env.DB.prepare(`SELECT ${TCOLS} FROM trades WHERE agent = ? AND seq < ? ORDER BY seq DESC LIMIT ?`).bind(id, before, lim).all();
  const t = (r.results || []).map(tradeOut);
  const minSeq = t.length ? t[t.length - 1].seq : null;
  return { trades: t, order: 'desc', nextBefore: minSeq && minSeq > 1 && t.length === lim ? minSeq : null };
}
async function apiTrades(env, url) {
  const lim = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 30));
  return rcached('feed|' + lim, 10, async () => {
    const r = await env.DB.prepare(`SELECT ${TCOLS} FROM trades ORDER BY h DESC, seq DESC LIMIT ?`).bind(lim).all();
    return { paper: true, trades: (r.results || []).map(tradeOut) };
  });
}

// ---------------- verification ----------------
async function apiVerifyFill(env, tid) {
  const m = String(tid).match(/^([a-z0-9-]{2,24})\.(\d{1,9})$/);
  if (!m) throw new HErr(400, 'bad_id', 'A trade id looks like goliath.42 (agent.seq).');
  const [row, ag] = await Promise.all([
    env.DB.prepare(`SELECT ${TCOLS} FROM trades WHERE agent = ? AND seq = ?`).bind(m[1], Number(m[2])).first(),
    env.DB.prepare('SELECT rule FROM agents WHERE id = ?').bind(m[1]).first(),
  ]);
  if (!row) throw new HErr(404, 'not_found', 'No trade with this id.');
  const t = tradeOut(row), rule = ag && jp(ag.rule, null);
  const s = row.h, e = row.h + HR - 1;
  const url = candleUrl(row.mid, s - HR, e, 2);
  const j = await lighter({ n: 0, max: 2 }, '/candles', { market_id: row.mid, resolution: '1h', start_timestamp: s - HR, end_timestamp: e, count_back: 2 });
  const c = ((j && j.c) || []).find((x) => Math.round(x.t / 1000) === row.h);
  if (!c) return { trade: t, lighter: { url, candle: null }, check: { rule: row.field, match: false, text: `Lighter returned no ${row.sym} 1h candle for ${fmtUtc(row.h)} right now. Try again in a minute.` } };
  const cd = { t: row.h, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v };
  const P = (x) => HERON.fmtNum(x);
  let check;
  if (row.field === 'c') {
    const match = row.price === cd.c;
    check = { rule: 'close', expected: cd.c, ours: row.price, match, diff: HERON.r8(row.price - cd.c), diffPct: rnd2(((row.price - cd.c) / cd.c) * 100),
      text: match ? `Our fill equals the close of Lighter's ${row.sym} 1h candle that opened ${fmtUtc(row.h)} (${P(cd.c)}).` : `Our fill (${P(row.price)}) differs from Lighter's close (${P(cd.c)}) for that candle. Lighter may have revised the candle after we stored it.` };
  } else {
    const isStop = row.kind === 'stop', pct = rule && (isStop ? rule.exit.stopPct : rule.exit.takePct);
    const level = row.ent != null && pct != null ? (isStop ? HERON.stopLevel(row.ent, pct) : HERON.takeLevel(row.ent, pct)) : null;
    if (row.field === 'o') {
      const passed = level != null && (isStop ? cd.o <= level : cd.o >= level), match = row.price === cd.o && passed;
      check = { rule: 'open (gap)', expected: cd.o, level, ours: row.price, match, diff: HERON.r8(row.price - cd.o), diffPct: rnd2(((row.price - cd.o) / cd.o) * 100),
        text: match ? `${row.sym} opened at ${P(cd.o)}, already ${isStop ? 'under the stop' : 'over the target'} (${P(level)}), so the fill is the candle's open.` : `The open (${P(cd.o)}) and our fill (${P(row.price)}) do not line up with the ${isStop ? 'stop' : 'target'} level (${P(level)}).` };
    } else {
      const inside = row.price >= cd.l && row.price <= cd.h, match = level != null && row.price === level && inside;
      check = { rule: isStop ? 'stop level' : 'take level', expected: level, ours: row.price, match, range: [cd.l, cd.h], diff: level != null ? HERON.r8(row.price - level) : null, diffPct: level != null ? rnd2(((row.price - level) / level) * 100) : null,
        text: match ? `Entry ${P(row.ent)} ${isStop ? '−' : '+'} ${pct}% = ${P(level)}. Lighter's candle traded between ${P(cd.l)} and ${P(cd.h)}, so the level was reached inside that hour.` : `The ${isStop ? 'stop' : 'target'} level (${P(level)}) and Lighter's range (${P(cd.l)} – ${P(cd.h)}) do not confirm our fill (${P(row.price)}).` };
    }
  }
  return { trade: t, lighter: { url, candle: cd }, check };
}
async function apiVerifyChain(env, id) {
  if (!AGENT_ID.test(id)) throw new HErr(400, 'bad_id', 'Not an agent id.');
  const r = await env.DB.prepare(`SELECT ${TCOLS} FROM trades WHERE agent = ? ORDER BY seq`).bind(id).all();
  const rows = (r.results || []).map((x) => ({ ...tradeOut(x), agent: x.agent, template: x.reason }));
  if (!rows.length) { const a = await env.DB.prepare('SELECT id FROM agents WHERE id = ?').bind(id).first(); if (!a) throw new HErr(404, 'not_found', 'No agent with this id.'); }
  const v = await HERON.verifyChain(rows);
  return { agent: id, length: v.length, ok: v.ok, brokenAt: v.brokenAt, reason: v.reason, head: v.head || null, genesis: HERON.GENESIS,
    algo: 'hash = sha256(JSON.stringify(["heron1", prevHash, agent, seq, mode, sym, marketId, side, kind, hour, price, qty, value, fee, pnl, template])), lowercase hex; first prevHash = 64 zeros' };
}

// ---------------- Ask the heron ----------------
const NAME_SYM = [['bitcoin', 'BTC'], ['ethereum', 'ETH'], ['ether', 'ETH'], ['solana', 'SOL'], ['hyperliquid', 'HYPE'], ['zcash', 'ZEC'], ['ripple', 'XRP'], ['nvidia', 'NVDA'], ['google', 'GOOGL'], ['alphabet', 'GOOGL'],
  ['tesla', 'TSLA'], ['apple', 'AAPL'], ['microsoft', 'MSFT'], ['amazon', 'AMZN'], ['intel', 'INTC'], ['micron', 'MU'], ['palantir', 'PLTR'], ['coinbase', 'COIN'], ['oracle', 'ORCL'], ['alibaba', 'BABA'],
  ['bloom energy', 'BE'], ['rare earth', 'USAR'], ['oil', 'USO'], ['sandisk', 'SNDK'], ['coreweave', 'CRWV'], ['s&p', 'SPY'], ['sp500', 'SPY'], ['nasdaq', 'QQQ'], ['semiconductor', 'SOXL'], ['circle', 'CRCL'], ['meta platforms', 'META'], ['facebook', 'META']];
const AMBIG = new Set(['NEAR', 'LIT', 'BE', 'MU', 'COIN', 'META', 'SOL', 'HYPE']);
function detectSym(q, given) {
  if (given) { const s = String(given).toUpperCase().replace(/^\$/, ''); if (HERON.MARKET_BY_SYM[s]) return s; }
  const dollar = q.match(/\$([A-Za-z]{2,6})\b/); if (dollar && HERON.MARKET_BY_SYM[dollar[1].toUpperCase()]) return dollar[1].toUpperCase();
  for (const m of HERON.MARKETS) { const re = new RegExp('\\b' + m.sym + '\\b', AMBIG.has(m.sym) ? '' : 'i'); if (re.test(q)) return m.sym; }
  const lq = q.toLowerCase();
  for (const [n, s] of NAME_SYM) if (new RegExp('\\b' + n.replace(/[&]/g, '\\&') + '\\b').test(lq)) return s;
  return null;
}
function factsOf(cs, fund, live) {
  const n = cs.length - 1, last = cs[n];
  const val = (a) => (a && isFinite(a[n]) ? a[n] : null);
  const ch = (k) => (n >= k ? rnd2((last.c / cs[n - k].c - 1) * 100) : null);
  return {
    last: live ? live.c : last.c, lastClose: last.c, asOf: last.t, change24h: ch(24), change72h: ch(72), rsi14: rnd2(val(HERON.rsi(cs, 14))),
    ema20: HERON.r8(val(HERON.ema(cs, 20))), ema50: HERON.r8(val(HERON.ema(cs, 50))), atrPct: rnd2(val(HERON.atrPct(cs, 14))),
    high20: val(HERON.highest(cs, 20)), low20: val(HERON.lowest(cs, 20)), zscore20: rnd2(val(HERON.zscore(cs, 20))),
    funding: fund && fund.length ? fund[fund.length - 1].rate : null, fundingDirection: fund && fund.length ? fund[fund.length - 1].direction : null,
  };
}
// the 8 playbook rules examined on one market → best one + whether its entry is live right now
function quickExam(sym, cs) {
  const data = { [sym]: cs }, out = [];
  for (const p of HERON.PLAYBOOK) {
    const rule = HERON.normalizeRule({ ...p.rule, markets: [sym] });
    const e = HERON.exam(rule, data);
    if (e.error) continue;
    out.push({ p, e, rule });
  }
  if (!out.length) return null;
  out.sort((a, b) => (Number(b.e.pass) - Number(a.e.pass)) || ((b.e.test.percentile || 0) - (a.e.test.percentile || 0)));
  const best = out[0];
  const D = HERON.makeData(data), i = cs.length - 1;
  const entryNow = HERON.evalAll(D, sym, best.rule.entry.all, i).ok;
  return { best, passed: out.filter((x) => x.e.pass).map((x) => x.p.id), entryNow, all: out.map((x) => ({ id: x.p.id, pass: x.e.pass, returnPct: x.e.test.returnPct, percentile: x.e.test.percentile, trades: x.e.test.trades })) };
}
async function apiAsk(env, request, body) {
  limit('ask|' + clientIp(request), 10, 60000);
  const q = String((body && (body.q || body.question)) || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 500);
  if (q.length < 2) throw new HErr(400, 'bad_question', 'Ask the heron something (2 to 500 characters).');
  const who = await whoFor(env, request);
  const quota = await useQuota(env, who, 'asks');
  const sym = detectSym(q, body && body.sym);
  let facts = null, chart = null, qe = null, stance = 'info';
  if (sym) {
    const m = HERON.MARKET_BY_SYM[sym], to = lastClosedHour(nowS());
    const cs = (await candlesFor(env, [sym], to - (HERON.EXAM.hours + 200) * HR, to))[sym] || [];
    if (cs.length >= 80) {
      const [live, fund] = await Promise.all([formingCandle(m).catch(() => null), fundingOf(m, 6).catch(() => [])]);
      facts = factsOf(cs, fund, live);
      chart = { sym, res: '1h', candles: cs.slice(-72).concat(live ? [live] : []) };
      qe = quickExam(sym, cs);
      stance = !qe ? 'wait' : qe.passed.length ? (qe.passed.includes(qe.best.p.id) && qe.entryNow ? 'long_setup' : 'wait') : 'stay_out';
    }
  }
  const examOut = qe ? { playbook: qe.best.p.id, name: qe.best.p.name, pass: qe.best.e.pass, passed: qe.passed, entryNow: qe.entryNow, test: { returnPct: qe.best.e.test.returnPct, holdPct: qe.best.e.test.holdPct, holdMatchedPct: qe.best.e.test.holdMatchedPct, percentile: qe.best.e.test.percentile, trades: qe.best.e.test.trades, maxDDPct: qe.best.e.test.maxDDPct }, window: { testFrom: qe.best.e.window.testFrom, testTo: qe.best.e.window.testTo }, summary: qe.best.e.summary, all: qe.all } : null;
  const desk = await deskOut(env).catch(() => null);
  const deskBrief = desk ? desk.agents.slice(0, 5).map((a) => `${a.name} (${a.strategy}): ${a.stats.returnPct}% vs hold ${a.stats.holdPct}%, ${a.stats.trades} trades`).join('; ') : '';
  const stanceWords = { long_setup: 'a rule that passed the exam on this market has its entry true at the last close: on paper, that is a long setup', wait: 'a rule passed the exam here, but its entry is not true right now: wait', stay_out: 'none of the 8 playbook rules passed the exam on this market: stay out', info: 'general question' };
  const best = qe && qe.best.e;
  let night;
  if (!sym || /\b(night|ai|model|llama|decid|decision)/i.test(q)) {
    const lc = await env.DB.prepare('SELECT h, output FROM ai_calls ORDER BY h DESC LIMIT 1').first().catch(() => null);
    const na = desk ? desk.agents.find((a) => a.id === AI_HERON.id) : null, o = lc ? jp(lc.output, {}) || {} : {};
    if (lc) night = { who: 'Night, the AI heron: Llama 3.3 70B decides once an hour', lastDecisionHourUtc: fmtUtc(lc.h + HR), view: o.view || null,
      kept: (o.hold || []).map((x) => x.sym + ': ' + x.why), sold: (o.sell || []).map((x) => x.sym + ': ' + x.why), bought: (o.buy || []).map((x) => x.sym + ': ' + x.why),
      openPositions: na ? na.open.map((x) => x.sym + (x.pnlPct == null ? '' : ' ' + (x.pnlPct >= 0 ? '+' : '') + Number(x.pnlPct).toFixed(2) + '%')) : undefined, returnPct: na ? na.stats.returnPct : undefined, trades: na ? na.stats.trades : undefined, proof: 'heronhood.xyz/api/ai/calls/' + lc.h };
  }
  const ctx = { question: q, market: sym, verdict: stanceWords[stance], facts, night,
    exam: best && { bestRule: qe.best.p.name, passed: best.pass, unseenHours: Math.round((best.window.testTo - best.window.testFrom) / HR) + 1, ruleReturnPct: best.test.returnPct, holdingSameExposurePct: best.test.holdMatchedPct, beatRandomTradersPct: best.test.percentile, trades: best.test.trades, failedChecks: best.checks.filter((c) => !c.ok).map((c) => c.text), otherRulesThatPassed: qe.passed, entryTrueNow: qe.entryNow },
    desk: deskBrief, about: sym ? undefined : 'Heronhood: a paper trading desk on Lighter perps (8 crypto, 24 US stocks) on Robinhood Chain. Five house herons trade hourly with preset rules and Night, the AI heron, lets Llama 3.3 70B decide its trades every hour (each decision public with its exact input); every fill has a plain-words reason, a Lighter candle reference and a hash chain. People can ask the heron about any market, write their own rule in plain words in the Studio, put it through an out-of-sample exam (vs holding and vs 1,000 random traders) and, if it passes, run it on the public desk. $HERONHOOD holders get more questions and agents.',
    markets: sym ? undefined : HERON.SYMS.join(' ') };
  const ai = await aiChat(env, [
    { role: 'system', content: HERON_VOICE + `\nAnswer the user's question about markets or trading ideas using ONLY the JSON context. Speak in the first person as the heron. If a market is given: give the price and one or two indicator readings, then what the exam found on the unseen hours (best rule, its return vs holding with the same exposure, % of random traders beaten, and the main reason it failed if it failed). The verdict in the context comes from that evidence: say it in your own words (for example "I'd stay out" or "I'd wait") and never contradict it. Do not use the words stance or verdict, do not write labels in capitals. If the user asks about leverage, shorting, or how much real money to put in, say plainly that the desk is long-only paper trading with no leverage and that you do not advise on real-money positions, then give the evidence. If the question is about Night or the AI, use the night field: its last decision hour, what it kept, sold or bought and why in its own words, its open positions and the proof link. If the question is general, explain what Heronhood does using the about field. If the question is not about markets, trading rules or Heronhood, answer in one polite sentence and steer back. 2 to 5 sentences, under 650 characters. Plain text only.` },
    { role: 'user', content: JSON.stringify(ctx) },
  ], { maxTokens: 260, temperature: 0.5 });
  let answer = ai && ai.text.replace(/\s+/g, ' ').slice(0, 900);
  if (!answer) answer = askTemplate(sym, facts, examOut, stance);
  return { answer, stance, sym, facts, chart, exam: examOut, model: ai ? ai.model : 'none', quota, paper: true };
}
function askTemplate(sym, f, ex, stance) {
  if (!sym || !f) return 'The heron reads Lighter’s 32 perps here: 8 crypto and 24 stocks. Name one (BTC, NVDA, TSLA...) and I will read its candles and test the 8 playbook rules on it. Paper desk only.';
  const P = (x) => HERON.fmtNum(x);
  let s = `${sym} last ${P(f.last)}, ${f.change24h >= 0 ? '+' : ''}${f.change24h}% in 24h, RSI ${f.rsi14}. `;
  if (ex) s += `Best tested rule here: ${ex.name}, ${ex.test.returnPct >= 0 ? '+' : ''}${ex.test.returnPct}% on unseen hours vs ${ex.test.holdPct}% for holding, beat ${ex.test.percentile ?? 0}% of random traders. `;
  s += stance === 'stay_out' ? 'None of the 8 rules passed the exam on this market, so I stay out.' : stance === 'long_setup' ? 'A rule that passed has its entry true at the last close. On paper, that is a setup.' : 'Nothing that passed is triggering now, so I wait.';
  return s;
}

// ---------------- TTS ----------------
function b64bytes(s) { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
async function ttsBytes(env, model, text) {
  const input = model.includes('melotts') ? { prompt: text, lang: 'en' } : { text, speaker: model.includes('aura-2') ? 'orion' : 'angus', encoding: 'mp3' };
  const r = await env.AI.run(model, input, model.includes('aura') ? { returnRawResponse: false } : undefined);
  if (!r) return null;
  if (r instanceof ArrayBuffer) return new Uint8Array(r);
  if (r instanceof Uint8Array) return r;
  if (typeof ReadableStream !== 'undefined' && r instanceof ReadableStream) return new Uint8Array(await new Response(r).arrayBuffer());
  if (r instanceof Response) return new Uint8Array(await r.arrayBuffer());
  if (typeof r.audio === 'string') return b64bytes(r.audio);
  return null;
}
function audioType(b) {
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return 'audio/mpeg';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) return 'audio/wav';
  if (b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67) return 'audio/ogg';
  return 'application/octet-stream';
}
async function apiTts(env, request, body, ctx) {
  limit('tts|' + clientIp(request), 20, 60000);
  const text = String((body && body.text) || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (text.length < 2) throw new HErr(400, 'bad_text', 'Send text (2 to 600 characters).');
  if (!env.AI) throw new HErr(503, 'tts_unavailable', 'Voice is not available. Your browser can read it instead.');
  const want = body && TTS_MODELS.includes(body.model) ? [body.model] : TTS_MODELS;
  const key = new Request(ENGINE_ORIGIN + '/__tts/' + (await HERON.sha256hex(want[0] + '|' + text)));
  const hit = await caches.default.match(key).catch(() => null);
  if (hit) { const h = new Response(hit.body, hit); h.headers.set('x-cache', 'hit'); return h; }
  const day = utcDay();
  const used = await env.DB.prepare('INSERT INTO usage (k, n, day) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n').bind('tts|' + day, day).first();
  if (used && used.n > 3000) throw new HErr(503, 'tts_unavailable', 'The heron has spoken enough for today. Your browser can read it instead.', { retryAfter: nextMidnight() - nowS() });
  for (const model of want) {
    try {
      const b = await ttsBytes(env, model, text);
      if (!b || b.length < 200) continue;
      const res = new Response(b, { headers: { 'content-type': audioType(b), 'cache-control': 'public, max-age=86400', 'x-heron-tts-model': model, 'x-content-type-options': 'nosniff' } });
      ctx.waitUntil(caches.default.put(key, res.clone()).catch(() => {}));
      await aiAdd(env, Math.max(1, text.length / 50));
      return res;
    } catch (e) { /* next model */ }
  }
  throw new HErr(503, 'tts_unavailable', 'Voice is not available right now. Your browser can read it instead.');
}

// ---------------- Studio ----------------
const PARSE_SYS = `You turn a trading idea written in plain words into a rule for a paper trading desk. Reply with ONE JSON object and nothing else.
The desk trades hourly candles, LONG ONLY, no leverage, on these 32 Lighter perps: ${HERON.SYMS.join(' ')} (8 crypto: BTC ETH SOL HYPE ZEC XRP LIT NEAR; the rest are stocks).
JSON shape:
{"markets": ["BTC","ETH"] or "all" or "crypto" or "stocks",
 "entry": ["<condition>", ...],            1 to 4 conditions, ALL must be true at an hourly close to buy
 "exit": {"stopPct": number|null, "takePct": number|null, "maxHold": hours|null, "any": ["<condition>", ...]},   any = 0 to 3 conditions, ANY true at a close sells
 "sizePct": number,                         % of the book per position, 1 to 100 (default 10)
 "notes": ["short note about each assumption you made"]}
A condition is "<expr> <op> <expr>". op: > < >= <= "crosses above" "crosses below".
expr: close | open | high | low | ema(n) | sma(n) | rsi(n) | highest(n) (highest high of the previous n hours) | lowest(n) | change(n) (% change over n hours) | zscore(n) | bb_upper(n,k) | bb_middle(n) | bb_lower(n,k) | atr_pct(n) | a number.
n is in hours, 2 to 200 (change 1 to 200). k is 0.5 to 4 (default 2). stopPct 0.5 to 50, takePct 0.5 to 200, maxHold 1 to 720 hours. There must be at least one exit (stop, take, maxHold or an exit condition).
Days → hours (1 day = 24). "Breaks out"/"new high" → close > highest(n). "Oversold" → rsi(14) < 30. "Dip in an uptrend" → close > ema(50) and rsi(14) < 35. Short selling is not possible: if the idea is to short, write the closest long-only rule and say so in notes. If no exit is given, add stopPct 5 and maxHold 72 and say so in notes. If no market is given use "all" and say so.`;
function parseFallback(text) {
  const t = text.toLowerCase();
  const pick = /bollinger|band/.test(t) ? 'bb_revert' : /donchian|channel/.test(t) ? 'donchian' : /cross/.test(t) && /ema|average/.test(t) ? 'ema_cross' : /momentum|72/.test(t) ? 'momentum72'
    : /pullback|dip/.test(t) ? 'pullback' : /rsi|oversold/.test(t) ? 'rsi_revert' : /50/.test(t) && /breakout|high/.test(t) ? 'breakout50' : 'breakout20';
  const syms = HERON.SYMS.filter((s) => new RegExp('\\b' + s + '\\b', 'i').test(text) && !(AMBIG.has(s) && !new RegExp('\\b' + s + '\\b').test(text)));
  const named = detectSym(text);
  const markets = syms.length ? syms : named ? [named] : 'all';
  return { rule: HERON.normalizeRule({ ...HERON.PLAYBOOK_BY_ID[pick].rule, markets }), pick };
}
function extractJson(s) { const a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a < 0 || b <= a) return null; return jp(s.slice(a, b + 1), null); }
async function apiParse(env, request, body) {
  limit('parse|' + clientIp(request), 10, 60000);
  const text = String((body && body.text) || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 600);
  if (text.length < 4) throw new HErr(400, 'bad_text', 'Describe your idea in a few words (up to 600 characters).');
  const who = await whoFor(env, request);
  const quota = await useQuota(env, who, 'parses');
  const msgs = [{ role: 'system', content: PARSE_SYS }, { role: 'user', content: text }];
  let rule = null, notes = [], source = 'ai', model = null;
  for (let attempt = 0; attempt < 2 && !rule; attempt++) {
    const r = await aiChat(env, msgs, { maxTokens: 400, temperature: 0.1 });
    if (!r) break;
    model = r.model;
    const j = extractJson(r.text);
    if (!j) { msgs.push({ role: 'assistant', content: r.text.slice(0, 800) }, { role: 'user', content: 'That was not one JSON object. Reply with the JSON object only.' }); continue; }
    const v = HERON.validateRule(j);
    if (v.ok) { rule = v.rule; notes = Array.isArray(j.notes) ? j.notes.filter((x) => typeof x === 'string').map((x) => x.slice(0, 200)).slice(0, 5) : []; }
    else msgs.push({ role: 'assistant', content: JSON.stringify(j).slice(0, 800) }, { role: 'user', content: 'The rule is not valid: ' + v.error + ' Fix it and reply with the JSON object only.' });
  }
  if (!rule) { const f = parseFallback(text); rule = f.rule; source = 'playbook'; notes = [`I could not turn this into a rule with confidence, so here is the closest preset: ${HERON.PLAYBOOK_BY_ID[f.pick].name}. Edit it or try other words.`]; }
  return { rule, plain: HERON.rulePlain(rule), text: rule.entry.all.map(HERON.condStr), notes, source, model, quota };
}
async function examFor(env, rule, end) {
  const to = end && end % HR === 0 && end <= lastClosedHour(nowS()) ? end : lastClosedHour(nowS());
  const key = 'exam|' + JSON.stringify(rule) + '|' + to;
  return rcached(key, 300, async () => {
    const lb = HERON.ruleLookback(rule);
    const data = await candlesFor(env, rule.markets, to - (HERON.EXAM.hours + lb + 2) * HR, to);
    return HERON.exam(rule, data, end ? { end: to } : {});
  });
}
async function apiExam(env, request, body) {
  limit('exam|' + clientIp(request), 6, 60000);
  const v = HERON.validateRule(body && body.rule);
  if (!v.ok) throw new HErr(400, 'bad_rule', v.error);
  const who = await whoFor(env, request);
  const quota = await useQuota(env, who, 'exams');
  const e = await examFor(env, v.rule, Number(body.end) || 0);
  return { ...e, quota, paper: true };
}
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 .'-]{1,23}$/;
async function apiDeploy(env, request, body) {
  const s = await session(env, request);
  limit('deploy|' + s.acct, 10, 3600000);
  const name = String((body && body.name) || '').trim().replace(/\s+/g, ' ');
  if (!NAME_RE.test(name)) throw new HErr(400, 'bad_name', 'Name: 2 to 24 letters, digits, spaces or . - \'');
  const v = HERON.validateRule(body && body.rule);
  if (!v.ok) throw new HErr(400, 'bad_rule', v.error);
  const plan = await planOf(env, s.acct).catch(() => ({ tier: 'free' }));
  const lim = LIMITS[plan.tier].agents;
  const [mine, total] = await env.DB.batch([
    env.DB.prepare("SELECT COUNT(*) AS n FROM agents WHERE owner = ? AND status = 'running'").bind(s.acct),
    env.DB.prepare("SELECT COUNT(*) AS n FROM agents WHERE house = 0 AND status = 'running'"),
  ]);
  if ((mine.results[0].n || 0) >= lim) throw new HErr(403, 'plan_limit', `The ${plan.tier} plan runs ${lim} live agent${lim > 1 ? 's' : ''}. Pause or delete one first` + (plan.tier === 'free' ? ', or hold $HERONHOOD for more.' : '.'), { limit: lim, plan: plan.tier });
  if ((total.results[0].n || 0) >= MAX_USER_AGENTS) throw new HErr(503, 'capacity', 'The desk is full right now. Try again later.');
  const ex = await examFor(env, v.rule, 0);
  if (!ex.pass) return J({ error: { code: 'exam_failed', message: 'Only rules that pass the exam go on the desk. ' + ex.summary }, exam: ex }, 422);
  const now = nowS(), id = 'u' + randHex(4), start = Math.ceil((now + 1) / HR) * HR;
  const st = { book: HERON.newBook(), seq: 0, head: HERON.GENESIS, lastH: start - HR, all: HERON.newAcc(HERON.START_EQUITY, start), live: HERON.newAcc(HERON.START_EQUITY, start), curve: [] };
  const a = { id, name, house: 0, owner: s.acct, owner_addr: s.addr, playbook: null, rule: v.rule, status: 'running', created: now, live_since: now, start_h: start, st };
  await env.DB.prepare('INSERT INTO agents (id, name, house, owner, owner_addr, playbook, rule, status, created, live_since, start_h, st, card, updated) VALUES (?, ?, 0, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, name, s.acct, s.addr, JSON.stringify(v.rule), 'running', now, now, start, JSON.stringify(st), JSON.stringify(cardOf(a, null)), now).run();
  rmemoClear();
  const row = agentRow({ ...a, rule: v.rule, card: cardOf(a, null) }, {}, now);
  return J({ agent: { ...row, rule: v.rule, plain: HERON.rulePlain(v.rule), startsAt: start }, exam: { pass: true, summary: ex.summary } }, 201);
}
async function ownAgent(env, s, id) {
  if (!AGENT_ID.test(id)) throw new HErr(400, 'bad_id', 'Not an agent id.');
  const a = await env.DB.prepare('SELECT id, owner, status, house, rule, name, card FROM agents WHERE id = ?').bind(id).first();
  if (!a || a.status === 'deleted') throw new HErr(404, 'not_found', 'No agent with this id.');
  if (a.house || a.owner !== s.acct) throw new HErr(403, 'not_owner', 'Only the account that deployed this agent can change it.');
  return a;
}
async function apiAgentAction(env, request, id, action) {
  const s = await session(env, request);
  limit('act|' + s.acct, 30, 60000);
  const a = await ownAgent(env, s, id);
  const now = nowS();
  if (action === 'resume' && a.status !== 'running') {
    const plan = await planOf(env, s.acct).catch(() => ({ tier: 'free' }));
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM agents WHERE owner = ? AND status = 'running'").bind(s.acct).first();
    if ((n.n || 0) >= LIMITS[plan.tier].agents) throw new HErr(403, 'plan_limit', `The ${plan.tier} plan runs ${LIMITS[plan.tier].agents} live agent(s) at once.`);
  }
  const status = action === 'delete' ? 'deleted' : action === 'pause' ? 'paused' : 'running';
  // paused = no new entries; open positions keep following their stop / take / exit rules every hour
  await env.DB.prepare('UPDATE agents SET status = ?, updated = ? WHERE id = ?').bind(status, now, id).run();
  rmemoClear();
  return { id, status };
}
async function apiReview(env, request, id) {
  const s = await session(env, request);
  const a = await ownAgent(env, s, id);
  const plan = await planOf(env, s.acct).catch(() => ({ tier: 'free' }));
  const who = { key: 'a:' + s.acct, plan: plan.tier, limits: LIMITS[plan.tier] };
  const quota = await useQuota(env, who, 'reviews');
  const r = await env.DB.prepare("SELECT reason, pnl, pnl_pct, kind, side, sym, h FROM trades WHERE agent = ? ORDER BY seq DESC LIMIT 24").bind(id).all();
  const rows = (r.results || []).reverse();
  const entries = rows.filter((x) => x.side === 'buy');
  const card = jp(a.card, {}), rule = jp(a.rule, null);
  if (!entries.length) return { review: 'No entries yet. The heron reviews an agent once it has traded. Rules wait for their conditions; that is not a fault.', entries: 0, model: 'none', quota };
  const ai = await aiChat(env, [
    { role: 'system', content: HERON_VOICE + '\nReview this paper agent\'s recent entries for its owner: are the entries consistent with its rule, which ones worked, which did not, and one concrete, testable adjustment to the rule (in the grammar: stop/take/maxHold/conditions). 3 to 6 sentences. Plain text.' },
    { role: 'user', content: JSON.stringify({ rule: rule && HERON.rulePlain(rule).summary, stats: card.stats, recentFills: rows.map((x) => ({ sym: x.sym, side: x.side, kind: x.kind, pnlPct: x.pnl_pct, note: x.reason })) }) },
  ], { maxTokens: 320 });
  return { review: ai ? ai.text.replace(/\s+/g, ' ').slice(0, 1200) : 'The heron could not review right now. Try again later.', entries: entries.length, model: ai ? ai.model : 'none', quota };
}

// ---------------- accounts ----------------
function originOk(request) { const o = request.headers.get('origin'); return !o || ORIGINS.some((re) => re.test(o)); }
function siteDomain(env, request) { const o = request.headers.get('origin'); if (o && ORIGINS.some((re) => re.test(o))) return new URL(o).host; return env.SITE_DOMAIN || 'heronhood.xyz'; }
async function apiNonce(env, request, body) {
  limit('nonce|' + clientIp(request), 12, 60000);
  const addr = lowAddr(body && body.address);
  if (!addr) throw new HErr(400, 'bad_address', 'address must be 0x followed by 40 hex characters.');
  const purpose = body && body.purpose === 'link' ? 'link' : 'signin';
  let acct = null;
  if (purpose === 'link') acct = (await session(env, request)).acct;
  const nonce = randHex(16), now = nowS();
  const message = purpose === 'link'
    ? `Link this wallet to Heronhood account ${acct}.\n\nAddress: ${addr}\nNonce: ${nonce}\nIssued at: ${isoOf(now)}\n\nSigning proves you own this wallet. It costs nothing and moves nothing.`
    : `${siteDomain(env, request)} wants you to sign in to Heronhood with your wallet.\n\nAddress: ${addr}\nNonce: ${nonce}\nIssued at: ${isoOf(now)}\n\nSigning proves you own this wallet. It costs nothing and moves nothing.`;
  await env.DB.prepare('INSERT INTO nonces (nonce, address, purpose, acct, msg, issued) VALUES (?, ?, ?, ?, ?, ?)').bind(nonce, addr, purpose, acct, message, now).run();
  return { message, nonce, expiresIn: 600 };
}
async function useNonce(env, body, purpose) {
  const addr = lowAddr(body && body.address), nonce = String((body && body.nonce) || ''), sig = String((body && body.signature) || '');
  if (!addr) throw new HErr(400, 'bad_address', 'address must be 0x followed by 40 hex characters.');
  if (!/^[0-9a-f]{32}$/.test(nonce)) throw new HErr(400, 'bad_nonce', 'nonce is missing. Ask /api/auth/nonce first.');
  const row = await env.DB.prepare('DELETE FROM nonces WHERE nonce = ? RETURNING address, purpose, acct, msg, issued').bind(nonce).first();
  if (!row) throw new HErr(400, 'bad_nonce', 'This nonce is unknown or already used. Ask for a new one.');
  if (row.address !== addr || row.purpose !== purpose) throw new HErr(400, 'bad_nonce', 'This nonce was issued for another address or purpose.');
  if (nowS() - row.issued > 600) throw new HErr(400, 'nonce_expired', 'This message expired. Ask for a new one.');
  let signer;
  try { signer = recoverSigner(row.msg, sig); } catch (e) { if (e instanceof HErr) throw e; throw new HErr(400, 'bad_signature', 'The signature could not be read.'); }
  if (signer.toLowerCase() !== addr) throw new HErr(401, 'signature_mismatch', 'The signature was made by another wallet.');
  return { addr, acct: row.acct };
}
async function accountOut(env, acct, current) {
  const ws = await walletsOf(env, acct);
  return { id: acct, wallets: ws.map((w) => ({ address: w.addr, linkedAt: w.linked, current: w.addr === current })) };
}
async function apiVerify(env, request, body) {
  limit('verify|' + clientIp(request), 12, 60000);
  const { addr } = await useNonce(env, body, 'signin');
  const now = nowS();
  let w = await env.DB.prepare('SELECT acct FROM wallets WHERE addr = ?').bind(addr).first();
  if (!w) {
    const acct = randHex(5);
    await env.DB.batch([env.DB.prepare('INSERT INTO accounts (id, created, sv) VALUES (?, ?, 0)').bind(acct, now), env.DB.prepare('INSERT INTO wallets (addr, acct, linked) VALUES (?, ?, ?)').bind(addr, acct, now)]);
    w = { acct };
  }
  const a = await env.DB.prepare('SELECT sv FROM accounts WHERE id = ?').bind(w.acct).first();
  const tok = await issueToken(env, w.acct, addr, a ? a.sv : 0);
  const plan = await planOf(env, w.acct).catch(() => null);
  return { token: tok.token, expiresAt: tok.exp, address: addr, account: await accountOut(env, w.acct, addr), plan, limits: LIMITS[(plan && plan.tier) || 'free'] };
}
async function apiLogout(env, request) {
  const s = await session(env, request);
  await env.DB.prepare('UPDATE accounts SET sv = sv + 1 WHERE id = ?').bind(s.acct).run();
  return { ok: true };
}
async function apiMe(env, request) {
  const s = await session(env, request);
  const [plan, usage, ag, acc] = await Promise.all([
    planOf(env, s.acct).catch((e) => ({ tier: 'free', error: e.message })), usageOf(env, 'a:' + s.acct),
    env.DB.prepare("SELECT id, name, house, owner_addr, playbook, rule, status, created, live_since, start_h, card FROM agents WHERE owner = ? AND status != 'deleted' ORDER BY created DESC").bind(s.acct).all(),
    accountOut(env, s.acct, s.addr),
  ]);
  return { account: acc, address: s.addr, sessionExpiresAt: s.exp, plan, limits: LIMITS[plan.tier || 'free'], usage, agents: (ag.results || []).map((a) => agentRow(a, {}, nowS())) };
}
async function apiLink(env, request, body) {
  const s = await session(env, request);
  limit('link|' + s.acct, 10, 60000);
  const { addr, acct } = await useNonce(env, body, 'link');
  if (acct !== s.acct) throw new HErr(400, 'bad_nonce', 'This link message was made for another account.');
  const w = await env.DB.prepare('SELECT acct FROM wallets WHERE addr = ?').bind(addr).first();
  if (w && w.acct !== s.acct) throw new HErr(409, 'wallet_taken', 'This wallet is already linked to another Heronhood account. Unlink it there first.');
  if (!w) {
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM wallets WHERE acct = ?').bind(s.acct).first();
    if ((n.n || 0) >= 10) throw new HErr(400, 'too_many_wallets', 'An account can link up to 10 wallets.');
    await env.DB.prepare('INSERT INTO wallets (addr, acct, linked) VALUES (?, ?, ?)').bind(addr, s.acct, nowS()).run();
  }
  const plan = await planOf(env, s.acct, true).catch(() => null);
  return { wallets: (await accountOut(env, s.acct, s.addr)).wallets, plan };
}
async function apiUnlink(env, request, body) {
  const s = await session(env, request);
  const addr = lowAddr(body && body.address);
  if (!addr) throw new HErr(400, 'bad_address', 'address must be 0x followed by 40 hex characters.');
  if (addr === s.addr) throw new HErr(400, 'current_wallet', 'You are signed in with this wallet, so it cannot be unlinked now. Sign in with another linked wallet first.');
  const r = await env.DB.prepare('DELETE FROM wallets WHERE addr = ? AND acct = ?').bind(addr, s.acct).run();
  if (!r.meta || !r.meta.changes) throw new HErr(404, 'not_found', 'This wallet is not linked to your account.');
  const plan = await planOf(env, s.acct, true).catch(() => null);
  return { wallets: (await accountOut(env, s.acct, s.addr)).wallets, plan };
}
async function apiPlans(env) {
  const cfg = await siteCfg(env, null);
  return {
    token: 'HERONHOOD', ca: cfg.ca, live: !!cfg.ca, holderMin: cfg.holderMin, proMin: cfg.proMin,
    tiers: [{ id: 'free', min: 0, limits: LIMITS.free }, { id: 'holder', min: cfg.holderMin, limits: LIMITS.holder }, { id: 'pro', min: cfg.proMin, limits: LIMITS.pro }],
    visitor: VISITOR,
    note: cfg.ca ? 'Holding is enough, no staking. Your $HERONHOOD balance is summed over every wallet linked to your account, read on-chain, and refreshed every 10 minutes.' : 'The $HERONHOOD contract does not exist yet, so every account is on Free. Community token, no promise of profit.',
  };
}
async function apiTier(env, addr) {
  return rcached('tier|' + addr, 60, async () => {
    const p = await readPlan(env, { n: 0, max: 4 }, [addr]);
    return { address: addr, tier: p.tier, balance: p.balance, live: p.live, ca: p.ca, holderMin: p.holderMin, proMin: p.proMin, call: p.perWallet[0].call, block: p.block, rpc: p.rpc, note: p.note };
  });
}

// ---------------- stats ----------------
async function apiStats(env) {
  const { S, U, lock } = await loadMeta(env.DB);
  const [n, ai, tr] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS agents, SUM(house = 0 AND status = 'running') AS userRunning FROM agents WHERE status != 'deleted'").first(),
    env.DB.prepare('SELECT n FROM usage WHERE k = ?').bind('ai|' + utcDay()).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM trades').first(),
  ]);
  const syn = S ? Object.fromEntries(Object.entries(S.syn || {}).map(([m, v]) => [(HERON.MARKET_BY_ID[m] || {}).sym || m, { through: v.chk, from: v.lo, historyDone: v.done }])) : {};
  return { ok: true, now: nowS(), engineStart: S && S.start, deskFrom: S && S.deskFrom, deskThrough: S && S.last, nextTick: S && S.next, lock, ticks: S && S.ticks,
    lastTick: S && S.info, today: U || null, aiNeuronsToday: ai ? ai.n : 0, aiBudget: AI_DAY_BUDGET, agents: n, fills: tr ? tr.n : 0, sync: syn, lib: HERON.LIB_VERSION };
}

// ---------------- MCP (JSON-RPC 2.0 over HTTP) ----------------
const MCP_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const MCP_TOOLS = [
  { name: 'desk', title: 'Heronhood desk board', description: 'The public paper-trading desk: every agent with return, return vs holding, max drawdown, win rate, trades and open positions. Paper trading at real Lighter prices.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'markets', title: 'Markets', description: 'The 32 Lighter perps the desk trades (8 crypto, 24 US stocks) with last price, 24h change, volume and open interest.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'agent', title: 'Agent detail', description: 'One desk agent: its rule (JSON and plain words), stats, equity curve and latest hash-chained fills with reasons.', inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Agent id, e.g. goliath, grey, egret, bittern, squacco' }, trades: { type: 'integer', minimum: 0, maximum: 100, description: 'How many latest fills to include (default 20)' } }, required: ['id'], additionalProperties: false } },
  { name: 'exam', title: 'Exam a rule', description: 'Out-of-sample exam of a long-only hourly rule on Lighter candles: train/test split, test result vs holding and vs 1,000 seeded random traders, pass/fail with reasons. Give either `rule` (Heronhood rule JSON, see playbook) or `playbook` (preset id) with optional `markets`.', inputSchema: { type: 'object', properties: { rule: { type: 'object', description: 'Rule JSON: {markets, entry:{all:[cond]}, exit:{stopPct,takePct,maxHold,any:[cond]}, sizePct}. Conditions may be strings like "rsi(14) < 30".' }, playbook: { type: 'string', enum: HERON.PLAYBOOK.map((p) => p.id) }, markets: { type: 'array', items: { type: 'string' }, description: 'Symbols, e.g. ["BTC","NVDA"]' } }, additionalProperties: false } },
  { name: 'playbook', title: 'Playbook', description: 'The 8 preset rules (JSON + plain words) to start from.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
];
function deskCompact(d) {
  return { paper: true, note: d.note, asOf: d.asOf, liveSince: d.liveSince, replayNote: d.replayNote,
    agents: d.agents.map((a) => ({ id: a.id, name: a.name, house: a.house, strategy: a.strategy, rank: a.rank, equity: a.equity, stats: a.stats, live: a.live, open: a.open.map((o) => ({ sym: o.sym, entry: o.entry, last: o.last, pnlPct: o.pnlPct })) })) };
}
async function mcpTool(env, request, name, args) {
  args = args || {};
  if (name === 'desk') return deskCompact(await deskOut(env));
  if (name === 'markets') return await apiMarkets();
  if (name === 'playbook') return apiPlaybook();
  if (name === 'agent') {
    const d = await apiAgent(env, String(args.id || '').toLowerCase());
    const n = Math.max(0, Math.min(100, args.trades == null ? 20 : Number(args.trades) || 0));
    return { ...d, equity: thinPts(d.equity, 120), trades: d.trades.slice(0, n) };
  }
  if (name === 'exam') {
    limit('exam|' + clientIp(request), 6, 60000);
    let rule = args.rule;
    if (!rule && args.playbook) { const p = HERON.PLAYBOOK_BY_ID[args.playbook]; if (!p) throw new HErr(400, 'bad_playbook', 'Unknown playbook id.'); rule = { ...p.rule, markets: args.markets || p.rule.markets }; }
    else if (rule && args.markets) rule = { ...rule, markets: args.markets };
    const v = HERON.validateRule(rule);
    if (!v.ok) throw new HErr(400, 'bad_rule', v.error);
    const who = { key: await visitorKey(env, request), plan: 'visitor', limits: VISITOR };
    await useQuota(env, who, 'exams');
    const e = await examFor(env, v.rule, 0);
    return { pass: e.pass, verdict: e.verdict, summary: e.summary, checks: e.checks, window: e.window, train: e.train, test: e.test, plain: e.plain, rule: e.rule, paper: true };
  }
  throw new HErr(400, 'unknown_tool', 'Unknown tool: ' + name);
}
async function mcpOne(env, request, msg) {
  const id = msg && msg.id !== undefined ? msg.id : null, isNote = !msg || msg.id === undefined;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const bad = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return isNote ? null : bad(-32600, 'Invalid request');
  if (isNote) return null;   // notifications (e.g. notifications/initialized) get no response
  const p = msg.params || {};
  switch (msg.method) {
    case 'initialize':
      return ok({ protocolVersion: MCP_VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : MCP_VERSIONS[0], capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'heronhood', title: 'Heronhood desk', version: '1.0.0' },
        instructions: 'Read-only tools for the Heronhood paper-trading desk on Lighter perps (Robinhood Chain). Every number is paper trading at real Lighter prices. Use playbook for rule examples, exam to test a rule out of sample.' });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: MCP_TOOLS });
    case 'tools/call': {
      const name = String(p.name || '');
      if (!MCP_TOOLS.some((t) => t.name === name)) return bad(-32602, 'Unknown tool: ' + name);
      try {
        const data = await mcpTool(env, request, name, p.arguments);
        return ok({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data, isError: false });
      } catch (e) {
        const m = e instanceof HErr ? e.message : 'The tool failed: ' + String((e && e.message) || e).slice(0, 160);
        return ok({ content: [{ type: 'text', text: m }], isError: true });
      }
    }
    case 'resources/list': return ok({ resources: [] });
    case 'prompts/list': return ok({ prompts: [] });
    default: return bad(-32601, 'Method not found: ' + msg.method);
  }
}
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type, accept, mcp-session-id, mcp-protocol-version', 'access-control-expose-headers': 'mcp-session-id' };
async function mcp(env, request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method === 'GET') return J({ name: 'heronhood', transport: 'Streamable HTTP (JSON responses only)', post: 'JSON-RPC 2.0: initialize, tools/list, tools/call', tools: MCP_TOOLS.map((t) => t.name) }, 405, { ...CORS, allow: 'POST, OPTIONS' });
  if (request.method === 'DELETE') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return J({ error: { code: 'method_not_allowed', message: 'POST JSON-RPC to /mcp.' } }, 405, CORS);
  limit('mcp|' + clientIp(request), 120, 60000);
  const t = await request.text();
  if (t.length > 32768) return J({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } }, 413, CORS);
  const body = jp(t, undefined);
  if (body === undefined) return J({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400, CORS);
  const list = Array.isArray(body) ? body.slice(0, 20) : [body];
  const out = (await Promise.all(list.map((m) => mcpOne(env, request, m)))).filter(Boolean);
  const isInit = list.some((m) => m && m.method === 'initialize');
  const h = { ...CORS }; if (isInit) h['mcp-session-id'] = randHex(16);
  if (!out.length) return new Response(null, { status: 202, headers: h });
  return J(Array.isArray(body) ? out : out[0], 200, h);
}

// ---------------- router ----------------
function edgeTtl(p) {
  if (p === '/api/desk' || p === '/api/trades') return 15;
  if (p === '/api/markets') return 30;
  if (p === '/api/candles') return 60;
  if (p === '/api/funding') return 120;
  if (p === '/api/playbook') return 3600;
  if (p === '/api/plans') return 60;
  if (p === '/api/stats') return 10;
  if (p === '/api/beat' || p === '/api/pulse' || p === '/api/ai/calls') return 10;
  if (/^\/api\/ai\/calls\/\d+$/.test(p)) return 3600;
  if (/^\/api\/agents\/[^/]+(\/trades)?$/.test(p)) return 20;
  if (/^\/api\/verify\/fill\//.test(p)) return 3600;
  if (/^\/api\/verify\/chain\//.test(p)) return 60;
  if (/^\/api\/tier\//.test(p)) return 60;
  return 0;
}
let lastKick = 0;
function maybeTick(env, ctx) {
  if (!env.DB || Date.now() - lastKick < 15000) return;
  lastKick = Date.now();
  ctx.waitUntil(tick(env, 'traffic').catch(() => {}));
  ctx.waitUntil(beatSettle(env).catch(() => {}));
}
async function readBody(request) {
  const t = await request.text();
  if (t.length > 16384) throw new HErr(413, 'too_large', 'The request body is too large.');
  if (!t) return {};
  const j = jp(t, undefined);
  if (j === undefined || typeof j !== 'object' || j === null || Array.isArray(j)) throw new HErr(400, 'bad_json', 'The body must be a JSON object.');
  return j;
}
const V1 = /^\/api\/v1\/(markets|candles|funding|playbook|desk|trades|plans|pulse|beat|ai\/calls(\/\d+)?|agents\/[^/]+(\/trades)?|verify\/(fill|chain)\/[^/]+)$/;
async function route(request, env, ctx, p) {
  const url = new URL(request.url), m = request.method;
  const parts = p.split('/').filter(Boolean).slice(1);   // after "api"
  if (!env.DB) throw new HErr(503, 'not_configured', 'The engine database is not connected.');
  const ip = clientIp(request);
  if (m === 'GET') {
    limit('get|' + ip, 240, 60000);
    switch (p) {
      case '/api/health': return J({ ok: true, now: nowS(), via: request.headers.get('cf-worker') || null });
      case '/api/stats': return J(await apiStats(env));
      case '/api/tick': limit('tick|' + ip, 20, 60000); return J(await tick(env, 'manual', url.searchParams.get('force') === '1'));
      case '/api/markets': return J(await apiMarkets());
      case '/api/candles': return J(await apiCandles(env, url));
      case '/api/funding': return J(await apiFunding(url));
      case '/api/playbook': return J(apiPlaybook());
      case '/api/desk': return J(await deskOut(env));
      case '/api/trades': return J(await apiTrades(env, url));
      case '/api/plans': return J(await apiPlans(env));
      case '/api/me': return J(await apiMe(env, request));
      case '/api/beat': return J(await apiBeat(env, ctx));
      case '/api/beat/me': return J(await apiBeatMe(env, request, ctx));
      case '/api/pulse': return J(await apiPulse(env));
      case '/api/ai/calls': return J(await apiAiCalls(env, url));
    }
    if (parts[0] === 'agents' && parts.length === 2) return J(await apiAgent(env, parts[1]));
    if (parts[0] === 'agents' && parts.length === 3 && parts[2] === 'trades') return J(await apiAgentTrades(env, parts[1], url));
    if (parts[0] === 'verify' && parts[1] === 'fill' && parts.length === 3) return J(await apiVerifyFill(env, parts[2]));
    if (parts[0] === 'verify' && parts[1] === 'chain' && parts.length === 3) return J(await apiVerifyChain(env, parts[2]));
    if (parts[0] === 'ai' && parts[1] === 'calls' && parts.length === 3) return J(await apiAiCall(env, parts[2]));
    if (parts[0] === 'tier' && parts.length === 2) { const a = lowAddr(parts[1]); if (!a) throw new HErr(400, 'bad_address', 'address must be 0x followed by 40 hex characters.'); limit('tier|' + ip, 30, 60000); return J(await apiTier(env, a)); }
    throw new HErr(404, 'not_found', 'Unknown endpoint. See /api/v1 docs on the site.');
  }
  if (m === 'POST' || m === 'DELETE') {
    if (!originOk(request)) throw new HErr(403, 'bad_origin', 'Cross-site requests are not allowed.');
    limit('post|' + ip, 60, 60000);
    const body = m === 'POST' ? await readBody(request) : {};
    if (m === 'POST') switch (p) {
      case '/api/ask': return J(await apiAsk(env, request, body));
      case '/api/tts': return apiTts(env, request, body, ctx);
      case '/api/studio/parse': return J(await apiParse(env, request, body));
      case '/api/studio/exam': return J(await apiExam(env, request, body));
      case '/api/studio/deploy': return apiDeploy(env, request, body);
      case '/api/auth/nonce': return J(await apiNonce(env, request, body));
      case '/api/auth/verify': return J(await apiVerify(env, request, body));
      case '/api/auth/logout': return J(await apiLogout(env, request));
      case '/api/wallets/link': return J(await apiLink(env, request, body));
      case '/api/wallets/unlink': return J(await apiUnlink(env, request, body));
      case '/api/beat/pick': return J(await apiBeatPick(env, request, body, ctx));
    }
    if (parts[0] === 'agents' && parts.length === 3 && m === 'POST') {
      if (parts[2] === 'pause' || parts[2] === 'resume') return J(await apiAgentAction(env, request, parts[1], parts[2]));
      if (parts[2] === 'review') { limit('review|' + ip, 6, 60000); return J(await apiReview(env, request, parts[1])); }
    }
    if (parts[0] === 'agents' && parts.length === 2 && m === 'DELETE') return J(await apiAgentAction(env, request, parts[1], 'delete'));
    throw new HErr(404, 'not_found', 'Unknown endpoint.');
  }
  if (m === 'OPTIONS') return new Response(null, { status: 204, headers: { allow: 'GET, POST, DELETE' } });
  throw new HErr(405, 'method_not_allowed', 'Use GET, POST or DELETE.');
}
function errorResponse(e) {
  const msg = String((e && e.message) || e);
  if (e instanceof HErr) return ERR(e.status, e.code, e.message, e.extra);
  if (/daily row (read|write) limit|exceeded D1|D1_ERROR.*limit/i.test(msg)) return ERR(503, 'storage_limit', 'The Heronhood engine reached its daily database limit. It resumes at 00:00 UTC.', { retryAfter: nextMidnight() - nowS() });
  return ERR(500, 'internal', 'Something went wrong on our side.', { detail: msg.slice(0, 160) });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/mcp' || url.pathname === '/mcp/') {
      let res; try { res = await mcp(env, request); } catch (e) { res = errorResponse(e); }
      maybeTick(env, ctx);
      return res;
    }
    if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Heronhood engine', { status: 200 });
    let p = url.pathname.replace(/\/+$/, '');
    const isV1 = p.startsWith('/api/v1/');
    if (isV1) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method !== 'GET' || !V1.test(p)) { const r = ERR(isV1 && request.method === 'GET' ? 404 : 405, 'read_only', 'The /api/v1 mirror is read-only: GET markets, candles, funding, playbook, desk, trades, plans, agents/:id, agents/:id/trades, verify/fill/:id, verify/chain/:id.'); for (const [k, v] of Object.entries(CORS)) r.headers.set(k, v); return r; }
      p = '/api/' + p.slice(8);
    }
    // public GETs are cached at the edge: D1 reads depend on time, not on the number of visitors
    const ttl = request.method === 'GET' && !request.headers.get('authorization') ? edgeTtl(p) : 0;
    const ckey = ttl ? new Request(ENGINE_ORIGIN + '/__c' + p + url.search) : null;
    let res = null;
    if (ckey) {
      const hit = await caches.default.match(ckey).catch(() => null);
      if (hit) { res = new Response(hit.body, hit); res.headers.set('cache-control', 'no-store'); res.headers.set('x-cache', 'hit'); }
    }
    if (!res) {
      try { res = await route(request, env, ctx, p); } catch (e) { res = errorResponse(e); }
      if (ckey && res.status === 200) {
        let t = ttl;
        if (p === '/api/candles' && (url.searchParams.get('res') || '1h') === '1h' && url.searchParams.get('live') !== '1') t = Math.max(30, Math.min(600, hourOf(nowS()) + HR + GRACE + 30 - nowS()));
        const copy = new Response(res.clone().body, res);
        copy.headers.set('cache-control', 'public, max-age=' + t);
        ctx.waitUntil(caches.default.put(ckey, copy).catch(() => {}));
      }
    }
    if (isV1) { res = new Response(res.body, res); for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v); }
    if (p !== '/api/tick') maybeTick(env, ctx);
    return res;
  },
  // only if this bundle is ever deployed as a standalone Worker with a cron trigger (Pages ignores it)
  async scheduled(event, env, ctx) { ctx.waitUntil(tick(env, 'cron')); },
};
