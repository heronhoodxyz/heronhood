// End-to-end tests against the deployed engine (or ENGINE=http://127.0.0.1:8884 for the local harness).
// usage: node e2e.mjs [endpoints|verify|ask|studio|auth|mcp|tts|all]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as L from '../src/lib/heron.js';

const here = path.dirname(fileURLToPath(import.meta.url));
globalThis.window = globalThis;
(0, eval)(readFileSync(path.join(here, '..', 'src', 'noble.js'), 'utf8'));
const N = globalThis.QHNoble;
const B = process.env.ENGINE || 'https://heronhood-engine.pages.dev';
const ORIGIN = 'https://heronhood.pages.dev';
const results = [];
const check = (name, cond, info) => { results.push({ name, ok: !!cond }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined ? '  ' + JSON.stringify(info).slice(0, 400) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(method, p, body, token, headers = {}) {
  const h = { accept: 'application/json', origin: ORIGIN, ...headers };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (token) h.authorization = 'Bearer ' + token;
  const t0 = Date.now();
  let r;
  for (let i = 0; ; i++) { try { r = await fetch(B + p, { method, headers: h, body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined }); break; } catch (e) { if (i >= 3) throw e; await sleep(1500); } }
  const buf = Buffer.from(await r.arrayBuffer());
  let json; try { json = JSON.parse(buf.toString('utf8')); } catch (e) { json = null; }
  return { status: r.status, json, buf, headers: r.headers, ms: Date.now() - t0 };
}
const get = (p, t, h) => call('GET', p, undefined, t, h);
const post = (p, b, t, h) => call('POST', p, b, t, h);
function wallet() {
  const priv = N.secp256k1.utils.randomPrivateKey();
  const address = '0x' + N.bytesToHex(N.keccak_256(N.secp256k1.getPublicKey(priv, false).slice(1)).slice(-20));
  const sign = (msg) => {
    const bytes = new TextEncoder().encode(msg);
    const sig = N.secp256k1.sign(N.keccak_256(N.concatBytes(new TextEncoder().encode('\x19Ethereum Signed Message:\n' + bytes.length), bytes)), priv);
    return '0x' + sig.toCompactHex() + (27 + sig.recovery).toString(16);
  };
  return { address, sign };
}
async function signIn(w) {
  const n = await post('/api/auth/nonce', { address: w.address });
  const v = await post('/api/auth/verify', { address: w.address, signature: w.sign(n.json.message), nonce: n.json.nonce });
  return { n, v, token: v.json && v.json.token };
}

async function endpoints() {
  const h = await get('/api/health'); check('health', h.status === 200 && h.json.ok, h.json);
  const m = await get('/api/markets'); check('markets: 32, all listed with a last price', m.status === 200 && m.json.markets.length === 32 && m.json.markets.every((x) => x.listed && x.last > 0), m.json.markets.filter((x) => !x.listed || !(x.last > 0)).map((x) => x.sym));
  console.log('   sample market', JSON.stringify(m.json.markets[0]));
  const c = await get('/api/candles?sym=NVDA&res=1h&n=300');
  const cs = c.json && c.json.candles;
  check('candles 1h from D1: 300 closed, ascending, hourly', c.status === 200 && cs.length === 300 && cs.every((x, i) => !i || x.t - cs[i - 1].t === 3600) && cs.at(-1).t + 3600 <= Date.now() / 1000, { n: cs && cs.length, last: cs && cs.at(-1) });
  const c2 = await get('/api/candles?sym=NVDA&res=1h&n=300'); check('candles edge cache hit', c2.headers.get('x-cache') === 'hit', c2.headers.get('x-cache'));
  const cl = await get('/api/candles?sym=BTC&res=1h&n=5&live=1'); check('candles live=1 adds the forming candle', cl.json.candles.at(-1).live === true && cl.json.candles.length === 6, cl.json.candles.at(-1));
  const c5 = await get('/api/candles?sym=ETH&res=5m&n=50'); check('candles 5m proxied', c5.status === 200 && c5.json.candles.length >= 45 && c5.json.candles.every((x, i) => !i || x.t - c5.json.candles[i - 1].t === 300), c5.json.candles.length);
  const cb = await get('/api/candles?sym=DOGE'); check('candles bad market → 400 bad_market', cb.status === 400 && cb.json.error.code === 'bad_market', cb.json);
  const f = await get('/api/funding?sym=BTC&n=6'); check('funding', f.status === 200 && f.json.fundings.length >= 5 && typeof f.json.fundings[0].rate === 'number', f.json.fundings.at(-1));
  const pb = await get('/api/playbook'); check('playbook: 8 presets with plain words', pb.status === 200 && pb.json.playbook.length === 8 && pb.json.playbook.every((p) => p.plain.summary && p.rule.v === 1), pb.json.playbook.map((p) => p.id));
  const d = await get('/api/desk');
  check('desk: 5 house agents ranked, paper, replay labelled', d.status === 200 && d.json.paper && d.json.agents.length >= 5 && d.json.agents.every((a, i) => a.rank === i + 1) && /replay/i.test(d.json.replayNote), d.json.agents.map((a) => [a.id, a.stats.returnPct]));
  const a = await get('/api/agents/goliath');
  check('agent detail: rule, plain, equity, trades with candle + hash', a.status === 200 && a.json.agent.rule && a.json.agent.plain && a.json.equity.length >= 168 && a.json.trades.length > 0 && a.json.trades.every((t) => t.candle && t.candle.market_id != null && /^[0-9a-f]{64}$/.test(t.hash)), { eq: a.json.equity.length, trades: a.json.trades.length });
  console.log('   sample trade', JSON.stringify(a.json.trades[0]));
  const t1 = a.json.trades[0], t2 = a.json.trades[1];
  check('trades link: newest.prevHash = previous.hash', t1.prevHash === t2.hash);
  const pg = await get('/api/agents/goliath/trades?all=1&limit=500');
  check('full ledger ascending', pg.status === 200 && pg.json.trades[0].seq === 1 && pg.json.trades.every((t, i) => t.seq === i + 1), pg.json.trades.length);
  const vc = await L.verifyChain(pg.json.trades.map((t) => ({ ...t, template: t.template })));
  check('browser-side chain check with the shared lib', vc.ok && vc.length === pg.json.trades.length, vc);
  const feed = await get('/api/trades?limit=10'); check('desk feed', feed.status === 200 && feed.json.trades.length === 10, feed.json.trades.map((t) => t.id));
  const na = await get('/api/agents/nobody'); check('unknown agent → 404', na.status === 404 && na.json.error.code === 'not_found');
  const pl = await get('/api/plans'); check('plans: 3 tiers, thresholds from config, CA empty → not live', pl.status === 200 && pl.json.tiers.length === 3 && pl.json.holderMin === 1000000 && pl.json.proMin === 5000000 && pl.json.live === false, pl.json);
  const tier = await get('/api/tier/0x000000000000000000000000000000000000dEaD'); check('tier read (no CA yet → free)', tier.status === 200 && tier.json.tier === 'free', tier.json);
  const st = await get('/api/stats'); check('stats', st.status === 200 && st.json.deskThrough > 0, { deskThrough: st.json.deskThrough, today: st.json.today, ai: st.json.aiNeuronsToday });
  for (const p of ['markets', 'desk', 'playbook', 'agents/grey', 'agents/grey/trades?limit=3', 'trades?limit=3', 'plans', 'candles?sym=BTC&n=3', 'funding?sym=ETH&n=2', 'verify/chain/squacco']) {
    const r = await get('/api/v1/' + p, null, { origin: 'https://example.com' });
    check('v1 GET ' + p + ' (CORS *)', r.status === 200 && r.headers.get('access-control-allow-origin') === '*', r.status);
  }
  const v1p = await post('/api/v1/desk', {}, null, { origin: 'https://example.com' }); check('v1 is read-only', v1p.status === 405, v1p.status);
  const xo = await post('/api/ask', { q: 'hi' }, null, { origin: 'https://evil.example' }); check('POST from a foreign origin → 403', xo.status === 403, xo.json);
}

async function verify() {
  const pg = await get('/api/agents/bittern/trades?all=1&limit=500');
  const pick = ['entry', 'take', 'stop', 'exit', 'maxhold'].map((k) => pg.json.trades.find((t) => t.kind === k)).filter(Boolean);
  for (const t of pick) {
    const r = await get('/api/verify/fill/' + t.id);
    check(`verify fill ${t.id} (${t.kind}, ${t.candle.field})`, r.status === 200 && r.json.check.match === true, r.json.check);
  }
  // independent check from here: our stored price vs Lighter's public candle
  const t = pick[0];
  const lj = await (await fetch(`https://api.rh.lighter.xyz/api/v1/candles?market_id=${t.marketId}&resolution=1h&start_timestamp=${t.hour - 3600}&end_timestamp=${t.hour + 3599}&count_back=2`).catch(() => null))?.json().catch(() => null);
  const lc = lj && lj.c.find((x) => x.t / 1000 === t.hour);
  if (lc) check('fill price = Lighter close fetched from this laptop', lc.c === t.price, { ours: t.price, lighter: lc.c });
  const ch = await get('/api/verify/chain/bittern'); check('server chain check', ch.status === 200 && ch.json.ok && ch.json.length === pg.json.trades.length, ch.json);
  const bad = await get('/api/verify/fill/bittern.999999'); check('unknown fill → 404', bad.status === 404);
}

async function ask() {
  const a = await post('/api/ask', { q: 'Is NVDA worth a long here?' });
  check('ask NVDA: answer, stance, facts, chart, exam, quota', a.status === 200 && a.json.answer && ['long_setup', 'wait', 'stay_out'].includes(a.json.stance) && a.json.facts.last > 0 && a.json.chart.candles.length >= 72 && a.json.exam && a.json.quota.used >= 1, { stance: a.json && a.json.stance, model: a.json && a.json.model, ms: a.ms, exam: a.json && a.json.exam && a.json.exam.all });
  console.log('   heron:', a.json && a.json.answer);
  const g = await post('/api/ask', { q: 'What does the heron do?' });
  check('ask general', g.status === 200 && g.json.stance === 'info' && g.json.answer, { model: g.json && g.json.model, ms: g.ms });
  console.log('   heron:', g.json && g.json.answer);
  const b = await post('/api/ask', { q: 'tell me about bitcoin funding' });
  check('ask detects names (bitcoin → BTC) and reads funding', b.status === 200 && b.json.sym === 'BTC' && b.json.facts.funding != null, { sym: b.json && b.json.sym, funding: b.json && b.json.facts && b.json.facts.funding });
  const q = await post('/api/ask', { q: 'and ETH?' });
  check('visitor quota (3/day) → 429 quota', q.status === 429 && q.json.error.code === 'quota', q.json);
}

async function studio() {
  const w = wallet(); const { token } = await signIn(w);
  const p = await post('/api/studio/parse', { text: 'buy BTC and ETH when RSI drops under 30, sell when RSI is back above 55, stop 4%' }, token);
  check('parse → valid rule + plain words', p.status === 200 && L.validateRule(p.json.rule).ok && p.json.rule.markets.join() === 'BTC,ETH', { rule: p.json && p.json.rule, source: p.json && p.json.source, model: p.json && p.json.model });
  console.log('   plain:', p.json && JSON.stringify(p.json.plain));
  const p2 = await post('/api/studio/parse', { text: 'when tesla makes a new 2 day high, ride it, take 8% profit, out after 3 days' }, token);
  check('parse 2 (names, days → hours)', p2.status === 200 && p2.json.rule.markets.includes('TSLA'), { rule: p2.json && p2.json.rule, notes: p2.json && p2.json.notes });
  const e = await post('/api/studio/exam', { rule: p.json.rule }, token);
  check('server exam: 5 checks, train/test, random percentile', e.status === 200 && e.json.checks.length === 5 && e.json.test.random.n === 1000 && e.json.window.testFrom > e.json.window.trainTo, { verdict: e.json && e.json.verdict, summary: e.json && e.json.summary, ms: e.ms, libms: e.json && e.json.ms });
  // the same exam in "the browser": shared lib on /api/candles data, same end hour → identical numbers
  const lb = L.ruleLookback(e.json.rule), need = L.EXAM.hours + lb + 2, data = {};
  for (const s of e.json.rule.markets) data[s] = (await get(`/api/candles?sym=${s}&res=1h&n=${need}`)).json.candles.filter((c) => c.t <= e.json.window.to);
  const local = L.exam(e.json.rule, data, { end: e.json.window.to });
  check('browser exam = server exam (same numbers)', JSON.stringify(local.test) === JSON.stringify(e.json.test) && JSON.stringify(local.train) === JSON.stringify(e.json.train) && local.pass === e.json.pass, { server: e.json.test.returnPct, local: local.test.returnPct, pctS: e.json.test.percentile, pctL: local.test.percentile });
  const bad = await post('/api/studio/exam', { rule: { markets: ['BTC'], entry: { all: ['close > ema(900)'] }, exit: { stopPct: 3 } } }, token);
  check('exam rejects an invalid rule (400 bad_rule)', bad.status === 400 && bad.json.error.code === 'bad_rule', bad.json);
  // deploy: a failing rule is refused; a passing one is deployed; plan limit; pause / resume / delete
  const failRule = L.PLAYBOOK_BY_ID.ema_cross.rule;
  const df = await post('/api/studio/deploy', { name: 'Fail Heron', rule: failRule }, token);
  check('deploy refuses a rule that fails the exam (422)', df.status === 422 && df.json.error.code === 'exam_failed' && df.json.exam, df.json && df.json.error);
  const passing = JSON.parse(process.env.PASS_RULE || 'null');
  if (passing) {
    const dp = await post('/api/studio/deploy', { name: 'Test Heron', rule: passing }, token);
    check('deploy a passing rule (201)', dp.status === 201 && dp.json.agent.id && dp.json.agent.startsAt % 3600 === 0, dp.json);
    if (dp.status === 201) {
      const id = dp.json.agent.id;
      const d2 = await post('/api/studio/deploy', { name: 'Second Heron', rule: passing }, token);
      check('free plan: second live agent → 403 plan_limit', d2.status === 403 && d2.json.error.code === 'plan_limit', d2.json);
      const me = await get('/api/me', token); check('me lists my agent', me.json.agents.some((a) => a.id === id), me.json.agents.map((a) => a.id));
      const desk = await get('/api/desk', token); check('my agent is on the desk', desk.json.agents.some((a) => a.id === id && !a.house));
      const other = await signIn(wallet());
      const steal = await post(`/api/agents/${id}/pause`, {}, other.token); check('another account cannot pause it (403)', steal.status === 403, steal.json);
      const pa = await post(`/api/agents/${id}/pause`, {}, token); check('pause', pa.status === 200 && pa.json.status === 'paused', pa.json);
      const re = await post(`/api/agents/${id}/resume`, {}, token); check('resume', re.status === 200 && re.json.status === 'running', re.json);
      const rv = await post(`/api/agents/${id}/review`, {}, token); check('review needs Holder (403 plan_required)', rv.status === 403 && rv.json.error.code === 'plan_required', rv.json);
      if (process.env.KEEP_AGENT !== '1') { const del = await call('DELETE', `/api/agents/${id}`, undefined, token); check('delete', del.status === 200 && del.json.status === 'deleted', del.json); }
      else console.log('   kept agent', id);
    }
  }
}

async function auth() {
  const w = wallet();
  const { n, v, token } = await signIn(w);
  check('nonce message', n.status === 200 && /sign in to Heronhood/.test(n.json.message) && n.json.expiresIn === 600, n.json.message);
  check('verify → token + account + plan', v.status === 200 && /^ow1\./.test(token) && v.json.account.wallets.length === 1 && v.json.plan.tier === 'free', { account: v.json.account, plan: v.json.plan && v.json.plan.tier });
  const again = await post('/api/auth/verify', { address: w.address, signature: w.sign(n.json.message), nonce: n.json.nonce }); check('nonce is single use', again.status === 400 && again.json.error.code === 'bad_nonce', again.json);
  const other = wallet(); const n2 = await post('/api/auth/nonce', { address: w.address });
  const bad = await post('/api/auth/verify', { address: w.address, signature: other.sign(n2.json.message), nonce: n2.json.nonce }); check('signature by another wallet → 401', bad.status === 401 && bad.json.error.code === 'signature_mismatch', bad.json);
  const me = await get('/api/me', token); check('me', me.status === 200 && me.json.account.id === v.json.account.id && me.json.limits.agents === 1 && me.json.usage.day, { plan: me.json.plan, usage: me.json.usage });
  // link a second wallet
  const w2 = wallet();
  const ln = await post('/api/auth/nonce', { address: w2.address, purpose: 'link' }, token);
  check('link nonce needs a session and names the account', ln.status === 200 && ln.json.message.includes(v.json.account.id), ln.json.message);
  const lk = await post('/api/wallets/link', { address: w2.address, signature: w2.sign(ln.json.message), nonce: ln.json.nonce }, token);
  check('link wallet', lk.status === 200 && lk.json.wallets.length === 2 && lk.json.plan.perWallet.length === 2, lk.json);
  const s2 = await signIn(w2); check('sign in with the linked wallet → same account', s2.v.json.account.id === v.json.account.id, s2.v.json.account);
  const w3 = wallet(); const s3 = await signIn(w3);
  const ln3 = await post('/api/auth/nonce', { address: w2.address, purpose: 'link' }, s3.token);
  const steal = await post('/api/wallets/link', { address: w2.address, signature: w2.sign(ln3.json.message), nonce: ln3.json.nonce }, s3.token);
  check('a wallet linked elsewhere → 409 wallet_taken', steal.status === 409, steal.json);
  const ucur = await post('/api/wallets/unlink', { address: w.address }, token); check('cannot unlink the wallet you are signed in with', ucur.status === 400, ucur.json);
  const ul = await post('/api/wallets/unlink', { address: w2.address }, token); check('unlink', ul.status === 200 && ul.json.wallets.length === 1, ul.json);
  const lo = await post('/api/auth/logout', {}, token); check('logout', lo.status === 200 && lo.json.ok);
  const me2 = await get('/api/me', token); check('token dead after logout', me2.status === 401, me2.json);
  const noauth = await get('/api/me'); check('me without token → 401', noauth.status === 401);
}

async function mcp() {
  const H = { accept: 'application/json, text/event-stream', origin: 'https://some-agent.example' };
  const i = await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } } }, null, H);
  check('mcp initialize', i.status === 200 && i.json.result.protocolVersion === '2025-06-18' && i.json.result.capabilities.tools && i.headers.get('mcp-session-id'), i.json.result.serverInfo);
  const sid = i.headers.get('mcp-session-id'), H2 = { ...H, 'mcp-session-id': sid, 'mcp-protocol-version': '2025-06-18' };
  const nt = await post('/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, null, H2); check('mcp notifications/initialized → 202', nt.status === 202, nt.status);
  const tl = await post('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/list' }, null, H2);
  check('mcp tools/list', tl.status === 200 && ['desk', 'markets', 'agent', 'exam'].every((n) => tl.json.result.tools.some((t) => t.name === n && t.inputSchema)), tl.json.result.tools.map((t) => t.name));
  for (const [name, args, test] of [['desk', {}, (d) => d.agents.length >= 5], ['markets', {}, (d) => d.markets.length === 32], ['agent', { id: 'egret', trades: 3 }, (d) => d.agent.id === 'egret' && d.trades.length === 3], ['playbook', {}, (d) => d.playbook.length === 8], ['exam', { playbook: 'breakout50', markets: ['BTC', 'ETH', 'SOL'] }, (d) => d.checks.length === 5 && typeof d.pass === 'boolean']]) {
    const r = await post('/mcp', { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name, arguments: args } }, null, H2);
    const res = r.json && r.json.result, data = res && res.structuredContent;
    check('mcp tools/call ' + name, r.status === 200 && !res.isError && res.content[0].type === 'text' && data && test(data), res && res.isError ? res.content : undefined);
  }
  const unk = await post('/mcp', { jsonrpc: '2.0', id: 3, method: 'nope' }, null, H2); check('mcp unknown method → -32601', unk.json.error.code === -32601);
  const bt = await post('/mcp', [{ jsonrpc: '2.0', id: 4, method: 'ping' }, { jsonrpc: '2.0', id: 5, method: 'tools/list' }], null, H2); check('mcp batch', Array.isArray(bt.json) && bt.json.length === 2);
  const pe = await post('/mcp', '{bad json', null, H2); check('mcp parse error → -32700', pe.json && pe.json.error.code === -32700);
  const ge = await get('/mcp'); check('GET /mcp → 405 with a description', ge.status === 405 && ge.json.tools, ge.json);
  const op = await call('OPTIONS', '/mcp', undefined, null, { 'access-control-request-method': 'POST' }); check('mcp CORS preflight', op.status === 204 && op.headers.get('access-control-allow-origin') === '*');
}

