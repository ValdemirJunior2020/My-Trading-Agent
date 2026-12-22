// Read-only alternative for a broker-rejected fractional limit. No order
// placement or journal reservation: a market order has no hard price bound.
import {orderMicros} from './live-order-contract.mjs';
import {liveMarketSession} from './live-market-session.mjs';
import {checkLiveRule} from './live-rule-policy.mjs';
import {reviewSchemaMatches} from './live-preview.mjs';
const approvedAccount=a=>a?.agentic_allowed===true&&['cash','limited_margin'].includes(a.type)&&a.brokerage_account_type==='individual'&&a.management_type==='self_directed'&&a.state==='active'&&a.deactivated===false&&a.permanently_deactivated===false&&typeof a.account_number==='string'&&a.account_number.length>0;
export async function reviewFractionalAlternative({client,tools,account,candidate,authorize,clock=Date.now}={}){
 const c=candidate,now=clock(),base={ticker:c?.ticker,side:c?.side,executionEnabled:false,orderType:'market',priceProtection:false};
 const fail=reason=>({...base,status:'UNAVAILABLE',reason});
 if(!approvedAccount(account)||typeof authorize!=='function'||!client||liveMarketSession(now,false).marketHours!=='regular_hours'||!liveMarketSession(now,false).open)return fail('Regular-hours verified Agentic account required');
 const q=orderMicros(c?.quantity),p=orderMicros(c?.limitPrice);
 if(q===null||q<=0n||q%1000000n===0n||p===null||p<=0n||!['BUY','SELL'].includes(c.side))return fail('Fractional intent required');
 const review=tools?.filter(t=>t.name==='review_equity_order')??[];
 if(review.length!==1)return fail('Broker market review schema unavailable');
 const schema=review[0].inputSchema;
 const amount=Number(q*p/10000000000n)/100;
 const economics=c.side==='BUY'?{dollar_amount:amount.toFixed(2)}:{quantity:c.quantity};
 const keys=['account_number','symbol','side','type','time_in_force','market_hours',...Object.keys(economics)];
 if(c.side==='BUY'&&(!reviewSchemaMatches(schema)||amount<1)||schema?.type!=='object'||!Array.isArray(schema.required)||schema.required.some(k=>!keys.includes(k))||keys.some(k=>schema.properties?.[k]?.type!=='string'))return fail('Broker market review schema or minimum amount not verified');
 const positive=await authorize({account,candidate:c,now,stage:'BEFORE_REVIEW'});
 if(!checkLiveRule({account,candidate:c,evidence:positive,now:clock()}).allowed)return fail('Current risk evidence unavailable');
 const args={account_number:account.account_number,symbol:c.ticker,side:c.side.toLowerCase(),type:'market',...economics,time_in_force:'gfd',market_hours:'regular_hours'};
 if(Object.entries(args).some(([k,v])=>{const f=schema.properties[k];try{return f.enum&&!f.enum.includes(v)||f.pattern&&!new RegExp(f.pattern).test(v)}catch{return true}}))return fail('Broker schema rejects market request');
 try{
  const result=await client.callTool({name:'review_equity_order',arguments:args},undefined,{timeout:15000});
  const d=result?.structuredContent?.data;
  if(result?.isError||!d||d.symbol!==args.symbol||d.side!==args.side||d.type!=='market'||Object.entries(economics).some(([k,v])=>orderMicros(d[k])===null||orderMicros(d[k])!==orderMicros(v))||typeof d.customer_approval_required!=='boolean'||!d.order_checks||Array.isArray(d.order_checks)||Object.keys(d.order_checks).length||!d.quote_data||typeof d.quote_data!=='object'||!Object.keys(d.quote_data).length)return fail('Broker did not verify exact market review economics');
  if(clock()<now||clock()-now>30000||!liveMarketSession(clock(),false).open)return fail('Market review expired');
  return {...base,status:'REVIEW_ONLY',...(c.side==='BUY'?{dollarAmount:amount}:{quantity:c.quantity}),referenceLimitPrice:c.limitPrice,customerApprovalRequired:d.customer_approval_required,checkedAt:new Date(clock()).toISOString(),reason:'Market review only; execution price and profit floor are not guaranteed. Do not place outside the reconciled order workflow.'};
 }catch{return fail('Broker market review unavailable')}
}
