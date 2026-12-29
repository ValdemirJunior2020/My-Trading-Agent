import test from 'node:test';import assert from 'node:assert/strict';import {planFreshIntent,initialShadowBrokerState} from './live-fresh-planner.mjs';import {createLiveExecutionCoordinator} from './live-execution-coordinator.mjs';import {createLiveSafety} from './live-safety.mjs';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {pathToFileURL} from 'node:url';
import {defaults} from './session.mjs';const now=Date.parse('2026-12-21T17:00:00Z');
const config={...defaults(),mode:'automatic',budget:2000,maxTrade:600,maxLoss:20,maxTrades:12,maxPositions:6,allowed:['VOO'],holdMinProfit:1,stopAtGoal:false};
const account={account_number:'mock-account',type:'limited_margin',agentic_allowed:true,brokerage_account_type:'individual',management_type:'self_directed',state:'active',deactivated:false,permanently_deactivated:false};
const empty=()=>({source:'BROKER_DERIVED',fundedBase:1000,cash:1000,realized:0,state:{balance:1000,positions:[],trades:[],events:[],automation:{armed:true,peak:1000,startBalance:1000,lastSignal:{}}}});
const quote=(price,t=now)=>({price,bid:price,ask:price,quoteTime:t,bidTime:t,askTime:t});
const bars=Array.from({length:30},(_,i)=>{const v=100+i*.01;return {time:now-(30-i)*300000,open:v,high:v+.02,low:v-.02,close:v+.01,volume:1000}});bars[29]={...bars[29],close:100.5,high:100.52,volume:2400};
const snapshot={...quote(100.5),source:'robinhood',delayed:false,sessionVerified:true,bars,ticker:'VOO'};
const buyInput={config,snapshots:{VOO:snapshot},quotes:{},symbols:['VOO']};
const tools=['review_equity_order','place_equity_order'].map(name=>({name,inputSchema:{type:'object',required:['symbol','side','type'],properties:Object.fromEntries(['account_number','symbol','side','type','quantity','limit_price','time_in_force','market_hours',...(name==='place_equity_order'?['ref_id']:[])].map(k=>[k,{type:'string'}]))}}));
const evidence=async({account,candidate,now})=>({verified:true,accountNumber:account.account_number,...candidate,checkedAt:now,noBorrowing:true,ordersReconciled:true,feesVerified:true,maximumFeesCents:0,signalVerified:true,reentryVerified:true,fundingVerified:true,settlementVerified:true,fundedBaseCents:100000,settledCashCents:100000,unleveragedBuyingPowerCents:100000,pendingBuyCents:0,realizedNetProfitCents:0});
async function fixture(t){const p=await mkdtemp(tmpdir()+'/live-coordinator-');t.after(()=>rm(p,{recursive:true,force:true}));return createLiveSafety(pathToFileURL(p+'/'))}
test('shared planner proposes capped entry without mutating any source state',()=>{const state=empty(),before=JSON.stringify(state),r=planFreshIntent({...buyInput,brokerState:state,now});assert.equal(r.status,'INTENT_ONLY',JSON.stringify(r));assert.equal(r.candidate.side,'BUY');assert.ok(Number(r.candidate.quantity)*Number(r.candidate.limitPrice)<=300);assert.equal(JSON.stringify(state),before);assert.equal(config.maxTrade,600)});
test('holds losing verified positions and proposes a profitable exit only',()=>{const state=empty();state.cash=900;state.state.positions=[{peakProfitCents:180,peakObservedAt:'2026-12-21T16:59:00Z',ticker:'VOO',source:'AUTO PAPER',entry:100,stop:98,target:104,shares:1,friction:0,fees:0,openedDay:'2026-12-18',opened:'2026-12-18T16:00:00Z'}];assert.equal(planFreshIntent({brokerState:state,config,now,quotes:{VOO:quote(90)}}).candidate,null);const r=planFreshIntent({brokerState:state,config,now,quotes:{VOO:quote(101.25)}});assert.equal(r.candidate.side,'SELL');assert.equal(state.state.positions.length,1)});
test('closed market is blocked and account observations never authorize a trade',async t=>{const state=empty();assert.equal(planFreshIntent({...buyInput,brokerState:state,now:Date.parse('2026-12-21T22:00:00Z')}).status,'MARKET_CLOSED');const safety=await fixture(t),c=createLiveExecutionCoordinator({safety,enabled:true,authorize:evidence,clock:()=>now,client:{callTool(){assert.fail('shadow must never call broker')}}});const r=await c.cycle({...buyInput,account,tools,brokerState:{...state,shadowOnly:true}});assert.equal(r.status,'SHADOW_INTENT')});
test('coordinator connects shared signal to gateway and durable mock acknowledgment',async t=>{const safety=await fixture(t);const calls=[];const client={async callTool(c){calls.push(c.name);if(c.name==='review_equity_order')return {structuredContent:{data:{...c.arguments,customer_approval_required:false,order_checks:{},quote_data:{symbol:'VOO'}}}};return {structuredContent:{data:{order:{id:'fixture-order',ref_id:c.arguments.ref_id,side:c.arguments.side,type:c.arguments.type,quantity:c.arguments.quantity,symbol:'',state:'queued'}}}}}};const c=createLiveExecutionCoordinator({safety,client,enabled:true,authorize:evidence,clock:()=>now});const r=await c.cycle({...buyInput,account,tools,brokerState:{...empty(),verifiedForExecution:true}});assert.equal(r.status,'SUBMITTED_UNRECONCILED',JSON.stringify(r));assert.deepEqual(calls,['review_equity_order','place_equity_order']);assert.equal(safety.get().pendingIntents,1);assert.equal((await c.cycle({...buyInput,account,tools,brokerState:{...empty(),verifiedForExecution:true}})).status,'BLOCKED');assert.equal(calls.length,2)});
test('initial shadow is only available from matching observed empty brokerage account',()=>{const checkedAt=new Date(now).toISOString(),d={accountVerified:true,portfolioRead:'VERIFIED_READ_ONLY',portfolioSnapshot:{cash:1000,totalValue:1000,equityValue:0,checkedAt},preflight:{nonBorrowingAccount:true,capitalObservation:{configuredInitialBaseCents:100000}},brokerDiagnostics:{reads:{get_realized_pnl:{pnlSnapshot:{realized:0,tradeCount:0,checkedAt}},get_equity_orders:{collections:[{name:'orders',count:0}]},get_equity_positions:{collections:[{name:'positions',count:0}]},get_pnl_trade_history:{collections:[{name:'trades',count:0}]}}}};const s=initialShadowBrokerState(d,now);assert.equal(s.shadowOnly,true);assert.equal(s.verifiedForExecution,undefined);assert.equal(initialShadowBrokerState({...d,portfolioSnapshot:{...d.portfolioSnapshot,totalValue:2000}},now),null)});

