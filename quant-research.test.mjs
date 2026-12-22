import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {quantDataset,overnightWindow} from './overnight-research.mjs';
import {createQuantResearch,researchEnv,cleanResearchResult} from './quant-research.mjs';
const w=overnightWindow('2026-12-22'),BAR=300000;
function fixture(){
 const bars=Array.from({length:132},(_,i)=>({time:w.start+i*BAR,open:130+i*.1,high:130+i*.1+.05,low:130+i*.1-.05,close:130+i*.1,volume:i===21?1000:100,firstSeenAt:w.end,interpolationExplicitlyFalse:true}));
 const quote=t=>({observedAt:t,quoteTime:t,bidTime:t,askTime:t,price:133,bid:132.9,ask:133.1});
 const entry=w.start+22*BAR+1000,exit=w.start+34*BAR+1000;
 const record={bars,quotes:[quote(entry),quote(exit)],conflicts:[]};
 return {record,records:new Map([[w.date,{symbols:{NVDA:record}}]])};
}
test('only complete finished, positive-volume, non-interpolated, conflict-free nights enter quant dataset',()=>{
 const {record,records}=fixture();
 const valid=()=>quantDataset(records,[w],['NVDA'],w.end);
 assert.equal(valid().examples.length,1);
 assert.equal(valid().quoteCases.length,1);
 assert.equal(valid().completeSymbolNights,1);
 assert.equal(quantDataset(records,[w],['NVDA'],w.end-1).examples.length,0);
 record.bars[4].interpolationExplicitlyFalse=false;assert.equal(valid().examples.length,0);
 record.bars[4].interpolationExplicitlyFalse=true;record.bars[4].volume=0;assert.equal(valid().examples.length,0);
 record.bars[4].volume=100;record.conflicts=[record.bars[5].time];assert.equal(valid().examples.length,0);
 record.conflicts=[];record.bars.pop();assert.equal(valid().examples.length,0);
});
test('Nautilus requires prospective fresh entry and exit quotes and never invents a spread',()=>{
 const {record,records}=fixture(),dataset=()=>quantDataset(records,[w],['NVDA'],w.end);
 assert.equal(dataset().quoteCases[0].entry.ask,133.1);
 record.quotes[0].askTime-=91000;assert.equal(dataset().quoteCases.length,0);
 record.quotes[0].askTime+=91000;
 record.quotes.pop();assert.equal(dataset().quoteCases.length,0);assert.equal(dataset().examples.length,1);
});
test('child environment does not inherit Robinhood, OpenAI, live Alpaca or endpoint overrides',()=>{
 const env={PATH:'path',RH_TOKEN:'secret',OPENAI_API_KEY:'secret',ALPACA_API_KEY:'live',ALPACA_PAPER_TRADE:'false',DATA_API_URL:'bad',LION_ALPACA_PAPER_KEY:'PKpaper',LION_ALPACA_PAPER_SECRET:'paper'};
 const q=researchEnv('qlib',env),a=researchEnv('alpaca',env);assert.equal(q.PATH,'path');assert.equal(q.LION_ALPACA_PAPER_SECRET,undefined);assert.equal(a.LION_ALPACA_PAPER_KEY,'PKpaper');
 for(const k of ['RH_TOKEN','OPENAI_API_KEY','ALPACA_API_KEY','ALPACA_PAPER_TRADE','DATA_API_URL'])assert.equal(a[k],undefined);
 assert.deepEqual(cleanResearchResult('qlib',{engine:'Qlib',status:'RESEARCH_COMPLETE',secret:'do not persist',samples:3}),{engine:'Qlib',status:'RESEARCH_COMPLETE',samples:3});
});
test('quant scheduler stays out of regular hour/open boundary, deduplicates and persists only research report',async t=>{
 const path=await mkdtemp(tmpdir()+'/lion-quant-');t.after(()=>rm(path,{recursive:true,force:true}));const dir=pathToFileURL(path+'/');
 let now=Date.parse('2026-12-22T15:00:00Z');const calls=[];
 const {records}=fixture(),dataset=quantDataset(records,[w],['NVDA'],w.end);
 const c=createQuantResearch({dir,clock:()=>now,getDataset:()=>dataset,run:async(name,input)=>{calls.push(name);assert.equal(input.mode,'SHADOW_ONLY');return {engine:name==='qlib'?'Qlib':'NautilusTrader',status:'INSUFFICIENT_DATA'}}});
 await c.restore();await c.tick();assert.deepEqual(calls,[]);
 now=Date.parse('2026-12-22T14:05:00Z');await c.tick();assert.deepEqual(calls,[]);
 now=Date.parse('2026-12-22T22:00:00Z');await c.tick();assert.deepEqual(calls,['qlib','nautilus']);
 now+=3600000;await c.tick();assert.equal(calls.length,2);
 const saved=JSON.parse(await readFile(new URL('quant-research.json',dir),'utf8'));assert.equal(saved.orderAccess,false);assert.equal(saved.examples,1);
 assert.equal((await c.get()).alpaca.status,'PAPER_CREDENTIALS_REQUIRED');
 assert.equal(saved.alpaca,undefined);
});
