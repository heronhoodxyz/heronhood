/* HERONHOOD: market data for the home page (ES module).
   The engine's edge-cached routes first (/api/markets, /api/candles: the same candles the desk and the exam use), Lighter's public
   API (https://api.rh.lighter.xyz/api/v1, CORS-open) straight from the browser when the engine is not reachable.
   Some networks drop connections to Lighter now and then, so every call retries with a short backoff.
   Times are unix SECONDS (Lighter's candle t is ms; we divide). Small indicator helpers for the quick reads live here too. */

export const LIGHTER = 'https://api.rh.lighter.xyz/api/v1';
export const MARKETS = {
  BTC: 1, ETH: 0, SOL: 3, HYPE: 2, ZEC: 4, XRP: 6, LIT: 5, NEAR: 7,
  SPY: 26, QQQ: 25, NVDA: 15, META: 13, GOOGL: 12, TSLA: 16, AAPL: 10, MSFT: 14, AMZN: 11, AMD: 29, INTC: 30, MU: 31, PLTR: 34,
  COIN: 23, CRCL: 24, ORCL: 17, SPCX: 18, BABA: 19, BE: 20, USAR: 21, USO: 22, SNDK: 32, CRWV: 33, SOXL: 35,
};
export const CRYPTO = new Set(['BTC', 'ETH', 'SOL', 'HYPE', 'ZEC', 'XRP', 'LIT', 'NEAR']);
/* ticker order: the big names first */
export const ORDER = ['BTC', 'ETH', 'NVDA', 'SOL', 'TSLA', 'SPY', 'HYPE', 'AAPL', 'QQQ', 'META', 'XRP', 'MSFT', 'GOOGL', 'AMZN', 'AMD', 'PLTR', 'COIN', 'MU', 'ZEC', 'NEAR', 'ORCL', 'INTC', 'CRCL', 'LIT', 'SPCX', 'BABA', 'BE', 'USAR', 'USO', 'SNDK', 'CRWV', 'SOXL'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJSON(url, { timeout = 9000, tries = 3 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await fetch(url, { signal: ctl.signal, cache: 'no-store', headers: { accept: 'application/json' } });
      clearTimeout(to);
      const ct = r.headers.get('content-type') || '';
      if (!r.ok || !/json/.test(ct)) { last = new Error('HTTP ' + r.status); if (r.status >= 400 && r.status < 500 && r.status !== 429) break; }
      else return await r.json();
    } catch (e) { clearTimeout(to); last = e; }
    await sleep(500 * (i + 1) + Math.random() * 300);
  }
  throw last || new Error('unreachable');
}

/* ---------- markets: [{ sym, marketId, kind, last, change24h, high24h, low24h }] ---------- */
let mkCache = null, mkAt = 0, mkSource = '';
export async function markets(force) {
  if (!force && mkCache && Date.now() - mkAt < 25000) return mkCache;
  let list = null;
  try {
    const j = await getJSON('/api/markets', { timeout: 6000, tries: 1 });
    if (j && Array.isArray(j.markets) && j.markets.length) {
      list = j.markets.filter((m) => m.listed !== false && MARKETS[m.sym] != null).map((m) => ({ sym: m.sym, marketId: m.marketId, kind: m.kind || (CRYPTO.has(m.sym) ? 'crypto' : 'stock'), last: +m.last, change24h: +m.change24h, high24h: +m.high24h, low24h: +m.low24h }));
      mkSource = 'engine';
    }
  } catch (e) { /* engine not here: straight to Lighter */ }
  if (!list) {
    const j = await getJSON(LIGHTER + '/orderBookDetails', { timeout: 12000, tries: 4 });
    const byId = new Map(Object.entries(MARKETS).map(([s, id]) => [id, s]));
    list = (j.order_book_details || []).filter((m) => m.market_type === 'perp' && byId.get(m.market_id) === m.symbol && m.status === 'active').map((m) => ({
      sym: m.symbol, marketId: m.market_id, kind: CRYPTO.has(m.symbol) ? 'crypto' : 'stock', last: +m.last_trade_price, change24h: +m.daily_price_change, high24h: +m.daily_price_high, low24h: +m.daily_price_low, dp: m.price_decimals,
    }));
    mkSource = 'lighter';
  }
  list.sort((a, b) => ORDER.indexOf(a.sym) - ORDER.indexOf(b.sym));
  mkCache = list; mkAt = Date.now();
  return list;
}
export const marketsSource = () => mkSource;

