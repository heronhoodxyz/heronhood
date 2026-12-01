/* HERONHOOD engine · the AI heron ("Night"). Unlike the five house herons (fixed rules), Night's trades are decided by a language
   model: after each hourly close, Llama 3.3 70B on Workers AI reads a snapshot of 12 markets (numbers computed from Lighter's
   closed candles) plus its own book, and answers JSON: what to sell, at most 2 markets to buy, one-line reasons. The engine then
   fills those decisions on paper exactly like every other agent (10% of the book, 3% stop, 6% target, 48h limit, hash-chained).
   Every decision is stored and public: the exact input text, its sha256, the model, the raw output (GET /api/ai/calls).
   If the model is not available or answers badly, Night makes no new trades that hour (stops and targets still apply). */

const AI_HERON = { id: 'night', name: 'Night', markets: ['BTC', 'ETH', 'SOL', 'HYPE', 'XRP', 'SPY', 'QQQ', 'NVDA', 'TSLA', 'AAPL', 'MSFT', 'META'] };
const AI_RULE = { markets: AI_HERON.markets, entry: { all: [] }, exit: { stopPct: 3, takePct: 6, maxHold: 48, any: [] }, sizePct: 10, ai: true };
const AI_PLAIN = {
  summary: 'An AI heron: every hour Llama 3.3 70B reads a snapshot of 12 markets and its own book, then decides what to sell and at most two markets to buy, with a one-line reason. Each position is 10% of the book with a 3% stop, a 6% target and a 48-hour limit. Every decision is public: the exact input, the model and its raw answer.',
  entry: ['Each hour the model picks at most 2 markets to buy, or none.'], exit: ['Stop loss 3% under the entry price.', 'Take profit 6% over the entry price.', 'The model can sell any open position at an hourly close.', 'Sell after 48 hours at the latest.'],
  markets: AI_HERON.markets.join(', '), size: '10% of the book per position, long only, no leverage.', ai: true,
};
const AI_SCHEMA = { type: 'object', properties: {
  view: { type: 'string' },
  sell: { type: 'array', items: { type: 'object', properties: { sym: { type: 'string' }, why: { type: 'string' } }, required: ['sym', 'why'] } },
  buy: { type: 'array', items: { type: 'object', properties: { sym: { type: 'string' }, why: { type: 'string' } }, required: ['sym', 'why'] } },
}, required: ['view', 'sell', 'buy'] };
const AI_SYS = `You run "Night", the AI heron on the Heronhood PAPER trading desk (simulated money, long only, no leverage, Lighter perps on Robinhood Chain).
Once an hour you get a snapshot of 12 markets computed from closed 1h candles, and your own book. Decide:
- sell: which of YOUR open positions to close now (only symbols you hold),
- buy: at most 2 markets to open now (only symbols from the table that you do not hold), or none.
Every new position is 10% of the book with a fixed 3% stop, 6% target and 48-hour limit; you do not set sizes or levels.
Be selective, but be consistent: if your view names a market with a clear setup (trend with room to run, or a stretched move likely to revert) and you have cash, buy it.
An empty buy list should not be your default: when you hold fewer than 3 positions and have cash, look for the best one or two setups (for example above EMA20 with RSI14 between 50 and 70 and room left in the 24h range, or RSI14 under 30 near the bottom of the range) and buy them. Buy nothing only when no market fits, and then say why in the view.
Sell a position when its setup is gone (for example it fell below EMA20 with a weak RSI14), not just because it moved a little.
"why": one full sentence of 10 to 20 words in plain English: your own reasoning, naming at least two numbers from the snapshot (RSI14, 1h/6h/24h change, range position). Example: "RSI14 is 39 and it sits at 24% of its 24h range, so a bounce toward EMA20 looks likely." Never answer with bare numbers. "view": one sentence on the market with at least one number. Answer JSON only.`;

