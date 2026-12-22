// Estimate clock skew only from the authenticated MCP HTTP Date header on a
// read-only tools/call, never from the quote's potentially delayed trade time.
const safeReads=new Set(['get_accounts','get_portfolio','get_equity_positions','get_equity_orders','get_realized_pnl']);
const observations=new WeakMap();
export function clockFetch(client,fetchImpl=globalThis.fetch,clock=Date.now){
 return async (input,init)=>{
  let read=false;
  try{const body=JSON.parse(init?.body??'null');read=body?.method==='tools/call'&&safeReads.has(body?.params?.name)}catch{}
  const before=clock(),response=await fetchImpl(input,init),after=clock();
  if(read&&response.ok){
   const header=response.headers.get('date'),server=Date.parse(header??'');
   if(Number.isFinite(server)&&after>=before&&after-before<=5000){
    // HTTP Date is whole-second precision; midpoint compensates network RTT.
    observations.set(client,{offsetMs:Math.round((before+after)/2-server),uncertaintyMs:Math.ceil((after-before)/2)+1000,checkedAt:after,source:'MCP_HTTP_DATE'});
   }
  }
  return response;
 };
}
export function liveClockStatus(client,now=Date.now()){
 const s=observations.get(client);
 if(!s||now<s.checkedAt||now-s.checkedAt>120000)return {status:'UNVERIFIED',buyAllowed:false,reason:'Broker clock not verified; new live buys blocked.'};
 const magnitude=Math.abs(s.offsetMs),blocked=magnitude>15000;
 return {...s,status:blocked?'BLOCKED':magnitude>3000?'WARNING':'OK',buyAllowed:!blocked,reason:blocked?'Broker clock differs by more than 15 seconds; new live buys blocked.':magnitude>3000?'Broker clock differs by more than 3 seconds; synchronize Windows time.':'Broker clock check passed.'};
}
