// Original Lion only. Permanent entry universe; ongoing paper exit experiment.
// Entry universe only. Alphabet Class A remains eligible solely for a verified profitable exit.
export const FOCUS_SYMBOLS=Object.freeze(['VOO','MSFT','AAPL','AMZN','META','NVDA','AMD','TSLA']);
export const EXIT_ONLY_SYMBOLS=Object.freeze(['GOOGL']);
export function focusOrderAllowed(ticker,side){
 return side==='BUY'?FOCUS_SYMBOLS.includes(ticker):side==='SELL'&&(FOCUS_SYMBOLS.includes(ticker)||EXIT_ONLY_SYMBOLS.includes(ticker));
}
// Held symbols outside the entry scan still need current exit quotes. No new entry candidates.
export function heldExitQuoteSymbols(holdings,entrySymbols=FOCUS_SYMBOLS){
 return [...new Set(holdings.map(p=>p.ticker).filter(t=>typeof t==='string'&&focusOrderAllowed(t,'SELL')&&!entrySymbols.includes(t)))];
}
export const FOCUS_START='2026-12-10';
export function focusActive(date){return true}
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
