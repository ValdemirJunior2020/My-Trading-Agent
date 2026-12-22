import {observeBrokerFills} from './live-observed-fills.mjs';
import {auditBrokerOrders} from './live-order-contract.mjs';
// Read-only preparation for the dedicated Robinhood Agentic account.
// No order, transfer, portfolio or paper-state mutation path exists here.
import {normalizeBrokerPositions,positionTypeDiagnostic} from './live-position-contract.mjs';
import {brokerPreflight} from './broker-preflight.mjs';
import {previewOnly} from './live-preview.mjs';
import {normalizeLiveRealized} from './live-realized.mjs';
const TOOL_NAMES=Object.freeze(['get_accounts','get_portfolio','get_realized_pnl','get_pnl_trade_history','get_equity_positions','get_equity_orders','review_equity_order','place_equity_order','cancel_equity_order']);
const timestamp=()=>new Date().toISOString();
// Only fixed semantic field names and recognized account classifications are
// emitted. No arbitrary keys or values, account identifiers, balances, text,
// descriptions, defaults, examples or raw broker data leave this function.
const fields=new Set(('data results result accounts account items records payload response accounts_list brokerage_accounts account_number account_id id account_ref account_type accountType type account_subtype accountSubtype subtype account_category accountCategory brokerage_account_type brokerageAccountType classification category is_agentic isAgentic is_mcp isMcp agentic mcp account_name accountName name nickname status state account_status accountStatus account_numbers account_ids accountNumber accountId accountRef portfolio_id portfolioId start_date end_date start_time end_time startDate endDate startTime endTime from_date to_date fromDate toDate account_id account_number cursor page_token page_size limit offset symbol symbols ticker tickers asset_class assetClass instrument_type instrumentType time_range timeRange period interval date range include_pending include_closed brokerage_account_id brokerageAccountId account_type_name accountTypeName next_cursor nextCursor has_more hasMore pagination total count balances balance buying_power cash portfolio equity positions margin cash_available total_equity total_value portfolio_value equity_value market_value cash_balance available_cash cash_buying_power settled_cash unsettled_cash stock_buying_power net_liquidation_value total_market_value equity_buying_power currencies currency account_value portfolio positions equities options crypto asset_classes asset_class_values buying_power_by_asset_class created_at opened_at createdAt openedAt trades trade_history orders equity_orders equity_positions results executions fills next previous next_page next_page_token realized_pnl total_realized_pnl net_realized_pnl realized_profit_loss pnl quantity filled_quantity average_price average_cost price average_fill_price order_type side time_in_force limit_price stop_price order_id execution_id client_order_id instrument symbol status state created_at updated_at submitted_at executed_at filled_at closed_at opened_at total_cost proceeds page_size page_token cursor next_cursor has_more pagination date_range start_date end_date market_hours extended_hours amount notional quantity_type ref_id idempotency_key').split(' '));
const typeKeys=new Set(('account_type accountType type account_subtype accountSubtype subtype account_category accountCategory brokerage_account_type brokerageAccountType classification category account_type_name accountTypeName').split(' '));
const boolKeys=new Set(['is_agentic','isAgentic','is_mcp','isMcp','agentic','mcp']);
const classifications=new Set(['LONG','AGENTIC','AGENTIC_TRADING','AGENTIC_ACCOUNT','AGENTIC_TRADING_ACCOUNT','MCP','MCP_ACCOUNT','MCP_TRADING','INDIVIDUAL','INDIVIDUAL_BROKERAGE','BROKERAGE','INDIVIDUAL_INVESTING','ROTH_IRA','TRADITIONAL_IRA','IRA','CASH','MARGIN','JOINT','RETIREMENT','CRYPTO','ADVISORY','MANAGED','SPENDING','CUSTODIAL']);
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
  type:label(a?.type),brokerageAccountType:label(a?.brokerage_account_type),state:label(a?.state),managementType:label(a?.management_type),agenticAllowed:typeof a?.agentic_allowed==='boolean'?a.agentic_allowed:null,deactivated:typeof a?.deactivated==='boolean'?a.deactivated:null,permanentlyDeactivated:typeof a?.permanently_deactivated==='boolean'?a.permanently_deactivated:null,
  fieldNames:Object.keys(a&&typeof a==='object'?a:{}).filter(k=>/^[a-z][a-z_]{0,49}$/.test(k)).slice(0,40).sort()
 }))};
}


