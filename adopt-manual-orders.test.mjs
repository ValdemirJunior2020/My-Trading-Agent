import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,readdir} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {pathToFileURL} from 'node:url';
import {createLiveSafety} from './live-safety.mjs';import {stageManualOrders,adoptManualOrders} from './adopt-manual-orders.mjs';
import {liveAutoState} from './live-auto.mjs';import {normalizeBrokerPositions} from './live-position-contract.mjs';
const account={account_number:'manual-fixture',agentic_allowed:true,type:'limited_margin',brokerage_account_type:'individual',management_type:'self_directed',state:'active',deactivated:false,permanently_deactivated:false};
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'lion-manual-'));t.after(()=>rm(dir,{recursive:true,force:true}));const safety=await createLiveSafety(pathToFileURL(dir+'/'));const path=join(dir,'live-safety.json');
 // Seed a valid empty journal in the temporary folder, never in live data.
 const {writeFile}=await import('node:fs/promises');await writeFile(path,JSON.stringify({version:1,emergencyStopped:false,orders:[],events:[]}));
 const now=Date.now(),at=new Date(now-1000).toISOString(),checkedAt=new Date(now).toISOString();
 const row={id:'manual-order',agent_initiated:false,placed_agent:'user',symbol:'MSFT',side:'buy',type:'market',quantity:'0.5',cumulative_quantity:'0.5',state:'filled',created_at:at,fees:'0',executions:[{id:'manual-fill',quantity:'0.5',price:'100',fees:'0',timestamp:at}]};
 const result={structuredContent:{data:{orders:[row]}}},ctx={account,orderResult:result};
 const pos=normalizeBrokerPositions({structuredContent:{data:{positions:[{symbol:'MSFT',type:'long',quantity:'0.5',average_buy_price:'100',shares_available_for_sells:'0.5',shares_held_for_sells:'0',shares_held_for_options_events:'0'}]}}},account.account_number);
 const d={accountVerified:true,portfolioRead:'VERIFIED_READ_ONLY',portfolioSnapshot:{checkedAt,totalValue:1000},preflight:{cashReconciliation:{observation:{cashCents:95000,unleveragedBuyingPowerCents:95000,unsettledCents:0,pendingDepositCents:0,observedCeilingCents:95000}}},brokerDiagnostics:{orderAudit:{status:'COMPLETE_EMPTY_OR_TERMINAL'},positionSnapshot:pos,reads:{get_realized_pnl:{pnlSnapshot:{checkedAt,realized:0,tradeCount:0}}}}};
 return {dir,path,safety,original:await readFile(path),row,ctx,d,now};
}
test('manual market order dry run leaves journal untouched; apply needs matching receipt and backup',async t=>{
 const f=await fixture(t),read=async()=>({d:f.d,ctx:f.ctx});
 const current=await createLiveSafety(pathToFileURL(f.dir+'/'));
 assert.match(liveAutoState(f.d,f.ctx,current,f.now).reason,/Untracked manual orders/);
 await assert.rejects(adoptManualOrders(f.dir,true,read,()=>{}),/dry-run/);
 const preview=await adoptManualOrders(f.dir,false,read,()=>{});
 assert.equal(preview[0].quantity,'0.5');assert.equal(preview[0].type,'market');assert.deepEqual(await readFile(f.path),f.original);
 await adoptManualOrders(f.dir,true,read,()=>{});
 const restored=await createLiveSafety(pathToFileURL(f.dir+'/')),state=liveAutoState(f.d,f.ctx,restored);
 assert.equal(restored.get().storageHealthy,true);assert.equal(state.brokerState.positions[0].shares,.5);
 const files=await readdir(f.dir),backup=files.find(x=>x.endsWith('.bak'));assert.ok(backup);assert.deepEqual(await readFile(join(f.dir,backup)),f.original);
});
for(const [label,change] of [
 ['open order',f=>f.row.state='queued'],
 ['agent-created order',f=>f.row.agent_initiated=true],
 ['unknown placement source',f=>delete f.row.placed_agent],
 ['foreign account',f=>f.row.account_number='other'],
 ['invalid account',f=>f.ctx.account={...account,brokerage_account_type:'ira_roth'}],
 ['unreconciled balance',f=>f.d.preflight.cashReconciliation.observation.cashCents=1],
 ['missing execution economics',f=>delete f.row.executions[0].price],
])test('manual adoption refuses '+label,async t=>{const f=await fixture(t);change(f);await assert.rejects(stageManualOrders(f.dir,f.original,f.d,f.ctx));assert.deepEqual(await readFile(f.path),f.original)});
test('manual limit order can be staged and read back',async t=>{const f=await fixture(t);f.row.type='limit';f.row.price='100.50';const result=await stageManualOrders(f.dir,f.original,f.d,f.ctx);assert.equal(result.summary[0].type,'limit');assert.deepEqual(await readFile(f.path),f.original)});
test('manual adoption refuses when process guard is busy',async t=>{const f=await fixture(t);await assert.rejects(adoptManualOrders(f.dir,false,()=>assert.fail('broker read'),()=>{throw Error('Lion running')}),/running/);assert.deepEqual(await readFile(f.path),f.original)});
test('finished manual market sale and buy reconcile actual net realized gain',async t=>{
 const f=await fixture(t),at=new Date(f.now-100).toISOString();
 f.ctx.orderResult.structuredContent.data.orders.push({...f.row,id:'manual-sale',side:'sell',created_at:at,executions:[{id:'sale-fill',quantity:'0.5',price:'102',fees:'0',timestamp:at}]});
 f.d.brokerDiagnostics.positionSnapshot={status:'READ_ONLY_NORMALIZED',positions:[]};
 f.d.brokerDiagnostics.reads.get_realized_pnl.pnlSnapshot.realized=1;
 f.d.brokerDiagnostics.reads.get_realized_pnl.pnlSnapshot.tradeCount=1;
 Object.assign(f.d.preflight.cashReconciliation.observation,{cashCents:100100,unleveragedBuyingPowerCents:100100,observedCeilingCents:100100});
 const staged=await stageManualOrders(f.dir,f.original,f.d,f.ctx);
 assert.equal(staged.summary.length,2);assert.deepEqual(await readFile(f.path),f.original);
});
