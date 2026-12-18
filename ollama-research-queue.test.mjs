import test from 'node:test';
import assert from 'node:assert/strict';
import {createOllamaResearchQueue,queuedOllamaJson} from './ollama-research-queue.mjs';
import {setTimeout as delay} from 'node:timers/promises';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
test('research jobs execute one at a time and priority applies only to waiting jobs',async()=>{
 const q=createOllamaResearchQueue(),gate=deferred(),order=[];let active=0,peak=0;
 const task=(id,wait=false)=>async()=>{active++;peak=Math.max(peak,active);order.push(id);if(wait)await gate.promise;active--;return id};
 const a=q.run(task('scan',true)),b=q.run(task('scan2')),c=q.run(task('daily'),{priority:2});
 await delay(5);assert.deepEqual(order,['scan']);gate.resolve();await Promise.all([a,b,c]);assert.equal(peak,1);assert.deepEqual(order,['scan','daily','scan2']);
});
test('request timeout starts after queue wait',async()=>{
 const q=createOllamaResearchQueue(),gate=deferred();const a=q.run(()=>gate.promise);
 const b=q.run(signal=>{assert.equal(signal.aborted,false);return 'ok'},{timeoutMs:10});
 await delay(30);gate.resolve();await a;assert.equal(await b,'ok');
});
test('canceling queued research does not execute it',async()=>{
 const q=createOllamaResearchQueue(),gate=deferred(),c=new AbortController();const a=q.run(()=>gate.promise);let executed=false;
 const b=q.run(()=>{executed=true},{signal:c.signal});const rejected=assert.rejects(b);c.abort();await rejected;gate.resolve();await a;assert.equal(executed,false);
});
test('full response parse holds shared research slot',async()=>{
 const gate=deferred();let second=false;
 const first=queuedOllamaJson(async()=>({ok:true,json:()=>gate.promise}),'local',{});
 const next=queuedOllamaJson(async()=>{second=true;return {ok:true,json:async()=>({response:'second'})}},'local',{});
 await delay(5);assert.equal(second,false);gate.resolve({response:'first'});assert.equal((await (await first).json()).response,'first');await next;assert.equal(second,true);
});