// Only an unambiguous broker-flagged account may be read. No account number is
// accepted from the browser or disclosed in the response; IRA and
// inactive accounts are never substituted. This is not execution authorization.
function selectAgentic(result){
 const rows=result?.structuredContent?.data?.accounts;
 if(!Array.isArray(rows)||!rows.length||rows.some(a=>typeof a?.agentic_allowed!=='boolean'))return {status:'FLAG_SCHEMA_REVIEW'};
 const flagged=rows.filter(a=>a.agentic_allowed===true);
 if(flagged.length!==1)return {status:flagged.length?'AMBIGUOUS_AGENTIC_ACCOUNTS':'NO_AGENTIC_ACCOUNT'};
 const a=flagged[0];
 if(a.brokerage_account_type!=='individual'||a.management_type!=='self_directed'||a.state!=='active'||a.deactivated!==false||a.permanently_deactivated!==false)return {status:'ACCOUNT_NOT_ELIGIBLE'};
 if(typeof a.account_number!=='string'||!a.account_number.trim()||a.account_number.length>256||rows.filter(x=>x.account_number===a.account_number).length!==1)return {status:'ACCOUNT_IDENTIFIER_INVALID'};
 return {status:'UNIQUE_AGENTIC_FLAG',account:a};
}
function allowsPortfolio(schema){
 return schema?.type==='object'&&Array.isArray(schema.required)&&schema.required.length===1&&schema.required[0]==='account_number'&&schema.properties?.account_number?.type==='string'&&Object.keys(schema.properties).length===1;
}

// Schema observed in the authenticated Robinhood get_portfolio response.
// USD decimals only; no guessed balances and no modeled paper amounts.
function normalizePortfolio(result){
 const d=result?.structuredContent?.data;
 const usd=v=>typeof v==='string'&&/^-?\d{1,12}(?:\.\d{1,12})?$/.test(v)&&Number.isFinite(Number(v))?Number(v):null;
 if(!d||typeof d.currency!=='string'||d.currency.toUpperCase()!=='USD')return null;
 const totalValue=usd(d.total_value),cash=usd(d.cash),equityValue=usd(d.equity_value),buyingPower=usd(d.buying_power?.buying_power);
 if([totalValue,cash,equityValue,buyingPower].some(v=>v===null))return null;
 return {currency:'USD',totalValue,cash,equityValue,buyingPower,checkedAt:timestamp()};
}

function portfolioFieldNames(result){
 const d=result?.structuredContent?.data;
 const keys=v=>Object.keys(v&&typeof v==='object'&&!Array.isArray(v)?v:{}).filter(k=>/^[a-z][a-z_]{0,49}$/.test(k)).slice(0,60).sort();
 return {rootFields:keys(result?.structuredContent),dataFields:keys(d)};
}


// Official documented READ tools; read-only account-scoped schema probe.
// No calls to review/place/cancel, no guessed account IDs or required fields.
const BROKER_READS=['get_equity_positions','get_equity_orders','get_realized_pnl','get_pnl_trade_history'];
const readSchema=s=>s?.type==='object'&&s.properties?.account_number?.type==='string'&&Array.isArray(s.required)&&s.required.includes('account_number')&&s.required.every(k=>k==='account_number');
function safeSchemaKeys(schema){
 const keys=x=>Array.isArray(x)?x.filter(k=>typeof k==='string'&&/^[a-z][a-z_]{0,49}$/.test(k)).slice(0,60):[];
 return {required:keys(schema?.required),properties:keys(Object.keys(schema?.properties??{}))};
}
function safeCollectionShape(result){
 const d=result?.structuredContent?.data;
 const fields=portfolioFieldNames(result);
 const keys=v=>Object.keys(v&&typeof v==='object'&&!Array.isArray(v)?v:{}).filter(k=>/^[a-z][a-z_]{0,49}$/.test(k)).slice(0,60).sort();
 const collections=[];
 if(Array.isArray(d))collections.push({name:'data',count:d.length,firstFields:keys(d[0])});
 if(d&&typeof d==='object'&&!Array.isArray(d))for(const [name,rows] of Object.entries(d))if(/^[a-z][a-z_]{0,49}$/.test(name)&&Array.isArray(rows))collections.push({name,count:rows.length,firstFields:keys(rows[0])});
 return {fields,collections,shape:accountShape(result)};
}

