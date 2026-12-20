# Lion Market Awareness
Automatic headline collection uses public RSS feeds (Yahoo Finance ticker feeds, Federal Reserve releases and Investing.com stock-market, economic-indicator and company news), every five minutes during the regular session. Local qwen3.5:9b gives a research-only interpretation, with automatic qwen3:8b and qwen3:4b fallbacks. The optional manual Python reader remains unchanged. Headlines must have timestamps within 48 hours. Failed feeds are disclosed; missing data is not bullish. No brokerage credentials, orders, or changes to Fresh Start execution. The last 288 snapshots are stored in data/market-awareness.json and included in analysis exports. News may lag markets, and AI interpretations may be wrong.

## Investing.com personal research
The supplemental sources are three public RSS feeds listed in the [Investing.com RSS catalog](https://www.investing.com/webmaster-tools/rss): stock market, economic indicators and company news. Lion retrieves only RSS headline titles, links and publication timestamps; it does not scrape articles, use a paid API, or retrieve InvestingPro data. At most 12 Investing.com headlines are included in each merged research snapshot. Existing Yahoo and Fed sources remain active. If any feed is blocked or unavailable, it is reported unavailable and the other feeds continue; no bypass is attempted.

This integration is intended only for local, personal, non-commercial research. The [provider's published terms](https://cdn.investing.com/about-us/terms_and_conditions.pdf) restrict commercial use; obtain written permission before using the feeds in a business or investor-funded service (tools@investing.com). Keep news snapshots and analysis ZIPs private; they may contain third-party headlines/AI summaries. Disable future Investing.com requests by setting the PowerShell environment variable `$env:LION_INVESTING_NEWS = '0'` before launching Lion; this also hides previously cached Investing.com headlines from the dashboard. Previously created files and exported archives remain on disk. No live order rules, quote source, or model selection have changed. RSS availability must be confirmed on the local PC.

Optional deeper article research uses the open-source MIT ScrapeGraphAI Python library, isolated from Node and the trading loop. Only use pages you are permitted to access; no bypass of paywalls or access controls. Install once in PowerShell:
```powershell
py -m venv .lion-news-venv
.\.lion-news-venv\Scripts\python.exe -m pip install scrapegraphai
.\.lion-news-venv\Scripts\python.exe -m playwright install chromium
```
Then run ` .\.lion-news-venv\Scripts\python.exe news-article.py "https://finance.yahoo.com/..." ` with a real public article URL. The article reader is manual, its extraction is unverified, and its output is not automatically imported or used by the trading engine. No paid API key required. Do not run concurrently with GPU-heavy tasks if local performance suffers.
