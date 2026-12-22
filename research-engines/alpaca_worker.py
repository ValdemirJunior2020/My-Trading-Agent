"""Explicit operator-only Alpaca paper MCP client. Never invoked by trading server."""
import asyncio
import json
import os
import re
import sys
from decimal import Decimal
from importlib.metadata import version

FOCUS = {"VOO","MSFT","AAPL","GOOGL","AMZN","META","NVDA","AMD","TSLA"}
ALLOWED = {"get_account_info","get_orders","get_all_positions","place_stock_order"}

def configure():
    key=os.environ.get("LION_ALPACA_PAPER_KEY","")
    secret=os.environ.get("LION_ALPACA_PAPER_SECRET","")
    if not key.startswith("PK") or not secret:
        return False
    # This module is only run in an isolated child with a restricted environment.
    os.environ["ALPACA_API_KEY"]=key
    os.environ["ALPACA_SECRET_KEY"]=secret
    os.environ["ALPACA_PAPER_TRADE"]="true"
    os.environ["ALPACA_TOOLSETS"]="account,trading"
    return True

def extract(result,name):
    if getattr(result,"is_error",False):
        raise ValueError("MCP returned error")
    data=result.structured_content
    if data is None:
        raise ValueError("Missing structured response")
    # Pinned Alpaca MCP wraps untrusted API responses in an explicit envelope.
    if not isinstance(data,dict) or data.get("_alpaca_mcp_security",{}).get("tool_name")!=name or "data" not in data:
        raise ValueError("Unexpected MCP security envelope")
    data=data["data"]
    # FastMCP may wrap array output.
    if isinstance(data,dict) and set(data)=={"result"}:
        return data["result"]
    return data

async def call(client,name,args):
    if name not in ALLOWED:
        raise ValueError("Unsupported tool")
    return extract(await client.call_tool(name,args),name)

async def run(request):
    if not configure():
        return {"engine":"Alpaca MCP","status":"PAPER_CREDENTIALS_REQUIRED"}
    from alpaca_mcp_server.server import build_server, _get_trading_base_url
    from fastmcp import Client
    if _get_trading_base_url()!="https://paper-api.alpaca.markets":
        raise ValueError("Paper endpoint not verified")
    async with Client(build_server()) as client:
        names={t.name for t in await client.list_tools()}
        if not ALLOWED.issubset(names):
            raise ValueError("Unexpected schema")
        account=await call(client,"get_account_info",{})
        if not isinstance(account,dict) or account.get("status")!="ACTIVE" or account.get("trading_blocked") is not False:
            return {"engine":"Alpaca MCP","status":"PAPER_ACCOUNT_UNVERIFIED"}
        positions=await call(client,"get_all_positions",{})
        orders=await call(client,"get_orders",{"status":"open","limit":500})
        if not isinstance(positions,list) or not isinstance(orders,list) or any(not isinstance(p,dict) for p in positions+orders):
            raise ValueError("Unverified positions or orders")
        report={"engine":"Alpaca MCP","version":version("alpaca-mcp-server"),"status":"PAPER_CONNECTED",
                "positions":len(positions),"openOrders":len(orders)}
        if request.get("action")!="paper-order":
            return report
        # One explicitly requested paper-only limit order. Never automatic.
        ticker=request["ticker"]; side=request["side"]; price=Decimal(request["limit"]); ref=request["clientId"]
        if request.get("confirm")!="PAPER_ONLY" or ticker not in FOCUS or side not in {"buy","sell"} or not price.is_finite() or price<=0 or price>300 or price.as_tuple().exponent < -2 or not re.fullmatch(r"lion-paper-[A-Za-z0-9-]{1,30}",ref):
            raise ValueError("Invalid paper test")
        if orders:
            return dict(report,status="PAPER_OPEN_ORDERS_BLOCK")
        held=[p for p in positions if p.get("symbol")==ticker]
        if side=="buy" and held or side=="sell" and (len(held)!=1 or held[0].get("side")!="long" or Decimal(held[0].get("qty_available","0"))<1):
            return dict(report,status="PAPER_POSITION_BLOCK")
        if side=="buy" and Decimal(account.get("cash","0"))<price:
            return dict(report,status="PAPER_CASH_BLOCK")
        try:
            result=await call(client,"place_stock_order",{"symbol":ticker,"qty":"1","side":side,"type":"limit",
                "limit_price":str(price),"time_in_force":"day","extended_hours":False,"client_order_id":ref})
        except Exception:
            return dict(report,status="PAPER_ACK_UNVERIFIED_CHECK_BROKER")
        if not isinstance(result,dict) or not result.get("id") or result.get("client_order_id")!=ref or result.get("symbol")!=ticker or result.get("side")!=side:
            return dict(report,status="PAPER_ACK_UNVERIFIED_CHECK_BROKER")
        # No IDs, balances, API keys, or raw broker responses in output.
        state=result.get("status")
        return dict(report,status="PAPER_ORDER_ACKNOWLEDGED",orderState=state if state in {"new","accepted","pending_new","partially_filled","filled","rejected","canceled","expired"} else "UNVERIFIED")

if __name__=="__main__":
    try:
        print(json.dumps(asyncio.run(run(json.load(sys.stdin))),allow_nan=False))
    except Exception:
        print(json.dumps({"engine":"Alpaca MCP","status":"PAPER_CHECK_FAILED"}))
        sys.exit(1)
