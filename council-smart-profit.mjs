// Council-only paper exit experiment. No broker access or entry changes.
export const SMART_MINIMUM=1;
export const SMART_GIVEBACK=.30;
export function smartProfitExit(position,pnl,quoteTime){
 if(!Number.isFinite(pnl)||!Number.isFinite(quoteTime))return null;
 const old=position.councilSmartProfit;
 if(old&&quoteTime<=old.lastTime)return null;
 if(!old){
  if(pnl<SMART_MINIMUM)return null;
  position.councilSmartProfit={peak:pnl,floor:Math.max(SMART_MINIMUM,pnl*(1-SMART_GIVEBACK)),lastTime:quoteTime,activatedAt:new Date(quoteTime).toISOString(),samples:0};
  return null;
 }
 old.lastTime=quoteTime;old.samples++;old.peak=Math.max(old.peak,pnl);old.floor=Math.max(SMART_MINIMUM,old.peak*(1-SMART_GIVEBACK));
 return pnl>=SMART_MINIMUM&&pnl<=old.floor?'Council Smart Profit / trailing giveback':null;
}
