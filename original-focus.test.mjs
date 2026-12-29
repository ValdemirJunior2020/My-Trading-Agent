import test from 'node:test';import assert from 'node:assert/strict';import {FOCUS_SYMBOLS,EXIT_ONLY_SYMBOLS,focusOrderAllowed,heldExitQuoteSymbols,focusActive,originalEntrySymbols,originalSmartEnabled,originalSmartExit} from './original-focus.mjs';
test('focus remains active indefinitely and never mutates shared scan symbols',()=>{const pool=['SLS','AAPL','VOO','CRWD'];assert.deepEqual(originalEntrySymbols(pool,'2026-12-10'),['AAPL','VOO']);assert.deepEqual(originalEntrySymbols(pool,'2026-12-11'),['AAPL','VOO']);assert.deepEqual(originalEntrySymbols(pool,'2026-12-14'),['AAPL','VOO']);assert.deepEqual(originalEntrySymbols(pool,'2028-01-03'),['AAPL','VOO']);assert.deepEqual(pool,['SLS','AAPL','VOO','CRWD']);assert.equal(FOCUS_SYMBOLS.length,8);assert.equal(focusActive(undefined),true)});
test('original smart profit tracks separate state and exits only at qualifying fresh trailing quote',()=>{const p={councilSmartProfit:{peak:100}};assert.equal(originalSmartExit(p,.9,1000),null);assert.equal(originalSmartExit(p,1,2000),null);assert.equal(originalSmartExit(p,1,2000),null);assert.equal(originalSmartExit(p,4,3000),null);assert.equal(originalSmartExit(p,-2,4000),null);assert.equal(originalSmartExit(p,.99,5000),null);assert.equal(originalSmartExit(p,2.7,6000),'Original Smart Profit / trailing giveback');assert.equal(p.councilSmartProfit.peak,100);assert.equal(originalSmartEnabled('2026-12-09'),false);assert.equal(originalSmartEnabled('2026-12-14'),true)});

test('Alphabet is removed from entries, retained only for full authorized exits and quoted only while held',()=>{
 assert.deepEqual(EXIT_ONLY_SYMBOLS,['GOOGL']);
 assert.deepEqual(originalEntrySymbols(['GOOGL','GOOG','NVDA','MSFT'],'2026-12-29'),['NVDA','MSFT']);
 assert.equal(focusOrderAllowed('GOOGL','BUY'),false);
 assert.equal(focusOrderAllowed('GOOG','BUY'),false);
 assert.equal(focusOrderAllowed('GOOGL','SELL'),true);
 assert.equal(focusOrderAllowed('NVDA','BUY'),true);
 assert.equal(focusOrderAllowed('NVDA','SELL'),true);
 assert.equal(focusOrderAllowed('XYZ','SELL'),false);
 assert.equal(focusOrderAllowed('GOOGL','UNKNOWN'),false);
 assert.deepEqual(heldExitQuoteSymbols([{ticker:'NVDA'},{ticker:'GOOGL'},{ticker:'GOOGL'}]),['GOOGL']);
 assert.deepEqual(heldExitQuoteSymbols([{ticker:'NVDA'}]),[]);
});
