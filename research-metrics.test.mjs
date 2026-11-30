import {test} from 'node:test';import assert from 'node:assert/strict';import {atr,closeLocation,portfolioRisk,bootstrap,dailyStats} from './research-metrics.mjs';
test('ATR and close location',()=>{const b=Array.from({length:15},()=>({high:11,low:9,close:10}));assert.equal(atr(b),2);assert.equal(closeLocation(b[0]),.5)});
test('stale position never produces invented equity',()=>{const s={balance:500,positions:[{entry:10,stop:9,shares:5,mark:{price:8,time:0}}]};assert.equal(portfolioRisk(s,100000).equity,null);assert.equal(portfolioRisk(s,1000).equity,490);assert.equal(portfolioRisk(s,1000).stress[2].incrementalLoss,4)});
test('bootstrap reproducible and minimum sample',()=>{const x=Array.from({length:20},()=>({pnl:-1}));assert.equal(bootstrap(x).pnlMedian,-20);assert.deepEqual(bootstrap(x),bootstrap(x));assert.equal(bootstrap(x.slice(0,5)),null)});
test('daily drawdown uses equity',()=>{assert.equal(dailyStats([{equity:100},{equity:110},{equity:99}]).maxDrawdown,.1)});
