import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileLiveCash} from './live-cash-ledger.mjs';
import {planLivePurchase} from './live-capital-plan.mjs';
const accountNumber='fixture',openedAt=1000,now=2000;
const event=(id,kind,amountCents,settlement='SETTLED',postedAt=1100)=>({id,kind,amountCents,settlement,postedAt,accountNumber});
const input=(entries=[event('d','DEPOSIT',100000)],cashCents=100000,settledCashCents=cashCents)=>({accountNumber,openedAt,now,snapshot:{accountNumber,currency:'USD',checkedAt:now,cashCents,settledCashCents,unleveragedBuyingPowerCents:cashCents},ledger:{accountNumber,currency:'USD',complete:true,from:openedAt,through:now,entries}});
test('confirmed initial deposit reconciles exactly to cash and settlement',()=>{
 const r=reconcileLiveCash(input());assert.equal(r.status,'RECONCILED_NORMALIZED_EVIDENCE');assert.equal(r.fundedBaseCents,100000);assert.equal(r.executionEnabled,false);
});
test('additional deposit and withdrawal change funding, never trade profit',()=>{
 const r=reconcileLiveCash(input([event('d','DEPOSIT',100000),event('d2','DEPOSIT',100000,'SETTLED',1200),event('w','WITHDRAWAL',20000,'SETTLED',1300)],180000));assert.equal(r.fundedBaseCents,180000);
 const plan=planLivePurchase({initialFundingCents:100000,netExternalMovementCents:r.fundedBaseCents-100000,realizedProfitCents:0,settledCashCents:r.settledCashCents,buyingPowerCents:r.unleveragedBuyingPowerCents,accountEquityCents:r.cashCents,pendingBuyCents:0,verifiedCashAccount:true,verifiedLedger:true,verifiedSettlement:true,verifiedOrders:true});assert.equal(plan.maximumPurchaseCents,54000);assert.equal(plan.reserveCents,0);assert.equal(plan.executionEnabled,false);
});
test('unsettled sale credit cannot increase settled cash or capital base',()=>{
 const entries=[event('d','DEPOSIT',100000),event('b','BUY',30000,'SETTLED',1200),event('s','SELL',30200,'UNSETTLED',1300),event('f','FEE',10,'SETTLED',1400)];
 const r=reconcileLiveCash(input(entries,100190,69990));assert.equal(r.fundedBaseCents,100000);assert.equal(r.unsettledCreditCents,30200);assert.equal(r.settledCashCents,69990);
 assert.equal(reconcileLiveCash(input(entries,100190,100190)).status,'BLOCKED');
});
test('reject incomplete, stale, foreign, duplicate or unknown cash evidence',()=>{
 for(const mutate of [x=>x.ledger.complete=false,x=>x.ledger.through--,x=>x.ledger.from++,x=>x.snapshot.checkedAt-=20000,x=>x.snapshot.settledCashCents=undefined,x=>x.ledger.entries.push(x.ledger.entries[0]),x=>x.ledger.entries[0].accountNumber='other',x=>x.ledger.entries[0].kind='UNKNOWN',x=>x.ledger.entries[0].settlement='UNSETTLED',x=>x.snapshot.cashCents++,x=>x.ledger.entries[0].postedAt=3000]){
  const x=input();mutate(x);assert.equal(reconcileLiveCash(x).status,'BLOCKED');
 }
});
test('a debit exceeding cleared cash is blocked even if an unsettled sale covers it',()=>{
 const entries=[event('d','DEPOSIT',100000),event('b','BUY',100000,'SETTLED',1200),event('s','SELL',100200,'UNSETTLED',1300),event('b2','BUY',100,'SETTLED',1400)];
 assert.equal(reconcileLiveCash(input(entries,100100,0)).status,'BLOCKED');
});
