// Offline, read-only broker discovery + explicit local journal adoption.
// No placement, cancellation, transfer, or live server startup.
import {createHash,randomUUID} from 'node:crypto';
import {readFile,open,rename,rm,mkdtemp} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createLiveSafety} from './live-safety.mjs';
import {createLiveDiscovery} from './live-discovery.mjs';
import {auditBrokerOrders,manualOrderIntent,normalizeBrokerOrder,orderMicros} from './live-order-contract.mjs';
import {liveAutoState} from './live-auto.mjs';
import {offline} from './resolve-unknown.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const hash=x=>createHash('sha256').update(x).digest('hex');
const url=p=>pathToFileURL(p+sep);
async function writeExclusive(path,data){const h=await open(path,'wx',0o600);try{await h.writeFile(data);await h.sync()}finally{await h.close()}}
export async function stageManualOrders(dir,original,d,ctx,now=Date.now()){
 const a=ctx?.account,number=a?.account_number,result=ctx?.orderResult;
 check(d?.accountVerified===true&&d.portfolioRead==='VERIFIED_READ_ONLY'&&typeof number==='string'&&number&&a.agentic_allowed===true&&['cash','limited_margin'].includes(a.type)&&a.brokerage_account_type==='individual'&&a.management_type==='self_directed'&&a.state==='active'&&a.deactivated===false&&a.permanently_deactivated===false,'Dedicated Agentic account not verified');
 check(auditBrokerOrders(result,number).status==='COMPLETE_EMPTY_OR_TERMINAL','Open, foreign, or incomplete broker order list; adoption refused');
 const j=JSON.parse(original),accountKey=hash(number).slice(0,32),rows=result.structuredContent.data.orders;
 check(j.version===1&&Array.isArray(j.orders)&&Array.isArray(j.events)&&j.orders.every(o=>o.accountKey===accountKey&&['FILLED','CANCELLED','REJECTED'].includes(o.status)),'Unresolved or foreign journal order; resolve it separately before manual adoption');
 const claimed=new Set([...j.orders.map(o=>o.brokerOrderId),j.brokerClosure?.brokerOrderId].filter(Boolean));
 const adopted=[],summary=[];
 for(const row of rows.filter(r=>!claimed.has(r.id))){
  const intent=manualOrderIntent(row,accountKey);
  check(intent,'Unmatched order is not a verified finished user-placed order; adoption refused');
  const suffix=hash(row.id).slice(0,24),key=accountKey+':'+intent.ticker+':'+intent.side+':MANUAL-'+suffix;
  const seed={...intent,key,localId:'manual-'+suffix};
  const obs=normalizeBrokerOrder(result,seed,number,now);
  check(obs&&['FILLED','CANCELLED','REJECTED'].includes(obs.status)&&!obs.feeMissing,'Manual order economics or fees cannot be verified');
  const {checkedAt,...stable}=obs;
  const order={...seed,...stable,...(intent.side==='BUY'&&orderMicros(obs.cumulativeQuantity)>0n?{peakProfitCents:0,peakObservedAt:new Date(Math.max(...obs.executions.map(x=>Date.parse(x.timestamp)))).toISOString()}:{}),checkedAt:now};
  adopted.push(order);
  summary.push({ticker:order.ticker,side:order.side,type:order.orderType??'limit',status:order.status,quantity:order.cumulativeQuantity,fees:order.reportedOrderFees??order.fees,fills:order.executions.map(({quantity,price,fees,timestamp})=>({quantity,price,fees,timestamp}))});
 }
 check(adopted.length,'No untracked finished manual orders');
 const next={...j,orders:[...j.orders,...adopted],events:[...j.events,...adopted.map(o=>({at:new Date(now).toISOString(),type:'MANUAL_ORDER_ADOPTED',ticker:o.ticker,side:o.side,status:o.status}))].slice(-1000)};
 const bytes=Buffer.from(JSON.stringify(next,null,2)),temp=await mkdtemp(join(dir,'.manual-adopt-'));
 try{
  await writeExclusive(join(temp,'live-safety.json'),bytes);
  const safety=await createLiveSafety(url(temp));
  check(safety.get().storageHealthy&&safety.get().pendingIntents===0,'Staged journal invalid');
  check(safety.accountHistory(number,result,now),'Staged journal does not match complete broker history');
  const observed=liveAutoState(d,ctx,safety,now);
  check(observed.brokerState,observed.reason??'Staged balance / positions / realized P/L not reconciled');
 }finally{await rm(temp,{recursive:true,force:true})}
 const proof=hash(JSON.stringify([hash(original),adopted.map(({checkedAt,...r})=>r)]));
 return {bytes,summary,proof};
}
export async function adoptManualOrders(dir,apply,read,guard=offline){
 guard();const path=join(dir,'live-safety.json'),tmp=join(dir,'live-safety.tmp');
 const original=await readFile(path);
 check((await createLiveSafety(url(dir))).get().storageHealthy,'Journal is unhealthy or a write is unfinished');
 const inspect=async()=>{const {d,ctx}=await read();return stageManualOrders(dir,original,d,ctx)};
 const plan=await inspect(),receipt=join(dir,'manual-adopt-preview-'+plan.proof);
 console.log(JSON.stringify(plan.summary,null,2));
 if(!apply){try{await writeExclusive(receipt,'verified')}catch(e){if(e.code!=='EEXIST')throw e}console.log('DRY RUN: journal unchanged. No orders sent.');return plan.summary}
 check(await readFile(receipt,'utf8').catch(()=>'')==='verified','Run --dry-run first; no matching preview or evidence changed');
 guard();
 const final=await inspect();check(final.proof===plan.proof,'Broker evidence changed');
 guard();check((await readFile(path)).equals(original),'Journal changed');
 const backup=path+'.'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID()+'.bak';
 await writeExclusive(backup,original);check((await readFile(backup)).equals(original),'Backup verification failed');
 guard();check((await readFile(path)).equals(original),'Journal changed after backup');
 await writeExclusive(tmp,final.bytes);
 guard();check((await readFile(path)).equals(original),'Concurrent change; preserve backup and temp');
 await rename(tmp,path);check((await readFile(path)).equals(final.bytes),'Verification failed; preserve backup');
 console.log('Applied verified manual history. Backup:',backup,'No orders sent. Automation remains off.');
 return final.summary;
}
async function main(){
 const args=process.argv.slice(2);check(args.length===0||args.length===1&&['--dry-run','--apply'].includes(args[0]),'Use --dry-run (default) or --apply');
 offline();const {connectRobinhood}=await import('./robinhood.mjs');const client=await connectRobinhood();
 try{const discovery=createLiveDiscovery({client,enabled:true,previewTest:false});const read=async()=>({d:await discovery.discover({waitForExisting:true}),ctx:discovery.executionContext()});await adoptManualOrders(fileURLToPath(new URL('./data/',import.meta.url)),args[0]==='--apply',read)}finally{await client.close()}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)main().catch(e=>{console.error('BLOCKED',e.message);process.exitCode=1});