const pctStr = (x) => (x == null || !isFinite(x) ? 'n/a' : (x >= 0 ? '+' : '') + x.toFixed(2) + '%');
function aiRsi(cs, n = 14) { const closes = cs.map((c) => c.c); return closes.length > n ? rsi14(closes) : null; }
function aiEma(cs, n) { if (cs.length < n) return null; const k = 2 / (n + 1); let e = cs[0].c; for (let i = 1; i < cs.length; i++) e = cs[i].c * k + e * (1 - k); return e; }
// snapshot text for hour h (candle open time) from the desk data; only numbers the engine computed
function aiSnapshot(D, book, h) {
  const lines = [], have = [];
  for (const sym of AI_HERON.markets) {
    const i = HERON.idxOf(D, sym, h); if (i == null) continue;
    const cs = D.cs[sym].slice(Math.max(0, i - 47), i + 1), c = cs[cs.length - 1];
    const at = (k) => (cs.length > k ? cs[cs.length - 1 - k].c : null);
    const chg = (k) => (at(k) ? (c.c / at(k) - 1) * 100 : null);
    const d = cs.slice(-24), hi = Math.max(...d.map((x) => x.h)), lo = Math.min(...d.map((x) => x.l));
    const r = aiRsi(cs), e20 = aiEma(cs.slice(-40), 20);
    lines.push(`${sym} | ${c.c} | ${pctStr(chg(1))} | ${pctStr(chg(6))} | ${pctStr(chg(24))} | ${r == null ? 'n/a' : r.toFixed(0)} | ${hi > lo ? Math.round(((c.c - lo) / (hi - lo)) * 100) + '%' : 'n/a'} | ${e20 == null ? 'n/a' : c.c >= e20 ? 'above' : 'below'}`);
    have.push(sym);
  }
  let inv = 0; const pos = [];
  for (const s in book.pos) { const p = book.pos[s], last = book.last[s] != null ? book.last[s] : p.p; inv += p.q * last; pos.push(`${s}: entry ${p.p}, now ${last} (${pctStr((last / p.p - 1) * 100)}), held ${Math.round((h - p.h) / HR) + 1}h`); }
  const text = `Hour closed: ${fmtUtc(h + HR)}\nBook: $${(book.cash + inv).toFixed(2)} (cash $${book.cash.toFixed(2)})\nOpen positions: ${pos.length ? pos.join('; ') : 'none'}\n` +
    `Markets (symbol | last close | 1h | 6h | 24h | RSI14 | where in the 24h range, 0%=low 100%=high | vs EMA20):\n${lines.join('\n')}`;
  return { text, syms: have };
}
const cleanWhy = (s) => String(s || '').replace(/["“”\n\r]/g, '').replace(/\s+/g, ' ').trim().slice(0, 180);
// one decision per hour, stored before use; a later tick for the same hour reuses it (no second model call)
async function aiDecide(env, D, book, h) {
  const DB = env.DB;
  const old = await DB.prepare('SELECT h, model, output FROM ai_calls WHERE h = ?').bind(h).first();
  const parse = (row) => {
    const j = jp(row.output, null) || {}, buy = {}, sell = {};
    for (const x of (Array.isArray(j.sell) ? j.sell : [])) { const s = String(x.sym || '').toUpperCase(); if (book.pos[s] && x.why) sell[s] = cleanWhy(x.why); }
    for (const x of (Array.isArray(j.buy) ? j.buy : []).slice(0, 2)) { const s = String(x.sym || '').toUpperCase(); if (AI_HERON.markets.includes(s) && !book.pos[s] && x.why) { const w = cleanWhy(x.why), v = cleanWhy(j.view); buy[s] = w.split(' ').length < 6 && v.includes(s) ? v : w; } }
    return { buy, sell, ref: '#' + h };
  };
  if (old) return parse(old);
  const snap = aiSnapshot(D, book, h);
  if (snap.syms.length < 6) return { buy: {}, sell: {}, ref: null };
  const ai = await aiChat(env, [{ role: 'system', content: AI_SYS }, { role: 'user', content: snap.text }], { maxTokens: 420, temperature: 0.2, schema: AI_SCHEMA });
  let out = ai ? ai.text : '';
  const m = out.match(/\{[\s\S]*\}/); out = m ? m[0] : out;
  const j = jp(out, null);
  const row = { h, model: ai ? ai.model : 'none', output: j ? JSON.stringify(j) : JSON.stringify({ view: 'No valid answer from the model this hour, so no new trades.', sell: [], buy: [] }) };
  const ihash = await HERON.sha256hex(AI_SYS + '\n---\n' + snap.text);
  await DB.prepare('INSERT OR IGNORE INTO ai_calls (h, agent, model, sys, input, ihash, output, raw, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(h, AI_HERON.id, row.model, AI_SYS, snap.text, ihash, row.output, String(ai ? ai.text : '').slice(0, 4000), nowS()).run();
  return parse(row);
}
function aiSeedStmt(DB, S, now) {
  const start = S.last + HR, st = { book: HERON.newBook(), seq: 0, head: HERON.GENESIS, lastH: start - HR, all: HERON.newAcc(HERON.START_EQUITY, start), live: null, curve: [] };
  const a = { id: AI_HERON.id, name: AI_HERON.name, house: 1, playbook: null, rule: AI_RULE, status: 'running', created: now, live_since: start, start_h: start, st };
  return DB.prepare('INSERT OR IGNORE INTO agents (id, name, house, owner, owner_addr, playbook, rule, status, created, live_since, start_h, st, card, updated) VALUES (?, ?, 1, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(a.id, a.name, JSON.stringify(AI_RULE), 'running', now, start, start, JSON.stringify(st), JSON.stringify(cardOf(a, null)), now);
}
const aiCallOut = (r) => {
  const o = jp(r.output, {}) || {};
  return { hour: r.h, closedAt: r.h + HR, agent: r.agent, model: r.model, inputSha256: r.ihash, system: r.sys, input: r.input, output: o, view: o.view || null,
    buy: (o.buy || []).map((x) => ({ sym: x.sym, why: x.why })), sell: (o.sell || []).map((x) => ({ sym: x.sym, why: x.why })), raw: r.raw, at: r.at };
};
async function apiAiCalls(env, url) {
  const lim = Math.max(1, Math.min(72, Number(url.searchParams.get('limit')) || 24));
  return rcached('aicalls|' + lim, 10, async () => {
    const r = await env.DB.prepare('SELECT h, agent, model, sys, input, ihash, output, raw, at FROM ai_calls ORDER BY h DESC LIMIT ?').bind(lim).all();
    return { agent: AI_HERON.id, about: AI_PLAIN.summary, check: 'sha256(system + "\\n---\\n" + input) = inputSha256. Fills that follow a decision quote it and name it "Decision #<hour>".', calls: (r.results || []).map(aiCallOut) };
  });
}
async function apiAiCall(env, h) {
  if (!/^\d{10}$/.test(h)) throw new HErr(400, 'bad_hour', 'Use the decision hour (unix seconds), e.g. /api/ai/calls/' + (hourOf(nowS()) - 2 * HR) + '.');
  const r = await env.DB.prepare('SELECT h, agent, model, sys, input, ihash, output, raw, at FROM ai_calls WHERE h = ?').bind(Number(h)).first();
  if (!r) throw new HErr(404, 'not_found', 'No AI decision for that hour.');
  return aiCallOut(r);
}
