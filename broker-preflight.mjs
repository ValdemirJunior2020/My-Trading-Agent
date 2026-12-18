// Safe diagnostics only. No broker methods are invoked here. A field name is
// evidence of a possible contract, not proof of usable settled cash or funds.
const fields=v=>Object.keys(v&&typeof v==='object'&&!Array.isArray(v)?v:{}).filter(k=>/^[a-z][a-z_]{0,49}$/.test(k)).sort().slice(0,80);
const type=v=>v===null?'null':Array.isArray(v)?'array':typeof v;
const shape=v=>({type:type(v),...(type(v)==='object'?{fields:fields(v)}:{})});
const knownTypes=new Set(['cash','margin','limited_margin']);
export function brokerPreflight({account,portfolio,tools=[],diagnostics}={}){
 const data=portfolio?.structuredContent?.data;
 const cashAccount=account?.type==='cash';
 const accountType=knownTypes.has(account?.type)?account.type:'UNKNOWN';
 const readCandidates=tools.map(t=>t?.name).filter(n=>typeof n==='string'&&/^get_[a-z_]{1,60}$/.test(n)&&/(cash|settle|fund|transfer|transaction|deposit|withdraw|balance|account|portfolio)/.test(n)).sort();
 const summary=Object.fromEntries([...new Set(readCandidates)].slice(0,40).map(name=>{const rows=tools.filter(t=>t.name===name),s=rows.length===1?rows[0].inputSchema:null;return [name,{available:rows.length===1,required:Array.isArray(s?.required)?s.required.filter(k=>/^[a-z][a-z_]{0,49}$/.test(k)):[],properties:fields(s?.properties)}]}));
 const reads=diagnostics?.reads;
 const blockers=[];
 if(!cashAccount)blockers.push('CASH_ACCOUNT_NOT_VERIFIED');
 if(!data)blockers.push('PORTFOLIO_RESPONSE_UNAVAILABLE');
 // The observed broker payload contains cash and buying power, but the exact
 // source for verified settled cash and external movements is not established.
 blockers.push('SETTLED_CASH_CONTRACT_UNVERIFIED','EXTERNAL_CASH_LEDGER_UNVERIFIED','NONEMPTY_ORDER_AND_FILL_CONTRACT_UNVERIFIED','AUTOMATIC_EXECUTION_NOT_ARMED');
 return {status:'BLOCKED',executionEnabled:false,accountType,cashAccount,accountUnsettledFundsShape:shape(account?.unsettled_funds),portfolioFields:fields(data),buyingPowerFields:fields(data?.buying_power),portfolioCashShape:shape(data?.cash),settledCashShape:shape(data?.settled_cash),readCandidates:summary,orderCollection:reads?.get_equity_orders?.collections??[],positionCollection:reads?.get_equity_positions?.collections??[],tradeCollection:reads?.get_pnl_trade_history?.collections??[],blockers};
}
