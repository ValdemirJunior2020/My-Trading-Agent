// Durable local safety state for the live account. No broker mutation calls.
import {readFile,open,rename,mkdir,stat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {verifiedClosure,brokerCandidates,placementShape,normalizeAcknowledgment,normalizeBrokerOrder,orderMicros,brokerRejection} from './live-order-contract.mjs';
import {createHash} from 'node:crypto';
import {validLivePeak} from './live-profit-policy.mjs';
import {zipStore} from './analysis-export.mjs';
const num=x=>typeof x==='number'&&Number.isFinite(x);
const cents=x=>Math.floor((x+1e-9)*100)/100;
export function calculateLiveVault({initialBase,base,realized,cash,buyingPower,equity,verified}={}){
 if(verified!==true||![initialBase,base,realized,cash,buyingPower,equity].every(num)||initialBase<=0||base<initialBase)return {status:'UNVERIFIED',target:null,reserved:null,shortfall:null,spendable:null,base:null};
 const target=Math.max(0,cents(realized-(base-initialBase))),reserved=Math.min(target,Math.max(0,cents(cash)));
 const spendable=Math.max(0,cents(Math.min(cash-target,buyingPower,equity,base)));
 return {status:'CALCULATED',target,reserved,shortfall:Math.max(0,Math.round((target-reserved)*100)/100),spendable,base,nextMilestone:base+100};
}
const defaultState=()=>({version:1,emergencyStopped:false,orders:[],events:[]});
const pending=new Set(['RESERVED','SUBMITTED','UNKNOWN','PARTIAL']);
const states=new Set([...pending,'FILLED','CANCELLED','REJECTED']);
const accountKeyFor=a=>createHash('sha256').update(a).digest('hex').slice(0,32);
const validId=s=>typeof s==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(s);
const positiveDecimal=v=>typeof v==='string'&&/^\d{1,10}(?:\.\d{1,6})?$/.test(v)&&Number(v)>0;
const validTicker=s=>typeof s==='string'&&/^[A-Z][A-Z0-9.]{0,11}$/.test(s);
function validExecutionJournal(o){
 if(o.executions===undefined)return pending.has(o.status)&&o.cumulativeQuantity===undefined;
 if(!Array.isArray(o.executions)||!validId(o.brokerOrderId))return false;
 const ids=new Set(),expected=orderMicros(o.orderType==='market'&&o.side==='BUY'&&o.dollarAmount!==undefined?o.brokerQuantity:o.quantity),limit=orderMicros(o.limitPrice),cumulative=orderMicros(o.cumulativeQuantity),fees=orderMicros(o.fees);let q=0n,f=0n;
 if(expected===null||o.orderType!=='market'&&limit===null||cumulative===null||fees===null||cumulative>expected||o.reportedOrderFees!==undefined&&(orderMicros(o.reportedOrderFees)===null||orderMicros(o.reportedOrderFees)<fees))return false;
 for(const x of o.executions){const qty=orderMicros(x?.quantity),price=orderMicros(x?.price),fee=orderMicros(x?.fees);if(!validId(x?.id)||ids.has(x.id)||qty===null||qty<=0n||price===null||price<=0n||fee===null||!Number.isFinite(Date.parse(x.timestamp))||o.orderType!=='market'&&(o.side==='BUY'&&price>limit||o.side==='SELL'&&price<limit))return false;ids.add(x.id);q+=qty;f+=fee}
 return q===cumulative&&f===fees&&(o.status!=='FILLED'||q===expected)&&(o.status!=='REJECTED'||q===0n)&&(o.status!=='CANCELLED'||q<expected);
}
function validMarketIntent(o){
 if(o.source==='MANUAL_BROKER_ORDER')return !pending.has(o.status)&&validId(o.brokerOrderId)&&positiveDecimal(o.quantity)&&o.marketHours===undefined&&o.maxDebitCents===undefined&&(o.orderType===undefined?positiveDecimal(o.limitPrice)&&o.dollarAmount===undefined:o.orderType==='market'&&o.limitPrice===undefined&&(o.dollarAmount===undefined||o.side==='BUY'&&positiveDecimal(o.dollarAmount)));
 if(o.source!==undefined)return false;
 if(o.orderType===undefined)return o.dollarAmount===undefined&&o.maxDebitCents===undefined;
 if(o.orderType!=='market'||o.marketHours!==undefined||!positiveDecimal(o.quantity)||!positiveDecimal(o.limitPrice)||Number.isInteger(Number(o.quantity)))return false;
 return o.side==='BUY'?positiveDecimal(o.dollarAmount)&&/^\d+\.\d{2}$/.test(o.dollarAmount)&&Number.isSafeInteger(o.maxDebitCents)&&o.maxDebitCents<=30000&&Number(o.dollarAmount)*100<=o.maxDebitCents+1e-7:o.side==='SELL'&&o.dollarAmount===undefined&&o.maxDebitCents===undefined;
}
function validState(s){
 if(s?.brokerClosure!==undefined&&(s.brokerClosure?.source!=='BROKER_CLOSURE'||!validId(s.brokerClosure.brokerOrderId)||s.brokerClosure.side!=='SELL'||s.brokerClosure.status!=='FILLED'||!Array.isArray(s.brokerClosure.executions)))return false;
 if(s?.version!==1||typeof s.emergencyStopped!=='boolean'||!Array.isArray(s.orders)||!Array.isArray(s.events))return false;
 const keys=new Set(),refs=new Set(),brokerIds=new Set();
 for(const o of s.orders){if(!validId(o.key)||keys.has(o.key)||!validId(o.accountKey)||!validTicker(o.ticker)||!['BUY','SELL'].includes(o.side)||!states.has(o.status)||!validId(o.localId)||refs.has(o.localId)||o.brokerOrderId!==undefined&&(!validId(o.brokerOrderId)||brokerIds.has(o.brokerOrderId))||!(o.source==='MANUAL_BROKER_ORDER'&&o.orderType==='market'&&positiveDecimal(o.quantity)&&o.limitPrice===undefined||(o.quantity===undefined&&o.limitPrice===undefined)||(positiveDecimal(o.quantity)&&positiveDecimal(o.limitPrice)))||o.stopPrice!==undefined&&(o.side!=='BUY'||!positiveDecimal(o.stopPrice)||Number(o.stopPrice)>=Number(o.limitPrice))||o.exitReason!==undefined&&(o.side!=='SELL'||!['STOP_LOSS','PROFIT_TAKING'].includes(o.exitReason))||(o.marketHours!==undefined&&(!['extended_hours','all_day_hours'].includes(o.marketHours)||!Number.isInteger(Number(o.quantity))))||!validMarketIntent(o)||!validExecutionJournal(o))return false;keys.add(o.key);refs.add(o.localId);if(o.brokerOrderId)brokerIds.add(o.brokerOrderId)}
 return true;
}
// Reservation is a local testable infrastructure primitive only. An order
// adapter must reserve *before* a broker call and reconcile UNKNOWN/PARTIAL
// against broker orders/fills before permitting a replacement. Never auto-retry.
export async function createLiveSafety(dir){
 await mkdir(dir,{recursive:true});
 const path=new URL('live-safety.json',dir),tmp=new URL('live-safety.tmp',dir);
 let state=defaultState(),storageHealthy=true;
 try{const read=JSON.parse(await readFile(path,'utf8'));if(!validState(read))throw Error('Invalid safety journal');state=read}catch(e){if(e.code!=='ENOENT'){storageHealthy=false;state.emergencyStopped=true}}
 // A leftover temp file may contain a reservation not yet committed. Never discard it automatically.
 try{await stat(tmp);storageHealthy=false;state.emergencyStopped=true}catch(e){if(e.code!=='ENOENT'){storageHealthy=false;state.emergencyStopped=true}}
 let stopRequested=state.emergencyStopped,queue=Promise.resolve();
 async function save(next){
  if(!storageHealthy||!validState(next))throw Error('Live safety storage unavailable');
  if(stopRequested)next.emergencyStopped=true;let handle;
  try{handle=await open(tmp,'wx',0o600);await handle.writeFile(JSON.stringify(next,null,2),'utf8');await handle.sync();await handle.close();handle=null;await rename(tmp,path);
   // POSIX directory flush persists the rename; Windows does not support portable directory fsync.
   if(process.platform!=='win32'){const folder=await open(dir,'r');try{await folder.sync()}finally{await folder.close()}}
   state=next;
  }catch{storageHealthy=false;stopRequested=true;state.emergencyStopped=true;throw Error('Live safety storage unavailable')}finally{if(handle)await handle.close().catch(()=>{})}
 }
 function job(f){const p=queue.then(f);queue=p.catch(()=>{});return p}
 function event(next,type,details={}){next.events.push({at:new Date().toISOString(),type,...details});next.events=next.events.slice(-1000)}
 function get(){return {executionEnabled:false,storageHealthy,emergencyStopped:stopRequested||state.emergencyStopped,pendingIntents:state.orders.filter(o=>pending.has(o.status)).length,recordedIntents:state.orders.length,events:structuredClone(state.events)}}
 async function stop(){stopRequested=true;state.emergencyStopped=true;return job(async()=>{if(!storageHealthy)return get();const next=structuredClone(state);next.emergencyStopped=true;event(next,'EMERGENCY_STOP');await save(next);return get()})}
 function reserve({accountKey,ticker,side,signalKey,quantity,limitPrice,stopPrice,exitReason,marketHours,orderType,dollarAmount,maxDebitCents}={}){
  return job(async()=>{
   if(!storageHealthy||stopRequested||state.emergencyStopped)throw Error('Live safety latched');
   if(!validId(accountKey)||!validId(signalKey)||!validTicker(ticker)||!['BUY','SELL'].includes(side))throw Error('Invalid intent');
   if(marketHours!==undefined&&(!['extended_hours','all_day_hours'].includes(marketHours)||!Number.isInteger(Number(quantity))))throw Error('Invalid nonregular intent');
   if(stopPrice!==undefined&&(side!=='BUY'||!positiveDecimal(stopPrice)||Number(stopPrice)>=Number(limitPrice)))throw Error('Invalid entry stop');
   if(exitReason!==undefined&&(side!=='SELL'||exitReason!=='PROFIT_TAKING'))throw Error('Invalid exit reason');
   if((quantity!==undefined||limitPrice!==undefined)&&(!positiveDecimal(quantity)||!positiveDecimal(limitPrice)))throw Error('Invalid order economics');
   if(!validMarketIntent({side,quantity,limitPrice,marketHours,orderType,dollarAmount,maxDebitCents}))throw Error('Invalid market intent');
   const key=accountKey+':'+ticker+':'+side+':'+signalKey;
   if(!validId(key))throw Error('Invalid intent key');
   if(state.orders.some(o=>o.key===key))throw Error('Duplicate signal');
   if(state.orders.some(o=>o.accountKey===accountKey&&pending.has(o.status)))throw Error('Unresolved order');
   const next=structuredClone(state),intent={key,accountKey,ticker,side,status:'RESERVED',createdAt:new Date().toISOString(),localId:randomUUID(),...(quantity!==undefined?{quantity,limitPrice}:{}),...(stopPrice?{stopPrice}:{}),...(exitReason?{exitReason}:{}),...(marketHours?{marketHours}:{}),...(orderType?{orderType,...(dollarAmount?{dollarAmount,maxDebitCents}:{})}:{})};
   next.orders.push(intent);event(next,'INTENT_RESERVED',{ticker,side,...(orderType?{orderType}:{}),...(exitReason?{exitReason}:{})});await save(next);return structuredClone(intent);
  })
 }
 // Terminal transitions require a verified broker adapter; the public HTTP
 // server never exposes this method. Unknown state remains unresolved.
 function reconcile(key,status,placementTimeout=false){
  return job(async()=>{
   if(!storageHealthy||!['UNKNOWN','SUBMITTED','PARTIAL'].includes(status))throw Error('Invalid reconciliation');
   const next=structuredClone(state),o=next.orders.find(o=>o.key===key);
   if(!o||!pending.has(o.status))throw Error('Unknown or terminal intent');
   if(placementTimeout)event(next,'PLACEMENT_SHAPE',placementShape(null,o));
   if(o.status==='PARTIAL'&&status==='SUBMITTED')throw Error('Cannot erase partial fill');o.status=status;event(next,'INTENT_RECONCILED',{ticker:o.ticker,side:o.side,status});await save(next);return get();
  })
 }
 // Never expose private broker identifiers in the status API or export.
 function acknowledge(key,result,accountNumber){return job(async()=>{
  if(!storageHealthy||typeof accountNumber!=='string')throw Error('Live safety unavailable');const next=structuredClone(state),o=next.orders.find(x=>x.key===key);
  if(!o||!pending.has(o.status)||o.accountKey!==accountKeyFor(accountNumber))throw Error('Unmatched acknowledgment');
  event(next,'PLACEMENT_SHAPE',placementShape(result,o));
  const ack=normalizeAcknowledgment(result,o,accountNumber);
  if(!ack||next.brokerClosure?.brokerOrderId===ack.brokerOrderId||o.brokerOrderId&&o.brokerOrderId!==ack.brokerOrderId||next.orders.some(x=>x!==o&&x.brokerOrderId===ack.brokerOrderId)){o.status='UNKNOWN';event(next,'ACK_UNVERIFIED',{ticker:o.ticker,side:o.side,reason:'Broker acknowledgment unverified'});await save(next);return false}
  const rejected=result?.structuredContent?.data?.order;
  if(['rejected','failed'].includes(rejected?.state))o.rejectionReason=brokerRejection(rejected,accountNumber)??'Broker rejected; reason not returned';
  o.brokerOrderId=ack.brokerOrderId;if(o.status!=='PARTIAL')o.status='SUBMITTED';event(next,'ACK_RECORDED',{ticker:o.ticker,side:o.side});await save(next);return true;
 })}
 function reconcileBrokerRead({accountNumber,result,now=Date.now()}={}){return job(async()=>{
  if(!storageHealthy||typeof accountNumber!=='string'||!accountNumber.trim())return {status:'BLOCKED',matched:0,unresolved:0};
  const next=structuredClone(state),scope=next.orders.filter(o=>o.accountKey===accountKeyFor(accountNumber)&&pending.has(o.status));let matched=0,unresolved=0,changed=false;
  let ambiguous=0;
  for(const o of scope){
   const claimed=new Set([...next.orders.filter(x=>x!==o).map(x=>x.brokerOrderId),next.brokerClosure?.brokerOrderId].filter(Boolean));
   if(brokerCandidates(result,o,accountNumber,now,claimed).length>1){
    ambiguous++;
    if(!o.ambiguous){o.ambiguous=true;event(next,'AMBIGUOUS_BROKER_ORDER',{ticker:o.ticker,side:o.side});changed=true}
   }
   const observed=normalizeBrokerOrder(result,o,accountNumber,now,claimed);
   const old=o.executions??[],oldFill=orderMicros(o.cumulativeQuantity??'0'),newFill=orderMicros(observed?.cumulativeQuantity);
   const retained=observed&&old.every(x=>observed.executions.some(y=>x.id===y.id&&orderMicros(x.price)===orderMicros(y.price)&&orderMicros(x.quantity)===orderMicros(y.quantity)&&orderMicros(x.fees)===orderMicros(y.fees)&&x.timestamp===y.timestamp));
   if(!observed||!retained||oldFill===null||newFill===null||newFill<oldFill||next.orders.some(x=>x!==o&&x.brokerOrderId===observed.brokerOrderId)){unresolved++;continue}
   if(observed.status==='REJECTED'&&observed.rejectionReason==='Broker rejected; reason not returned'&&o.rejectionReason)observed.rejectionReason=o.rejectionReason;
   Object.assign(o,observed);
   if(o.orderType==='market'&&o.side==='BUY'){
    const gross=o.executions.reduce((sum,x)=>sum+orderMicros(x.quantity)*orderMicros(x.price),0n);
    const debit=(gross+9999999999n)/10000000000n+(orderMicros(o.reportedOrderFees??o.fees)+9999n)/10000n;
    if(debit>BigInt(o.maxDebitCents)){next.emergencyStopped=true;stopRequested=true;event(next,'MARKET_BUDGET_BREACH',{ticker:o.ticker,side:o.side});}
   }
   delete o.ambiguous;delete o.refId;
   // Only a newly reconciled terminal BUY may initialize its peak. Never
   // infer a missing legacy/corrupt peak from a later market quote.
   if(o.side==='BUY'&&!pending.has(o.status)&&newFill>0n){o.peakProfitCents=0;o.peakObservedAt=new Date(Math.max(...o.executions.map(x=>Date.parse(x.timestamp)))).toISOString()}event(next,'BROKER_ORDER_RECONCILED',{ticker:o.ticker,side:o.side,status:o.status,...(o.exitReason?{exitReason:o.exitReason}:{}),...(o.rejectionReason?{reason:o.rejectionReason}:{})});matched++;changed=true;if(pending.has(o.status))unresolved++;
  }
  if(changed)await save(next);
  return {status:unresolved?'UNRESOLVED':scope.length?'RECONCILED':'NO_LOCAL_PENDING_ORDERS',matched,unresolved,...(ambiguous?{ambiguous}:{})};
 })}
 function recordProfitPeaks({accountNumber,observations,now=Date.now()}){return job(async()=>{
  if(!storageHealthy||stopRequested||typeof accountNumber!=='string')return false;
  const next=structuredClone(state);let changed=false;
  for(const x of observations){
   const o=next.orders.find(o=>o.key===x.key&&o.accountKey===accountKeyFor(accountNumber)&&o.ticker===x.ticker&&o.side==='BUY'&&!pending.has(o.status));
   if(!o||!validLivePeak(o)||!Number.isSafeInteger(x.cents)||!Number.isFinite(x.quoteTime)||x.quoteTime<Date.parse(o.peakObservedAt)||x.quoteTime>now||now-x.quoteTime>90000)continue;
   if(x.cents<=o.peakProfitCents)continue;
   o.peakProfitCents=x.cents;o.peakObservedAt=new Date(x.quoteTime).toISOString();changed=true;
  }
  if(changed)await save(next);
  return true;
 })}
 function recordReviewRejection({ticker,reason}){return job(async()=>{
  if(!storageHealthy||!validTicker(ticker)||typeof reason!=='string')return;
  const next=structuredClone(state);event(next,'BROKER_REVIEW_REJECTED',{ticker,reason});await save(next);
 })}
 // A cancel request is journaled first and never blindly repeated after a
 // restart. Only broker-confirmed pending orders belonging to Lion are eligible.
 function reserveCancellation(accountNumber,result,now=Date.now(),stopped=false){return job(async()=>{
  if(!storageHealthy||typeof accountNumber!=='string')return null;
  const next=structuredClone(state),o=next.orders.find(x=>x.accountKey===accountKeyFor(accountNumber)&&pending.has(x.status)&&!x.cancelRequestedAt&&x.brokerOrderId&&(stopped||now-Date.parse(x.createdAt)>=120000));
  if(!o)return null;
  const observed=normalizeBrokerOrder(result,o,accountNumber,now);
  if(!observed||!pending.has(observed.status))return null;
  o.cancelRequestedAt=new Date(now).toISOString();event(next,'CANCEL_REQUEST_RESERVED',{ticker:o.ticker,side:o.side});await save(next);
  return {orderId:o.brokerOrderId};
 })}
 // Private execution history, scoped and verified against the latest complete
 // broker list. Never expose IDs or this method through HTTP.
 function historyIssue(accountNumber,result){
  const rows=result?.structuredContent?.data?.orders;
  if(!Array.isArray(rows)||typeof accountNumber!=='string')return 'Broker order history does not match the durable Lion order journal';
  const claimed=new Set([...state.orders.map(o=>o.brokerOrderId),state.brokerClosure?.brokerOrderId].filter(Boolean));
  const untracked=rows.filter(o=>!claimed.has(o.id)&&o.agent_initiated===false&&o.placed_agent==='user');
  return untracked.length?'Untracked manual orders in verified Agentic account ('+untracked.length+'). Stop Lion and run node adopt-manual-orders.mjs --dry-run; inspect before applying.':'Broker order history does not match the durable Lion order journal';
 }
 function accountHistory(accountNumber,result,now=Date.now()){
  if(!storageHealthy||typeof accountNumber!=='string'||!accountNumber)return null;
  const d=result?.structuredContent?.data,rows=d?.orders;
  if(result?.isError||!Array.isArray(rows)||d.account_number!==undefined&&d.account_number!==accountNumber||d.next_cursor!=null&&d.next_cursor!==''||d.next!=null&&d.next!==''||d.has_more===true)return null;
  const all=state.orders.filter(o=>o.accountKey===accountKeyFor(accountNumber));
  if(all.length!==state.orders.length||all.some(o=>pending.has(o.status))||rows.length!==all.length+(state.brokerClosure?1:0))return null;
  for(const o of all){const obs=normalizeBrokerOrder(result,o,accountNumber,now);if(!obs||obs.status!==o.status||obs.brokerQuantity!==o.brokerQuantity||orderMicros(obs.reportedOrderFees)!==orderMicros(o.reportedOrderFees)||obs.executions.length!==(o.executions??[]).length||obs.executions.some(x=>!(o.executions??[]).some(y=>x.id===y.id&&orderMicros(x.quantity)===orderMicros(y.quantity)&&orderMicros(x.price)===orderMicros(y.price)&&orderMicros(x.fees)===orderMicros(y.fees)&&x.timestamp===y.timestamp)))return null}
  if(state.brokerClosure){
   const closure=verifiedClosure(result,all[0],accountNumber,now,state.brokerClosure.brokerOrderId);
   if(!closure||JSON.stringify(closure)!==JSON.stringify(state.brokerClosure)||all.some(o=>o.brokerOrderId===closure.brokerOrderId))return null;
   all.push(closure);
  }
  return structuredClone(all);
 }
 return {get,stop,reserve,reconcile,acknowledge,reconcileBrokerRead,accountHistory,historyIssue,reserveCancellation,recordReviewRejection,recordProfitPeaks};
}
export function liveAnalysisArchive({discovery,reentry,safety,vault}){
 const exportedAt=new Date().toISOString();
 // Deliberately select only internal sanitized reports, not raw MCP payloads,
 // tokens, account identifiers, paper files, or the private order journal.
 const executionEnabled=discovery.executionEnabled===true;
 const readOnly={liveAutoRequested:discovery.liveAutoRequested===true,clockStatus:discovery.clockStatus??null,allowFractionalMarket:discovery.allowFractionalMarket===true,nonRegularEnabled:discovery.nonRegularEnabled===true,priceMemory30d:discovery.priceMemory30d??null,status:discovery.status,accountVerified:discovery.accountVerified,accountSelection:discovery.accountSelection,portfolioRead:discovery.portfolioRead,portfolioSnapshot:discovery.portfolioSnapshot??null,brokerDiagnostics:discovery.brokerDiagnostics??null,previewReport:discovery.previewReport??null,refreshHealth:discovery.refreshHealth??null,preflight:discovery.preflight??null,coordinator:discovery.coordinator??null,auto:discovery.auto??null,readiness:discovery.readiness??null,supervised:discovery.supervised??null,display:discovery.display??null,approval:discovery.approval??null,executionEnabled,executionScope:"SYSTEM_READINESS_NOT_ORDER_AUTHORIZATION"};
 const files={'live-account.json':readOnly,'live-reentry.json':reentry,'live-safety-report.json':{...safety,executionScope:'JOURNAL_ONLY_NO_ORDER_SUBMISSION',systemExecutionEnabled:executionEnabled},'live-vault.json':{...vault,executionEnabled,executionScope:'SYSTEM_READINESS_NOT_ORDER_AUTHORIZATION'}};
 return zipStore([['manifest.json',Buffer.from(JSON.stringify({exportedAt,mode:discovery.auto?'LIVE AUTO REQUESTED':'LIVE READ ONLY',executionEnabled,executionScope:'SYSTEM_READINESS_NOT_ORDER_AUTHORIZATION',note:'Read-only export. Nested broker diagnostics, preview and legacy settlement preflight do not authorize orders. The safety journal never submits orders. Live mode still requires current per-order review and reconciliation.',files:Object.keys(files)},null,2))],...Object.entries(files).map(([name,value])=>[name,Buffer.from(JSON.stringify(value,null,2))])]);
}




