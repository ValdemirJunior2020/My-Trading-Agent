import test from 'node:test';import assert from 'node:assert/strict';import {createLiveOrderGateway} from './live-order-gateway.mjs';
const fields=['account_number','symbol','side','type','quantity','limit_price','time_in_force','market_hours'];
const tools=['review_equity_order','place_equity_order'].map(name=>({name,inputSchema:{type:'object',required:['symbol','side','type'],properties:Object.fromEntries((name==='place_equity_order'?[...fields,'ref_id']:fields).map(k=>[k,{type:'string'}]))}}));
const account={account_number:'PRIVATE',type:'cash',agentic_allowed:true,brokerage_account_type:'individual',management_type:'self_directed',state:'active',deactivated:false,permanently_deactivated:false};
const candidate={ticker:'VOO',side:'BUY',quantity:'0.01',limitPrice:'650.00',signalKey:'test-bar'};
const time=Date.parse('2026-12-21T15:00:00Z');
const mock=({approval=false,warning=false,error=false,auth=true,enabled=true,nonRegularEnabled=false,clock=()=>time}={})=>{
 const calls=[],records=[];
 const safety={get:()=>({storageHealthy:true,emergencyStopped:false}),reserve:async()=>{records.push('RESERVED');return {key:'intent',localId:'fixture-ref'}},reconcile:async(k,s)=>records.push(s),acknowledge:async()=>{records.push('SUBMITTED');return true}};
 const client={async callTool(c){calls.push(c);if(c.name==='review_equity_order')return {structuredContent:{data:{...c.arguments,customer_approval_required:approval,order_checks:warning?{warning:true}:{},quote_data:{symbol:'VOO'}}}};if(error)throw Error('timeout');return {structuredContent:{data:{}}}}};
 return {gateway:createLiveOrderGateway({enabled,client,safety,authorize:async({account,candidate,now})=>auth?{verified:true,accountNumber:account.account_number,ticker:candidate.ticker,side:candidate.side,quantity:candidate.quantity,limitPrice:candidate.limitPrice,checkedAt:now,noBorrowing:true,ordersReconciled:true,feesVerified:true,maximumFeesCents:0,signalVerified:true,reentryVerified:true,fundingVerified:true,settlementVerified:true,fundedBaseCents:100000,settledCashCents:100000,unleveragedBuyingPowerCents:100000,pendingBuyCents:0,realizedNetProfitCents:0,positionVerified:true,positionQuantity:candidate.quantity,positionCostCents:26000}:null,clock,nonRegularEnabled}),calls,records};
};
function run(g){return g.submit({account,tools,candidate,now:time})}
test('disabled or unauthorized gateway never calls review or place',async()=>{for(const m of [mock({enabled:false}),mock({auth:false})]){assert.equal((await run(m.gateway)).status,'BLOCKED');assert.equal(m.calls.length,0)}});
test('approval flag and warnings block placement',async()=>{for(const m of [mock({approval:true}),mock({warning:true})]){assert.equal((await run(m.gateway)).status,'BLOCKED');assert.deepEqual(m.calls.map(c=>c.name),['review_equity_order']);assert.equal(m.records.length,0)}});
test('candidate only uses explicit quantity and limit price, no market orders',async()=>{const m=mock();const r=await m.gateway.submit({account,tools,candidate:{...candidate,limitPrice:'0'},now:time});assert.equal(r.status,'BLOCKED');assert.equal(m.calls.length,0)});

test('clear mock review reserves a durable reference before one placement and does not claim a fill',async()=>{const m=mock();const r=await run(m.gateway);assert.deepEqual(m.calls.map(c=>c.name),['review_equity_order','place_equity_order']);assert.deepEqual(m.records,['RESERVED','SUBMITTED']);assert.equal(m.calls[1].arguments.ref_id,'fixture-ref');assert.equal(r.status,'SUBMITTED_UNRECONCILED');assert.equal(r.submitted,null)});
test('placement timeout leaves unknown, without retry',async()=>{const m=mock({error:true});const r=await run(m.gateway);assert.equal(m.calls.length,2);assert.deepEqual(m.records,['RESERVED','UNKNOWN']);assert.equal(r.status,'UNKNOWN')});


test('margin account is blocked without contacting broker',async()=>{const m=mock();assert.equal((await m.gateway.submit({account:{...account,type:'margin'},tools,candidate})).status,'BLOCKED');assert.equal(m.calls.length,0)});


test('limited margin account with verified no-borrowing evidence reaches simulated broker review',async()=>{const m=mock();const r=await m.gateway.submit({account:{...account,type:'limited_margin'},tools,candidate});assert.equal(r.status,'SUBMITTED_UNRECONCILED');assert.equal(m.calls.length,2)});