// Contract-only diagnostics for empty history: do not invent fill schemas.
// Only recognized schema enum tokens and scalar counts, currency and dates
// leave the server. No broker guide text or arbitrary private values.
function contractFields(schema){
 const out={};
 for(const [key,p] of Object.entries(schema?.properties??{})){
  if(!/^[a-z][a-z_]{0,49}$/.test(key))continue;
  const type=['string','number','integer','array','object','boolean'].includes(p?.type)?p.type:'other';
  const enumValues=Array.isArray(p?.enum)?p.enum.filter(v=>typeof v==='string'&&/^[a-z][a-z_ -]{0,39}$/i.test(v)).slice(0,25):[];
  out[key]={type,...(enumValues.length?{enum:enumValues}:{})};
 }
 return out;
}
function resultContract(name,result,accountNumber){
 const d=result?.structuredContent?.data;
 const moneyShape=v=>v===null?'null':Array.isArray(v)?'array':typeof v==='object'?{type:'object',keys:Object.keys(v).filter(k=>/^[a-z][a-z_]{0,49}$/.test(k)).slice(0,30)}:typeof v;
 const cursor=d?.next_cursor;
 if(name==='get_pnl_trade_history')return {accountMatches:d?.account_number===accountNumber,cursorState:cursor===null||cursor===''?'END':typeof cursor==='string'?'MORE':'UNKNOWN',span:typeof d?.span==='string'&&/^[a-z0-9_ -]{1,30}$/i.test(d.span)?d.span:'UNKNOWN'};
 if(name==='get_realized_pnl'){
  const pts=Array.isArray(d?.data_points)?d.data_points:[];
  return {accountMatches:d?.account_number===accountNumber,displayCurrency:typeof d?.display_currency==='string'&&/^[A-Z]{3}$/i.test(d.display_currency)?d.display_currency.toUpperCase():null,windowShape:moneyShape(d?.window),totalReturnsShape:moneyShape(d?.total_returns),pointCount:pts.length,firstStart:typeof pts[0]?.start_time==='string'&&/^\d{4}-\d{2}-\d{2}/.test(pts[0].start_time)?pts[0].start_time.slice(0,40):null,lastEnd:typeof pts.at(-1)?.end_time==='string'&&/^\d{4}-\d{2}-\d{2}/.test(pts.at(-1).end_time)?pts.at(-1).end_time.slice(0,40):null,firstGainShape:moneyShape(pts[0]?.realized_gain),tradeCountShape:moneyShape(pts[0]?.number_of_trades)};
 }
 return {accountScopedRequest:true,accountMatches:d?.account_number===undefined||d.account_number===accountNumber,completeCollection:!!d&&(d.next_cursor==null||d.next_cursor==='')&&(d.next==null||d.next==='')&&d.has_more!==true};
}

