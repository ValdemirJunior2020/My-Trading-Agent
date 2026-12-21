import test from 'node:test';
import assert from 'node:assert/strict';
import {liveAutoState,createDailyRisk} from './live-auto.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {planFreshIntent} from './live-fresh-planner.mjs';
import {defaults} from './session.mjs';
import {checkLiveRule} from './live-rule-policy.mjs';
const now=Date.parse('2026-12-21T15:00:00Z'),at=new Date(now).toISOString(),account={account_number:'fixture',agentic_allowed:true,type:'limited_margin'};
function model({orders=[],cash=1000,unsettled=0,positions=[],realized=0,count=0}={}){
 const c=Math.round(cash*100),u=Math.round(unsettled*100);
 const d={accountVerified:true,portfolioSnapshot:{checkedAt:at,totalValue:1000+realized},preflight:{cashReconciliation:{observation:{cashCents:c,unleveragedBuyingPowerCents:c,unsettledCents:u,pendingDepositCents:0,observedCeilingCents:c-u}}},brokerDiagnostics:{reads:{get_realized_pnl:{pnlSnapshot:{checkedAt:at,realized,tradeCount:count}}},orderAudit:{status:'COMPLETE_EMPTY_OR_TERMINAL'},positionSnapshot:{status:'READ_ONLY_NORMALIZED',positions}}};
 return liveAutoState(d,{account,orderResult:{},checkedAt:now},{accountHistory:()=>orders},now);
}
const order=(i,side,price,qty='0.2')=>({key:'fixture:VOO:'+side+':'+side+'-'+i,side,ticker:'VOO',limitPrice:price,cumulativeQuantity:qty,executions:[{id:String(i),price,quantity:qty,fees:'0',timestamp:new Date(now-(10-i)*1000).toISOString()}]});
test('actual-field cash adapter permits the standard cap from the first buy without a settled_cash field',()=>{
 const r=model();assert.equal(r.brokerState.purchaseLimit,300);assert.equal(r.brokerState.cash,1000);assert.equal(model({cash:1001}).brokerState,null);assert.equal(model({unsettled:100}).brokerState.cash,900);
});
test('terminal broker fills reconstruct open holdings without requiring three round trips for the standard cap',()=>{
 const buy=order(1,'BUY','100'),sell=order(2,'SELL','105');
 const p=model({orders:[buy],cash:980,positions:[{ticker:'VOO',quantity:'0.2',averageBuyPrice:'100',blockedForFullSale:false}]});
 assert.equal(p.brokerState.positions[0].shares,.2);assert.equal(p.brokerState.purchaseLimit,300);
 assert.equal(model({orders:[buy],cash:980}).brokerState,null);
 const orders=[buy,sell,order(3,'BUY','100'),order(4,'SELL','105'),order(5,'BUY','100'),order(6,'SELL','105')];
 assert.equal(model({orders,cash:1003,realized:3,count:3}).brokerState.purchaseLimit,300);
 assert.equal(model({orders,cash:1003,realized:0,count:3}).brokerState,null);
 const floorWins=[buy,order(2,'SELL','104.50'),order(3,'BUY','100'),order(4,'SELL','104.50'),order(5,'BUY','100'),order(6,'SELL','104.50')];
 assert.equal(model({orders:floorWins,cash:1002.70,realized:2.70,count:3}).brokerState.purchaseLimit,300);
 assert.equal(model({orders:[...floorWins.slice(0,5),order(6,'SELL','104.45')],cash:1002.69,realized:2.69,count:3}).brokerState.purchaseLimit,300);
});
test('vault and standard purchase cap are enforced by final risk policy using observed cash ceiling',()=>{
 const candidate={ticker:'VOO',side:'BUY',quantity:'3',limitPrice:'100'};
 const evidence={verified:true,accountNumber:'fixture',ticker:'VOO',side:'BUY',quantity:'3',limitPrice:'100',checkedAt:now,noBorrowing:true,ordersReconciled:true,feeBufferEstimated:true,maximumFeesCents:100,signalVerified:true,reentryVerified:true,fundingVerified:true,cashEvidenceMode:'OBSERVED_UNLEVERAGED',observedCashCents:100000,maximumPurchaseCents:30000,fundedBaseCents:100000,unleveragedBuyingPowerCents:100000,pendingBuyCents:0,realizedNetProfitCents:0};
 assert.equal(checkLiveRule({account,candidate,evidence,now}).allowed,false);
 candidate.quantity=evidence.quantity='2.99';
 assert.equal(checkLiveRule({account,candidate,evidence,now}).allowed,true);
 evidence.observedCashCents=30000;evidence.realizedNetProfitCents=200;
 assert.equal(checkLiveRule({account,candidate,evidence,now}).allowed,false);
});
test('daily five percent halt survives restart and later account recovery',async t=>{
 const p=await mkdtemp(tmpdir()+'/lion-risk-');t.after(()=>rm(p,{recursive:true,force:true}));const dir=pathToFileURL(p+'/');
 let r=await createDailyRisk(dir);assert.equal(await r.check(1000,now),true);assert.equal(await r.check(949,now),false);
 r=await createDailyRisk(dir);assert.equal(await r.check(1020,now),false);assert.equal(r.get().halted,true);
});
test('standard tier uses actual acquisition fee plus one dollar estimated remaining fee',()=>{
 const buy=order(1,'BUY','120');
 const r=model({orders:[buy],cash:976,positions:[{ticker:'VOO',quantity:'0.2',averageBuyPrice:'120',blockedForFullSale:false}]});
 const p=r.brokerState.positions[0];assert.equal(p.actualBuyFees,0);assert.equal(p.exitFeeCents,100);assert.equal(p.fees,1);
 buy.executions[0].feeMissing=true;
 const missing=model({orders:[buy],cash:976,positions:[{ticker:'VOO',quantity:'0.2',averageBuyPrice:'120',blockedForFullSale:false}]});
 assert.equal(missing.brokerState.positions[0].fees,1);
});
test('every sale below ninety cents estimated net profit is denied even with legacy stop evidence',()=>{
 const candidate={ticker:'VOO',side:'SELL',quantity:'0.2',limitPrice:'125.05',exitReason:'PROFIT_TAKING'};
 const e={verified:true,accountNumber:'fixture',ticker:'VOO',side:'SELL',quantity:'0.2',limitPrice:'125.05',checkedAt:now,noBorrowing:true,ordersReconciled:true,feeBufferEstimated:true,maximumFeesCents:1,positionVerified:true,positionQuantity:'0.2',positionCostCents:2400};
 assert.equal(checkLiveRule({account,candidate,evidence:e,now}).allowed,true);
 candidate.limitPrice=e.limitPrice='124.50';
 assert.equal(checkLiveRule({account,candidate,evidence:e,now}).allowed,false);
 candidate.exitReason='STOP_LOSS';candidate.limitPrice=e.limitPrice='117.60';e.stopPrice=117.6;e.stopLossVerified=true;
 assert.deepEqual(checkLiveRule({account,candidate,evidence:e,now}),{allowed:false,reason:'HOLD: estimated net limit proceeds below $0.90 profit'});
 e.stopLossVerified=false;assert.equal(checkLiveRule({account,candidate,evidence:e,now}).allowed,false);
});

