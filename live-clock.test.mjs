import test from 'node:test';import assert from 'node:assert/strict';
import {clockFetch,liveClockStatus} from './live-clock.mjs';
const server=Date.parse('2026-12-22T19:00:00Z');
const call=name=>({body:JSON.stringify({method:'tools/call',params:{name}})});
test('authenticated read-only Date sample classifies normal, warning, blocking and stale clocks',async()=>{
 for(const [offset,status,buyAllowed] of [[2300,'OK',true],[4000,'WARNING',true],[-16000,'BLOCKED',false]]){
  const client={},now=server+offset,fetch=clockFetch(client,async()=>new Response('{}',{headers:{date:new Date(server).toUTCString()}}),()=>now);
  await fetch('https://broker.invalid',call('get_accounts'));
  assert.equal(liveClockStatus(client,now).status,status);assert.equal(liveClockStatus(client,now).buyAllowed,buyAllowed);
  assert.equal(liveClockStatus(client,now+120001).buyAllowed,false);
 }
});
test('never samples order mutation, stale quote or missing Date header',async()=>{
 const client={},fetch=clockFetch(client,async()=>new Response('{}',{headers:{date:new Date(server).toUTCString()}}),()=>server);
 for(const name of ['place_equity_order','get_equity_quotes'])await fetch('https://broker.invalid',call(name));
 assert.equal(liveClockStatus(client,server).status,'UNVERIFIED');
 const missing=clockFetch(client,async()=>new Response('{}'),()=>server);
 await missing('https://broker.invalid',call('get_accounts'));assert.equal(liveClockStatus(client,server).buyAllowed,false);
});
