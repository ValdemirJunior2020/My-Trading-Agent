// Read-only preparation for the dedicated Robinhood Agentic account.
// No order, transfer, portfolio or paper-state mutation path exists here.
const TOOL_NAMES=Object.freeze(['get_accounts','get_portfolio','get_realized_pnl','get_pnl_trade_history']);
const timestamp=()=>new Date().toISOString();
// Only fixed semantic field names and recognized account classifications are
// emitted. No arbitrary keys or values, account identifiers, balances, text,
// descriptions, defaults, examples or raw broker data leave this function.
const fields=new Set(('data results result accounts account items records payload response accounts_list brokerage_accounts account_number account_id id account_ref account_type accountType type account_subtype accountSubtype subtype account_category accountCategory brokerage_account_type brokerageAccountType classification category is_agentic isAgentic is_mcp isMcp agentic mcp account_name accountName name nickname status state account_status accountStatus account_numbers account_ids accountNumber accountId accountRef portfolio_id portfolioId start_date end_date start_time end_time startDate endDate startTime endTime from_date to_date fromDate toDate account_id account_number cursor page_token page_size limit offset symbol symbols ticker tickers asset_class assetClass instrument_type instrumentType time_range timeRange period interval date range include_pending include_closed brokerage_account_id brokerageAccountId account_type_name accountTypeName next_cursor nextCursor has_more hasMore pagination total count balances balance buying_power cash portfolio equity positions margin cash_available created_at opened_at createdAt openedAt').split(' '));
const typeKeys=new Set(('account_type accountType type account_subtype accountSubtype subtype account_category accountCategory brokerage_account_type brokerageAccountType classification category account_type_name accountTypeName').split(' '));
const boolKeys=new Set(['is_agentic','isAgentic','is_mcp','isMcp','agentic','mcp']);
const classifications=new Set(['AGENTIC','AGENTIC_TRADING','AGENTIC_ACCOUNT','AGENTIC_TRADING_ACCOUNT','MCP','MCP_ACCOUNT','MCP_TRADING','INDIVIDUAL','INDIVIDUAL_BROKERAGE','BROKERAGE','INDIVIDUAL_INVESTING','ROTH_IRA','TRADITIONAL_IRA','IRA','CASH','MARGIN','JOINT','RETIREMENT','CRYPTO','ADVISORY','MANAGED','SPENDING','CUSTODIAL']);
const kind=v=>v===null?'null':Array.isArray(v)?'array':typeof v;
function safeShape(v,depth=0,key=''){
 if(depth>=8)return {kind:kind(v)};
 if(Array.isArray(v))return {kind:'array',count:v.length,items:v.slice(0,12).map(x=>safeShape(x,depth+1))};
 if(v&&typeof v==='object'){
  const names=Object.keys(v),out={};
  for(const k of names.filter(k=>fields.has(k)).slice(0,40))out[k]=safeShape(v[k],depth+1,k);
  return {kind:'object',fields:out,otherFieldCount:names.filter(k=>!fields.has(k)).length};
 }
 if(typeKeys.has(key)&&typeof v==='string'){
  const label=v.trim().toUpperCase().replace(/[ -]+/g,'_');
  return {kind:'string',classification:classifications.has(label)?label:'UNRECOGNIZED'};
 }
 if(boolKeys.has(key)&&typeof v==='boolean')return {kind:'boolean',flag:v};
 return {kind:kind(v)};
}
function accountShape(result){
 if(result.structuredContent&&typeof result.structuredContent==='object')return safeShape(result.structuredContent);
 const blocks=Array.isArray(result.content)?result.content.filter(x=>x?.type==='text'&&typeof x.text==='string'&&x.text.length<=1000000):[];
 const shapes=[];for(const b of blocks.slice(0,3)){try{shapes.push(safeShape(JSON.parse(b.text)))}catch{}}
 return shapes.length?{kind:'json_text',items:shapes}:{kind:'UNPARSED_RESPONSE'};
}

// Exact broker classifications from the observed data.accounts shape. These
// categorical fields are distinct from names, identifiers, balances and tokens.
function brokerAccountTypes(result){
 const rows=result?.structuredContent?.data?.accounts;
 if(!Array.isArray(rows))return {status:'UNRECOGNIZED_STRUCTURE',accounts:[]};
 const label=v=>typeof v==='string'&&/^[a-z][a-z_ -]{0,39}$/i.test(v)?v.toLowerCase().replace(/[ -]+/g,'_'):'UNAVAILABLE';
 return {status:'SCHEMA_DIAGNOSTIC_ONLY',count:rows.length,accounts:rows.slice(0,20).map(a=>({
  type:label(a?.type),brokerageAccountType:label(a?.brokerage_account_type),state:label(a?.state),
  fieldNames:Object.keys(a&&typeof a==='object'?a:{}).filter(k=>/^[a-z][a-z_]{0,49}$/.test(k)).slice(0,40).sort()
 }))};
}

function schemaSummary(schema){
 const required=Array.isArray(schema?.required)?schema.required:[];
 const properties=schema?.properties&&typeof schema.properties==='object'?Object.entries(schema.properties):[];
 return {required:required.filter(k=>fields.has(k)),otherRequiredCount:required.filter(k=>!fields.has(k)).length,properties:properties.filter(([k])=>fields.has(k)).map(([name,p])=>({name,type:['string','number','integer','array','object','boolean','null'].includes(p?.type)?p.type:'other'})),otherPropertyCount:properties.filter(([k])=>!fields.has(k)).length};
}


export function createLiveDiscovery({client=null,enabled=false}={}){
 let busy=false;
 let state={mode:'READ_ONLY_DISCOVERY',status:enabled?(client?'READY':'OFFLINE'):'INACTIVE',executionEnabled:false,accountVerified:false,checkedAt:null,tools:[],accountRead:'NOT_ATTEMPTED'};
 function get(){return structuredClone(state)}
 async function discover(){
  if(!enabled||!client||busy)return get();
  busy=true;
  state={...state,status:'CHECKING',accountRead:'NOT_ATTEMPTED',tools:[],checkedAt:null,accountShape:null,brokerAccountTypes:null};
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
    return {name,available:matches.length===1,emptyArgumentsAllowed:!!schema&&schema.type==='object'&&(!schema.required||Array.isArray(schema.required)&&schema.required.length===0),input:schemaSummary(schema)};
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
   state={...state,status:'ACCOUNT_RESPONSE_RECEIVED',accountRead:'RECEIVED_UNVERIFIED',tools:known,accountShape:accountShape(result),brokerAccountTypes:brokerAccountTypes(result),checkedAt:timestamp()};
  }catch{
   state={...state,status:'DISCOVERY_FAILED',accountRead:'FAILED',checkedAt:timestamp()};
  }finally{busy=false}
  return get();
 }
 return {get,discover};
}
