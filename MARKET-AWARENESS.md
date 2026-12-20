# Lion Market Awareness
Automatic headline collection uses public RSS feeds (Yahoo Finance ticker feeds and Federal Reserve releases), every five minutes during the regular session. Local qwen3.5:9b gives a research-only interpretation, with automatic qwen3:8b and qwen3:4b fallbacks. The optional manual Python reader remains unchanged. Headlines must have timestamps within 48 hours. Failed feeds are disclosed; missing data is not bullish. No brokerage credentials, orders, or changes to Fresh Start execution. The last 288 snapshots are stored in data/market-awareness.json and included in analysis exports. News may lag markets, and AI interpretations may be wrong.

Optional deeper article research uses the open-source MIT ScrapeGraphAI Python library, isolated from Node and the trading loop. Only use pages you are permitted to access; no bypass of paywalls or access controls. Install once in PowerShell:
```powershell
py -m venv .lion-news-venv
.\.lion-news-venv\Scripts\python.exe -m pip install scrapegraphai
.\.lion-news-venv\Scripts\python.exe -m playwright install chromium
```
Then run ` .\.lion-news-venv\Scripts\python.exe news-article.py "https://finance.yahoo.com/..." ` with a real public article URL. The article reader is manual, its extraction is unverified, and its output is not automatically imported or used by the trading engine. No paid API key required. Do not run concurrently with GPU-heavy tasks if local performance suffers.
