// Private order gateway. NOT wired to the HTTP server or automatic scanner.
// A future verified live adapter must provide an independent authorization
// gate with reconciled broker risk evidence, normalized broker reconciliation and explicit operator arming.
import {createHash} from 'node:crypto';
import {orderMicros,brokerRejection} from './live-order-contract.mjs';
import {checkLiveRule} from './live-rule-policy.mjs';
import {FOCUS_SYMBOLS} from './original-focus.mjs';
import {liveMarketSession,sessionIdentity} from './live-market-session.mjs';
const names=['account_number','symbol','side','type','quantity','limit_price','time_in_force','market_hours'];
const dec=v=>typeof v==='string'&&/^\d{1,10}(?:\.\d{1,6})?$/.test(v)&&Number(v)>0;
function schemaOK(s,place){
 const keys=place?[...names,'ref_id']:names;
 return s?.type==='object'&&Array.isArray(s.required)&&s.required.every(k=>keys.includes(k))&&keys.every(k=>s.properties?.[k]?.type==='string');
}
export function liveLimitToolsVerified(tools){
 const review=tools?.filter(t=>t.name==='review_equity_order')??[],place=tools?.filter(t=>t.name==='place_equity_order')??[];
 return review.length===1&&place.length===1&&schemaOK(review[0].inputSchema,false)&&schemaOK(place[0].inputSchema,true);
}
const accountOK=a=>a?.agentic_allowed===true&&['cash','limited_margin'].includes(a.type)&&a.brokerage_account_type==='individual'&&a.management_type==='self_directed'&&a.state==='active'&&a.deactivated===false&&a.permanently_deactivated===false&&typeof a.account_number==='string'&&a.account_number.length>0;
function marketToolsVerified(review,place,args){
 const check=(tool,keys)=>{const s=tool?.inputSchema;return s?.type==='object'&&Array.isArray(s.required)&&s.required.every(k=>keys.includes(k))&&keys.every(k=>s.properties?.[k]?.type==='string')&&Object.entries(args).every(([k,v])=>{const f=s.properties[k];try{return (!f.enum||f.enum.includes(v))&&(!f.pattern||new RegExp(f.pattern).test(v))}catch{return false}})};
 return check(review,Object.keys(args))&&check(place,[...Object.keys(args),'ref_id']);
}
function freshMarketReview(result,args,candidate,now,maxSpread){
 const d=result?.structuredContent?.data,q=d?.quote_data;
 if(result?.isError||!d||d.customer_approval_required!==false||!d.order_checks||Array.isArray(d.order_checks)||typeof d.order_checks!=='object'||Object.keys(d.order_checks).length||!q||d.symbol!==args.symbol||d.side!==args.side||d.type!=='market'||d.market_hours!=null&&d.market_hours!==args.market_hours)return false;
 const key=args.side==='buy'?'dollar_amount':'quantity';
 if(!dec(d[key])||orderMicros(d[key])!==orderMicros(args[key]))return false;
 const bid=Number(q.bid_price),ask=Number(q.ask_price),times=[q.venue_bid_time,q.venue_ask_time,q.venue_last_trade_time].map(Date.parse);
 if(q.symbol!==args.symbol||q.state!=='active'||q.has_traded!==true||![bid,ask].every(n=>Number.isFinite(n)&&n>0)||ask<bid||!times.every(t=>Number.isFinite(t)&&t<=now&&now-t<=15000)||!Number.isFinite(maxSpread)||maxSpread<=0||maxSpread>.5||(ask-bid)/((ask+bid)/2)>maxSpread/100)return false;
 // Reference price is a pre-submit veto, not a guaranteed market fill price.
 return args.side==='buy'?ask<=Number(candidate.limitPrice):bid>=Number(candidate.limitPrice);
}
function reviewOK(result,args){
 const d=result?.structuredContent?.data;
 if(result?.isError||!d||d.customer_approval_required!==false||!d.order_checks||typeof d.order_checks!=='object'||Array.isArray(d.order_checks)||Object.keys(d.order_checks).length!==0||!d.quote_data||typeof d.quote_data!=='object'||Array.isArray(d.quote_data)||Object.keys(d.quote_data).length===0)return false;
 return d.symbol===args.symbol&&d.side===args.side&&d.type===args.type&&dec(d.quantity)&&dec(d.limit_price)&&Number(d.quantity)===Number(args.quantity)&&Number(d.limit_price)===Number(args.limit_price);
}
// No default enable path. Authorization receives the exact proposed limit
// intent and must verify account/re-entry/vault/position/order freshness itself.
// Unknown broker results are never interpreted as fills or retried.
export function createLiveOrderGateway({client,safety,enabled=false,authorize,clock=Date.now,nonRegularEnabled=false,allowFractionalMarket=false}={}){
 let busy=false;
 return {
  async submit({account,tools,candidate,marketFallback=false,maxSpread}={}){
   const now=clock();
   const block=(reason,extra={})=>({status:'BLOCKED',reason,submitted:false,...extra});
   if(!enabled||typeof authorize!=='function'||!client||!safety||typeof safety.acknowledge!=='function')return block('Live submission disabled');
   if(busy)return block('Order operation already running');
   busy=true;
   try{
    const session=liveMarketSession(now,nonRegularEnabled),identity=sessionIdentity(session);
    const sameSession=()=>sessionIdentity(liveMarketSession(clock(),nonRegularEnabled))===identity;
    if(!accountOK(account)||!session.open)return block('Account or verified market session unavailable');
    const c=candidate;
    if(!c||!FOCUS_SYMBOLS.includes(c.ticker)||!['BUY','SELL'].includes(c.side)||!dec(c.quantity)||!dec(c.limitPrice)||typeof c.signalKey!=='string')return block('Invalid limit intent');
    const extended=session.marketHours!=='regular_hours';
    if(marketFallback&&(!allowFractionalMarket||extended||Number.isInteger(Number(c.quantity))||c.wholeShare||c.side==='SELL'&&c.exitReason!=='PROFIT_TAKING'))return block('Fractional market execution not authorized');
    // Outside regular hours, even a valid BUY intent must never reach broker review.
    if(extended&&c.side!=='SELL')return block('Outside regular hours: SELL ONLY');
    if(extended&&c.exitReason!=='PROFIT_TAKING')return block('Nonregular exit requires profit-taking intent');
    if(extended&&(!Number.isInteger(Number(c.quantity))||c.marketHours!==session.marketHours||c.sessionIdentity!==identity))return block('Whole-share current-session limit required');
    if(!extended&&c.marketHours)return block('Nonregular intent outside its session');
    const review=tools?.filter(t=>t.name==='review_equity_order')??[],place=tools?.filter(t=>t.name==='place_equity_order')??[];
    if(!liveLimitToolsVerified(tools))return block('Broker order schemas unverified');
    if(extended&&![review[0],place[0]].every(t=>t.inputSchema.properties.market_hours.description?.includes(session.marketHours)||t.inputSchema.properties.market_hours.enum?.includes(session.marketHours)))return block('Nonregular session schema unverified');
    const quantitySchemas=[review[0].inputSchema.properties.quantity,place[0].inputSchema.properties.quantity];
    const quantityAllowed=p=>{try{return (!p.enum||p.enum.includes(c.quantity))&&(!p.pattern||new RegExp(p.pattern).test(c.quantity))}catch{return false}};
    if(!marketFallback&&!quantitySchemas.every(quantityAllowed)){
      const reason='Broker quantity schema rejects '+c.quantity;
      await safety.recordReviewRejection?.({ticker:c.ticker,reason});
      return block(reason,{fractionalRejected:c.side==='BUY'&&!Number.isInteger(Number(c.quantity))&&!c.wholeShare});
    }
    const canProceed=()=>safety.get().storageHealthy===true&&safety.get().emergencyStopped===false;
    const first=await authorize({account,candidate:c,now,stage:'BEFORE_REVIEW'});const firstCheck=checkLiveRule({account,candidate:c,now:clock(),evidence:first});if(!canProceed()||!firstCheck.allowed)return block(firstCheck.reason??'Live risk authorization denied');
    const grossCents=Number(orderMicros(c.quantity)*orderMicros(c.limitPrice)/10000000000n);
    const dollarAmount=marketFallback&&c.side==='BUY'?(grossCents/100).toFixed(2):null;
    if(dollarAmount&&grossCents<100)return block('Market notional below $1');
    const args={account_number:account.account_number,symbol:c.ticker,side:c.side.toLowerCase(),type:marketFallback?'market':'limit',...(dollarAmount?{dollar_amount:dollarAmount}:{quantity:c.quantity}),...(!marketFallback?{limit_price:c.limitPrice}:{}),time_in_force:'gfd',market_hours:session.marketHours};
    if(marketFallback&&!marketToolsVerified(review[0],place[0],args))return block('Fractional market review/place schema unverified');
    let result;try{result=await client.callTool({name:'review_equity_order',arguments:args},undefined,{timeout:15000})}catch{return block('Broker review unavailable')}
    if(!(marketFallback?freshMarketReview(result,args,c,clock(),maxSpread):reviewOK(result,args))||extended&&result?.structuredContent?.data?.market_hours!==undefined&&result.structuredContent.data.market_hours!==args.market_hours){
     const data=result?.structuredContent?.data;
     if(data?.customer_approval_required===true)return block('review_equity_order: broker requires human approval');
     const detail=brokerRejection(data??result?.content,account.account_number);
     const reason='review_equity_order: '+(detail??(data?.customer_approval_required!==false?'customer_approval_required unavailable':'quote or exact order economics not confirmed'));
     await safety.recordReviewRejection?.({ticker:c.ticker,reason});
     // Only an explicit fractional restriction from a read-only review can
     // trigger the next candidate. An uncertain placement cannot.
     const fractionalLimitUnsupported=!marketFallback&&!Number.isInteger(Number(c.quantity))&&!c.wholeShare&&/fraction/i.test(detail??'')&&/not|unsupported|whole|integer|unable|only|invalid/i.test(detail??'');
     return block(reason,{fractionalRejected:c.side==='BUY'&&fractionalLimitUnsupported,fractionalLimitUnsupported});
    }
    const second=await authorize({account,candidate:c,now:clock(),stage:'BEFORE_SUBMIT',reviewResult:result});const secondCheck=checkLiveRule({account,candidate:c,now:clock(),evidence:second});if(!sameSession()||clock()-now>30000||clock()<now||!canProceed()||!secondCheck.allowed||marketFallback&&!freshMarketReview(result,args,c,clock(),maxSpread))return block(secondCheck.reason??'Live authorization expired');
    // Hash stays within the ignored local journal. UUID from the durable
    // reservation is reused as the Robinhood ref_id; never resubmit an intent.
    const accountKey=createHash('sha256').update(account.account_number).digest('hex').slice(0,32);
    const maxDebitCents=dollarAmount?grossCents+second.maximumFeesCents:null;
    if(dollarAmount&&(!Number.isSafeInteger(maxDebitCents)||maxDebitCents>30000))return block('Market debit exceeds cap');
    let intent;
    try{intent=await safety.reserve({accountKey,ticker:c.ticker,side:c.side,signalKey:c.signalKey,quantity:c.quantity,limitPrice:c.limitPrice,stopPrice:c.stopPrice,exitReason:c.exitReason,...(extended?{marketHours:session.marketHours}:{}),...(marketFallback?{orderType:'market',...(dollarAmount?{dollarAmount,maxDebitCents}:{})}:{})})}catch{return block('Duplicate or unresolved intent')}
    // A crash after reservation or network timeout leaves an unresolved intent.
    if(!canProceed()||!sameSession()||clock()-now>30000||marketFallback&&!freshMarketReview(result,args,c,clock(),maxSpread)){await safety.reconcile(intent.key,'UNKNOWN').catch(()=>{});return block('Emergency stop or storage failure')}
    try{
     const response=await client.callTool({name:'place_equity_order',arguments:{...args,ref_id:intent.localId}},undefined,{timeout:15000});
     const acknowledged=await safety.acknowledge(intent.key,response,account.account_number);
     return {status:acknowledged?'SUBMITTED_UNRECONCILED':'UNKNOWN',submitted:null,executionRef:intent.localId,...(!acknowledged?{reason:brokerRejection(response?.structuredContent?.data?.order??response?.structuredContent?.data??response?.content,account.account_number)??'Unknown acknowledgment; wait for broker reconciliation'}:{})};
    }catch{
     await safety.reconcile(intent.key,'UNKNOWN',true).catch(()=>{});
     return {status:'UNKNOWN',submitted:null,executionRef:intent.localId};
    }
   }finally{busy=false}
  }
 };
}



