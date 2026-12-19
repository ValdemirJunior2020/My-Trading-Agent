// Manual app approval workflow. Uses authenticated broker fields to propose,
// never to authorize automatic orders. No literal settled_cash requirement.
// A conservative cash ceiling is an estimate for human review, not settlement.
import {regularSession} from './robinhood-data.mjs';
const fresh=(at,now)=>Number.isFinite(Date.parse(at))&&Date.parse(at)<=now&&now-Date.parse(at)<=120000;
const positive=v=>Number.isFinite(v)&&v>0;
const etDay=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
export function supervisedBrokerState(d,now=Date.now()){
 const p=d?.portfolioSnapshot,obs=d?.preflight?.cashReconciliation?.observation,reads=d?.brokerDiagnostics?.reads,realized=reads?.get_realized_pnl?.pnlSnapshot,positions=d?.brokerDiagnostics?.positionSnapshot,orders=d?.brokerDiagnostics?.orderAudit,history=d?.brokerDiagnostics?.observedFills;
 const fail=reason=>({status:'WAITING',reason,brokerState:null});
 if(d?.accountVerified!==true||d.portfolioRead!=='VERIFIED_READ_ONLY'||d.preflight?.nonBorrowingAccount!==true||!fresh(p?.checkedAt,now)||!fresh(realized?.checkedAt,now))return fail('Fresh dedicated account and broker P/L required');
 if(!Number.isSafeInteger(obs?.observedCeilingCents)||obs.pendingDepositCents!==0||!Number.isFinite(realized.realized))return fail('Cash, buying power, unsettled funds or pending deposits unavailable');
 if(orders?.status!=='COMPLETE_EMPTY_OR_TERMINAL'||orders.activeCount!==0||positions?.status!=='READ_ONLY_NORMALIZED'||history?.status!=='BROKER_FILLS_OBSERVED'||history.persisted===false||!fresh(history.checkedAt,now))return fail('Fresh broker orders, executions and positions required');
 // Initial empty account, or exact complete buy/sell round trips. Avoid
 // inventing cost basis for open holdings, partial trades or missing fees.
 if(positions.positions.length!==0)return fail('Open real holdings observed; fee-inclusive position reconciliation required before new proposals');
 const trades=[],open=new Map(),f=history.fills;
 if(!Array.isArray(f)||history.feesComplete!==true)return fail('Execution fee evidence required for existing trades');
 for(const x of f){
  const qty=Number(x.quantity),price=Number(x.price),fee=Number(x.fees);
  if(!positive(qty)||!positive(price)||!Number.isFinite(fee)||fee<0)return fail('Invalid execution economics');
  if(x.side==='BUY'){if(open.has(x.ticker))return fail('Multiple-lot history requires reconciliation');open.set(x.ticker,x);continue}
  const entry=open.get(x.ticker);if(x.side!=='SELL'||!entry||Number(entry.quantity)!==qty)return fail('Partial or unmatched sale requires reconciliation');
  open.delete(x.ticker);trades.push({ticker:x.ticker,entry:Number(entry.price),exit:price,shares:qty,fees:Number(entry.fees)+fee,pnl:(price-Number(entry.price))*qty-Number(entry.fees)-fee,opened:entry.at,closed:x.at,openedDay:etDay(entry.at),closedDay:etDay(x.at)});
 }
 if(open.size||trades.length!==realized.tradeCount||Math.abs(trades.reduce((n,t)=>n+t.pnl,0)-realized.realized)>.011)return fail('Broker P/L does not match observed round trips');
 const configured=d.preflight.capitalObservation?.configuredInitialBaseCents;
 if(configured!==100000)return fail('Configured initial capital unavailable');
 const cash=Math.min(100000,obs.observedCeilingCents)/100,base=1000;
 if(!positive(cash))return fail('No conservative cash available for review');
 return {status:regularSession(now).open?'READY_FOR_MANUAL_PROPOSAL':'MARKET_CLOSED',reason:'Human must confirm and manually place trades in Robinhood',brokerState:{source:'BROKER_DERIVED',shadowOnly:true,fundedBase:base,cash,realized:Math.max(0,realized.realized),state:{balance:cash,positions:[],trades,events:[],automation:{armed:true,peak:base,startBalance:base,lastSignal:{}}}}};
}
