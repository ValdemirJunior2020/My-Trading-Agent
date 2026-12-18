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

test('account structure identifies only recognized classifications, redacts all private values',async()=>{
 const portfolio={name:'get_portfolio',inputSchema:{type:'object',required:['account_id'],properties:{account_id:{type:'string',default:'PRIVATE-ID'},'PRIVATE-KEY':{type:'string'}}}};
 const client={async listTools(){return {tools:[accounts,portfolio]}},async callTool(){return {structuredContent:{data:{accounts:[{account_type:'agentic',account_id:'PRIVATE-ID',balance:99999,nickname:'PRIVATE-NAME'},{account_type:'roth_ira',account_id:'OTHER-ID'}, {account_type:'PRIVATE-CLASS','PRIVATE-KEY':'PRIVATE-VALUE'}]}}}}};
 const r=await createLiveDiscovery({client,enabled:true}).discover();
 const raw=JSON.stringify(r);assert.ok(raw.includes('AGENTIC'));assert.ok(raw.includes('ROTH_IRA'));assert.ok(raw.includes('UNRECOGNIZED'));assert.equal(raw.includes('PRIVATE'),false);assert.equal(raw.includes('99999'),false);
 assert.deepEqual(r.tools.find(t=>t.name==='get_portfolio').input.required,['account_id']);assert.equal(r.accountVerified,false);
});
test('JSON text response is summarized, not emitted',async()=>{
 const client={async listTools(){return {tools:[accounts]}},async callTool(){return {content:[{type:'text',text:JSON.stringify({accounts:[{type:'MCP',account_number:'PRIVATE-NUMBER'}]})}]}}};
 const r=await createLiveDiscovery({client,enabled:true}).discover();assert.equal(r.accountShape.kind,'json_text');assert.ok(JSON.stringify(r).includes('MCP'));assert.equal(JSON.stringify(r).includes('PRIVATE'),false);
});
test('unparsed text never returned',async()=>{
 const client={async listTools(){return {tools:[accounts]}},async callTool(){return {content:[{type:'text',text:'PRIVATE ACCOUNT DETAIL'}]}}};
 const r=await createLiveDiscovery({client,enabled:true}).discover();assert.equal(r.accountShape.kind,'UNPARSED_RESPONSE');assert.equal(JSON.stringify(r).includes('PRIVATE'),false);
});

test('observed broker account type labels are exposed without identifiers or arbitrary values',async()=>{
 const client={async listTools(){return {tools:[accounts]}},async callTool(){return {structuredContent:{data:{accounts:[{type:'cash',brokerage_account_type:'agentic_trading',state:'active',account_number:'123456789',nickname:'PRIVATE-NAME',buying_power:1234},{type:'123456789',brokerage_account_type:'x@example.com',state:'token123'}]}}}}};
 const r=await createLiveDiscovery({client,enabled:true}).discover();const d=r.brokerAccountTypes;
 assert.equal(d.accounts[0].brokerageAccountType,'agentic_trading');assert.equal(d.accounts[0].state,'active');assert.equal(d.accounts[1].type,'UNAVAILABLE');assert.equal(d.accounts[1].brokerageAccountType,'UNAVAILABLE');
 const raw=JSON.stringify(d);assert.equal(raw.includes('123456789'),false);assert.equal(raw.includes('PRIVATE-NAME'),false);assert.equal(raw.includes('1234'),false);assert.equal(r.accountVerified,false);
});
