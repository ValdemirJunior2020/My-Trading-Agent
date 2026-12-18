// Read-only preparation for the dedicated Robinhood Agentic account.
// No order, transfer, portfolio or paper-state mutation path exists here.
const TOOL_NAMES=Object.freeze(['get_accounts','get_portfolio','get_realized_pnl','get_pnl_trade_history']);
const timestamp=()=>new Date().toISOString();

export function createLiveDiscovery({client=null,enabled=false}={}){
 let busy=false;
 let state={mode:'READ_ONLY_DISCOVERY',status:enabled?(client?'READY':'OFFLINE'):'INACTIVE',executionEnabled:false,accountVerified:false,checkedAt:null,tools:[],accountRead:'NOT_ATTEMPTED'};
 function get(){return structuredClone(state)}
 async function discover(){
  if(!enabled||!client||busy)return get();
  busy=true;
  state={...state,status:'CHECKING',accountRead:'NOT_ATTEMPTED',tools:[],checkedAt:null};
  try{
   const tools=[];
   let cursor;
   const visited=new Set();
   do{
    const page=await client.listTools(cursor?{cursor}:{}, {timeout:10000});
    if(!Array.isArray(page?.tools))throw Error('Invalid tool list');
    tools.push(...page.tools);
    cursor=page.nextCursor;
    if(cursor){if(visited.has(cursor)||visited.size>=9)throw Error('Invalid tool pagination');visited.add(cursor)}
   }while(cursor);
   const known=TOOL_NAMES.map(name=>{
    const matches=tools.filter(t=>t.name===name);
    const schema=matches.length===1?matches[0].inputSchema:null;
    // Return documented names and validation status, never descriptions, examples or account data.
    return {name,available:matches.length===1,emptyArgumentsAllowed:!!schema&&schema.type==='object'&&(!schema.required||Array.isArray(schema.required)&&schema.required.length===0)};
   });
   const accounts=known.find(t=>t.name==='get_accounts');
   if(!accounts.available||!accounts.emptyArgumentsAllowed){
    state={...state,status:'SCHEMA_REVIEW_REQUIRED',tools:known,checkedAt:timestamp(),accountRead:'BLOCKED'};
    return get();
   }
   // Only the official get_accounts read is permitted. Do not pass response to Ollama,
   // persist it, expose any account identifiers, or infer account identity.
   const result=await client.callTool({name:'get_accounts',arguments:{}},undefined,{timeout:15000});
   if(!result||result.isError||(!result.structuredContent&&!result.content?.length))throw Error('Account read failed');
   state={...state,status:'ACCOUNT_RESPONSE_RECEIVED',accountRead:'RECEIVED_UNVERIFIED',tools:known,checkedAt:timestamp()};
  }catch{
   state={...state,status:'DISCOVERY_FAILED',accountRead:'FAILED',checkedAt:timestamp()};
  }finally{busy=false}
  return get();
 }
 return {get,discover};
}
