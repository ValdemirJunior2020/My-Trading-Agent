# Lion Quant Research Lab

Separate, opt-in Python research engines. None is part of live signal selection,
order review, the Robinhood gateway, paper Fresh Start, or the Profit Vault.
They do not learn a live strategy automatically, modify holdings, or authorize
trades. The current launcher and overnight sell-only policy are unchanged.

## Install once (Windows, Python 3.12 x64)

Stop the existing Lion supervisor with Ctrl+C before updating it, then:

```powershell
git pull --ff-only origin main
npm test
py -3.12 --version
npm run research:setup
npm run research:test
```

Setup installs the three pinned upstream packages into three isolated local
virtual environments under `.venv-research/`. These can be large, particularly
Qlib. Installing one at a time is supported:
`npm run research:setup -- qlib` (or `nautilus` or `alpaca`).
Python 3.12 x64 must already be installed. The setup does not install Python,
download market datasets, ask for broker credentials, or modify the launcher.
Missing optional engines are reported as SETUP_REQUIRED, not fabricated results.

Start the usual single launcher using your already-chosen sell-only policy:
` .\THE-LION-START.bat --overnight-sell-only ` (omit the flag if not desired).
The Quant Lab panel appears next to the overnight archive. The Qlib and Nautilus
jobs check the archive at most once every 30 minutes outside regular market
hours, except during the 30 minutes before open. They process sequentially in
isolated subprocesses with a timeout and single-thread math limits. Unchanged
successful datasets are skipped. Research can run without any broker credentials
once the archive exists. No package installation occurs at launch.

## What the results mean

* **Qlib 0.9.7**: fixed ridge regression on four dimensionless breakout features
  derived from completed historical candles. The label is a 60-minute gross
  price return, not net profit. Chronological whole-night split (roughly 80/20),
  minimum 10 training and 3 holdout nights, 50 training and 20 holdout examples.
  Reports mean absolute error vs. training-set mean and direction accuracy.
  No automatic tuning, predictions to live agents, or model promotion. Historical
  backfills are retrospective and not guaranteed point-in-time observations.
* **NautilusTrader 1.231.0**: actual matching engine with isolated CASH accounts
  per scenario. A one-share simulated market buy at the first archived observed
  quote within five minutes of a breakout and a simulated sell at the first
  observed quote within five minutes after the signal's 60-minute mark. The
  engine uses bid/ask, adverse tick rounding, assumed one-share depth and an
  illustrative 5 bps fee per side. It processes the most recent 120 eligible
  scenarios. No reconstructed quotes, real queue depth, latency, or fill
  guarantees. Each replay is independent, not a portfolio backtest; this is
  NOT the live trailing-exit strategy. Fixed-duration exits may lose money in
  simulation. Insufficient quote pairs stay explicitly unavailable.
* Both require finished, complete symbol-nights with no conflicts, no zero-volume
  candles, and an explicit non-interpolated flag. The collection archive still
  stores and reports partial data and unknown flags. Such data is not silently
  promoted into this experiment.

## Optional Alpaca 2.4.1 paper broker

Use a separate Alpaca **paper** account, not the existing Robinhood account.
Alpaca paper API credentials must have a paper-key prefix (PK). Enter them in
a local PowerShell session only; do not share them, commit them, or put them in
a ZIP. Do not use live Alpaca credentials. Run the following (the secret prompt
is masked; variables last only in this shell):

```powershell
$env:LION_ALPACA_PAPER_KEY = Read-Host "Alpaca PAPER key"
$secret = Read-Host "Alpaca PAPER secret" -AsSecureString
$env:LION_ALPACA_PAPER_SECRET = [System.Net.NetworkCredential]::new("", $secret).Password
npm run research:alpaca
Remove-Item Env:LION_ALPACA_PAPER_KEY, Env:LION_ALPACA_PAPER_SECRET
Remove-Variable secret
```

The default command reads account status, open paper orders and positions via
the official Alpaca MCP server in-process. Only sanitized counts and status are
stored. The separate optional operator command below places a **simulated** one
share day limit order. It is never called automatically or by the web UI.
Use an explicitly chosen ticker from the focus list, price (up to $300), and a
unique client ID; this is syntax, not a recommendation or a signal.

```text
npm run research:alpaca -- --paper-order buy|sell TICKER LIMIT lion-paper-UNIQUE --confirm-paper-only
```

This command refuses unknown/blocked accounts, any existing open paper orders,
duplicate holdings for buys, unavailable long shares for sells, and insufficient
paper cash. It forces the official paper URL and filters out inherited live
credentials and endpoint overrides. Never retry an ambiguous acknowledgment:
inspect the paper broker history using the same client ID. Acknowledged does
not mean filled. No real broker API is used.

## Data and reports

* Existing archive: `data/overnight-research/YYYY-MM-DD.json` (unchanged)
* Model/replay summary: `data/quant-research.json`
* Last operator paper check: `data/quant-alpaca-status.json`
* Dashboard button **Save Quant Lab report** exports sanitized results together.
* Existing overnight archive ZIP remains separate and unchanged.

`npm test` runs dependency-free JS regression tests including isolation and
dataset gating. `npm run research:test` runs the real installed engines on
synthetic fixtures plus the real Alpaca MCP contract on a mocked HTTP paper
endpoint. It does not contact a brokerage or use actual account information.
Windows setup and real paper credentials must still be verified on the user's PC.

Upstreams: https://github.com/microsoft/qlib,
https://github.com/nautechsystems/nautilus_trader,
https://github.com/alpacahq/alpaca-mcp-server.
