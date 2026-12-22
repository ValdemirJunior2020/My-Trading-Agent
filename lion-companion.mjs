// market-calendar
// US regular equity sessions, cross-checked against NYSE and Nasdaq
// official published calendars for 2026 and 2027. Unknown years fail closed.
// https://www.nyse.com/trade/hours-calendars
// https://www.nasdaq.com/market-activity/stock-market-holiday-schedule
const holidays=new Set(['2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25','2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24']);
const early=new Set(['2026-11-27','2026-12-24','2027-11-26']);
const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function regularSession(now=Date.now()){
 if(!Number.isFinite(now))return {verified:false,open:false};
 const parts=Object.fromEntries(fmt.formatToParts(new Date(now)).map(p=>[p.type,p.value]));
 const date=parts.year+'-'+parts.month+'-'+parts.day,minute=Number(parts.hour)*60+Number(parts.minute);
 if(date<'2026-01-01'||date>'2027-12-31')return {verified:false,open:false,date};
 const closed=holidays.has(date)||['Sat','Sun'].includes(parts.weekday),end=early.has(date)?780:960;
 return {verified:true,open:!closed&&minute>=570&&minute<end,date,closeMinute:end,holiday:holidays.has(date),earlyClose:early.has(date)};
}

// profit-protection
// Dollar-denominated trailing profit based on observed modeled exit marks.
function trailingProfit(p,pnl,{activation=1,giveback=.35,minGiveback=.25,minimumFloor=0}={}){
 if(!Number.isFinite(pnl)||!Number.isFinite(activation)||activation<=0)return false;
 p.peakProfit=Math.max(Number.isFinite(p.peakProfit)?p.peakProfit:0,pnl);
 if(p.peakProfit<activation)return false;
 p.profitFloor=Math.max(minimumFloor,p.peakProfit-Math.max(minGiveback,p.peakProfit*giveback));
 return pnl<=p.profitFloor;
}

// original-focus
const FOCUS_SYMBOLS=Object.freeze(['VOO','MSFT','AAPL','GOOGL','AMZN','META','NVDA','AMD','TSLA']);
// analysis-export
function crc32(b){let c=0xffffffff;for(const x of b){c^=x;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
function zipStore(entries){const chunks=[],central=[];let offset=0;for(const [name,bytes] of entries){const n=Buffer.from(name),b=Buffer.from(bytes),crc=crc32(b),h=Buffer.alloc(30),d=Buffer.alloc(46);h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(33,12);h.writeUInt32LE(crc,14);h.writeUInt32LE(b.length,18);h.writeUInt32LE(b.length,22);h.writeUInt16LE(n.length,26);d.writeUInt32LE(0x02014b50);d.writeUInt16LE(20,4);d.writeUInt16LE(20,6);d.writeUInt16LE(33,14);d.writeUInt32LE(crc,16);d.writeUInt32LE(b.length,20);d.writeUInt32LE(b.length,24);d.writeUInt16LE(n.length,28);d.writeUInt32LE(offset,42);chunks.push(h,n,b);central.push(d,n);offset+=h.length+n.length+b.length}const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...chunks,directory,end])}

// shadow-model
// Read-only, fixed-size comparisons. Never import a broker or account here.

