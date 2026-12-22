import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {createLiveSafety} from './live-safety.mjs';
import {createLiveOrderGateway} from './live-order-gateway.mjs';
import {normalizeBrokerOrder} from './live-order-contract.mjs';
const now=Date.parse('2026-12-22T18:45:00Z'),iso=new Date(now).toISOString();
const account={account_number:'mock-account',type:'limited_margin',agentic_allowed:true,brokerage_account_type:'individual',management_type:'self_directed',state:'active',deactivated:false,permanently_deactivated:false};
const accountKey=createHash('sha256').update(account.account_number).digest('hex').slice(0,32);
const candidate={ticker:'MSFT',side:'BUY',quantity:'0.650000',limitPrice:'459.00',stopPrice:'455.00',signalKey:'BUY-123'};
const tools=['review_equity_order','place_equity_order'].map(name=>({name,inputSchema:{type:'object',required:['symbol','side','type'],properties:Object.fromEntries(['account_number','symbol','side','type','quantity','limit_price','dollar_amount','time_in_force','market_hours',...(name==='place_equity_order'?['ref_id']:[])].map(k=>[k,{type:'string'}]))}}));
const evidence=async({account,candidate,now})=>({verified:true,accountNumber:account.account_number,...candidate,checkedAt:now,ordersReconciled:true,noBorrowing:true,feesVerified:true,maximumFeesCents:100,signalVerified:true,reentryVerified:true,fundingVerified:true,settlementVerified:true,fundedBaseCents:100000,settledCashCents:100000,unleveragedBuyingPowerCents:100000,pendingBuyCents:0,realizedNetProfitCents:0,positionVerified:true,positionQuantity:candidate.quantity,positionCostCents:28000});
const quote={symbol:'MSFT',state:'active',has_traded:true,bid_price:'458.98',ask_price:'459.00',venue_bid_time:iso,venue_ask_time:iso,venue_last_trade_time:iso};
async function fixture(t,{allow=true,review={},authorize=evidence,clock=()=>now,timeout=false}={}){
 const dir=pathToFileURL((await mkdtemp(tmpdir()+'/lion-market-'))+'/');t.after(()=>rm(dir,{recursive:true,force:true}));const safety=await createLiveSafety(dir),calls=[];
 const client={async callTool(c){calls.push(c);if(c.name==='review_equity_order')return {structuredContent:{data:{...c.arguments,customer_approval_required:false,order_checks:{},quote_data:quote,...review}}};if(timeout)throw Error('timeout');return {structuredContent:{data:{order:{id:'broker-market',ref_id:c.arguments.ref_id,side:c.arguments.side,type:'market',symbol:c.arguments.symbol,quantity:'0.640000',dollar_based_amount:c.arguments.dollar_amount,state:'queued'}}}}}};
 const gateway=createLiveOrderGateway({client,safety,enabled:true,authorize,clock,allowFractionalMarket:allow,nonRegularEnabled:true});
 return {dir,safety,calls,gateway,submit:(c=candidate,ts=tools)=>gateway.submit({account,tools:ts,candidate:c,marketFallback:true,maxSpread:.2})};
}
test('dollar market buy under $300 uses review, durable reservation and exactly one placement',async t=>{
 const {dir,safety,calls,submit}=await fixture(t);assert.equal((await submit()).status,'SUBMITTED_UNRECONCILED');
 assert.equal(calls.length,2);for(const c of calls){assert.equal(c.arguments.type,'market');assert.equal(c.arguments.dollar_amount,'298.35');assert.equal(c.arguments.quantity,undefined);assert.equal(c.arguments.limit_price,undefined)}
 const j=JSON.parse(await readFile(new URL('live-safety.json',dir)));assert.equal(j.orders[0].orderType,'market');assert.equal(j.orders[0].maxDebitCents,29935);assert.equal(safety.get().pendingIntents,1);
 assert.equal((await submit()).status,'BLOCKED');assert.equal(calls.filter(c=>c.name==='place_equity_order').length,1);
});
test('market fallback denies unarmed, nonregular, stale and costly quotes, approval or depleted buying power',async t=>{
 for(const overrides of [{allow:false},{clock:()=>Date.parse('2026-12-22T23:00:00Z')},{review:{quote_data:{...quote,venue_ask_time:'2026-12-22T18:44:00Z'}}},{review:{quote_data:{...quote,ask_price:'459.01'}}},{review:{quote_data:{...quote,bid_price:'450'}}},{review:{customer_approval_required:true}},{authorize:async i=>({...await evidence(i),settledCashCents:100,unleveragedBuyingPowerCents:100})}]){
  const f=await fixture(t,overrides);assert.equal((await f.submit()).status,'BLOCKED');assert.ok(f.calls.every(c=>c.name==='review_equity_order'));assert.equal(f.safety.get().recordedIntents,0);
 }
});
test('market timeout remains unresolved and cannot duplicate placement',async t=>{
 const f=await fixture(t,{timeout:true});assert.equal((await f.submit()).status,'UNKNOWN');assert.equal(f.safety.get().pendingIntents,1);assert.equal((await f.submit()).status,'BLOCKED');assert.equal(f.calls.filter(c=>c.name==='place_equity_order').length,1);
});
const wrap=o=>({structuredContent:{data:{orders:[o]}}});
function row(i,{state='filled',quantity='0.64',fills=[{id:'one',quantity:'0.64',price:'466.00',fees:'0',timestamp:new Date().toISOString()}],...over}={}){
 return {id:'broker-market',agent_initiated:true,ref_id:i.localId,created_at:i.createdAt,symbol:i.ticker,side:i.side.toLowerCase(),type:'market',state,quantity:'0.64',dollar_based_amount:i.dollarAmount,cumulative_quantity:quantity,fees:'0',executions:fills,...over};
}
async function reserve(t,extra={}){
 const f=await fixture(t);const i=await f.safety.reserve({...candidate,accountKey,orderType:'market',dollarAmount:'298.35',maxDebitCents:29935,...extra});return {...f,i};
}
test('market buy uses real broker quantity and accepts slippage, reconciles partial fill across restart',async t=>{
 const {dir,safety,i}=await reserve(t);const partial={id:'one',quantity:'0.3',price:'466.00',fees:'0',timestamp:new Date().toISOString()};
 const p=row(i,{state:'partially_filled',quantity:'0.3',fills:[partial]});
 assert.equal((await safety.reconcileBrokerRead({accountNumber:account.account_number,result:wrap(p)})).status,'UNRESOLVED');
 const restored=await createLiveSafety(dir);assert.equal(restored.get().storageHealthy,true);
 const full=row(i,{fills:[partial,{id:'two',quantity:'0.34',price:'466.00',fees:'0',timestamp:new Date().toISOString()}]});
 assert.equal((await restored.reconcileBrokerRead({accountNumber:account.account_number,result:wrap(full)})).status,'RECONCILED');
 const final=await createLiveSafety(dir);const h=final.accountHistory(account.account_number,wrap(full));assert.equal(h[0].brokerQuantity,'0.64');assert.equal(h[0].cumulativeQuantity,'0.64');assert.equal(h[0].executions[0].price,'466.00');assert.equal(final.get().emergencyStopped,false);
});
test('market reconciliation allows changed reference but refuses mismatched dollar amount; actual breach records fill and stops',async t=>{
 const {safety,i}=await reserve(t);assert.equal(normalizeBrokerOrder(wrap(row(i,{ref_id:'other'})),i,account.account_number)?.status,'FILLED');assert.equal(normalizeBrokerOrder(wrap(row(i,{dollar_based_amount:'200.00'})),i,account.account_number),null);
 const breached=row(i,{fills:[{id:'one',quantity:'0.64',price:'500.00',fees:'0',timestamp:new Date().toISOString()}]});
 assert.equal((await safety.reconcileBrokerRead({accountNumber:account.account_number,result:wrap(breached)})).status,'RECONCILED');assert.equal(safety.get().emergencyStopped,true);assert.equal(safety.get().pendingIntents,0);assert.ok(safety.get().events.some(e=>e.type==='MARKET_BUDGET_BREACH'));
});
test('fractional market sell uses exact share quantity; lower fill price is recorded honestly',async t=>{
 const {safety,i}=await reserve(t,{side:'SELL',quantity:'0.64',limitPrice:'460.00',stopPrice:undefined,exitReason:'PROFIT_TAKING',dollarAmount:undefined,maxDebitCents:undefined});
 const actual=row(i,{fills:[{id:'sale',quantity:'0.64',price:'450.00',fees:'0',timestamp:new Date().toISOString()}]});
 assert.equal((await safety.reconcileBrokerRead({accountNumber:account.account_number,result:wrap(actual)})).status,'RECONCILED');assert.equal(safety.get().pendingIntents,0);
});
test('verified full fractional position can request a market profit-taking sell, never stop-loss',async t=>{
 const {normalizeBrokerPositions}=await import('./live-position-contract.mjs');
 const p=normalizeBrokerPositions({structuredContent:{data:{positions:[{symbol:'MSFT',type:'long',quantity:'0.64',shares_available_for_sells:'0.64',shares_held_for_sells:'0',shares_held_for_options_events:'0',average_buy_price:'437.50'}]}}},account.account_number).positions[0];
 assert.equal(p.blockedForFullSale,false);
 const c={ticker:p.ticker,side:'SELL',quantity:p.availableQuantity,limitPrice:'458.90',signalKey:'SELL-123',exitReason:'PROFIT_TAKING'};
 const f=await fixture(t,{authorize:async i=>({...await evidence(i),positionQuantity:p.quantity,positionVerified:!p.blockedForFullSale})});
 assert.equal((await f.submit({...c,exitReason:'STOP_LOSS'})).status,'BLOCKED');assert.equal(f.calls.length,0);
 assert.equal((await f.submit(c)).status,'SUBMITTED_UNRECONCILED');
 assert.deepEqual(f.calls.map(x=>[x.name,x.arguments.type,x.arguments.quantity]),[['review_equity_order','market','0.64'],['place_equity_order','market','0.64']]);
});
