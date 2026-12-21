// Offline journal maintenance. Only authenticated discovery reads, never placement.
import {createHash} from 'node:crypto';
import {readFile,open,rename,rm,mkdtemp} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createLiveSafety} from './live-safety.mjs';
import {createLiveDiscovery} from './live-discovery.mjs';
import {auditBrokerOrders,verifiedClosure,orderMicros,normalizeBrokerOrder} from './live-order-contract.mjs';
import {liveAutoState} from './live-auto.mjs';

const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const url=p=>pathToFileURL(p+sep);
const hash=b=>createHash('sha256').update(b).digest('hex');
async function exclusive(path,data){
 const h=await open(path,'wx',0o600);
 try{await h.writeFile(data);await h.sync()}finally{await h.close()}
}
function offline(){
 const script="$ErrorActionPreference='Stop'; if((Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and (!$_.CommandLine -or $_.CommandLine -match '(server|lion-watchdog)[.]mjs') }) -or (Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 8790)){'busy'}else{'idle'}";
 check(process.platform==='win32'&&execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',timeout:15000}).trim()==='idle','Stop Lion and its watchdog first. Windows only.');
}
export async function stage(dir,original,d,ctx,confirmed=null){
 const j=JSON.parse(original),buy=j.orders?.[0],number=ctx?.account?.account_number,result=ctx?.orderResult;
 check(d?.accountVerified&&number&&ctx.account.agentic_allowed===true&&['cash','limited_margin'].includes(ctx.account.type)&&d.portfolioRead==='VERIFIED_READ_ONLY','Dedicated account not verified');
 check(j.orders?.length===1&&!j.brokerClosure&&buy.status==='UNKNOWN'&&buy.side==='BUY'&&buy.ticker==='AMZN'&&
  orderMicros(buy.quantity)===1000000n&&buy.accountKey===hash(number).slice(0,32),'Expected one UNKNOWN AMZN buy in this account');
 const p=d.brokerDiagnostics?.positionSnapshot;
 check(p?.status==='READ_ONLY_NORMALIZED'&&p.positions.length===0,'Open or unverified positions');
 const audit=auditBrokerOrders(result,number);
 check(audit.status==='COMPLETE_EMPTY_OR_TERMINAL'&&audit.terminalCount===2,'Expected two terminal orders, none open');
 const tmp=await mkdtemp(join(dir,'.resolve-'));
 try{
  const file=join(tmp,'live-safety.json');
  // Exceptional historical repair only. A confirmed execution timestamp and both
  // independently observed prices must match the single closed first trade.
  // Normal live reconciliation retains the strict reservation-time cutoff.
  const row=result.structuredContent.data.orders.find(o=>o.side==='buy');
  const reserved=Date.parse(buy.createdAt),created=Date.parse(row?.created_at);
  let linked=false,seed=original;
  if(!buy.brokerOrderId&&created<reserved&&confirmed){
   const x=row.executions?.[0];
   const executed=Date.parse(x?.timestamp);
   check(row.agent_initiated===true&&row.state==='filled'&&row.symbol===buy.ticker&&row.type==='limit'&&
    row.executions?.length===1&&typeof row.ref_id==='string'&&row.ref_id!==buy.localId&&
    orderMicros(x.quantity)===1000000n&&orderMicros(x.price)===orderMicros(confirmed.buyPrice)&&
    executed===Date.parse(confirmed.fillAt)&&created<=executed&&executed<reserved&&
    reserved-created<=10000,'Confirmed fill does not match the closed first trade or exceeds the 10-second recovery window');
   const pinned={...buy,brokerOrderId:row.id};
   check(normalizeBrokerOrder(result,pinned,number)?.status==='FILLED','Confirmed buy fails broker ID and execution validation');
   const next=structuredClone(j);
   next.orders[0]=pinned;
   next.events.push({at:new Date().toISOString(),type:'OPERATOR_CONFIRMED_HISTORICAL_FILL',ticker:buy.ticker,side:'BUY',brokerCreatedAt:row.created_at,reservedAt:buy.createdAt});
   seed=Buffer.from(JSON.stringify(next,null,2));linked=true;
  }
  await exclusive(file,seed);
  const safety=await createLiveSafety(url(tmp));
  const r=await safety.reconcileBrokerRead({accountNumber:number,result});
  if(r.ambiguous)throw Error('Multiple eligible orders. No change.');
  check(r.matched===1&&r.unresolved===0, !buy.brokerOrderId&&Date.parse(row?.created_at)<Date.parse(buy.createdAt)?
   'Broker created_at predates reservation. No fallback allowed.':'No verified unique buy. Check broker ID, creation time and order details.');
  const next=JSON.parse(await readFile(file)),filled=next.orders[0];
  const sale=verifiedClosure(result,filled,number);
  check(sale,'Missing or inconsistent closing execution or fees');
  if(linked)check(sale.executions.length===1&&orderMicros(sale.executions[0].price)===orderMicros(confirmed.salePrice),'Confirmed closing sale price does not match');
  next.brokerClosure=sale;
  next.events.push({at:new Date().toISOString(),type:'BROKER_CLOSURE_VERIFIED',ticker:buy.ticker,side:'SELL'});
  const bytes=Buffer.from(JSON.stringify(next,null,2));
  await exclusive(join(tmp,'staged'),bytes);await rename(join(tmp,'staged'),file);
  const restart=await createLiveSafety(url(tmp));
  const state=liveAutoState(d,ctx,restart);
  check(restart.get().storageHealthy&&!restart.get().pendingIntents&&state.brokerState?.positions.length===0,state.reason||'Restart verification failed');
  const summary={buy:'UNKNOWN -> FILLED',pending:'1 -> 0',closingSale:'add verified broker history only',peakProfitCents:filled.peakProfitCents,peakObservedAt:filled.peakObservedAt,
   events:[...(linked?['OPERATOR_CONFIRMED_HISTORICAL_FILL']:[]),'BROKER_ORDER_RECONCILED','BROKER_CLOSURE_VERIFIED'],...(linked?{historicalTimestampException:{reservedAt:buy.createdAt,brokerCreatedAt:row.created_at,offsetMs:reserved-created}}:{}),emergencyStopped:j.emergencyStopped,
   fills:[filled,sale].map(o=>({side:o.side,quantity:o.quantity,fees:o.fees,executions:o.executions.map(({quantity,price,fees,timestamp})=>({quantity,price,fees,timestamp}))}))};
  return {bytes,summary,proof:hash(JSON.stringify([hash(original),filled.brokerOrderId,filled.executions,sale,summary]))};
 }finally{await rm(tmp,{recursive:true,force:true})}
}
export async function resolveUnknown(dir,apply,read,guard=offline,confirmed=null){
 guard();
 const path=join(dir,'live-safety.json'),tmp=join(dir,'live-safety.tmp');
 const original=await readFile(path);
 check((await createLiveSafety(url(dir))).get().storageHealthy,'Unhealthy journal or unfinished write');
 const backup=path+'.'+new Date().toISOString().replace(/[:.]/g,'-')+'.bak';
 await exclusive(backup,original);
 check((await readFile(backup)).equals(original),'Backup verification failed');
 console.log('Backup:',backup);
 const inspect=async()=>{const {d,ctx}=await read();return stage(dir,original,d,ctx,confirmed)};
 const plan=await inspect(),receipt=join(dir,'resolved-preview-'+plan.proof);
 console.log(JSON.stringify(plan.summary,null,2));
 if(!apply){
  try{await exclusive(receipt,'verified')}catch(e){if(e.code!=='EEXIST')throw e}
  console.log('DRY RUN verified. Journal unchanged.');return;
 }
 check(await readFile(receipt,'utf8').catch(()=>'')==='verified','Run --dry-run first. Evidence changed or no matching preview.');
 guard();
 const final=await inspect();
 check(final.proof===plan.proof,'Broker evidence changed');
 guard();
 check((await readFile(path)).equals(original),'Journal changed');
 await exclusive(tmp,final.bytes);
 check((await readFile(path)).equals(original),'Concurrent change. Preserve both files.');
 await rename(tmp,path);
 check((await readFile(path)).equals(final.bytes),'Verification failed. Preserve backup.');
 console.log('Applied and verified. No orders sent. Automation remains off.');
}
async function main(){
 const mode=process.argv[2];
 const extra=process.argv.slice(3);
 const confirmed=extra.length===4&&extra[0]==='--confirmed-fill'?
  {fillAt:extra[1],buyPrice:extra[2],salePrice:extra[3]}:null;
 check(['--positions','--dry-run','--apply'].includes(mode)&&(extra.length===0||mode!=='--positions'&&confirmed&&Number.isFinite(Date.parse(confirmed.fillAt))&&orderMicros(confirmed.buyPrice)>0n&&orderMicros(confirmed.salePrice)>0n),'Use --positions, --dry-run or --apply, optionally with --confirmed-fill ISO_TIMESTAMP BUY_PRICE SELL_PRICE');
 if(mode!=='--positions')offline();
 const {connectRobinhood}=await import('./robinhood.mjs');
 const client=await connectRobinhood();
 try{
  const discovery=createLiveDiscovery({client,enabled:true,previewTest:false});
  const read=async()=>({d:await discovery.discover({waitForExisting:true}),ctx:discovery.executionContext()});
  if(mode==='--positions'){
   const {d,ctx}=await read();
   check(d.accountVerified&&ctx?.account,'Account unverified');
   const result=await client.callTool({name:'get_equity_positions',arguments:{account_number:ctx.account.account_number}},undefined,{timeout:15000});
   const data=result?.structuredContent?.data,rows=data?.positions??data?.results;
   check(!result?.isError&&Array.isArray(rows)&&!data.next&&!data.next_cursor&&!data.has_more&&
    [data,...rows].every(r=>r.account_number===undefined||r.account_number===ctx.account.account_number),'Incomplete positions');
   const decimal=x=>orderMicros(x)===null?'unverified':x;
   const held=rows.filter(r=>orderMicros(r.quantity)!==0n);
   console.log(held.length?held.map(r=>({type:['long','short'].includes(r.type)?r.type:'[unrecognized]',quantity:decimal(r.quantity),
    shares_available_for_sells:decimal(r.shares_available_for_sells),shares_held_for_sells:decimal(r.shares_held_for_sells)})):'No open position. Check type while held.');
   return;
  }
  await resolveUnknown(fileURLToPath(new URL('./data/',import.meta.url)),mode==='--apply',read,offline,confirmed);
 }finally{await client.close()}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)main().catch(e=>{console.error('BLOCKED',e.message);process.exitCode=1});
