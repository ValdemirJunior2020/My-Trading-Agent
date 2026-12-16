// Active Fresh Start entry protection; historical observations remain intact. All historical inputs come from the Fresh Start ledger.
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
 if(abovePct!==null&&abovePct>0)reasons.push('Above previous profitable exit; requires stronger breakout confirmation');
 if(minutesSinceExit!==null&&minutesSinceExit<30)reasons.push('Repeat purchase within 30 minutes of profitable sale');
 return {...h,entry,abovePct,minutesSinceExit,decision:reasons.length?'CAUTION':abovePct===null?'NO PRIOR EXIT':'REFERENCE ONLY',reasons,mode:'OBSERVATION'};
}
export function protectReentry(trades,ticker,entry,now,analysis){
 const observation=assessReentry(trades,ticker,entry,now),m=analysis?.metrics,b=analysis?.bars?.at(-1),prev=analysis?.bars?.at(-2);
 const lastSale=trades.filter(t=>t.ticker===ticker&&validTime(t.closed)&&Date.parse(t.closed)<=now).sort((a,b)=>Date.parse(a.closed)-Date.parse(b.closed)).at(-1);
 const sinceSale=lastSale?(now-Date.parse(lastSale.closed))/60000:null;
 const above=observation.abovePct!==null&&observation.abovePct>0;
 const confirmed=above&&analysis?.status==='BREAKOUT DETECTED'&&[m?.relativeBarVolume,m?.resistance,m?.ema9,m?.ema21,m?.vwap,b?.close,b?.open,prev?.high].every(Number.isFinite)&&m.relativeBarVolume>=2&&m.ema9>m.ema21&&b.close>b.open&&b.close>Math.max(m.resistance,m.vwap,prev.high,observation.lastExit)&&positive(entry)&&entry<=b.close*1.003;
 const blocked=sinceSale!==null&&sinceSale<30?'Re-entry cooldown: 30 minutes after any sale':above&&!confirmed?'Re-entry above last profitable exit: stronger breakout required':null;
 return {...observation,mode:'ACTIVE',minutesSinceAnySale:sinceSale,strongBreakout:!!confirmed,blocked:!!blocked,decision:blocked?'BLOCKED':above?'CONFIRMED BREAKOUT':observation.lastExit===null?'NO PRIOR EXIT':'REFERENCE ONLY',reasons:blocked?[blocked]:above?['Stronger breakout confirmed after cooldown']:[]};
}
export function priceMemoryReport(account,symbols,now){
 const entries=[...account.trades,...(account.positions??(account.position?[account.position]:[]))];
 const tagged=entries.filter(p=>['OBSERVATION','ACTIVE'].includes(p.priceMemory?.mode));
 const closed=tagged.filter(p=>Number.isFinite(p.pnl)&&validTime(p.closed));
 const cautions=tagged.filter(p=>p.priceMemory.decision==='CAUTION');
 const cautionClosed=closed.filter(p=>p.priceMemory.decision==='CAUTION');
 const comparisonClosed=closed.filter(p=>p.priceMemory.decision!=='CAUTION');
 const stats=rows=>({count:rows.length,net:rows.reduce((n,t)=>n+t.pnl,0),wins:rows.filter(t=>t.pnl>0).length,averageHoldMinutes:rows.length&&rows.every(t=>validTime(t.opened)&&Date.parse(t.closed)>=Date.parse(t.opened))?rows.reduce((n,t)=>n+(Date.parse(t.closed)-Date.parse(t.opened))/60000,0)/rows.length:null});
 return {mode:'ACTIVE',blockedLatestScan:(account.automation?.scan?.priceMemory??[]).filter(p=>p.blocked===true).length,symbols:symbols.map(ticker=>priceHistory(account.trades,ticker,now)),latestScan:account.automation?.scan?.priceMemory??[],observedEntries:tagged.length,cautionEntries:cautions.length,cautionClosed:stats(cautionClosed),comparisonClosed:stats(comparisonClosed),cautionOpen:cautions.filter(p=>!p.closed).length,observedSessions:new Set(tagged.map(p=>p.openedDay).filter(Boolean)).size};
}
