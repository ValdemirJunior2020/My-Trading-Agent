import test from 'node:test';
import assert from 'node:assert/strict';
import {memoryWindow,checkPriceMemory30d} from './price-memory-30d.mjs';
import {createLivePriceMemory30d} from './live-price-memory-30d.mjs';
import {regularSession} from './market-calendar.mjs';
const at=Date.parse('2026-12-22T09:00:00Z'),window=memoryWindow(at);
const records=window.dates.map(date=>({date,high:145,close:140}));
test('30 calendar days exclude trading date, weekends and Thanksgiving; early close is included',()=>{
 assert.equal(window.startDate,'2026-11-22');
 assert.equal(window.date,'2026-12-22');
 assert.ok(!window.dates.includes('2026-11-26'));assert.ok(window.dates.includes('2026-11-27'));assert.ok(!window.dates.includes('2026-12-22'));assert.ok(!window.dates.includes('2026-12-20'));
 assert.equal(window.dates.length,20);
});
test('new and equal highs skip; strictly lower price passes, close counts reported',()=>{
 const a=checkPriceMemory30d({daily:records,price:145.01,now:at});assert.equal(a.status,'SKIP');assert.equal(a.allowed,false);
 const b=checkPriceMemory30d({daily:records,price:145,now:at});assert.equal(b.status,'SKIP');assert.equal(b.allowed,false);assert.equal(b.daysReached,20);assert.equal(b.daysClosedAtOrAbove,0);
 const c=checkPriceMemory30d({daily:records,price:144.99,now:at});assert.equal(c.status,'PASS');assert.equal(c.allowed,true);
});
test('future and current-day spike do not approve themselves; missing and duplicate history deny',()=>{
 const daily=[...records,{date:window.date,high:200,close:199},{date:'2026-12-23',high:210,close:205}];
 assert.equal(checkPriceMemory30d({daily,price:146,now:at}).allowed,false);
 assert.equal(checkPriceMemory30d({daily:records.slice(1),price:100,now:at}).status,'UNVERIFIED');
 assert.equal(checkPriceMemory30d({daily:[...records,records[0]],price:100,now:at}).status,'UNVERIFIED');
});
function response(args,{omit=false}={}){
 const start=Date.parse(args.start_time),end=Date.parse(args.end_time);
 const days=window.dates.filter(d=>Date.parse(d+'T00:00:00Z')>=start&&Date.parse(d+'T00:00:00Z')<end);
 const bars=days.flatMap(date=>{
  const session=regularSession(Date.parse(date+'T16:00:00Z')),n=(session.closeMinute-570)/5,open=Date.parse(date+'T14:30:00Z');
  return Array.from({length:n},(_,i)=>({begins_at:new Date(open+i*300000).toISOString(),session:'reg',open_price:'140',high_price:'145',low_price:'139',close_price:'142',volume:1000}));
 });
 return {structuredContent:{data:{results:args.symbols.map(symbol=>({symbol,bounds:'regular',interval:'5minute',bars:omit?bars.slice(1):bars}))}}};
}
test('broker history warms up incrementally and requires every full prior regular session',async()=>{
 let tick=at,calls=[];const m=createLivePriceMemory30d({symbols:['NVDA','AMD'],clock:()=>tick,historyCall:async args=>{calls.push(args);return response(args)}});
 assert.equal(m.check('NVDA',140).allowed,false);
 for(let i=0;i<6;i++){await m.refreshOne();tick+=30000}
 assert.equal(calls.length,6);assert.ok(calls.every(c=>c.bounds==='regular'&&c.interval==='5minute'&&Date.parse(c.end_time)-Date.parse(c.start_time)<=5*86400000));
 assert.equal(m.report().symbols[0].status,'READY');assert.equal(m.check('NVDA',145).allowed,false);assert.equal(m.check('NVDA',144.99).allowed,true);assert.equal(m.check('AMD',145.01).allowed,false);
 tick=Date.parse('2026-12-23T05:01:00Z');assert.equal(m.check('NVDA',140).allowed,false);
});
test('truncated broker data and unsupported history keep new buys blocked',async()=>{
 let tick=at;const m=createLivePriceMemory30d({symbols:['NVDA'],clock:()=>tick,historyCall:async args=>response(args,{omit:true})});
 for(let i=0;i<6;i++){await m.refreshOne();tick+=1000}
 assert.equal(m.check('NVDA',100).status,'UNVERIFIED');
 const failed=createLivePriceMemory30d({symbols:['NVDA'],clock:()=>at,historyCall:async()=>{throw Error('Unavailable')}});
 await failed.refreshOne();assert.equal(failed.check('NVDA',100).allowed,false);
});
