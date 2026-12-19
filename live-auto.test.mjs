import test from 'node:test';
import assert from 'node:assert/strict';
import {liveAutoState,createDailyRisk} from './live-auto.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {checkLiveRule} from './live-rule-policy.mjs';
const now=Date.parse('2026-12-21T15:00:00Z'),at=new Date(now).toISOString(),account={account_number:'fixture',agentic_allowed:true,type:'limited_margin'};
function model({orders=[],cash=1000,unsettled=0,positions=[],realized=0,count=0}={}){
 const c=Math.round(cash*100),u=Math.round(unsettled*100);
 const d={accountVerified:true,portfolioSnapshot:{checkedAt:at,totalValue:1000+realized},preflight:{cashReconciliation:{observation:{cashCents:c,unleveragedBuyingPowerCents:c,unsettledCents:u,pendingDepositCents:0,observedCeilingCents:c-u}}},brokerDiagnostics:{reads:{get_realized_pnl:{pnlSnapshot:{checkedAt:at,realized,tradeCount:count}}},orderAudit:{status:'COMPLETE_EMPTY_OR_TERMINAL'},positionSnapshot:{status:'READ_ONLY_NORMALIZED',positions}}};
 return liveAutoState(d,{account,orderResult:{},checkedAt:now},{accountHistory:()=>orders},now);
}
const order=(i,side,price,qty='0.2')=>({key:'fixture:VOO:'+side+':'+side+'-'+i,side,ticker:'VOO',limitPrice:price,cumulativeQuantity:qty,executions:[{id:String(i),price,quantity:qty,fees:'0',timestamp:new Date(now-(10-i)*1000).toISOString()}]});
test('actual-field cash adapter permits the initial ramp without a settled_cash field',()=>{
 const r=model();assert.equal(r.brokerState.purchaseLimit,25);assert.equal(r.brokerState.cash,1000);assert.equal(model({cash:1001}).brokerState,null);assert.equal(model({unsettled:100}).brokerState.cash,900);
});
test('terminal broker fills reconstruct open holdings and three reconciled round trips are required for cap promotion',()=>{
 const buy=order(1,'BUY','100'),sell=order(2,'SELL','105');
 const p=model({orders:[buy],cash:980,positions:[{ticker:'VOO',quantity:'0.2',averageBuyPrice:'100',blockedForFullSale:false}]});
 assert.equal(p.brokerState.positions[0].shares,.2);assert.equal(p.brokerState.purchaseLimit,0);
 assert.equal(model({orders:[buy],cash:980}).brokerState,null);
 const orders=[buy,sell,order(3,'BUY','100'),order(4,'SELL','105'),order(5,'BUY','100'),order(6,'SELL','105')];
 assert.equal(model({orders,cash:1003,realized:3,count:3}).brokerState.purchaseLimit,300);
 assert.equal(model({orders,cash:1003,realized:0,count:3}).brokerState,null);
});
test('vault and ramp are enforced by final risk policy using observed cash ceiling',()=>{
 const candidate={ticker:'VOO',side:'BUY',quantity:'0.25',limitPrice:'100'};
 const evidence={verified:true,accountNumber:'fixture',ticker:'VOO',side:'BUY',quantity:'0.25',limitPrice:'100',checkedAt:now,noBorrowing:true,ordersReconciled:true,feeBufferEstimated:true,maximumFeesCents:100,signalVerified:true,reentryVerified:true,fundingVerified:true,cashEvidenceMode:'OBSERVED_UNLEVERAGED',observedCashCents:100000,maximumPurchaseCents:2500,fundedBaseCents:100000,unleveragedBuyingPowerCents:100000,pendingBuyCents:0,realizedNetProfitCents:0};
 assert.equal(checkLiveRule({account,candidate,evidence,now}).allowed,false);
 candidate.quantity=evidence.quantity='0.24';
 assert.equal(checkLiveRule({account,candidate,evidence,now}).allowed,true);
 evidence.observedCashCents=2600;evidence.realizedNetProfitCents=200;
 assert.equal(checkLiveRule({account,candidate,evidence,now}).allowed,false);
});
test('daily five percent halt survives restart and later account recovery',async t=>{
 const p=await mkdtemp(tmpdir()+'/lion-risk-');t.after(()=>rm(p,{recursive:true,force:true}));const dir=pathToFileURL(p+'/');
 let r=await createDailyRisk(dir);assert.equal(await r.check(1000,now),true);assert.equal(await r.check(949,now),false);
 r=await createDailyRisk(dir);assert.equal(await r.check(1020,now),false);assert.equal(r.get().halted,true);
});
