import {reconcileBrokerCash} from './live-broker-cash.mjs';
// Safe diagnostics only. No broker methods are invoked here. A field name is
// evidence of a possible contract, not proof of usable settled cash or funds.
const fields=v=>Object.keys(v&&typeof v==='object'&&!Array.isArray(v)?v:{}).filter(k=>/^[a-z][a-z_]{0,49}$/.test(k)).sort().slice(0,80);
const type=v=>v===null?'null':Array.isArray(v)?'array':typeof v;
const shape=v=>({type:type(v),...(type(v)==='object'?{fields:fields(v)}:{})});
const moneyCents=v=>{if(typeof v!=='string'||!/^\d{1,10}(?:\.\d{1,12})?$/.test(v))return null;const n=Number(v)*100;return Number.isSafeInteger(Math.round(n))&&Math.abs(n-Math.round(n))<1e-6?Math.round(n):null};
const knownTypes=new Set(['cash','margin','limited_margin']);
export function brokerPreflight({account,portfolio,tools=[],diagnostics,ledgerEvidence,checkedAt,now=Date.now()}={}){
 const data=portfolio?.structuredContent?.data;
 const cashAccount=account?.type==='cash';
 const nonBorrowingAccount=cashAccount||account?.type==='limited_margin';
 const accountType=knownTypes.has(account?.type)?account.type:'UNKNOWN';
 const readCandidates=tools.map(t=>t?.name).filter(n=>typeof n==='string'&&/^get_[a-z_]{1,60}$/.test(n)&&/(cash|settle|fund|transfer|transaction|deposit|withdraw|balance|account|portfolio)/.test(n)).sort();
 const summary=Object.fromEntries([...new Set(readCandidates)].slice(0,40).map(name=>{const rows=tools.filter(t=>t.name===name),s=rows.length===1?rows[0].inputSchema:null;return [name,{available:rows.length===1,required:Array.isArray(s?.required)?s.required.filter(k=>/^[a-z][a-z_]{0,49}$/.test(k)):[],properties:fields(s?.properties)}]}));
 const reads=diagnostics?.reads;
 const cashReconciliation=reconcileBrokerCash({account,portfolio,ledgerEvidence,checkedAt,now});
 const reconciled=cashReconciliation.status==='RECONCILED_NORMALIZED_EVIDENCE';
 const blockers=[];
 if(!nonBorrowingAccount)blockers.push('NON_BORROWING_ACCOUNT_NOT_VERIFIED');
 if(!data)blockers.push('PORTFOLIO_RESPONSE_UNAVAILABLE');
 // The observed broker payload contains cash and buying power, but the exact
 // source for verified settled cash and external movements is not established.
 if(!reconciled)blockers.push('SETTLED_CASH_CONTRACT_UNVERIFIED','EXTERNAL_CASH_LEDGER_UNVERIFIED');
 blockers.push('NONEMPTY_ORDER_AND_FILL_CONTRACT_UNVERIFIED','AUTOMATIC_EXECUTION_NOT_ARMED');
 const cashCents=moneyCents(data?.cash),unleveragedBuyingPowerCents=moneyCents(data?.buying_power?.unleveraged_buying_power),unsettledCents=moneyCents(account?.unsettled_funds),pendingDepositCents=moneyCents(data?.pending_deposits);
 const capitalObservation={configuredInitialBaseCents:100000,plannedMaximumPerPurchaseCents:30000,minimumNetSaleProfitCents:100,profitReservePercent:100,cashCents,unleveragedBuyingPowerCents,unsettledCents,pendingDepositCents,pendingDepositShape:shape(data?.pending_deposits),settledCashVerified:reconciled,externalCashLedgerVerified:reconciled};
 return {status:'BLOCKED',executionEnabled:false,accountType,cashAccount,nonBorrowingAccount,cashReconciliation,capitalObservation,accountUnsettledFundsShape:shape(account?.unsettled_funds),portfolioFields:fields(data),buyingPowerFields:fields(data?.buying_power),portfolioCashShape:shape(data?.cash),settledCashShape:shape(data?.settled_cash),readCandidates:summary,orderCollection:reads?.get_equity_orders?.collections??[],positionCollection:reads?.get_equity_positions?.collections??[],tradeCollection:reads?.get_pnl_trade_history?.collections??[],blockers};
}

