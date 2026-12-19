import {supervisedBrokerState} from './live-supervised.mjs';
// Live re-entry guard: delegates the trading rule to the existing paper rule.
// This module does not place orders. Only a future trusted broker adapter may
// supply the normalized account/history/position/order snapshot; never HTTP user input.
import {assessRsiEntry} from './rsi-entry-guard.mjs';
import {protectReentry,priceHistory} from './price-memory.mjs';
import {analyze} from './market.mjs';
import {regularSession} from './robinhood-data.mjs';
import {FOCUS_SYMBOLS} from './original-focus.mjs';
import {initialShadowBrokerState} from './live-fresh-planner.mjs';

const validId=x=>typeof x==='string'&&x.length>0&&x.length<=256;
const finite=x=>Number.isFinite(x);
const positive=x=>finite(x)&&x>0;
const tickerOk=x=>typeof x==='string'&&/^[A-Z][A-Z0-9.\-]{0,11}$/.test(x);
const fresh=(t,now,max)=>finite(t)&&t<=now&&now-t<=max;
const safeBlock=(reason)=>({mode:'ACTIVE_RULE',blocked:true,decision:'BLOCKED',reasons:[reason],executionEnabled:false});
const emptyReport=()=>({mode:'INACTIVE',status:'AWAITING_VERIFIED_AGENTIC_HISTORY',executionEnabled:false,accountVerified:false,blockedLatestScan:null,symbols:[],latestScan:[]});

// Contract: every execution (including partial sales) is normalized exactly once;
// realized P/L must be broker-reconciled net P/L for that sale, not paper estimates.
// A complete account history since inception is required on each reconciliation,
// so restarting cannot clear a cooldown or forget a previous profitable exit.
function validateHistory(account,s,now){
 if(!finite(now))return 'Invalid evaluation time';
 if(!account||account.kind!=='AGENTIC'||!validId(account.ref))return 'Dedicated Agentic account not verified';
 if(!s||s.source!=='robinhood'||s.accountRef!==account.ref||s.accountKind!=='AGENTIC')return 'Broker account mismatch or unavailable';
 if(!fresh(s.reconciledAt,now,30000))return 'Broker reconciliation stale or unavailable';
 if(s.completeHistory!==true||s.completePositions!==true||s.completeOpenOrders!==true||!finite(s.historyFrom)||!finite(account.openedAt)||account.openedAt>s.reconciledAt||s.historyFrom>account.openedAt||s.historyFrom>s.reconciledAt||s.historyThrough!==s.reconciledAt)return 'Incomplete broker history, holdings or open orders';
 if(!Array.isArray(s.sales)||!Array.isArray(s.positions)||!Array.isArray(s.openOrders))return 'Broker records missing';
 const ids=new Set();
 for(const t of s.sales){
  const closed=Date.parse(t?.closed),opened=Date.parse(t?.opened);
  if(!t||t.accountRef!==account.ref||!validId(t.executionId)||ids.has(t.executionId)||!tickerOk(t.ticker)||!positive(t.entry)||!positive(t.exit)||!positive(t.shares)||!finite(t.pnl)||typeof t.closed!=='string'||typeof t.opened!=='string'||!finite(closed)||!finite(opened)||opened<account.openedAt||closed<opened||closed>s.reconciledAt)return 'Invalid, foreign or duplicate broker sale';
  ids.add(t.executionId);
 }
 for(const p of s.positions)if(!p||p.accountRef!==account.ref||!tickerOk(p.ticker)||!positive(p.shares))return 'Invalid or foreign broker position';
 for(const o of s.openOrders)if(!o||o.accountRef!==account.ref||!validId(o.orderId)||!tickerOk(o.ticker))return 'Invalid or foreign unresolved order';
 return null;
}

