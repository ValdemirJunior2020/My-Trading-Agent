import test from 'node:test';
import assert from 'node:assert/strict';
import {assessRsiEntry} from './rsi-entry-guard.mjs';
test('NVDA recorded entry would wait',()=>{const r=assessRsiEntry({rsi:73.17265221819059,closeLocation:.6017391304347662});assert.equal(r.blocked,true);assert.equal(r.decision,'WAIT')});
test('elevated RSI with strong candle is still eligible',()=>{assert.equal(assessRsiEntry({rsi:86.155,closeLocation:.95197}).blocked,false)});
test('normal RSI does not trigger anti-chase rule',()=>assert.equal(assessRsiEntry({rsi:68.96,closeLocation:.5}).blocked,false));
test('boundary is deterministic',()=>{assert.equal(assessRsiEntry({rsi:70,closeLocation:.1}).blocked,false);assert.equal(assessRsiEntry({rsi:70.01,closeLocation:.7}).blocked,false);assert.equal(assessRsiEntry({rsi:70.01,closeLocation:.699}).blocked,true)});
test('missing invalid metrics fail closed',()=>{for(const m of [undefined,{}, {rsi:NaN,closeLocation:.8},{rsi:101,closeLocation:.8},{rsi:71,closeLocation:1.1}])assert.equal(assessRsiEntry(m).blocked,true)});

