// Robinhood equity order response adapter. Strict field/identity checks; no
// network access, no assumed fills, no fallback based only on ticker/time.
// Broker response layout: data.order (submission), data.orders (status read).
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
export function orderMicros(v){if(typeof v!=='string'||!/^\d{1,10}(?:\.\d{1,6})?$/.test(v))return null;const [a,b='']=v.split('.');return BigInt(a)*1000000n+BigInt(b.padEnd(6,'0'))}
const sameDecimal=(a,b)=>orderMicros(a)!==null&&orderMicros(a)===orderMicros(b);
const active=new Set(['queued','unconfirmed','confirmed','pending','partially_filled','pending_cancel','pending_review','new','open']);
const cancelled=new Set(['canceled','cancelled','expired']);
const known=s=>active.has(s)||cancelled.has(s)||s==='filled'||s==='rejected'||s==='failed';
const accountMatches=(o,a)=>o.account_number===undefined||o.account_number===a;
export function normalizeAcknowledgment(result,intent,accountNumber){
 const o=result?.structuredContent?.data?.order;
 if(result?.isError||!o||!id(o.id)||o.ref_id!==intent?.localId||!accountMatches(o,accountNumber)||o.side!==intent?.side?.toLowerCase()||o.type!=='limit'||!sameDecimal(o.quantity,intent?.quantity)||!known(o.state)||o.symbol!==undefined&&o.symbol!==''&&o.symbol!==intent.ticker||o.price!=null&&!sameDecimal(o.price,intent.limitPrice))return null;
 return {brokerOrderId:o.id,refId:o.ref_id};
}
export function normalizeBrokerOrder(result,intent,accountNumber,now=Date.now()){
 const d=result?.structuredContent?.data,rows=d?.orders;
 if(result?.isError||!Array.isArray(rows)||d.account_number!==undefined&&d.account_number!==accountNumber||d.next_cursor!=null&&d.next_cursor!==''||d.next!=null&&d.next!==''||d.has_more===true||!id(intent?.localId)||!intent.quantity||!intent.limitPrice||!Number.isFinite(now))return null;
 const matches=rows.filter(o=>o?.ref_id===intent.localId||intent.brokerOrderId&&o?.id===intent.brokerOrderId);
 if(matches.length!==1)return null;const o=matches[0];
 if(!id(o.id)||!accountMatches(o,accountNumber)||intent.brokerOrderId&&o.id!==intent.brokerOrderId||o.ref_id!==undefined&&o.ref_id!==intent.localId||o.symbol!==intent.ticker||o.side!==intent.side.toLowerCase()||o.type!=='limit'||!sameDecimal(o.quantity,intent.quantity)||!sameDecimal(o.price,intent.limitPrice)||!known(o.state))return null;
 const quantity=orderMicros(o.quantity),limit=orderMicros(intent.limitPrice),cumulative=orderMicros(o.cumulative_quantity),fees=o.fees==null?null:orderMicros(o.fees);
 if(quantity===null||quantity<=0n||cumulative===null||(o.fees!=null&&fees===null)||cumulative>quantity||!Array.isArray(o.executions))return null;
 const ids=new Set();let filled=0n,feeTotal=0n,feeMissing=o.fees==null;const executions=[];
 const created=Date.parse(intent.createdAt);if(!Number.isFinite(created))return null;
 for(const x of o.executions){const q=orderMicros(x?.quantity),p=orderMicros(x?.price),f=x?.fees==null?0n:orderMicros(x.fees),t=Date.parse(x?.timestamp);
  if(!id(x?.id)||ids.has(x.id)||q===null||q<=0n||p===null||p<=0n||f===null||!Number.isFinite(t)||t<created-300000||t>now||intent.side==='BUY'&&p>limit||intent.side==='SELL'&&p<limit)return null;
  ids.add(x.id);filled+=q;feeTotal+=f;if(x.fees==null)feeMissing=true;executions.push({id:x.id,quantity:x.quantity,price:x.price,fees:x.fees??'0',...(x.fees==null?{feeMissing:true}:{}),timestamp:x.timestamp});
 }
 if(filled!==cumulative||fees!==null&&!feeMissing&&feeTotal!==fees||fees!==null&&feeTotal>fees)return null;
 let status;if(o.state==='filled'){if(filled!==quantity)return null;status='FILLED'}else if(cancelled.has(o.state)){if(filled===quantity)return null;status='CANCELLED'}else if(['rejected','failed'].includes(o.state)){if(filled!==0n)return null;status='REJECTED'}else{if(filled===quantity||o.state==='partially_filled'&&filled===0n)return null;status=filled>0n?'PARTIAL':'SUBMITTED'}
 return {brokerOrderId:o.id,refId:intent.localId,status,cumulativeQuantity:o.cumulative_quantity,fees:(Number(feeTotal)/1000000).toFixed(6),...(feeMissing?{feeMissing:true}:{}),...(o.fees!=null?{reportedOrderFees:o.fees}:{}),executions,checkedAt:now};
}

// Account-scoped collection audit. No order IDs, unknown fields, or unproven
// execution economics escape. Nonempty terminal records do not prove fills.
export function auditBrokerOrders(result,accountNumber){
 const d=result?.structuredContent?.data,rows=d?.orders;
 const block=()=>({status:'UNVERIFIED',activeCount:null,terminalCount:null});
 if(result?.isError||typeof accountNumber!=='string'||!accountNumber||!Array.isArray(rows)||!accountMatches(d,accountNumber)||d.next_cursor!=null&&d.next_cursor!==''||d.next!=null&&d.next!==''||d.has_more===true)return block();
 const ids=new Set();let activeCount=0,terminalCount=0;
 for(const o of rows){
  if(!o||!id(o.id)||ids.has(o.id)||!accountMatches(o,accountNumber)||!known(o.state))return block();
  ids.add(o.id);if(active.has(o.state))activeCount++;else terminalCount++;
 }
 return {status:activeCount?'OPEN_ORDERS_PRESENT':'COMPLETE_EMPTY_OR_TERMINAL',activeCount,terminalCount};
}
