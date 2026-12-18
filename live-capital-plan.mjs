// Read-only future sizing contract. This function does not fetch data, arm, or submit orders.
// Only a reconciled broker cash-flow ledger may establish external net funding.
const cents=v=>Number.isSafeInteger(v)&&v>=0;
export function planLivePurchase({initialFundingCents,netExternalMovementCents,compoundedProfitCents=0,realizedProfitCents,settledCashCents,buyingPowerCents,accountEquityCents,pendingBuyCents,verifiedCashAccount=false,verifiedLedger=false,verifiedSettlement=false,verifiedOrders=false}={}){
 const blocked=reason=>({status:'BLOCKED',reason,executionEnabled:false,maximumPurchaseCents:null});
 if(![verifiedCashAccount,verifiedLedger,verifiedSettlement,verifiedOrders].every(v=>v===true))return blocked('Verified cash account, deposit ledger, settlement and pending orders required');
 if(![initialFundingCents,compoundedProfitCents,settledCashCents,buyingPowerCents,accountEquityCents,pendingBuyCents].every(cents)||!Number.isSafeInteger(netExternalMovementCents)||!Number.isSafeInteger(realizedProfitCents)||initialFundingCents<=0)return blocked('Invalid broker amounts');
 const funded=initialFundingCents+netExternalMovementCents,base=funded+compoundedProfitCents;
 if(!Number.isSafeInteger(funded)||!Number.isSafeInteger(base)||funded<=0||compoundedProfitCents>Math.max(0,realizedProfitCents))return blocked('Unreconciled capital base');
 const reserve=Math.max(0,realizedProfitCents-compoundedProfitCents);
 if(!Number.isSafeInteger(reserve))return blocked('Invalid vault amount');
 const spendable=Math.max(0,Math.max(0,Math.min(settledCashCents-reserve,buyingPowerCents,accountEquityCents))-pendingBuyCents);
 const proportionalLimit=Number(BigInt(base)*30n/100n);
 return {status:'PLAN_ONLY',executionEnabled:false,baseCents:base,reserveCents:reserve,proportionalLimitCents:proportionalLimit,spendableCents:spendable,maximumPurchaseCents:Math.min(proportionalLimit,spendable)};
}
