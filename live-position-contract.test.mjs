import test from 'node:test';import assert from 'node:assert/strict';import {normalizeBrokerPositions} from './live-position-contract.mjs';
const p={symbol:'VOO',type:'long',quantity:'0.5',shares_available_for_sells:'0.5',shares_held_for_sells:'0',shares_held_for_options_events:'0',average_buy_price:'100.00'};const wrap=data=>({structuredContent:{data}});
test('observed empty positions response is handled without fabricating a holding',()=>{assert.deepEqual(normalizeBrokerPositions(wrap({positions:[]}),'fixture'),{status:'READ_ONLY_NORMALIZED',positions:[]})});
test('normalizes public sample position layout but does not claim full fee cost basis',()=>{const r=normalizeBrokerPositions(wrap({results:[p]}),'fixture');assert.equal(r.status,'READ_ONLY_NORMALIZED');assert.equal(r.positions[0].availableQuantity,'0.5');assert.equal(r.positions[0].costBasisVerified,false)});
test('shorts, duplicates, foreign scope, invalid quantities and paginated results block',()=>{for(const data of [{positions:[{...p,type:'short'}]},{positions:[p,p]},{positions:[{...p,account_number:'foreign'}]},{positions:[{...p,shares_available_for_sells:'2'}]},{positions:[p],next_cursor:'more'}])assert.notEqual(normalizeBrokerPositions(wrap(data),'fixture').status,'READ_ONLY_NORMALIZED')});
test('held shares prevent a full position sell',()=>{const r=normalizeBrokerPositions(wrap({positions:[{...p,shares_available_for_sells:'0.2',shares_held_for_sells:'0.3'}]}),'fixture');assert.equal(r.positions[0].blockedForFullSale,true)});
test('documented full fractional long quantity remains eligible for sale with broker fields',async()=>{
 const {positionTypeDiagnostic}=await import('./live-position-contract.mjs');
 const r=normalizeBrokerPositions(wrap({positions:[{...p,type:'LONG',quantity:'0.651234',shares_available_for_sells:'0.651234'}]}),'fixture');
 assert.equal(r.status,'READ_ONLY_NORMALIZED');assert.equal(r.positions[0].blockedForFullSale,false);assert.equal(r.positions[0].availableQuantity,'0.651234');
 assert.equal(normalizeBrokerPositions(wrap({positions:[{...p,type:'unknown'}]}),'fixture').status,'UNVERIFIED');
 assert.equal(positionTypeDiagnostic(wrap({positions:[{...p,type:'LONG'}]}),'fixture').positions[0].type,'LONG');
 assert.equal(positionTypeDiagnostic(wrap({positions:[]}),'fixture').status,'NO_OPEN_POSITION');
});
