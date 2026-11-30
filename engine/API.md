# HERONHOOD engine API (v1 contract, 16 Nov 2026)

The UI is built against this file. Fields are only ever **added**, never renamed or removed.

- **From the site:** call `/api/...` on the same origin. The site's `_worker.js` forwards `/api/*` and `/mcp` to the engine.
- **Engine origin:** `https://heronhood-engine.pages.dev` (the same paths).
- **Format:** JSON in, JSON out (`content-type: application/json`), except `POST /api/tts`, which returns audio.
- **Times:** unix **seconds** everywhere (`t`, `hour`, `at`...). Lighter itself returns candle `t` in milliseconds; we divide by 1000.
- **Numbers:**
  - Percentages are percent numbers: `3.25` means 3.25 %.
  - Money is USD paper money (`10000` = $10,000).
  - Prices are Lighter prices, unrounded.
- **Errors:** always `{"error": {"code": "snake_case", "message": "Plain sentence for the user.", "retryAfter": 30?}}` with a 4xx/5xx status. Show `message` as-is.
  - `rate_limited` (429)
  - `quota` (429, daily plan limit; carries `limit`, `plan`, `resetsAt`)
  - `unauthorized` / `session_expired` (401)
  - `not_found` (404)
  - `bad_*` (400)
  - `storage_limit` (503, D1 daily cap; carries `retryAfter`)
  - `upstream` (502, Lighter or RPC did not answer)
- **Auth:** send `Authorization: Bearer <token>` (from `/api/auth/verify`) on every authenticated call.
- **Paper trading:** every desk number is paper trading on real Lighter prices. Responses that carry desk numbers include `"paper": true`.

## Markets (32 Lighter perps on Robinhood Chain's Lighter instance)

- **Crypto (8):** BTC 1, ETH 0, SOL 3, HYPE 2, ZEC 4, XRP 6, LIT 5, NEAR 7.
- **Stocks (24):** SPY 26, QQQ 25, NVDA 15, META 13, GOOGL 12, TSLA 16, AAPL 10, MSFT 14, AMZN 11, AMD 29, INTC 30, MU 31, PLTR 34, COIN 23, CRCL 24, ORCL 17, SPCX 18, BABA 19, BE 20, USAR 21, USO 22, SNDK 32, CRWV 33, SOXL 35.

Symbols (`sym`) are these tickers. A market that disappears from Lighter's `/orderBooks` gets `listed: false` and is skipped. Nothing fails because of it.

---

## 1. Data

### `GET /api/markets`
Edge-cached for 30 s.
```json
{ "at": 1794796000, "source": "https://api.rh.lighter.xyz/api/v1/orderBookDetails",
  "markets": [
    { "sym": "BTC", "marketId": 1, "kind": "crypto", "name": "Bitcoin", "listed": true, "status": "active",
      "last": 65223.7, "mark": 65230.1, "index": 65219.0, "change24h": 1.42, "high24h": 65500.3, "low24h": 64534.2,
      "volume24h": 152000000.5, "openInterest": 1234.5, "takerFee": 0 } ] }
```
- `volume24h` is in quote dollars.
- `kind` is `crypto` or `stock`.

### `GET /api/candles?sym=BTC&res=1h&n=200`
- `sym` (or `market_id`); `res` is one of `1m 5m 15m 1h 4h 1d`.
- `n`: up to 1500 for `1h`, up to 500 for the others.
- `live=1` adds the still-open candle with `"live": true`.
- Closed `1h` candles come from the engine's D1 cache, the same candles the desk and the exam use. Edge-cached until the next hour.
- Other resolutions are proxied from Lighter and edge-cached for 30 s.
```json
{ "sym": "BTC", "marketId": 1, "res": "1h", "closedOnly": true,
  "candles": [ { "t": 1794787200, "o": 65329.9, "h": 65384.8, "l": 64667.5, "c": 64899, "v": 100.98 } ] }
```

### `GET /api/funding?sym=BTC&n=24`
Lighter hourly funding, newest last.
```json
{ "sym": "BTC", "marketId": 1, "fundings": [ { "t": 1794790800, "rate": 0.0012, "direction": "long", "value": 0.779 } ] }
```

