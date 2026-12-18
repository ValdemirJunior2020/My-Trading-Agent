// Durable local safety state for the live account. No broker mutation calls.
import {readFile,open,rename,mkdir,stat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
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
const validId=s=>typeof s==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(s);
const positiveDecimal=v=>typeof v==='string'&&/^\d{1,10}(?:\.\d{1,6})?$/.test(v)&&Number(v)>0;
const validTicker=s=>typeof s==='string'&&/^[A-Z][A-Z0-9.]{0,11}$/.test(s);
function validState(s){
 return s?.version===1&&typeof s.emergencyStopped==='boolean'&&Array.isArray(s.orders)&&Array.isArray(s.events)&&s.orders.every(o=>validId(o.key)&&validId(o.accountKey)&&validTicker(o.ticker)&&['BUY','SELL'].includes(o.side)&&states.has(o.status)&&((o.quantity===undefined&&o.limitPrice===undefined)||(positiveDecimal(o.quantity)&&positiveDecimal(o.limitPrice))))&&new Set(s.orders.map(o=>o.key)).size===s.orders.length;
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
  if(!storageHealthy)throw Error('Live safety storage unavailable');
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
 function reserve({accountKey,ticker,side,signalKey,quantity,limitPrice}={}){
  return job(async()=>{
   if(!storageHealthy||stopRequested||state.emergencyStopped)throw Error('Live safety latched');
   if(!validId(accountKey)||!validId(signalKey)||!validTicker(ticker)||!['BUY','SELL'].includes(side))throw Error('Invalid intent');
   if((quantity!==undefined||limitPrice!==undefined)&&(!positiveDecimal(quantity)||!positiveDecimal(limitPrice)))throw Error('Invalid order economics');
   const key=accountKey+':'+ticker+':'+side+':'+signalKey;
   if(!validId(key))throw Error('Invalid intent key');
   if(state.orders.some(o=>o.key===key))throw Error('Duplicate signal');
   if(state.orders.some(o=>o.accountKey===accountKey&&pending.has(o.status)))throw Error('Unresolved order');
   const next=structuredClone(state),intent={key,accountKey,ticker,side,status:'RESERVED',createdAt:new Date().toISOString(),localId:randomUUID(),...(quantity!==undefined?{quantity,limitPrice}:{})};
   next.orders.push(intent);event(next,'INTENT_RESERVED',{ticker,side});await save(next);return structuredClone(intent);
  })
 }
 // Terminal transitions require a verified broker adapter; the public HTTP
 // server never exposes this method. Unknown state remains unresolved.
 function reconcile(key,status){
  return job(async()=>{
   if(!storageHealthy||!states.has(status)||status==='RESERVED')throw Error('Invalid reconciliation');
   const next=structuredClone(state),o=next.orders.find(o=>o.key===key);
   if(!o||!pending.has(o.status))throw Error('Unknown or terminal intent');
   o.status=status;event(next,'INTENT_RECONCILED',{ticker:o.ticker,side:o.side,status});await save(next);return get();
  })
 }
 return {get,stop,reserve,reconcile};
}
export function liveAnalysisArchive({discovery,reentry,safety,vault}){
 const exportedAt=new Date().toISOString();
 // Deliberately select only internal sanitized reports, not raw MCP payloads,
 // tokens, account identifiers, paper files, or the private order journal.
 const readOnly={status:discovery.status,accountVerified:discovery.accountVerified,accountSelection:discovery.accountSelection,portfolioRead:discovery.portfolioRead,portfolioSnapshot:discovery.portfolioSnapshot??null,brokerDiagnostics:discovery.brokerDiagnostics??null,previewReport:discovery.previewReport??null,preflight:discovery.preflight??null,executionEnabled:false};
 const files={'live-account.json':readOnly,'live-reentry.json':reentry,'live-safety-report.json':safety,'live-vault.json':vault};
 return zipStore([['manifest.json',Buffer.from(JSON.stringify({exportedAt,mode:'LIVE READ ONLY',executionEnabled:false,files:Object.keys(files)},null,2))],...Object.entries(files).map(([name,value])=>[name,Buffer.from(JSON.stringify(value,null,2))])]);
}


