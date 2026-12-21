import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createResearch} from './shadow-research.mjs';
import {regularSession} from './market-calendar.mjs';
import {earnings,filings,loadSEC} from './shadow-sec.mjs';
import {simulate,historyFrom,observe,track,benchmark} from './shadow-model.mjs';
import {analysisArchive} from './analysis-export.mjs';
import {liveAnalysisArchive} from './live-safety.mjs';

const date='2026-12-21',start=Date.parse(date+'T14:30Z'),bar=300000;
const make=(n,base=start)=>Array.from({length:n},(_,i)=>({time:base+i*bar,open:100,low:99,high:101,close:100,volume:1000}));
const breakout=()=>{const b=make(6);b[3].high=103;b[4].high=104;b[4].close=102;return b};
const state=()=>({date,bars:{}});
const sessions=[];
for(let t=start-86400000;sessions.length<20;t-=86400000){
  const s=regularSession(t);if(!s.open||s.earlyClose)continue;
  const d=make(78,t);d[3].high=103;d[3].close=102;d[5].close=101;
  sessions.unshift(d);
}
function yahoo(days){
  const b=days.flat(),quote=Object.fromEntries(['open','close','high','low','volume'].map(k=>[k,b.map(v=>v[k])]));
  return {chart:{result:[{meta:{symbol:'VOO',dataGranularity:'5m'},timestamp:b.map(x=>x.time/1000),indicators:{quote:[quote]}}]}};
}
test('ORB ignores wicks, excludes forming candles and keeps first completed close only',()=>{
 const s=state(),bars=breakout();
 observe(s,{bars},start+5*bar-1);
 assert.equal(s.range.status,'WAITING');
 observe(s,{bars},start+5*bar);
 assert.equal(s.range.signalAt,start+5*bar);
 assert.equal(s.orb.observed.status,'AWAITING_NEXT_BAR');
 observe(s,{bars,pattern:'BREAKOUT DETECTED'},start+6*bar);
 assert.equal(s.orb.signalAt,start+5*bar);
 assert.equal(s.lionSignalAt,start+6*bar);
 assert.equal(s.orb.observed.status,'OPEN_MARK');
 assert.ok(s.orb.observed.pnl<0);
});
test('missing open, gap, wrong date or invalid OHLCV cannot trigger a trade study',()=>{
 for(const bars of [breakout().slice(1),breakout().filter((_,i)=>i!==2),make(5,start-86400000),breakout().map((b,i)=>i===1?{...b,high:1}:b)]){
  const s=state();observe(s,{bars},start+6*bar);assert.equal(s.orb,undefined);
 }
});
test('5m close model tracks $1 peak, 30% giveback, floor and open losses',()=>{
 const b=make(3);b[0].close=101;b[1].close=100.6;
 assert.equal(track(b,start).status,'SIMULATED_EXIT');
 b[1].close=100.2;assert.equal(track(b,start).status,'OPEN_MARK');
 assert.ok(track(b,start).worst<0);
});
test('prior full sessions only, excludes incomplete and current session',()=>{
 const d=historyFrom(yahoo([...sessions,make(78),make(70,sessions[0][0].time-86400000)]),'VOO',date);
 assert.equal(d.length,20);assert.equal(benchmark(d).tradableTriggers,20);
 assert.throws(()=>historyFrom(yahoo(sessions),'AAPL',date));
});
test('10,000 reproducible paths with exhaustive outcomes, no today leakage and minimum history',()=>{
 const at=start+4*bar,sim=simulate(sessions,at,102);
 assert.equal(sim.runs,10000);assert.equal(sim.exits+sim.openNegative+sim.openNonnegative,sim.runs);
 assert.deepEqual(sim,simulate([...sessions,make(78)],at,102));
 assert.equal(simulate(sessions.slice(1),at,102).status,'INSUFFICIENT_HISTORY');
 assert.equal(simulate(sessions,Date.parse('2026-12-24T18:00Z'),102).status,'OUTSIDE_WINDOW');
});
const id='0000320193-26-000001';
test('SEC submissions match issuer, 8-K 2.02, dates and fixed URLs',()=>{
 const data={cik:320193,tickers:['AAPL'],filings:{recent:{form:['8-K','10-Q','4'],filingDate:[date,'2027-01-04',date],accessionNumber:[id,id,id],items:['2.02,9.01']}}};
 const result=filings(data,'AAPL',date);
 assert.equal(result.length,1);assert.equal(result[0].earningsRelease,true);
 assert.match(result[0].url,/^https:\/\/www.sec.gov\/Archives\//);
 assert.throws(()=>filings(data,'MSFT',date));
});
test('earnings compare matching periods, units and tags, avoiding YTD and future reports',()=>{
 const fact=(year,val,start='07-01')=>({start:year+'-'+start,end:year+'-09-30',filed:year+'-10-31',val,accn:id,form:'10-Q'});
 const gaap={Revenues:{units:{USD:[fact(2025,100),fact(2026,120),fact(2026,500,'01-01'),fact(2027,444)]}},
   NetIncomeLoss:{units:{USD:[fact(2026,24)]}},EarningsPerShareDiluted:{units:{'USD/shares':[fact(2025,-1),fact(2026,2)]}}};
 const {quarter,annual}=earnings({cik:320193,facts:{'us-gaap':gaap}},'AAPL',date);
 assert.equal(quarter.revenueUSD.yoyPct,20);assert.equal(quarter.netMarginPct,20);
 assert.equal(quarter.dilutedEPS.yoyPct,null);assert.equal(annual,null);
});
test('SEC agent is required and sent only to SEC, no redirects',async()=>{
 let count=0;
 const fetcher=async(url,opts)=>{count++;assert.equal(new URL(url).host,'data.sec.gov');assert.equal(opts.redirect,'error');assert.equal(opts.headers['User-Agent'],'QA qa@example.org');return Response.json({cik:320193,tickers:['AAPL'],filings:{recent:{form:[]}}})};
 await assert.rejects(loadSEC('AAPL','filings','',date,fetcher));
 assert.deepEqual(await loadSEC('AAPL','filings','QA qa@example.org',date,fetcher),[]);assert.equal(count,1);
});
test('no broker calls, failed history does not stop monitoring, stale states and date reset',async()=>{
 let now=start+6*bar;
 const study=createResearch({clock:()=>now,fetcher:async url=>{assert.equal(new URL(url).hostname,'query1.finance.yahoo.com');throw Error('offline')}});
 await study.nextSource();
 study.scan({status:'RESEARCH',rows:[{ticker:'VOO',bars:breakout()}]});
 const row=()=>study.report().symbols[0];
 assert.ok(row().orb);assert.equal(row().history.status,'UNAVAILABLE');
 assert.equal(study.report().symbols[1].earnings.status,'SEC_CONTACT_REQUIRED');
 now+=600000;assert.equal(row().feed,'STALE');
 now+=86400000;assert.equal(row().orb,undefined);
});
test('both ZIPs carry the identical sanitized simulation, never secrets or source bars',async()=>{
 const now=start+6*bar,study=createResearch({clock:()=>now,agent:'Private secret@example.org',fetcher:async (url,opts)=>{
  assert.ok(!JSON.stringify(opts.headers).includes('secret'));return Response.json(yahoo(sessions));
 }});
 await study.nextSource();
 const input={status:'RESEARCH',rows:[{ticker:'VOO',bars:breakout(),account_number:'SECRET-123',commentary:'PRIVATE'}]};
 const copy=structuredClone(input);study.scan(input);assert.deepEqual(input,copy);
 const shadow=study.report();assert.equal(shadow.symbols[0].orb.simulation.runs,10000);
 const dir=await mkdtemp(join(tmpdir(),'shadow-'));
 try{
  const archives=[await analysisArchive(pathToFileURL(dir+'/'),shadow),liveAnalysisArchive({discovery:{},reentry:{},safety:{},vault:{},shadow})];
  for(const b of archives){
   assert.ok(b.includes('shadow-research.json'));assert.ok(b.includes(JSON.stringify(shadow,null,2)));
   for(const s of ['secret@example.org','SECRET-123','PRIVATE','"bars":'])assert.ok(!b.includes(s));
  }
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('runner uses a single local GET and has no broker or order imports',async()=>{
 const code=await readFile(new URL('./shadow-runner.mjs',import.meta.url),'utf8');
 assert.equal(code.match(/127\.0\.0\.1:8790/g)?.length,1);
 assert.match(code,/8790\/api\/monitor'.*method:'GET'/);
 for(const name of ['model','research','sec','runner','service','ui']){
  const src=await readFile(new URL('./shadow-'+name+'.mjs',import.meta.url),'utf8');
  assert.doesNotMatch(src,/\.\/(?:robinhood|live-|auto-paper|lab\.mjs)|place_equity_order|method:\s*'POST'/);
 }
});
test('restart reconstructs same-day observations from a restricted checkpoint only',()=>{
 const cfg={clock:()=>start+6*bar};
 const a=createResearch(cfg);a.scan({status:'RESEARCH',rows:[{ticker:'VOO',pattern:'BREAKOUT DETECTED',bars:breakout()}]});
 const raw=a.checkpoint();raw.rows[0].bars[0].token='SECRET';raw.rows[0].secret='SECRET';
 const b=createResearch(cfg);b.restore(raw);
 assert.equal(b.report().symbols[0].orb.signalAt,start+5*bar);
 assert.equal(b.report().symbols[0].lion.signalAt,start+6*bar);
 assert.ok(!JSON.stringify([b.report(),b.checkpoint()]).includes('SECRET'));
});
test('delayed alternate Yahoo history retry recovers without sending SEC contact',async()=>{
 let now=start+6*bar;const hosts=[];
 const study=createResearch({clock:()=>now,fetcher:async (url,options)=>{
  const host=new URL(url).hostname;hosts.push(host);
  if(host==='query1.finance.yahoo.com')throw Error('timeout');
  return Response.json(yahoo(sessions));
 }});
 for(let n=0;n<9;n++)await study.nextSource();
 study.scan({status:'RESEARCH',rows:[{ticker:'VOO',bars:breakout()}]});
 assert.equal(study.report().symbols[0].history.status,'UNAVAILABLE');
 now+=120000;await study.nextSource();
 assert.equal(hosts.at(-1),'query2.finance.yahoo.com');
 assert.equal(study.report().symbols[0].orb.simulation.runs,10000);
});
