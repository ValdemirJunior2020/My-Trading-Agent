"""Actual Nautilus matching engine, on archived observed quotes only."""
import json
import math
import sys
from decimal import Decimal, ROUND_FLOOR, ROUND_CEILING
from importlib.metadata import version

def replay(case):
    from nautilus_trader.backtest.engine import BacktestEngine, BacktestEngineConfig
    from nautilus_trader.config import LoggingConfig
    from nautilus_trader.trading.strategy import Strategy
    from nautilus_trader.model.instruments import Equity
    from nautilus_trader.model.data import QuoteTick
    from nautilus_trader.model.objects import Money, Price, Quantity
    from nautilus_trader.model.identifiers import InstrumentId, Symbol, Venue
    from nautilus_trader.model.currencies import USD
    from nautilus_trader.model.enums import OmsType, AccountType, OrderSide, TimeInForce

    class RoundTrip(Strategy):
        def __init__(self, instrument):
            super().__init__()
            self.instrument = instrument
            self.events = 0
            self.fills = []
        def on_start(self):
            self.subscribe_quote_ticks(self.instrument)
        def on_quote_tick(self, quote):
            self.events += 1
            if self.events == 1 or (self.events == 2 and len(self.fills) == 1 and self.fills[0][0] == OrderSide.BUY):
                order = self.order_factory.market(instrument_id=self.instrument,
                    order_side=OrderSide.BUY if self.events==1 else OrderSide.SELL,
                    quantity=Quantity.from_int(1), time_in_force=TimeInForce.IOC)
                self.submit_order(order)
        def on_order_filled(self, event):
            self.fills.append((event.order_side,float(event.last_px),float(event.last_qty),float(event.commission)))

    venue=Venue("SIM")
    symbol=Symbol(case["ticker"])
    instrument=InstrumentId(symbol,venue)
    engine=BacktestEngine(BacktestEngineConfig(logging=LoggingConfig(bypass_logging=True)))
    try:
        engine.add_venue(venue,OmsType.NETTING,AccountType.CASH,[Money(1000,USD)],base_currency=USD)
        engine.add_instrument(Equity(instrument,symbol,USD,2,Price.from_str("0.01"),Quantity.from_int(1),
            0,0,maker_fee=Decimal("0.0005"),taker_fee=Decimal("0.0005")))
        strategy=RoundTrip(instrument)
        engine.add_strategy(strategy)
        def tick(q):
            # Widen fractional-cent quotes rather than improve assumed execution price.
            bid=Price.from_str(str(Decimal(str(q["bid"])).quantize(Decimal(".01"),rounding=ROUND_FLOOR)))
            ask=Price.from_str(str(Decimal(str(q["ask"])).quantize(Decimal(".01"),rounding=ROUND_CEILING)))
            t=int(q["observedAt"])*1000000
            return QuoteTick(instrument,bid,ask,Quantity.from_int(1),Quantity.from_int(1),t,t)
        engine.add_data([tick(case["entry"]),tick(case["exit"])])
        engine.run()
        f=strategy.fills
        if len(f)!=2 or f[0][0]!=OrderSide.BUY or f[1][0]!=OrderSide.SELL or any(x[2]!=1 for x in f):
            return None
        return round(f[1][1]-f[0][1]-f[0][3]-f[1][3],2)
    finally:
        engine.dispose()

def evaluate(data):
    cases=data["quoteCases"]
    base=dict(engine="NautilusTrader",version=version("nautilus_trader"), candidates=len(cases),
              sampledDepthShares=1, assumedFeeBpsPerSide=5, maximumEntryUSD=300)
    if not cases:
        return dict(base,status="INSUFFICIENT_OBSERVED_QUOTES")
    # Independent fixed-duration experiments, never a portfolio or Lion exit simulation.
    values=[replay(c) for c in cases]
    filled=[x for x in values if x is not None and math.isfinite(x)]
    return dict(base,status="RESEARCH_COMPLETE" if filled else "NO_COMPLETE_SIMULATED_FILLS",
                roundTrips=len(filled),incomplete=len(values)-len(filled),
                summedScenarioPnlUSD=round(sum(filled),2) if filled else None,
                averageScenarioPnlUSD=round(sum(filled)/len(filled),4) if filled else None,
                positiveScenarios=sum(x>0 for x in filled))

if __name__=="__main__":
    try:
        print(json.dumps(evaluate(json.load(sys.stdin)),allow_nan=False))
    except Exception:
        print(json.dumps({"engine":"NautilusTrader","status":"ENGINE_ERROR"}))
        sys.exit(1)
