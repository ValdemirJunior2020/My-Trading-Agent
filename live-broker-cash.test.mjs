import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileBrokerCash} from './live-broker-cash.mjs';
import {brokerPreflight} from './broker-preflight.mjs';
const now=10000,account={account_number:'fixture',type:'limited_margin',unsettled_funds:'0'};
const portfolio={structuredContent:{data:{account_number:'fixture',currency:'USD',cash:'1000',settled_cash:'1000',buying_power:{unleveraged_buying_power:'1000'}}}};
const ledgerEvidence={openedAt:1000,ledger:{accountNumber:'fixture',currency:'USD',complete:true,from:1000,through:now,entries:[{accountNumber:'fixture',id:'deposit',kind:'DEPOSIT',amountCents:100000,postedAt:2000,settlement:'SETTLED'}]}};
const input={account,portfolio,ledgerEvidence,checkedAt:now,now};
test('raw broker snapshot and scoped normalized ledger reconcile through production preflight',()=>{
 const r=brokerPreflight(input);assert.equal(r.cashReconciliation.fundedBaseCents,100000);assert.equal(r.capitalObservation.settledCashVerified,true);assert.equal(r.executionEnabled,false);assert.ok(r.blockers.includes('AUTOMATIC_EXECUTION_NOT_ARMED'));
 assert.ok(!JSON.stringify(r).includes('fixture'));
});
test('current actual broker shape without explicit settled cash cannot pass',()=>{
 const missing=structuredClone(portfolio);delete missing.structuredContent.data.settled_cash;
 const r=reconcileBrokerCash({...input,portfolio:missing});assert.equal(r.reason,'BROKER_SETTLED_CASH_FIELD_UNAVAILABLE');
});
test('missing brokerage funding ledger is not replaced by an account value',()=>assert.equal(reconcileBrokerCash({...input,ledgerEvidence:undefined}).reason,'BROKERAGE_CASH_HISTORY_UNAVAILABLE'));
test('stale or foreign snapshot and cash mismatch block',()=>{
 const foreign=structuredClone(portfolio);foreign.structuredContent.data.account_number='other';
 const wrong=structuredClone(portfolio);wrong.structuredContent.data.settled_cash='999';
 for(const x of [{...input,now:now+16000},{...input,portfolio:foreign},{...input,portfolio:wrong}])assert.equal(reconcileBrokerCash(x).status,'BLOCKED');
});