const extendedTools=structuredClone(tools);for(const t of extendedTools)t.inputSchema.properties.market_hours.description='regular_hours, extended_hours, all_day_hours';
const overnight=Date.parse('2026-12-22T02:00:00Z');
const overnightCandidate={...candidate,ticker:'AMZN',side:'SELL',exitReason:'PROFIT_TAKING',quantity:'1',limitPrice:'269.00',marketHours:'all_day_hours',sessionIdentity:'2026-12-21:overnight:all_day_hours'};
test('overnight gateway requires explicit opt-in, current session, whole share and advertised schema',async()=>{
 for(const [flag,c,ts] of [[false,overnightCandidate,extendedTools],[true,{...overnightCandidate,quantity:'0.5'},extendedTools],[true,{...overnightCandidate,sessionIdentity:'old'},extendedTools],[true,overnightCandidate,tools]]){
  const m=mock({nonRegularEnabled:flag,clock:()=>overnight});assert.equal((await m.gateway.submit({account,tools:ts,candidate:c})).status,'BLOCKED');assert.equal(m.calls.length,0);
 }
 const m=mock({nonRegularEnabled:true,clock:()=>overnight});assert.equal((await m.gateway.submit({account,tools:extendedTools,candidate:overnightCandidate})).status,'SUBMITTED_UNRECONCILED');
 assert.deepEqual(m.calls.map(c=>[c.name,c.arguments.market_hours,c.arguments.type,c.arguments.quantity]),[['review_equity_order','all_day_hours','limit','1'],['place_equity_order','all_day_hours','limit','1']]);
});
test('human approval and unverified risk still block overnight placement',async()=>{
 for(const opts of [{approval:true},{auth:false}]){
  const m=mock({...opts,nonRegularEnabled:true,clock:()=>overnight});assert.equal((await m.gateway.submit({account,tools:extendedTools,candidate:overnightCandidate})).status,'BLOCKED');assert.equal(m.records.length,0);
 }
});


test('nonregular BUY cannot reach review or reservation in any enabled segment',async()=>{
 for(const [stamp,marketHours,sessionIdentity] of [
  ['2026-12-21T12:00:00Z','extended_hours','2026-12-21:pre:extended_hours'],
  ['2026-12-21T21:00:00Z','extended_hours','2026-12-21:post:extended_hours'],
  ['2026-12-22T02:00:00Z','all_day_hours','2026-12-21:overnight:all_day_hours']]){
  const m=mock({nonRegularEnabled:true,clock:()=>Date.parse(stamp)});
  const c={...overnightCandidate,side:'BUY',marketHours,sessionIdentity};
  const result=await m.gateway.submit({account,tools:extendedTools,candidate:c});
  assert.equal(result.status,'BLOCKED');assert.match(result.reason,/SELL ONLY/);
  assert.deepEqual(m.calls,[]);assert.deepEqual(m.records,[]);
 }
});
test('unprofitable overnight sell cannot reach review',async()=>{
 const m=mock({nonRegularEnabled:true,clock:()=>overnight});
 const r=await m.gateway.submit({account,tools:extendedTools,candidate:{...overnightCandidate,limitPrice:'260.89'}});
 assert.equal(r.status,'BLOCKED');assert.deepEqual(m.calls,[]);assert.deepEqual(m.records,[]);
});

test('overnight exit must be profit-taking, not a stop-loss or manual liquidation intent',async()=>{
 for(const exitReason of ['STOP_LOSS',undefined]){
  const m=mock({nonRegularEnabled:true,clock:()=>overnight});
  assert.equal((await m.gateway.submit({account,tools:extendedTools,candidate:{...overnightCandidate,exitReason}})).status,'BLOCKED');
  assert.deepEqual(m.calls,[]);assert.deepEqual(m.records,[]);
 }
});

test('GOOGL buy is blocked before broker calls even with approved mock evidence; only verified profitable sell passes',async()=>{
 for(const ticker of ['GOOGL','GOOG']){
  const m=mock();const r=await m.gateway.submit({account,tools,candidate:{...candidate,ticker,quantity:'1',limitPrice:'270.00'}});
  assert.equal(r.status,'BLOCKED');assert.deepEqual(m.calls,[]);assert.deepEqual(m.records,[]);
 }
 for(const [price,expected] of [['259.00','BLOCKED'],['270.00','SUBMITTED_UNRECONCILED']]){
  const m=mock();const r=await m.gateway.submit({account,tools,candidate:{...candidate,ticker:'GOOGL',side:'SELL',quantity:'1',limitPrice:price,exitReason:'PROFIT_TAKING'}});
  assert.equal(r.status,expected);assert.deepEqual(m.calls.map(c=>c.arguments.side),expected==='BLOCKED'?[]:['sell','sell']);
 }
});
test('GOOGL remains eligible for a verified profitable whole-share overnight limit sell',async()=>{
 const m=mock({nonRegularEnabled:true,clock:()=>overnight});
 const r=await m.gateway.submit({account,tools:extendedTools,candidate:{...overnightCandidate,ticker:'GOOGL',limitPrice:'270.00'}});
 assert.equal(r.status,'SUBMITTED_UNRECONCILED');assert.deepEqual(m.calls.map(c=>c.arguments.symbol),['GOOGL','GOOGL']);
});
