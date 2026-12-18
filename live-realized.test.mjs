import test from 'node:test';import assert from 'node:assert/strict';import {normalizeLiveRealized} from './live-realized.mjs';
const now=Date.parse('2026-12-18T22:50:00Z');
const row={start_time:'2026-12-18T05:00:00Z',end_time:'2026-12-19T05:00:00Z',number_of_trades:0,realized_gain:null};
const res=(rows=[row],extra={})=>({structuredContent:{data:{account_number:'verified',display_currency:'USD',total_returns:'0.00',data_points:rows,...extra}}});
const run=r=>normalizeLiveRealized(r,'verified',{now});
test('no-trade null gains with explicit zero total produce zero, not an invented profit',()=>{const p=run(res());assert.equal(p.realized,0);assert.equal(p.tradeCount,0);assert.equal(p.dailyRealized,0)});
test('matching daily amount and total are recognized',()=>{const p=run(res([{...row,number_of_trades:1,realized_gain:'1.25'}],{total_returns:'1.25'}));assert.equal(p.realized,1.25);assert.equal(p.weeklyRealized,1.25)});
test('wrong account, incomplete coverage, missing amount or inconsistent total fails closed',()=>{for(const r of [res([row],{account_number:'other'}),res([{...row,start_time:'2026-12-19T05:00:00Z',end_time:'2026-12-20T05:00:00Z'}]),res([{...row,number_of_trades:1}]),res([row],{total_returns:'50.00'}),res([row],{display_currency:'EUR'})])assert.equal(run(r),null)});
test('prior unrelated realized activity is not Lion profit',()=>{assert.equal(run(res([{start_time:'2026-12-17T05:00:00Z',end_time:'2026-12-18T05:00:00Z',number_of_trades:1,realized_gain:'2.00'},row],{total_returns:'2.00'})),null)});
