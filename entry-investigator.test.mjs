import test from 'node:test';
import assert from 'node:assert/strict';
import {parseChart,evaluateEntry,extractFills,assessFills,createEntryInvestigator,windowAt,BAR,summarizeBacktest} from './entry-investigator.mjs';
const end=Date.parse('2026-12-22T02:30:00Z');
const make=(trend=1)=>Array.from({length:26},(_,i)=>{
 const time=end-(26-i)*BAR,p=140+trend*i*.03;
 return {time,open:p-.01,high:p+.02,low:p-.02,close:p+.01,volume:100};
});
const rising=make();rising.at(-1).close=141.2;rising.at(-1).high=141.23;rising.at(-1).volume=250;
test('session labels follow Eastern and never bridge midnight as a single window',()=>{
 assert.equal(windowAt(end).session,'overnight');assert.equal(windowAt(Date.parse('2026-12-21T23:00:00Z')).session,'post');
 assert.notEqual(windowAt(Date.parse('2026-12-22T04:59:00Z')).key,windowAt(Date.parse('2026-12-22T05:00:00Z')).key);
});
test('completed historical bars only; duplicates and malformed data are discarded',()=>{
 const q={open:[140,140,140],high:[141,141,141],low:[139,139,139],close:[140,140,140],volume:[10,10,10]};
 const raw={chart:{result:[{meta:{symbol:'NVDA',dataGranularity:'5m'},timestamp:[(end-BAR)/1000,end/1000,(end-BAR)/1000],indicators:{quote:[q]}}]}};
 assert.deepEqual(parseChart(raw,'NVDA',end),[]);
 raw.chart.result[0].timestamp=[(end-BAR)/1000,end/1000,(end-2*BAR)/1000];
 assert.equal(parseChart(raw,'NVDA',end).length,2);assert.throws(()=>parseChart(raw,'AMD',end));
});
test('rising candidate requires peer, sector and broad-market confirmation',()=>{
 const a=evaluateEntry({ticker:'NVDA',bars:rising,at:end,peerBars:rising,sectorBars:rising,marketBars:rising});
 assert.equal(a.baseline,true);assert.equal(a.status,'SHADOW_PASS_PRICE_FILTERS',JSON.stringify(a));
 const b=evaluateEntry({ticker:'NVDA',bars:rising,at:end,peerBars:make(-1),sectorBars:rising,marketBars:rising});
 assert.equal(b.status,'SHADOW_REJECT');assert.ok(b.reasons.includes('Semiconductor peer falling'));
 const c=evaluateEntry({ticker:'NVDA',bars:rising,at:end,marketBars:rising});
 assert.equal(c.status,'UNKNOWN');assert.ok(c.unknown.length>=2);
});
test('later candles cannot influence the entry verdict; stale and gap data fail closed',()=>{
 const input={ticker:'NVDA',bars:rising,at:end,peerBars:rising,sectorBars:rising,marketBars:rising};
 const future={...rising.at(-1),time:end,open:80,close:81,high:82,low:79};
 assert.deepEqual(evaluateEntry({...input,bars:[...rising,future]}),evaluateEntry(input));
 assert.equal(evaluateEntry({...input,at:end+15*60000}).status,'INSUFFICIENT_DATA');
 assert.equal(evaluateEntry({...input,bars:rising.filter((_,i)=>i!==12)}).status,'INSUFFICIENT_DATA');
});
test('overnight low volume rejected even if baseline passes',()=>{
 const b=structuredClone(rising);b.at(-1).volume=160;
 const a=evaluateEntry({ticker:'NVDA',bars:b,at:end,peerBars:rising,sectorBars:rising,marketBars:rising});
 assert.equal(a.baseline,true);assert.ok(a.reasons.includes('Relative volume below experimental threshold'));
});
test('only verified recent broker fills projected; no private fields or holdings exported',()=>{
 const status={accountVerified:true,accountNumber:'SECRET',brokerDiagnostics:{observedFills:{status:'BROKER_FILLS_OBSERVED',checkedAt:new Date(end).toISOString(),fills:[{ticker:'NVDA',side:'BUY',quantity:'2',price:'141.92',fees:'0',at:new Date(end-1000).toISOString(),accountNumber:'SECRET'}]}}};
 const fills=extractFills(status,end);assert.deepEqual(fills,[{ticker:'NVDA',side:'BUY',quantity:2,price:141.92,fee:0,time:end-1000}]);
 assert.deepEqual(extractFills(status,end+121000),[]);assert.deepEqual(extractFills({...status,accountVerified:false},end),[]);
 const result=assessFills(fills,new Map(),end);assert.equal(result[0].assessment.status,'INSUFFICIENT_DATA');assert.equal(result[0].lastHistoricalMark,null);assert.ok(!JSON.stringify(result).includes('SECRET'));
});
test('benchmarks exclude missing fixed horizon and empty data is not a positive result',()=>{
 const result=summarizeBacktest('NVDA',new Map([['NVDA',rising]]),end);
 assert.equal(result.baseline.samples,0);assert.equal(result.filtered.meanMarkUSD,null);
});
test('source failures and missing broker reads explicitly reported',async()=>{
 const i=createEntryInvestigator({clock:()=>end,fetchChart:async()=>{throw Error('offline')}});
 i.scan(null);await i.next();const r=i.report();
 assert.equal(r.fillState,'STALE_OR_UNAVAILABLE');assert.ok(Object.values(r.sources).some(s=>s.status==='UNAVAILABLE'));assert.deepEqual(r.actualBuyReviews,[]);
});

import {parseDailyChart} from './entry-investigator.mjs';
import {memoryWindow} from './price-memory-30d.mjs';
test('30-day research applies at the fill date, never using a current-day spike',()=>{
 const days=memoryWindow(end).dates,ts=days.map(d=>Date.parse(d+'T14:30:00Z')/1000);
 const raw={chart:{result:[{meta:{symbol:'NVDA',dataGranularity:'1d'},timestamp:[...ts,Date.parse('2026-12-21T14:30:00Z')/1000],indicators:{quote:[{high:[...days.map(()=>140),160],close:[...days.map(()=>139),159]}]}}]}};
 const rows=parseDailyChart(raw,'NVDA',end),fill={ticker:'NVDA',side:'BUY',time:end-1000,price:141.92,quantity:2};
 assert.equal(rows.length,days.length);
 assert.equal(assessFills([fill],new Map(),end,{},new Map([['NVDA',rows]]))[0].priceMemory30d.status,'SKIP');
 assert.equal(assessFills([{...fill,price:140}],new Map(),end,{},new Map([['NVDA',rows]]))[0].priceMemory30d.status,'SKIP');
 assert.equal(assessFills([{...fill,price:139.99}],new Map(),end,{},new Map([['NVDA',rows]]))[0].priceMemory30d.status,'PASS');
 assert.equal(assessFills([fill],new Map(),end,{},new Map([['NVDA',rows.slice(1)]]))[0].priceMemory30d.status,'UNVERIFIED');
});
