// Read-only goal context: never controls order sizing, exits or approval thresholds.
import {weeklyGoal,accountSnapshot,learningSummary} from './validation-lab.mjs';
const finite=x=>Number.isFinite(x)?x:null;
const metrics=m=>Object.fromEntries(Object.entries(m??{}).filter(([k,v])=>/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(k)&&Number.isFinite(v)).slice(0,16));
const ticker=x=>typeof x==='string'&&/^[A-Z][A-Z0-9.]{0,9}$/.test(x)?x:null;
const closed=t=>({ticker:ticker(t.ticker),pnl:finite(t.pnl),minutes:finite(t.minutes),worst:finite(t.worst),metrics:metrics(t.metrics)});
const open=p=>({ticker:ticker(p.ticker),unrealized:finite(p.unrealized),worst:finite(p.worst),heldSeconds:finite(p.heldSeconds),invested:finite(p.invested),metrics:metrics(p.metrics)});
const lessons=x=>x?{closedSample:finite(x.sample),averageClosed:finite(x.average),best:(Array.isArray(x.best)?x.best:[]).slice(0,2).map(closed),lowest:(Array.isArray(x.lowest)?x.lowest:[]).slice(0,2).map(closed),unresolved:(Array.isArray(x.open)?x.open:[]).slice(0,6).map(open)}:null;
export function goalContext(account,validation,now){
 const raw=validation?.version===1&&Array.isArray(validation.samples?.council)?validation.samples.council:[];
 const samples=raw.filter(s=>s&&typeof s.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s.date)&&Number.isFinite(s.equity)&&Number.isFinite(Date.parse(s.time))&&Date.parse(s.time)<=now).sort((a,b)=>a.date.localeCompare(b.date)||Date.parse(a.time)-Date.parse(b.time));
 const w=weeklyGoal(account,samples,now),s=accountSnapshot(account,now);
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
 const prior=validation?.version===1&&Array.isArray(validation.daily)?validation.daily.filter(d=>d&&typeof d.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d.date)&&d.date<today).sort((a,b)=>a.date.localeCompare(b.date)).at(-1):null;
 return {objective:'100 USD NET marked equity gain per week; aspirational, not required income',week:w.week,target:w.target,weeklyRealized:w.realized,realizedRemaining:w.remaining,weeklyNet:w.net,netRemaining:w.netRemaining,baselineDate:samples.filter(x=>x.date<w.week).at(-1)?.date??null,baselineSource:w.baselineSource,sessionsRemaining:w.days,realizedPacePerSession:w.pace,equity:s.equity,cash:s.cash,invested:s.invested,openPnl:s.equity===null?null:s.equity-account.balance,openCount:s.open.length,availableSlots:Math.max(0,6-s.open.length),councilLessons:lessons(learningSummary(account,now)),originalHistoricalLessons:prior?{date:prior.date,observations:lessons(prior.accounts?.original?.learning)}:null,note:'Closed outcomes exclude unresolved holdings. Original historical observations are a separate experiment, not proof of a signal. Null means unavailable. Do not infer causal lessons from small samples.'};
}
export function goalPrompt(context){
 const compact=(k,v)=>typeof v==='number'?(Number.isFinite(v)?Number(v.toFixed(3)):null):v;
 const short=x=>x?{closed:x.closedSample,avg:x.averageClosed,best:x.best?.slice(0,1).map(t=>({ticker:t.ticker,pnl:t.pnl,worst:t.worst,rsi:t.metrics?.rsi,volume:t.metrics?.relativeVolume,minutes:t.minutes})),open:x.unresolved?.slice(0,6).map(p=>({ticker:p.ticker,pnl:p.unrealized,worst:p.worst,rsi:p.metrics?.rsi,volume:p.metrics?.relativeVolume,heldSeconds:p.heldSeconds}))}:null;
 const {target,weeklyRealized,realizedRemaining,weeklyNet,netRemaining,sessionsRemaining,equity,cash,invested,openPnl,availableSlots,baselineSource}=context;
 return 'Goal $100 weekly NET paper equity gain, not guaranteed. never chase the target or relax risk; WAIT is acceptable. Null means unavailable. Historical observations are not causal evidence. '+JSON.stringify({target,weeklyRealized,realizedRemaining,weeklyNet,netRemaining,sessionsRemaining,equity,cash,invested,openPnl,availableSlots,baselineSource,council:short(context.councilLessons),original:short(context.originalHistoricalLessons?.observations)},compact);
}
