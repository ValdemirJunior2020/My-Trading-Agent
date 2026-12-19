// Broker preview only. This module cannot submit or cancel an order.
const EXPECTED=['account_number','symbol','side','type','dollar_amount','time_in_force','market_hours'];
export function reviewSchemaMatches(schema){
 return schema?.type==='object'&&Array.isArray(schema.required)&&schema.required.every(k=>EXPECTED.includes(k))&&['symbol','side','type'].every(k=>schema.required.includes(k))&&EXPECTED.every(k=>schema.properties?.[k]?.type==='string');
}
export async function previewOnly(client,tools,account){
 const matches=tools.filter(t=>t.name==='review_equity_order');
 if(matches.length!==1||!reviewSchemaMatches(matches[0].inputSchema))return {status:'SCHEMA_REVIEW_REQUIRED',executionEnabled:false};
 if(!account||account.agentic_allowed!==true||account.brokerage_account_type!=='individual'||account.management_type!=='self_directed'||account.state!=='active'||account.deactivated!==false||account.permanently_deactivated!==false||typeof account.account_number!=='string')return {status:'ACCOUNT_BLOCKED',executionEnabled:false};
 // Official read-only review; $1 VOO fixture, not a trading signal or order.
 const request={account_number:account.account_number,symbol:'VOO',side:'buy',type:'market',dollar_amount:'1.00',time_in_force:'gfd',market_hours:'regular_hours'};
 try{
  const response=await client.callTool({name:'review_equity_order',arguments:request},undefined,{timeout:15000});
  if(!response||response.isError||(!response.structuredContent&&!response.content?.length))return {status:'BROKER_REVIEW_UNAVAILABLE',executionEnabled:false};
  const keys=v=>Object.keys(v&&typeof v==='object'&&!Array.isArray(v)?v:{}).filter(k=>/^[a-z][a-z_]{0,49}$/.test(k)).slice(0,60).sort();
  const d=response.structuredContent?.data;const checks=d?.order_checks;
  return {status:'REVIEW_RESPONSE_RECEIVED',customerApprovalRequired:typeof d?.customer_approval_required==='boolean'?d.customer_approval_required:null,orderCheckState:checks&&typeof checks==='object'&&!Array.isArray(checks)?Object.keys(checks).length?'NONEMPTY':'EMPTY':'UNKNOWN',quoteFields:keys(d?.quote_data),fixture:{symbol:'VOO',side:'buy',notional:1},rootFields:keys(response.structuredContent),dataFields:keys(response.structuredContent?.data),executionEnabled:false};
 }catch{return {status:'BROKER_REVIEW_UNAVAILABLE',executionEnabled:false}}
}

// A preview proves only the approval flag for the reviewed order. Actual
// orders must still pass their own matching broker review.
export function approvalStatus(preview,now=Date.now()){
 const age=now-Date.parse(preview?.checkedAt);
 const known=Number.isFinite(age)&&age>=0&&age<=300000&&typeof preview?.customerApprovalRequired==='boolean';
 if(!known)return {status:'UNKNOWN',message:'Robinhood trade approval status unavailable; run --live-preview-test and refresh the account.',checkedAt:preview?.checkedAt??null};
 return {status:preview.customerApprovalRequired?'ON':'OFF',message:preview.customerApprovalRequired?'Robinhood trade approval is ON, turn it off in MCP Agent settings > Safety Controls':'Robinhood trade approval OFF, ready for per-order review',checkedAt:preview.checkedAt};
}
