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

const portfolioTool={name:'get_portfolio',inputSchema:{type:'object',required:['account_number'],properties:{account_number:{type:'string'}}}};
const agentic={account_number:'DEDICATED-ID',agentic_allowed:true,brokerage_account_type:'individual',management_type:'self_directed',state:'active',deactivated:false,permanently_deactivated:false};
const ira={...agentic,account_number:'IRA-ID',brokerage_account_type:'ira_roth',agentic_allowed:false};
async function probe(rows,tools=[accounts,portfolioTool],error=false){
 const calls=[];const client={async listTools(){return {tools}},async callTool(call){calls.push(call);if(call.name==='get_accounts')return {structuredContent:{data:{accounts:rows}}};return error?{isError:true,content:[{type:'text',text:'PRIVATE'}]}:{structuredContent:{data:{portfolio_value:1234567,buying_power:98765,account_number:'DEDICATED-ID'}}}}};
 const r=await createLiveDiscovery({enabled:true,client}).discover();return {r,calls};
}
test('unique active broker-flagged individual account read only',async()=>{
 const {r,calls}=await probe([ira,agentic]);assert.equal(r.accountVerified,true);assert.equal(r.portfolioRead,'RECEIVED_UNVERIFIED');assert.equal(r.executionEnabled,false);
 assert.deepEqual(calls,[{name:'get_accounts',arguments:{}},{name:'get_portfolio',arguments:{account_number:'DEDICATED-ID'}}]);const raw=JSON.stringify(r);assert.equal(raw.includes('DEDICATED-ID'),false);assert.equal(raw.includes('IRA-ID'),false);assert.equal(raw.includes('1234567'),false);
});
test('missing, ambiguous or nonboolean agentic flags never trigger portfolio call',async()=>{
 for(const rows of [[ira],[agentic,{...agentic,account_number:'OTHER-ID'}],[agentic,{...ira,agentic_allowed:null}],[{...agentic,agentic_allowed:'true'}]]){const {r,calls}=await probe(rows);assert.equal(r.accountVerified,false);assert.equal(calls.length,1)}
});
test('flagged Roth IRA or inactive account never triggers portfolio call',async()=>{
 for(const row of [{...ira,agentic_allowed:true},{...agentic,deactivated:true},{...agentic,state:'closed'},{...agentic,permanently_deactivated:true}]){const {r,calls}=await probe([row]);assert.equal(r.accountVerified,false);assert.equal(calls.length,1)}
});
test('duplicate account identifier and unknown portfolio schema fail closed',async()=>{
 const duplicate=await probe([agentic,{...ira,account_number:agentic.account_number}]);assert.equal(duplicate.calls.length,1);assert.equal(duplicate.r.accountVerified,false);
 const schema=await probe([agentic],[accounts,{...portfolioTool,inputSchema:{type:'object',required:['account_number','unknown'],properties:{account_number:{type:'string'},unknown:{type:'string'}}}}]);assert.equal(schema.calls.length,1);assert.equal(schema.r.portfolioRead,'SCHEMA_REVIEW_REQUIRED');
});
test('portfolio broker error keeps execution disabled and does not leak details',async()=>{const {r}=await probe([agentic],undefined,true);assert.equal(r.portfolioRead,'FAILED');assert.equal(r.executionEnabled,false);assert.equal(JSON.stringify(r).includes('PRIVATE'),false)});

test('normalizes observed USD portfolio fields, preserving zero and distinguishing buying power and cash',async()=>{
 const raw={data:{currency:'USD',total_value:'1000.10',cash:'0.00',equity_value:'1000.10',buying_power:{buying_power:'40.50'},account_number:'PRIVATE'}};
 const client={async listTools(){return {tools:[accounts,portfolioTool]}},async callTool(c){return {structuredContent:c.name==='get_accounts'?{data:{accounts:[agentic,ira]}}:raw}}};
 const r=await createLiveDiscovery({enabled:true,client}).discover();assert.equal(r.portfolioRead,'VERIFIED_READ_ONLY');assert.equal(r.portfolioSnapshot.totalValue,1000.1);assert.equal(r.portfolioSnapshot.cash,0);assert.equal(r.portfolioSnapshot.buyingPower,40.5);assert.equal(r.executionEnabled,false);assert.equal(JSON.stringify(r).includes('PRIVATE'),false);
});
test('incomplete, non-dollar and malformed portfolios are never displayed as verified',async()=>{
 for(const data of [{currency:'EUR',total_value:'1',cash:'0',equity_value:'1',buying_power:{buying_power:'0'}},{currency:'USD',total_value:'1',cash:'',equity_value:'1',buying_power:{buying_power:'0'}},{currency:'USD',total_value:'1',cash:'0',equity_value:'1'}]){
 const client={async listTools(){return {tools:[accounts,portfolioTool]}},async callTool(c){return {structuredContent:c.name==='get_accounts'?{data:{accounts:[agentic]}}:{data}}}};
 const r=await createLiveDiscovery({enabled:true,client}).discover();assert.equal(r.portfolioRead,'RECEIVED_UNVERIFIED');assert.equal(r.portfolioSnapshot,null);
 }
});
test('managed account is excluded even if flagged agentic',async()=>{const {r,calls}=await probe([{...agentic,management_type:'managed'}]);assert.equal(r.accountVerified,false);assert.equal(calls.length,1)});

