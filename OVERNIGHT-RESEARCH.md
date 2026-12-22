# Overnight Research Archive (SHADOW ONLY)

This is independent of the original Paper Trading bot, Shadow Companion,
Research Intelligence agents, real-money order path and 30-day buy gate.
It never enables extended-hours or overnight trading. It is not an
automatic model retrainer, live strategy switch or trade signal.

## Collection

The existing Lion server uses its already-authenticated, allowlisted
Robinhood public market-data callbacks (only equity historical candles and
quotes) to collect the nine permanent focus symbols. No second broker
login, account/portfolio data, review, order, cancel or transfer is used.

- A night is identified by its **ending date in New York**, 8 PM to 7 AM ET
  (132 five-minute slots). Midnight does not split the night.
- Only conservative, calendar-verified overnight windows from the existing
  Lion session calendar are included. Weekends, holidays, early-close and
  uncertain adjacent nights are excluded. DST is handled in ET.
- During overnight/non-regular time, prioritize the current night about
  every five minutes, with bounded historical backfill for the preceding
  30 eligible nights (latest first, at most one history request per two
  minutes). Incomplete nights retry after six hours. No history requests
  from this collector during regular market hours or the last two minutes
  before open. Broker retention, unsupported symbols and missing bars
  may leave nights incomplete.
- Sample fresh, timestamped trade/bid/ask during the actual overnight
  window, separately from historical candles. A quote must be no more
  than 90 seconds old and within the same night. No quote is invented
  for a historical candle. The actual sample cadence may be slower if
  the broker is unavailable.
- Validate provider bounds/interval, symbol, session, grid alignment,
  completed time, OHLCV consistency and interpolation flag. Exclude
  explicitly interpolated bars, flag missing interpolation metadata,
  and record zero-volume bars without treating them as proof of liquidity.
- Identical candles are deduplicated; different observations for the same
  timestamp permanently flag that slot as conflicted. Preserve the first
  observed candle and its observation time. Conflicted slots do not count
  as verified coverage. Never fill gaps. Corrupt archive files are
  preserved and disable the collector until investigated.
- Nightly files are atomically replaced in
  `data/overnight-research/YYYY-MM-DD.json`, retaining prior verified
  observations and quote samples. Older files remain on disk; the report
  and ZIP cover the latest 30 finished eligible nights plus the current one.

Leave the Lion running and the computer awake if prospective quote
collection is desired. The unified THE-LION-START.bat watchdog permits process recovery overnight
without enabling real overnight orders. Recovery still respects intentional
STOP, startup circuit breakers and valid broker authentication. On a later
connection, historical candles may be backfilled if available; missed
bid/ask observations cannot be reconstructed. Set
`LION_OVERNIGHT_RESEARCH=0` before starting Lion to disable collection.

## Training evidence

Each symbol has a coverage count, missing slots, zero-volume,
conflicts, quote coverage, median sampled spread, and completed-night
count. Thirty complete nights per symbol is a collection goal, **not**
permission to trade. Historical replay is separate from prospective
quotes.

The exported examples are a fixed, exploratory completed-bar breakout
study (previous 20-bar high, relative volume >=1.5, EMA9 > EMA21;
22 contiguous input bars). No real trades or order authorizations.
Features use only completed bars at the signal time. Labels use a
separate contiguous 60-minute path: next open as a hypothetical entry,
30/60-minute return, adverse/favorable excursion, gross whole-share marks
at a hypothetical $300 cap, and first later closing price recovery after
an earlier low. No executable bid/ask fill, slippage, fees, settlement
or net-profit assumptions. Missing future bars exclude the example.
Only completely covered finished nights contribute examples.
An 80/20 chronological split by complete night date reports development
and holdout stats; this is not out-of-sample validation of a deployed model.

## Review and export

Dashboard: **Overnight training archive**, beneath Research Intelligence.
Download Overnight Research ZIP includes summary, example labels and
nightly market-data files (no account IDs, credentials or order records).

PowerShell read-only status (no order is submitted):
```powershell
(Invoke-RestMethod http://127.0.0.1:8790/api/overnight-research).symbols |
  Select-Object ticker,completeNights,verifiedBars,expectedBars,quoteSamples,examples
```

For local testing without connecting a broker, start `node server.mjs`.
Status is NO_BROKER_MARKET_DATA and no collection occurs. The unit
tests exercise the observed Robinhood response contract, calendar,
persistence, rate limiting, gaps, conflicts, quote freshness, training
labels and export. Real historical retention/overnight quote delivery
can only be confirmed on the authenticated machine.
