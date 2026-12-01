/* HERONHOOD engine · desk: candle store (D1 day rows), the tick (Lighter sync + desk hours), board outputs.
   A tick is taken with one conditional UPDATE on meta.lock, so at most one runs at a time. It:
   1. syncs closed 1h candles from Lighter for the 32 markets (forward to the last closed hour, then backwards to 75 days),
      at most FETCH_BUDGET fetches, resumable;
   2. runs the desk hour by hour from the last processed hour up to the newest hour every market has, with the shared
      heron-lib simulator (HERON.stepHour). Each decision uses only candles up to its hour, so a late tick decides the same;
   3. writes candles, fills (hash-chained), agent books and state in ONE D1 batch (a transaction);
   4. gives a few new house-agent fills a heron-voiced rewording (Workers AI, budgeted). The template stays the record. */

const dayOf = (t) => Math.floor(t / DAY);
// ---- candle store ----
async function readDays(DB, mids, d0, d1) {
  if (!mids.length) return new Map();
  const r = await DB.prepare(`SELECT m, d, j FROM cdays WHERE m IN (${mids.map(() => '?').join(',')}) AND d >= ? AND d <= ?`).bind(...mids, d0, d1).all();
  const out = new Map();
  for (const row of r.results || []) out.set(row.m + '|' + row.d, jp(row.j, []));
  return out;
}
const toCandle = (x) => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5] });
function candlesFrom(rows, mid, d0, d1) {
  const out = [];
  for (let d = d0; d <= d1; d++) { const a = rows.get(mid + '|' + d); if (a) for (const x of a) out.push(toCandle(x)); }
  return out;
}
// isolate memo for API reads (exam, ask, candles): per market, refreshed when the desk's sync point moves or after 120 s
const cmemo = new Map();
async function candlesFor(env, syms, fromT, toT) {
  const want = syms.map((s) => HERON.MARKET_BY_SYM[s]).filter(Boolean);
  const d0 = dayOf(fromT), d1 = dayOf(toT), key = (m) => m.id + '|' + d0 + '|' + d1;
  const miss = want.filter((m) => { const h = cmemo.get(key(m)); return !h || Date.now() - h.t > 120000; });
  if (miss.length) {
    const rows = await readDays(env.DB, miss.map((m) => m.id), d0, d1);
    for (const m of miss) cmemo.set(key(m), { t: Date.now(), v: candlesFrom(rows, m.id, d0, d1) });
    if (cmemo.size > 200) for (const k of [...cmemo.keys()].slice(0, 80)) cmemo.delete(k);
  }
  const out = {};
  for (const m of want) out[m.sym] = cmemo.get(key(m)).v.filter((c) => c.t >= fromT && c.t <= toT);
  return out;
}

