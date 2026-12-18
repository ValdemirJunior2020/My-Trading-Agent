// Simulation-only order acceptance guard. No Robinhood imports or network access.
// Live integration must supply a verified broker adapter and a stable strategy intent ID.
import {mkdir,readFile,open,rename,unlink,rmdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';

const ACTIVE=new Set(['SUBMITTING','UNKNOWN','ACCEPTED','PARTIAL']);
const STATUSES=new Set([...ACTIVE,'FILLED','CANCELED','REJECTED']);
const SLICE=1000000n;
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const validText=x=>typeof x==='string'&&x.length>0&&x.length<=200;
const cost=(qty,price)=>{const n=(BigInt(qty)*BigInt(price)+SLICE-1n)/SLICE;if(n>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Order notional exceeds safe integer');return Number(n)};
const keyFor=(account,symbol,side,intentId)=>createHash('sha256').update(JSON.stringify([account,symbol,side,intentId])).digest('hex');
function validateIntent(input,accountId){
 if(!input||input.accountId!==accountId||!validText(input.intentId)||!['BUY','SELL'].includes(input.side)||!(/^[A-Z0-9.\-]{1,12}$/).test(input.symbol??'')||!integer(input.quantityMicros)||input.quantityMicros===0||!integer(input.limitPriceCents)||input.limitPriceCents===0)throw Error('Invalid or unauthorized order intent');
 const {intentId,symbol,side,quantityMicros,limitPriceCents}=input;
 return {accountId,intentId,symbol,side,quantityMicros,limitPriceCents,clientOrderId:keyFor(accountId,symbol,side,intentId)};
}
function sameOrder(a,b){return ['accountId','intentId','symbol','side','quantityMicros','limitPriceCents','clientOrderId'].every(k=>a[k]===b[k])}
function verifyState(s,accountId){
 if(s?.version!==1||s.mode!=='SIMULATION'||s.accountId!==accountId||!Array.isArray(s.orders))throw Error('Invalid order journal; fail closed');
 const ids=new Set();
 for(const o of s.orders){
  const expected=validateIntent(o,accountId);
  if(!sameOrder(o,expected)||ids.has(o.clientOrderId)||!STATUSES.has(o.status)||!integer(o.filledQuantityMicros)||o.filledQuantityMicros>o.quantityMicros)throw Error('Invalid order journal record; fail closed');
  ids.add(o.clientOrderId);
 }
 return s;
}
function applyBrokerResult(o,r){
 if(!r||r.accountId!==o.accountId||r.clientOrderId!==o.clientOrderId||!validText(r.orderId)||!['ACCEPTED','PARTIAL','FILLED','CANCELED','REJECTED'].includes(r.status)||!integer(r.filledQuantityMicros)||r.filledQuantityMicros<o.filledQuantityMicros||r.filledQuantityMicros>o.quantityMicros||(o.brokerOrderId&&r.orderId!==o.brokerOrderId))throw Error('Unverified broker response');
 const n=r.filledQuantityMicros;
 if((r.status==='FILLED'&&n!==o.quantityMicros)||(r.status==='PARTIAL'&&(n===0||n===o.quantityMicros))||(r.status==='ACCEPTED'&&n!==0)||(r.status==='REJECTED'&&n!==0))throw Error('Inconsistent broker fill status');
 return {...o,status:r.status,brokerOrderId:r.orderId,filledQuantityMicros:n};
}
export function createSimulatedOrderGuard({directory,accountId,broker,clock=Date.now,maxSnapshotAgeMs=5000}){
 if(!validText(accountId)||broker?.mode!=='SIMULATION'||typeof broker.snapshot!=='function'||typeof broker.submit!=='function'||typeof broker.findOrder!=='function'||!integer(maxSnapshotAgeMs)||maxSnapshotAgeMs===0)throw Error('Simulation broker and explicit account required');
 const root=resolve(directory),file=resolve(root,'order-journal.json'),lock=resolve(root,'order-journal.lock');
 async function read(){
  try{return verifyState(JSON.parse(await readFile(file,'utf8')),accountId)}catch(e){if(e.code==='ENOENT')return {version:1,mode:'SIMULATION',accountId,orders:[]};throw e}
 }
 async function save(s){
  verifyState(s,accountId);
  const temp=resolve(root,'order-journal-'+randomUUID()+'.tmp');let h;
  try{h=await open(temp,'wx');await h.writeFile(JSON.stringify(s,null,2),'utf8');await h.sync();await h.close();h=null;await rename(temp,file)}
  finally{if(h)await h.close().catch(()=>{});await unlink(temp).catch(()=>{})}
 }
 async function locked(fn){
  await mkdir(root,{recursive:true});
  try{await mkdir(lock)}catch(e){if(e.code==='EEXIST')return {decision:'BLOCKED',reason:'JOURNAL_LOCKED'};throw e}
  try{return await fn()}finally{await rmdir(lock)}
 }
 async function readSnapshot(){
  const s=await broker.snapshot(accountId),now=clock();
  if(!s||s.accountId!==accountId||!integer(s.buyingPowerCents)||!integer(s.asOf)||s.asOf>now||now-s.asOf>maxSnapshotAgeMs||!s.positions||typeof s.positions!=='object'||Array.isArray(s.positions)||Object.values(s.positions).some(v=>!integer(v)))throw Error('Unverified or stale broker snapshot');
  return s;
 }
 async function reconcileState(s){
  for(let i=0;i<s.orders.length;i++){
   const o=s.orders[i];if(!ACTIVE.has(o.status))continue;
   try{
    const r=await broker.findOrder({accountId,clientOrderId:o.clientOrderId});
    s.orders[i]=applyBrokerResult(o,r);
   }catch{ s.orders[i]={...o,status:'UNKNOWN'} }
  }
  await save(s);
  return s;
 }
 return {
  async submit(input){
   const intent=validateIntent(input,accountId);
   return locked(async()=>{
    const s=await read(),old=s.orders.find(o=>o.clientOrderId===intent.clientOrderId);
    if(old)return {decision:'BLOCKED',reason:sameOrder(old,intent)?'DUPLICATE_INTENT':'INTENT_MISMATCH',order:old};
    // Never place a new order while any earlier order has unknown execution status.
    if(s.orders.some(o=>['SUBMITTING','UNKNOWN'].includes(o.status)))return {decision:'BLOCKED',reason:'UNRESOLVED_ORDER'};
    const active=s.orders.filter(o=>ACTIVE.has(o.status));
    if(active.some(o=>o.symbol===intent.symbol))return {decision:'BLOCKED',reason:'SYMBOL_ORDER_IN_FLIGHT'};
    let snapshot;
    try{snapshot=await readSnapshot()}catch{return {decision:'BLOCKED',reason:'UNVERIFIED_SNAPSHOT'}}
    if(intent.side==='BUY'){
     // Conservative: subtract local pending commitments even if the broker already reserves them.
     const reserved=active.filter(o=>o.side==='BUY').reduce((n,o)=>n+BigInt(cost(o.quantityMicros-o.filledQuantityMicros,o.limitPriceCents)),0n);
     if(BigInt(cost(intent.quantityMicros,intent.limitPriceCents))+reserved>BigInt(snapshot.buyingPowerCents))return {decision:'BLOCKED',reason:'INSUFFICIENT_BUYING_POWER'};
    }else{
     const available=Object.hasOwn(snapshot.positions,intent.symbol)?snapshot.positions[intent.symbol]:0;
     if(intent.quantityMicros>available)return {decision:'BLOCKED',reason:'INSUFFICIENT_POSITION'};
    }
    let order={...intent,status:'SUBMITTING',filledQuantityMicros:0,createdAt:clock()};
    s.orders.push(order);await save(s); // durable reservation before broker call
    try{order=applyBrokerResult(order,await broker.submit(intent))}
    catch{order={...order,status:'UNKNOWN'}}
    s.orders[s.orders.length-1]=order;await save(s);
    return {decision:order.status==='UNKNOWN'?'UNKNOWN':'SUBMITTED',order};
   });
  },
  async reconcile(){return locked(async()=>{const s=await reconcileState(await read());return {decision:'RECONCILED',unresolved:s.orders.filter(o=>o.status==='UNKNOWN').length,orders:s.orders}})},
  async journal(){return read()}
 };
}