### `GET /api/playbook`
The 8 presets, our own wording.
```json
{ "playbook": [ { "id": "breakout20", "name": "Breakout 20", "short": "Buy a close above the last 20 hours' high.",
    "plain": { "summary": "...", "entry": ["..."], "exit": ["..."], "markets": "...", "size": "..." },
    "rule": { "...rule JSON (section 4)..." }, "stopPct": 3, "takePct": 6, "maxHold": 48 } ] }
```
Ids:
- `breakout20`
- `breakout50`
- `ema_cross`
- `momentum72`
- `pullback`
- `bb_revert`
- `rsi_revert`
- `donchian`

---

## 2. The Desk

### `GET /api/desk`
The board. Edge-cached for 15 s.
```json
{ "paper": true,
  "asOf": 1794790800,          // open time of the last processed hourly candle (decisions are made at its close)
  "lastTick": 1794795000, "nextTick": 1794798090,
  "recordFrom": 1794186000,    // first hour of the desk record
  "liveSince": 1794795000,     // engine start: hours that closed before it are a REPLAY of the same rules on past hours
  "replayNote": "Hours before 16 Nov 2026 02:30 UTC are a replay: the same rules, run hour by hour on Lighter's past candles.",
  "startEquity": 10000,
  "agents": [ {
    "id": "goliath", "name": "Goliath", "house": true, "owner": null, "ownerShort": null,
    "playbook": "breakout20", "strategy": "Breakout 20", "status": "running",
    "markets": ["BTC", "ETH", "..."], "sizePct": 8,
    "createdAt": 1794795000, "liveSince": 1794795000, "recordFrom": 1794186000, "replay": true,
    "equity": 10234.5, "cash": 8100.2,
    "stats": { "returnPct": 2.35, "holdPct": 1.10, "vsHoldPts": 1.25, "maxDDPct": 3.2, "winRate": 55.6,
               "trades": 20, "closed": 18, "open": 2, "wins": 10, "losses": 8, "exposurePct": 31.0 },
    "live":  { "...same fields, counted from liveSince only...": 0 },
    "rank": 1,
    "spark": [ [1794186000, 10000], [1794189600, 10003.1] ],   // up to 60 points: [t, equity]
    "open": [ { "sym": "BTC", "since": 1794787200, "entry": 64899, "qty": 0.01232, "last": 65223.7, "value": 803.6, "pnl": 4.0, "pnlPct": 0.5 } ],
    "lastTrade": { "...trade object (below)...": 0 } } ] }
```
- **Ranking:** agents are sorted by `stats.returnPct`, and `rank` is 1-based.
- **`holdPct`:** an equal-weight buy-and-hold of the agent's markets from its `recordFrom`.
- **`vsHoldPts`:** `returnPct − holdPct`, in percentage points.
- **`maxDDPct`:** the worst peak-to-trough fall of hourly equity, as a positive number.
- **`winRate`:** closed trades with pnl > 0, divided by closed trades. It is `null` when nothing has closed yet.
- **`trades`:** closed round trips plus open positions.
- User agents appear here too, with `house: false` and `ownerShort: "0x12ab…9f0c"`. Paused agents stay on the board (`status: "paused"`): they open nothing new, and their open positions keep following their exits.
- More fields:
  - `asOf`: the last hour the agent processed.
  - `fills`: the ledger length.
  - `live`: stats counted from `liveSince`; `null` until the first live hour has closed.

### `GET /api/agents/:id`
`id` matches `[a-z0-9-]{2,24}`.
```json
{ "paper": true,
  "agent": { "...same as a desk row...": 0, "rule": { "...rule JSON...": 0 }, "plain": { "summary": "...", "entry": [], "exit": [], "markets": "", "size": "" } },
  "equity": [ [1794186000, 10000, 10000] ],   // hourly [t, agent equity, hold value of the same $10k] (older than 30 days: one point a day)
  "trades": [ { "...trade...": 0 } ],          // newest first, up to 100
  "nextBefore": 57,                            // pass as ?before= to /trades for older rows; null when there are none
  "chain": { "length": 157, "head": "9f2c…", "genesis": "0000…0000" } }
```

### `GET /api/agents/:id/trades?before=<seq>&limit=100`
- Older pages, newest first: `{ "trades": [...], "order": "desc", "nextBefore": 57 | null }`.
- **Full ledger** for checking the chain in the browser: `?all=1&limit=500`, then `?after=<nextAfter>&limit=500` while `nextAfter` is not null. It is in ascending `seq` order: `{ "trades": [...], "order": "asc", "nextAfter": 500 | null }`.

### `GET /api/trades?limit=30`
The latest fills across the whole desk, newest first. Edge-cached for 15 s.

