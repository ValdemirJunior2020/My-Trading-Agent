// Live-only thresholds. Paper smart-profit defaults remain unchanged.
import {trailingProfit} from './profit-protection.mjs';
export const LIVE_MIN_NET_PROFIT=0.90;
export const LIVE_MIN_NET_PROFIT_CENTS=Math.round(LIVE_MIN_NET_PROFIT*100);
export const liveProfitCents=pnl=>Number.isFinite(pnl)?Math.floor((pnl+1e-9)*100):NaN;
export function validLivePeak(p){
 return Number.isSafeInteger(p?.peakProfitCents)&&p.peakProfitCents>=0&&typeof p.peakObservedAt==='string'&&Number.isFinite(Date.parse(p.peakObservedAt));
}
export function liveTrailingExit(p,pnl,quoteTime){
 const current=liveProfitCents(pnl);
 if(!validLivePeak(p)||!Number.isFinite(quoteTime)||quoteTime<Date.parse(p.peakObservedAt)||current<LIVE_MIN_NET_PROFIT_CENTS||current>p.peakProfitCents)return null;
 // Reuse the paper giveback calculation on a disposable cents-denominated
 // view. The durable peak is never initialized or advanced by this decision.
 return trailingProfit({peakProfit:p.peakProfitCents},current,{activation:100,giveback:.30,minGiveback:0,minimumFloor:LIVE_MIN_NET_PROFIT_CENTS})?'PROFIT_TAKING':null;
}
