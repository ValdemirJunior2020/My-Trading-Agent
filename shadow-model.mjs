// Read-only, fixed-size comparisons. Never import a broker or account here.
import {regularSession} from './market-calendar.mjs';
import {trailingProfit} from './profit-protection.mjs';

const BAR=300000;
const shadowTimeFormat=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const minute=t=>{const [h,m]=shadowTimeFormat.format(t).split(':').map(Number);return h*60+m};
const round=n=>Math.round(n*100)/100;
export const model={
  version:1,notionalUSD:300,frictionBpsEachSide:5,activationUSD:1,giveback:0.30,floorUSD:0.90,
  runs:10000,minFullSessions:20,barMinutes:5,
  entry:'Observed replay uses next bar open. Simulations approximate that open with the signal close. Fixed fractional notional, estimated costs.',
  exit:'5m close marks only. $1 peak then 30% giveback at or above $0.90. Day-end open marks are unrealized. No overnight forecast.',
  comparison:'First opening range close above 09:30–09:45 ET high vs first monitored Lion breakout per ticker/day. Independent scenarios, no portfolio limits or assumed fills.',
  sampling:'Prior full regular sessions only. Independent same-time 5m returns. Simulated frequencies are not forecasts.'
};
export function validBar(b){
  return b&&[b.open,b.high,b.low,b.close,b.volume,b.time].every(Number.isFinite)&&b.time%BAR===0&&
    b.volume>=0&&b.low>0&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close);
}
export function historyFrom(chart,ticker,date){
  const r=chart?.chart?.result?.[0],q=r?.indicators?.quote?.[0];
  if(r?.meta?.symbol!==ticker||r.meta.dataGranularity!=='5m'||!Array.isArray(r.timestamp)||!q)throw Error('Bad history');
  const groups=new Map();
  for(const [i,seconds] of r.timestamp.entries()){
    if(!Number.isSafeInteger(seconds)||seconds<0||seconds>5000000000)continue;
    const time=seconds*1000,s=regularSession(time);
    if(!s.open||s.earlyClose||s.date>=date)continue;
    if(!groups.has(s.date))groups.set(s.date,[]);
    groups.get(s.date).push({time,open:q.open?.[i],high:q.high?.[i],low:q.low?.[i],close:q.close?.[i],volume:q.volume?.[i]});
  }
  return [...groups.values()].filter(d=>d.length===78&&minute(d[0].time)===570&&
    d.every((b,i)=>validBar(b)&&b.time===d[0].time+i*BAR)).sort((a,b)=>a[0].time-b[0].time).slice(-60);
}
export function openingRange(bars){
  if(bars.length<3)return {status:'FORMING'};
  const first=bars.slice(0,3),high=Math.max(...first.map(b=>b.high)),low=Math.min(...first.map(b=>b.low));
  const trigger=bars.slice(3).find(b=>b.close>high);
  return {status:trigger?'TRIGGERED':'WAITING',high,low,signalAt:trigger?trigger.time+BAR:null};
}
function position(price){
  const entry=price*(1+model.frictionBpsEachSide/10000);
  return {entry,shares:model.notionalUSD/entry,peakProfit:0,worst:0,pnl:null,exit:false};
}
function mark(p,price){
  const pnl=Math.floor(((price*(1-model.frictionBpsEachSide/10000)-p.entry)*p.shares+1e-9)*100)/100;
  p.pnl=pnl;p.worst=Math.min(p.worst,pnl);
  p.exit=pnl>=model.floorUSD&&trailingProfit(p,pnl,{activation:model.activationUSD,giveback:model.giveback,minGiveback:0,minimumFloor:model.floorUSD});
}
export function track(bars,signalAt){
  const after=bars.filter(b=>b.time>=signalAt);
  if(!after.length||after[0].time!==signalAt)return {status:'AWAITING_NEXT_BAR'};
  const p=position(after[0].open);
  for(const b of after){
    mark(p,b.close);
    if(p.exit)return {...p,status:'SIMULATED_EXIT',asOf:b.time+BAR};
  }
  return {...p,status:'OPEN_MARK',asOf:after.at(-1).time+BAR};
}
export function simulate(days,signalAt,price,seed=19){
  const s=regularSession(signalAt),start=(minute(signalAt)-570)/5,end=(s.closeMinute-570)/5;
  const prior=days.filter(d=>d[0].time<signalAt&&regularSession(d[0].time).date<s.date);
  const info={signalAt,referencePrice:price,fullSessions:prior.length,seed};
  if(!s.open||!Number.isInteger(start)||start<1||!Number.isFinite(price)||price<=0)return {...info,status:'OUTSIDE_WINDOW'};
  if(prior.length<model.minFullSessions)return {...info,status:'INSUFFICIENT_HISTORY'};
  const pool=prior.map(d=>d.map((b,i)=>b.close/(i?d[i-1].close:b.open)));
  let state=seed,exits=0,openNegative=0,sum=0,activation=0;
  const marks=[];
  for(let n=0;n<model.runs;n++){
    const p=position(price);let v=price;
    for(let i=start;i<end;i++){
      state=(Math.imul(1664525,state)+1013904223)>>>0;
      const j=Math.floor(state/4294967296*pool.length);
      v*=i===start?prior[j][i].close/prior[j][i].open:pool[j][i];
      mark(p,v);if(p.exit)break;
    }
    if(p.peakProfit>=model.activationUSD)activation++;
    if(p.exit)exits++;else if(p.pnl<0)openNegative++;
    sum+=p.pnl;marks.push(p.pnl);
  }
  marks.sort((a,b)=>a-b);
  return {...info,status:'SIMULATED',runs:model.runs,activation,exits,openNegative,
    openNonnegative:model.runs-exits-openNegative,meanMarkedUSD:round(sum/model.runs),p05USD:marks[Math.floor(.05*model.runs)],
    firstSession:regularSession(prior[0][0].time).date,lastSession:regularSession(prior.at(-1)[0].time).date};
}
export function benchmark(days){
  const outcomes=[];
  for(const day of days){
    const signal=openingRange(day).signalAt;
    if(signal&&signal<=day.at(-1).time)outcomes.push(track(day,signal));
  }
  return {sessions:days.length,tradableTriggers:outcomes.length,exits:outcomes.filter(p=>p.exit).length,
    openNegative:outcomes.filter(p=>!p.exit&&p.pnl<0).length,
    meanMarkedUSD:outcomes.length?round(outcomes.reduce((s,p)=>s+p.pnl,0)/outcomes.length):null};
}

