import test from 'node:test';import assert from 'node:assert/strict';import {weekStart,weeklyGoal,accountSnapshot,sensitivityReport,observeSensitivity,equityBootstrap,walkStudy} from './validation-lab.mjs';
const now=Date.parse('2026-12-07T15:00:00Z'),a={balance:2030,trades:[{closedDay:'2026-12-04',pnl:20},{closedDay:'2026-12-07',pnl:10}],positions:[]};
test('Monday resets weekly realized and absent baseline is unavailable',()=>{assert.equal(weekStart('2026-12-06'),'2026-11-30');const w=weeklyGoal(a,[],now);assert.equal(w.realized,10);assert.equal(w.remaining,90);assert.equal(w.net,null);assert.equal(w.days,5)});
test('prior observed equity baseline and no mutation',()=>{const before=structuredClone(a);assert.equal(weeklyGoal(a,[{date:'2026-12-04',equity:2020}],now).net,10);assert.deepEqual(a,before)});
test('unmarked open position never becomes zero loss',()=>{const x={...a,positions:[{entry:10,shares:10,opened:new Date(now).toISOString()}]};assert.equal(accountSnapshot(x,now).equity,null)});
test('small samples do not manufacture results',()=>{assert.equal(equityBootstrap([]).status,'INSUFFICIENT SAMPLE');assert.equal(walkStudy({}).folds.length,0);assert.equal(sensitivityReport({}).variants[0].extra,null)});
test('missed shadow quotes are excluded',()=>{const records={};const r={id:'x',baseline:1,closedAt:new Date(now).toISOString(),lastTime:now+1000,lastPnl:2,samples:1,status:'HOLD'};observeSensitivity(records,[r]);observeSensitivity(records,[{...r,lastTime:now+3000,samples:3,lastPnl:1}]);assert.equal(sensitivityReport(records).incomplete,1)});

test('partial week uses saved first observation, labeled, never fabricated',()=>{const w=weeklyGoal(a,[{date:'2026-12-07',equity:2028,firstEquity:2025}],now);assert.equal(w.net,5);assert.match(w.baselineSource,/Partial week/);assert.equal(weeklyGoal(a,[],now).net,null)});

import {lastVerifiedEquity} from './validation-lab.mjs';
test('last verified equity ignores missing values and future timestamps',()=>{const t='2026-12-07T14:59:00Z';assert.deepEqual(lastVerifiedEquity([{equity:1990,time:t},{equity:null,time:t},{equity:9999,time:'2026-12-08T15:00:00Z'}],now),{equity:1990,time:t});assert.equal(lastVerifiedEquity([],now),null)});

import {createValidation} from './validation-lab.mjs';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

async function reviewFixture(t,fetcher,initial={date:'2026-12-17',status:'AI UNAVAILABLE',text:'Original failure'}){
 const dirpath=await mkdtemp(join(tmpdir(),'lion-validation-retry-'));
 t.after(()=>rm(dirpath,{recursive:true,force:true}));
 const dir=pathToFileURL(dirpath+'/'), file=new URL('validation-lab.json',dir);
 const data={date:'2026-12-17',goal:100,accounts:{freshStart:{weekly:{realized:59},learning:{sample:18,best:[],lowest:[],open:[]}}}};
 const saved={version:1,samples:{original:[],council:[],freshStart:[]},sensitivity:{},daily:[data],lastReview:initial};
 await writeFile(file,JSON.stringify(saved));
 let time=Date.parse('2026-12-18T17:00:00Z');
 const make=()=>createValidation({dir,accounts:()=>({freshStart:a}),shadow:()=>[],clock:()=>time,fetcher});
 const v=make();await v.restore();
 return {v,make,advance:ms=>time+=ms,read:async()=>JSON.parse(await readFile(file,'utf8')),data};
}
test('previous failed daily review retries saved observations and persists success',async t=>{
 let calls=0;const before=structuredClone(a);
 const x=await reviewFixture(t,async(url,options)=>{calls++;assert.equal(url,'http://127.0.0.1:11434/api/generate');assert.match(JSON.parse(options.body).prompt,/"realized":59/);return {ok:true,json:async()=>({response:'Review recovered'})}});
 await x.v.tick();await x.v.tick();
 const s=await x.read();assert.equal(calls,1);assert.equal(s.lastReview.status,'COMPLETE');assert.equal(s.lastReview.attempts,1);assert.equal(s.lastReview.nextRetryAt,null);assert.deepEqual(s.daily,[x.data]);assert.deepEqual(a,before);
});
test('failed Ollama retry is bounded, delayed and survives restart',async t=>{
 let calls=0;const x=await reviewFixture(t,async()=>{calls++;return {ok:false,status:503}});
 await x.v.tick();let s=await x.read();assert.equal(s.lastReview.lastError,'Ollama HTTP 503');assert.equal(s.lastReview.attempts,1);assert.ok(s.lastReview.nextRetryAt);
 const restarted=x.make();await restarted.restore();await restarted.tick();assert.equal(calls,1);
 x.advance(60000);await restarted.tick();assert.equal(calls,2);
 x.advance(300000);await restarted.tick();s=await x.read();assert.equal(calls,3);assert.equal(s.lastReview.attempts,3);assert.equal(s.lastReview.nextRetryAt,null);
 x.advance(600000);await restarted.tick();assert.equal(calls,3);assert.deepEqual(s.daily,[x.data]);
});
test('interrupted last attempt is not retried indefinitely',async t=>{
 let calls=0;const x=await reviewFixture(t,async()=>{calls++;return {ok:true,json:async()=>({response:'unexpected'})}},{date:'2026-12-17',status:'WAITING',attempts:3,nextRetryAt:'2026-12-18T16:00:00Z'});
 await x.v.tick();assert.equal(calls,0);assert.equal((await x.read()).lastReview.status,'AI UNAVAILABLE');
});
