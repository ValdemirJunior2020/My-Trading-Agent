import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createLiveSafety} from './live-safety.mjs';
import {stage,resolveUnknown} from './resolve-unknown.mjs';
const account={account_number:'fixture',agentic_allowed:true,type:'limited_margin'};
const accountKey=createHash('sha256').update(account.account_number).digest('hex').slice(0,32);
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'lion-repair-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const s=await createLiveSafety(pathToFileURL(dir+'/'));
 const i=await s.reserve({accountKey,ticker:'AMZN',side:'BUY',signalKey:'BUY-1',quantity:'1',limitPrice:'269.67'});
 await s.reconcile(i.key,'UNKNOWN');
 const now=Date.now(),at=new Date(now-100).toISOString(),checkedAt=new Date(now).toISOString();
 const buy={id:'broker-buy',ref_id:'changed-reference',agent_initiated:true,symbol:'AMZN',side:'buy',type:'limit',quantity:'1',price:'269.67',state:'filled',created_at:i.createdAt,cumulative_quantity:'1',fees:'0',executions:[{id:'buy-fill',quantity:'1',price:'269.45',fees:'0',timestamp:at}]};
 const sale={...buy,id:'broker-sell',ref_id:'manual-sale',agent_initiated:false,side:'sell',type:'market',price:'269.55',executions:[{id:'sell-fill',quantity:'1',price:'269.55',fees:'0',timestamp:checkedAt}]};
 const ctx={account,orderResult:{structuredContent:{data:{orders:[buy,sale]}}}};
 const cash=100010,d={accountVerified:true,portfolioRead:'VERIFIED_READ_ONLY',portfolioSnapshot:{checkedAt,totalValue:1000.1},preflight:{cashReconciliation:{observation:{cashCents:cash,unleveragedBuyingPowerCents:cash,unsettledCents:0,pendingDepositCents:0,observedCeilingCents:cash}}},brokerDiagnostics:{orderAudit:{status:'COMPLETE_EMPTY_OR_TERMINAL'},positionSnapshot:{status:'READ_ONLY_NORMALIZED',positions:[]},reads:{get_realized_pnl:{pnlSnapshot:{checkedAt,realized:.10,tradeCount:1}}}}};
 const path=join(dir,'live-safety.json'),original=await readFile(path);
 return {dir,path,original,d,ctx,buy,sale};
}
test('repair verifies both fills and durable account history without changing original',async t=>{
 const f=await fixture(t);
 const {summary,bytes}=await stage(f.dir,f.original,f.d,f.ctx);
 assert.equal(summary.pending,'1 -> 0');assert.equal(JSON.parse(bytes).brokerClosure.side,'SELL');
 assert.deepEqual(await readFile(f.path),f.original);
});
for(const [name,mutate] of [
 ['open position',f=>f.d.brokerDiagnostics.positionSnapshot.positions.push({ticker:'AMZN'})],
 ['open order',f=>f.sale.state='queued'],
 ['old broker timestamp',f=>f.buy.created_at='2020-01-01T00:00:00Z'],
 ['ambiguous orders',f=>f.ctx.orderResult.structuredContent.data.orders.push({...f.buy,id:'another'})],
 ['foreign account',f=>f.buy.account_number='other'],
 ['missing fees',f=>delete f.sale.fees],
 ['wrong realized profit',f=>f.d.brokerDiagnostics.reads.get_realized_pnl.pnlSnapshot.realized=3]
])test('repair refuses '+name,async t=>{const f=await fixture(t);mutate(f);await assert.rejects(stage(f.dir,f.original,f.d,f.ctx));assert.deepEqual(await readFile(f.path),f.original)});
test('only matching preview permits atomic apply',async t=>{
 const f=await fixture(t),read=async()=>({d:f.d,ctx:f.ctx}),guard=()=>{};
 await assert.rejects(resolveUnknown(f.dir,true,read,guard),/dry-run/);
 await new Promise(r=>setTimeout(r,5));
 await resolveUnknown(f.dir,false,read,guard);
 assert.deepEqual(await readFile(f.path),f.original);
 await new Promise(r=>setTimeout(r,5));
 await resolveUnknown(f.dir,true,read,guard);
 assert.equal(JSON.parse(await readFile(f.path)).orders[0].status,'FILLED');
});

test('explicitly confirmed historical fill handles clock skew only in closed-trade repair',async t=>{
 const f=await fixture(t);
 const reserved=Date.parse(f.buy.created_at);
 f.buy.created_at=new Date(reserved-3000).toISOString();
 f.buy.executions[0].timestamp=new Date(reserved-2000).toISOString();
 const confirmed={fillAt:f.buy.executions[0].timestamp,buyPrice:'269.45',salePrice:'269.55'};
 assert.equal((await stage(f.dir,f.original,f.d,f.ctx)).summary.pending,'1 -> 0');
 const result=await stage(f.dir,f.original,f.d,f.ctx,confirmed);
 assert.equal(result.summary.historicalTimestampException.offsetMs,3000);
 assert.equal(JSON.parse(result.bytes).orders[0].createdAt,new Date(reserved).toISOString());
 assert.equal(JSON.parse(result.bytes).orders[0].brokerOrderId,f.buy.id);
 assert.deepEqual(await readFile(f.path),f.original);
 for(const change of [{fillAt:new Date(reserved-1000).toISOString()},{buyPrice:'269.46'},{salePrice:'269.56'}])
  await assert.rejects(stage(f.dir,f.original,f.d,f.ctx,{...confirmed,...change}));
 f.buy.created_at=new Date(reserved-11000).toISOString();
 await assert.rejects(stage(f.dir,f.original,f.d,f.ctx,confirmed),/10-second/);
});
