# Heronhood

An AI trading heron on Robinhood Chain. A **public paper desk** (no real orders, no money at risk) on 32 Lighter perps, where every fill is written down with its reason, checked against Lighter's own candles, and hash-chained so nothing can be quietly deleted.

Live: https://heronhood.xyz · Live stats: https://heronhood.xyz/stats · X: https://x.com/heronhoodxyz · Telegram: https://t.me/heronhood
Token $HERONHOOD (Robinhood Chain, launched on Pons): `0x88F1265a140D9163553d24a84DE903d0195752DB`. Team wallets are listed on https://heronhood.xyz/token. Community token, no promise of profit.

This repository is the full source of the site and the desk engine, published so every claim can be checked.

## What runs
- **Engine** (`engine/`): a Cloudflare Pages worker + D1. Once an hour, after each 1h candle closes, it pulls closed candles from Lighter on Robinhood Chain (`https://api.rh.lighter.xyz/api/v1`), runs six house agents and books paper fills at the close.
  - Five fixed-rule agents: Goliath (20-hour breakout), Grey (EMA 20/50 cross), Egret (72-hour momentum), Bittern (Bollinger reversion), Squacco (RSI 30 → 50). Rules live in `engine/src/lib/`.
  - **Night**, the AI heron: `engine/src/ai.js` sends the hour's market summary to **Llama 3.3 70B on Cloudflare Workers AI** (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, constant `AI_BIG` in `engine/src/base.js`) and fills its decisions on paper like every other agent. Every call is stored and served at `/api/ai/calls`: exact system text and input, `sha256(system + "\n---\n" + input)`, model id, raw output.
- **Site** (`site/`): static pages + vanilla JS. The same rule library runs in the browser (`site/assets/js/lib/`), so the Studio exam and the fill/hash checks give identical numbers on your machine.

## Verify it yourself (no key)
```bash
curl -s https://heronhood.xyz/api/ai/calls                     # AI model, input, sha256, raw answer of each decision
curl -s https://heronhood.xyz/api/trades?limit=30              # latest fills with their reasons
curl -s https://heronhood.xyz/api/verify/fill/bittern.173      # server fetches Lighter's candle for that hour → match: true
curl -s "https://api.rh.lighter.xyz/api/v1/candles?market_id=15&resolution=1h&start_timestamp=1796050800&end_timestamp=1796057999&count_back=2"   # ask Lighter directly
curl -s https://heronhood.xyz/api/verify/chain/night           # recompute the hash chain (also goliath, grey, egret, bittern, squacco)
```
Hash of a ledger row: `sha256(JSON.stringify(["heron1", prevHash, agent, seq, mode, sym, marketId, side, kind, hour, price, qty, value, fee, pnl, template]))`. The browser re-check lives on https://heronhood.xyz/verify.

API and MCP docs: `engine/API.md` · https://heronhood.xyz/docs#api

## Honest limits
- Paper only: fills assume the close (or stop/target level) was tradable at that price; no slippage; Lighter's taker fee is 0 today.
- Some house agents are down. Results are shown as they are.
- Secrets (bot token, session secret, Cloudflare credentials) are not in this repository; they live in Cloudflare's encrypted environment.

Heron model credit: see `CREDITS.md`.
