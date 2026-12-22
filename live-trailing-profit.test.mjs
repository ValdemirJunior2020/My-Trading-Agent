import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {normalizeBrokerPositions} from './live-position-contract.mjs';
import {liveTrailingExit} from './live-profit-policy.mjs';
import {createLiveSafety,calculateLiveVault} from './live-safety.mjs';
import {liveAutoState,observeLiveProfitPeaks,liveAutoEvidence} from './live-auto.mjs';
import {planFreshIntent} from './live-fresh-planner.mjs';
import {checkLiveRule} from './live-rule-policy.mjs';
import {protectReentry} from './price-memory.mjs';
import {defaults} from './session.mjs';

const now=Date.parse('2026-12-21T17:00:00Z'),iso=t=>new Date(t).toISOString();
const peak=p=>({peakProfitCents:p,peakObservedAt:iso(now-1000)});
test('trailing activation, giveback, hard floor, missing and corrupt peak',()=>{
 const exit=(p,n,t=now)=>liveTrailingExit(p,n,t);
 assert.equal(exit(peak(99),.90),null);
 assert.equal(exit(peak(100),.89),null);
 assert.equal(exit(peak(100),.90),'PROFIT_TAKING');
 assert.equal(exit(peak(100),.91),null);
 assert.equal(exit(peak(200),1.40),'PROFIT_TAKING');
 assert.equal(exit(peak(500),3.51),null);
 assert.equal(exit(peak(500),3.50),'PROFIT_TAKING');
 assert.equal(exit(peak(500),-.01),null);
 assert.equal(exit({},3.50),null);
 assert.equal(exit(peak('500'),3.50),null);
 assert.equal(exit(peak(500),3.50,now-2000),null);
});
const account={account_number:'fixture',agentic_allowed:true,type:'limited_margin'};
const accountKey=createHash('sha256').update(account.account_number).digest('hex').slice(0,32);
const config={...defaults(),mode:'automatic',maxPositions:6,allowed:['VOO']};
const quote=(price,t)=>({price,bid:price,ask:price,quoteTime:t,bidTime:t,askTime:t});
const wrap=orders=>({structuredContent:{data:{orders}}});
const input=(orders,t,{cash,positions,realized=0,count=0})=>{
 const c=Math.round(cash*100),checkedAt=iso(t);
 return {d:{accountVerified:true,portfolioSnapshot:{checkedAt,totalValue:1000+realized},preflight:{cashReconciliation:{observation:{cashCents:c,unleveragedBuyingPowerCents:c,unsettledCents:0,pendingDepositCents:0,observedCeilingCents:c}}},brokerDiagnostics:{reads:{get_realized_pnl:{pnlSnapshot:{checkedAt,realized,tradeCount:count}}},orderAudit:{status:'COMPLETE_EMPTY_OR_TERMINAL'},positionSnapshot:{status:'READ_ONLY_NORMALIZED',positions}}},context:{account,orderResult:wrap(orders),checkedAt:t}};
};
const row=(i,id,price,fees,t)=>({id,ref_id:"broker-"+id,agent_initiated:true,created_at:i.createdAt,symbol:i.ticker,side:i.side.toLowerCase(),type:'limit',state:'filled',quantity:i.quantity,cumulative_quantity:i.quantity,price:i.limitPrice,fees,executions:[{id:id+'-fill',price,quantity:i.quantity,timestamp:iso(t),fees}]});
test('real-path journal stores peak across restart; confirmed sale feeds vault and re-entry after restart',async t=>{
 t.mock.timers.enable({apis:['Date'],now:now-6000});
 const path=await mkdtemp(tmpdir()+'/lion-trailing-');t.after(()=>rm(path,{recursive:true,force:true}));const dir=pathToFileURL(path+'/');
 let safety=await createLiveSafety(dir);
 const buy=await safety.reserve({accountKey,ticker:'VOO',side:'BUY',signalKey:'BUY-1',quantity:'2.000000',limitPrice:'120.00'});
 const buyRow=row(buy,'buy-order','120.00','0.00',now-5000);
 await safety.reconcileBrokerRead({accountNumber:account.account_number,result:wrap([buyRow]),now});
 const positions=normalizeBrokerPositions({structuredContent:{data:{positions:[{
   symbol:'VOO',type:'long',quantity:'2.000000',shares_available_for_sells:'2.000000',
   shares_held_for_sells:'0',shares_held_for_options_events:'0',average_buy_price:'120'
 }]}}},account.account_number).positions;
 let {d,context}=input([buyRow],now,{cash:760,positions});
 const observe=(at)=>liveAutoState(d,context,safety,at);
 let state=observe(now);
 assert.equal(state.brokerState.positions[0].peakProfitCents,0);
 assert.equal(await observeLiveProfitPeaks({observed:state,context,safety,quotes:{VOO:quote(123,now)},now}),true);
 safety=await createLiveSafety(dir);state=observe(now);
 assert.equal(state.brokerState.positions[0].peakProfitCents,500);
 const plan=(price,at=now)=>planFreshIntent({brokerState:state.brokerState,config,quotes:{VOO:quote(price,at)},symbols:['VOO'],now});
 assert.equal(plan(122.26).candidate,null);
 assert.equal(plan(120.50).candidate,null);
 assert.equal(plan(119).candidate,null);
 assert.equal(planFreshIntent({brokerState:state.brokerState,config,quotes:{VOO:quote(122.25,now-90001)},now}).candidate,null);
 const candidate=plan(122.25).candidate;
 assert.equal(candidate.side,'SELL');assert.equal(candidate.limitPrice,'122.25');
 const evidence=liveAutoEvidence({account,candidate,observed:state,context,input:{config,symbols:['VOO'],quotes:{VOO:quote(122.25,now)}},now});
 assert.equal(checkLiveRule({account,candidate,evidence,now}).allowed,true);
 t.mock.timers.setTime(now);
 const sell=await safety.reserve({accountKey,...candidate});
 const sale=row(sell,'sell-order','122.25','1.00',now+1000),closedAt=now+1000;
 await safety.reconcileBrokerRead({accountNumber:account.account_number,result:wrap([buyRow,sale]),now:closedAt});
 safety=await createLiveSafety(dir);
 ({d,context}=input([buyRow,sale],closedAt,{cash:1003.50,positions:[],realized:3.50,count:1}));
 const closed=observe(closedAt).brokerState;
 assert.equal(closed.state.trades.length,1);assert.equal(closed.state.trades[0].reason,'PROFIT_TAKING');
 assert.ok(Math.abs(closed.state.trades[0].pnl-3.5)<1e-9);
 const vault=calculateLiveVault({initialBase:1000,base:1000,realized:closed.realized,cash:closed.cash,buyingPower:closed.cash,equity:closed.cash,verified:true});
 assert.equal(vault.reserved,3.50);assert.equal(closed.cash-vault.spendable,3.50);assert.equal(vault.spendable,1000);
 const trades=closed.state.trades,entry=123;
 const strong={status:'BREAKOUT DETECTED',metrics:{relativeBarVolume:2,ema9:123,ema21:122,resistance:122.6,vwap:122.7},bars:[{high:122.8},{open:122.9,close:123.1}]};
 assert.equal(protectReentry(trades,'VOO',entry,closedAt+29*60000,strong).blocked,true);
 assert.equal(protectReentry(trades,'VOO',entry,closedAt+30*60000,{}).blocked,true);
 assert.equal(protectReentry(trades,'VOO',entry,closedAt+30*60000,strong).blocked,false);
});
test('a legacy or corrupt persisted peak is not recreated from a quote',async t=>{
 t.mock.timers.enable({apis:['Date'],now:now-6000});
 const path=await mkdtemp(tmpdir()+'/lion-legacy-peak-');t.after(()=>rm(path,{recursive:true,force:true}));const dir=pathToFileURL(path+'/');
 let safety=await createLiveSafety(dir);
 const buy=await safety.reserve({accountKey,ticker:'VOO',side:'BUY',signalKey:'BUY-2',quantity:'0.200000',limitPrice:'120.00'});
 const buyRow=row(buy,'buy-legacy','120.00','0.00',now-5000);
 await safety.reconcileBrokerRead({accountNumber:account.account_number,result:wrap([buyRow]),now});
 const file=new URL('live-safety.json',dir),original=JSON.parse(await readFile(file,'utf8'));
 const {d,context}=input([buyRow],now,{cash:976,positions:[{ticker:'VOO',quantity:'0.2',averageBuyPrice:'120',blockedForFullSale:false}]});
 for(const corrupt of [undefined,'500']){
  const journal=structuredClone(original);journal.orders[0].peakProfitCents=corrupt;
  await writeFile(file,JSON.stringify(journal));safety=await createLiveSafety(dir);
  const observed=liveAutoState(d,context,safety,now);
  await observeLiveProfitPeaks({observed,context,safety,quotes:{VOO:quote(145.05,now)},now});
  const brokerState=liveAutoState(d,context,safety,now).brokerState;
  assert.equal(brokerState.positions[0].peakProfitCents,undefined);
  assert.equal(planFreshIntent({brokerState,config,quotes:{VOO:quote(137.55,now)},now}).candidate,null);
 }
});


