# HERONHOOD engine

Backend for Heronhood ($HERONHOOD): an AI trading heron whose desk trades Lighter perps **on paper** and explains every trade.
It serves the contract in [`API.md`](API.md) (the APP and docs build against it), runs the desk ticks, and holds the shared
strategy library that the browser runs too.

**Live:** https://heronhood-engine.pages.dev/api/desk. The site reaches it through its own `/api/*` and `/mcp` (`pages_worker.js`).

## Architecture

```
browser ──► heronhood.pages.dev / heronhood.xyz  (Pages project "heronhood", static site)
              └─ _worker.js = pages_worker.js
                   /api/rpc, /api/lifi/*, /api/prices → handled there (swap relays, stateless)
                   /api/*, /mcp ──► heronhood-engine.pages.dev   (Pages project "heronhood-engine", dist/_worker.js)
                                     bindings: DB = D1 "heronhood", AI = Workers AI; env CONFIG_URL, SITE_DOMAIN, SESSION_SECRET (secret)
                                     ├─ API (desk, verify, ask, tts, studio, accounts, plans, v1 mirror, MCP)
                                     └─ tick(): Lighter candles → D1 → desk hours (heron-lib) → hash-chained fills → heron voice
```

Same pattern as Hookdroid (see `../hookdroid-engine/README.md`): the token cannot create cron Workers, so **ticks are driven by
traffic** (any request starts a background tick when one is due; one conditional `UPDATE` on `meta.lock` = at most one at a time)
plus a small private pinger calling `GET /api/tick`. A tick is due ~90 s after each hourly close, every ~20 s while catching up.

## Exact-hour decisions (why a late tick decides the same)

- Decisions use **closed 1 h Lighter candles** only. The candle that opened at `h` is decided at its close, `h + 3600`.
- Every indicator value at `h` is a pure function of the candles up to `h`:
  - window indicators (SMA, stdev, Bollinger, z-score, highest/lowest, change) read exactly the last n candles;
  - recursive ones (EMA, RSI, ATR) restart from a fixed anchor, `A = floor((H − 3n) / 24) × 24` in absolute hours.
  So the value never depends on where an array starts.
- **Fill prices:**
  - entries, exit conditions and max hold fill at the candle close;
  - a stop or take fills at its level, or at the open if the market gapped through it;
  - stops and takes are checked from the next candle, stop first if one candle touches both.
- **Measured:**
  - The 7-day replay (7 ticks of 24 h) was recomputed in one pass from the stored candles, from a different array start: **606/606 fills and hashes identical** (`tests/determinism.mjs` on an export of the live D1).
  - The browser exam on `/api/candles` gives the same numbers as `POST /api/studio/exam` (`tests/e2e.mjs studio`).

## Ledger
- One row per fill, append-only, hash-chained per agent:
  - `hash = sha256(JSON.stringify(["heron1", prevHash, agent, seq, mode, sym, marketId, side, kind, hour, price, qty, value, fee, pnl, template]))`;
  - the first `prevHash` is 64 zeros.
- Numbers are rounded before hashing (8 decimals for qty and prices, 4 for money), so D1 REAL values round-trip exactly.
- `template` is the deterministic, rule-based reason, and it is hashed.
- `say` is the heron-voiced Workers AI rewording for house agents (8B model, ≤3 per tick, budgeted). It is not hashed. It is only stored if it adds no facts: every number in it must appear in the template, the fill price must be there, and words like target/stop/closed/opened only appear if the template uses them. No quotes, labels or advice wording are allowed. Otherwise the template is shown (`reasonSource: "template"`).
- Every fill references its candle `{market_id, t}`. `/api/verify/fill/:id` re-fetches Lighter's candle and compares.

## Free-plan limits and how the engine stays inside them
- **Subrequests (50 per invocation):**
  - A tick spends at most 40 Lighter fetches (32 per hour in steady state, one per market), plus `/orderBooks` every 6 h, plus ≤3 AI rewrites.
  - The history backfill (75 days, 20-day chunks) resumes across ticks.
- **CPU:** no Cloudflare analytics access with this token, and the Workers clock does not move during compute, so CPU was measured with `process.cpuUsage()` on the same code and data (`tests/cpu.mjs`, this Intel Mac, slower than Cloudflare):

  | Path | CPU |
  |---|---|
  | steady tick | ≤ ~100 ms |
  | 24-hour replay tick | ~50 ms |
  | full 32-market exam | 90–230 ms |
  | Ask (8 one-market exams) | ~110 ms |

  No tick or request has failed with 1102. A 32-market server exam is the heaviest request; it is rate-limited (6/min per IP) and counted by plan.