async function brokerDiagnostics(client,tools,selected,onOrderRead,onObservedFills,onPrivateOrderRead){
 const output={mode:'READ_ONLY_SCHEMA_VALIDATION',reads:{},orderSchemas:{},executionEnabled:false};
 for(const name of ['review_equity_order','place_equity_order','cancel_equity_order']){
  const found=tools.filter(t=>t.name===name);output.orderSchemas[name]={available:found.length===1,...safeSchemaKeys(found.length===1?found[0].inputSchema:null),fields:contractFields(found.length===1?found[0].inputSchema:null)};
 }
 for(const name of BROKER_READS){
  const found=tools.filter(t=>t.name===name),schema=found.length===1?found[0].inputSchema:null;
  const summary={...safeSchemaKeys(schema),available:found.length===1,inputFields:contractFields(schema)};
  if(!readSchema(schema)){output.reads[name]={...summary,status:'SCHEMA_REVIEW_REQUIRED'};continue}
  try{const result=await client.callTool({name,arguments:{account_number:selected.account_number}},undefined,{timeout:15000});
   if(!result||result.isError||(!result.structuredContent&&!result.content?.length))throw Error('Read failed');
   const pnl=name==='get_realized_pnl'?normalizeLiveRealized(result,selected.account_number):null;
   if(name==='get_equity_positions'){output.positionSnapshot=normalizeBrokerPositions(result,selected.account_number);output.positionDiagnostic=positionTypeDiagnostic(result,selected.account_number)}
   if(name==='get_equity_orders'){output.orderAudit=auditBrokerOrders(result,selected.account_number);output.observedFills=observeBrokerFills({result,accountNumber:selected.account_number});if(output.observedFills.status==='BROKER_FILLS_OBSERVED'&&typeof onObservedFills==='function'){try{await onObservedFills(output.observedFills);output.observedFills.persisted=true}catch{output.observedFills.persisted=false}}}
   if(name==='get_equity_orders'&&typeof onOrderRead==='function'){try{output.orderReconciliation=await onOrderRead({accountNumber:selected.account_number,result,now:Date.now()})}catch{output.orderReconciliation={status:'BLOCKED',matched:0,unresolved:null}}}
   if(name==='get_equity_orders'&&typeof onPrivateOrderRead==='function')onPrivateOrderRead(result);
   output.reads[name]={...summary,status:pnl||(name==='get_equity_positions'&&output.positionSnapshot?.status==='READ_ONLY_NORMALIZED')?'VERIFIED_READ_ONLY':'RECEIVED_UNVERIFIED',...safeCollectionShape(result),contract:resultContract(name,result,selected.account_number),...(pnl?{pnlSnapshot:pnl}:{})};
  }catch{output.reads[name]={...summary,status:'FAILED'}}
 }
 return output;
}

function schemaSummary(schema){
 const required=Array.isArray(schema?.required)?schema.required:[];
 const properties=schema?.properties&&typeof schema.properties==='object'?Object.entries(schema.properties):[];
 return {required:required.filter(k=>fields.has(k)),otherRequiredCount:required.filter(k=>!fields.has(k)).length,properties:properties.filter(([k])=>fields.has(k)).map(([name,p])=>({name,type:['string','number','integer','array','object','boolean','null'].includes(p?.type)?p.type:'other'})),otherPropertyCount:properties.filter(([k])=>!fields.has(k)).length};
}


