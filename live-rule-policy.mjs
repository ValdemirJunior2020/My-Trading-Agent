// All monetary inputs are integer USD cents. The broker adapter, not a model,
// must establish fresh account-scoped evidence from reconciled balances/fills.
import {LIVE_MIN_NET_PROFIT,LIVE_MIN_NET_PROFIT_CENTS} from './live-profit-policy.mjs';
export const LIVE_MAX_PURCHASE_CENTS=30000;
const cents=v=>Number.isSafeInteger(v)&&v>=0;
const micro=v=>{if(typeof v!=='string'||!/^\d{1,10}(?:\.\d{1,6})?$/.test(v))return null;const [a,b='']=v.split('.');return BigInt(a)*1000000n+BigInt(b.padEnd(6,'0'))};
export function checkLiveRule({account,candidate,evidence,now}={}){
 const fail=reason=>({allowed:false,reason});
 const e=evidence,c=candidate;
 if(!e||e.verified!==true||e.accountNumber!==account?.account_number||e.ticker!==c?.ticker||e.side!==c?.side||e.quantity!==c?.quantity||e.limitPrice!==c?.limitPrice||!Number.isFinite(e.checkedAt)||!Number.isFinite(now)||e.checkedAt>now||now-e.checkedAt>15000||e.noBorrowing!==true||e.ordersReconciled!==true||(e.feesVerified!==true&&e.feeBufferEstimated!==true)||!cents(e.maximumFeesCents))return fail('Missing fresh broker risk evidence');
 if(!['cash','limited_margin'].includes(account?.type))return fail('Unsupported account');
 const q=micro(c.quantity),p=micro(c.limitPrice);if(q===null||p===null||q<=0n||p<=0n)return fail('Invalid limit economics');
 const numerator=q*p,denominator=10000000000n;
 if(c.side==='BUY'){
  const observed=e.cashEvidenceMode==='OBSERVED_UNLEVERAGED'&&cents(e.observedCashCents)&&cents(e.maximumPurchaseCents)&&['cash','limited_margin'].includes(account.type);
  if(e.signalVerified!==true||e.reentryVerified!==true||e.fundingVerified!==true||(!observed&&e.settlementVerified!==true)||!cents(e.fundedBaseCents)||(!observed&&!cents(e.settledCashCents))||!cents(e.unleveragedBuyingPowerCents)||!cents(e.pendingBuyCents)||!cents(e.realizedNetProfitCents))return fail('Unverified buy funding or signal');
  const max=observed?BigInt(Math.min(e.maximumPurchaseCents,LIVE_MAX_PURCHASE_CENTS)):(BigInt(e.fundedBaseCents)*30n)/100n;
  const available=Math.max(0,Math.min((observed?e.observedCashCents:e.settledCashCents)-e.realizedNetProfitCents,e.unleveragedBuyingPowerCents,e.fundedBaseCents)-e.pendingBuyCents);
  const debit=(numerator+denominator-1n)/denominator+BigInt(e.maximumFeesCents);
  return debit<=max&&debit<=BigInt(available)?{allowed:true}:{allowed:false,reason:'Purchase exceeds capital or 100% vault reserve limit'};
 }
 if(c.side==='SELL'){
  const held=micro(e.positionQuantity);
  if(e.positionVerified!==true||held===null||held!==q||!cents(e.positionCostCents))return fail('Verified full holding and cost basis required');
  const net=numerator/denominator-BigInt(e.positionCostCents)-BigInt(e.maximumFeesCents);
  return net>=BigInt(LIVE_MIN_NET_PROFIT_CENTS)?{allowed:true}:{allowed:false,reason:`HOLD: estimated net limit proceeds below $${LIVE_MIN_NET_PROFIT.toFixed(2)} profit`};
 }
 return fail('Unsupported side');
}
