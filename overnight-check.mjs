// Read-only feasibility check. This module never places or cancels an order.
// Quote normalization is also reused by the explicitly opted-in live adapter.
import {normalizeQuote,payload} from './robinhood-data.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

export function normalizeNonRegularQuote(data,ticker,now=Date.now()){
 const q=data?.results?.find(row=>row.quote?.symbol===ticker)?.quote;
 if(!q)throw Error('Missing non-regular quote');
 // Reuse the same independent 90-second trade/bid/ask freshness checks.
 return normalizeQuote({results:[{quote:{...q,last_trade_price:q.last_non_reg_trade_price,
  venue_last_trade_time:q.venue_last_non_reg_trade_time}}]},ticker,now);
}
function quoteDiagnostic(data,ticker,now=Date.now()){
 const q=data?.results?.find(row=>row.quote?.symbol===ticker)?.quote;
 const age=at=>Number.isFinite(Date.parse(at))?now-Date.parse(at):null;
 const times={regularTradeAgeMs:age(q?.venue_last_trade_time),nonRegularTradeAgeMs:age(q?.venue_last_non_reg_trade_time),
  bidAgeMs:age(q?.venue_bid_time),askAgeMs:age(q?.venue_ask_time)};
 try{return {status:'PASS',...times,...normalizeNonRegularQuote(data,ticker,now)}}
 catch(e){return {status:'BLOCKED',reason:e.message,...times}}
}
async function main(){
 const {connectRobinhood,marketCall}=await import('./robinhood.mjs');
 const {createLiveDiscovery}=await import('./live-discovery.mjs');
 const c=await connectRobinhood(),ticker='AMZN';
 try{
  const discovery=createLiveDiscovery({client:c,enabled:true,previewTest:false});
  const d=await discovery.discover({waitForExisting:true}),ctx=discovery.executionContext();
  if(!d.accountVerified||!ctx?.account)throw Error('Verified dedicated account unavailable');
  const tools=ctx.tools,select=name=>tools.find(t=>t.name===name);
  const sessionDescriptions=['review_equity_order','place_equity_order'].map(name=>({tool:name,marketHours:select(name)?.inputSchema?.properties?.market_hours?.description??null}));
  let brokerMarketHours;
  try{
   const result=await c.readResource({uri:'trading://market-hours'});
   brokerMarketHours=result.contents?.map(x=>typeof x.text==='string'?x.text.slice(0,12000):null);
  }catch{brokerMarketHours='Resource unavailable'};
  const end=new Date().toISOString(),start=new Date(Date.now()-24*3600000).toISOString();
  const [quoteResult,historyResult]=await Promise.allSettled([
   marketCall(c,'get_equity_quotes',{symbols:[ticker]}),
   marketCall(c,'get_equity_historicals',{symbols:[ticker],start_time:start,end_time:end,interval:'5minute',bounds:'all_day_trading',adjustment_type:'none'})
  ]);
  let quote={status:'BLOCKED',reason:'Quote read failed'},candles={status:'BLOCKED',reason:'Historical read failed'};
  try{if(quoteResult.status==='fulfilled')quote=quoteDiagnostic(payload(quoteResult.value),ticker)}catch{}
  try{if(historyResult.status==='fulfilled'){
   const h=payload(historyResult.value)?.results?.find(x=>x.symbol===ticker),bars=h?.bars;
   if(Array.isArray(bars))candles={status:'RECEIVED',bounds:h.bounds,interval:h.interval,count:bars.length,
    sessions:[...new Set(bars.map(b=>b.session))],latest:bars.slice(-3).map(({begins_at,session,interpolated,open_price,high_price,low_price,close_price,volume})=>({begins_at,session,interpolated,open_price,high_price,low_price,close_price,volume}))};
  }}catch{}
  let review={status:'SKIPPED'};
  if(quote.status==='PASS'&&sessionDescriptions[0].marketHours?.includes('all_day_hours')){
   try{
    const response=await c.callTool({name:'review_equity_order',arguments:{account_number:ctx.account.account_number,symbol:ticker,
     side:'buy',type:'limit',quantity:'1',limit_price:quote.ask.toFixed(2),time_in_force:'gfd',market_hours:'all_day_hours'}},undefined,{timeout:15000});
    const r=response?.structuredContent?.data;
    review={status:response?.isError?'REJECTED':r?'RESPONSE_RECEIVED':'UNVERIFIED',
     approvalRequired:typeof r?.customer_approval_required==='boolean'?r.customer_approval_required:null,
     checks:r?.order_checks&&typeof r.order_checks==='object'?Object.keys(r.order_checks):null};
   }catch{review={status:'FAILED'}}
  }
  console.log(JSON.stringify({checkedAt:new Date().toISOString(),sessionDescriptions,brokerMarketHours,quote,candles,review,executionEnabled:false},null,2));
 }finally{await c.close()}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)main().catch(e=>{console.error('BLOCKED',e.message);process.exitCode=1});
