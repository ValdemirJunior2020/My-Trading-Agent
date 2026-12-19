import test from 'node:test';
import assert from 'node:assert/strict';
import {observeBrokerFills} from './live-observed-fills.mjs';
import {supervisedBrokerState} from './live-supervised.mjs';
const now=Date.parse('2026-12-21T15:00:00Z'),at=new Date(now-1000).toISOString(),accountNumber='fixture';
const wrap=orders=>({structuredContent:{data:{orders}}});
const fill={id:'broker-execution',quantity:'0.1',price:'100',fees:'0',timestamp:at};
const order={id:'broker-order',symbol:'VOO',side:'buy',state:'filled',quantity:'0.1',cumulative_quantity:'0.1',executions:[fill]};
test('manual order needs no Lion reference; only actual executed quantity and price are recorded',()=>{
 const r=observeBrokerFills({result:wrap([order]),accountNumber,now});assert.equal(r.fillCount,1);assert.equal(r.fills[0].quantity,'0.1');assert.equal(r.fills[0].price,'100');assert.equal(r.feesComplete,true);assert.ok(!JSON.stringify(r).includes('broker-order'));
 const partial=observeBrokerFills({result:wrap([{...order,state:'canceled',quantity:'1'}]),accountNumber,now});assert.equal(partial.fillCount,1);
 const unknown=observeBrokerFills({result:wrap([{...order,executions:[{...fill,fees:undefined}]}]),accountNumber,now});assert.equal(unknown.fillCount,1);assert.equal(unknown.feesComplete,false);
});
test('inconsistent quantity or repeated execution cannot create real fills',()=>{
 for(const o of [{...order,cumulative_quantity:'0.2'},{...order,state:'rejected'},{...order,executions:[fill,fill]}])assert.equal(observeBrokerFills({result:wrap([o]),accountNumber,now}).status,'UNVERIFIED');
});
const d=(history=observeBrokerFills({result:wrap([]),accountNumber,now}),pnl=0,count=0)=>({accountVerified:true,portfolioRead:'VERIFIED_READ_ONLY',portfolioSnapshot:{checkedAt:at,cash:1000,totalValue:1000,equityValue:0},preflight:{nonBorrowingAccount:true,capitalObservation:{configuredInitialBaseCents:100000},cashReconciliation:{observation:{observedCeilingCents:100000,pendingDepositCents:0}}},brokerDiagnostics:{reads:{get_realized_pnl:{pnlSnapshot:{checkedAt:at,realized:pnl,tradeCount:count}}},positionSnapshot:{status:'READ_ONLY_NORMALIZED',positions:[]},orderAudit:{status:'COMPLETE_EMPTY_OR_TERMINAL',activeCount:0},observedFills:history}});
test('manual proposal state uses observed cash without requiring a settled_cash wire field',()=>{
 const r=supervisedBrokerState(d(),now);assert.equal(r.status,'READY_FOR_MANUAL_PROPOSAL');assert.equal(r.brokerState.cash,1000);assert.equal(r.brokerState.shadowOnly,true);
});
test('matched complete manual round trip feeds price-memory history only if broker P/L matches',()=>{
 const sell={...order,id:'order-2',side:'sell',executions:[{...fill,id:'fill-2',price:'110',timestamp:new Date(now).toISOString()}]};
 const h=observeBrokerFills({result:wrap([order,sell]),accountNumber,now});
 const r=supervisedBrokerState(d(h,1,1),now);assert.equal(r.brokerState.state.trades[0].pnl,1);
 assert.equal(supervisedBrokerState(d(h,2,1),now).brokerState,null);
});
