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
