# THE LION v0.2
Node 22+. Run npm install, npm test, npm start. Dashboard http://127.0.0.1:8790.
Manual paper practice with $100 virtual cash, whole shares, one position, two closed/opened trades per ET day, $5 daily planned loss and $2.50 per trade. The data/paper.json file stores journal, simulated positions, outcomes, rejected requests, lessons and stop/resume events. It is ignored by Git. Do not delete it. Manual prices are not live or verified. No automatic fills, settlement simulation, verified exchange calendar, data scanner, or strategy engine yet. Daily report shows realized results and position, not live unrealized P&L. Do not treat manual practice as a verified trade proposal.
Robinhood: npm run robinhood:connect starts an experimental official MCP OAuth discovery probe on loopback port 8791. Review requested permissions before approving. Do not fund the dedicated MCP account. If broader account permissions are unacceptable, cancel. Tokens are held in memory and discarded at exit. The probe only lists approved market-data tool schemas; it does not call account/order tools or connect the dashboard to live data. Authentication, schema, freshness, and feed coverage require verification with your account. No real execution code. Official reference: https://robinhood.com/us/en/support/articles/trading-with-your-agent/

## v0.3 monitor foundation
Start and stop the local monitor, edit symbols and interval, emergency stop also blocks paper entries. Existing paper journal is preserved. Research indicator module validates normalized snapshots, excludes incomplete bars and computes EMA, RSI, supplied-bar VWAP (not necessarily full-session VWAP), spread and relative bar volume (not historical same-time RVOL). No actual Robinhood adapter is wired: monitor explicitly reports insufficient data until authenticated schemas, quote timestamps, session calendar and candle normalization are verified. Ollama qwen3:8b explanation function is implemented but not called without a verified provider. No external news endpoint is assumed: Robinhood documents equity news as built-in only. No auto fills, live chart rendering, alerts, full scanner, holiday feed or configurable paper risk settings yet. Run npm test. No deployment. Existing Node/browser architecture retained to avoid breaking v0.2.

## v0.4 chart interface
Completed five-minute candlesticks, volume, support/resistance and supplied-bar VWAP; paper position entry, target and stop markers; keyboard and hover OHLCV details. No fabricated chart; unavailable until verified Robinhood adapter supplies data. Decision card rendering repaired. No live orders. Existing data directory retained.

## v0.5 opportunity research
Leaderboard ranking uses heuristic scores, not probabilities: momentum = clamp(50 + 1000*(EMA9/EMA21-1) + 2000*(close/VWAP-1) + 10*(relative bar volume-1)); risk = clamp(10000*spread + 2*max(RSI-70,0) + 15 if sideways); rank = clamp(momentum - .5*risk + candidate bonus - sideways/avoid penalties). Consolidation default 20 min, configurable 15–60 in 5-minute increments: range <=0.6%, drift <=0.25%, mean volume <=85% of preceding equal window. These are unvalidated research heuristics. Stale data is rejected first. Existing candidates remain in the configured watchlist. Next evaluation level is resistance, not an entry trigger. Candidate gate requires independent verified target, market trend, asset and account state; current monitor deliberately supplies no account state or verified provider, so no BUY candidates are emitted. No automatic symbol discovery or real-time alert triggering until a verified Robinhood adapter exists. Risk settings remain existing fixed caps. No real orders.

## v0.6 daily control foundation
Daily paper session settings, allocation preview, start/pause/stop/emergency, server-side allocation and loss checks, session reports, allowed/excluded symbols. Legacy fixed $100/$5/two trades/one position caps remain hard ceilings. Automatic mode is explicitly BLOCKED; spread/time/exit settings are stored for future verified market engine, not enforced for manual hypothetical fills. No historical replay, partial fill model, settlement engine, or live execution yet. Report drawdown uses closed trade equity only, not marked-to-market. Existing journal stays intact. Run npm test locally.

## Robinhood verification v0.6.1
OAuth transport restart fixed; callback timeout 30 minutes. Run npm run robinhood:sample to authorize and retrieve market-only PINS/SPY quotes, PINS candles and price book. Inspect response timestamps and data schema before writing the live adapter. Credentials stay in memory, not in files. No account/order tools. This is a one-time diagnostic, not continuous monitoring.

## v0.7 live market research adapter
Run npm run start:robinhood, authorize in browser, then open dashboard and Start monitoring. Market-only quote and historical requests use observed MCP schemas; no account or order requests. Credentials in process memory; authorize again after restart. Quote and bid/ask timestamps must be within 90 seconds. This is timestamp-based freshness, not a guarantee of exchange feed latency. Calendar covers Nov 24–Dec 31 2026 only; unknown dates fail closed. Individual missing symbols show insufficient data. Early session may lack 22 completed bars. Automatic paper execution remains blocked, no verified trade targets or account state supplied to scanner. No live orders. Reconnection after token/session failure may require restart. Tests require local execution.