### Trade object (one row per fill; a round trip is one `buy` row plus one `sell` row)
```json
{ "id": "goliath.42", "agent": "goliath", "seq": 42, "mode": "live",        // "replay" for hours before the agent's liveSince
  "sym": "BTC", "marketId": 1, "side": "buy",                         // "buy" | "sell"
  "kind": "entry",            // buy: "entry"; sell: "stop" | "take" | "exit" (exit condition) | "maxhold"
  "hour": 1794787200,         // open time of the candle the fill belongs to
  "price": 64899, "qty": 0.01232, "value": 799.56, "fee": 0,
  "pnl": null, "pnlPct": null, "holdHours": null,                     // set on sells (pnl after fees, $ and %)
  "cash": 9200.44,            // book cash after this fill
  "reason": "BTC closed at 64,899, over its 20-hour high of 64,850. ...",   // shown to users (the heron's voice)
  "reasonSource": "ai",       // "ai" = Workers AI rewrite of `template`; "template" = the rule text itself
  "template": "BTC closed at 64,899, above the 20-hour high (64,850). Rule: close > highest(20). Bought ...",
  "candle": { "market_id": 1, "t": 1794787200, "field": "c" },       // field: "c" close | "stop" / "take" level | "o" gap fill at open
  "entry": null,              // sells: the entry price (stop/take levels are entry × (1 ∓ %)); null on buys
  "hash": "64 hex", "prevHash": "64 hex",
  "recordedAt": 1794795030 }  // when the engine wrote it (a late tick records later; the decision is identical)
```
- **Fill prices** follow fixed rules:
  - entries, exit conditions and max hold fill at the **close** of the referenced 1 h candle;
  - a stop fills at the stop level (entry × (1 − stop %)), or at the candle **open** if the market opened below it;
  - a take fills at the take level, or at the open if it opened above it.
  - Stops and takes are checked from the candle after the entry. If one candle touches both, the stop counts first.
- **Hash chain:**
  - `hash = sha256(JSON.stringify(["heron1", prevHash, agent, seq, mode, sym, marketId, side, kind, hour, price, qty, value, fee, pnl, template]))`, as lowercase hex.
  - The first row's `prevHash` is 64 zeros.
  - `reason` (the AI wording) is **not** hashed. `template` (the rule facts) is.
  - The lib exports `tradeHash()` and `verifyChain()`.

### `GET /api/verify/fill/:tradeId`
Fetches Lighter's public candle live and compares it. Cached for 1 h.
```json
{ "trade": { "...": 0 },
  "lighter": { "url": "https://api.rh.lighter.xyz/api/v1/candles?market_id=1&resolution=1h&start_timestamp=...&end_timestamp=...&count_back=2",
               "candle": { "t": 1794787200, "o": 64899, "h": 65100, "l": 64700, "c": 64899, "v": 95.1 } },
  "check": { "rule": "close", "expected": 64899, "ours": 64899, "match": true, "diff": 0, "diffPct": 0,
             "text": "Our fill equals the close of Lighter's BTC 1h candle that opened 16 Nov 2026 01:00 UTC." } }
```
`match: false` comes with a plain `text` explaining the difference. Stop and take fills check that the level lies inside the candle's low–high range and equals entry × (1 ± %).

### `GET /api/verify/chain/:agentId`
The server recomputes the whole chain.
```json
{ "agent": "goliath", "length": 157, "ok": true, "brokenAt": null, "reason": null, "head": "9f2c…", "genesis": "000…000", "algo": "sha256 of JSON.stringify([...]) as in API.md" }
```

---

## 3. Ask the heron and the Studio

### `POST /api/ask`
Body: `{ "q": "Is NVDA worth a long here?", "sym": "NVDA"? }`. Auth is optional. Without it, the Free quota is counted per visitor.

