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
  if(typeof p?.symbol!=='string'||!ticker.test(p.symbol)||seen.has(p.symbol)||!(typeof p.type==='string'&&p.type.toLowerCase()==='long')||p.account_number!==undefined&&p.account_number!==accountNumber)return {status:'UNVERIFIED',positions:[]};
  seen.add(p.symbol);const q=orderMicros(p.quantity),available=orderMicros(p.shares_available_for_sells),held=orderMicros(p.shares_held_for_sells),other=orderMicros(p.shares_held_for_options_events),average=orderMicros(p.average_buy_price);
  if(q===null||available===null||held===null||other===null||average===null||q>0n&&average<=0n||available+held+other>q)return {status:'UNVERIFIED',positions:[]};
  if(q===0n)continue;
  positions.push({ticker:p.symbol,quantity:p.quantity,availableQuantity:p.shares_available_for_sells,averageBuyPrice:p.average_buy_price,blockedForFullSale:available!==q,costBasisVerified:false});
 }
 return {status:'READ_ONLY_NORMALIZED',positions};
}

// Read-only diagnostics. Unknown types remain unknown, never promoted to long.
export function positionTypeDiagnostic(result,accountNumber){
 const d=result?.structuredContent?.data,rows=d?.positions??d?.results;
 if(result?.isError||!Array.isArray(rows)||!accountNumber||d.next||d.next_cursor||d.has_more||[d,...rows].some(r=>r.account_number!==undefined&&r.account_number!==accountNumber))return {status:'UNVERIFIED',positions:[],message:'Position read incomplete or unverified.'};
 const decimal=v=>orderMicros(v)===null?'unverified':v;
 const positions=rows.filter(r=>orderMicros(r.quantity)!==0n).map(r=>({type:typeof r.type==='string'&&/^[a-zA-Z_]{1,24}$/.test(r.type)?r.type:'[unrecognized/redacted]',quantity:decimal(r.quantity),shares_available_for_sells:decimal(r.shares_available_for_sells),shares_held_for_sells:decimal(r.shares_held_for_sells)}));
 return {status:positions.length?'OPEN_POSITIONS':'NO_OPEN_POSITION',positions,message:positions.length?'Broker position type and share availability (read only).':'No open position. Confirm the broker type when a position exists.'};
}