test('coordinator submits qualifying full-hold sale only with verified fee-inclusive cost; loss stays held',async t=>{const safety=await fixture(t),calls=[];const client={async callTool(c){calls.push(c.name);if(c.name==='review_equity_order')return {structuredContent:{data:{...c.arguments,customer_approval_required:false,order_checks:{},quote_data:{symbol:'VOO'}}}};return {structuredContent:{data:{order:{id:'sell-order',ref_id:c.arguments.ref_id,side:c.arguments.side,type:c.arguments.type,quantity:c.arguments.quantity,symbol:'',state:'queued'}}}}}};const state={...empty(),verifiedForExecution:true};state.cash=900;state.state.positions=[{peakProfitCents:180,peakObservedAt:'2026-12-21T16:59:00Z',ticker:'VOO',source:'AUTO PAPER',entry:100,stop:98,target:104,shares:1,friction:0,fees:0,openedDay:'2026-12-18',opened:'2026-12-18T16:00:00Z'}];const authorize=async input=>({...await evidence(input),positionVerified:true,positionQuantity:'1',positionCostCents:10000,maximumFeesCents:10});const c=createLiveExecutionCoordinator({safety,client,enabled:true,authorize,clock:()=>now});const cycle=price=>c.cycle({account,tools,brokerState:state,config,quotes:{VOO:quote(price)}});assert.equal((await cycle(99)).status,'WAIT');assert.equal((await cycle(90)).status,'WAIT');assert.equal((await cycle(1)).status,'WAIT');assert.equal((await cycle(100)).status,'WAIT');assert.equal(calls.length,0);assert.equal((await cycle(100.95)).status,'BLOCKED');assert.equal(calls.length,0);assert.equal((await cycle(101.25)).status,'SUBMITTED_UNRECONCILED');assert.deepEqual(calls,['review_equity_order','place_equity_order']);assert.equal(state.state.positions.length,1)});

