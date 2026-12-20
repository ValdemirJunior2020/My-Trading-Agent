import test from 'node:test';
import assert from 'node:assert/strict';
import {generateResearch,queuedResearch,RESEARCH_MODELS} from './ollama-research-model.mjs';
const ok=(response,extra={})=>({ok:true,json:async()=>({response,...extra})});
const payload={prompt:'Research only',options:{temperature:0,num_predict:150}};
const capture=(calls,options)=>{const body=JSON.parse(options.body);calls.push(body.model);assert.equal(body.stream,false);assert.equal(body.think,false);assert.equal(body.options.num_predict,150);assert.equal(body.options.num_ctx,8192);return body.model};
test('Qwen3.5 is the automatic primary with preserved research-only options',async()=>{
 const calls=[];const result=await generateResearch(payload,{fetcher:async(url,options)=>{assert.equal(url,'http://127.0.0.1:11434/api/generate');capture(calls,options);return ok('Correct')}});assert.deepEqual(calls,[RESEARCH_MODELS[0]]);assert.deepEqual(result,{model:'qwen3.5:9b',value:'Correct'});assert.deepEqual(payload,{prompt:'Research only',options:{temperature:0,num_predict:150}});
});
test('missing model and invalid output fall through to the existing backups',async()=>{
 const calls=[];const result=await queuedResearch(payload,{fetcher:async(_,options)=>{const model=capture(calls,options);if(model===RESEARCH_MODELS[0])return {ok:false,status:404};if(model===RESEARCH_MODELS[1])return ok('invalid JSON');return ok('{"sentiment":"MIXED"}')},accept:raw=>JSON.parse(raw)});assert.deepEqual(calls,RESEARCH_MODELS);assert.deepEqual(result,{model:'qwen3:4b',value:{sentiment:'MIXED'}});
});
test('invalid structured evidence and truncated results cannot be published',async()=>{
 const calls=[];const r=await generateResearch(payload,{fetcher:async(_,o)=>{const model=capture(calls,o);if(model===RESEARCH_MODELS[0])return ok('{"evidence":[999]}');if(model===RESEARCH_MODELS[1])return ok('{"evidence":[0]}',{done_reason:'length'});return ok('{"evidence":[0]}')},accept:raw=>{const parsed=JSON.parse(raw);return parsed.evidence[0]===0?parsed:null}});assert.equal(r.model,'qwen3:4b');assert.deepEqual(calls,RESEARCH_MODELS);
});
test('per-model timeout is bounded and falls back, parent cancellation stops all further calls',async()=>{
 const calls=[];const r=await generateResearch(payload,{attemptTimeoutMs:10,fetcher:async(_,o)=>{capture(calls,o);if(calls.length===1){await new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('unexpected hang')),1000);o.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(o.signal.reason)},{once:true})})}return ok('fallback')}});assert.equal(r.model,'qwen3:8b');
 const parent=new AbortController(),attempts=[];await assert.rejects(generateResearch(payload,{signal:parent.signal,fetcher:async(_,o)=>{capture(attempts,o);parent.abort();return ok('ignored')}}),{name:'AbortError'});assert.deepEqual(attempts,['qwen3.5:9b']);
});
test('all-model failure propagates without pretending to have a response',async()=>{
 const calls=[];await assert.rejects(generateResearch(payload,{fetcher:async(_,o)=>{capture(calls,o);return ok('   ')}}),/EMPTY_RESPONSE/);assert.deepEqual(calls,RESEARCH_MODELS);
});
test('service-wide overload preserves existing scheduled retry without flooding Ollama',async()=>{
 const calls=[];await assert.rejects(generateResearch(payload,{fetcher:async(_,o)=>{capture(calls,o);return {ok:false,status:503}}}),/HTTP 503/);assert.deepEqual(calls,['qwen3.5:9b']);
});
