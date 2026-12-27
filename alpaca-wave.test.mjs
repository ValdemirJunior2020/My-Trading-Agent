import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createAlpacaWave,wave,PAPER,DATA} from './alpaca-wave.mjs';
const start=Date.parse('2026-12-21T14:30:00Z'),now=start+65*60000;
const bars=Array.from({length:13},(_,i)=>({t:new Date(start+i*300000).toISOString(),o:100,h:101,l:99,c:100,v:100,vw:100}));
test('completed volume-weighted session excludes premarket and unfinished bars',()=>{
 const x=wave([{...bars[0],t:new Date(start-300000).toISOString()},...bars,{...bars[0],t:new Date(now).toISOString()}],now);
 assert.equal(x.bars.length,13);assert.equal(x.last.vwap,100);assert.equal(x.initialHigh,101);assert.equal(x.signal,'WATCHING');
});
test('incomplete session cannot produce entry',()=>assert.equal(wave(bars.slice(1),now).signal,'WAITING FOR COMPLETE SESSION'));
test('duplicate bars fail closed',()=>assert.equal(wave([...bars,bars[0]],now).signal,'DATA INVALID'));
test('weights each completed bar by feed volume',()=>{const x=wave([{...bars[0],vw:99,v:300},...bars.slice(1)],now);assert.equal(x.bars[1].vwap,99.25)});
test('live keys never trigger any request',async()=>{let called=0;const dir=await mkdtemp(join(tmpdir(),'lion-wave-'));try{const x=createAlpacaWave({env:{LION_ALPACA_PAPER_KEY:'AK-live',LION_ALPACA_PAPER_SECRET:'secret'},journal:pathToFileURL(join(dir,'state.json')),fetcher:async()=>{called++}});await x.tick();assert.equal(called,0);await assert.rejects(x.command('start'));}finally{await rm(dir,{recursive:true,force:true})}});
test('only paper endpoint and data endpoint called; no order while paused',async()=>{const dir=await mkdtemp(join(tmpdir(),'lion-wave-'));const calls=[];try{
 const x=createAlpacaWave({env:{LION_ALPACA_PAPER_KEY:'PK-test',LION_ALPACA_PAPER_SECRET:'test'},journal:pathToFileURL(join(dir,'state.json')),now:()=>now,fetcher:async(url,opts)=>{calls.push([url,opts.method]);const path=new URL(url).pathname;let data=path.endsWith('/account')?{status:'ACTIVE',trading_blocked:false,equity:'2000',cash:'2000',last_equity:'2000'}:path.endsWith('/clock')?{is_open:true}:path.endsWith('/bars')?{bars:{NVDA:bars}}:[];return {ok:true,json:async()=>data};}});
 const v=await x.tick();assert.equal(v.account.equity,2000);assert.equal(v.enabled,false);assert.ok(calls.every(([url,method])=>[PAPER,DATA].includes(new URL(url).origin)&&method==='GET'));assert.ok(!JSON.stringify(v).includes('PK-test'));
 await x.command('start');assert.equal(x.get().enabled,true);await x.command('pause');assert.equal(x.get().enabled,false);
 }finally{await rm(dir,{recursive:true,force:true})}});
test('explicit start submits one paper limit intent and reconciles by client id',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'lion-wave-'));let placed=null,postCount=0,orderStatus='accepted';
 const sample=bars.map((b,i)=>i===11?{...b,c:100.8,vw:100.2}:i===12?{...b,o:100.1,c:100.5,l:100,vw:100.4}:b);
 assert.equal(wave(sample,now).signal,'VWAP BOUNCE');
 try{
 const engine=createAlpacaWave({env:{LION_ALPACA_PAPER_KEY:'PK-test',LION_ALPACA_PAPER_SECRET:'test'},journal:pathToFileURL(join(dir,'state.json')),now:()=>now,fetcher:async(url,opts)=>{
 const uri=new URL(url),path=uri.pathname;
 if(opts.method==='POST'){assert.equal(uri.origin,PAPER);assert.equal(path,'/v2/orders');postCount++;placed=JSON.parse(opts.body);assert.equal(placed.extended_hours,false);return {ok:true,json:async()=>({...placed,status:'accepted'})};}
 const data=path.endsWith('/account')?{status:'ACTIVE',trading_blocked:false,equity:'2000',cash:'2000',last_equity:'2000'}:path.endsWith('/clock')?{is_open:true}:path.endsWith('/bars')?{bars:{NVDA:sample}}:path.endsWith('by_client_order_id')?{...placed,status:orderStatus,filled_qty:placed.qty,filled_avg_price:'100.5'}:[];
 return {ok:true,json:async()=>data};}});
 await engine.tick();assert.equal(postCount,0);await engine.command('start');await engine.tick();assert.equal(postCount,1);assert.equal(engine.get().pending,true);await engine.tick();assert.equal(postCount,1);orderStatus='filled';await engine.tick();assert.equal(engine.get().pending,false);assert.equal(postCount,1);await engine.command('pause');
 }finally{await rm(dir,{recursive:true,force:true})}});
