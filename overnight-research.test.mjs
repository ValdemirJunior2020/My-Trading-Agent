import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {overnightWindow,recentNights,parseOvernightBars,mergeOvernightBars,overnightExamples,createOvernightResearch} from './overnight-research.mjs';
const BAR=300000,t=Date.parse,iso=n=>new Date(n).toISOString(),w=overnightWindow('2026-12-22');
const raw=(i,over={})=>({begins_at:iso(w.start+i*BAR),session:'overnight',open_price:'134',high_price:'135',low_price:'133',close_price:'134.5',volume:100,interpolated:false,...over});
const payload=(bars,symbol='NVDA',over={})=>({results:[{symbol,bounds:'24_7_equity',interval:'5minute',bars,...over}]});
const response=d=>({structuredContent:{data:d}});
test('overnight window joins midnight, uses ET DST and excludes weekends/holiday eves',()=>{
 assert.equal(iso(w.start),'2026-12-22T01:00:00.000Z');assert.equal(iso(w.end),'2026-12-22T12:00:00.000Z');assert.equal(w.expected,132);
 const summer=overnightWindow('2026-07-21');assert.equal(iso(summer.start),'2026-07-21T00:00:00.000Z');assert.equal(iso(summer.end),'2026-07-21T11:00:00.000Z');
 assert.ok(overnightWindow('2026-12-21'));for(const date of ['2026-12-19','2026-12-20','2026-12-24','2026-12-25','2028-01-05'])assert.equal(overnightWindow(date),null,date);
 const nights=recentNights(w.end+3600000);assert.equal(nights[0].date,'2026-12-22');assert.equal(nights.length,30);assert.equal(new Set(nights.map(x=>x.date)).size,30);
});
test('accepts completed overnight broker bars only and rejects malformed bounds/interval',()=>{
 const p=parseOvernightBars(payload([raw(0),raw(1,{session:'pre'}),raw(2,{interpolated:true}),raw(3,{low_price:'140'}),raw(4,{volume:-1}),raw(5),raw(6),raw(-1)]),'NVDA',w,w.start+6*BAR,w.start+6*BAR+1500);
 assert.deepEqual(p.bars.map(b=>b.time),[w.start,w.start+5*BAR]);assert.equal(p.rejected,4);assert.equal(p.bars[0].firstSeenAt,w.start+6*BAR+1500);
 for(const over of [{bounds:'regular'},{interval:'day'}])assert.equal(parseOvernightBars(payload([raw(0)],'NVDA',over),'NVDA',w,w.end).status,'UNVERIFIED_RESPONSE');
});
test('identical duplicates deduplicate, contradictory bars permanently flagged, original preserved',()=>{
 const a=parseOvernightBars(payload([raw(0),raw(0),raw(1),raw(1,{close_price:'134.9'})]),'NVDA',w,w.end);
 assert.equal(a.bars.length,1);assert.deepEqual(a.conflicts,[w.start+BAR]);
 const record={bars:[],conflicts:[]};const first=mergeOvernightBars(record,a);
 const second=mergeOvernightBars(first,parseOvernightBars(payload([raw(0,{close_price:'134.8'}),raw(1)]),'NVDA',w,w.end));
 assert.equal(second.bars[0].close,134.5);assert.deepEqual(second.conflicts,[w.start,w.start+BAR]);assert.equal(second.bars.length,2);
});
test('zero-volume valid candle retained but not a breakout trigger',()=>{
 const p=parseOvernightBars(payload([raw(0,{volume:0})]),'NVDA',w,w.end);
 assert.equal(p.bars[0].volume,0);
});
const researchBars=()=>Array.from({length:50},(_,i)=>({time:w.start+i*BAR,open:130+i*.1,high:130+i*.1+.05,low:130+i*.1-.05,close:130+i*.1,volume:i===21?1000:100}));
test('training labels use only preceding bars and 30/60-minute contiguous marks',()=>{
 const b=researchBars(),x=overnightExamples(b,{date:w.date,ticker:'NVDA',now:w.end});assert.equal(x.length,1);assert.equal(x[0].signalAt,iso(b[21].time+BAR));assert.equal(x[0].wholeSharesAt300,2);assert.equal(x[0].mark60m.at,iso(b[33].time+BAR));
 const modified=structuredClone(b);modified[33].close=150;assert.deepEqual(overnightExamples(modified,{date:w.date,ticker:'NVDA',now:w.end})[0].features,x[0].features);
 assert.equal(overnightExamples(b.filter((_,i)=>i!==25),{date:w.date,ticker:'NVDA',now:w.end}).length,0);
 assert.equal(overnightExamples(b,{date:w.date,ticker:'NVDA',now:b[30].time}).length,0);
});
async function fixture(t,opts={}){
 const path=await mkdtemp(tmpdir()+'/lion-overnight-');t.after(()=>rm(path,{recursive:true,force:true}));
 const args={dir:pathToFileURL(path+'/'),symbols:['NVDA'],clock:()=>w.end+3600000,...opts};const c=createOvernightResearch(args);await c.restore();return {path,args,c};
}
test('backfills complete night without quote calls; archive retained on restart and ZIP contains only market reports',async t=>{
 const calls=[];const {c,args,path}=await fixture(t,{historyCall:async a=>{calls.push(a);return response(payload(Array.from({length:132},(_,i)=>raw(i))))},quoteCall:()=>assert.fail('Never backfill a quote')});
 await c.tick();assert.equal(calls.length,1);assert.deepEqual(calls[0],{symbols:['NVDA'],start_time:iso(w.start),end_time:iso(w.end),interval:'5minute',bounds:'all_day_trading',adjustment_type:'none'});
 const status=c.get();assert.equal(status.orderAccess,false);assert.equal(status.symbols[0].completeNights,1);assert.equal(status.nights[0].symbols[0].observed,132);assert.equal(status.symbols[0].dataGoalMet,false);
 const saved=JSON.parse(await readFile(path+'/overnight-research/'+w.date+'.json','utf8'));assert.equal(saved.symbols.NVDA.bars.length,132);
 const resumed=createOvernightResearch(args);await resumed.restore();assert.equal(resumed.get().symbols[0].completeNights,1);
 const zip=resumed.exportArchive();assert.ok(zip.includes(Buffer.from('overnight-training-examples.json')));assert.ok(zip.includes(Buffer.from('nights/2026-12-22.json')));assert.ok(!zip.includes(Buffer.from('live-safety')));
 await c.tick();assert.equal(calls.length,1);
});
test('partial data is visible; not eligible for training; no historical spread invented',async t=>{
 const {c}=await fixture(t,{historyCall:async()=>response(payload([raw(0),raw(1)]))});await c.tick();
 const report=c.get(),n=report.nights[0].symbols[0];assert.equal(n.status,'INCOMPLETE');assert.equal(n.expected,132);assert.equal(n.observed,2);assert.equal(n.missing,130);assert.equal(report.symbols[0].partialNights,1);assert.equal(report.symbols[0].examples,0);assert.equal(report.symbols[0].medianObservedSpreadBps,null);
});
test('current night collects live quote separately; rejects stale quote and does not duplicate',async t=>{
 let now=w.start+2*BAR;let calls=0;
 const {c,path}=await fixture(t,{clock:()=>now,historyCall:async()=>response(payload([raw(0),raw(1)])),quoteCall:async()=>{calls++;const timestamp=iso(now-(calls===1?1000:91000));return response({results:[{quote:{symbol:'NVDA',state:'active',has_traded:true,last_non_reg_trade_price:'134.5',venue_last_non_reg_trade_time:timestamp,bid_price:'134.4',ask_price:'134.6',venue_bid_time:timestamp,venue_ask_time:timestamp}}]})}});
 await c.tick();assert.equal(c.get().nights[0].symbols[0].quoteSamples,1);assert.equal(c.get().nights[0].symbols[0].status,'IN_PROGRESS');
 now+=BAR;await c.tick();assert.equal(c.get().nights[0].symbols[0].quoteSamples,1);assert.equal(c.get().nights[0].symbols[0].quoteStatus,'NO_FRESH_QUOTE');
 const j=JSON.parse(await readFile(path+'/overnight-research/'+w.date+'.json','utf8'));assert.equal(j.symbols.NVDA.quotes[0].bid,134.4);
});
test('no broker history request during regular hours or at opening boundary; offline is explicit',async t=>{
 for(const stamp of ['2026-12-22T14:28:00Z','2026-12-22T15:30:00Z']){
 const {c}=await fixture(t,{clock:()=>Date.parse(stamp),historyCall:()=>assert.fail('Must not call history')});await c.tick();
 }
 const {c}=await fixture(t);await c.tick();assert.equal(c.get().status,'NO_BROKER_MARKET_DATA');
});
test('retries other incomplete nights after a failed read; failures are not interpreted as zero bars/trades',async t=>{
 let now=w.end+3600000;const calls=[];
 const {c}=await fixture(t,{clock:()=>now,historyCall:async a=>{calls.push(a);throw Error('offline')}});
 await c.tick();assert.equal(c.get().lastError,'BROKER_HISTORY_UNAVAILABLE');assert.equal(c.get().nights[0].symbols[0].sourceStatus,'READ_FAILED');now+=120000;await c.tick();assert.equal(calls.length,2);assert.notEqual(calls[0].start_time,calls[1].start_time);
});
test('corrupt archived night fails closed and is never overwritten',async t=>{
 const {path,args}=await fixture(t,{historyCall:()=>assert.fail('Must not collect over corrupt archive')});const file=path+'/overnight-research/'+w.date+'.json';await writeFile(file,'{broken');const c=createOvernightResearch(args);await c.restore();assert.equal(c.get().status,'STORAGE_UNAVAILABLE');await c.tick();assert.equal(await readFile(file,'utf8'),'{broken');
});
test('research-only health counts actual transport failures, not invalid candles or rate limits',async t=>{
 let now=w.end+3600000,attempts=0;
 const {c}=await fixture(t,{clock:()=>now,historyCall:async()=>{attempts++;if(attempts<=3)throw Object.assign(Error('network unavailable'),{code:'ECONNRESET'});if(attempts===4)throw Object.assign(Error('rate limit'),{status:429});return response(payload([]))}});
 for(let i=0;i<3;i++){await c.tick();now+=120000}
 const h=c.health();assert.equal(h.mode,'SHADOW_ONLY');assert.equal(h.connectionFailures,3);assert.equal(h.lastConnectionCategory,'NETWORK');
 await c.tick();now+=120000;assert.equal(c.health().connectionFailures,0);assert.equal(c.health().lastConnectionCategory,'RATE_LIMIT');
 await c.tick();assert.equal(c.health().connectionFailures,0);assert.equal(c.health().lastConnectionCategory,null);
});
