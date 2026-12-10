// Original Lion only. Temporary entry universe; ongoing paper exit experiment.
export const FOCUS_SYMBOLS=Object.freeze(['VOO','MSFT','AAPL','GOOGL','AMZN','META','NVDA','AMD','TSLA']);
export const FOCUS_START='2026-12-10',FOCUS_END='2026-12-11';
export function focusActive(date){return typeof date==='string'&&date>=FOCUS_START&&date<=FOCUS_END}
export function originalEntrySymbols(symbols,date){return focusActive(date)?symbols.filter(t=>FOCUS_SYMBOLS.includes(t)):symbols}
export function originalSmartEnabled(date){return typeof date==='string'&&date>=FOCUS_START}
export function originalSmartExit(position,pnl,quoteTime){
 if(!Number.isFinite(pnl)||!Number.isFinite(quoteTime))return null;
 const old=position.originalSmartProfit;
 if(old&&quoteTime<=old.lastTime)return null;
 if(!old){if(pnl<1)return null;position.originalSmartProfit={peak:pnl,floor:Math.max(1,pnl*.7),lastTime:quoteTime,activatedAt:new Date(quoteTime).toISOString(),samples:0};return null}
 old.lastTime=quoteTime;old.samples++;old.peak=Math.max(old.peak,pnl);old.floor=Math.max(1,old.peak*.7);
 return pnl>=1&&pnl<=old.floor?'Original Smart Profit / trailing giveback':null;
}
