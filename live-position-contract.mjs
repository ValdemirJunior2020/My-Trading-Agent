// Read-only broker positions. Account scope is established by the authenticated
// get_equity_positions request, not a browser parameter. No assumed cost/fee basis.
import {orderMicros} from './live-order-contract.mjs';
const ticker=/^[A-Z][A-Z0-9.\-]{0,11}$/;
export function normalizeBrokerPositions(result,accountNumber){
 const d=result?.structuredContent?.data;
 if(result?.isError||!d||typeof accountNumber!=='string'||!accountNumber||d.account_number!==undefined&&d.account_number!==accountNumber)return {status:'UNVERIFIED',positions:[]};
 const keys=['positions','results'].filter(k=>Array.isArray(d[k]));
 if(keys.length!==1||d.next_cursor!=null&&d.next_cursor!==''||d.next!=null&&d.next!==''||d.has_more===true)return {status:'INCOMPLETE',positions:[]};
 const seen=new Set(),positions=[];
 for(const p of d[keys[0]]){
  if(typeof p?.symbol!=='string'||!ticker.test(p.symbol)||seen.has(p.symbol)||p.type!=='long'||p.account_number!==undefined&&p.account_number!==accountNumber)return {status:'UNVERIFIED',positions:[]};
  seen.add(p.symbol);const q=orderMicros(p.quantity),available=orderMicros(p.shares_available_for_sells),held=orderMicros(p.shares_held_for_sells),other=orderMicros(p.shares_held_for_options_events),average=orderMicros(p.average_buy_price);
  if(q===null||available===null||held===null||other===null||average===null||q>0n&&average<=0n||available+held+other>q)return {status:'UNVERIFIED',positions:[]};
  if(q===0n)continue;
  positions.push({ticker:p.symbol,quantity:p.quantity,availableQuantity:p.shares_available_for_sells,averageBuyPrice:p.average_buy_price,blockedForFullSale:available!==q,costBasisVerified:false});
 }
 return {status:'READ_ONLY_NORMALIZED',positions};
}
