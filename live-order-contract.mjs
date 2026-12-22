// Robinhood equity order response adapter. Strict field/identity checks; no
// network access, no assumed fills, no fallback based only on ticker/time.
// Broker response layout: data.order (submission), data.orders (status read).
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
export function orderMicros(v){if(typeof v!=='string'||!/^\d{1,10}(?:\.\d{1,6})?$/.test(v))return null;const [a,b='']=v.split('.');return BigInt(a)*1000000n+BigInt(b.padEnd(6,'0'))}
// Broker may serialize an explicit zero fee as a JSON number.
export const feeDecimal=v=>v===0?'0':v;
export const brokerRejection=(value,accountNumber='')=>{
 const texts=[];
 function walk(v,depth=0,inside=false){if(depth>4||texts.length>=12||v==null)return;if(typeof v==='string'){texts.push(v);return}if(Array.isArray(v)){v.slice(0,12).forEach(x=>walk(x,depth+1,inside));return}if(typeof v==='object')for(const [key,x] of Object.entries(v)){if(!/(?:account|token|secret|credential|ref_id|order_id|execution_id)/i.test(key)&&(inside||/(?:message|reason|detail|error|warning|check|reject|text|description|fraction|code)/i.test(key)))walk(x,depth+1,true)}}
 walk(value);let msg=texts.join(' | ').replace(/[\r\n\t]/g,' ').slice(0,1000);
 if(accountNumber)msg=msg.split(accountNumber).join('[account]');
 return msg.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,'[id]').replace(/\b\d{8,}\b/g,'[id]')||null;
};
const sameDecimal=(a,b)=>orderMicros(a)!==null&&orderMicros(a)===orderMicros(b);
const active=new Set(['queued','unconfirmed','confirmed','pending','partially_filled','pending_cancel','pending_review','new','open']);
const cancelled=new Set(['canceled','cancelled','expired']);
const known=s=>active.has(s)||cancelled.has(s)||s==='filled'||s==='rejected'||s==='failed';
const accountMatches=(o,a)=>o.account_number===undefined||o.account_number===a;
const safeFields=new Set('data order id order_id ref_id symbol side type state quantity price limit_price dollar_based_amount dollar_amount created_at executions cumulative_quantity agent_initiated account_number fees status'.split(' '));
function placement(result){
 const d=result?.structuredContent?.data;
 const o=d?.order??d;
 const ids=[o?.id,o?.order_id,d?.order_id].filter(v=>v!=null);
 return {d,o,ids,brokerOrderId:ids.length&&ids.every(v=>id(v)&&v===ids[0])?ids[0]:null};
}
export function placementShape(result,intent){
 const {d,o,ids}=placement(result);
 const fields=x=>Object.keys(x??{}).filter(k=>safeFields.has(k)).sort();
 return {dataFields:fields(d),orderFields:fields(o),orderIdReturned:ids.length>0,refReturned:o?.ref_id!=null,refMatched:o?.ref_id===intent.localId};
}
const market=i=>i.orderType==='market';
const dollarBuy=i=>market(i)&&i.side==='BUY'&&i.dollarAmount!==undefined;
const dollarMatches=(o,i)=>sameDecimal(o.dollar_based_amount??o.dollar_amount,i.dollarAmount);
export function normalizeAcknowledgment(result,intent,accountNumber){
 const {d,o,brokerOrderId}=placement(result);
 if(result?.isError||!brokerOrderId||!accountNumber||!accountMatches(d,accountNumber)||!accountMatches(o,accountNumber)||
    intent.marketHours&&o.market_hours!=null&&o.market_hours!==intent.marketHours||o.side!=null&&o.side!==intent.side.toLowerCase()||o.type!=null&&o.type!==(market(intent)?'market':'limit')||
    (!dollarBuy(intent)&&o.quantity!=null&&!sameDecimal(o.quantity,intent.quantity))||dollarBuy(intent)&&(o.dollar_based_amount!=null||o.dollar_amount!=null)&&!dollarMatches(o,intent)||o.state!=null&&!known(o.state)||
    o.symbol!=null&&o.symbol!==''&&o.symbol!==intent.ticker||!market(intent)&&[o.price,o.limit_price].some(p=>p!=null&&!sameDecimal(p,intent.limitPrice)))return null;
 // A placement ID only pins the future read. It is never evidence of a fill.
 return {brokerOrderId};
}
function economics(o,i){
 if(i.source==='MANUAL_BROKER_ORDER'&&(o.agent_initiated!==false||o.placed_agent!=='user'))return false;
 return (!i.marketHours||o.market_hours==null||o.market_hours===i.marketHours)&&o.symbol===i.ticker&&o.side===i.side.toLowerCase()&&o.type===(market(i)?'market':'limit')&&
   (dollarBuy(i)?dollarMatches(o,i):sameDecimal(o.quantity,i.quantity))&&(market(i)||sameDecimal(o.price,i.limitPrice));
}
export function brokerCandidates(result,intent,accountNumber,now,claimed=new Set()){
 if(auditBrokerOrders(result,accountNumber).status==='UNVERIFIED')return [];
 const matches=result.structuredContent.data.orders.filter(o=>{
  if(intent.brokerOrderId)return o.id===intent.brokerOrderId;
  const at=Date.parse(o.created_at);
  return o.agent_initiated===true&&economics(o,intent)&&typeof o.created_at==='string'&&
    Number.isFinite(at)&&at>=Date.parse(intent.createdAt)-15000&&at<=now+60000;
 });
 return matches.some(o=>claimed.has(o.id))?[]:matches;
}
export function normalizeBrokerOrder(result,intent,accountNumber,now=Date.now(),claimed){
 if(!id(intent?.localId)||!intent.quantity||!market(intent)&&!intent.limitPrice||!Number.isFinite(now))return null;
 const matches=brokerCandidates(result,intent,accountNumber,now,claimed);
 if(matches.length!==1||!economics(matches[0],intent))return null;
 const o=matches[0];
 const quantity=orderMicros(o.quantity),limit=orderMicros(intent.limitPrice),cumulative=orderMicros(o.cumulative_quantity),fees=o.fees==null?null:orderMicros(feeDecimal(o.fees));
 if(quantity===null||quantity<0n||quantity===0n&&!(dollarBuy(intent)&&['rejected','failed'].includes(o.state))||cumulative===null||(o.fees!=null&&fees===null)||cumulative>quantity||!Array.isArray(o.executions))return null;
 const ids=new Set();let filled=0n,feeTotal=0n,feeMissing=false;const executions=[];
 const created=Date.parse(intent.createdAt);if(!Number.isFinite(created))return null;
 for(const x of o.executions){const q=orderMicros(x?.quantity),p=orderMicros(x?.price),f=x?.fees==null?0n:orderMicros(feeDecimal(x.fees)),t=Date.parse(x?.timestamp);
  if(!id(x?.id)||ids.has(x.id)||q===null||q<=0n||p===null||p<=0n||f===null||!Number.isFinite(t)||t<created-15000||t>now+60000||!market(intent)&&(intent.side==='BUY'&&p>limit||intent.side==='SELL'&&p<limit))return null;
  ids.add(x.id);filled+=q;feeTotal+=f;if(x.fees==null&&fees!==0n)feeMissing=true;executions.push({id:x.id,quantity:x.quantity,price:x.price,fees:feeDecimal(x.fees)??'0',...(x.fees==null&&fees!==0n?{feeMissing:true}:{}),timestamp:x.timestamp});
 }
 if(filled!==cumulative||fees!==null&&!feeMissing&&feeTotal!==fees||fees!==null&&feeTotal>fees)return null;
 let status;if(o.state==='filled'){if(filled!==quantity)return null;status='FILLED'}else if(cancelled.has(o.state)){if(filled===quantity)return null;status='CANCELLED'}else if(['rejected','failed'].includes(o.state)){if(filled!==0n)return null;status='REJECTED'}else{if(filled===quantity||o.state==='partially_filled'&&filled===0n)return null;status=filled>0n?'PARTIAL':'SUBMITTED'}
 return {brokerOrderId:o.id,status,...(dollarBuy(intent)?{brokerQuantity:o.quantity}:{}),cumulativeQuantity:o.cumulative_quantity,fees:(Number(feeTotal)/1000000).toFixed(6),...(feeMissing?{feeMissing:true}:{}),...(o.fees!=null?{reportedOrderFees:feeDecimal(o.fees)}:{}),executions,...(status==='REJECTED'?{rejectionReason:brokerRejection(o,accountNumber)??'Broker rejected; reason not returned'}:{}),checkedAt:now};
}

