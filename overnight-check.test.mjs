import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeNonRegularQuote} from './overnight-check.mjs';
import {normalizeQuote} from './robinhood-data.mjs';
const now=Date.parse('2026-12-21T22:53:00Z');
const quote={symbol:'AMZN',state:'active',has_traded:true,last_trade_price:'269.495000',venue_last_trade_time:'2026-12-21T20:59:59.99724032Z',
 last_non_reg_trade_price:'268.813500',venue_last_non_reg_trade_time:'2026-12-21T22:52:45.854209451Z',bid_price:'268.680000',
 venue_bid_time:'2026-12-21T22:52:56.162110269Z',ask_price:'268.820000',venue_ask_time:'2026-12-21T22:52:56.162110269Z',adjusted_previous_close:'264.380000'};
const wrap=q=>({results:[{quote:q}]});
test('actual non-regular schema passes without altering regular quote behavior',()=>{
 assert.throws(()=>normalizeQuote(wrap(quote),'AMZN',now),/Stale/);
 const q=normalizeNonRegularQuote(wrap(quote),'AMZN',now);
 assert.equal(q.price,268.8135);assert.equal(q.ask,268.82);assert.equal(q.bid,268.68);
});
for(const key of ['venue_last_non_reg_trade_time','venue_bid_time','venue_ask_time'])test('stale '+key+' blocks',()=>{
 assert.throws(()=>normalizeNonRegularQuote(wrap({...quote,[key]:'2026-12-21T22:30:00Z'}),'AMZN',now));
});
test('missing, future or invalid session quote blocks',()=>{
 for(const q of [{...quote,last_non_reg_trade_price:undefined},{...quote,venue_last_non_reg_trade_time:'2026-12-22T00:00:00Z'},{...quote,ask_price:'260'},{...quote,state:'inactive'}])
  assert.throws(()=>normalizeNonRegularQuote(wrap(q),'AMZN',now));
});
