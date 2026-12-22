// Live-only adapter. All trading economics are reconstructed from the durable
// local reservations and the latest account-scoped Robinhood order collection.
import {fresh as freshQuote} from './auto-paper.mjs';
import {LIVE_MIN_NET_PROFIT_CENTS,liveProfitCents,validLivePeak} from './live-profit-policy.mjs';
import {LIVE_MAX_PURCHASE_CENTS} from './live-rule-policy.mjs';
import {orderMicros} from './live-order-contract.mjs';
import {planFreshIntent} from './live-fresh-planner.mjs';
import {liveMarketSession,sessionIdentity} from './live-market-session.mjs';
import {open,readFile,rename,stat} from 'node:fs/promises';
const base=100000,feeBuffer=100;
const fresh=(at,now)=>Number.isFinite(Date.parse(at))&&Date.parse(at)<=now&&now-Date.parse(at)<=15000;
const money=n=>Number.isFinite(n)&&n>=0;
const cents=n=>Math.round(n*100);
const etDay=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
const block=reason=>({status:'BLOCKED',reason,brokerState:null});
export function liveAutoState(d,context,safety,now=Date.now(),nonRegularEnabled=false){
 const p=d?.portfolioSnapshot,a=context?.account,obs=d?.preflight?.cashReconciliation?.observation,diag=d?.brokerDiagnostics,r=diag?.reads?.get_realized_pnl?.pnlSnapshot;
 if(d?.accountVerified!==true||!a?.agentic_allowed||!['cash','limited_margin'].includes(a.type)||!fresh(p?.checkedAt,now)||!fresh(r?.checkedAt,now)||!context?.orderResult)return block('Fresh dedicated Agentic cash account, portfolio and realized P/L required');
 if(![obs?.cashCents,obs?.unleveragedBuyingPowerCents,obs?.unsettledCents,obs?.pendingDepositCents,obs?.observedCeilingCents].every(n=>Number.isSafeInteger(n)&&n>=0)||obs.pendingDepositCents!==0)return block('Cash / unleveraged buying power / unsettled funds / pending deposits unavailable or deposit pending');
 if(diag.orderAudit?.status==='OPEN_ORDERS_PRESENT')return block('Broker reports open orders; wait for terminal reconciliation before adopting manual orders or submitting another order.');
 if(diag.orderAudit?.status!=='COMPLETE_EMPTY_OR_TERMINAL')return block('Broker order collection incomplete or unverified.');
 if(diag.positionSnapshot?.status!=='READ_ONLY_NORMALIZED')return block('Broker position type or share availability unverified; use node resolve-unknown.mjs --positions.');
 const orders=safety.accountHistory(a.account_number,context.orderResult,now);
 if(!orders)return block(safety.historyIssue?.(a.account_number,context.orderResult)??'Broker order history does not match the durable Lion order journal');
 const positions=new Map(),trades=[],lastSignal={},buys=[],ids=new Set();
 let calculatedCash=base/100,unknownFees=0;
 // A terminal order can have more than one execution. Aggregate in timestamp
 // order, but retain the individual executions in the private durable journal.
 const fills=orders.flatMap(o=>{
  // An order-level fee is authoritative even if Robinhood omits per-fill fees.
  // Apply its unallocated remainder to the first missing fee for cost basis,
  // while keeping the original per-fill zero/unknown flag in the journal.
  let difference=o.reportedOrderFees===undefined?0:Number(o.reportedOrderFees)-Number(o.fees);
  return o.executions.map(x=>{const extra=x.feeMissing&&difference>0?difference:0;if(extra)difference=0;return {...x,feeMissing:o.reportedOrderFees===undefined&&!!x.feeMissing,fees:Number(x.fees)+extra,side:o.side,ticker:o.ticker,key:o.key,peakProfitCents:o.peakProfitCents,peakObservedAt:o.peakObservedAt,stopPrice:o.stopPrice,exitReason:o.exitReason,limit:Number(o.limitPrice)}})
 }).sort((x,y)=>Date.parse(x.timestamp)-Date.parse(y.timestamp));
 for(const f of fills){
  const q=orderMicros(f.quantity),price=Number(f.price),fee=Number(f.fees),at=f.timestamp;
  if(q===null||q<=0n||!money(price)||price===0||!money(fee)||ids.has(f.id))return block('Invalid or duplicate broker execution');
  ids.add(f.id);const cost=Number(q)/1e6*price;
  if(f.feeMissing)unknownFees++;
  if(f.side==='BUY'){
   let lot=positions.get(f.ticker);
   if(!lot){lot={ticker:f.ticker,qty:0n,cost:0,buyFees:0,unknown:0,opened:at,saleQty:0n,saleNet:0,saleGross:0,saleFees:0,originalCost:0,stopPrice:f.stopPrice,peakOrderKey:f.key,peakProfitCents:f.peakProfitCents,peakObservedAt:f.peakObservedAt};positions.set(f.ticker,lot)}
   if(lot.saleQty!==0n)return block('Re-entry before full holding sale');
   if(lot.peakOrderKey!==f.key)lot.peakOrderKey=null;
   lot.qty+=q;lot.cost+=cost;lot.originalCost+=cost;lot.buyFees+=fee;lot.unknown+=Number(!!f.feeMissing);calculatedCash-=cost+fee;
  }else{
   const lot=positions.get(f.ticker);
   if(!lot||q>lot.qty)return block('Broker sale exceeds reconstructed holding');
   const ratio=Number(q)/Number(lot.qty),allocated=lot.cost*ratio,buyFee=lot.buyFees*ratio;
   lot.qty-=q;lot.cost-=allocated;lot.buyFees-=buyFee;lot.saleQty+=q;lot.saleGross+=cost;lot.saleFees+=fee;lot.saleNet+=cost-allocated-buyFee-fee;lot.unknown+=Number(!!f.feeMissing);calculatedCash+=cost-fee;
   if(lot.qty===0n){const shares=Number(lot.saleQty)/1e6;trades.push({ticker:f.ticker,entry:lot.originalCost/shares,exit:lot.saleGross/shares,shares,pnl:lot.saleNet,opened:lot.opened,closed:at,openedDay:etDay(lot.opened),closedDay:etDay(at),feeMissing:lot.unknown>0,reason:lot.saleNet<0?'Realized loss':f.exitReason??'Profit-taking'});positions.delete(f.ticker)}
  }
 }
 for(const o of orders){if(o.side==='BUY'){if(Number(o.cumulativeQuantity)>0)buys.push(o);const token=o.key.split(':').at(-1);if(/^BUY-\d+$/.test(token))lastSignal[o.ticker]=Number(token.slice(4))}}
 const completed=trades.filter(t=>liveProfitCents(t.pnl)>=LIVE_MIN_NET_PROFIT_CENTS).length;
 const observedGain=trades.reduce((n,t)=>n+t.pnl,0)+[...positions.values()].reduce((n,l)=>n+l.saleNet,0);
 const brokerPositions=diag.positionSnapshot.positions,open=[];
 if(brokerPositions.length!==positions.size)return block('Broker holding count does not match executions');
 for(const row of brokerPositions){
  const lot=positions.get(row.ticker);if(!lot||orderMicros(row.quantity)!==lot.qty||row.blockedForFullSale)return block('Broker holding quantity or available shares does not match executions');
  const shares=Number(lot.qty)/1e6,entry=lot.cost/shares;
  if(Math.abs(Number(row.averageBuyPrice)*shares-lot.cost)>.02)return block('Broker average cost does not match executions');
  // Same paper exit condition, with actual acquisition economics. Conservative
  // allowance for unreported fees is distinct from ledger fees, recorded as 0.
  // Actual acquisition fees in basis; one estimated remaining round-trip
  // allowance at the standard purchase tier. Never multiply by fill count.
  const exitFeeCents=feeBuffer;
  const fees=lot.buyFees+exitFeeCents/100;
  // A partial sale or mixed acquisition changes the dollar peak's basis.
  // Fail closed instead of applying a peak from a different holding size.
  const peak=lot.peakOrderKey&&lot.saleQty===0n&&validLivePeak(lot)?{peakOrderKey:lot.peakOrderKey,peakProfitCents:lot.peakProfitCents,peakObservedAt:lot.peakObservedAt}:{};
  open.push({ticker:row.ticker,...peak,shares,entry,stop:Number(lot.stopPrice)>0&&Number(lot.stopPrice)<entry?Number(lot.stopPrice):entry*.98,target:entry*1.04,fees,actualBuyFees:lot.buyFees,exitFeeCents,friction:0,opened:lot.opened,openedDay:etDay(lot.opened),source:'AUTO PAPER',mark:{price:entry,time:now}});
 }
 if(!Number.isFinite(r.realized)||!Number.isSafeInteger(r.tradeCount)||r.tradeCount<trades.length||Math.abs(observedGain-r.realized)>.02+unknownFees*feeBuffer/100)return block('Broker realized P/L disagrees with executed prices and fees');
 // Broker cash may exclude unsettled proceeds. Compare only when no settlement
 // or deposit is pending; never count unexplained external funding as profit.
 if(obs.unsettledCents===0&&Math.abs(cents(calculatedCash)-obs.cashCents)>2+unknownFees*feeBuffer)return block('Broker cash differs from initial funding plus executions');
 const purchaseLimit=LIVE_MAX_PURCHASE_CENTS/100;
 const wholeOnlySymbols=[...new Set(orders.filter(o=>o.side==='BUY'&&o.status==='REJECTED'&&!Number.isInteger(Number(o.quantity))&&/fraction/i.test(o.rejectionReason??'')).map(o=>o.ticker))];
 const cash=obs.observedCeilingCents/100;
 // Unsettled sale proceeds are not spendable, but are not a trading loss.
 // Reconstructed executions determine ledger cash; broker cash plus unsettled
 // is an upper bound. The independent daily equity halt remains unchanged.
 const riskCash=Math.min(calculatedCash,(obs.cashCents+obs.unsettledCents)/100);
 if(!money(riskCash))return block('Reconstructed risk balance unavailable');
 return {status:liveMarketSession(now,nonRegularEnabled).open?'READY_FOR_SIGNAL':'MARKET_CLOSED',reason:null,brokerState:{source:'BROKER_DERIVED',verifiedForExecution:true,...(nonRegularEnabled?{nonRegularEnabled:true}:{}),wholeOnlySymbols,fundedBase:base/100,cash,riskCash,realized:Math.max(0,r.realized),purchaseLimit,feeBuffer:feeBuffer/100,positions:open,tradeStats:{buys:buys.length,profitableRoundTrips:completed},state:{balance:cash,positions:open,trades,events:[],automation:{armed:true,day:etDay(now),peak:base/100,startBalance:base/100,lastSignal}}},obs,unknownFees};
}
// Persist each new high before the planner or gateway may act on it.
export async function observeLiveProfitPeaks({observed,context,safety,quotes,now=Date.now()}){
 const s=observed?.brokerState;
 if(!s||!context?.account?.account_number)return false;
 const session=liveMarketSession(now,s.nonRegularEnabled===true);if(!session.open)return false;
 const matches=q=>session.segment==='reg'?q?.marketHours===undefined:q?.sessionIdentity===sessionIdentity(session)&&q?.marketHours===session.marketHours;
 const observations=s.positions.filter(p=>validLivePeak(p)&&p.peakOrderKey&&freshQuote(quotes[p.ticker],now)&&matches(quotes[p.ticker])).map(p=>{
  const q=quotes[p.ticker];return {key:p.peakOrderKey,ticker:p.ticker,cents:liveProfitCents((q.bid*(1-p.friction)-p.entry)*p.shares-p.fees),quoteTime:Math.min(q.quoteTime,q.bidTime,q.askTime)};
 });
 return safety.recordProfitPeaks({accountNumber:context.account.account_number,observations,now});
}
// Daily opening observed equity is persisted before allowing a single order.
// Any corrupt or interrupted risk write is a stop, not a reset.
export async function createDailyRisk(dir){
 const path=new URL('live-daily-risk.json',dir),tmp=new URL('live-daily-risk.tmp',dir);let state=null,healthy=true,queue=Promise.resolve();
 try{state=JSON.parse(await readFile(path,'utf8'));if(!/^\d{4}-\d{2}-\d{2}$/.test(state.day)||!money(state.baseline)||state.baseline===0||typeof state.halted!=='boolean')throw Error('Invalid risk record')}catch(e){if(e.code!=='ENOENT')healthy=false}
 try{await stat(tmp);healthy=false}catch(e){if(e.code!=='ENOENT')healthy=false}
 const run=async (equity,now)=>{if(!healthy||!money(equity)||equity===0)return false;const day=etDay(now);if(state?.day>day)return false;
  let next=state?.day===day?{...state}:{day,baseline:equity,halted:false};if(equity<next.baseline*.95)next.halted=true;
  if(JSON.stringify(next)!==JSON.stringify(state)){let h;try{h=await open(tmp,'wx',0o600);await h.writeFile(JSON.stringify(next));await h.sync();await h.close();h=null;await rename(tmp,path);if(process.platform!=='win32'){const folder=await open(dir,'r');try{await folder.sync()}finally{await folder.close()}}state=next}catch{healthy=false;return false}finally{if(h)await h.close().catch(()=>{})}}
  return !next.halted;
 };
 return {check(equity,now=Date.now()){const p=queue.then(()=>run(equity,now));queue=p.catch(()=>{});return p},get:()=>({healthy,day:state?.day??null,baseline:state?.baseline??null,halted:state?.halted??false})};
}
export function liveAutoEvidence({account,candidate,observed,context,input,now}){
 const s=observed?.brokerState;if(!s||context?.account?.account_number!==account.account_number||candidate.side==='SELL'&&candidate.exitReason!=='PROFIT_TAKING')return null;
 // Re-evaluate the exact proposed symbol independently after a broker
 // rejects a higher-ranked candidate; no external inputs can authorize it.
 const current=planFreshIntent({...input,symbols:candidate.side==='BUY'?[candidate.ticker]:input.symbols,wholeOnlySymbols:candidate.wholeShare?[candidate.ticker]:s.wholeOnlySymbols,brokerState:s,now}).candidate;
 if(!current||Object.keys(candidate).some(k=>current[k]!==candidate[k]))return null;
 const lot=s.positions.find(p=>p.ticker===candidate.ticker);
 return {verified:true,accountNumber:account.account_number,ticker:candidate.ticker,side:candidate.side,quantity:candidate.quantity,limitPrice:candidate.limitPrice,checkedAt:context.checkedAt,ordersReconciled:true,noBorrowing:true,feeBufferEstimated:true,maximumFeesCents:candidate.side==='SELL'&&lot?lot.exitFeeCents:feeBuffer,signalVerified:true,reentryVerified:true,fundingVerified:true,cashEvidenceMode:'OBSERVED_UNLEVERAGED',observedCashCents:observed.obs.observedCeilingCents,maximumPurchaseCents:cents(s.purchaseLimit),fundedBaseCents:base,unleveragedBuyingPowerCents:observed.obs.unleveragedBuyingPowerCents,pendingBuyCents:0,realizedNetProfitCents:cents(s.realized),positionVerified:!!lot,positionQuantity:lot?.shares.toFixed(6),positionCostCents:lot?Math.ceil((lot.entry*lot.shares+lot.actualBuyFees)*100-1e-7):null};
}

// Broker-confirmed cancellation is best-effort; a successful API call is not
// treated as a cancellation until the next authenticated order history read.
export async function cancelStoppedOrder({client,safety,context,now=Date.now()}){
 if(!context||!client)return;
 const schema=context.tools.find(t=>t.name==='cancel_equity_order')?.inputSchema;
 if(schema?.type!=='object'||!Array.isArray(schema.required)||schema.required.some(k=>!['account_number','order_id'].includes(k))||['account_number','order_id'].some(k=>schema.properties?.[k]?.type!=='string'))return;
 const reserved=await safety.reserveCancellation(context.account.account_number,context.orderResult,now,safety.get().emergencyStopped);
 if(reserved)await client.callTool({name:'cancel_equity_order',arguments:{account_number:context.account.account_number,order_id:reserved.orderId}},undefined,{timeout:15000}).catch(()=>{});
}
