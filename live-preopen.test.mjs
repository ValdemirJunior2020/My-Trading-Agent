import test from 'node:test';import assert from 'node:assert/strict';
import {preopenChecklist} from './live-preopen.mjs';
const now=Date.parse('2026-12-21T14:25:00Z'),at=new Date(now).toISOString();
test('preopen checklist treats unknown approval as failure and explicit false as pass, before market hours',()=>{
 const discovery={accountVerified:true,portfolioRead:'VERIFIED_READ_ONLY',portfolioSnapshot:{checkedAt:at},preflight:{cashReconciliation:{observation:{cashCents:100000,unleveragedBuyingPowerCents:100000,unsettledCents:0,pendingDepositCents:0,observedCeilingCents:100000}}}};
 const input={discovery,context:{account:{},tools:['review_equity_order','place_equity_order'].map(name=>({name,inputSchema:{type:'object',required:['symbol','side','type'],properties:Object.fromEntries(['account_number','symbol','side','type','quantity','limit_price','time_in_force','market_hours',...(name==='place_equity_order'?['ref_id']:[])].map(k=>[k,{type:'string'}]))}}))},safety:{pendingIntents:0,storageHealthy:true,emergencyStopped:false},observation:{brokerState:{purchaseLimit:300,tradeStats:{profitableRoundTrips:0,buys:0}}},armed:true,dailyRisk:{healthy:true,halted:false},monitorEnabled:true,marketOpen:false,now};
 assert.equal(preopenChecklist(input).gates.approvalOff.status,'FAIL');
 discovery.previewReport={customerApprovalRequired:false,checkedAt:at};assert.equal(preopenChecklist(input).status,'PASS');assert.equal(preopenChecklist(input).gates.purchaseLimit.detail.purchaseLimit,300);
 discovery.previewReport.customerApprovalRequired=true;assert.equal(preopenChecklist(input).gates.approvalOff.status,'FAIL');
});
