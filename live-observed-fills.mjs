// Rebuild observational fills directly from the authenticated get_equity_orders
// collection, including manual orders without a Lion reservation/ref_id.
// No submission, assumed fill, inferred fee, or paper record is accepted.
import {orderMicros,feeDecimal} from './live-order-contract.mjs';
const validId=v=>typeof v==='string'&&v.length>0&&v.length<=256;
const symbol=/^[A-Z][A-Z0-9.\-]{0,11}$/;
const active=new Set(['queued','unconfirmed','confirmed','pending','partially_filled','pending_cancel','pending_review','new','open']);
const terminal=new Set(['filled','canceled','cancelled','expired','rejected','failed']);
export function observeBrokerFills({result,accountNumber,now=Date.now()}={}){
 const d=result?.structuredContent?.data,rows=d?.orders,checkedAt=new Date(now).toISOString();
 const fail=reason=>({status:'UNVERIFIED',reason,checkedAt,fillCount:null,fills:[],executionEnabled:false});
 if(result?.isError||!validId(accountNumber)||!Array.isArray(rows)||d.account_number!==undefined&&d.account_number!==accountNumber||d.next_cursor!=null&&d.next_cursor!==''||d.next!=null&&d.next!==''||d.has_more===true)return fail('Incomplete or foreign equity order collection');
 const orders=new Set(),executions=new Set(),fills=[];
 for(const o of rows){
  if(!o||!validId(o.id)||orders.has(o.id)||o.account_number!==undefined&&o.account_number!==accountNumber||!active.has(o.state)&&!terminal.has(o.state))return fail('Unknown or duplicate broker order');
  orders.add(o.id);
  const cumulative=orderMicros(o.cumulative_quantity);
  if(cumulative===null||!Array.isArray(o.executions)||['rejected','failed'].includes(o.state)&&cumulative!==0n)return fail('Missing or invalid cumulative fill quantities');
  if(cumulative===0n&&o.executions.length===0){if(o.state==='filled'||o.state==='partially_filled')return fail('Filled order has no executions');continue}
  if(!symbol.test(o.symbol??'')||!['buy','sell'].includes(o.side))return fail('Execution symbol or side unavailable');
  const requested=orderMicros(o.quantity);
  if(requested!==null&&(cumulative>requested||o.state==='filled'&&cumulative!==requested))return fail('Cumulative quantity disagrees with order');
  let total=0n;
  for(const x of o.executions){
   const q=orderMicros(x?.quantity),p=orderMicros(x?.price),f=orderMicros(feeDecimal(x?.fees)),t=Date.parse(x?.timestamp);
   if(!validId(x?.id)||executions.has(x.id)||q===null||q<=0n||p===null||p<=0n||!Number.isFinite(t)||t>now)return fail('Missing, duplicate or invalid execution detail');
   executions.add(x.id);total+=q;
   fills.push({ticker:o.symbol,side:o.side.toUpperCase(),quantity:x.quantity,price:x.price,fees:f===null?null:feeDecimal(x.fees),at:x.timestamp});
  }
  if(total!==cumulative)return fail('Execution quantities do not match cumulative fill');
 }
 fills.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
 return {status:'BROKER_FILLS_OBSERVED',checkedAt,fillCount:fills.length,feesComplete:fills.every(f=>f.fees!==null),fills,executionEnabled:false};
}
