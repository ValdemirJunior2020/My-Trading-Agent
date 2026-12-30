"""Fixture tests; no external network."""
import datetime as dt
import importlib.util
import pathlib
import unittest
spec = importlib.util.spec_from_file_location("provider", pathlib.Path(__file__).with_name("research-intelligence-provider.py"))
provider = importlib.util.module_from_spec(spec)
spec.loader.exec_module(provider)
NOW = dt.datetime(2026, 12, 30, 15, tzinfo=dt.timezone.utc)
class Frame:
    def __init__(self, rows): self.rows = rows
    def head(self, n): return Frame(self.rows[:n])
    def to_dict(self, mode): return self.rows
class Stock:
    def get_info(self):
        return dict(symbol="AAPL", totalRevenue=100, financialCurrency="USD",
                    dateShortInterest=1796947200, sharesShort=500, shortPercentOfFloat=.02)
    calendar = {"Earnings Date": [dt.date(2027, 1, 28)], "Earnings Average": 2.92}
    def get_news(self, count=5):
        return [{"content": {"title":"Company update", "pubDate":"2026-12-30T14:00:00Z", "provider":{"displayName":"Fixture"}}}]
    recommendations_summary = Frame([dict(period="0m", strongBuy=2, buy=3, hold=1, sell=0, strongSell=0)])
    insider_transactions = Frame([{"Start Date":"2026-12-29","Insider":"Example", "Transaction":"Sale","Shares":10}])
    institutional_holders = Frame([{"Date Reported":"2026-09-30","Holder":"Example Fund","Shares":100}])
class Cases(unittest.TestCase):
    def test_all_seven(self):
        r = provider.collect(Stock(), "AAPL", NOW)
        self.assertTrue(all(x["status"] == "RECEIVED" for x in r["categories"].values()), r)
        self.assertEqual(r["categories"]["earnings"]["data"]["estimatedDates"], ["2027-01-28"])
    def test_no_stale_news_or_past_earnings(self):
        s=Stock()
        s.calendar={"Earnings Date":[dt.date(2025,1,1)]}
        s.get_news=lambda count: [{"content":{"title":"Old", "pubDate":"2026-12-20T10:00:00Z"}}]
        r=provider.collect(s,"AAPL",NOW)
        self.assertEqual(r["categories"]["earnings"]["status"],"UNAVAILABLE")
        self.assertEqual(r["categories"]["news"]["status"],"UNAVAILABLE")
    def test_wrong_symbol_and_rate_limit(self):
        s=Stock()
        s.get_info=lambda: {"symbol":"MSFT","totalRevenue":50}
        self.assertEqual(provider.collect(s,"AAPL",NOW)["categories"]["fundamentals"]["status"],"UNAVAILABLE")
        def limited(): raise RuntimeError("429")
        s.get_info=limited
        self.assertTrue(all(x["status"]=="RATE_LIMITED" for x in provider.collect(s,"AAPL",NOW)["categories"].values()))
if __name__=="__main__": unittest.main()
