# Alpaca Wave Lab (paper only)

The Lion local dashboard has a new independent workspace at http://127.0.0.1:8790/alpaca-wave. Its visual design uses the dark emerald palette and terminal layout of the owner's the-lion-ai-trading React reference. It is a native HTML/ES module page in the existing local Node server, not a migration of the main dashboard.

## Run beside operational Lion

In a separate checkout (for example Lion-Alpaca-Test), run `npm run start:alpaca` and open http://127.0.0.1:8792/alpaca-wave. This standalone launcher imports only the Alpaca paper engine and serves only its page and API. It does not start Robinhood or the original research engines. Do not launch the integrated port 8790 server and standalone port 8792 server with the same Alpaca paper account simultaneously.

## Configure

Create a dedicated **paper** account at https://app.alpaca.markets/ and obtain the paper API key and secret. Use a fresh account without other positions or orders. Do not paste keys into GitHub, the web UI, or a chat. Set environment variables for the local Lion process (PowerShell example with placeholders):

```powershell
$env:LION_ALPACA_PAPER_KEY = "YOUR_PAPER_KEY"
$env:LION_ALPACA_PAPER_SECRET = "YOUR_PAPER_SECRET"
$env:LION_ALPACA_MAX_POSITION = "600"
```

Prefer secure local environment configuration for real values. Start the standalone paper lab with `npm run start:alpaca` from the same environment. No extra npm packages are needed for this page. The strategy is paused on startup. Open Wave Lab, verify paper account and market data, then explicitly start the paper strategy. Pause disables new strategy actions, including automatic exits; already submitted orders remain at Alpaca and must be managed in the paper account. The legacy operator-only Alpaca MCP worker is unchanged; this isolated module uses Alpaca REST directly. The only trading host hardcoded here is paper-api.alpaca.markets; data comes from data.alpaca.markets. Robinhood credentials, positions, configuration and orders are not used by this module.

## Strategy experiment (not a reproduction of a proprietary system)

- Nine-symbol long-only universe matching Lion's reference watchlist.
- Regular session, completed 5-minute IEX bars, session-anchored VWAP using each bar's reported VWAP and volume; weighted standard deviation across bar means (an approximation, not trade-level dispersion).
- First-hour high/low, three experimental signal families: discovery retest, VWAP bounce and return to value. A volume-profile fade is not implemented; OHLCV does not establish the full profile.
- Whole-share day limit orders, one owned position, no shorts, no margin, maximum position $600 by default (configurable up to $1000), planned entry risk cap $5, illustrative 2:1 reward/risk. These are test defaults, not a performance claim. A limit exit is attempted on a completed-bar stop/target signal: it is NOT a broker-native stop, may not fill, and actual loss can exceed planned risk. No forced end-of-day liquidation.
- Broker account metrics, positions, orders and fills are read directly from Alpaca. Net change is against equity at first successful connection; use a dedicated paper account to keep the comparison meaningful.
- Persisted paper order intent precedes submission. An unknown acknowledgment blocks new orders until queried by exact client ID. Unrelated positions or open orders block new strategy actions. Paper journal: data/alpaca-wave-paper.json. No automatic retry after unknown order. Inspect account and journal before any manual recovery.
- Credentials never appear in browser data or in the journal. Missing keys, incomplete bars, unexpected responses and network errors block new orders. Free IEX data is not consolidated SIP volume; paper fills are not a guarantee of real fills.
- The initial implementation has not been connected to an actual Alpaca account. Mock tests verify basic behavior. No performance backtest or proof of profitability is provided. The strategy does not change any live Lion rules.

## Checks

`node --test alpaca-wave.test.mjs` and `npm test` (existing suite).
