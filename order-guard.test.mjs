import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSimulatedOrderGuard} from './order-guard.mjs';
const accountId='sim-account',now=1797609600000;
function makeBroker({cash=100000,positions={AAPL:1000000},result='ACCEPTED',timeout=false,missing=false,wrongAccount=false}={}){
 const orders=new Map();let calls=0;
 const broker={mode:'SIMULATION',snapshot:async()=>({accountId,buyingPowerCents:cash,positions:{...positions},asOf:now}),async submit(x){
  calls++;const fill=result==='FILLED'?x.quantityMicros:result==='PARTIAL'?Math.floor(x.quantityMicros/2):0;
  const order={accountId:wrongAccount?'other':accountId,clientOrderId:x.clientOrderId,orderId:'order-'+calls,status:result,filledQuantityMicros:fill};
  orders.set(x.clientOrderId,order);
  if(fill){if(x.side==='BUY'){cash-=Math.ceil(fill*x.limitPriceCents/1000000);positions[x.symbol]=(positions[x.symbol]??0)+fill}else{positions[x.symbol]-=fill;cash+=Math.floor(fill*x.limitPriceCents/1000000)}}
  if(timeout)throw Error('simulated timeout after acceptance');return order
 },findOrder:async({clientOrderId})=>missing?null:orders.get(clientOrderId)??null};
 return {broker,orders,calls:()=>calls};
}
const buy=(overrides={})=>({accountId,intentId:'bar-1',symbol:'AAPL',side:'BUY',quantityMicros:1000000,limitPriceCents:60000,...overrides});
async function fixture(t,opts={}){
 const directory=await mkdtemp(join(tmpdir(),'lion-order-guard-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const mock=makeBroker(opts);
 const create=()=>createSimulatedOrderGuard({directory,accountId,broker:mock.broker,clock:()=>now});
 return {directory,...mock,create,guard:create()};
}
test('10 repeated buy signals produce one broker submission',async t=>{
 const x=await fixture(t);
 const results=await Promise.all(Array.from({length:10},()=>x.guard.submit(buy())));
 assert.equal(x.calls(),1);assert.equal(results.filter(r=>r.decision==='SUBMITTED').length,1);
 assert.equal((await x.guard.submit(buy())).reason,'DUPLICATE_INTENT');
});
test('same intent persists after a completed fill and restart',async t=>{
 const x=await fixture(t,{result:'FILLED'});await x.guard.submit(buy());
 assert.equal((await x.create().submit(buy())).reason,'DUPLICATE_INTENT');assert.equal(x.calls(),1);
});
test('timeout after broker accepts does not replay and reconciles on restart',async t=>{
 const x=await fixture(t,{timeout:true});const first=await x.guard.submit(buy());
 assert.equal(first.decision,'UNKNOWN');assert.equal((await x.create().submit(buy())).reason,'DUPLICATE_INTENT');
 assert.equal((await x.create().submit(buy({symbol:'MSFT',intentId:'bar-2'}))).reason,'UNRESOLVED_ORDER');
 const r=await x.create().reconcile();assert.equal(r.unresolved,0);assert.equal(r.orders[0].status,'ACCEPTED');assert.equal(x.calls(),1);
});
test('no order found does not prove safe to retry',async t=>{
 const x=await fixture(t,{timeout:true,missing:true});await x.guard.submit(buy());
 assert.equal((await x.create().reconcile()).unresolved,1);
 assert.equal((await x.create().submit(buy({symbol:'MSFT',intentId:'bar-2'}))).reason,'UNRESOLVED_ORDER');assert.equal(x.calls(),1);
});
test('partial fills prevent replacement order and retain filled quantity',async t=>{
 const x=await fixture(t,{result:'PARTIAL'});const r=await x.guard.submit(buy());
 assert.equal(r.order.filledQuantityMicros,500000);assert.equal((await x.create().submit(buy({intentId:'bar-2'}))).reason,'SYMBOL_ORDER_IN_FLIGHT');
 assert.equal((await x.guard.reconcile()).orders[0].filledQuantityMicros,500000);assert.equal(x.calls(),1);
});
test('same SELL signal repeatedly cannot oversell',async t=>{
 const x=await fixture(t,{result:'FILLED'});const sell=buy({side:'SELL',intentId:'position-exit'});
 await x.guard.submit(sell);assert.equal((await x.guard.submit(sell)).reason,'DUPLICATE_INTENT');
 assert.equal((await x.guard.submit({...sell,intentId:'another-exit'})).reason,'INSUFFICIENT_POSITION');assert.equal(x.calls(),1);
});
test('two simultaneous distinct $600 buys cannot consume $1000 buying power',async t=>{
 const x=await fixture(t);const second=buy({symbol:'MSFT',intentId:'bar-2'});
 await Promise.all([x.guard.submit(buy()),x.create().submit(second)]);
 const accepted=(await x.guard.journal()).orders[0];const other=accepted.symbol==='AAPL'?second:buy();
 assert.equal((await x.guard.submit(other)).reason,'INSUFFICIENT_BUYING_POWER');assert.equal(x.calls(),1);
});
test('stale snapshot and wrong account both fail closed',async t=>{
 const x=await fixture(t);
 x.broker.snapshot=async()=>({accountId,buyingPowerCents:100000,positions:{},asOf:now-6000});
 assert.equal((await x.guard.submit(buy())).reason,'UNVERIFIED_SNAPSHOT');assert.equal(x.calls(),0);
 await assert.rejects(x.guard.submit(buy({accountId:'Roth-IRA'})),/unauthorized/);
});
test('wrong broker account response blocks additional orders',async t=>{
 const x=await fixture(t,{wrongAccount:true});assert.equal((await x.guard.submit(buy())).decision,'UNKNOWN');
 assert.equal((await x.guard.submit(buy({symbol:'MSFT',intentId:'bar-2'}))).reason,'UNRESOLVED_ORDER');assert.equal(x.calls(),1);
});
test('journal corruption and abandoned lock fail closed',async t=>{
 const x=await fixture(t);await writeFile(join(x.directory,'order-journal.json'),'invalid');
 await assert.rejects(x.guard.submit(buy()));assert.equal(x.calls(),0);
 await mkdir(join(x.directory,'order-journal.lock'));assert.equal((await x.guard.submit(buy())).reason,'JOURNAL_LOCKED');assert.equal(x.calls(),0);
});
test('pending SUBMITTING journal from interrupted process never resubmits',async t=>{
 const x=await fixture(t);await x.guard.submit(buy());
 const file=join(x.directory,'order-journal.json'),s=JSON.parse(await readFile(file,'utf8'));
 s.orders[0].status='SUBMITTING';await writeFile(file,JSON.stringify(s));
 assert.equal((await x.create().submit(buy())).reason,'DUPLICATE_INTENT');
 assert.equal((await x.create().reconcile()).orders[0].status,'ACCEPTED');assert.equal(x.calls(),1);
});
test('same intent with different quantity is blocked; no overwrite',async t=>{
 const x=await fixture(t);await x.guard.submit(buy());
 assert.equal((await x.guard.submit(buy({quantityMicros:2000000}))).reason,'INTENT_MISMATCH');assert.equal(x.calls(),1);
});
test('a non-simulation broker cannot initialize this module',()=>{
 assert.throws(()=>createSimulatedOrderGuard({directory:'.',accountId,broker:{mode:'LIVE'}}),/Simulation broker/);
});