test('production readiness veto prevents sending even a mock authorized candidate',async t=>{
 const safety=await fixture(t),client={async callTool(){assert.fail('broker mutation must never be reached')}};
 const c=createLiveExecutionCoordinator({safety,client,enabled:true,authorize:evidence,clock:()=>now,getProductionReadiness:()=>({executionEnabled:false,blockers:['BROKER_CASH_RECONCILIATION_REQUIRED']})});
 const r=await c.cycle({...buyInput,account,tools,brokerState:{...empty(),verifiedForExecution:true}});
 assert.equal(r.status,'BLOCKED');assert.equal(safety.get().pendingIntents,0);
});

test('supervised mode presents a human proposal without placing or reserving an order',async t=>{
 const safety=await fixture(t),client={async callTool(){assert.fail('no broker mutation in manual mode')}};
 const c=createLiveExecutionCoordinator({safety,client,supervised:true,clock:()=>now});
 const r=await c.cycle({...buyInput,account,tools,brokerState:{...empty(),shadowOnly:true}});
 assert.equal(r.status,'AWAITING_MANUAL_APPROVAL');assert.equal(r.executionEnabled,false);assert.equal(safety.get().recordedIntents,0);
});
test('fractional limit restriction from review skips unaffordable whole share and tries next qualifying symbol',async t=>{
 const safety=await fixture(t),calls=[];
 const client={async callTool(c){calls.push(c);if(c.name==='review_equity_order'&&c.arguments.symbol==='AAPL')return {isError:true,content:[{type:'text',text:'Fractional limit orders not supported'}]};if(c.name==='review_equity_order')return {structuredContent:{data:{...c.arguments,customer_approval_required:false,order_checks:{},quote_data:{symbol:c.arguments.symbol}}}};return {structuredContent:{data:{order:{id:'fixture-order',ref_id:c.arguments.ref_id,side:c.arguments.side,type:c.arguments.type,quantity:c.arguments.quantity,symbol:'',state:'queued'}}}}}};
 const c=createLiveExecutionCoordinator({safety,client,enabled:true,authorize:evidence,clock:()=>now});
 const state={...empty(),verifiedForExecution:true,purchaseLimit:25,feeBuffer:1,maximumPositions:1};
 const r=await c.cycle({...buyInput,config:{...config,allowed:['AAPL','MSFT']},snapshots:{AAPL:{...snapshot,ticker:'AAPL'},MSFT:{...snapshot,ticker:'MSFT'}},symbols:['AAPL','MSFT'],account,tools,brokerState:state});
 assert.equal(r.status,'SUBMITTED_UNRECONCILED');assert.deepEqual(calls.map(x=>[x.name,x.arguments.symbol]),[['review_equity_order','AAPL'],['review_equity_order','MSFT'],['place_equity_order','MSFT']]);assert.match(r.fractionalRejections[0].reason,/Fractional limit orders not supported/);
});

test('standard live cap is available immediately and the fixed large-company/ETF focus list still applies',()=>{
 const state={...empty(),verifiedForExecution:true,purchaseLimit:300,feeBuffer:1,tradeStats:{buys:0,profitableRoundTrips:0}};
 const plan=planFreshIntent({...buyInput,brokerState:state,now});
 assert.equal(plan.status,'INTENT_ONLY',JSON.stringify(plan));
 const notional=Number(plan.candidate.quantity)*Number(plan.candidate.limitPrice);
 assert.ok(notional>250&&notional<=299,notional);
 const rejected=planFreshIntent({brokerState:state,config:{...config,allowed:['XYZ']},snapshots:{XYZ:{...snapshot,ticker:'XYZ'}},symbols:['XYZ'],now});
 assert.equal(rejected.candidate,null);
 const reduced=planFreshIntent({...buyInput,config:{...config,maxLoss:1},brokerState:state,now});
 assert.ok(!reduced.candidate||Number(reduced.candidate.quantity)*Number(reduced.candidate.limitPrice)<notional);
});

