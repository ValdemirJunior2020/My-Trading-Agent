// Broker-only market history. Uses the already supported five-minute regular
// contract in five-calendar-day batches. No Yahoo/AI output authorizes orders.
import {payload,normalizeBars} from './robinhood-data.mjs';
import {regularSession} from './market-calendar.mjs';
import {memoryWindow,checkPriceMemory30d} from './price-memory-30d.mjs';
const BAR=300000,DAY=86400000;
const valid=b=>[b.time,b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)&&b.low>0&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close)&&b.volume>=0&&b.time%BAR===0;
function dailyBars(data,ticker,dates,now){
 const bars=normalizeBars(data,ticker,now),group=new Map();
 for(const b of bars){
  if(!Number.isFinite(b.time))continue;
  const s=regularSession(b.time);
  if(!s.open||!dates.includes(s.date))continue;
  if(!group.has(s.date))group.set(s.date,[]);
  group.get(s.date).push(b);
 }
 const result=[];
 for(const date of dates){
  const day=group.get(date)??[],s=regularSession(Date.parse(date+'T17:00:00Z'));
  if(day.length!==(s.closeMinute-570)/5||!day.every((b,i)=>valid(b)&&b.time===day[0].time+i*BAR))continue;
  // Verify exact session start and end, not just a plausible count.
  if(regularSession(day[0].time-BAR).open||regularSession(day.at(-1).time+BAR).open)continue;
  result.push({date,high:Math.max(...day.map(b=>b.high)),close:day.at(-1).close});
 }
 return result;
}
export function createLivePriceMemory30d({historyCall,symbols,clock=Date.now}){
 const tickers=[...new Set(symbols)],records=new Map(tickers.map(x=>[x,new Map()]));
 let window=null,jobs=[],busy=false,lastAttempt=null,lastSuccess=null;
 function roll(){
  const next=memoryWindow(clock());
  if(window&&next?.date===window.date)return;
  window=next;jobs=[];lastAttempt=null;lastSuccess=null;
  for(const byDate of records.values())byDate.clear();
  if(!next)return;
  const start=Date.parse(next.startDate+'T00:00:00Z'),end=Date.parse(next.endDate+'T00:00:00Z');
  for(let a=start;a<end;a+=5*DAY){
   const b=Math.min(end,a+5*DAY),dates=next.dates.filter(d=>Date.parse(d+'T00:00:00Z')>=a&&Date.parse(d+'T00:00:00Z')<b);
   if(dates.length)jobs.push({a,b,dates,due:0});
  }
 }
 function check(ticker,price,now=clock()){
  roll();
  const r=checkPriceMemory30d({daily:[...(records.get(ticker)?.values()??[])],price,now});
  if(window?.date!==r.asOfDate)return {...r,allowed:false,status:'UNVERIFIED',reason:'30-day history date changed'};
  return r;
 }
 async function refreshOne(){
  roll();if(busy||!window||typeof historyCall!=='function')return;
  const now=clock(),job=jobs.filter(j=>j.due<=now&&tickers.some(t=>j.dates.some(d=>!records.get(t).has(d)))).sort((a,b)=>a.due-b.due)[0];
  if(!job)return;busy=true;lastAttempt=now;
  const date=window.date;
  try{
   const missing=tickers.filter(t=>job.dates.some(d=>!records.get(t).has(d)));
   const response=await historyCall({symbols:missing,start_time:new Date(job.a).toISOString(),end_time:new Date(job.b).toISOString(),interval:'5minute',bounds:'regular',adjustment_type:'none'});
   roll();if(window?.date!==date)return;
   const data=payload(response);let count=0;
   for(const ticker of missing)try{
    for(const r of dailyBars(data,ticker,job.dates,clock())){records.get(ticker).set(r.date,r);count++}
   }catch{}
   if(count)lastSuccess=clock();
   job.due=clock()+120000;
  }catch{job.due=clock()+120000}finally{busy=false}
 }
 function report(){
  roll();
  return {mode:'ACTIVE_BUY_ONLY',source:'Robinhood completed regular 5-minute candles',calendarDays:30,currentDayExcluded:true,asOfDate:window?.date??null,startDate:window?.startDate??null,expectedSessions:window?.dates.length??null,busy,lastAttempt,lastSuccess,
   symbols:tickers.map(t=>{const r=check(t,0.01);return {ticker:t,status:r.status==='PASS'?'READY':'WAITING_FOR_VERIFIED_HISTORY',observedSessions:r.observedSessions??0,highestPrice:r.highestPrice??null}})};
 }
 return {check,refreshOne,report};
}