// ---- state ----
async function loadMeta(DB) {
  const rows = (await DB.prepare("SELECT k, v FROM meta WHERE k IN ('state', 'usage', 'lock')").all()).results || [];
  const m = Object.fromEntries(rows.map((r) => [r.k, r.v]));
  return { S: jp(m.state, null), U: jp(m.usage, null), lock: Number(m.lock || 0) };
}
function houseRule(h) { return HERON.playbookRule(h.playbook, { sizePct: h.sizePct }); }
function newState(now) {
  const start = now, deskFrom = hourOf(now) - REPLAY_HOURS * HR;
  return { v: 1, start, deskFrom, last: deskFrom - HR, syn: {}, listed: {}, listedAt: 0, ticks: 0, vq: [], info: null, cleanAt: 0 };
}
function seedHouse(DB, S) {
  return HOUSE.map((h) => {
    const rule = houseRule(h), pb = HERON.PLAYBOOK_BY_ID[h.playbook];
    const st = { book: HERON.newBook(), seq: 0, head: HERON.GENESIS, lastH: S.deskFrom - HR, all: HERON.newAcc(HERON.START_EQUITY, S.deskFrom), live: null, curve: [] };
    return DB.prepare('INSERT OR IGNORE INTO agents (id, name, house, owner, owner_addr, playbook, rule, status, created, live_since, start_h, st, card, updated) VALUES (?, ?, 1, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(h.id, h.name, h.playbook, JSON.stringify(rule), 'running', S.start, S.start, S.deskFrom, JSON.stringify(st), JSON.stringify(cardOf({ st, rule }, null)), S.start);
  });
}

// ---- the tick ----
async function tick(env, why, force) {
  const DB = env.DB, now = nowS();
  if (force && env.DEV === '1') await DB.prepare("UPDATE meta SET v = '0' WHERE k = 'lock'").run();
  const got = await DB.prepare("UPDATE meta SET v = ? WHERE k = 'lock' AND CAST(v AS INTEGER) <= ?").bind(String(now + 150), now).run();
  if (!got.meta || !got.meta.changes) return { ran: false, reason: 'not due yet, or another tick is running' };
  const io = { n: 0, max: FETCH_BUDGET };
  const info = { at: now, why, fetches: 0, synced: 0, backfilled: 0, hours: 0, fills: 0, voiced: 0, rowsWritten: 0, cpuHint: 0, errors: [] };
  let next = now + 30;
  try { next = await runTick(env, now, io, info); }
  catch (e) { info.errors.push(String((e && e.message) || e).slice(0, 240)); }
  finally {
    info.fetches = io.n; info.ms = Date.now() - now * 1000;
    await DB.prepare("UPDATE meta SET v = ? WHERE k = 'lock'").bind(String(Math.max(next, nowS() + 5))).run().catch(() => {});
  }
  return { ran: true, ...info, next };
}

async function runTick(env, now, io, info) {
  const DB = env.DB, t0 = Date.now();
  let { S, U } = await loadMeta(DB);
  const W = [];                                   // statements of the final batch
  if (!S) { S = newState(now); W.push(...seedHouse(DB, S)); }
  else if (S.reseed) { delete S.reseed; W.push(...seedHouse(DB, S)); }   // set by heronhood-tools/engine_reset.py (pre-launch only)
  if (!U || U.day !== utcDay(now)) U = { day: utcDay(now), w: 0, ticks: 0 };
  if (S.last && !S.ai1) { W.push(aiSeedStmt(DB, S, now)); S.ai1 = now; }   // the AI heron joins the desk live from the next hour
  S.ticks++; U.ticks++;
  const note = (e) => { if (info.errors.length < 8) info.errors.push(String((e && e.message) || e).slice(0, 160)); };
  const target = lastClosedHour(now);

  // 0. which markets Lighter still lists (every 6 h, one fetch)
  if (now - (S.listedAt || 0) > 6 * HR) {
    try {
      const ob = await lighter(io, '/orderBooks', null);
      const perps = new Map(((ob && ob.order_books) || []).filter((o) => o.market_type === 'perp').map((o) => [o.market_id, o]));
      if (perps.size) { for (const m of HERON.MARKETS) { const o = perps.get(m.id); S.listed[m.sym] = !!(o && o.symbol === m.sym && o.status === 'active'); } S.listedAt = now; }
    } catch (e) { note(e); }
  }
  const mkts = HERON.MARKETS.filter((m) => S.listed[m.sym] !== false);

  // 1. candle sync: forward first, then history backwards
  const goal = (dayOf(now) - HISTORY_DAYS) * DAY;
  const jobs = [];
  for (const m of mkts) {
    const st = S.syn[m.id] || (S.syn[m.id] = { hi: 0, chk: 0, lo: 0, done: false });
    if (st.chk < target) {
      const s = st.chk ? st.chk + HR : (dayOf(target) - (SYNC_CHUNK_DAYS - 1)) * DAY;
      jobs.push({ kind: 'fwd', m, st, s, e: Math.min(target, s + 499 * HR) });
    }
  }
  if (U.w < WRITE_BUDGET) for (const m of mkts) {
    const st = S.syn[m.id];
    if (st.lo && !st.done && st.lo > goal) jobs.push({ kind: 'back', m, st, s: Math.max(goal, st.lo - SYNC_CHUNK_DAYS * DAY), e: st.lo - HR });
  }
  const fetched = [];
  const queue = jobs.slice();
  await Promise.all([0, 1, 2, 3, 4, 5].map(async () => {
    while (queue.length && io.n < io.max) {
      const j = queue.shift();
      try { j.rows = await fetchCandles(io, j.m.id, j.s, j.e); fetched.push(j); }
      catch (e) { if (e.code !== 'budget') note(e); }
    }
  }));

  // 2. which desk hours can run now (every listed market synced through them)
  let dmax = target;
  for (const m of mkts) {
    const st = S.syn[m.id], j = fetched.find((x) => x.kind === 'fwd' && x.m.id === m.id);
    let chk = st.chk;
    if (j) { const maxT = j.rows.length ? j.rows[j.rows.length - 1][0] : 0; chk = Math.max(chk, maxT, now >= j.e + HR + LATE_OK ? j.e : 0); }
    dmax = Math.min(dmax, chk);
  }
  const firstH = S.last + HR, lastH = Math.min(dmax, S.last + MAX_HOURS_PER_TICK * HR);
  const hours = []; for (let h = firstH; h <= lastH; h += HR) hours.push(h);

  // 3. agents and the candle rows they need (+ rows touched by forward sync)
  let agents = [];
  if (hours.length) {
    const r = await DB.prepare("SELECT id, name, house, owner, playbook, rule, status, live_since, start_h, st FROM agents WHERE status = 'running' OR status = 'paused'").all();
    agents = (r.results || []).map((a) => ({ ...a, rule: jp(a.rule, null), st: jp(a.st, null) })).filter((a) => a.rule && a.st);
    // house agents seeded in this same tick are not in D1 yet
    if (!agents.length && W.length) agents = HOUSE.map((h) => ({ id: h.id, name: h.name, house: 1, playbook: h.playbook, rule: houseRule(h), status: 'running', live_since: S.start, start_h: S.deskFrom,
      st: { book: HERON.newBook(), seq: 0, head: HERON.GENESIS, lastH: S.deskFrom - HR, all: HERON.newAcc(HERON.START_EQUITY, S.deskFrom), live: null, curve: [] } }));
    agents.sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  const LB = agents.reduce((m, a) => Math.max(m, HERON.ruleLookback(a.rule)), 0) + 2;
  const fwdDays = fetched.filter((j) => j.kind === 'fwd' && j.rows.length).map((j) => dayOf(j.rows[0][0]));
  let d0 = Infinity, d1 = -Infinity;
  if (hours.length) { d0 = dayOf(firstH - LB * HR); d1 = dayOf(lastH); }
  if (fwdDays.length) { d0 = Math.min(d0, ...fwdDays); d1 = Math.max(d1, dayOf(target)); }
  const rows = Number.isFinite(d0) ? await readDays(DB, mkts.map((m) => m.id), d0, d1) : new Map();
  const changed = new Set();
  for (const j of fetched) {
    const st = j.st;
    if (j.kind === 'fwd') {
      for (const x of j.rows) {
        const k = j.m.id + '|' + dayOf(x[0]);
        const arr = rows.get(k) || [];
        const i = arr.findIndex((y) => y[0] === x[0]);
        if (i >= 0) arr[i] = x; else { arr.push(x); arr.sort((a, b) => a[0] - b[0]); }
        rows.set(k, arr); changed.add(k);
      }
      const maxT = j.rows.length ? j.rows[j.rows.length - 1][0] : 0;
      if (maxT) st.hi = Math.max(st.hi, maxT);
      st.chk = Math.max(st.chk, maxT, now >= j.e + HR + LATE_OK ? j.e : 0);
      if (!st.lo) st.lo = j.s;
      info.synced++;
    } else {
      const byDay = new Map();
      for (const x of j.rows) { const k = j.m.id + '|' + dayOf(x[0]); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(x); }
      for (const [k, arr] of byDay) { rows.set(k, arr); changed.add(k); }
      if (!j.rows.length || j.s <= goal) st.done = true;
      st.lo = j.s;
      info.backfilled++;
    }
  }
  for (const k of changed) { const [m, d] = k.split('|').map(Number); W.push(DB.prepare('INSERT INTO cdays (m, d, j) VALUES (?, ?, ?) ON CONFLICT(m, d) DO UPDATE SET j = excluded.j').bind(m, d, JSON.stringify(rows.get(k)))); }

  // 4. the desk, hour by hour
  const vq = S.vq || [];
  if (hours.length && agents.length) {
    const bySym = {};
    for (const m of mkts) bySym[m.sym] = candlesFrom(rows, m.id, d0, d1);
    const data = HERON.makeData(bySym);
    for (const a of agents) {
      const st = a.st, before = st.seq;
      for (const h of hours) {
        if (h < a.start_h || h <= st.lastH) continue;
        const mode = h + HR <= a.live_since ? 'replay' : 'live';
        if (mode === 'live' && !st.live) { st.live = HERON.newAcc(st.all.eq, h); st.live.hb = { ...st.book.last }; }
        const opt = { reasons: true, noEntries: a.status === 'paused' };
        if (a.rule.ai) {
          // the AI heron decides only on a fresh hour (a catch-up of old hours makes no new decisions; stops and targets still run)
          opt.ai = { buy: {}, sell: {}, ref: null };
          if (h === hours[hours.length - 1] && now - (h + HR) < 2 * HR && mode === 'live' && a.status === 'running') {
            for (const sym of a.rule.markets) { const i = HERON.idxOf(data, sym, h); if (i != null) st.book.last[sym] = data.cs[sym][i].c; }
            try { opt.ai = await aiDecide(env, data, st.book, h); } catch (e) { note(e); }
          }
        }
        const r = HERON.stepHour(st.book, a.rule, data, h, opt);
        for (const f of r.fills) {
          st.seq++;
          const m = HERON.MARKET_BY_SYM[f.sym];
          const t = { agent: a.id, seq: st.seq, mode, sym: f.sym, marketId: m.id, side: f.side, kind: f.kind, hour: f.h, price: f.price, qty: f.qty, value: f.value, fee: f.fee, pnl: f.pnl, template: f.template, prevHash: st.head };
          t.hash = await HERON.tradeHash(t);
          st.head = t.hash;
          W.push(DB.prepare('INSERT INTO trades (agent, seq, mode, sym, mid, side, kind, h, price, qty, value, fee, pnl, pnl_pct, hold, cash, field, ent, reason, say, prev, hash, rec) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)')
            .bind(a.id, t.seq, mode, f.sym, m.id, f.side, f.kind, f.h, f.price, f.qty, f.value, f.fee, f.pnl, f.pnlPct, f.hold, f.cash, f.field, f.side === 'sell' ? f.entry : null, f.template, t.prevHash, t.hash, now));
          HERON.accFill(st.all, f); if (mode === 'live') HERON.accFill(st.live, f);
          st.lastFill = { id: a.id + '.' + t.seq, sym: f.sym, side: f.side, kind: f.kind, hour: f.h, price: f.price, value: f.value, pnl: f.pnl, pnlPct: f.pnlPct, mode, reason: f.template };
          if (a.house && mode === 'live' && !a.rule.ai) vq.push(a.id + '.' + t.seq);
          info.fills++;
        }
        HERON.accHour(st.all, st.book, r.eq, r.inv, a.rule.markets);
        if (st.live) HERON.accHour(st.live, st.book, r.eq, r.inv, a.rule.markets);
        st.curve.push([h, r.eq, st.all.hold]);
        st.lastH = h;
      }
      // keep the curve hourly for 30 days, daily before that
      if (st.curve.length > 760) { const cut = st.curve[st.curve.length - 1][0] - 720 * HR; st.curve = st.curve.filter((p) => p[0] >= cut || p[0] % DAY === 0); }
      if (st.lastH >= (hours[0] || 0) || st.seq !== before) {
        W.push(DB.prepare('UPDATE agents SET st = ?, card = ?, updated = ? WHERE id = ?').bind(JSON.stringify(st), JSON.stringify(cardOf(a, null)), now, a.id));
      }
    }
    S.last = hours[hours.length - 1];
    info.hours = hours.length;
  } else if (hours.length) S.last = hours[hours.length - 1];
  S.vq = vq.slice(-40);
  info.cpuHint = Date.now() - t0;

  // 5. housekeeping once a day
  if (now - (S.cleanAt || 0) > DAY) {
    W.push(DB.prepare('DELETE FROM usage WHERE day < ?').bind(utcDay(now - DAY)), DB.prepare('DELETE FROM nonces WHERE issued < ?').bind(now - 3600));
    S.cleanAt = now;
  }
  const behind = S.last < Math.min(target, dmax) || mkts.some((m) => S.syn[m.id].chk < target) || (U.w < WRITE_BUDGET && mkts.some((m) => !S.syn[m.id].done && S.syn[m.id].lo > goal));
  S.info = { at: now, synced: info.synced, backfilled: info.backfilled, hours: info.hours, fills: info.fills, fetches: io.n, errors: info.errors.slice(0, 3) };
  S.next = behind ? now + 20 : Math.max(now + 30, target + 2 * HR + GRACE);
  W.push(DB.prepare("INSERT INTO meta (k, v) VALUES ('state', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify(S)));
  const res = await DB.batch(W);
  let written = 0; for (const x of res) written += (x.meta && (x.meta.rows_written || x.meta.changes)) || 0;
  U.w += written + 2; info.rowsWritten = written;
  await DB.prepare("INSERT INTO meta (k, v) VALUES ('usage', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify(U)).run();
  rmemoClear();

  // 6. heron voice for a few new house fills (the template stays the hashed record)
  if (env.AI && S.vq.length && Date.now() - t0 < 12000) {
    const take = S.vq.splice(0, 3);
    for (const id of take) { try { if (await voiceOne(env, id)) info.voiced++; } catch (e) { note(e); } }
    await DB.prepare("UPDATE meta SET v = ? WHERE k = 'state'").bind(JSON.stringify(S)).run().catch(() => {});
  }
  return S.vq.length ? Math.min(S.next, now + 60) : S.next;
}

const numsOf = (x) => (x.match(/\d[\d,]*(\.\d+)?/g) || []).map((n) => n.replace(/,/g, ''));
function voiceOk(template, say) {
  if (!say || say.length < 20 || say.length > 280) return false;
  if (/["“”*#]|^(goliath|grey|egret|bittern|squacco)('s)?\s*:|^\w+('s)?\s+(notes|says)\s*:/i.test(say)) return false;
  if (/you should|guarantee|moon|100x|financial advice|!/i.test(say)) return false;
  const tn = numsOf(template), have = new Set(tn);
  if (tn.length && !say.includes(template.match(/\d[\d,]*(\.\d+)?/)[0])) return false;
  if (numsOf(say).some((n) => !have.has(n))) return false;
  if (/cash left/i.test(template) && !/cash/i.test(say)) return false;   // a cash-capped buy must not read as a full-size one
  for (const w of ['target', 'stop', 'closed', 'opened', 'gap', 'limit']) if (new RegExp('\\b' + w, 'i').test(say) && !new RegExp('\\b' + w, 'i').test(template)) return false;
  return true;
}
async function voiceOne(env, id) {
  const [agent, seqS] = id.split('.'); const seq = Number(seqS);
  const row = await env.DB.prepare('SELECT sym, side, kind, price, reason, say FROM trades WHERE agent = ? AND seq = ?').bind(agent, seq).first();
  if (!row || row.say) return false;
  const h = HOUSE.find((x) => x.id === agent), pb = h && HERON.PLAYBOOK_BY_ID[h.playbook];
  const r = await aiChat(env, [
    { role: 'system', content: HERON_VOICE + '\nRewrite the trade note below as the desk agent "' + (h ? h.name : agent) + '" (a heron running the "' + (pb ? pb.name : '') + '" rule) in one or two short sentences, under 230 characters. Keep every number exactly as written. Calm, dry, a little heronish (at most one light heron touch: still water, reeds, wading, patience). No advice to the reader, no exclamation marks. Reply with the sentence only.\nStyle examples:\n- Still water broke: NVDA closed at 163.72, over its 20-hour high of 161.64, so I took $774.74 (8% of the book). Stop 158.8084, target 173.5432.\n- Out of PLTR at 164.761 as RSI14 came back to 54.48: -$1.35 (-0.31%) after 41h. A small splash, back to waiting.' },
    { role: 'user', content: row.reason },
  ], { small: true, maxTokens: 120, temperature: 0.6 });
  if (!r) return false;
  let say = r.text.replace(/^["'\s]+|["'\s]+$/g, '').replace(/\s+/g, ' ').slice(0, 280);
  // keep it honest: the rewording may not add or change facts. Every number in it must be a number of the template, the first
  // number (the price) must be there, and fill words (target, stop, closed, opened, gap) only when the template uses them.
  if (!voiceOk(row.reason, say)) return false;
  await env.DB.prepare('UPDATE trades SET say = ? WHERE agent = ? AND seq = ? AND say IS NULL').bind(say, agent, seq).run();
  return true;
}

// ---- board rows ----
function thinPts(curve, max) { if (curve.length <= max) return curve; const step = (curve.length - 1) / (max - 1), out = []; for (let i = 0; i < max; i++) out.push(curve[Math.round(i * step)]); return out; }
function cardOf(a, _) {
  const st = a.st, book = st.book;
  const open = Object.entries(book.pos).map(([sym, p]) => {
    const last = book.last[sym] != null ? book.last[sym] : p.p, val = HERON.r4(p.q * last), pnl = HERON.r4(val - p.v - p.f);
    return { sym, since: p.h, entry: p.p, qty: p.q, last, value: val, pnl, pnlPct: rnd2((pnl / (p.v + p.f)) * 100), stop: p.stop, take: p.take };
  });
  const n = open.length;
  return {
    equity: st.all.eq, cash: book.cash, asOf: st.lastH,
    stats: HERON.accStats(st.all, n), live: st.live ? HERON.accStats(st.live, n) : null,
    spark: thinPts(st.curve, 60).map((p) => [p[0], p[1]]), open, lastTrade: st.lastFill || null, trades: st.seq,
  };
}
function agentRow(a, S, now) {
  const card = typeof a.card === 'string' ? jp(a.card, {}) : a.card || {};
  const rule = typeof a.rule === 'string' ? jp(a.rule, null) : a.rule;
  const pb = a.playbook && HERON.PLAYBOOK_BY_ID[a.playbook];
  return {
    id: a.id, name: a.name, house: !!a.house, owner: a.house ? null : a.owner_addr || null, ownerShort: a.house ? null : shortAddr(a.owner_addr),
    playbook: a.playbook || null, strategy: pb ? pb.name : rule && rule.ai ? 'AI heron · Llama 3.3 70B decides hourly' : 'Custom rule', ai: !!(rule && rule.ai), status: a.status, markets: rule ? rule.markets : [], sizePct: rule ? rule.sizePct : null,
    createdAt: a.created, liveSince: a.live_since, recordFrom: a.start_h, replay: !!(a.house && a.start_h < a.live_since),
    equity: card.equity == null ? HERON.START_EQUITY : card.equity, cash: card.cash == null ? HERON.START_EQUITY : card.cash, asOf: card.asOf || null,
    stats: card.stats || HERON.accStats(HERON.newAcc(HERON.START_EQUITY, 0), 0), live: card.live || null,
    spark: card.spark || [], open: card.open || [], lastTrade: card.lastTrade || null, fills: card.trades || 0, rank: null,
  };
}
// read-side memo (per isolate) on top of the edge cache
const rmemo = new Map();
async function rcached(key, ttl, f) {
  const hit = rmemo.get(key);
  if (hit && Date.now() - hit.t < ttl * 1000) return hit.v;
  const v = await f();
  rmemo.set(key, { t: Date.now(), v });
  if (rmemo.size > 300) for (const k of [...rmemo.keys()].slice(0, 100)) rmemo.delete(k);
  return v;
}
function rmemoClear() { rmemo.clear(); }
async function deskOut(env) {
  return rcached('desk', 10, async () => {
    const now = nowS();
    const [meta, ag] = await Promise.all([loadMeta(env.DB), env.DB.prepare("SELECT a.id, a.name, a.house, a.owner_addr, a.playbook, a.rule, a.status, a.created, a.live_since, a.start_h, a.card, acc.plan AS oplan FROM agents a LEFT JOIN accounts acc ON acc.id = a.owner WHERE a.status = 'running' OR a.status = 'paused'").all()]);
    const S = meta.S || {};
    const rows = (ag.results || []).map((a) => { const r = agentRow(a, S, now); if (!a.house) r.ownerTier = (jp(a.oplan, {}) || {}).tier || 'free'; return r; });
    rows.sort((x, y) => (y.stats.returnPct - x.stats.returnPct) || (x.id < y.id ? -1 : 1));
    rows.forEach((r, i) => { r.rank = i + 1; });
    return {
      paper: true, note: PAPER_NOTE, asOf: S.last || null, lastTick: S.info ? S.info.at : null, nextTick: S.next || meta.lock || null,
      recordFrom: S.deskFrom || null, liveSince: S.start || null,
      replayNote: S.start ? `Hours before ${fmtUtc(S.start)} are a replay: the same rules, run hour by hour on Lighter's past candles, before the desk went live.` : null,
      startEquity: HERON.START_EQUITY, agents: rows,
    };
  });
}
// a Night fill quotes the model's own reason and names its decision hour: label it as an AI decision and link the stored call
const AI_FILL = /The AI heron (?:bought|sold): "([^"]*)"/, AI_REF = /Decision #(\d{10})/;
function tradeOut(r) {
  const aq = AI_FILL.exec(r.reason || ''), ah = AI_REF.exec(r.reason || '');
  return {
    id: r.agent + '.' + r.seq, agent: r.agent, seq: r.seq, mode: r.mode, sym: r.sym, marketId: r.mid, side: r.side, kind: r.kind, hour: r.h,
    price: r.price, qty: r.qty, value: r.value, fee: r.fee, pnl: r.pnl, pnlPct: r.pnl_pct, holdHours: r.hold, cash: r.cash,
    reason: r.say || r.reason, reasonSource: r.say || aq ? 'ai' : 'template', template: r.reason,
    ...(aq ? { decidedBy: 'ai', aiWhy: aq[1], decision: ah ? { hour: Number(ah[1]), model: AI_BIG, call: '/api/ai/calls/' + ah[1] } : null,
      reasonNote: 'The quoted words are the model\'s own reason from that hourly decision (input, sha256 and raw answer at decision.call). Price, size, stop and target around them are filled in by the engine.' } : {}),
    candle: { market_id: r.mid, t: r.h, field: r.field === 'c' ? 'c' : r.field }, entry: r.ent, hash: r.hash, prevHash: r.prev, recordedAt: r.rec,
  };
}
const TCOLS = 'agent, seq, mode, sym, mid, side, kind, h, price, qty, value, fee, pnl, pnl_pct, hold, cash, field, ent, reason, say, prev, hash, rec';
