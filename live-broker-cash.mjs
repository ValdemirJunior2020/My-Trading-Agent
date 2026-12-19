// Adapter for observed account/portfolio response fields. A separate verified
// brokerage cash history is required: banking transactions are not that history.
// Read-only and never connected to an order submission route.
import {reconcileLiveCash} from './live-cash-ledger.mjs';
const money=v=>{
 if(typeof v!=='string'||!/^\d{1,10}(?:\.\d{1,12})?$/.test(v))return null;
 const n=Number(v)*100,c=Math.round(n);
 return Number.isSafeInteger(c)&&Math.abs(n-c)<1e-6?c:null;
};
export function reconcileBrokerCash({account,portfolio,ledgerEvidence,checkedAt,now=Date.now()}={}){
 const d=portfolio?.structuredContent?.data,accountNumber=account?.account_number;
 const cashCents=money(d?.cash),settledCashCents=money(d?.settled_cash),unleveragedBuyingPowerCents=money(d?.buying_power?.unleveraged_buying_power),unsettledCents=money(account?.unsettled_funds),pendingDepositCents=money(d?.pending_deposits);
 // Conservative observation only: missing explicit settled cash means this
 // ceiling is never authorization. Subtract both debits even if the broker
 // buying power already excludes them; never count a pending deposit twice.
 const observedCeilingCents=[cashCents,unleveragedBuyingPowerCents,unsettledCents,pendingDepositCents].every(Number.isSafeInteger)?Math.max(0,Math.min(cashCents,unleveragedBuyingPowerCents)-unsettledCents-pendingDepositCents):null;
 const observation={cashCents,reportedSettledCashCents:settledCashCents,unleveragedBuyingPowerCents,unsettledCents,pendingDepositCents,observedCeilingCents};
 const block=(reason,withObservation=false)=>({status:'BLOCKED',reason,executionEnabled:false,fundedBaseCents:null,settledCashCents:null,...(withObservation?{observation}:{})});
 if(portfolio?.isError||!d||d.currency!=='USD'||typeof accountNumber!=='string'||!accountNumber||d.account_number!==undefined&&d.account_number!==accountNumber)return block('BROKER_ACCOUNT_OR_PORTFOLIO_UNVERIFIED');
 if(!Number.isFinite(checkedAt)||checkedAt>now||now-checkedAt>15000)return block('BROKER_SNAPSHOT_STALE');
 if(cashCents===null||settledCashCents===null||unleveragedBuyingPowerCents===null)return block('BROKER_SETTLED_CASH_FIELD_UNAVAILABLE',true);
 // Do not assume that account.unsettled_funds === 0, or buying power,
 // establishes settled cash; nor that account equity establishes deposits.
 if(!ledgerEvidence)return block('BROKERAGE_CASH_HISTORY_UNAVAILABLE',true);
 if(unsettledCents===null||pendingDepositCents===null)return block('PENDING_OR_UNSETTLED_CASH_UNVERIFIED',true);
 if(pendingDepositCents!==0)return block('PENDING_DEPOSITS_PRESENT',true);
 const result=reconcileLiveCash({accountNumber,openedAt:ledgerEvidence.openedAt,now,snapshot:{accountNumber,currency:'USD',checkedAt,cashCents,settledCashCents,unleveragedBuyingPowerCents},ledger:ledgerEvidence.ledger});
 if(result.status==='RECONCILED_NORMALIZED_EVIDENCE'&&result.unsettledCreditCents!==unsettledCents)return block('BROKER_SETTLEMENT_MISMATCH',true);
 return {...result,observation};
}
