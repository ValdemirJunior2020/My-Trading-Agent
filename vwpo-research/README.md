# VWPO Research Lab — The Lion
An isolated Windows-first **paper research** application. It never submits orders to any brokerage. Two independent virtual $500 accounts compare Profit-Only Carryover against Strict Intraday using the same forward-market data and cost model. Carryover may hold a losing asset indefinitely; no guarantee of recovery or profit.

## Start
1. Install Node 22+ (npm included). Double-click `START-VWPO.bat`. On first launch it installs the locked dependencies, builds the React TypeScript dashboard and creates a local .env.
2. Open http://127.0.0.1:8796/ (the launcher opens it automatically after a verified health response).
3. For the existing Lion research experiment, keep Lion running and set `VWPO_DATA_SOURCE=lion` in the **lab's** .env. The only required market feed is its existing GET /api/monitor. Optional read-only GET /api/lab and /api/research-intelligence provide a separately labeled benchmark and dated source evidence. This service never starts, stops, restarts, authenticates to, or modifies Lion. No Alpaca credentials are needed in this mode.
4. To use independently of Lion, set `VWPO_DATA_SOURCE=alpaca` and add **paper** market-data/account credentials to the lab's .env (never live keys). The endpoint is fixed to paper-api.alpaca.markets and data.alpaca.markets. All broker requests are GET; paper account verification is live only when keys are supplied. IEX is default and is not consolidated SIP. In this release fills are local simulated, not Alpaca-confirmed. No brokerage order API exists.
5. START-RESEARCH-SIDECAR.bat only starts the already-built lab at below-normal priority, without opening the dashboard, installing dependencies, or affecting Lion. Its state is separate under the lab's data directory.

## Controls
Dashboard: overview, strategy scanner, chart range and VWAP overlays, positions, comparison, trade journal, report export, pause/resume. Pause halts simulated trading but continues marking from fresh data. It does not liquidate. Restart persists both portfolios. Never delete data/state.json or copy live trading data into this directory. If stale lock cannot be verified, stop and investigate instead of deleting a live lock.

Defaults: each portfolio uses $500 paper capital, maximum one position, two entries/day, $125 maximum per position, $1 modeled net target, 5 bps simulated slippage on each side, $0.01 modeled per fill. Change the lab-only .env using VWPO_MAX_POSITION (never above $500), VWPO_TARGET_NET, VWPO_TRAILING=1 (optional). Default strategy is long-only. No margin, short, options, crypto, OTC, deposits or transfers.

The calendar is bounded to 2026–2027 and fails closed outside that range. Positions are never auto-marked from stale quotes as if they were current. In Lion mode the last trade price and relative spread are used as a **modeled** bid/ask, not actual executable quotes. For Alpaca mode fresh quote bid/ask are observed; actual paper order confirmation is not implemented. Both modes label all fills local simulation.

## Development
```
npm ci
npm test
npm run build
npm start
```
Use `npm run replay -- path/to/snapshots.json` for ordered historical snapshots (time, rows, quotes, OHLCV); do not supply future bars. Results use the same simulated fill and cash ledger. There is no bundled real historical dataset. Read BACKTEST-REPORT.md for the scope.

## Research boundaries
Lion's existing live engine, Smart Profit, vault, data directory and order routes are not part of this project. Optional Ollama commentary is disabled by default (VWPO_OLLAMA=1 only if explicitly desired); it is descriptive, limited to twice per hour, never connected to brokerage decisions. Source evidence from Lion is passive and separately timestamped. The standalone project does not yet have direct SEC/news ingestion or broker-confirmed paper execution. It is a research release, not a production brokerage bot.
