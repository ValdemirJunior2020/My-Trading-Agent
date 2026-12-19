import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateLiveReentry,createLiveReentryProtection} from './live-reentry.mjs';
import {protectReentry} from './price-memory.mjs';
import {analyze} from './market.mjs';

const now=Date.parse('2026-12-18T16:25:30Z');
const account={ref:'dedicated-agentic',kind:'AGENTIC',openedAt:Date.parse('2026-12-15T14:30:00Z')};
const barStart=Date.parse('2026-12-18T14:30:00Z');
const bars=Array.from({length:23},(_,i)=>{const close=100+i*.1;return {time:barStart+i*300000,open:close-.05,close,high:close+.02,low:close-.1,volume:100}});
bars[22]={...bars[22],open:102.2,close:103,high:103.02,low:102.15,volume:300};
const snapshot={ticker:'AMD',source:'robinhood',delayed:false,sessionVerified:true,quoteTime:now-1000,bidTime:now-1000,askTime:now-1000,bid:102.99,ask:103,price:103,bars};
const sale=(minutes,pnl=2,overrides={})=>({accountRef:account.ref,executionId:'exec-1',ticker:'AMD',entry:100,exit:102,shares:1,pnl,opened:new Date(now-120*60000).toISOString(),closed:new Date(now-minutes*60000).toISOString(),...overrides});
const reconciliation=(sales=[],overrides={})=>({source:'robinhood',accountRef:account.ref,accountKind:'AGENTIC',reconciledAt:now-1000,historyFrom:account.openedAt,historyThrough:now-1000,completeHistory:true,completePositions:true,completeOpenOrders:true,sales,positions:[],openOrders:[],...overrides});
const check=(s=reconciliation(),overrides={})=>evaluateLiveReentry({account,reconciliation:s,ticker:'AMD',snapshot,entry:103,now,...overrides});
test('default service inactive and no account means blocked',()=>{assert.equal(createLiveReentryProtection().get().mode,'INACTIVE');assert.equal(evaluateLiveReentry().blocked,true)});
test('first entry passes only the re-entry check, execution remains disabled',()=>{const r=check();assert.equal(r.decision,'NO PRIOR EXIT');assert.equal(r.blocked,false);assert.equal(r.executionEnabled,false)});
test('same symbol sale, including loss and partial sale, blocks under thirty minutes',()=>{for(const pnl of [2,-2,0])assert.equal(check(reconciliation([sale(29,pnl,{shares:.25})])).blocked,true)});
test('30 minute exact boundary permits confirmed breakout',()=>{const r=check(reconciliation([sale(30)]));assert.equal(r.decision,'CONFIRMED BREAKOUT');assert.equal(r.blocked,false)});
test('profitable exit rule matches paper after cooldown',()=>{const s=sale(60);const a=analyze(snapshot,now);assert.equal(a.status,'BREAKOUT DETECTED');assert.equal(check(reconciliation([s])).decision,protectReentry([s],'AMD',103,now,a).decision)});
test('higher price without strong relative volume blocks',()=>{const weak={...snapshot,bars:bars.map((b,i)=>i===22?{...b,volume:160}:b)};assert.equal(check(reconciliation([sale(60)]),{snapshot:weak}).blocked,true)});
test('price chasing beyond 0.3 percent blocks',()=>assert.equal(check(reconciliation([sale(60)]),{entry:104}).blocked,true));
test('stale quote, wrong symbol and incomplete candles block',()=>{for(const bad of [{...snapshot,askTime:now-91000},{...snapshot,ticker:'TSLA'},{...snapshot,bars:[]}])assert.equal(check(reconciliation(),{snapshot:bad}).blocked,true)});
test('wrong account or paper history cannot bypass guard',()=>{assert.equal(check(reconciliation(),{account:{...account,kind:'ROTH'}}).blocked,true);assert.equal(check(reconciliation([],{source:'paper'})).blocked,true);assert.equal(check(reconciliation([sale(60,2,{accountRef:'another'})])).blocked,true)});
test('stale, incomplete and duplicate broker records block',()=>{for(const r of [reconciliation([],{reconciledAt:now-31000}),reconciliation([],{completeHistory:false}),reconciliation([],{completeOpenOrders:false}),reconciliation([],{historyFrom:account.openedAt+1}),reconciliation([sale(60),sale(50)])])assert.equal(check(r).blocked,true)});
test('open position and unresolved order for symbol block',()=>{assert.equal(check(reconciliation([],{positions:[{accountRef:account.ref,ticker:'AMD',shares:1}]})).blocked,true);assert.equal(check(reconciliation([],{openOrders:[{accountRef:account.ref,ticker:'AMD',orderId:'pending'}]})).blocked,true)});
test('restart uses verified brokerage history, not in-memory paper history',()=>{for(let i=0;i<2;i++){const service=createLiveReentryProtection();const r=service.review({account,reconciliation:reconciliation([sale(10)]),candidates:[{ticker:'AMD',entry:103,snapshot}],now});assert.equal(r.blockedLatestScan,1);assert.equal(r.accountVerified,true);assert.equal(r.executionEnabled,false);assert.equal(JSON.stringify(r).includes(account.ref),false)}});
test('invalid future sale blocks entry rather than silently ignoring it',()=>assert.equal(check(reconciliation([sale(-1)])).blocked,true));
test('closed market blocks',()=>assert.equal(check(reconciliation(),{now:Date.parse('2026-12-19T16:00:00Z')}).blocked,true));

