// Pure historical-price ceiling; no broker/order calls. Calendar dates are ET.
// Strict gate: proposed price < highest high in the preceding 30 calendar days,
// using ALL expected completed regular sessions; today's session is excluded.
import {regularSession} from './market-calendar.mjs';
const DAY=86400000;
export function memoryWindow(now){
 const s=regularSession(now);if(!s.verified)return null;
 const end=Date.parse(s.date+'T00:00:00Z'),start=end-30*DAY,dates=[];
 for(let t=start;t<end;t+=DAY){
  const date=new Date(t).toISOString().slice(0,10),noon=regularSession(t+16*3600000);
  if(!noon.verified||noon.date!==date)return null;
  // 11/12 ET is inside regular and early-close sessions in both EST and EDT.
  if(noon.open)dates.push(date);
 }
 return {date:s.date,startDate:new Date(start).toISOString().slice(0,10),endDate:s.date,dates};
}
const money=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
export function checkPriceMemory30d({daily,price,now=Date.now()}={}){
 const window=memoryWindow(now),unknown=reason=>({status:'UNVERIFIED',allowed:false,reason,...(window?{asOfDate:window.date,startDate:window.startDate,expectedSessions:window.dates.length}:{})});
 if(!window||!Array.isArray(daily)||!money(price))return unknown('30-day price memory unavailable');
 const byDate=new Map(),needed=new Set(window.dates);
 for(const r of daily){
  if(!needed.has(r?.date))continue;
  if(byDate.has(r.date)||!money(r.high)||!money(r.close)||r.close>r.high)return unknown('Duplicate or invalid historical session');
  byDate.set(r.date,r);
 }
 if(byDate.size!==needed.size||!needed.size)return {...unknown('Incomplete 30-day price history'),observedSessions:byDate.size};
 const rows=[...byDate.values()],high=Math.max(...rows.map(r=>r.high));
 // Broker prices can have sub-cent precision. Do not round the available high up.
 // Treat floating-point equality conservatively: a matching high never passes.
 const allowed=price+1e-8<high;
 return {status:allowed?'PASS':'SKIP',allowed,reason:allowed?'Price strictly below prior 30-day high':'Proposed buy at or above prior 30-day high',asOfDate:window.date,startDate:window.startDate,expectedSessions:needed.size,observedSessions:byDate.size,highestPrice:high,proposedPrice:price,daysReached:rows.filter(r=>r.high+1e-8>=price).length,daysClosedAtOrAbove:rows.filter(r=>r.close+1e-8>=price).length};
}