/* ---------- hourly candles: [{ t (s), o, h, l, c, v }], oldest first, closed candles (+ the forming one with live: true) ---------- */
const cCache = new Map();
export async function candles(sym, n = 120, { live = true } = {}) {
  const key = sym + ':' + n + ':' + (live ? 1 : 0), hit = cCache.get(key);
  if (hit && Date.now() - hit.at < 120000) return hit.v;
  let v = null;
  try {
    const j = await getJSON(`/api/candles?sym=${encodeURIComponent(sym)}&res=1h&n=${n}${live ? '&live=1' : ''}`, { timeout: 6000, tries: 1 });
    if (j && Array.isArray(j.candles) && j.candles.length > 10) v = j.candles.map((c) => ({ t: +c.t, o: +c.o, h: +c.h, l: +c.l, c: +c.c, v: +c.v, live: !!c.live }));
  } catch (e) { /* fall through */ }
  if (!v) {
    const id = MARKETS[sym]; if (id == null) throw new Error('unknown market');
    const now = Math.floor(Date.now() / 1000), start = now - (n + 2) * 3600;
    let j;
    try { j = await getJSON(`${LIGHTER}/candles?market_id=${id}&resolution=1h&start_timestamp=${start}&end_timestamp=${now}&count_back=${n + 2}`, { timeout: 12000, tries: 4 }); }
    catch (e) {
      // last resort: a saved snapshot of the same Lighter candles, clearly labelled on screen (never cached as live)
      const snap = await getJSON(`/fixtures/candles-${encodeURIComponent(sym)}.json`, { timeout: 6000, tries: 1 }).catch(() => null);
      if (!snap || !Array.isArray(snap.candles) || snap.candles.length < 20) throw e;
      const out = snap.candles.slice(-n).map((c) => ({ t: +c.t, o: +c.o, h: +c.h, l: +c.l, c: +c.c, v: +c.v }));
      out.snapshot = snap.snapshot || out[out.length - 1].t + 3600;
      return out;
    }
    const hour = Math.floor(now / 3600) * 3600;
    v = (j.c || []).map((c) => ({ t: Math.round(c.t / 1000), o: +c.o, h: +c.h, l: +c.l, c: +c.c, v: +c.v })).filter((c) => Number.isFinite(c.c));
    v.forEach((c) => { if (c.t >= hour) c.live = true; });
    if (!live) v = v.filter((c) => !c.live);
    v = v.slice(-n - (live ? 1 : 0));
  }
  cCache.set(key, { at: Date.now(), v });
  return v;
}
/* the saved snapshot of a market's candles (labelled on screen), for a first paint when the network is slow */
export async function snapshot(sym, n = 120) {
  const snap = await getJSON(`/fixtures/candles-${encodeURIComponent(sym)}.json`, { timeout: 6000, tries: 1 }).catch(() => null);
  if (!snap || !Array.isArray(snap.candles) || snap.candles.length < 20) return null;
  const out = snap.candles.slice(-n).map((c) => ({ t: +c.t, o: +c.o, h: +c.h, l: +c.l, c: +c.c, v: +c.v }));
  out.snapshot = snap.snapshot || out[out.length - 1].t + 3600;
  return out;
}
/* one specific hourly candle straight from Lighter (the fill check must not trust our own engine) */
export async function lighterCandle(marketId, t) {
  const url = `${LIGHTER}/candles?market_id=${marketId}&resolution=1h&start_timestamp=${t}&end_timestamp=${t + 3600}&count_back=2`;
  const j = await getJSON(url, { timeout: 12000, tries: 4 });
  const c = (j.c || []).map((x) => ({ t: Math.round(x.t / 1000), o: +x.o, h: +x.h, l: +x.l, c: +x.c, v: +x.v })).find((x) => x.t === t);
  return { url, candle: c || null };
}

/* ---------- price formatting: Lighter-like precision ---------- */
export function px(v) {
  v = Number(v); if (!Number.isFinite(v)) return '–';
  const a = Math.abs(v), dp = a >= 10000 ? 1 : a >= 100 ? 2 : a >= 10 ? 3 : a >= 1 ? 4 : 5;
  return v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}
export const pct = (v, dp = 2) => { v = Number(v); if (!Number.isFinite(v)) return '–'; const s = Math.abs(v).toFixed(dp); return (v > 0 && +s ? '+' : v < 0 && +s ? '−' : '') + s + '%'; };

/* ---------- small indicators (closes in, one value out at the last candle) ---------- */
export function ema(vals, n) { const k = 2 / (n + 1); let e = vals[0]; for (let i = 1; i < vals.length; i++) e = vals[i] * k + e * (1 - k); return e; }
export function emaSeries(vals, n) { const k = 2 / (n + 1), out = []; let e = vals[0]; vals.forEach((v, i) => { e = i ? v * k + e * (1 - k) : v; out.push(e); }); return out; }
export function rsi(vals, n = 14) {
  if (vals.length < n + 1) return null;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = vals[i] - vals[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n;
  for (let i = n + 1; i < vals.length; i++) { const d = vals[i] - vals[i - 1]; g = (g * (n - 1) + Math.max(0, d)) / n; l = (l * (n - 1) + Math.max(0, -d)) / n; }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
export function sma(vals, n) { const s = vals.slice(-n); return s.reduce((a, b) => a + b, 0) / s.length; }
export function std(vals, n) { const s = vals.slice(-n), m = s.reduce((a, b) => a + b, 0) / s.length; return Math.sqrt(s.reduce((a, b) => a + (b - m) * (b - m), 0) / s.length); }