## Windows automatic startup
THE-LION-START.bat is the single Windows launcher: it requests regular-hours LIVE_AUTO and continuous read-only research, including Shadow and overnight collection. A normal double-click now uses the same mode as `--overnight-sell-only`: regular-hours buys and sells, plus only profitable full whole-share limit exits in verified nonregular sessions, subject to existing safety gates. Purchases are blocked outside regular hours. Use `--regular-only` to disable nonregular orders for a manual launch. The existing sign-in task is unchanged; use `--install-autostart --overnight-sell-only` to register that mode explicitly. For supervised/paper mode use THE-LION-START.bat --paper; use THE-LION-START.bat --install-autostart to register current-user sign-in startup. See WATCHDOG.md for recovery, authorization and sleep limitations. No automatic Git pulls.

## v0.8.1 Windows credential persistence
OAuth client registration and tokens are encrypted with Windows DPAPI CurrentUser under %LOCALAPPDATA%\NexusTradingLion\robinhood.dpapi, outside the repository. SDK attempts token reuse/refresh; Robinhood may require consent again. One initial authorization per Windows user/computer. No automated consent clicks. To clear the saved local session, stop the server and run npm run robinhood:forget; revoke server-side access separately in Robinhood settings. Windows runtime validation required. Market-only allowlist unchanged.

## v0.8.3 automatic research scanner
Authenticated Robinhood startup automatically starts market monitoring after the local server binds successfully. Closed sessions remain suspended and are rechecked on the configured interval. Stop monitoring remains effective for the running instance; restarting re-enables research by default. To start without automatic monitoring use npm run start:robinhood -- --manual-monitor. No automatic paper session or brokerage orders are started.

## LION GUARD v0.10.0
Historical replay only: gross loss cap, 30 minute cooldown, two consecutive loss lock, 5% realized drawdown, prior-bar volatility friction, high-volatility entry filter and chronological five-date training/two-date testing folds. Each symbol-day has independent capital; no portfolio-wide drawdown or actual historical spreads. Earnings calendar is not connected. Continuous automated paper execution remains blocked. Run local tests before use.

## v0.11 experimental automatic paper cycle
Save Automatic paper settings to arm a local simulator; manual settings do not arm it. Uses fresh Robinhood quotes, modeled breakout targets and simulated fills only. No brokerage orders. Stop requests attempt a virtual exit at a fresh regular-session quote; if unavailable the position remains unresolved. Optional after-hours historical batch. Earnings events are not verified. Calendar limited to remaining 2026. Requires local testing; not production ready.

## v0.12 expanded automatic paper research
Rotating curated pool of 101 symbols, 12 per automatic scan, explicit allowlist overrides expansion. Fractional virtual fills rounded down to six decimals, minimum $1 notional. Historical replay remains whole-share; restored journal uses latest 400 records deduplicated by symbol/date. Some tickers may be stale or unavailable; only verified snapshots qualify. No live orders or new market tools.

## Local AI research upgrade
Active market commentary, RSS interpretation, closed paper-trade review and daily validation now prefer `qwen3.5:9b`, with `qwen3:8b` and `qwen3:4b` as automatic fallbacks. Install with `ollama pull qwen3.5:9b`. No model selector or cloud API is needed. Research requests stay serialized, use non-thinking mode, bounded context/output and per-model timeouts. Invalid responses fall back; service overload follows existing retry behavior. The model that answered is recorded in research output. The inactive Council experiment and manual article reader are unchanged. No change to orders, trading rules, portfolio files, vault, or broker safety gates.

### Optional Quant Research Lab

Qlib, NautilusTrader and Alpaca MCP are isolated from live execution. See [QUANT-RESEARCH.md](QUANT-RESEARCH.md) for installation, paper-only boundaries, and report interpretation.

### Research Intelligence V2 (seven supplementary evidence categories)

Research-only, independent of real orders and existing trading rules. Uses the
existing local Alpaca OpenBB or TradingAgents Python environment if detected at
the standard Downloads path. Alternatively set `LION_RESEARCH_PYTHON` to an
absolute Python executable path with yfinance already installed. No API key,
subscription or additional package installation is required if that environment
has yfinance. Yahoo Finance via yfinance is an unofficial personal-use source:
availability, timestamps, provider coverage and terms apply. See
https://github.com/ranaroussi/yfinance. It is not Robinhood's proprietary analytics.

Each research round separately reports earnings calendar estimates,
ticker-associated headlines, financial fundamentals, dated short-interest
snapshots, reported insider transactions, current-month analyst counts and
dated institutional ownership. Institutional holdings are not real-time flows;
earnings dates are estimates; company news is headline-only; non-current or
missing data remains unavailable. SEC EDGAR remains an optional separate
source (contact required). The existing model queue and research-only evidence
boundaries are preserved. One bounded subprocess per symbol, one-hour cache and
rate-limit backoff; no broker credentials passed to that process.

After your normal Lion shutdown, fetch from the existing staging repo and
run UPDATE-LION-RESEARCH-V2.ps1. It tests only these modules, backs up the
existing research files and refuses to stop a running Lion. It does not update
the launcher, trading engine, credentials, portfolio, or Alpaca. Start normally
after successful installation. Select a research symbol and Run research to
verify actual provider coverage. Python tests are fixtures; they do not prove
Yahoo access on your Windows computer.
