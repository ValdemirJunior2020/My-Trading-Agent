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
 const block=reason=>({status:'BLOCKED',reason,executionEnabled:false,fundedBaseCents:null,settledCashCents:null});
 if(portfolio?.isError||!d||d.currency!=='USD'||typeof accountNumber!=='string'||!accountNumber||d.account_number!==undefined&&d.account_number!==accountNumber)return block('BROKER_ACCOUNT_OR_PORTFOLIO_UNVERIFIED');
 if(!Number.isFinite(checkedAt)||checkedAt>now||now-checkedAt>15000)return block('BROKER_SNAPSHOT_STALE');
 const cashCents=money(d.cash),settledCashCents=money(d.settled_cash),unleveragedBuyingPowerCents=money(d.buying_power?.unleveraged_buying_power);
 if(cashCents===null||settledCashCents===null||unleveragedBuyingPowerCents===null)return block('BROKER_SETTLED_CASH_FIELD_UNAVAILABLE');
 // Do not assume that account.unsettled_funds === 0, or buying power,
 // establishes settled cash; nor that account equity establishes deposits.
 if(!ledgerEvidence)return block('BROKERAGE_CASH_HISTORY_UNAVAILABLE');
 return reconcileLiveCash({accountNumber,openedAt:ledgerEvidence.openedAt,now,snapshot:{accountNumber,currency:'USD',checkedAt,cashCents,settledCashCents,unleveragedBuyingPowerCents},ledger:ledgerEvidence.ledger});
}