test('actual AMZN economics: unsettled $269.55 is unavailable for purchases, not a daily loss',()=>{
 const orders=[order(1,'BUY','269.45','1'),order(2,'SELL','269.55','1')];
 for(const o of orders)o.ticker='AMZN';
 const r=model({orders,cash:1000.10,unsettled:269.55,realized:.10,count:1});
 assert.equal(r.brokerState.cash,730.55);
 assert.equal(Math.round(r.brokerState.riskCash*100),100010);
 const config={...defaults(),mode:'automatic',maxLoss:20,maxTrades:12};
 const plan=planFreshIntent({brokerState:r.brokerState,config,now,symbols:[]});
 assert.equal(plan.status,'WAIT');assert.notEqual(plan.reason,'DAILY LOSS LIMIT');
});
test('realized loss still blocks entries when sale proceeds are unsettled',()=>{
 const r=model({orders:[order(1,'BUY','250','1'),order(2,'SELL','220','1')],cash:970,unsettled:220,realized:-30,count:1});
 assert.equal(r.brokerState.cash,750);assert.equal(r.brokerState.riskCash,970);
 const plan=planFreshIntent({brokerState:r.brokerState,config:{...defaults(),mode:'automatic',maxLoss:20,maxTrades:12},now,symbols:[]});
 assert.equal(plan.candidate,null);assert.equal(plan.reason,'MARKED LOSS ENTRY FREEZE');
});
