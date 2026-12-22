// Independent, read-only overnight dataset. Only historical/quote callbacks;
// no account, order client, journal, strategy mutation, or trading authorization.
import {mkdir,readFile,writeFile,rename,lstat} from 'node:fs/promises';
import {payload} from './robinhood-data.mjs';
import {connectionCategory} from './connection-guardian.mjs';
import {normalizeNonRegularQuote} from './overnight-check.mjs';
import {liveMarketSession} from './live-market-session.mjs';
import {regularSession} from './market-calendar.mjs';
import {FOCUS_SYMBOLS} from './original-focus.mjs';
import {zipStore} from './analysis-export.mjs';
const BAR=300000,DAY=86400000,SOURCE='Robinhood MCP all_day_trading / completed 5-minute overnight bars';
const TARGET=30, round=(n,d=4)=>Math.round(n*10**d)/10**d;
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function et(t){const p=Object.fromEntries(fmt.formatToParts(new Date(t)).map(x=>[x.type,x.value]));return {date:p.year+'-'+p.month+'-'+p.day,minute:Number(p.hour)*60+Number(p.minute)}}
function dayShift(date,days){return new Date(Date.parse(date+'T12:00:00Z')+days*DAY).toISOString().slice(0,10)}
function etTime(date,hour){const approx=Date.parse(date+'T'+String(hour).padStart(2,'0')+':00:00Z');const p=et(approx),diff=(Date.parse(date+'T00:00:00Z')-Date.parse(p.date+'T00:00:00Z'))/DAY;return approx+(diff*1440+hour*60-p.minute)*60000}
const iso=t=>new Date(t).toISOString();
export function overnightWindow(date){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date)))return null;
 const start=etTime(dayShift(date,-1),20),end=etTime(date,7);
 // Conservative calendar already used by Lion: no weekends, holiday/early closes,
 // or unverified exchange calendar. Never infer that a missing bar was a closure.
 const a=liveMarketSession(start,true),b=liveMarketSession(end-BAR,true);
 if(!a.open||!b.open||a.segment!=='overnight'||b.segment!=='overnight'||b.date!==date)return null;
 return {date,start,end,expected:(end-start)/BAR};
}
export function recentNights(now,count=TARGET){
 const {date,minute}=et(now);let d=minute>=1200?dayShift(date,1):date;const out=[];
 for(let i=0;i<95&&out.length<count;i++,d=dayShift(d,-1)){const w=overnightWindow(d);if(w&&w.start<now)out.push(w)}
 return out;
}
// Keep the currently forming night alongside 30 finished windows, not in place of one.
const reportNights=now=>{const w=recentNights(now,TARGET+1);return w[0]?.end>now?w:w.slice(0,TARGET)};
const num=x=>typeof x==='number'||typeof x==='string'&&x.trim()!==''?Number(x):NaN;
function validBar(b,w,now){
 return Number.isInteger(b?.time)&&b.time%BAR===0&&b.time>=w.start&&b.time+BAR<=Math.min(now,w.end)&&[b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)&&b.low>0&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close)&&b.volume>=0;
}
const same=(a,b)=>['open','high','low','close','volume'].every(k=>a[k]===b[k]);
export function parseOvernightBars(data,ticker,w,now,observedAt=now){
 const rows=data?.results?.filter(r=>r.symbol===ticker);
 if(rows?.length!==1||rows[0].bounds!=='24_7_equity'||rows[0].interval!=='5minute'||!Array.isArray(rows[0].bars))return {status:'UNVERIFIED_RESPONSE',bars:[],conflicts:[],rejected:0};
 const seen=new Map(),conflicts=new Set();let rejected=0;
 for(const x of rows[0].bars){
  const time=Date.parse(x.begins_at);
  if(!Number.isFinite(time)||time<w.start||time>=w.end||time+BAR>now)continue;
  const b={time,open:num(x.open_price),high:num(x.high_price),low:num(x.low_price),close:num(x.close_price),volume:num(x.volume),firstSeenAt:observedAt,interpolationExplicitlyFalse:x.interpolated===false};
  if(x.session!=='overnight'||x.interpolated===true||!validBar(b,w,now)){rejected++;continue}
  if(seen.has(time)&&!same(seen.get(time),b)){conflicts.add(time);continue}seen.set(time,b);
 }
 return {status:'RECEIVED',bars:[...seen.values()].filter(b=>!conflicts.has(b.time)).sort((a,b)=>a.time-b.time),conflicts:[...conflicts],rejected};
}
function empty(w,symbols){return {version:1,mode:'SHADOW_ONLY',source:SOURCE,date:w.date,start:w.start,end:w.end,lastAttemptAt:null,lastSuccessAt:null,symbols:Object.fromEntries(symbols.map(t=>[t,{bars:[],quotes:[],conflicts:[],rejected:0,status:'NOT_COLLECTED',quoteStatus:'NOT_SAMPLED'}]))}}
function validQuote(q,w){return Number.isFinite(q?.observedAt)&&q.observedAt>=w.start&&q.observedAt<w.end&&[q.price,q.bid,q.ask].every(x=>Number.isFinite(x)&&x>0)&&q.ask>=q.bid&&[q.quoteTime,q.bidTime,q.askTime].every(t=>Number.isFinite(t)&&t>=w.start&&t<=q.observedAt&&q.observedAt-t<=90000)}
function checkFile(j,w,symbols){
 if(j?.version!==1||j.mode!=='SHADOW_ONLY'||j.source!==SOURCE||j.date!==w.date||j.start!==w.start||j.end!==w.end||!j.symbols||![j.lastAttemptAt,j.lastSuccessAt].every(x=>x===null||Number.isFinite(x)&&x>=w.start))throw Error('Invalid archive contract');
 for(const t of symbols){
  const r=j.symbols[t];
  if(!Array.isArray(r?.bars)||!Array.isArray(r.quotes)||!Array.isArray(r.conflicts)||r.bars.length>w.expected||r.quotes.length>w.expected||!r.bars.every(b=>validBar(b,w,w.end)&&Number.isFinite(b.firstSeenAt)&&b.firstSeenAt>=b.time+BAR)||new Set(r.bars.map(b=>b.time)).size!==r.bars.length||r.bars.some((b,i)=>i&&b.time<=r.bars[i-1].time)||r.conflicts.some(x=>!Number.isInteger(x)||x%BAR||x<w.start||x>=w.end)||!r.quotes.every(q=>validQuote(q,w))||new Set(r.quotes.map(q=>Math.floor(q.observedAt/BAR))).size!==r.quotes.length)throw Error('Invalid archive observations');
 }
 return j;
}
export function mergeOvernightBars(record,parsed){
 const map=new Map(record.bars.map(b=>[b.time,b])),conflicts=new Set([...record.conflicts,...parsed.conflicts]);
 for(const b of parsed.bars){const prior=map.get(b.time);if(prior&&!same(prior,b))conflicts.add(b.time);else if(!prior)map.set(b.time,b)}
 // Preserve the first observation. Conflicted slots remain excluded, not silently rewritten.
 return {...record,status:parsed.status,bars:[...map.values()].sort((a,b)=>a.time-b.time),conflicts:[...conflicts].sort((a,b)=>a-b),rejected:parsed.rejected};
}
function quality(r,w,now){
 const expected=Math.max(0,Math.floor((Math.min(now,w.end)-w.start)/BAR)),conflicts=new Set(r.conflicts);
 const bars=r.bars.filter(b=>!conflicts.has(b.time)&&b.time+BAR<=now),seen=new Set(bars.map(b=>b.time));
 const missing=[];for(let i=0;i<expected;i++)if(!seen.has(w.start+i*BAR))missing.push(iso(w.start+i*BAR));
 return {expected,observed:bars.length,missing:missing.length,missingSlotSample:missing.slice(0,8),conflicts:r.conflicts.length,zeroVolume:bars.filter(b=>b.volume===0).length,interpolationFlagUnknown:bars.filter(b=>b.interpolationExplicitlyFalse!==true).length,quoteSamples:r.quotes.length,quoteExpectedSlots:Math.max(0,Math.ceil((Math.min(now,w.end)-w.start)/BAR)),quoteStatus:r.quoteStatus??'NOT_SAMPLED',coveragePct:expected?round(100*bars.length/expected,2):null,status:now<w.end?'IN_PROGRESS':missing.length===0&&expected===w.expected?'COMPLETE':expected?'INCOMPLETE':'NOT_STARTED',bars};
}
function ema(xs,n){let a=xs.slice(0,n).reduce((s,x)=>s+x,0)/n;for(const x of xs.slice(n))a+=(x-a)*2/(n+1);return a}
// Each labelled example uses only 22 preceding/current completed candles.
// Future bars never enter the feature vector. Marks are not fills or net P/L.
export function overnightExamples(bars,{date,ticker,now=Infinity}={}){
 const out=[];let next=0;
 for(let i=21;i<bars.length;i++){
  const history=bars.slice(i-21,i+1),b=history.at(-1),at=b.time+BAR;
  if(at<next||at>now||history.some((x,j)=>j&&x.time-history[j-1].time!==BAR))continue;
  const prior=history.slice(1,-1),mean=prior.reduce((s,x)=>s+x.volume,0)/prior.length,high=Math.max(...prior.map(x=>x.high)),closes=history.map(x=>x.close),e9=ema(closes,9),e21=ema(closes,21);
  if(b.volume<=0||mean<=0||b.close<=high||b.volume/mean<1.5||e9<=e21)continue;
  // Keep one candidate per 30 minutes; no crossing an unavailable bar/night.
  next=at+30*60000;
  const path=bars.slice(i+1,i+13);
  if(path.length!==12||path.some((x,j)=>x.time!==at+j*BAR)||path.at(-1).time+BAR>now)continue;
  const entry=path[0].open,shares=Math.floor(300/entry);
  const mark=(n)=>{const p=path.slice(0,n),last=p.at(-1);return {at:iso(last.time+BAR),close:last.close,returnPct:round((last.close/entry-1)*100),grossMarkUSD:shares?round((last.close-entry)*shares,2):null,adversePct:round((Math.min(entry,...p.map(x=>x.low))/entry-1)*100),favorablePct:round((Math.max(entry,...p.map(x=>x.high))/entry-1)*100)}};
  const recovery=path.findIndex((x,j)=>j>0&&path.slice(0,j).some(p=>p.low<entry)&&x.close>=entry);
  out.push({ticker,date,signalAt:iso(at),entryAt:iso(at),features:{close:b.close,priorHigh:high,ema9:round(e9),ema21:round(e21),relativeVolume:round(b.volume/mean),volume:b.volume},hypotheticalNextOpen:entry,wholeSharesAt300:shares,mark30m:mark(6),mark60m:mark(12),firstLaterCloseRecoveryMinutes:recovery>=0?(recovery+1)*5:null});
 }
 return out;
}
const median=xs=>{const a=xs.slice().sort((x,y)=>x-y),i=Math.floor(a.length/2);return !a.length?null:round(a.length%2?a[i]:(a[i-1]+a[i])/2)};
function buildReport(records,wins,symbols,now,storage,enabled,busy,lastError,disabled){
 const totals=Object.fromEntries(symbols.map(t=>[t,{ticker:t,completeNights:0,partialNights:0,expectedBars:0,verifiedBars:0,quoteSamples:0,quoteExpectedSlots:0,spreads:[],examples:[]}]));
 const nights=[],examples=[];
 for(const w of wins){
  const j=records.get(w.date)??empty(w,symbols),rows=[];
  for(const t of symbols){
   const r=j.symbols[t],q=quality(r,w,now),s=totals[t];s.completeNights+=q.status==='COMPLETE'?1:0;s.partialNights+=q.status==='INCOMPLETE'&&q.observed>0?1:0;s.expectedBars+=q.expected;s.verifiedBars+=q.observed;s.quoteSamples+=q.quoteSamples;s.quoteExpectedSlots+=q.quoteExpectedSlots;
   s.spreads.push(...r.quotes.map(x=>10000*(x.ask-x.bid)/((x.ask+x.bid)/2)));
   // Only fully covered finished nights enter the evaluation sample; archive partial nights too.
   const e=q.status==='COMPLETE'?overnightExamples(q.bars,{date:w.date,ticker:t,now}):[];s.examples.push(...e);examples.push(...e);
   const {bars,...summary}=q;rows.push({ticker:t,...summary,sourceStatus:r.status,invalidRowsLastRead:r.rejected,examples:e.length});
  }
  nights.push({date:w.date,startsAt:iso(w.start),endsAt:iso(w.end),lastAttemptAt:Number.isFinite(j.lastAttemptAt)?iso(j.lastAttemptAt):null,lastSuccessAt:j.lastSuccessAt?iso(j.lastSuccessAt):null,symbols:rows});
 }
 const rows=Object.values(totals).map(({spreads,examples:e,...s})=>{
  const ordered=e.sort((a,b)=>a.signalAt.localeCompare(b.signalAt)),splitDates=[...new Set(nights.filter(n=>n.symbols.find(x=>x.ticker===s.ticker)?.status==='COMPLETE').map(n=>n.date))].sort(),split=splitDates[Math.floor(splitDates.length*.8)]??null;
  const stats=v=>({samples:v.length,mean30mPct:v.length?round(v.reduce((n,x)=>n+x.mark30m.returnPct,0)/v.length):null,mean60mPct:v.length?round(v.reduce((n,x)=>n+x.mark60m.returnPct,0)/v.length):null,negative60m:v.filter(x=>x.mark60m.returnPct<0).length,recoveredAfterEarlierLow:v.filter(x=>x.firstLaterCloseRecoveryMinutes!==null).length,medianRecoveryMinutes:median(v.map(x=>x.firstLaterCloseRecoveryMinutes).filter(Number.isFinite)),worstAdversePct:v.length?Math.min(...v.map(x=>x.mark60m.adversePct)):null});
  return {...s,coveragePct:s.expectedBars?round(100*s.verifiedBars/s.expectedBars,2):null,medianObservedSpreadBps:median(spreads),quoteCoveragePct:s.quoteExpectedSlots?round(100*s.quoteSamples/s.quoteExpectedSlots,2):null,examples:ordered.length,splitDate:split,development:stats(ordered.filter(x=>split&&x.date<split)),holdout:stats(ordered.filter(x=>split&&x.date>=split)),dataGoalMet:s.completeNights>=TARGET};
 });
 return {summary:{mode:'SHADOW_ONLY',orderAccess:false,source:SOURCE,generatedAt:iso(now),status:disabled?'DISABLED':storage!=='OK'?'STORAGE_UNAVAILABLE':!enabled?'NO_BROKER_MARKET_DATA':!regularSession(now).verified?'CALENDAR_UNVERIFIED':busy?'COLLECTING':regularSession(now).open?'PAUSED_REGULAR_HOURS':'WAITING_FOR_NEXT_READ',lastError,storage,goalCompleteNightsPerSymbol:TARGET,retention:'Archive retained by night; latest 30 finished eligible nights plus current in reports/exports',symbols:rows,nights,limitations:['Only eligible verified weekday overnight windows; weekend/holiday exceptions excluded.','A complete candle grid does not prove liquidity or execution. Zero-volume, missing interpolation flags and revised/missing candles are reported.','Quotes sampled prospectively; historical bid/ask and order fills are not reconstructed.','Fixed hypothetical breakout study: next-bar open, whole-share $300 gross marks only; no fill, fees, spread costs, risk authorization or automatic model training.','Chronological 80/20 date split is exploratory; no tuning or deployment from this report.']},examples};
}
// Model research uses finished, complete, conflict-free, explicitly non-interpolated
// positive-volume nights only. No raw broker responses or account information.
export function quantDataset(records,wins,symbols,now){
 const examples=[],quoteCases=[];let completeSymbolNights=0;
 for(const w of [...wins].sort((a,b)=>a.start-b.start)){
  if(w.end>now)continue;
  const archive=records.get(w.date);if(!archive)continue;
  for(const ticker of symbols){
   const r=archive.symbols[ticker];if(!r)continue;
   const q=quality(r,w,now);
   if(q.status!=='COMPLETE'||q.conflicts||q.zeroVolume||q.interpolationFlagUnknown)continue;
   completeSymbolNights++;
   const e=overnightExamples(q.bars,{date:w.date,ticker,now});examples.push(...e);
   const quotes=r.quotes.filter(x=>validQuote(x,w)).sort((a,b)=>a.observedAt-b.observedAt);
   for(const x of e){
    const at=Date.parse(x.signalAt),target=at+12*BAR;
    // Prospective samples only: never reconstruct a spread from candles.
    const entry=quotes.find(q=>q.observedAt>=at&&q.observedAt<at+BAR);
    if(!entry||entry.ask>300||entry.bid<.01)continue;
    const exit=quotes.find(q=>q.observedAt>=target&&q.observedAt<target+BAR&&q.observedAt>entry.observedAt&&q.bid>=.01);
    if(!exit)continue;
    const safe=q=>({observedAt:q.observedAt,bid:q.bid,ask:q.ask});
    quoteCases.push({ticker,date:w.date,signalAt:x.signalAt,entry:safe(entry),exit:safe(exit)});
   }
  }
 }
 return {version:1,mode:'SHADOW_ONLY',completeSymbolNights,examples,quoteCases:quoteCases.slice(-120),totalQuoteCases:quoteCases.length};
}
export function createOvernightResearch({dir,historyCall,quoteCall,clock=Date.now,symbols=FOCUS_SYMBOLS,enabled=true}={}){
 const folder=new URL('overnight-research/',dir),records=new Map();let storage='OK',busy=false,initialized=false,lastRun=null,lastQuoteRead=null,lastError=null,lastHistoryAttemptAt=null,connectionFailures=0,lastConnectionCategory=null;
 const active=enabled&&typeof historyCall==='function';
 const path=w=>new URL(w.date+'.json',folder);
 async function restore(){
  try{await mkdir(folder,{recursive:true});initialized=true;await loadRecent()}catch{storage='UNAVAILABLE'}
 }
 async function loadRecent(){
  const windows=reportNights(clock()),keep=new Set(windows.map(w=>w.date));for(const key of records.keys())if(!keep.has(key))records.delete(key);
  for(const w of windows)if(!records.has(w.date)){
   try{const file=path(w),st=await lstat(file);if(!st.isFile()||st.size>5*1024*1024)throw Error('Unsafe archive');records.set(w.date,checkFile(JSON.parse(await readFile(file,'utf8')),w,symbols))}
   catch(e){if(e.code!=='ENOENT'){storage='UNAVAILABLE';throw e}records.set(w.date,empty(w,symbols))}
  }
 }
 function report(){const now=clock();return buildReport(records,reportNights(now),symbols,now,storage,active,busy,lastError,!enabled)}
 async function save(w,j){const tmp=new URL(w.date+'.'+process.pid+'.tmp',folder);await writeFile(tmp,JSON.stringify(j),{mode:0o600});await rename(tmp,path(w));records.set(w.date,j)}
 async function tick(){
  const now=clock(),session=regularSession(now),minute=et(now).minute;
  if(!active||busy||!initialized||storage!=='OK'||!session.verified||session.open||minute>=568&&minute<570||lastRun!==null&&now-lastRun<120000)return;
  busy=true;lastRun=now;
  try{
   await loadRecent();const windows=reportNights(now),open=windows.find(w=>now>=w.start&&now<w.end);
   const incomplete=w=>symbols.some(t=>quality(records.get(w.date).symbols[t],w,now).status==='INCOMPLETE');
   const due=w=>{const last=records.get(w.date).lastAttemptAt;return last===null||now-last>=6*3600000};
   const currentDue=open&&(records.get(open.date).lastAttemptAt===null||now-records.get(open.date).lastAttemptAt>=BAR);
   const w=currentDue?open:windows.find(x=>x.end<=now&&incomplete(x)&&due(x));
   if(!w)return;
   const j=structuredClone(records.get(w.date));j.lastAttemptAt=now;lastHistoryAttemptAt=now;
   try{
    const data=payload(await historyCall({symbols:[...symbols],start_time:iso(w.start),end_time:iso(Math.min(now,w.end)),interval:'5minute',bounds:'all_day_trading',adjustment_type:'none'}));
    connectionFailures=0;lastConnectionCategory=null;let accepted=0,rows=0;for(const t of symbols){const p=parseOvernightBars(data,t,w,now,clock());j.symbols[t]=mergeOvernightBars(j.symbols[t],p);if(p.status==='RECEIVED')rows++;accepted+=p.bars.length}
    if(accepted)j.lastSuccessAt=clock();lastError=rows!==symbols.length?'PARTIAL_SYMBOL_RESPONSE':accepted===0?'NO_COMPLETED_OVERNIGHT_CANDLES':null;
   }catch(e){lastError='BROKER_HISTORY_UNAVAILABLE';lastConnectionCategory=connectionCategory(e);connectionFailures=['NETWORK','TIMEOUT','PROVIDER','AUTHORIZATION'].includes(lastConnectionCategory)?connectionFailures+1:0;for(const r of Object.values(j.symbols))r.status='READ_FAILED'}
   // New quote samples only while inside this very night. No synthetic historical spreads.
   const qtime=clock();
   if(open?.date===w.date&&qtime<w.end&&typeof quoteCall==='function'&&(lastQuoteRead===null||qtime-lastQuoteRead>=BAR)){
    lastQuoteRead=qtime;for(const r of Object.values(j.symbols))r.quoteStatus='NO_FRESH_QUOTE';
    try{const data=payload(await quoteCall({symbols:[...symbols]})),observedAt=clock();if(observedAt<w.end)for(const t of symbols)try{
     const {price,bid,ask,quoteTime,bidTime,askTime}=normalizeNonRegularQuote(data,t,observedAt),q={observedAt,price,bid,ask,quoteTime,bidTime,askTime};
     if(validQuote(q,w)&&!j.symbols[t].quotes.some(x=>Math.floor(x.observedAt/BAR)===Math.floor(observedAt/BAR))){j.symbols[t].quotes.push(q);j.symbols[t].quoteStatus='RECEIVED'}
    }catch{}}catch{for(const r of Object.values(j.symbols))r.quoteStatus='READ_FAILED'}
   }
   try{await save(w,j)}catch{storage='UNAVAILABLE'}
  }catch{storage='UNAVAILABLE'}finally{busy=false}
 }
 function exportArchive(){
  const {summary,examples}=report(),entries=[['overnight-summary.json',JSON.stringify(summary,null,2)],['overnight-training-examples.json',JSON.stringify({version:1,mode:'SHADOW_ONLY',examples},null,2)]];
  for(const w of reportNights(clock())){const j=records.get(w.date);if(j&&j.lastAttemptAt!==null)entries.push(['nights/'+w.date+'.json',JSON.stringify(j)])}
  return zipStore(entries);
 }
 return {restore,tick,get:()=>report().summary,quantDataset:()=>storage==='OK'&&initialized?quantDataset(records,reportNights(clock()),symbols,clock()):null,health:()=>({mode:'SHADOW_ONLY',enabled:active,storage,busy,lastHistoryAttemptAt,connectionFailures,lastConnectionCategory}),exportArchive};
}