test('scoped history and order diagnostics call read tools only',async()=>{
 const names=['get_equity_positions','get_equity_orders','get_realized_pnl','get_pnl_trade_history','review_equity_order','place_equity_order','cancel_equity_order'];
 const calls=[];const client={async listTools(){return {tools:[accounts,portfolioTool,...names.map(name=>({...portfolioTool,name}))]}},async callTool(c){calls.push(c);return {structuredContent:c.name==='get_accounts'?{data:{accounts:[agentic,ira]}}:{data:{orders:[]}}}}};
 const r=await createLiveDiscovery({enabled:true,client}).discover();assert.equal(r.brokerDiagnostics.reads.get_equity_orders.status,'RECEIVED_UNVERIFIED');assert.equal(r.brokerDiagnostics.orderSchemas.place_equity_order.available,true);assert.equal(calls.length,6);assert.ok(calls.slice(1).every(c=>c.arguments.account_number==='DEDICATED-ID'&&c.name.startsWith('get_')));assert.equal(r.executionEnabled,false);
});
test('unrecognized read schema does not submit guessed arguments',async()=>{
 const calls=[];const client={async listTools(){return {tools:[accounts,portfolioTool,{name:'get_equity_orders',inputSchema:{type:'object',required:['account_number','unknown'],properties:{account_number:{type:'string'},unknown:{type:'string'}}}}]}},async callTool(c){calls.push(c);return {structuredContent:c.name==='get_accounts'?{data:{accounts:[agentic]}}:{data:{}}}}};
 const r=await createLiveDiscovery({enabled:true,client}).discover();assert.equal(r.brokerDiagnostics.reads.get_equity_orders.status,'SCHEMA_REVIEW_REQUIRED');assert.equal(calls.length,2);
});


test('broker preflight is included in read-only discovery without probing unknown tools',async()=>{const cashTool={...portfolioTool,name:'get_cash_balances'};const {r,calls}=await probe([{...agentic,type:'cash'}],[accounts,portfolioTool,cashTool]);assert.equal(r.preflight.cashAccount,true);assert.equal(r.preflight.readCandidates.get_cash_balances.available,true);assert.equal(r.preflight.executionEnabled,false);assert.equal(calls.length,2);assert.equal(JSON.stringify(r.preflight).includes('DEDICATED-ID'),false)});


test('order reconciliation callback receives scoped broker read but only sanitized report leaves discovery',async()=>{let seen=0;const calls=[];const client={async listTools(){return {tools:[accounts,portfolioTool,{...portfolioTool,name:'get_equity_orders'}]}},async callTool(c){calls.push(c.name);return {structuredContent:c.name==='get_accounts'?{data:{accounts:[agentic]}}:{data:{orders:[{id:'PRIVATE-ORDER'}]}}}}};const r=await createLiveDiscovery({client,enabled:true,onOrderRead:async({accountNumber,result})=>{seen++;assert.equal(accountNumber,'DEDICATED-ID');assert.equal(result.structuredContent.data.orders[0].id,'PRIVATE-ORDER');return {status:'UNRESOLVED',matched:0,unresolved:1}}}).discover();assert.equal(seen,1);assert.equal(r.brokerDiagnostics.orderReconciliation.status,'UNRESOLVED');assert.ok(!JSON.stringify(r).includes('PRIVATE-ORDER'));assert.ok(calls.every(n=>n.startsWith('get_')))});