export function createLiveDiscovery({client=null,enabled=false,previewTest=false,onOrderRead=null,onObservedFills=null}={}){
 let busy=false,inFlight=null,previewReport=null,previewAccount=null,privateContext=null;
 const refreshHealth={startedAt:timestamp(),attempts:0,verifiedSnapshots:0,failedSnapshots:0,consecutiveFailures:0,lastSuccessAt:null,lastFailureAt:null,lastFailureClass:null};
 let state={mode:'READ_ONLY_DISCOVERY',status:enabled?(client?'READY':'OFFLINE'):'INACTIVE',executionEnabled:false,accountVerified:false,checkedAt:null,tools:[],accountRead:'NOT_ATTEMPTED'};
 function get(){return structuredClone({...state,refreshHealth})}
 // Legacy callers may observe CHECKING; callers needing a completed snapshot
 // join the in-flight read rather than starting duplicate broker requests.
 function discover({waitForExisting=false}={}){
  if(!enabled||!client)return Promise.resolve(get());
  if(inFlight)return waitForExisting?inFlight:Promise.resolve(get());
  inFlight=runDiscovery().finally(()=>{inFlight=null});
  return inFlight;
 }
 async function refreshForSnapshot(){
  if(inFlight)return inFlight;
  const now=Date.now(),fresh=t=>Number.isFinite(Date.parse(t))&&Date.parse(t)<=now&&now-Date.parse(t)<=5000;
  if(privateContext&&state.accountVerified&&state.portfolioRead==='VERIFIED_READ_ONLY'&&fresh(state.portfolioSnapshot?.checkedAt)&&fresh(state.brokerDiagnostics?.reads?.get_realized_pnl?.pnlSnapshot?.checkedAt))return get();
  return discover({waitForExisting:true});
 }
 async function runDiscovery(){
  busy=true;privateContext=null;refreshHealth.attempts++;
  state={...state,status:'CHECKING',accountRead:'NOT_ATTEMPTED',tools:[],checkedAt:null,accountShape:null,brokerAccountTypes:null,accountVerified:false,accountSelection:'NOT_ATTEMPTED',portfolioRead:'NOT_ATTEMPTED',portfolioShape:null,portfolioFields:null,portfolioSnapshot:null,brokerDiagnostics:null,preflight:null,previewReport:null};
  try{discovery:{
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
    break discovery;
   }
   // Read only, without retaining the raw account response or identifiers.
   const result=await client.callTool({name:'get_accounts',arguments:{}},undefined,{timeout:15000});
   if(!result||result.isError||(!result.structuredContent&&!result.content?.length))throw Error('Account read failed');
   state={...state,status:'ACCOUNT_RESPONSE_RECEIVED',accountRead:'RECEIVED_UNVERIFIED',tools:known,accountShape:accountShape(result),brokerAccountTypes:brokerAccountTypes(result),checkedAt:timestamp()};
   const selected=selectAgentic(result);
   state={...state,accountSelection:selected.status};
   if(!selected.account)break discovery;
   state={...state,accountVerified:true,status:'AGENTIC_ACCOUNT_IDENTIFIED',accountRead:'VERIFIED_AGENTIC_FLAG'};
   const matches=tools.filter(t=>t.name==='get_portfolio');
   if(matches.length!==1||!allowsPortfolio(matches[0].inputSchema)){state={...state,portfolioRead:'SCHEMA_REVIEW_REQUIRED'};break discovery}
   let portfolioResponse,portfolioCheckedAt;
   try{
    const portfolio=await client.callTool({name:'get_portfolio',arguments:{account_number:selected.account.account_number}},undefined,{timeout:15000});
    if(!portfolio||portfolio.isError||(!portfolio.structuredContent&&!portfolio.content?.length))throw Error('Portfolio read failed');
    portfolioResponse=portfolio;portfolioCheckedAt=Date.now();
    const snapshot=normalizePortfolio(portfolio);
    state={...state,portfolioRead:snapshot?'VERIFIED_READ_ONLY':'RECEIVED_UNVERIFIED',portfolioSnapshot:snapshot,portfolioShape:accountShape(portfolio),portfolioFields:portfolioFieldNames(portfolio),checkedAt:timestamp()};
   }catch{state={...state,portfolioRead:'FAILED',checkedAt:timestamp()}}
   let orderResult=null;const diagnostics=await brokerDiagnostics(client,tools,selected.account,onOrderRead,onObservedFills,result=>{orderResult=result});
   state={...state,brokerDiagnostics:diagnostics,preflight:brokerPreflight({account:selected.account,portfolio:portfolioResponse,tools,diagnostics,checkedAt:portfolioCheckedAt})};
   if(previewAccount!==selected.account.account_number){previewReport=null;previewAccount=selected.account.account_number}
   if(previewTest&&state.portfolioRead==='VERIFIED_READ_ONLY'&&(!previewReport||Date.now()-Date.parse(previewReport.checkedAt)> (typeof previewReport.customerApprovalRequired==='boolean'?240000:45000))){previewReport={...await previewOnly(client,tools,selected.account),checkedAt:timestamp()};}
   state={...state,previewReport};
   if(state.portfolioRead==='VERIFIED_READ_ONLY'&&orderResult)privateContext={account:selected.account,tools,orderResult,checkedAt:portfolioCheckedAt};
  }
  }catch{
   state={...state,status:'DISCOVERY_FAILED',accountRead:'FAILED',checkedAt:timestamp()};
  }finally{
   busy=false;
   if(state.accountVerified===true&&state.portfolioRead==='VERIFIED_READ_ONLY'){
    refreshHealth.verifiedSnapshots++;refreshHealth.consecutiveFailures=0;refreshHealth.lastSuccessAt=timestamp();
   }else{
    refreshHealth.failedSnapshots++;refreshHealth.consecutiveFailures++;refreshHealth.lastFailureAt=timestamp();
    refreshHealth.lastFailureClass=state.portfolioRead==='FAILED'?'PORTFOLIO_FAILED':state.status==='DISCOVERY_FAILED'?'DISCOVERY_FAILED':'UNVERIFIED_ACCOUNT_OR_PORTFOLIO';
   }
  }
  return get();
 }
 return {get,discover,refreshForSnapshot,executionContext:()=>busy?null:privateContext};
}



