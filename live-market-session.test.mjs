import test from 'node:test';
import assert from 'node:assert/strict';
import {liveMarketSession,sessionIdentity} from './live-market-session.mjs';
import {regularSession} from './market-calendar.mjs';
import {nonRegularSnapshot} from './live-nonregular-data.mjs';
const t=s=>Date.parse(s);
test('regular mode is unchanged; opt-in sessions follow broker ET hours',()=>{
 for(const [stamp,segment,marketHours] of [
 ['2026-12-21T12:00:00Z','pre','extended_hours'],
 ['2026-12-21T14:30:00Z','reg','regular_hours'],
 ['2026-12-21T21:00:00Z','post','extended_hours'],
 ['2026-12-22T01:00:00Z','overnight','all_day_hours'],
 ['2026-12-22T05:00:00Z','overnight','all_day_hours'],
 ['2026-12-21T01:00:00Z','overnight','all_day_hours']]){
  const now=t(stamp),s=liveMarketSession(now,true);
  assert.equal(s.open,true);assert.equal(s.segment,segment);assert.equal(s.marketHours,marketHours);
  assert.equal(liveMarketSession(now).open,regularSession(now).open);
 }
});
test('weekend, unverified calendar and holiday boundaries fail closed',()=>{
 for(const stamp of ['2026-12-19T01:00:00Z','2026-12-19T14:00:00Z','2026-12-20T23:59:00Z','2026-12-24T01:00:00Z','2026-12-25T14:00:00Z','2028-01-04T01:00:00Z'])assert.equal(liveMarketSession(t(stamp),true).open,false,stamp);
});
test('daylight saving and session transition use ET rather than local machine time',()=>{
 const a=liveMarketSession(t('2026-07-21T23:59:59Z'),true),b=liveMarketSession(t('2026-07-22T00:00:00Z'),true);
 assert.equal(a.segment,'post');assert.equal(b.segment,'overnight');assert.notEqual(sessionIdentity(a),sessionIdentity(b));
});
const now=t('2026-12-22T02:57:00Z');
function fixture(){
 const timestamp=new Date(now-35000).toISOString();
 const quote={symbol:'AMZN',state:'active',has_traded:true,last_trade_price:'269.495',venue_last_trade_time:'2026-12-21T20:59:59.997Z',last_non_reg_trade_price:'268.88',venue_last_non_reg_trade_time:timestamp,bid_price:'268.63',ask_price:'268.88',venue_bid_time:timestamp,venue_ask_time:timestamp,adjusted_previous_close:'264.38'};
 const bars=Array.from({length:35},(_,i)=>{const at=t('2026-12-22T00:00:00Z')+i*300000;return {begins_at:new Date(at).toISOString(),session:liveMarketSession(at,true).segment,open_price:'268.8',high_price:'268.9',low_price:'268.7',close_price:'268.85',volume:1000}});
 return [{results:[{quote}]},{results:[{symbol:'AMZN',bounds:'24_7_equity',interval:'5minute',bars}]}];
}
test('overnight snapshot uses recent nonregular quote and current completed broker bars',()=>{
 const [q,h]=fixture(),s=nonRegularSnapshot(q,h,'AMZN',now);
 assert.equal(s.price,268.88);assert.equal(s.marketHours,'all_day_hours');assert.equal(s.bars.length,35);assert.equal(s.sessionIdentity,sessionIdentity(liveMarketSession(now,true)));
});
test('stale quotes, wrong bounds, missing current bars and wrong session fail closed',()=>{
 for(const corrupt of [(q,h)=>q.results[0].quote.venue_last_non_reg_trade_time='2026-12-22T01:00:00Z',(q,h)=>h.results[0].bounds='regular',(q,h)=>h.results[0].bars.splice(-15),(q,h)=>h.results[0].bars.forEach(b=>b.session='reg')]){
  const [q,h]=fixture();corrupt(q,h);assert.throws(()=>nonRegularSnapshot(q,h,'AMZN',now));
 }
});
test('overnight exit quote remains available when entry candles are unavailable',async()=>{
 const {readNonRegular}=await import('./live-nonregular-data.mjs');
 const [q]=fixture();
 const result=await readNonRegular({quoteCall:async()=>({structuredContent:{data:q}}),historyCall:async()=>{throw Error('unavailable')},tickers:['AMZN'],clock:()=>now});
 assert.equal(result.quotes.AMZN.price,268.88);assert.deepEqual(result.snapshots,{});
});


test('sell-only quote read never requests entry histories',async()=>{
 const {readNonRegular}=await import('./live-nonregular-data.mjs');
 const [q]=fixture();let called=0;
 const result=await readNonRegular({quoteCall:async()=>({structuredContent:{data:q}}),historyCall:async()=>{called++;throw Error('unexpected')},tickers:['AMZN'],clock:()=>now,quotesOnly:true});
 assert.equal(called,0);assert.equal(result.quotes.AMZN.price,268.88);assert.deepEqual(result.snapshots,{});
});
