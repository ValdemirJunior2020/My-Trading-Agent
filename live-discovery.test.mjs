import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLiveDiscovery} from './live-discovery.mjs';

const accounts={name:'get_accounts',inputSchema:{type:'object',properties:{}}};
const order={name:'place_order',inputSchema:{type:'object'}};
test('disabled by default: no broker calls',async()=>{
 const client={listTools(){assert.fail('unexpected broker call')}};
 const service=createLiveDiscovery({client});
 assert.equal((await service.discover()).status,'INACTIVE');
});
test('offline remains fail closed',async()=>{
 const service=createLiveDiscovery({enabled:true});
 assert.equal((await service.discover()).status,'OFFLINE');
});
test('only account read; no order tool, credentials, raw response, or claimed verification',async()=>{
 const calls=[];
 const client={async listTools(){return {tools:[accounts,order]}},async callTool(p){calls.push(p);return {structuredContent:{account_number:'SECRET',balance:123}}}};
 const service=createLiveDiscovery({enabled:true,client});
 assert.equal(service.get().status,'READY');
 const result=await service.discover();
 assert.deepEqual(calls,[{name:'get_accounts',arguments:{}}]);
 assert.equal(result.status,'ACCOUNT_RESPONSE_RECEIVED');
 assert.equal(result.accountVerified,false);assert.equal(result.executionEnabled,false);
 assert.equal(JSON.stringify(result).includes('SECRET'),false);
 assert.equal(JSON.stringify(result).includes('place_order'),false);
});
test('required arguments, missing or duplicate account tools block read',async()=>{
 for(const list of [[],[accounts,accounts],[{...accounts,inputSchema:{type:'object',required:['account_id']}}]]){
 const client={async listTools(){return {tools:list}},callTool(){assert.fail('unexpected account read')}};
 assert.equal((await createLiveDiscovery({enabled:true,client}).discover()).status,'SCHEMA_REVIEW_REQUIRED');
 }
});
test('errors fail closed and do not leak details',async()=>{
 const client={async listTools(){return {tools:[accounts]}},async callTool(){throw Error('SECRET')}};
 const result=await createLiveDiscovery({enabled:true,client}).discover();
 assert.equal(result.status,'DISCOVERY_FAILED');assert.equal(result.executionEnabled,false);
 assert.equal(JSON.stringify(result).includes('SECRET'),false);
});
test('broker error result is not success',async()=>{
 const client={async listTools(){return {tools:[accounts]}},async callTool(){return {isError:true,content:[{type:'text',text:'failed'}]}}};
 assert.equal((await createLiveDiscovery({enabled:true,client}).discover()).status,'DISCOVERY_FAILED');
});
test('parallel requests do not issue duplicate reads',async()=>{
 let release;const barrier=new Promise(r=>release=r);let calls=0;
 const client={async listTools(){await barrier;return {tools:[accounts]}},async callTool(){calls++;return {structuredContent:{}}}};
 const service=createLiveDiscovery({enabled:true,client});
 const first=service.discover();assert.equal((await service.discover()).status,'CHECKING');release();await first;assert.equal(calls,1);
});
test('paginated tool discovery finds account read',async()=>{
 const client={async listTools(p){return p.cursor?{tools:[accounts]}:{tools:[order],nextCursor:'next'}},async callTool(){return {structuredContent:{}}}};
 assert.equal((await createLiveDiscovery({enabled:true,client}).discover()).status,'ACCOUNT_RESPONSE_RECEIVED');
});
