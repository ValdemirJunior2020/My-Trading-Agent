# Backtest status
No real historical snapshot dataset was provided. No real backtest metrics, historical profit, win rates, trading guarantees or confidence intervals are claimed.

The replay CLI replays ordered historical quote/candle snapshots through the same state machine, runs each strategy separately (plus combined), excludes incomplete/future candles, accounts for simulated costs and settlement, and outputs all modeled trades including loss exits and open positions. Quote evidence must be available at each timestamp; historical results outside the verified calendar are blocked.

Before conclusions: validate dataset coverage and corporate actions, different market regimes, out-of-sample and walk-forward splits, benchmark equal starting capital, avoid selecting winners on the same data, quantify uncertainty, and run many trading weeks. One week is not enough to draw robust profitability conclusions.
