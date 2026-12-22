import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {mkdtemp,rm,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {pathToFileURL} from 'node:url';import {createLiveSafety} from './live-safety.mjs';import {normalizeAcknowledgment,normalizeBrokerOrder} from './live-order-contract.mjs';
const accountNumber='fixture-account',accountKey=createHash('sha256').update(accountNumber).digest('hex').slice(0,32);const candidate={accountKey,ticker:'VOO',side:'BUY',signalKey:'bar-1',quantity:'0.500000',limitPrice:'100.00'};
const wrap=orders=>({structuredContent:{data:{orders}}});const ack=(i,over={})=>({structuredContent:{data:{order:{id:'fixture-order',ref_id:i.localId,side:'buy',type:'limit',symbol:'',quantity:i.quantity,state:'queued',...over}}}});
const fill=(i,{state='filled',quantity='0.5',executions=null,...over}={})=>({id:'fixture-order',symbol:i.ticker,side:'buy',type:'limit',state,quantity:i.quantity,cumulative_quantity:quantity,price:i.limitPrice,fees:'0.00',executions:executions??(quantity==='0'?[]:[{id:'fill-1',price:'100',quantity,timestamp:new Date(Date.now()-1).toISOString(),fees:'0.00'}]),...over});
async function fixture(t){const p=await mkdtemp(tmpdir()+'/lion-reconcile-');t.after(()=>rm(p,{recursive:true,force:true}));const dir=pathToFileURL(p+'/'),s=await createLiveSafety(dir),i=await s.reserve(candidate);return {dir,s,i}}
test('acknowledgment binds returned broker ID despite changed reference without claiming a fill',async t=>{const {s,i}=await fixture(t);assert.equal(normalizeAcknowledgment(ack(i),i,accountNumber).brokerOrderId,'fixture-order');assert.equal(await s.acknowledge(i.key,ack(i,{ref_id:'wrong'}),accountNumber),true);assert.equal(s.get().pendingIntents,1);assert.equal(await s.acknowledge(i.key,ack(i),accountNumber),true);assert.equal(s.get().pendingIntents,1)});
test('partial order and subsequent fills reconcile across actual journal restart',async t=>{let {dir,s,i}=await fixture(t);await s.acknowledge(i.key,ack(i),accountNumber);const partial=fill(i,{state:'partially_filled',quantity:'0.2'});assert.equal((await s.reconcileBrokerRead({accountNumber,result:wrap([partial])})).status,'UNRESOLVED');s=await createLiveSafety(dir);await assert.rejects(s.reserve({...candidate,signalKey:'other',ticker:'NVDA'}),/Unresolved/);const full=fill(i,{executions:[...partial.executions,{id:'fill-2',price:'99',quantity:'0.3',timestamp:new Date().toISOString(),fees:'0.00'}]});assert.equal((await s.reconcileBrokerRead({accountNumber,result:wrap([full])})).status,'RECONCILED');assert.equal(s.get().pendingIntents,0);await assert.rejects(s.reserve(candidate),/Duplicate/);const j=JSON.parse(await readFile(new URL('live-safety.json',dir),'utf8'));assert.equal(j.orders[0].status,'FILLED');assert.equal(j.orders[0].executions.length,2);assert.ok(!JSON.stringify(s.get()).includes('fixture-order'))});
test('timeout requires unique agent order after reservation; absence or ticker match alone never clears',async t=>{let {s,i}=await fixture(t);await s.reconcile(i.key,'UNKNOWN');for(const rows of [[],[fill(i)],[fill(i,{ref_id:'wrong'})]])assert.equal((await s.reconcileBrokerRead({accountNumber,result:wrap(rows)})).unresolved,1);assert.equal((await s.reconcileBrokerRead({accountNumber,result:wrap([fill(i,{ref_id:"different",agent_initiated:true,created_at:i.createdAt})])})).status,'RECONCILED')});
test('rejects duplicate records, wrong economics, impossible fill or foreign scope',async t=>{const {s,i}=await fixture(t);await s.acknowledge(i.key,ack(i),accountNumber);const linked={...i,brokerOrderId:'fixture-order'};const good=fill(i);for(const rows of [[good,good],[{...good,price:'200'}],[{...good,side:'sell'}],[{...good,cumulative_quantity:'0.1'}],[{...good,account_number:'other'}],[{...good,executions:[{...good.executions[0],price:'101'}]}]])assert.equal(normalizeBrokerOrder(wrap(rows),linked,accountNumber),null);assert.equal(s.get().pendingIntents,1)});
test('cancelled partial fill preserves executions and cannot erase a prior partial',async t=>{const {s,i}=await fixture(t);await s.acknowledge(i.key,ack(i),accountNumber);const p=fill(i,{state:'partially_filled',quantity:'0.2'});await s.reconcileBrokerRead({accountNumber,result:wrap([p])});assert.equal((await s.reconcileBrokerRead({accountNumber,result:wrap([fill(i,{state:'canceled',quantity:'0'})])})).unresolved,1);assert.equal((await s.reconcileBrokerRead({accountNumber,result:wrap([{...p,state:'canceled'}])})).status,'RECONCILED');assert.equal(s.get().pendingIntents,0)});
test('rejected order requires zero fills and exact order identity',async t=>{const {s,i}=await fixture(t);await s.acknowledge(i.key,ack(i),accountNumber);assert.equal((await s.reconcileBrokerRead({accountNumber,result:wrap([fill(i,{state:'rejected',quantity:'0'})])})).status,'RECONCILED')});

test('partial or foreign account order response never clears an unresolved intent',async t=>{
 const {s,i}=await fixture(t);await s.acknowledge(i.key,ack(i),accountNumber);
 for(const extra of [{next_cursor:'more'},{next:'more'},{has_more:true},{account_number:'other'}]){
  const response=wrap([fill(i)]);Object.assign(response.structuredContent.data,extra);
  assert.equal((await s.reconcileBrokerRead({accountNumber,result:response})).unresolved,1);
 }
 assert.equal(s.get().pendingIntents,1);
});

test('account-level read detects untracked open orders, duplicate records and unknown states',async()=>{
 const {auditBrokerOrders}=await import('./live-order-contract.mjs');
 assert.deepEqual(auditBrokerOrders(wrap([]),accountNumber),{status:'COMPLETE_EMPTY_OR_TERMINAL',activeCount:0,terminalCount:0});
 const row={id:'fixture-open',state:'partially_filled',account_number:accountNumber};
 assert.equal(auditBrokerOrders(wrap([row]),accountNumber).status,'OPEN_ORDERS_PRESENT');
 for(const rows of [[row,row],[{...row,state:'unexpected'}],[{...row,account_number:'foreign'}]])assert.equal(auditBrokerOrders(wrap(rows),accountNumber).status,'UNVERIFIED');
 assert.equal(auditBrokerOrders(wrap([{...row,state:'canceled'}]),accountNumber).terminalCount,1);
});
test('explicit numeric fee zero and string zero are known, not missing',async t=>{
 const {i}=await fixture(t);const raw=fill(i,{fees:0,executions:[{id:'f-zero',price:'100',quantity:'0.5',fees:0,timestamp:new Date().toISOString()}]});
 const r=normalizeBrokerOrder(wrap([{...raw,ref_id:i.localId,agent_initiated:true,created_at:i.createdAt}]),i,accountNumber);
 assert.ok(r);assert.equal(r.feeMissing,undefined);assert.equal(r.executions[0].feeMissing,undefined);assert.equal(r.executions[0].fees,'0');
});

test('changed broker reference recovers only a unique unclaimed agent-created order',async t=>{
 const {s,i}=await fixture(t);await s.reconcile(i.key,'UNKNOWN');
 const order=fill(i,{ref_id:'broker-generated-uuid',agent_initiated:true,created_at:i.createdAt});
 for(const rows of [[{...order,created_at:new Date(Date.parse(i.createdAt)-15001).toISOString()}],[{...order,agent_initiated:false}],[{...order,account_number:'foreign'}],[order,{...order,id:'second'}]]){
  assert.equal((await s.reconcileBrokerRead({accountNumber,result:wrap(rows)})).unresolved,1);
  await assert.rejects(s.reserve({...candidate,signalKey:'other',side:'SELL'}),/Unresolved/);
 }
 const {brokerCandidates}=await import('./live-order-contract.mjs');
 assert.equal(brokerCandidates(wrap([order]),i,accountNumber,Date.now(),new Set([order.id])).length,0);
 assert.equal((await s.reconcileBrokerRead({accountNumber,result:wrap([order])})).status,'RECONCILED');
 assert.equal(s.get().pendingIntents,0);
});
test('placement diagnostic contains allowlisted fields and bools only',async t=>{
 const {s,i}=await fixture(t);
 await s.acknowledge(i.key,ack(i,{ref_id:'private-ref',token:'secret-token'}),accountNumber);
 const e=s.get().events.find(e=>e.type==='PLACEMENT_SHAPE');
 assert.equal(e.orderIdReturned,true);assert.equal(e.refReturned,true);assert.equal(e.refMatched,false);
 assert.ok(!JSON.stringify(e).includes('private-ref'));assert.ok(!JSON.stringify(e).includes('secret-token'));
});
test('bounded skew fallback matches only one exact unclaimed agent order; changed ref is fine',async t=>{
 const {i}=await fixture(t),at=Date.parse(i.createdAt),now=at+1000;
 const base=fill(i,{agent_initiated:true,ref_id:'broker-generated',created_at:new Date(at-2300).toISOString()});
 const {brokerCandidates}=await import('./live-order-contract.mjs');
 assert.equal(brokerCandidates(wrap([base]),i,accountNumber,now).length,1);
 for(const createdAt of [at-15001,now+60001])assert.equal(brokerCandidates(wrap([{...base,created_at:new Date(createdAt).toISOString()}]),i,accountNumber,now).length,0);
 for(const createdAt of [at-15000,now+60000])assert.equal(brokerCandidates(wrap([{...base,created_at:new Date(createdAt).toISOString()}]),i,accountNumber,now).length,1);
 assert.equal(normalizeBrokerOrder(wrap([base,{...base,id:'second'}]),i,accountNumber,now),null);
 assert.equal(brokerCandidates(wrap([base,{...base,id:'second'}]),i,accountNumber,now,new Set([base.id])).length,0);
 assert.equal(brokerCandidates(wrap([{...base,agent_initiated:false}]),i,accountNumber,now).length,0);
});
