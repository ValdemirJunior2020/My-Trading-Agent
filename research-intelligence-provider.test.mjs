import test from 'node:test';
import assert from 'node:assert/strict';
import {createResearchSupplement,normalizeSupplement,RESEARCH_CATEGORIES} from './research-intelligence-provider.mjs';
const keys=Object.keys(RESEARCH_CATEGORIES);
const fixture={symbol:'AAPL',categories:Object.fromEntries(keys.map(key=>[key,{status:'RECEIVED',data:{amount:1},note:'Dated evidence'}]))};
test('seven categories preserved, missing or mismatched data never fabricated',()=>{
 const normalized=normalizeSupplement(fixture,'AAPL',123);
 assert.equal(Object.values(normalized.categories).filter(x=>x.status==='RECEIVED').length,7);
 assert.ok(Object.values(normalizeSupplement(fixture,'NVDA',123).categories).every(x=>x.status==='UNAVAILABLE'));
 assert.equal(normalizeSupplement({symbol:'AAPL',categories:{earnings:{status:'RECEIVED',data:{}}}},'AAPL',123).categories.earnings.status,'UNAVAILABLE');
});
test('cached subprocess is limited to ticker, does not receive broker secrets',async()=>{
 let calls=0;const worker=createResearchSupplement({python:'fixture',clock:()=>1000,env:{PATH:'ok',VWPO_ALPACA_SECRET:'secret',RH_TOKEN:'secret'},invoke:async(exe,args,opts)=>{
  calls++;assert.equal(exe,'fixture');assert.equal(args[0],'-I');assert.equal(args.at(-1),'AAPL');assert.equal(opts.timeout,60000);assert.deepEqual(opts.env,{PATH:'ok'});return {stdout:JSON.stringify(fixture)}
 }});
 await worker.get('AAPL');await worker.get('AAPL');await worker.get('invalid');assert.equal(calls,1);
});
test('missing python, cancellation, errors and rate limiting remain explicit',async()=>{
 const missing=createResearchSupplement({python:null});assert.equal((await missing.get('AAPL')).categories.earnings.status,'PYTHON_NOT_CONFIGURED');
 let calls=0;
 const worker=createResearchSupplement({python:'fixture',clock:()=>1000,invoke:async()=>{calls++;return {stdout:JSON.stringify({symbol:'AAPL',categories:{earnings:{status:'RATE_LIMITED'}}})}}});
 assert.equal((await worker.get('AAPL')).categories.earnings.status,'RATE_LIMITED');
 assert.equal((await worker.get('MSFT')).categories.news.status,'RATE_LIMITED');assert.equal(calls,1);
 const c=new AbortController();c.abort();assert.equal((await worker.get('GOOGL',c.signal)).categories.news.status,'CANCELLED');
 const broken=createResearchSupplement({python:'fixture',invoke:async()=>{throw Error('network')}});
 assert.equal((await broken.get('AAPL')).categories.news.status,'UNAVAILABLE');
});
