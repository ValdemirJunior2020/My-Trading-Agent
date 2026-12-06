// Independent post-sale observations. No orders, account balances, or primary positions are modified.
function state(lab){return lab.shadowProfit??={records:[],skipped:0}}
export function recordShadowSales(lab,trades){
 let changed=false;
 for(const t of trades){
  if(t.reason!=='Recovered / minimum net profit'||!Number.isFinite(t.pnl)||t.pnl<1||!Number.isFinite(t.entry)||!Number.isFinite(t.shares)||t.shares<=0||!Number.isFinite(t.friction)||!Number.isFinite(Date.parse(t.closed)))continue;
  const s=state(lab),id=t.ticker+'|'+t.opened+'|'+t.closed;
  if(s.records.some(r=>r.id===id))continue;
  if(s.records.filter(r=>r.status==='HOLD').length>=20){s.skipped++;changed=true;continue}
  s.records.push({id,ticker:t.ticker,entry:t.entry,shares:t.shares,friction:t.friction,fees:t.fees||0,baseline:t.pnl,closedAt:t.closed,lastTime:Date.parse(t.closed),lastPnl:t.pnl,peak:t.pnl,low:t.pnl,floor:Math.max(1,t.pnl*.7),samples:0,status:'HOLD'});
  changed=true;
 }
 return changed;
}
export function shadowSymbols(lab){return [...new Set((lab.shadowProfit?.records||[]).filter(r=>r.status==='HOLD').map(r=>r.ticker))]}
export function stepShadow(lab,quotes,now,isFresh){
 let changed=false;
 for(const r of lab.shadowProfit?.records||[]){
  if(r.status!=='HOLD')continue;
  const q=quotes[r.ticker];if(!isFresh(q,now))continue;
  const time=Math.min(q.quoteTime,q.bidTime,q.askTime);
  if(!Number.isFinite(time)||time<=r.lastTime)continue;
  const pnl=(q.bid*(1-r.friction)-r.entry)*r.shares-r.fees;if(!Number.isFinite(pnl))continue;
  r.lastTime=time;r.lastPnl=pnl;r.samples++;r.peak=Math.max(r.peak,pnl);r.low=Math.min(r.low,pnl);r.floor=Math.max(1,r.peak*.7);changed=true;
  if(pnl>=1&&pnl<=r.floor){r.status='EXIT';r.exitPnl=pnl;r.exitTime=new Date(time).toISOString();r.extra=pnl-r.baseline;}
 }
 return changed;
}
export function shadowReport(lab){
 const s=lab.shadowProfit||{records:[],skipped:0},done=s.records.filter(r=>r.status==='EXIT'),pending=s.records.filter(r=>r.status==='HOLD');
 return {mode:'SHADOW ONLY',minimum:1,giveback:.3,observations:s.records.length,completed:done.length,pending:pending.length,skipped:s.skipped,baselineCompleted:done.reduce((n,r)=>n+r.baseline,0),shadowCompleted:done.reduce((n,r)=>n+r.exitPnl,0),extra:done.reduce((n,r)=>n+r.extra,0),records:[...pending,...done.slice(-12).reverse()]};
}