async function tts() {
  for (const model of ['@cf/myshell-ai/melotts', '@cf/deepgram/aura-2-en', '@cf/deepgram/aura-1']) {
    const r = await post('/api/tts', { text: 'Hoo. BTC closed above its twenty hour high. Paper trade only.', model });
    check('tts ' + model, r.status === 200 && /audio/.test(r.headers.get('content-type') || '') && r.buf.length > 2000, { status: r.status, type: r.headers.get('content-type'), bytes: r.buf.length, model: r.headers.get('x-heron-tts-model'), ms: r.ms, err: r.json && r.json.error });
  }
  const d = await post('/api/tts', { text: 'The heron reads the candles so you do not have to.' });
  check('tts default chain', d.status === 200 && d.buf.length > 2000, { type: d.headers.get('content-type'), model: d.headers.get('x-heron-tts-model'), bytes: d.buf.length, ms: d.ms });
  if (d.status === 200) { const f = path.join(process.env.TMPDIR || '/tmp', 'heron-tts-sample' + (/(wav)/.test(d.headers.get('content-type')) ? '.wav' : '.mp3')); (await import('node:fs')).writeFileSync(f, d.buf); console.log('   sample audio →', f); }
}

async function beat() {
  const g = await get('/api/beat'); check('beat: open round with 4 markets and a heron call each', g.status === 200 && g.json.round.markets.length === 4 && g.json.round.markets.every((m) => ['up', 'down'].includes(m.heron) && m.why), g.json.round);
  check('beat: calls close before the candle opens', g.json.round.callsCloseAt < g.json.round.candleOpensAt && g.json.round.candleOpensAt % 3600 === 0, g.json.round);
  const anon = await post('/api/beat/pick', { sym: 'BTC', pick: 'up' }); check('beat: pick needs sign-in', anon.status === 401, anon.json);
  const w = wallet(), s = await signIn(w);
  const bad = await post('/api/beat/pick', { sym: 'DOGE', pick: 'up' }, s.token); check('beat: unknown market → 400', bad.status === 400, bad.json);
  const bad2 = await post('/api/beat/pick', { sym: 'BTC', pick: 'sideways' }, s.token); check('beat: bad pick → 400', bad2.status === 400, bad2.json);
  const p1 = await post('/api/beat/pick', { sym: 'BTC', pick: 'up' }, s.token); check('beat: pick BTC up', p1.status === 200 && p1.json.pick === 'up' && p1.json.hour === g.json.round.hour, p1.json);
  const p2 = await post('/api/beat/pick', { sym: 'BTC', pick: 'down' }, s.token); check('beat: change the call before the lock', p2.status === 200 && p2.json.pick === 'down', p2.json);
  await post('/api/beat/pick', { sym: 'NVDA', pick: 'up' }, s.token);
  const me = await get('/api/beat/me', s.token); check('beat/me: my open calls', me.status === 200 && me.json.round.picks.BTC === 'down' && me.json.round.picks.NVDA === 'up' && me.json.tier === 'free' && me.json.multiplier === 1, me.json);
  const meAnon = await get('/api/beat/me'); check('beat/me needs sign-in', meAnon.status === 401, meAnon.json);
  const pu = await get('/api/pulse'); check('pulse: today + latest fills', pu.status === 200 && pu.json.today && Array.isArray(pu.json.latest), pu.json.today);
  return { w, s };
}

const mode = process.argv[2] || 'endpoints';
const all = { beat, endpoints, verify, ask, studio, auth, mcp, tts };
for (const m of mode === 'all' ? Object.keys(all) : mode.split(',')) { console.log('\n== ' + m); await all[m](); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