The heron reads live Lighter data (the last 72 closed 1 h candles, the forming candle, funding) and runs a quick exam of the 8 playbook rules on that market. It then answers in its voice. "Stay out" is a normal answer.
```json
{ "answer": "Plain answer, 2-6 sentences.",
  "stance": "stay_out",       // "long_setup" | "wait" | "stay_out" | "info"
  "sym": "NVDA",              // null when the question names no market
  "facts": { "last": 164.07, "change24h": 1.7, "change72h": -2.1, "rsi14": 44.2, "ema20": 163.1, "ema50": 165.0,
             "atrPct": 0.9, "high20": 167.0, "low20": 159.4, "zscore20": -0.3, "funding": 0.0012, "asOf": 1794790800 },
  "chart": { "sym": "NVDA", "res": "1h", "candles": [ { "t": 0, "o": 0, "h": 0, "l": 0, "c": 0, "v": 0 } ] },
  "exam": { "playbook": "pullback", "name": "Pullback", "pass": false, "passed": ["rsi_revert"], "entryNow": false,
            "test": { "returnPct": 1.2, "holdPct": 3.0, "holdMatchedPct": 0.9, "percentile": 62, "trades": 7, "maxDDPct": 1.1 },
            "window": { "testFrom": 0, "testTo": 0 }, "summary": "...",
            "all": [ { "id": "breakout20", "pass": false, "returnPct": -0.4, "percentile": 71, "trades": 6 } ] },   // the 8 rules on this market, best first
  "model": "@cf/meta/llama-3.3-70b-instruct-fp8-fast",   // or the 8B fallback, or "none" (facts-only answer when AI is unavailable)
  "quota": { "plan": "free", "used": 1, "limit": 5, "resetsAt": 1794873600 },
  "paper": true }
```

### `POST /api/tts`
- Body: `{ "text": "up to 600 characters" }`.
- Returns audio bytes: **`audio/wav`** from `@cf/myshell-ai/melotts`, about 88 KB per second of speech. Read the `content-type` header; the header `x-heron-tts-model` names the model.
- Play it with `new Audio(URL.createObjectURL(blob))`.
- Deepgram Aura (mp3) also works on this account, but costs about 1.4 neurons per character, so it is not used.
- On `503 tts_unavailable` (or any error), the client uses `speechSynthesis`.
- Edge-cached by text for 1 day.

### `POST /api/studio/parse`
- Body: `{ "text": "buy BTC and ETH when RSI drops under 30, sell at RSI 55, stop 4%" }`.
- Auth is optional (quota by plan, or per visitor).
```json
{ "rule": { "...valid rule JSON...": 0 }, "plain": { "summary": "...", "entry": ["..."], "exit": ["..."], "markets": "BTC, ETH", "size": "10% of the book per position" },
  "text": ["rsi(14) < 30"],   // entry conditions in the compact string form
  "notes": ["I assumed a 10% position size because none was given."], "source": "ai", "model": "@cf/meta/llama-3.3-70b-instruct-fp8-fast", "quota": { "plan": "free", "used": 1, "limit": 10, "resetsAt": 0 } }
```
`source`: `"ai"`, or `"playbook"` (the AI failed, so the closest preset is returned and a note says so).

### `POST /api/studio/exam`
- Body: `{ "rule": {...}, "end": 1794790800? }`.
- The server runs the exam, capped (quota by plan or per visitor).
- The same `exam()` runs in the browser from `/assets/js/lib/heron.js` on `/api/candles` data and gives identical numbers for the same `end`.
```json
{ "pass": false, "verdict": "fail", "summary": "One plain sentence.",
  "checks": [ { "id": "trades",  "ok": true,  "text": "12 trades on the unseen hours, enough to judge." },
              { "id": "profit",  "ok": true,  "text": "Made +2.4% on hours it never saw." },
              { "id": "hold",    "ok": false, "text": "Holding the same markets with the same 30% invested would have made +3.1%." },
              { "id": "random",  "ok": true,  "text": "Beat 81% of 1,000 random traders." },
              { "id": "drawdown","ok": true,  "text": "Worst drop 4.2%, under the 20% limit." } ],
  "window": { "from": 1790903000, "to": 1794790800, "hours": 1080, "trainFrom": 0, "trainTo": 0, "testFrom": 0, "testTo": 0, "markets": ["BTC","ETH"], "missing": [] },
  "train": { "returnPct": 0, "holdPct": 0, "holdMatchedPct": 0, "vsHoldPts": 0, "exposurePct": 0, "maxDDPct": 0, "trades": 0, "closed": 0, "winRate": 0, "avgTradePct": 0, "bestPct": 0, "worstPct": 0 },
  "test":  { "...same...": 0, "percentile": 81, "random": { "n": 1000, "p5": -3.1, "p50": 0.2, "p95": 4.4, "seed": 123456 } },
  "equity": { "test": [ [0, 10000, 10000] ] },          // [t, rule equity, hold value]
  "trades": [ { "sym": "BTC", "entryHour": 0, "entry": 0, "exitHour": 0, "exit": 0, "kind": "take", "pnlPct": 0 } ],   // test trades, up to 200
  "rule": { "...normalized rule...": 0 }, "plain": { "...": 0 },
  "lib": "heron-lib 1", "ms": 41, "quota": { "...": 0 } }
```
- **Split:** the last `hours` closed hours are used. The first 2/3 is `train` and the last 1/3 is `test`. Indicators may look back before the window (warm-up).
- **Pass:** all 5 checks must be true.
  - trades ≥ 5;
  - test return > 0;
  - test return > exposure-matched hold;
  - percentile ≥ 70;
  - max drawdown ≤ 20 %.