test('opt-in overnight planner refuses a qualifying buy and only submits a verified profitable full-share sale',async t=>{
 const night=Date.parse('2026-12-22T03:00:00Z');
 const q={...snapshot,...quote(100.5,night),marketHours:'all_day_hours',sessionIdentity:'2026-12-21:overnight:all_day_hours',bars:bars.map(b=>({...b,time:b.time+night-now}))};
 const state={...empty(),verifiedForExecution:true,nonRegularEnabled:true,purchaseLimit:300,feeBuffer:1};
 const input={...buyInput,snapshots:{VOO:q},brokerState:state,now:night};
 const plan=planFreshIntent(input);assert.equal(plan.status,'WAIT',JSON.stringify(plan));assert.equal(plan.candidate,null);assert.match(plan.reason,/SELL ONLY/);
 assert.equal(planFreshIntent({...input,snapshots:{VOO:{...q,sessionIdentity:'wrong'}}}).candidate,null);
 assert.equal(planFreshIntent({...input,brokerState:{...state,nonRegularEnabled:false}}).status,'MARKET_CLOSED');
 const safety=await fixture(t),calls=[],ts=structuredClone(tools);for(const x of ts)x.inputSchema.properties.market_hours.description='regular_hours, extended_hours, all_day_hours';
 const client={async callTool(c){calls.push(c);if(c.name==='review_equity_order')return {structuredContent:{data:{...c.arguments,customer_approval_required:false,order_checks:{},quote_data:{symbol:'VOO'}}}};return {structuredContent:{data:{order:{id:'night-order',ref_id:c.arguments.ref_id,side:c.arguments.side,type:c.arguments.type,quantity:c.arguments.quantity,state:'queued'}}}}}};
 const coordinator=createLiveExecutionCoordinator({safety,client,enabled:true,nonRegularEnabled:true,authorize:async args=>({...await evidence(args),positionVerified:true,positionQuantity:'1',positionCostCents:10000,maximumFeesCents:10}),clock:()=>night,checkBuyPrice:()=>assert.fail('Outside regular hours never evaluate a buy')});
 assert.equal((await coordinator.cycle({...input,account,tools:ts})).status,'WAIT');
 assert.equal(safety.get().recordedIntents,0);assert.equal(calls.length,0);
 const lot={peakProfitCents:180,peakObservedAt:'2026-12-22T02:59:00Z',ticker:'VOO',source:'AUTO PAPER',entry:100,stop:98,target:104,shares:1,friction:0,fees:0,openedDay:'2026-12-21',opened:'2026-12-21T16:00:00Z'};
 const held={...state,cash:900,positions:[lot],state:{...state.state,positions:[lot]}};
 const sellInput={...input,brokerState:held,quotes:{VOO:{...q,...quote(101.25,night)}}};
 assert.equal((await coordinator.cycle({...sellInput,account,tools:ts})).status,'SUBMITTED_UNRECONCILED');
 assert.equal((await coordinator.cycle({...sellInput,account,tools:ts})).status,'BLOCKED');
 assert.deepEqual(calls.map(c=>[c.arguments.side,c.arguments.market_hours]),[['sell','all_day_hours'],['sell','all_day_hours']]);
});
test('overnight held position still requires verified trailing profit and cannot sell a fraction',()=>{
 const night=Date.parse('2026-12-22T03:00:00Z'),lot={peakProfitCents:180,peakObservedAt:'2026-12-22T02:59:00Z',ticker:'VOO',source:'AUTO PAPER',entry:100,stop:98,target:104,shares:1,friction:0,fees:0,openedDay:'2026-12-21',opened:'2026-12-21T16:00:00Z'};
 const state={...empty(),verifiedForExecution:true,nonRegularEnabled:true,cash:900,positions:[lot]};state.state.positions=[lot];
 const plan=price=>planFreshIntent({brokerState:state,config,now:night,quotes:{VOO:{...quote(price,night),marketHours:'all_day_hours',sessionIdentity:'2026-12-21:overnight:all_day_hours'}}});
 assert.equal(plan(90).candidate,null);assert.equal(plan(100.8).candidate,null);assert.equal(plan(101.25).candidate.side,'SELL');lot.shares=0.5;assert.equal(plan(105).candidate,null);
});

test('unsettled funds do not cause false loss but never increase available entry capital',()=>{
 const state={...empty(),verifiedForExecution:true,cash:151,riskCash:1000.10,realized:.10,purchaseLimit:300,feeBuffer:1};
 const r=planFreshIntent({...buyInput,brokerState:state,now});
 assert.equal(r.status,'INTENT_ONLY',JSON.stringify(r));
 assert.ok(Number(r.candidate.quantity)*Number(r.candidate.limitPrice)<=149.90);
 assert.ok(Number(r.candidate.quantity)*Number(r.candidate.limitPrice)>100);
 const noCash=planFreshIntent({...buyInput,brokerState:{...state,cash:0},now});
 assert.equal(noCash.candidate,null);
});

