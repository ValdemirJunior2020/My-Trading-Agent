// Reuse the existing Fresh Start engine on a disposable, independently
// broker-derived state. Never copy paper holdings, model fills or paper profits
// into the real journal. Only a single proposed limit intent leaves this function.
import {LIVE_MIN_NET_PROFIT,liveTrailingExit} from './live-profit-policy.mjs';
import {automaticStep} from './auto-paper.mjs';
import {positions,invested} from './portfolio.mjs';
import {originalEntrySymbols} from './original-focus.mjs';
import {liveMarketSession,sessionIdentity} from './live-market-session.mjs';
const isMoney=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const validDecimal=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const roundDown=(n,scale)=>Math.floor(n*scale+1e-9)/scale;
export function planFreshIntent({brokerState,config,quotes={},snapshots={},symbols=[],wholeOnlySymbols=brokerState?.wholeOnlySymbols??[],now=Date.now()}={}){
 const block=reason=>({status:'BLOCKED',reason,candidate:null});
 if(!brokerState||brokerState.source!=='BROKER_DERIVED'||!isMoney(brokerState.fundedBase)||brokerState.fundedBase<=0||!isMoney(brokerState.cash)||!isMoney(brokerState.realized)||!brokerState.state||!config||!Array.isArray(brokerState.state.trades)||!Array.isArray(positions(brokerState.state)))return block('Independent broker ledger unavailable');
 const session=liveMarketSession(now,brokerState.nonRegularEnabled===true);if(!session.open)return {status:'MARKET_CLOSED',candidate:null};
 const extended=session.marketHours!=='regular_hours';
 if(extended){
  const id=sessionIdentity(session),same=q=>q?.marketHours===session.marketHours&&q?.sessionIdentity===id&&Math.min(q.quoteTime,q.bidTime,q.askTime)>=session.segmentStart;
  quotes=Object.fromEntries(Object.entries(quotes).filter(([,q])=>same(q)));
  snapshots=Object.fromEntries(Object.entries(snapshots).filter(([,q])=>same(q)));
  wholeOnlySymbols=[...new Set([...wholeOnlySymbols,...symbols])];
  if(brokerState.positions?.some(p=>!Number.isInteger(p.shares)))return block('Fractional holding awaits regular hours');
 }else if(brokerState.nonRegularEnabled===true){
  quotes=Object.fromEntries(Object.entries(quotes).filter(([,q])=>q?.marketHours===undefined));
  snapshots=Object.fromEntries(Object.entries(snapshots).filter(([,q])=>q?.marketHours===undefined));
 }
 const s=structuredClone(brokerState.state),base=brokerState.fundedBase;
 const live=brokerState.verifiedForExecution===true;
 const original=positions(s);if(original.some(p=>p.source!=='AUTO PAPER'||!validDecimal(p.entry)||!validDecimal(p.shares)||!validDecimal(p.stop)||!validDecimal(p.target)||!isMoney(p.friction)||!isMoney(p.fees)))return block('Normalized holding economics unavailable');
 const reserve=brokerState.realized;const cap=Math.min(roundDown(base*.30,100),Math.max(0,brokerState.cash-reserve-(live?(brokerState.feeBuffer??0):0)),brokerState.purchaseLimit===undefined?Infinity:Math.max(0,brokerState.purchaseLimit-(brokerState.feeBuffer??0)));
 // Keep the risk balance separate from the stricter purchase cash ceiling.
 // This is a disposable ledger; the actual order gateway still checks cash.
 const riskCash=live&&brokerState.riskCash!==undefined?brokerState.riskCash:brokerState.cash;
 if(!isMoney(riskCash))return block('Verified risk balance unavailable');
 s.balance=riskCash+invested(s);s.session={config:{...structuredClone(config),mode:'automatic',budget:base,maxTrade:cap,maxPositions:brokerState.maximumPositions??config.maxPositions,holdMinProfit:live?LIVE_MIN_NET_PROFIT:1,holdLosers:true,closeAtEnd:false,stopAtGoal:false,trailingProfit:false,earlyProfit:0,...(extended?{start:session.start,end:session.end}: {})}};s.events=[];
 if(!s.automation||!validDecimal(s.automation.peak??0))return block('Verified risk state unavailable');
 s.automation={...s.automation,armed:true,exitRequested:false};
 const before=s.trades.length;
 const eligible=originalEntrySymbols(extended?[]:symbols,session.date).filter(t=>!wholeOnlySymbols.includes(t)||Number(snapshots[t]?.ask)<=cap);

 // Identical paper signal/exit engine. The paper vault assumes a $2,000 base;
 // the live reserve is instead imposed above and independently rechecked by the gateway.
 automaticStep(s,{now,quotes,snapshots,symbols:eligible,exitOnly:extended,strategy:'hold-until-profit',holdProfitExit:live?liveTrailingExit:null,riskBudget:2000,enforcePriceMemory:true,enforceProfitVault:false,...(extended?{executionSession:session}:{})});
 const close=s.trades.slice(before)[0],open=positions(s).find(p=>!original.some(x=>x.ticker===p.ticker));
 if(extended&&!close)return {status:'WAIT',reason:original.length?(s.automation.status==='EXIT WAIT'?'SELL ONLY: '+s.automation.reason:'SELL ONLY: waiting for verified profitable trailing exit'):'SELL ONLY: no holdings; new purchases blocked',candidate:null};
 const p=close??open;if(!p)return {status:'WAIT',reason:live&&original.length&&s.automation.status==='HOLD'?`HOLD: waiting for durable $1 peak activation and 30% giveback at or above the $${LIVE_MIN_NET_PROFIT.toFixed(2)} net floor`:s.automation.reason,candidate:null};
 const side=close?'SELL':'BUY',price=roundDown(close?p.exit:p.entry,100),quantity=close?Math.round(p.shares*1000000)/1000000:wholeOnlySymbols.includes(p.ticker)?Math.floor(p.shares):roundDown(p.shares,1000000);
 if(!validDecimal(price)||!validDecimal(quantity)){
  if(!close&&wholeOnlySymbols.includes(p.ticker))return planFreshIntent({brokerState,config,quotes,snapshots,symbols:symbols.filter(t=>t!==p.ticker),wholeOnlySymbols,now});
  return block('Invalid proposed limit');
 }
 const token=close?Math.floor(now/300000):p.signalTime;
 if(!Number.isFinite(token))return block('Missing signal timestamp');
 return {status:'INTENT_ONLY',candidate:{ticker:p.ticker,side,quantity:!close&&wholeOnlySymbols.includes(p.ticker)?String(quantity):quantity.toFixed(6),limitPrice:price.toFixed(2),signalKey:`${side}-${token}`,...(extended?{marketHours:session.marketHours,sessionIdentity:sessionIdentity(session)}:{}),...(live?(close?{exitReason:close.reason}:{stopPrice:p.stop.toFixed(6),...(wholeOnlySymbols.includes(p.ticker)?{wholeShare:true}:{})}):{})},reason:close?(live?'Fresh Start trailing net profit exit':'Fresh Start minimum net profit exit'):'Fresh Start completed-bar entry'};
}
// Initial account observation is suitable ONLY for a shadow plan. It is not
// settlement verification, an external-funding ledger, or an order authorization.
export function initialShadowBrokerState(discovery,now=Date.now()){
 const d=discovery,p=d?.portfolioSnapshot,r=d?.brokerDiagnostics?.reads?.get_realized_pnl?.pnlSnapshot,b=d?.preflight?.capitalObservation;
 const fresh=t=>Number.isFinite(Date.parse(t))&&Date.parse(t)<=now&&now-Date.parse(t)<=120000;
 const empty=(name,collection)=>{const r=d?.brokerDiagnostics?.reads?.[name];return r?.status!=='FAILED'&&r?.status!=='SCHEMA_REVIEW_REQUIRED'&&r?.contract?.accountMatches!==false&&r?.contract?.completeCollection!==false&&r?.contract?.cursorState!=='MORE'&&r?.collections?.filter(c=>c.name===collection).length===1&&r.collections.some(c=>c.name===collection&&c.count===0)};
 if(d?.accountVerified!==true||d.portfolioRead!=='VERIFIED_READ_ONLY'||d.preflight?.nonBorrowingAccount!==true||!fresh(p?.checkedAt)||!fresh(r?.checkedAt)||r?.realized!==0||r?.tradeCount!==0||b?.configuredInitialBaseCents!==100000||p.totalValue!==1000||p.cash!==1000||p.equityValue!==0||!empty('get_equity_orders','orders')||!empty('get_equity_positions','positions')||!empty('get_pnl_trade_history','trades'))return null;
 return {source:'BROKER_DERIVED',shadowOnly:true,fundedBase:1000,cash:1000,realized:0,state:{balance:1000,positions:[],trades:[],events:[],automation:{armed:true,peak:1000,startBalance:1000,lastSignal:{}}}};
}
