# Lion shadow research

The integrated version starts a separate worker five seconds after the HTTP listener becomes available. The dashboard and both analysis archives read its latest snapshot. A missing worker, monitor, SEC contact or price history is reported explicitly. No research output is passed to the decision engine. Set LION_SHADOW=0 before launching Lion to disable the worker. There are no new packages.

## Keeping a running session intact

Use the standalone LION-SHADOW.bat in a separate extracted companion folder, or run it from a separate checkout with Node 20 or later. Leave the existing Lion server on 127.0.0.1:8790 alone. The companion reads GET /api/monitor during regular hours. Leave its console open. Ctrl+C in that console ends only the companion. There is no need to run it alongside an integrated worker.

The standalone companion updates data/lion-shadow-analysis-YYYY-MM-DD.zip every 30 seconds. Send the dated ZIP with a normal analysis export. The old server cannot add data on its own. With the integrated version, both paper and live analysis ZIPs contain shadow-research.json automatically. The study is shared, so count it only once. It contains no orders, account data, SEC contact, raw headlines, AI text or raw candles. Times ending in At, asOf, at and lastScan use Unix milliseconds. Signals are keyed by date, ticker, strategy and signalAt. The current ET session resets on the next date. A local OHLCV checkpoint supports same-day restarts.

## Sources

- SEC data is optional. Provide a real name and email in the companion prompt or set LION_SEC_USER_AGENT in the process environment before startup. It is sent in the User-Agent only to data.sec.gov. Leaving this blank disables both SEC features. Do not enter passwords or tokens.
- The SEC features cover the eight operating companies. VOO is an ETF. Latest 8-K, 10-Q and 10-K filings including amendments are linked to EDGAR. Item 2.02 flags earnings releases. Periods from companyfacts are US GAAP, as reported, with 80–100 day quarters and 350–380 day years kept separate. Missing Q4 standalone data is not inferred from annual EPS. Check the period end. Growth is absent for missing or nonpositive prior values. Filing refresh is 15 minutes, facts four hours. Source requests are sequential, spaced by at least 2.5 seconds, with timeouts and a 15-minute retry on failure.
- Yahoo Finance historical 5-minute charts are unofficial and may be delayed or unavailable. Only prior complete regular sessions from the 60-day request are used. At least 20 are required for simulation. History and SEC jobs alternate by ticker. Failed histories get an alternate Yahoo host after two minutes before the longer retry. No account or credential is sent to Yahoo.
- References: https://www.sec.gov/search-filings/edgar-application-programming-interfaces and https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data

## Reading shadow-research.json

The opening range covers 09:30 through 09:45 ET. Its first possible signal is the completed 09:45–09:50 candle closing above the range high. A wick alone does not count. The comparison is the first breakout flag observed in Lion's existing monitor, before account checks. It is not a trade or an executed Fresh Start result. Signals may coincide. A late start can reconstruct the opening range only while those candles remain available. Gaps, a stale monitor or missing first bars limit coverage. After the close the last available observation can be earlier than 16:00. Check asOf and feed.

For each signal, the Time Machine starts at the signal close as an opening price proxy and draws 10,000 seeded price paths using same-time historical five-minute returns through the session close. There is also an opening-range replay on intact prior days. Observed replays use the next candle open and update at completed candle closes. The fixed $300 fractional position, estimated 5 basis points of friction on each side and $1 peak / 30% giveback / $0.90 minimum exit are research assumptions. They do not change live policy. Simulations are independent, omit intrabar moves, actual spreads, partial fills, overnight risk and portfolio limits, and do not estimate a guaranteed return. A simulated exit, an open negative mark and an open nonnegative mark are mutually exclusive. Activation can overlap these outcomes. Open P/L remains unrealized. Look at the average marked result, adverse outcomes and actual observations together.

Original Node implementation. Research concepts informed by https://github.com/Jakeschincariol/day-trader-skill. No third-party Python code or broker integration is required.