// Only project OHLCV. Never serialize monitor text, personal settings, or arbitrary API fields.
export function observe(state,row,now,history,calculatedAt=now){
  const session=regularSession(now);
  if(!session.open||state.date!==session.date)return;
  const list=Array.isArray(row?.bars)?row.bars.slice(-100):[];
  for(const b of list){
    if(!validBar(b)||b.time+BAR>now)continue;
    const s=regularSession(b.time);
    if(!s.open||s.date!==session.date)continue;
    const {time,open,high,low,close,volume}=b;
    state.bars[time]??={time,open,high,low,close,volume};
  }
  const bars=Object.values(state.bars).sort((a,b)=>a.time-b.time);
  if(!bars.length){state.feed='WAITING_FOR_BARS';return}
  const last=bars.at(-1),asOf=last.time+BAR;
  if(minute(bars[0].time)!==570||bars.some((b,i)=>b.time!==bars[0].time+i*BAR)){
    state.feed='INCOMPLETE_SESSION';return;
  }
  state.asOf=asOf;
  state.feed=now-asOf>390000?'STALE':'OBSERVED';
  state.range=openingRange(bars);
  if(state.feed==='OBSERVED'&&row?.pattern==='BREAKOUT DETECTED'&&list.at(-1)?.time===last.time)
    state.lionSignalAt??=asOf;
  for(const [name,at] of [['orb',state.range.signalAt],['lion',state.lionSignalAt]]){
    if(!at)continue;
    const scenario=state[name]??={signalAt:at,detectedAt:now};
    scenario.observed=track(bars,at);
    // Seed the simulation at the signal close, without reading any later OHLCV.
    const price=bars.find(b=>b.time===at-BAR).close;
    if(scenario.simulation?.status!=='SIMULATED'&&history){
      scenario.simulation=simulate(history,at,price);
      scenario.simulation.computedAt=calculatedAt;
    }
  }
}