test('30-day price memory veto skips a buy before review, reservation or placement',async t=>{
 const safety=await fixture(t),checks=[];
 const c=createLiveExecutionCoordinator({safety,enabled:true,authorize:evidence,clock:()=>now,checkBuyPrice:(ticker,price)=>{checks.push([ticker,price]);return {allowed:false,status:'SKIP',reason:'Proposed buy exceeds prior 30-day high'}},client:{callTool(){assert.fail('rejected buy must never reach broker')}}});
 const r=await c.cycle({...buyInput,account,tools,brokerState:{...empty(),verifiedForExecution:true}});
 assert.equal(r.status,'WAIT');assert.match(r.reason,/30-day price memory/);assert.equal(checks.length,1);assert.equal(safety.get().recordedIntents,0);
});
test('30-day price memory skips a rejected symbol and allows another qualified one',async t=>{
 const safety=await fixture(t),calls=[],checks=[];
 const client={async callTool(c){calls.push(c);if(c.name==='review_equity_order')return {structuredContent:{data:{...c.arguments,customer_approval_required:false,order_checks:{},quote_data:{symbol:c.arguments.symbol}}}};return {structuredContent:{data:{order:{id:'memory-order',ref_id:c.arguments.ref_id,side:c.arguments.side,type:c.arguments.type,quantity:c.arguments.quantity,state:'queued'}}}}}};
 const c=createLiveExecutionCoordinator({safety,client,enabled:true,authorize:evidence,clock:()=>now,checkBuyPrice:(ticker)=>{checks.push(ticker);return {allowed:ticker==='MSFT',reason:'30-day test'}}});
 const r=await c.cycle({...buyInput,config:{...config,allowed:['AAPL','MSFT']},snapshots:{AAPL:snapshot,MSFT:snapshot},symbols:['AAPL','MSFT'],account,tools,brokerState:{...empty(),verifiedForExecution:true}});
 assert.equal(r.status,'SUBMITTED_UNRECONCILED');assert.deepEqual(checks,['AAPL','MSFT']);assert.deepEqual(calls.map(x=>x.arguments.symbol),['MSFT','MSFT']);
});
test('missing price memory never interrupts a qualifying sell',async t=>{
 const safety=await fixture(t),calls=[];
 const client={async callTool(c){calls.push(c);if(c.name==='review_equity_order')return {structuredContent:{data:{...c.arguments,customer_approval_required:false,order_checks:{},quote_data:{symbol:'VOO'}}}};return {structuredContent:{data:{order:{id:'mem-sell',ref_id:c.arguments.ref_id,side:c.arguments.side,type:c.arguments.type,quantity:c.arguments.quantity,state:'queued'}}}}}};
 const state={...empty(),verifiedForExecution:true,cash:900};state.state.positions=[{peakProfitCents:180,peakObservedAt:'2026-12-21T16:59:00Z',ticker:'VOO',source:'AUTO PAPER',entry:100,stop:98,target:104,shares:1,friction:0,fees:0,openedDay:'2026-12-18',opened:'2026-12-18T16:00:00Z'}];
 const c=createLiveExecutionCoordinator({safety,client,enabled:true,authorize:async input=>({...await evidence(input),positionVerified:true,positionQuantity:'1',positionCostCents:10000,maximumFeesCents:0}),clock:()=>now,checkBuyPrice:()=>assert.fail('sell must not query entry filter')});
 const r=await c.cycle({account,tools,brokerState:state,config,quotes:{VOO:quote(101.25)}});
 assert.equal(r.status,'SUBMITTED_UNRECONCILED');assert.deepEqual(calls.map(x=>x.arguments.side),['sell','sell']);
});
test('fractional limit rejection offers dollar-market review but never places a market order',async t=>{
 const safety=await fixture(t),calls=[];
 const ts=structuredClone(tools);ts[0].inputSchema.properties.dollar_amount={type:'string'};
 const client={async callTool(c){calls.push(c);if(c.arguments.type==='limit')return {isError:true,content:[{type:'text',text:'Fractional limit orders take whole shares only; use a market order for a fractional quantity'}]};assert.equal(c.name,'review_equity_order');return {structuredContent:{data:{...c.arguments,customer_approval_required:false,order_checks:{},quote_data:{ask_price:'100.50'}}}}}};
 const c=createLiveExecutionCoordinator({safety,client,enabled:true,authorize:evidence,clock:()=>now});
 const state={...empty(),verifiedForExecution:true,purchaseLimit:25,feeBuffer:1,maximumPositions:1};
 const r=await c.cycle({...buyInput,account,tools:ts,brokerState:state});
 assert.equal(r.status,'WAIT');assert.equal(r.fractionalRejections[0].fractionalAlternative.status,'REVIEW_ONLY');
 assert.deepEqual(calls.map(x=>[x.name,x.arguments.type]),[['review_equity_order','limit'],['review_equity_order','market']]);
 assert.equal(safety.get().recordedIntents,0);
});
test('explicitly armed fractional fallback reviews and places one dollar market order after limit rejection',async t=>{
 const safety=await fixture(t),calls=[];
 const ts=structuredClone(tools);for(const t of ts)t.inputSchema.properties.dollar_amount={type:'string'};
 const client={async callTool(c){calls.push(c);if(c.arguments.type==='limit')return {isError:true,content:[{type:'text',text:'Fractional limit orders take whole shares only'}]};if(c.name==='review_equity_order')return {structuredContent:{data:{...c.arguments,customer_approval_required:false,order_checks:{},quote_data:{symbol:'VOO',state:'active',has_traded:true,bid_price:'100.49',ask_price:'100.50',venue_bid_time:new Date(now).toISOString(),venue_ask_time:new Date(now).toISOString(),venue_last_trade_time:new Date(now).toISOString()}}}};return {structuredContent:{data:{order:{id:'market-1',type:'market',symbol:'VOO',side:'buy',dollar_based_amount:c.arguments.dollar_amount,state:'queued'}}}}}};
 const c=createLiveExecutionCoordinator({safety,client,enabled:true,authorize:evidence,clock:()=>now,allowFractionalMarket:true});
 const state={...empty(),verifiedForExecution:true,purchaseLimit:25,feeBuffer:1,maximumPositions:1};
 const r=await c.cycle({...buyInput,account,tools:ts,brokerState:state});assert.equal(r.status,'SUBMITTED_UNRECONCILED',JSON.stringify(r));assert.equal(r.orderType,'market');
 assert.deepEqual(calls.map(x=>[x.name,x.arguments.type]),[['review_equity_order','limit'],['review_equity_order','market'],['place_equity_order','market']]);
 assert.equal(safety.get().pendingIntents,1);assert.equal((await c.cycle({...buyInput,account,tools:ts,brokerState:state})).status,'BLOCKED');assert.equal(calls.length,3);
});

