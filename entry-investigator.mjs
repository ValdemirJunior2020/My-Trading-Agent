// Standalone, read-only entry research. Never imports broker code or calls order endpoints.
import {checkPriceMemory30d} from './price-memory-30d.mjs';
export const BAR=300000;
const FOCUS=['VOO','MSFT','AAPL','GOOGL','AMZN','META','NVDA','AMD','TSLA'];
const symbols=[...FOCUS,'SMH'];
const format=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',weekday:'short',hourCycle:'h23'});
export function windowAt(time){
 if(!Number.isFinite(time))return null;
 const p=Object.fromEntries(format.formatToParts(new Date(time)).map(x=>[x.type,x.value]));
 const min=Number(p.hour)*60+Number(p.minute),date=p.year+'-'+p.month+'-'+p.day;
 const session=min<420?'overnight':min<570?'pre':min<960?'regular':min<1200?'post':'overnight';
 // Midnight is labeled separately by date; no bridging a session boundary.
 return {date,session,key:date+':'+session+(session==='overnight'?(min<420?':am':':pm'):'')};
}
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const round=(n,d=2)=>finite(n)?Number(n.toFixed(d)):null;
const validBar=b=>b&&[b.time,b.open,b.high,b.low,b.close,b.volume].every(finite)&&b.time%BAR===0&&b.low>0&&b.volume>=0&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close);
export function parseChart(payload,ticker,now){
 const r=payload?.chart?.result?.[0],q=r?.indicators?.quote?.[0];
 if(r?.meta?.symbol!==ticker||r.meta.dataGranularity!=='5m'||!q||!Array.isArray(r.timestamp))throw Error('Unexpected chart format');
 const duplicate=new Set(),seen=new Map();
 for(const [i,t] of r.timestamp.entries()){
  if(!Number.isSafeInteger(t))continue;
  const b={time:t*1000,open:q.open?.[i],high:q.high?.[i],low:q.low?.[i],close:q.close?.[i],volume:q.volume?.[i]};
  if(!validBar(b)||b.time+BAR>now)continue;
  if(seen.has(b.time))duplicate.add(b.time);else seen.set(b.time,b);
 }
 return [...seen.values()].filter(b=>!duplicate.has(b.time)).sort((a,b)=>a.time-b.time).slice(-1800);
}
// Daily regular-session observations; today's partial candle never enters the rule.
export function parseDailyChart(payload,ticker,now){
 const r=payload?.chart?.result?.[0],q=r?.indicators?.quote?.[0],today=windowAt(now)?.date;
 if(r?.meta?.symbol!==ticker||r.meta.dataGranularity!=='1d'||!q||!Array.isArray(r.timestamp)||!today)throw Error('Unexpected daily chart format');
 return r.timestamp.flatMap((t,i)=>{
  const date=Number.isSafeInteger(t)?windowAt(t*1000)?.date:null;
  if(!date||date>=today)return [];
  // Invalid or duplicate requested days are retained for the shared fail-closed checker.
  return [{date,high:q.high?.[i],close:q.close?.[i]}];
 });
}
function ema(xs,n){let v=xs.slice(0,n).reduce((a,b)=>a+b,0)/n;for(const x of xs.slice(n))v+=(x-v)*2/(n+1);return v}
function recentRun(bars,at){
 const prior=bars.filter(b=>b.time+BAR<=at&&validBar(b)).sort((a,b)=>a.time-b.time);
 if(!prior.length||at-(prior.at(-1).time+BAR)>390000)return [];
 let i=prior.length-1;while(i>0&&prior[i].time-prior[i-1].time===BAR)i--;
 return prior.slice(i);
}
function peerMomentum(bars,at){
 const run=recentRun(bars??[],at),current=windowAt(at-1)?.key;
 if(run.length<4||run.slice(-4).some(b=>windowAt(b.time)?.key!==current))return null;
 return round((run.at(-1).close/run.at(-4).close-1)*100,4);
}
// All observations precede the decision timestamp. Missing data is never a pass.
export function evaluateEntry({ticker,bars,at,peerBars,sectorBars,marketBars,filings=[]}){
 const session=windowAt(at-1),run=recentRun(bars??[],at),last=run.at(-1),reasons=[],unknown=[];
 const out={ticker,at,session:session?.session??null,source:'Yahoo 5m chart; external replay, not the broker execution feed',reasons,unknown};
 if(run.length<22||!last||windowAt(last.time)?.key!==session?.key)return {...out,status:'INSUFFICIENT_DATA',baseline:false,unknown:['Missing 22 contiguous completed bars in the relevant window']};
 const current=run.filter(b=>windowAt(b.time)?.key===session.key),prior=run.slice(-21,-1),closes=run.slice(-100).map(b=>b.close);
 const e9=ema(closes,9),e21=ema(closes,21),resistance=Math.max(...prior.map(b=>b.high)),avgVol=prior.reduce((n,b)=>n+b.volume,0)/prior.length;
 const relative=avgVol>0?last.volume/avgVol:null,closeLocation=(last.close-last.low)/(last.high-last.low||1);
 const trend=run.length>=4?(last.close/run.at(-4).close-1)*100:null;
 const baseline=last.close>resistance&&relative!==null&&relative>=1.5&&e9>e21;
 const metrics={close:last.close,ema9:round(e9,4),ema21:round(e21,4),resistance,relativeVolume:round(relative,3),closeLocation:round(closeLocation,3),momentum15mPct:round(trend,4),currentWindowBars:current.length,market15mPct:peerMomentum(marketBars,at),peer15mPct:peerMomentum(peerBars,at),sector15mPct:peerMomentum(sectorBars,at)};
 if(current.length<3)unknown.push('Fewer than three current-window bars');
 if(!baseline)reasons.push('Baseline breakout not reproduced');
 if(!(last.close>e9&&e9>e21&&trend>0))reasons.push('Trend confirmation failed');
 if(!(closeLocation>=.65))reasons.push('Weak candle close');
 if(relative===null)unknown.push('Volume unavailable');else if(relative<(session.session==='regular'?1.5:2))reasons.push('Relative volume below experimental threshold');
 const barRange=(last.high-last.low)/last.close*100;
 if(barRange>1)reasons.push('Wide signal candle');
 const semi=['NVDA','AMD'].includes(ticker);
 if(ticker!=='VOO'){
  if(metrics.market15mPct===null)unknown.push('Broad-market confirmation unavailable');else if(metrics.market15mPct<0)reasons.push('Broad market falling');
 }
 if(semi){
  for(const [name,v] of [['Semiconductor peer',metrics.peer15mPct],['SMH sector',metrics.sector15mPct]])if(v===null)unknown.push(name+' confirmation unavailable');else if(v<0)reasons.push(name+' falling');
 }
 // Filing dates alone have no intraday timestamp/sentiment. Never treat these as a verified news veto or pass.
 const recentFilings=filings.filter(f=>typeof f.date==='string'&&f.date<session.date&&Date.parse(session.date)-Date.parse(f.date)<=3*86400000).slice(0,5).map(f=>({date:f.date,form:f.form,earningsRelease:!!f.earningsRelease}));
 return {...out,baseline,status:reasons.length?'SHADOW_REJECT':unknown.length?'UNKNOWN':'SHADOW_PASS_PRICE_FILTERS',metrics,recentFilings,news:'Not verified at entry; no sentiment inference',spread:'Historical broker bid/ask not available; no spread approval'};
}
function outcome(bars,at,price,qty,horizon){
 const end=at+horizon*60000,bar=bars.find(b=>b.time+BAR>=end&&b.time+BAR<end+BAR);
 if(!bar)return null;
 // Fixed-horizon mark only, not simulated execution. Require uninterrupted data from
 // the first completed bar after the entry to the horizon.
 const path=bars.filter(b=>b.time+BAR>at&&b.time+BAR<=bar.time+BAR);
 if(!path.length||path[0].time>at||path.some((b,i)=>i&&b.time!==path[i-1].time+BAR))return null;
 return {asOf:bar.time+BAR,price:bar.close,markedUSD:round((bar.close-price)*qty),worstUSD:round((Math.min(price,...path.slice(1).map(b=>b.low),path[0].close)-price)*qty)};
}
export function extractFills(status,now){
 const r=status?.brokerDiagnostics?.observedFills;
 const at=Date.parse(r?.checkedAt);
 if(status?.accountVerified!==true||r?.status!=='BROKER_FILLS_OBSERVED'||!Array.isArray(r.fills)||!Number.isFinite(at)||at>now||now-at>120000)return [];
 return r.fills.flatMap(f=>{
  const time=Date.parse(f.at),price=Number(f.price),quantity=Number(f.quantity),fee=f.fees==null?null:Number(f.fees);
  if(!FOCUS.includes(f.ticker)||!['BUY','SELL'].includes(f.side)||!Number.isFinite(time)||time>now||now-time>72*3600000||!finite(price)||price<=0||!finite(quantity)||quantity<=0||fee!==null&&(!finite(fee)||fee<0))return [];
  return [{ticker:f.ticker,side:f.side,time,price,quantity,fee}];
 }).sort((a,b)=>a.time-b.time);
}
export function assessFills(fills,market,now,filings={},daily=new Map()){
 return fills.filter(f=>f.side==='BUY').map(f=>{
  const bars=market.get(f.ticker)??[],assessment=evaluateEntry({ticker:f.ticker,bars,at:f.time,peerBars:market.get(f.ticker==='NVDA'?'AMD':'NVDA'),sectorBars:market.get('SMH'),marketBars:market.get('VOO'),filings:filings[f.ticker]});
  const later=bars.filter(b=>b.time+BAR>f.time&&b.time+BAR<=now),last=later.at(-1);
  return {buy:f,assessment,priceMemory30d:checkPriceMemory30d({daily:daily.get(f.ticker),price:f.price,now:f.time}),mark30m:outcome(bars,f.time,f.price,f.quantity,30),mark60m:outcome(bars,f.time,f.price,f.quantity,60),
   lastHistoricalMark:last?{asOf:last.time+BAR,price:last.close,markedUSD:round((last.close-f.price)*f.quantity),ageSeconds:Math.floor((now-last.time-BAR)/1000)}:null,
   note:'Historical buy review, not open-position P/L or broker sale verification. Excludes selling costs. May include price observations after a sale.'};
 });
}
export function summarizeBacktest(ticker,market,now,daily=new Map()){
 const bars=market.get(ticker)??[],sample=bars.filter(b=>b.time+BAR<=now&&b.time>=now-5*86400000),scenarios=[];
 let lastSignal=null;
 for(const b of sample){
  const at=b.time+BAR;if(lastSignal!==null&&at-lastSignal<30*60000)continue;
  // Fast prefilter avoids evaluating every non-breakout historical candle.
  const index=bars.indexOf(b),prior=bars.slice(Math.max(0,index-20),index);
  if(prior.length<20||b.close<=Math.max(...prior.map(x=>x.high)))continue;
  const a=evaluateEntry({ticker,bars,at,marketBars:market.get('VOO'),peerBars:market.get(ticker==='NVDA'?'AMD':'NVDA'),sectorBars:market.get('SMH')});
  if(!a.baseline)continue;lastSignal=at;
  const entry=bars.find(x=>x.time===at);if(!entry||windowAt(entry.time)?.key!==windowAt(b.time)?.key)continue;
  const o=outcome(bars,at,entry.open,300/entry.open,30);if(!o||windowAt(o.asOf-1)?.key!==windowAt(b.time)?.key)continue;
  scenarios.push({at,session:a.session,status:a.status,memoryStatus:checkPriceMemory30d({daily:daily.get(ticker),price:entry.open,now:at}).status,markedUSD:o.markedUSD,worstUSD:o.worstUSD});
 }
 const stats=rows=>({samples:rows.length,meanMarkUSD:rows.length?round(rows.reduce((n,r)=>n+r.markedUSD,0)/rows.length):null,negative:rows.filter(r=>r.markedUSD<0).length,worstMarkUSD:rows.length?Math.min(...rows.map(r=>r.worstUSD)):null});
 return {baseline:stats(scenarios),filtered:stats(scenarios.filter(x=>x.status==='SHADOW_PASS_PRICE_FILTERS')),rejected:stats(scenarios.filter(x=>x.status==='SHADOW_REJECT')),unknown:stats(scenarios.filter(x=>x.status==='UNKNOWN')),priceMemory30d:{passed:stats(scenarios.filter(x=>x.memoryStatus==='PASS')),skipped:stats(scenarios.filter(x=>x.memoryStatus==='SKIP')),unknown:stats(scenarios.filter(x=>x.memoryStatus==='UNVERIFIED'))},note:'Approximate breakout comparison, $300 fractional research proxy, next candle open, 30-minute marks, no spreads/fees or portfolio simulation. Thresholds not validated.'};
}
export function createEntryInvestigator({clock=Date.now,fetchChart,fetchDaily}){
 const market=new Map(),sources=new Map(),due=new Map(symbols.map(s=>[s,0]));
 const daily=new Map(),dailySources=new Map(),dailyDue=new Map(FOCUS.map(s=>[s,0]));
 let fills=[],fillState='WAITING',lastFillRead=null,benchmark={},benchmarkAt=null,filings={};
 return {
 scan(status,secRows=[]){
  const now=clock(),r=status?.brokerDiagnostics?.observedFills,at=Date.parse(r?.checkedAt);
  if(status?.accountVerified===true&&r?.status==='BROKER_FILLS_OBSERVED'&&Number.isFinite(at)&&at<=now&&now-at<=120000&&Array.isArray(r.fills)){
   const next=extractFills(status,now);for(const f of next)if(f.side==='BUY'&&!fills.some(x=>x.ticker===f.ticker&&x.time===f.time&&x.price===f.price)){due.set(f.ticker,0);if(['NVDA','AMD'].includes(f.ticker)){due.set(f.ticker==='NVDA'?'AMD':'NVDA',0);due.set('SMH',0)}due.set('VOO',0)}
   fills=next;fillState='VERIFIED_READ';lastFillRead=now;
  }else fillState='STALE_OR_UNAVAILABLE';
  filings=Object.fromEntries(secRows.map(r=>[r.ticker,r.filings?.data??[]]));
 },
 async next(){
  const now=clock(),last=fills.filter(f=>f.side==='BUY').slice(-4).map(f=>f.ticker);
  const priority=[...new Set([...last,'VOO','SMH','NVDA','AMD',...symbols])];
  const ticker=priority.filter(s=>due.get(s)<=now).sort((a,b)=>due.get(a)-due.get(b))[0];
  if(!ticker)return;
  try{
   const raw=await fetchChart(ticker);const bars=parseChart(raw,ticker,clock());if(!bars.length)throw Error('No completed bars');
   market.set(ticker,bars);sources.set(ticker,{status:'RECEIVED',checkedAt:clock(),bars:bars.length,lastCompletedAt:bars.at(-1).time+BAR,windows:[...new Set(bars.map(b=>windowAt(b.time).session))]});due.set(ticker,clock()+300000);
  }catch{sources.set(ticker,{...sources.get(ticker),status:'UNAVAILABLE',checkedAt:clock()});due.set(ticker,clock()+120000)}
 },
 async nextDaily(){
  if(typeof fetchDaily!=='function')return;
  const now=clock(),priority=[...new Set([...fills.filter(f=>f.side==='BUY').map(f=>f.ticker),...FOCUS])];
  const ticker=priority.filter(s=>dailyDue.get(s)<=now).sort((a,b)=>dailyDue.get(a)-dailyDue.get(b))[0];
  if(!ticker)return;
  try{
   const rows=parseDailyChart(await fetchDaily(ticker),ticker,clock());if(!rows.length)throw Error('Empty daily history');
   daily.set(ticker,rows);dailySources.set(ticker,{status:'RECEIVED',checkedAt:clock(),days:rows.length});dailyDue.set(ticker,clock()+900000);benchmarkAt=null;
  }catch{daily.delete(ticker);dailySources.set(ticker,{status:'UNAVAILABLE',checkedAt:clock()});dailyDue.set(ticker,clock()+120000);benchmarkAt=null}
 },
 report(){
  const now=clock();
  if(benchmarkAt===null||now-benchmarkAt>=300000){benchmark=Object.fromEntries(FOCUS.filter(s=>market.has(s)).map(s=>[s,summarizeBacktest(s,market,now,daily)]));benchmarkAt=now}
  return {mode:'SHADOW ONLY',generatedAt:now,fillState,lastFillRead,source:'Yahoo 5m includePrePost=true (unofficial, possibly delayed; overnight coverage not guaranteed)',actualBuyReviews:assessFills(fills,market,now,filings,daily),priceMemoryPolicy:'Strictly below prior 30-day high; equal or higher is SKIP. Prior 30 ET calendar days, completed regular sessions, no current day. Yahoo daily research proxy; actual live gate uses broker limit price and broker five-minute candles. Days reached and closed at/above price are experimental context only.',dailySources:Object.fromEntries(dailySources),sources:Object.fromEntries(sources),benchmark,benchmarkAt,limits:'No order tools, no live changes; price-only filters are hypotheses; missing or stale data is not a pass. Historical spread and news are not available.'};
 }
 };
}