// Account-scoped collection audit. No order IDs, unknown fields, or unproven
// execution economics escape. Nonempty terminal records do not prove fills.
export function manualOrderIntent(row,accountKey){
 if(row?.agent_initiated!==false||row.placed_agent!=='user'||!id(row.id)||!['filled','canceled','cancelled','expired','rejected','failed'].includes(row.state)||!['buy','sell'].includes(row.side)||!['market','limit'].includes(row.type)||!(/^[A-Z][A-Z0-9.]{0,11}$/.test(row.symbol??''))||!Number.isFinite(Date.parse(row.created_at))||orderMicros(row.quantity)===null||orderMicros(row.quantity)<=0n||row.type==='limit'&&!(orderMicros(row.price)>0n))return null;
 const amount=row.dollar_based_amount??row.dollar_amount;
 if(row.type==='market'&&row.side==='buy'&&amount!=null&&!(orderMicros(amount)>0n))return null;
 return {source:'MANUAL_BROKER_ORDER',accountKey,ticker:row.symbol,side:row.side.toUpperCase(),quantity:row.quantity,createdAt:row.created_at,brokerOrderId:row.id,...(row.type==='limit'?{limitPrice:row.price}:{orderType:'market',...(row.side==='buy'&&amount!=null?{dollarAmount:amount}:{})})};
}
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