test('Alphabet never enters or re-enters even with an otherwise qualifying signal and legacy allowed config',()=>{
 const cfg={...config,allowed:['GOOGL','GOOG','VOO']};
 for(const ticker of ['GOOGL','GOOG']){
  const brokerState={...empty(),verifiedForExecution:true};
  assert.equal(planFreshIntent({brokerState,config:cfg,symbols:[ticker],snapshots:{[ticker]:{...snapshot,ticker}},now}).candidate,null);
 }
 const v=planFreshIntent({brokerState:{...empty(),verifiedForExecution:true},config:cfg,symbols:['VOO'],snapshots:{VOO:snapshot},now});assert.equal(v.candidate?.ticker,'VOO');
});
test('live planner exits existing GOOGL independent of entry symbols, with unchanged trailing floor',()=>{
 const holding={peakProfitCents:180,peakObservedAt:'2026-12-21T16:59:00Z',ticker:'GOOGL',source:'AUTO PAPER',entry:100,stop:98,target:104,shares:1,friction:0,fees:0,openedDay:'2026-12-18',opened:'2026-12-18T16:00:00Z'};
 const brokerState={...empty(),verifiedForExecution:true,cash:900,positions:[holding]};brokerState.state.positions=[holding];
 const plan=price=>planFreshIntent({brokerState,config,now,quotes:{GOOGL:quote(price)},symbols:['VOO']});
 assert.equal(plan(99).candidate,null);assert.equal(plan(100.89).candidate,null);
 assert.equal(plan(101.30).candidate,null);assert.equal(plan(101.25).candidate?.side,'SELL');assert.equal(plan(101.25).candidate?.ticker,'GOOGL');assert.equal(brokerState.state.positions.length,1);
});