### `POST /api/studio/deploy`
Auth is required.
- Body: `{ "name": "Night Heron", "rule": {...} }`. The name is 2–24 characters: letters, digits, space and `.-'`.
- The server re-runs the exam. Only a pass deploys. A fail returns `422 {error:{code:"exam_failed"}, exam}`.
- It is limited by plan (live agents). The agent starts at the next hourly close with $10,000 paper.
- Returns `201 { "agent": { ...desk row... } }`.

### Owner actions (auth)
- `POST /api/agents/:id/pause`
- `POST /api/agents/:id/resume`
- `DELETE /api/agents/:id`

Each returns `{ "id", "status" }`. A deleted agent leaves the board, but its ledger stays readable at `/api/agents/:id`.

### `POST /api/agents/:id/review`
For Holder and Pro. The heron reviews the agent's latest entries.
```json
{ "review": "Plain text", "entries": 8, "model": "...", "quota": { "...": 0 } }
```

---

## 4. Rule grammar (JSON, validated by the lib's `validateRule`)
```json
{ "v": 1,
  "markets": ["BTC", "ETH"],                     // 1–32 symbols from the list above
  "entry": { "all": [ COND, ... ] },            // 1–4 conditions, all must be true at a candle's close
  "exit":  { "stopPct": 4, "takePct": 8, "maxHold": 48, "any": [ COND, ... ] },   // each optional; at least one must be set; any = 0–3 conditions
  "sizePct": 10 }                                // 1–100 % of the book per position (long only, no leverage)
```
- **COND:** `{ "a": EXPR, "op": ">" | "<" | ">=" | "<=" | "crosses_above" | "crosses_below", "b": EXPR }`.
- **EXPR:** one of:
  - `{"ind":"close"|"open"|"high"|"low"}`
  - `{"ind":"ema","n":20}`
  - `{"ind":"sma","n":20}`
  - `{"ind":"rsi","n":14}`
  - `{"ind":"highest","n":20}`: the highest high of the n candles **before** this one
  - `{"ind":"lowest","n":10}`
  - `{"ind":"change","n":72}`: % change of the close over n candles
  - `{"ind":"zscore","n":20}`
  - `{"ind":"bb_upper"|"bb_middle"|"bb_lower","n":20,"k":2}`
  - `{"ind":"atr_pct","n":14}`
  - `{"value": 35}`
- **Ranges:**
  - `n` 2–200 (`change` 1–200, `zscore`/`bb` 5–200);
  - `k` 0.5–4;
  - `stopPct` 0.5–50; `takePct` 0.5–200; `maxHold` 1–720 hours.
- **Decision timing:** decisions use closed 1 h candles only. Every indicator value at an hour is a pure function of the candles up to that hour (fixed warm-up anchors), so a replay, the browser and the server agree to the last digit.

## 5. Accounts, plans, $HERONHOOD

### `POST /api/auth/nonce`
- Body: `{ "address": "0x…", "purpose": "signin" | "link" }`. `link` requires auth.
- Returns `{ "message": "text to personal_sign", "nonce": "32 hex", "expiresIn": 600 }`.

### `POST /api/auth/verify`
- Body: `{ "address", "signature", "nonce" }`.
- Returns `{ "token", "expiresAt", "account": { "id", "wallets": [ { "address", "linkedAt" } ] }, "plan": { ...as in /api/me... } }`.
- Signing in with any linked wallet opens the same account. Sessions last 7 days.

### `POST /api/auth/logout`
Auth. Ends every session of the account. Returns `{ "ok": true }`.

