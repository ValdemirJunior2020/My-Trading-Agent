"""Offline tests using real packages, with synthetic research data and a fake paper HTTP transport."""
import asyncio
import importlib.util
import json
import os
from pathlib import Path
import sys

def module(name):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(name+".py"))
    target=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(target)
    return target

def qlib():
    from datetime import datetime,timedelta,timezone
    examples=[]
    for d in range(16):
        for n in range(8):
            date=datetime(2026,11,1,tzinfo=timezone.utc)+timedelta(days=d)
            stamp=date+timedelta(minutes=5*n)
            close=100+n/10+d/100
            examples.append({"ticker":"NVDA","date":date.date().isoformat(),"signalAt":stamp.isoformat(),
                             "features":{"close":close,"priorHigh":close-.4,"ema9":close-.6,"ema21":close-1.1,"relativeVolume":1.5+n/10},
                             "mark60m":{"returnPct":n/10-.2+d/100}})
    worker=module("qlib_worker")
    r=worker.evaluate({"examples":examples})
    assert r["status"]=="RESEARCH_COMPLETE" and r["trainSamples"]+r["testSamples"]==128 and r["testNights"]>=3
    assert worker.evaluate({"examples":examples[:8]})["status"]=="INSUFFICIENT_DATA"
    print(json.dumps(r))

def nautilus():
    worker=module("nautilus_worker")
    result=worker.evaluate({"quoteCases":[{"ticker":"NVDA","entry":{"bid":99.99,"ask":100.01,"observedAt":1700000000000},"exit":{"bid":101.99,"ask":102.01,"observedAt":1700003600000}}]})
    assert result["roundTrips"]==1 and abs(result["averageScenarioPnlUSD"]-1.88)<.011
    assert worker.evaluate({"quoteCases":[]})["status"]=="INSUFFICIENT_OBSERVED_QUOTES"
    print(json.dumps(result))

async def alpaca():
    import httpx
    from alpaca_mcp_server import server
    worker=module("alpaca_worker")
    os.environ["LION_ALPACA_PAPER_KEY"]="PK-FIXTURE-NOT-REAL"
    os.environ["LION_ALPACA_PAPER_SECRET"]="fixture-not-real"
    os.environ["ALPACA_PAPER_TRADE"]="false"
    calls=[]
    def transport(req):
        assert req.url.host=="paper-api.alpaca.markets"
        calls.append((req.method,req.url.path))
        if req.url.path=="/v2/account":
            return httpx.Response(200,json={"status":"ACTIVE","trading_blocked":False,"cash":"1000"})
        if req.method=="GET" and req.url.path in {"/v2/positions","/v2/orders"}:
            return httpx.Response(200,json=[])
        if req.method=="POST" and req.url.path=="/v2/orders":
            order=json.loads(req.content)
            assert order["side"]=="buy" and order["qty"]=="1" and order["type"]=="limit" and order.get("extended_hours",False) is False
            return httpx.Response(200,json={**order,"id":"fixture","status":"accepted"})
        raise AssertionError("Unexpected request")
    def client(base_url,headers):
        assert base_url=="https://paper-api.alpaca.markets"
        return httpx.AsyncClient(base_url=base_url,headers=headers,transport=httpx.MockTransport(transport))
    server._make_api_client=client
    result=await worker.run({"action":"status"})
    assert result["status"]=="PAPER_CONNECTED" and all(m=="GET" for m,p in calls),result
    order=await worker.run({"action":"paper-order","confirm":"PAPER_ONLY","ticker":"NVDA","side":"buy","limit":"100.00","clientId":"lion-paper-smoke"})
    assert order["status"]=="PAPER_ORDER_ACKNOWLEDGED",order
    assert sum(m=="POST" for m,p in calls)==1
    print(json.dumps({"status":"PAPER_MCP_MOCK_VERIFIED","calls":len(calls)}))

if sys.argv[1]=="qlib": qlib()
elif sys.argv[1]=="nautilus": nautilus()
elif sys.argv[1]=="alpaca": asyncio.run(alpaca())
else: raise ValueError("unknown engine")
