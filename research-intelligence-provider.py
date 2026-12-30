"""Local personal-use Yahoo Finance research via existing yfinance. No broker access."""
import datetime as dt
import json
import math
import re
import sys

CATEGORIES = ('earnings', 'news', 'fundamentals', 'shortInterest', 'insiders', 'analysts', 'institutions')
UTC = dt.timezone.utc

def num(value):
    if isinstance(value, bool):
        return None
    try:
        n = float(value)
        return n if math.isfinite(n) else None
    except (TypeError, ValueError, OverflowError):
        return None

def clean(value, limit=180):
    return value.strip()[:limit] if isinstance(value, str) else ''

def day(value):
    try:
        if isinstance(value, (float, int)):
            return dt.datetime.fromtimestamp(value, UTC).date().isoformat()
        return dt.date.fromisoformat(str(value)[:10]).isoformat()
    except (ValueError, TypeError, OverflowError, OSError):
        return None

def rows(frame):
    return frame.head(5).to_dict('records') if hasattr(frame, 'head') else []

def fields(data, names):
    return {k: n for k in names if (n := num(data.get(k))) is not None}

def collect(ticker, symbol, now):
    today = now.date().isoformat()
    result = {k: {'status': 'UNAVAILABLE'} for k in CATEGORIES}
    rate_limited = False

    def attempt(fn):
        nonlocal rate_limited
        if rate_limited:
            return None
        try:
            return fn()
        except Exception as exc:
            if 'ratelimit' in type(exc).__name__.lower() or '429' in str(exc):
                rate_limited = True
            return None

    def put(key, data, note):
        if data:
            result[key] = {'status': 'RECEIVED', 'data': data, 'note': note}

    info = attempt(ticker.get_info) or {}
    if not isinstance(info, dict) or str(info.get('symbol', '')).upper() != symbol:
        info = {}
    quarter = day(info.get('mostRecentQuarter'))
    fund = fields(info, ('marketCap', 'totalRevenue', 'netIncomeToCommon', 'totalCash', 'totalDebt', 'trailingEps', 'trailingPE', 'profitMargins'))
    if fund:
        put('fundamentals', {'currency': clean(info.get('financialCurrency'), 8), 'latestQuarter': quarter, **fund}, 'Provider-reported mixed snapshot/trailing-period metrics, not an audited statement.')
    reported = day(info.get('dateShortInterest'))
    if reported and reported <= today:
        short = fields(info, ('sharesShort', 'shortPercentOfFloat', 'shortRatio', 'sharesShortPriorMonth'))
        if short:
            put('shortInterest', {'reportDate': reported, **short}, 'Reported position snapshot, delayed; shortPercentOfFloat is a fraction, not daily short volume.')
    calendar = attempt(lambda: ticker.calendar) or {}
    if isinstance(calendar, dict):
        raw = calendar.get('Earnings Date', [])
        if not isinstance(raw, (list, tuple)):
            raw = [raw]
        dates = sorted(set(d for v in raw if (d := day(v)) and today <= d <= (now.date()+dt.timedelta(days=365)).isoformat()))
        if dates:
            estimates = fields(calendar, ('Earnings Average', 'Earnings Low', 'Earnings High'))
            put('earnings', {'estimatedDates': dates[:2], **estimates}, 'Provider calendar estimate; date and EPS may change. Verify company investor relations.')
    news = attempt(lambda: ticker.get_news(count=5)) or []
    headlines = []
    for item in news[:5] if isinstance(news, list) else []:
        if not isinstance(item, dict):
            continue
        c = item.get('content', item)
        if not isinstance(c, dict):
            continue
        title = clean(c.get('title'), 220)
        published = c.get('pubDate') or c.get('providerPublishTime')
        try:
            stamp = dt.datetime.fromtimestamp(published, UTC) if isinstance(published, (int, float)) else dt.datetime.fromisoformat(str(published).replace('Z', '+00:00'))
            if stamp.tzinfo is None or not dt.timedelta(0) <= now-stamp <= dt.timedelta(days=2):
                continue
        except (TypeError, ValueError, OverflowError, OSError):
            continue
        provider = c.get('provider')
        if title:
            headlines.append({'title': title, 'published': stamp.isoformat(), 'publisher': clean(provider.get('displayName') if isinstance(provider, dict) else c.get('publisher'))})
    put('news', headlines, 'Ticker-associated headlines only, not full article verification.')
    ratings = attempt(lambda: rows(ticker.recommendations_summary)) or []
    for row in ratings:
        period = clean(row.get('period'), 12)
        counts = fields(row, ('strongBuy', 'buy', 'hold', 'sell', 'strongSell'))
        if period == '0m' and len(counts) == 5 and all(n >= 0 and n.is_integer() for n in counts.values()) and sum(counts.values()) > 0:
            put('analysts', {'period': period, **counts}, 'Yahoo current-month analyst consensus snapshot, not individual forecasts.')
            break
    insiders = []
    for row in attempt(lambda: rows(ticker.insider_transactions)) or []:
        date = day(row.get('Start Date'))
        name = clean(row.get('Insider'))
        transaction = clean(row.get('Transaction') or row.get('Text'))
        if date and date <= today and name and transaction:
            insiders.append({'date': date, 'insider': name, 'transaction': transaction, **fields(row, ('Shares', 'Value'))})
    put('insiders', insiders, 'Dated reported insider transactions; transaction types may include awards or transfers, not only open-market trades.')
    holders = []
    for row in attempt(lambda: rows(ticker.institutional_holders)) or []:
        date = day(row.get('Date Reported'))
        name = clean(row.get('Holder'))
        if date and date <= today and name:
            holders.append({'reportDate': date, 'holder': name, **fields(row, ('Shares', 'Value', 'pctHeld', 'pctChange'))})
    put('institutions', holders, 'Dated holdings disclosures, not live institutional flows.')
    if rate_limited:
        for value in result.values():
            if value['status'] == 'UNAVAILABLE':
                value['status'] = 'RATE_LIMITED'
    return {'symbol': symbol, 'categories': result}

if __name__ == '__main__':
    if len(sys.argv) != 2 or not re.fullmatch(r'[A-Z]{1,5}', sys.argv[1]):
        sys.exit(2)
    try:
        import yfinance as yf
        print(json.dumps(collect(yf.Ticker(sys.argv[1]), sys.argv[1], dt.datetime.now(UTC)), allow_nan=False))
    except Exception:
        print(json.dumps({'symbol': sys.argv[1], 'categories': {k: {'status': 'UNAVAILABLE'} for k in CATEGORIES}}))