export function evaluateLiveReentry({account,reconciliation,ticker,snapshot,entry,now=Date.now()}={}){
 const invalid=validateHistory(account,reconciliation,now);
 if(invalid)return safeBlock(invalid);
 if(!FOCUS_SYMBOLS.includes(ticker))return safeBlock('Outside Lion focus list');
 if(!regularSession(now).open)return safeBlock('Verified regular session required');
 if(reconciliation.positions.some(p=>p.ticker===ticker))return safeBlock('Existing same-symbol position');
 if(reconciliation.openOrders.some(o=>o.ticker===ticker))return safeBlock('Unresolved same-symbol order');
 if(!snapshot||snapshot.ticker!==ticker||![snapshot.quoteTime,snapshot.bidTime,snapshot.askTime].every(t=>fresh(t,now,90000))||!positive(entry)||!positive(snapshot.ask)||entry<snapshot.ask)return safeBlock('Stale or invalid entry quote / price ceiling');
 const analysis=analyze(snapshot,now);
 if(analysis.status==='INSUFFICIENT DATA')return safeBlock('Verified completed candles required');
 const sales=reconciliation.sales.map(({ticker,entry,exit,shares,pnl,opened,closed})=>({ticker,entry,exit,shares,pnl,opened,closed}));
 const decision=protectReentry(sales,ticker,entry,now,analysis);
 const rsiEntry=assessRsiEntry(analysis.metrics);
 if(!decision.blocked&&rsiEntry.blocked)return {...safeBlock(rsiEntry.reason),priceMemory:decision,rsiEntry};
 return {...decision,rsiEntry,executionEnabled:false};
}

// Read-only status API. Default is fail-closed. The server does not currently
// bind an account: schema verification and broker fill reconciliation are pending.
export function createLiveReentryProtection(){
 let report=emptyReport();
 return {
  get:()=>structuredClone(report),
  review({account,reconciliation,candidates=[],now=Date.now()}={}){
   const error=validateHistory(account,reconciliation,now);
   if(error){report={...emptyReport(),status:'BLOCKED',reason:error};return structuredClone(report)}
   if(!Array.isArray(candidates)){report={...emptyReport(),status:'BLOCKED',reason:'Invalid candidate list'};return structuredClone(report)}
   const checks=candidates.map(c=>({...evaluateLiveReentry({account,reconciliation,ticker:c?.ticker,snapshot:c?.snapshot,entry:c?.entry,now}),ticker:tickerOk(c?.ticker)?c.ticker:null}));
   const sales=reconciliation.sales.map(({ticker,entry,exit,shares,pnl,opened,closed})=>({ticker,entry,exit,shares,pnl,opened,closed}));
   report={mode:'ACTIVE_RULE',status:'VERIFIED_SNAPSHOT_REVIEW',accountVerified:true,executionEnabled:false,checkedAt:new Date(now).toISOString(),blockedLatestScan:checks.filter(c=>c.blocked).length,symbols:FOCUS_SYMBOLS.map(t=>priceHistory(sales,t,now)),latestScan:checks};
   return structuredClone(report);
  }
 };
}


// Observation only: a broker-confirmed empty account can display its own
// independent price-memory baseline. Never promote a short/empty response to
// verified inception history or permit an order from this report.
export function observedLiveReentry(discovery,now=Date.now()){
 const d=discovery,reads=d?.brokerDiagnostics?.reads,history=reads?.get_pnl_trade_history;
 const base={...emptyReport(),symbols:FOCUS_SYMBOLS.map(ticker=>({ticker,lastExit:null,highestObserved:null,averageWinningHoldMinutes:null})),accountVerified:d?.accountVerified===true};
 if(!base.accountVerified)return {...base,status:'AWAITING_VERIFIED_AGENTIC_ACCOUNT'};
 const p=d.portfolioSnapshot;
 if(d.portfolioRead!=='VERIFIED_READ_ONLY'||!fresh(Date.parse(p?.checkedAt),now,120000))return {...base,status:'BROKER_SNAPSHOT_STALE'};
 const observed=supervisedBrokerState(d,now);
 if(observed.brokerState&&observed.brokerState.state.trades.length){const sales=observed.brokerState.state.trades;return {...base,mode:'BROKER_HISTORY_REVIEW',status:'OBSERVED_ROUND_TRIPS_RECONCILED',checkedAt:p.checkedAt,observedSales:sales.length,symbols:FOCUS_SYMBOLS.map(t=>priceHistory(sales,t,now))};}
 const shadow=initialShadowBrokerState(d,now);
 if(!shadow||history?.contract?.accountMatches!==true||history.contract.cursorState!=='END'||reads?.get_equity_orders?.contract?.completeCollection!==true||reads.get_equity_orders.contract.accountMatches!==true||d.brokerDiagnostics?.positionSnapshot?.status!=='READ_ONLY_NORMALIZED'||d.brokerDiagnostics.positionSnapshot.positions.length!==0)return {...base,status:'AWAITING_VERIFIED_AGENTIC_HISTORY'};
 return {...base,mode:'SHADOW_MONITORING',status:'EMPTY_ACCOUNT_OBSERVED',checkedAt:p.checkedAt,observedSales:0,symbols:FOCUS_SYMBOLS.map(ticker=>priceHistory([],ticker,now))};
}
