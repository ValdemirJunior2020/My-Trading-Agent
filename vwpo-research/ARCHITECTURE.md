# Architecture
- market-data.mjs: allowlisted equities, bounded GET requests to existing local monitor or fixed Alpaca paper/data hosts, no execution credentials passed to UI, validates timestamps, spread and completed OHLCV.
- calendar.mjs: ET regular session, holidays and early closes, fails closed outside 2026–2027.
- strategies.mjs: deterministic technical features and independently identified strategy signals. No LLM-generated order actions.
- engine.mjs: independent $500 simulation ledgers, conservative fill model, modeled settlement, single long position, distinct carryover/intraday exit policies, persisted independent events and results.
- server.mjs: loopback only, origin guard on pause/resume, one local PID lock, atomic state replacement, fixed routes without order handlers, automatic 60-second scan, optional passive Lion research report and AI commentary.
- src/: React/TypeScript dashboard. All financial values provided by engine; no invented candles.
- replay.mjs: same engine for historical snapshots, runs each strategy separately; no live strategy activation.
- START-VWPO.bat: first-build/install + one-click start. START-RESEARCH-SIDECAR.bat launches prebuilt research only below normal priority.
- Lion integration: new button and detached launcher only, on an unmerged research branch. No edits to live logic or original journals. If production frontend files are updated later, refresh UI; its actual server/watchdog need not restart. Build/install in independent directory first.