- **D1 writes (100k/day):**
  - Backfill (once): about 3.7k rows.
  - Steady state per hourly tick: 32 candle-day rows, 5 agent rows (plus user agents), 2 rows per fill (row + index), state/usage/lock. That is about 1.2–2k rows a day, plus user activity (quota counters, sign-ins).
  - Above 80k rows a day the history backfill pauses.
- **D1 reads (5M/day, account-wide):**
  - Candles are stored one row per market-day, so a tick reads ~290 rows.
  - Public GETs are edge-cached (desk/trades 15 s, markets 30 s, 1 h candles until the next close, agents 20 s, fills 1 h).
  - An exam reads ≤ 32 × 56 day rows, memoised per isolate.
- **Workers AI (10k neurons/day):**
  - Usage is counted in D1 (`ai|day`).
  - The 70B model is used until 6.5k neurons, then the 8B. At 9k: none, and Ask falls back to a facts-only answer.
  - TTS uses MeloTTS (~18 neurons per audio minute). Deepgram Aura works, but costs ~1.4 neurons per character, so it is not used.

## Files

| file | |
|---|---|
| `src/lib/*.js` | **heron-lib**, pure ES modules shared with the browser: `markets`, `indicators`, `rules` (grammar, validator, plain words, evaluator), `backtest` (book simulator), `exam`, `playbook`, `ledger`, `heron.js` (index) |
| `src/base.js` | constants, Lighter client, site config, RPC tier reads, auth, quotas, Workers AI budget |
| `src/desk.js` | candle store (D1 day rows), the tick, board rows |
| `src/api.js` | endpoints, MCP server, router, edge cache |
| `src/noble.js` | noble secp256k1 + keccak (MIT) for signature recovery |
| `pages_worker.js` | the site's `_worker.js` (copied into site/_worker.js at build time) |
| `build.py` | → `dist/_worker.js` (lib wrapped as `HERON.*`), `dist/_routes.json`; copies the lib to `../heronhood/assets/js/lib/` |
| `schema.sql` | D1 schema (idempotent) |
| `tests/lib.test.mjs` | unit tests: indicator hand checks, slicing determinism, rules, resumed book = one pass, exam reproducibility, hash chain |
| `tests/e2e.mjs` | end-to-end on the deployed engine: `endpoints verify ask studio auth mcp tts` |
| `tests/determinism.mjs` | recomputes every ledger in one pass from a D1 export and compares hashes |
| `tests/cpu.mjs`, `tests/node_engine.mjs` | CPU sizing; local harness (Node 22 + node:sqlite D1 adapter) |
| `(private) engine_deploy.py` | schema + env (SESSION_SECRET generated in memory once) + build + syntax check + deploy + waits for Cloudflare's verdict |
| `(private) engine_pinger.sh` | keeps ticks running without visitors |
| `(private) engine_reset.py` | **pre-launch only**: wipes the desk record and re-replays 7 days with the current code |
| `(private) engine_purge.py` | removes test agents and their whole ledger (`--name-prefix "Apptest"`, `--id`, `--all-user-agents`, `--with-accounts`, `--orphan-accounts`); dry run unless `--yes`; never touches house agents |
| `(private) engine_export.py`, `engine_dbq.py`, `engine_cf.py` | D1 export, read queries, Cloudflare API helper |

## Commands

```bash
python3 -I build.py                                # bundle src/ into one Pages worker (dist/_worker.js)
node tests/lib.test.mjs                            # lib unit tests (Node 22)
node tests/determinism.mjs <d1-export.json>        # recompute every ledger from a D1 export and compare hashes
```
Deploy and maintenance scripts (Cloudflare API calls, pinger) are kept private: they hold no trading logic.

## Honest limits
- Ticks need traffic or the pinger. Nothing is lost when they are late, because the decisions are identical, but fills are recorded later (`recordedAt`).
- Paper fills assume the close (or the stop/take level) was tradable at that price. There is no slippage, and the fee is 0, because Lighter's taker fee is 0 today (the lib keeps a `feeRate` parameter).
- Stock perps trade around the clock on Lighter; the desk treats every hour the same.
- "Replay" fills are the same rules run on the 7 days before the engine went live. They are labelled `mode: "replay"` and kept apart in `live` stats.
