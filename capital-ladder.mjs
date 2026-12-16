export const INITIAL_BASE=2000, CAPITAL_STEP=100;
export function nextCapitalBase(base,balance,realized,equity){
 if(![base,balance,realized,equity].every(Number.isFinite)||base<INITIAL_BASE)return base;
 const supported=Math.min(balance,INITIAL_BASE+realized,equity);
 return Math.max(base,INITIAL_BASE+Math.floor((supported-INITIAL_BASE)/CAPITAL_STEP)*CAPITAL_STEP);
}
export function surplusForFund(base,realized,equity,cash){
 if(![base,realized,equity,cash].every(Number.isFinite)||base<INITIAL_BASE)return null;
 return Math.max(0,Math.floor((Math.min(equity-base,realized-(base-INITIAL_BASE),cash)+1e-9)*100)/100);
}

// Reserve net realized gains above the already compounded base, without double counting equity.
export function profitVault(base,realized,cash){
 if(![base,realized,cash].every(Number.isFinite)||base<INITIAL_BASE)return {target:null,reserved:null,shortfall:null,spendable:0};
 const target=Math.max(0,Math.floor((realized-(base-INITIAL_BASE)+1e-9)*100)/100);
 const reserved=Math.min(target,Math.max(0,Math.floor((cash+1e-9)*100)/100));
 return {target,reserved,shortfall:Math.max(0,Math.round((target-reserved)*100)/100),spendable:Math.max(0,cash-target)};
}
export function vaultEntryCapital(base,balance,realized,committed,maxTrade){
 if(![base,balance,realized,committed,maxTrade].every(Number.isFinite))return 0;
 return Math.max(0,Math.min(maxTrade,base-committed,profitVault(base,realized,balance-committed).spendable));
}
export function cashSupportedBase(base,balance,realized,equity,cash){
 if(![base,cash].every(Number.isFinite))return base;
 const candidate=nextCapitalBase(base,balance,realized,equity);
 // No promotion without cash backing the full net reserve before compounding.
 const vault=profitVault(base,realized,cash);
 return vault.target!==null&&vault.shortfall===0?candidate:base;
}