import {liveMarketSession,sessionIdentity} from './live-market-session.mjs';
test('nonregular sell-only planner requires current quotes and durable peak; empty holdings never buy',()=>{
 const at=Date.parse('2026-12-22T02:00:00Z'),session=liveMarketSession(at,true),id=sessionIdentity(session);
 const holding={ticker:'VOO',entry:120,shares:2,stop:118,target:125,friction:0,fees:1,source:'AUTO PAPER',peakProfitCents:500,peakObservedAt:iso(at-1000)};
 const state={source:'BROKER_DERIVED',verifiedForExecution:true,nonRegularEnabled:true,fundedBase:1000,cash:760,realized:0,positions:[holding],state:{balance:760,positions:[holding],trades:[],automation:{armed:true,day:session.date,peak:1000,startBalance:1000,lastSignal:{}}}};
 const q=(price,extra={})=>({...quote(price,at),marketHours:'all_day_hours',sessionIdentity:id,...extra});
 const plan=(price,extra={},brokerState=state)=>planFreshIntent({brokerState,config,quotes:{VOO:q(price,extra)},snapshots:{},symbols:['VOO'],now:at});
 assert.equal(plan(122.25).candidate.side,'SELL');assert.equal(plan(122.25).candidate.marketHours,'all_day_hours');
 assert.equal(plan(122.26).candidate,null);assert.equal(plan(120.89).candidate,null);
 assert.equal(plan(122.25,{sessionIdentity:'old'}).candidate,null);
 assert.equal(plan(122.25,{quoteTime:at-91000}).candidate,null);
 const fractional={...holding,shares:1.5};assert.equal(plan(122.25,{}, {...state,positions:[fractional],state:{...state.state,positions:[fractional]}}).candidate,null);
 const empty={...state,positions:[],cash:1000,state:{...state.state,positions:[],balance:1000}};
 assert.equal(plan(122.25,{},empty).candidate,null);
});