### `GET /api/me`
Auth.
```json
{ "account": { "id": "a1b2c3d4e5", "wallets": [ { "address": "0x…", "linkedAt": 0, "current": true } ] },
  "plan": { "tier": "free", "balance": 0, "live": false, "ca": "", "holderMin": 1000000, "proMin": 5000000,
            "perWallet": [ { "address": "0x…", "balance": 0, "call": { "method": "eth_call", "to": "0xCA", "data": "0x70a08231000…" } } ],
            "block": 123456, "readAt": 1794795000, "refreshAfter": 1794795600, "rpc": "https://robinhood-rpc.publicnode.com",
            "note": "The $HERONHOOD contract does not exist yet, so every account is on Free." },
  "limits": { "asks": 5, "agents": 1, "parses": 10, "exams": 20, "reviews": 0 },
  "usage": { "asks": 0, "parses": 0, "exams": 0, "reviews": 0, "day": "2026-11-16", "resetsAt": 1794873600 },
  "agents": [ { "...desk rows of my agents (any status)...": 0 } ] }
```
The balance is summed over all linked wallets, read on-chain (`balanceOf` via Robinhood Chain RPC, publicnode first) and cached for 10 min.

### `POST /api/wallets/link`
- Auth. Body: `{ "address", "signature", "nonce" }`. The nonce comes from `purpose: "link"`, signed by the new wallet.
- Returns `{ "wallets": [...], "plan": {...} }`.
- A wallet already linked to another account → `409 wallet_taken`.

### `POST /api/wallets/unlink`
- Auth. Body: `{ "address" }`. The wallet you are signed in with cannot be unlinked.
- Returns `{ "wallets": [...] }`.

### `GET /api/plans`
Public.
```json
{ "token": "HERONHOOD", "ca": "", "live": false, "holderMin": 1000000, "proMin": 5000000,
  "tiers": [ { "id": "free",   "min": 0,       "limits": { "asks": 5,   "agents": 1,  "parses": 10,  "exams": 20,  "reviews": 0 } },
             { "id": "holder", "min": 1000000, "limits": { "asks": 40,  "agents": 3,  "parses": 50,  "exams": 100, "reviews": 5 } },
             { "id": "pro",    "min": 5000000, "limits": { "asks": 150, "agents": 10, "parses": 200, "exams": 300, "reviews": 30 } } ],
  "visitor": { "asks": 3, "parses": 3, "exams": 10 },
  "note": "Holding is enough, no staking. ..." }
```
- The CA, `holderMin` and `proMin` come from the site's `config.js`.
- An empty CA → everyone is Free and `live: false`.

### `GET /api/tier/:address`
Public. One wallet, with the exact on-chain call (for /verify):
```json
{ "address": "0x…", "tier": "free", "balance": 0, "live": true, "ca": "0x…", "holderMin": 1000000, "proMin": 5000000,
  "call": { "method": "eth_call", "to": "0xCA", "data": "0x70a08231000000000000000000000000<address>", "block": "latest" }, "block": 123456, "rpc": "https://robinhood-rpc.publicnode.com" }
```

---

## 6. For other AI agents (no key, read-only)
- **`GET /api/v1/...`:** CORS `*`. These mirror the routes above:
  - `markets`
  - `candles`
  - `funding`
  - `playbook`
  - `desk`
  - `agents/:id`
  - `agents/:id/trades`
  - `trades`
  - `verify/fill/:id`
  - `verify/chain/:id`
  - `plans`
- **`POST /mcp`:** MCP over HTTP, JSON-RPC 2.0, JSON responses.
  - Methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`.
  - Tools: `desk`, `markets`, `agent {id}`, `exam {rule}`, `playbook`.
  - `GET /mcp` returns a short description.
  - Example:
    ```
    POST /mcp  {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"x","version":"1"}}}
    POST /mcp  {"jsonrpc":"2.0","method":"notifications/initialized"}            → 202, no body
    POST /mcp  {"jsonrpc":"2.0","id":2,"method":"tools/list"}
    POST /mcp  {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"desk","arguments":{}}}
    ```

## 7. Engine
- `GET /api/stats`: ticks, last tick info, D1 rows written today, AI use today, candle sync state.
- `GET /api/tick`: runs a due tick in the foreground. The pinger calls it. It is a no-op when not due.
- `GET /api/health`.

## 8. Shared lib (browser = server)
- `/assets/js/lib/heron.js` (ES module) re-exports:
  - `indicators`
  - `validateRule`, `normalizeRule`, `rulePlain`
  - `backtest`, `exam`
  - `PLAYBOOK`
  - `tradeHash`, `verifyChain`
  - `LIB_VERSION`
- It is copied from `heronhood-engine/src/lib/` by `heronhood-engine/build.py`. Do not edit the copy.