// Historical close only. Never used to match a pending intent or authorize a sale.
export function verifiedClosure(result,buy,accountNumber,now=Date.now(),expectedId){
 if(buy?.side!=='BUY'||buy.status!=='FILLED'||!buy.executions?.length||
    auditBrokerOrders(result,accountNumber).status==='UNVERIFIED')return null;
 const rows=result.structuredContent.data.orders;
 const candidates=rows.filter(o=>(!expectedId||o.id===expectedId)&&o.symbol===buy.ticker&&o.side==='sell'&&o.state==='filled'&&
   sameDecimal(o.quantity,buy.quantity)&&o.id!==buy.brokerOrderId);
 if(candidates.length!==1)return null;
 const o=candidates[0];
 if(!['market','limit'].includes(o.type)||!sameDecimal(o.cumulative_quantity,buy.quantity)||
    !Array.isArray(o.executions)||!o.executions.length)return null;
 const lastBuy=Math.max(...buy.executions.map(x=>Date.parse(x.timestamp)));
 const ids=new Set(buy.executions.map(x=>x.id));
 let quantity=0n,fees=0n;
 const executions=[];
 for(const x of o.executions){
  const q=orderMicros(x?.quantity),p=orderMicros(x?.price),f=orderMicros(feeDecimal(x?.fees)),t=Date.parse(x?.timestamp);
  if(!id(x?.id)||ids.has(x.id)||!q||!p||f===null||!(t>lastBuy&&t<=now)||
     o.type==='limit'&&(!orderMicros(o.price)||p<orderMicros(o.price)))return null;
  ids.add(x.id);quantity+=q;fees+=f;
  executions.push({id:x.id,price:x.price,quantity:x.quantity,fees:feeDecimal(x.fees),timestamp:x.timestamp});
 }
 if(quantity!==orderMicros(buy.quantity)||fees!==orderMicros(feeDecimal(o.fees)))return null;
 return {source:'BROKER_CLOSURE',brokerOrderId:o.id,side:'SELL',ticker:buy.ticker,status:'FILLED',
  type:o.type,quantity:o.quantity,...(o.type==='limit'?{limitPrice:o.price}:{}),
  cumulativeQuantity:o.cumulative_quantity,fees:feeDecimal(o.fees),executions};
}
