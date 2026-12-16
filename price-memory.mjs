// Observation only. All historical inputs come from the Fresh Start ledger.
const positive=x=>Number.isFinite(x)&&x>0;
const validTime=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
export function priceHistory(trades,ticker,now=Date.now()){
 const rows=trades.filter(t=>t.ticker===ticker&&positive(t.exit)&&validTime(t.closed)&&Date.parse(t.closed)<=now).sort((a,b)=>Date.parse(a.closed)-Date.parse(b.closed));
 const wins=rows.filter(t=>t.pnl>0),last=wins.at(-1);
 const highs=rows.flatMap(t=>[t.entry,t.exit,positive(t.shares)&&Number.isFinite(t.bestObservedPnl)&&positive(t.entry)?t.entry+(t.bestObservedPnl+(t.fees||0))/t.shares:null]).filter(positive);
 const durations=wins.filter(t=>validTime(t.opened)&&Date.parse(t.closed)>=Date.parse(t.opened)).map(t=>(Date.parse(t.closed)-Date.parse(t.opened))/60000);
 return {ticker,closed:rows.length,wins:wins.length,lastExit:last?.exit??null,lastExitTime:last?.closed??null,highestObserved:highs.length?Math.max(...highs):null,averageWinningHoldMinutes:durations.length?durations.reduce((a,b)=>a+b,0)/durations.length:null};
}
export function assessReentry(trades,ticker,entry,now=Date.now()){
 const h=priceHistory(trades,ticker,now);
 const abovePct=positive(entry)&&positive(h.lastExit)?100*(entry/h.lastExit-1):null;
 const minutesSinceExit=h.lastExitTime?(now-Date.parse(h.lastExitTime))/60000:null;
 const reasons=[];
 if(abovePct!==null&&abovePct>0)reasons.push('Above previous profitable exit; require independent breakout confirmation before any future enforcement');
 if(minutesSinceExit!==null&&minutesSinceExit<30)reasons.push('Repeat purchase within 30 minutes of profitable sale');
 return {...h,entry,abovePct,minutesSinceExit,decision:reasons.length?'CAUTION':abovePct===null?'NO PRIOR EXIT':'REFERENCE ONLY',reasons,mode:'OBSERVATION'};
}
export function priceMemoryReport(account,symbols,now){
 const entries=[...account.trades,...(account.positions??(account.position?[account.position]:[]))];
 const tagged=entries.filter(p=>p.priceMemory?.mode==='OBSERVATION');
 const closed=tagged.filter(p=>Number.isFinite(p.pnl)&&validTime(p.closed));
 const cautions=tagged.filter(p=>p.priceMemory.decision==='CAUTION');
 const cautionClosed=closed.filter(p=>p.priceMemory.decision==='CAUTION');
 const comparisonClosed=closed.filter(p=>p.priceMemory.decision!=='CAUTION');
 const stats=rows=>({count:rows.length,net:rows.reduce((n,t)=>n+t.pnl,0),wins:rows.filter(t=>t.pnl>0).length,averageHoldMinutes:rows.length&&rows.every(t=>validTime(t.opened)&&Date.parse(t.closed)>=Date.parse(t.opened))?rows.reduce((n,t)=>n+(Date.parse(t.closed)-Date.parse(t.opened))/60000,0)/rows.length:null});
 return {mode:'OBSERVATION',symbols:symbols.map(ticker=>priceHistory(account.trades,ticker,now)),latestScan:account.automation?.scan?.priceMemory??[],observedEntries:tagged.length,cautionEntries:cautions.length,cautionClosed:stats(cautionClosed),comparisonClosed:stats(comparisonClosed),cautionOpen:cautions.filter(p=>!p.closed).length,observedSessions:new Set(tagged.map(p=>p.openedDay).filter(Boolean)).size};
}