test('refresh telemetry counts verified, failed and recovered snapshots without leaking errors',async()=>{
 let fail=false;const client={async listTools(){return {tools:[accounts,portfolioTool]}},async callTool(c){if(fail)throw Error('PRIVATE');return {structuredContent:c.name==='get_accounts'?{data:{accounts:[agentic]}}:{data:{currency:'USD',total_value:'1000',cash:'1000',equity_value:'0',buying_power:{buying_power:'1000'}}}}}};
 const d=createLiveDiscovery({enabled:true,client});
 await d.discover();fail=true;await d.discover();assert.equal(d.get().refreshHealth.consecutiveFailures,1);
 fail=false;const r=await d.discover();assert.equal(r.refreshHealth.attempts,3);assert.equal(r.refreshHealth.verifiedSnapshots,2);assert.equal(r.refreshHealth.failedSnapshots,1);assert.equal(r.refreshHealth.consecutiveFailures,0);assert.ok(r.refreshHealth.lastFailureAt);assert.ok(!JSON.stringify(r.refreshHealth).includes('PRIVATE'));
});

test('completed-snapshot requests join a running read and never issue duplicate broker calls',async()=>{
 let release;const barrier=new Promise(r=>release=r);let calls=0;
 const client={async listTools(){await barrier;return {tools:[accounts]}},async callTool(){calls++;return {structuredContent:{}}}};
 const service=createLiveDiscovery({enabled:true,client});
 const background=service.discover(),download=service.refreshForSnapshot(),scan=service.discover({waitForExisting:true});
 assert.equal(service.get().status,'CHECKING');
 release();
 const results=await Promise.all([background,download,scan]);
 assert.ok(results.every(r=>r.status==='ACCOUNT_RESPONSE_RECEIVED'));
 assert.equal(calls,1);
});
test('automatic snapshot refresh reuses only recent complete evidence and refreshes stale data',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T20:00:00Z')});
 const calls=[];
 const client={
  async listTools(){return {tools:[accounts,portfolioTool,...['get_equity_orders','get_realized_pnl','place_equity_order'].map(name=>({...portfolioTool,name}))]}},
  async callTool(c){
   calls.push(c.name);
   const data={
    get_accounts:{accounts:[agentic]},
    get_portfolio:{currency:'USD',total_value:'1000.00',cash:'1000.00',equity_value:'0.00',buying_power:{buying_power:'1000.00',unleveraged_buying_power:'1000.00'}},
    get_equity_orders:{orders:[]},
    get_realized_pnl:{account_number:agentic.account_number,display_currency:'USD',total_returns:'0.00',data_points:[{start_time:'2026-12-18T05:00:00Z',end_time:'2026-12-19T05:00:00Z',number_of_trades:0,realized_gain:null}]}
   }[c.name];
   assert.ok(data,'Only permitted read tools may run');
   return {structuredContent:{data}};
  }
 };
 const service=createLiveDiscovery({enabled:true,client});
 const first=await service.refreshForSnapshot();
 assert.equal(first.portfolioRead,'VERIFIED_READ_ONLY');
 assert.ok(first.brokerDiagnostics.reads.get_realized_pnl.pnlSnapshot);
 assert.equal(calls.length,4);
 t.mock.timers.tick(4000);
 const cached=await service.refreshForSnapshot();
 assert.deepEqual(cached.portfolioSnapshot,first.portfolioSnapshot);
 assert.equal(calls.length,4);
 t.mock.timers.tick(2000);
 const fresh=await service.refreshForSnapshot();
 assert.equal(fresh.portfolioSnapshot.checkedAt,new Date().toISOString());
 assert.equal(calls.length,8);
 assert.equal(fresh.executionEnabled,false);
});
test('automatic snapshot refresh reports failure honestly and respects disabled mode',async()=>{
 let calls=0;
 const client={async listTools(){calls++;throw Error('PRIVATE')}};
 const disabled=createLiveDiscovery({client});
 assert.equal((await disabled.refreshForSnapshot()).status,'INACTIVE');
 assert.equal(calls,0);
 const enabled=createLiveDiscovery({enabled:true,client});
 const result=await enabled.refreshForSnapshot();
 assert.equal(result.status,'DISCOVERY_FAILED');
 assert.equal(result.executionEnabled,false);
 assert.equal(result.refreshHealth.consecutiveFailures,1);
 assert.equal(calls,1);
});