const BAR=300000;
const shadowTimeFormat=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const minute=t=>{const [h,m]=shadowTimeFormat.format(t).split(':').map(Number);return h*60+m};
const round=n=>Math.round(n*100)/100;
const model={
  version:1,notionalUSD:300,frictionBpsEachSide:5,activationUSD:1,giveback:0.30,floorUSD:0.90,
  runs:10000,minFullSessions:20,barMinutes:5,
  entry:'Observed replay uses next bar open. Simulations approximate that open with the signal close. Fixed fractional notional, estimated costs.',
  exit:'5m close marks only. $1 peak then 30% giveback at or above $0.90. Day-end open marks are unrealized. No overnight forecast.',
  comparison:'First opening range close above 09:30–09:45 ET high vs first monitored Lion breakout per ticker/day. Independent scenarios, no portfolio limits or assumed fills.',
  sampling:'Prior full regular sessions only. Independent same-time 5m returns. Simulated frequencies are not forecasts.'
};
function validBar(b){
  return b&&[b.open,b.high,b.low,b.close,b.volume,b.time].every(Number.isFinite)&&b.time%BAR===0&&
    b.volume>=0&&b.low>0&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close);
}
function historyFrom(chart,ticker,date){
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
function openingRange(bars){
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
function track(bars,signalAt){
  const after=bars.filter(b=>b.time>=signalAt);
  if(!after.length||after[0].time!==signalAt)return {status:'AWAITING_NEXT_BAR'};
  const p=position(after[0].open);
  for(const b of after){
    mark(p,b.close);
    if(p.exit)return {...p,status:'SIMULATED_EXIT',asOf:b.time+BAR};
  }
  return {...p,status:'OPEN_MARK',asOf:after.at(-1).time+BAR};
}
function simulate(days,signalAt,price,seed=19){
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
function benchmark(days){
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
function observe(state,row,now,history,calculatedAt=now){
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

// shadow-sec
// Company identifiers only. VOO is an ETF and has no operating-company earnings here.
const companies=Object.freeze({MSFT:789019,AAPL:320193,GOOGL:1652044,AMZN:1018724,META:1326801,NVDA:1045810,AMD:2488,TSLA:1318605});
const day=86400000;
const isoDate=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x));
const accession=x=>typeof x==='string'&&/^\d{10}-\d{2}-\d{6}$/.test(x);
const filingLink=(cik,id)=>'https://www.sec.gov/Archives/edgar/data/'+cik+'/'+id.replaceAll('-','')+'/'+id+'-index.html';
function filings(data,ticker,asOf){
  const cik=companies[ticker],r=data?.filings?.recent;
  if(!cik||Number(data?.cik)!==cik||!data.tickers?.includes(ticker)||!Array.isArray(r?.form))throw Error('Unverified issuer');
  const result=[];
  for(const [i,form] of r.form.entries()){
    const id=r.accessionNumber?.[i],date=r.filingDate?.[i];
    if(!/^(?:8-K|10-K|10-Q)(?:\/A)?$/.test(form)||!accession(id)||!isoDate(date)||date>asOf)continue;
    const items=String(r.items?.[i]??'').split(',').map(x=>x.trim()).filter(x=>/^\d\.\d\d$/.test(x)).slice(0,16);
    result.push({date,form,accession:id,items,earningsRelease:items.includes('2.02'),url:filingLink(cik,id)});
    if(result.length===10)break;
  }
  return result;
}
const metrics=[
  ['revenueUSD',['RevenueFromContractWithCustomerExcludingAssessedTax','Revenues','SalesRevenueNet'],'USD'],
  ['netIncomeUSD',['NetIncomeLoss'],'USD'],
  ['dilutedEPS',['EarningsPerShareDiluted'],'USD/shares']
];
function earnings(data,ticker,asOf){
  const cik=companies[ticker],gaap=data?.facts?.['us-gaap'];
  if(!cik||Number(data?.cik)!==cik||!gaap)throw Error('Unverified financials');
  const result={};
  for(const [period,min,max] of [['quarter',80,100],['annual',350,380]]){
    const rows=metrics.map(([name,tags,unit])=>{
      const facts=tags.flatMap(tag=>(gaap[tag]?.units?.[unit]??[]).filter(x=>{
        const duration=(Date.parse(x.end)-Date.parse(x.start))/day+1;
        return isoDate(x.start)&&isoDate(x.end)&&isoDate(x.filed)&&x.filed<=asOf&&x.end<=x.filed&&
          duration>=min&&duration<=max&&Number.isFinite(x.val)&&accession(x.accn)&&/^10-[KQ](\/A)?$/.test(x.form);
      }).map(x=>({tag,end:x.end,filed:x.filed,value:x.val,accession:x.accn})));
      return [name,facts.sort((a,b)=>b.end.localeCompare(a.end)||b.filed.localeCompare(a.filed))];
    });
    const end=rows.map(([,a])=>a[0]?.end).filter(Boolean).sort().at(-1);
    if(!end){result[period]=null;continue}
    const report={end};
    for(const [name,list] of rows){
      const current=list.find(x=>x.end===end);
      if(!current){report[name]=null;continue}
      const prior=list.find(x=>x.tag===current.tag&&Math.abs((Date.parse(end)-Date.parse(x.end))/day-365)<=10);
      report[name]={...current,url:filingLink(cik,current.accession),prior:prior??null,
        yoyPct:prior?.value>0?Math.round((current.value/prior.value-1)*10000)/100:null};
    }
    const revenue=report.revenueUSD?.value,net=report.netIncomeUSD?.value;
    report.netMarginPct=revenue>0&&Number.isFinite(net)?Math.round(net/revenue*10000)/100:null;
    result[period]=report;
  }
  return result;
}
function validContact(agent){
  return typeof agent==='string'&&agent.length<=180&&/^[ -~]+$/.test(agent)&&/\S+\s+[^\s@]+@[^\s@]+\.[^\s@]+/.test(agent);
}
async function readJSON(url,agent,fetcher=fetch){
  const response=await fetcher(url,{redirect:'error',headers:{'User-Agent':agent,Accept:'application/json'},signal:AbortSignal.timeout(25000)});
  if(!response.ok||!response.body){await response.body?.cancel();throw Error('Source unavailable')}
  const parts=[];let size=0;
  for await(const part of response.body){
    if((size+=part.length)>24*1024*1024)throw Error('Source too large');
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
async function loadSEC(ticker,kind,agent,date,fetcher){
  if(!validContact(agent)||!Object.hasOwn(companies,ticker))throw Error('Missing SEC configuration');
  const id=String(companies[ticker]).padStart(10,'0');
  const route=kind==='filings'?'submissions':'api/xbrl/companyfacts';
  const data=await readJSON('https://data.sec.gov/'+route+'/CIK'+id+'.json',agent,fetcher);
  return kind==='filings'?filings(data,ticker,date):earnings(data,ticker,date);
}

// shadow-research

const mode='SHADOW ONLY';
function createResearch({agent,clock=Date.now,fetcher=fetch}={}){
  const configured=validContact(agent);
  let date,rows,histories,jobs,monitor='WAITING',lastScan=null,busy=false;
  function reset(){
    const today=regularSession(clock()).date;
    if(date===today&&rows)return;
    date=today;histories=new Map();jobs=[];lastScan=null;monitor='WAITING';
    rows=FOCUS_SYMBOLS.map(ticker=>{
      const status=!Object.hasOwn(companies,ticker)?'ETF_NA':configured?'WAITING':'SEC_CONTACT_REQUIRED';
      return {ticker,date,bars:{},feed:'WAITING_FOR_BARS',history:{status:'WAITING'},filings:{status},earnings:{status}};
    });
    for(const row of rows)for(const kind of ['history','filings','earnings']){
      if(row[kind].status==='WAITING')jobs.push({row,kind,due:0});
    }
  }
  reset();
  function scan(snapshot){
    reset();
    const now=clock();
    if(!regularSession(now).open){monitor='SESSION_CLOSED';return}
    if(snapshot?.status!=='RESEARCH'||!Array.isArray(snapshot.rows)){monitor='WAITING_FOR_MONITOR';return}
    monitor='OBSERVING';lastScan=now;
    for(const row of rows){
      const sample=snapshot.rows.find(x=>x?.ticker===row.ticker);
      try{observe(row,sample,now,histories.get(row.ticker))}catch{row.feed='INCOMPLETE_SESSION'}
    }
  }
  async function nextSource(){
    reset();
    if(busy)return;
    const job=jobs.filter(x=>x.due<=clock()).sort((a,b)=>a.due-b.due)[0];
    if(!job)return;
    busy=true;
    const {row,kind}=job,at=clock(),day=date;
    try{
      if(kind==='history'){
        const url='https://'+(job.retry?'query2':'query1')+'.finance.yahoo.com/v8/finance/chart/'+row.ticker+'?range=60d&interval=5m&includePrePost=false';
        const days=historyFrom(await readJSON(url,'LionShadowResearch/1.0',fetcher),row.ticker,day);
        if(day!==date)return;
        histories.set(row.ticker,days);
        if(row.asOf)observe(row,null,row.asOf,days,clock());
        row.history={status:days.length>=model.minFullSessions?'READY':'INSUFFICIENT_HISTORY',at,orb:benchmark(days)};
      }else{
        const data=await loadSEC(row.ticker,kind,agent,day,fetcher);
        const present=kind==='filings'?data.length:data.quarter||data.annual;
        row[kind]={status:present?'AVAILABLE':'NO_MATCHING_DATA',at,data};
      }
      job.retry=false;
      job.due=at+(kind==='filings'?900000:kind==='earnings'?14400000:row.history.status==='READY'?86400000:1800000);
    }catch{
      row[kind]={status:'UNAVAILABLE',at};
      job.retry=kind==='history'&&!job.retry;
      job.due=at+(job.retry?120000:900000);
    }finally{busy=false}
  }
  function report(){
    reset();
    const now=clock();
    return {mode,model,date,generatedAt:now,monitor,lastScan,
      sources:{candles:'Lion monitor, completed bars',history:'Yahoo Finance 60d / 5m; full prior days only',financials:'SEC EDGAR submissions and companyfacts'},
      symbols:rows.map(({bars,...row})=>({...row,barCount:Object.keys(bars).length,
        feed:row.feed==='OBSERVED'&&now-row.asOf>390000?'STALE':row.feed}))};
  }
  function checkpoint(){
    return {date,rows:rows.map(r=>({ticker:r.ticker,bars:Object.values(r.bars),lionSignalAt:r.lionSignalAt}))};
  }
  function restore(saved){
    if(saved?.date!==date||!Array.isArray(saved.rows))return;
    const now=clock();
    for(const state of rows){
      const sample=saved.rows.find(s=>s?.ticker===state.ticker);
      if(!Array.isArray(sample?.bars)||sample.bars.length>78)continue;
      // Reconstruct only validated market fields. Never load account or raw report objects.
      const bars=sample.bars.filter(b=>validBar(b)&&b.time+300000<=now&&regularSession(b.time).date===date&&regularSession(b.time).open);
      if(!bars.length)continue;
      if(bars.some(b=>b.time+300000===sample.lionSignalAt))state.lionSignalAt=sample.lionSignalAt;
      observe(state,{bars},Math.min(now,bars.at(-1).time+300000));
      state.restored=true;
    }
  }
  return {scan,nextSource,report,checkpoint,restore};
}

// shadow-runner
// Dedicated worker, or independent no-restart companion. Only GET Lion's public monitor view.
import {parentPort} from 'node:worker_threads';
import {createEntryInvestigator} from './entry-investigator.mjs';
import {writeFile,rename,mkdir,readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

const study=createResearch({agent:process.env.LION_SEC_USER_AGENT||process.env.SEC_USER_AGENT});
const investigator=createEntryInvestigator({fetchChart:ticker=>readJSON('https://query1.finance.yahoo.com/v8/finance/chart/'+ticker+'?range=5d&interval=5m&includePrePost=true','LionShadowResearch/2.2'),fetchDaily:ticker=>readJSON('https://query1.finance.yahoo.com/v8/finance/chart/'+ticker+'?range=3mo&interval=1d&includePrePost=false','LionShadowResearch/2.2')});
if(process.send)process.on('disconnect',()=>process.exit(0));
const folder=new URL('./data/',import.meta.url);
const standalone=!parentPort;
const cache=new URL(standalone?'shadow-standalone-bars.json':'shadow-worker-bars.json',folder);
await mkdir(folder,{recursive:true});
try{
  const saved=JSON.parse(await readFile(cache,'utf8'));
  study.restore(saved);
}catch{}
if(standalone){
  console.log('Lion Shadow Companion v2.2 - SHADOW ONLY.');
  console.log('Send the dated lion-shadow-analysis ZIP in data/ with your usual ZIP. Updated every 30 seconds.');
}
let savedBars;
async function saveBars(){
  const next=JSON.stringify(study.checkpoint());
  if(next===savedBars)return;
  const temp=new URL('shadow-bars-'+process.pid+'.tmp',folder);
  await writeFile(temp,next);
  await rename(temp,cache);
  savedBars=next;
}
async function publish(){
  const result=study.report();
  try{await saveBars()}catch{result.persistence='UNAVAILABLE'}
  if(parentPort)return parentPort.postMessage(result);
  const investigation=investigator.report();
  const bytes=zipStore([['shadow-research.json',JSON.stringify(result,null,2)],['entry-investigation.json',JSON.stringify(investigation,null,2)]]);
  const tmp=new URL('shadow-'+process.pid+'.tmp',folder);
  await writeFile(tmp,bytes);
  const target=new URL('lion-shadow-analysis-'+result.date+'.zip',folder);
  // Windows can temporarily lock a ZIP during copy/export. Retry without deleting the last good report.
  for(let attempt=0;;attempt++){
    try{await rename(tmp,target);break}
    catch(e){if(attempt===5||!['EPERM','EBUSY','EACCES'].includes(e.code))throw e;await delay(500*(attempt+1))}
  }
  if(process.send)process.send({kind:'shadow-published'});
  console.log(new Date().toLocaleTimeString(),result.monitor,'•',result.symbols.filter(r=>r.history.status==='READY').length,
    'histories ready • SEC',result.symbols.find(r=>r.ticker==='MSFT').filings.status,'• Entry audit:',investigation.fillState,investigation.actualBuyReviews.length,'buy reviews');
}
async function poll(){
  let snapshot;
  if(regularSession().open){
    try{
      const r=await fetch('http://127.0.0.1:8790/api/monitor',{method:'GET',redirect:'error',signal:AbortSignal.timeout(3500)});
      if(r.ok)snapshot=await r.json();
    }catch{}
  }
  study.scan(snapshot);
  if(standalone){
   let status;try{const r=await fetch('http://127.0.0.1:8790/api/live/status',{method:'GET',redirect:'error',signal:AbortSignal.timeout(3500)});if(r.ok)status=await r.json()}catch{}
   investigator.scan(status,study.report().symbols);
  }
  await publish();
}
async function sources(){
  for(;;){
    try{await study.nextSource();await delay(2500);if(standalone){await investigator.next();await delay(2500);await investigator.nextDaily();await delay(2500)}}catch{if(standalone)console.error('Research source unavailable; retrying.');await delay(5000)}
  }
}
void sources().catch(()=>{});
for(;;){
  try{await poll()}catch{if(standalone)console.error('Unable to update shadow ZIP. Check permissions and retry.') }
  await delay(30000);
}