test('live guard waits on elevated RSI with weak breakout candle even with no previous sale',()=>{const weak={...snapshot,bars:bars.map((b,i)=>i===22?{...b,high:104}:b)};const a=analyze(weak,now);assert.ok(a.metrics.rsi>70);assert.ok(a.metrics.closeLocation<.7);const r=check(reconciliation(),{snapshot:weak});assert.equal(r.blocked,true);assert.equal(r.rsiEntry.decision,'WAIT')});


test('live display monitors a fresh observed empty account without authorizing orders',async()=>{
 const {observedLiveReentry}=await import('./live-reentry.mjs');const t=new Date(now).toISOString();
 const d={accountVerified:true,portfolioRead:'VERIFIED_READ_ONLY',portfolioSnapshot:{cash:1000,totalValue:1000,equityValue:0,checkedAt:t},preflight:{nonBorrowingAccount:true,capitalObservation:{configuredInitialBaseCents:100000}},brokerDiagnostics:{positionSnapshot:{status:'READ_ONLY_NORMALIZED',positions:[]},reads:{get_realized_pnl:{pnlSnapshot:{realized:0,tradeCount:0,checkedAt:t}},get_equity_orders:{contract:{accountMatches:true,completeCollection:true},collections:[{name:'orders',count:0}]},get_equity_positions:{collections:[{name:'positions',count:0}]},get_pnl_trade_history:{contract:{accountMatches:true,cursorState:'END'},collections:[{name:'trades',count:0}]}}}};
 const r=observedLiveReentry(d,now);assert.equal(r.mode,'SHADOW_MONITORING');assert.equal(r.symbols.length,9);assert.equal(r.observedSales,0);assert.equal(r.executionEnabled,false);assert.ok(r.symbols.every(x=>x.lastExit===null));
 assert.equal(observedLiveReentry(d,now+121000).status,'BROKER_SNAPSHOT_STALE');
 for(const mutate of [x=>x.brokerDiagnostics.reads.get_pnl_trade_history.contract.cursorState='MORE',x=>x.brokerDiagnostics.reads.get_equity_orders.contract.completeCollection=false,x=>x.brokerDiagnostics.reads.get_realized_pnl.pnlSnapshot.tradeCount=1,x=>x.brokerDiagnostics.positionSnapshot.positions.push({ticker:'AMD'})]){
  const copy=structuredClone(d);mutate(copy);assert.equal(observedLiveReentry(copy,now).mode,'INACTIVE');
 }
});
