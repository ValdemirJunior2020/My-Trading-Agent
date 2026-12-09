import test from 'node:test';import assert from 'node:assert/strict';import {weekStart,weeklyGoal,accountSnapshot,sensitivityReport,observeSensitivity,equityBootstrap,walkStudy} from './validation-lab.mjs';
const now=Date.parse('2026-12-07T15:00:00Z'),a={balance:2030,trades:[{closedDay:'2026-12-04',pnl:20},{closedDay:'2026-12-07',pnl:10}],positions:[]};
test('Monday resets weekly realized and absent baseline is unavailable',()=>{assert.equal(weekStart('2026-12-06'),'2026-11-30');const w=weeklyGoal(a,[],now);assert.equal(w.realized,10);assert.equal(w.remaining,90);assert.equal(w.net,null);assert.equal(w.days,5)});
test('prior observed equity baseline and no mutation',()=>{const before=structuredClone(a);assert.equal(weeklyGoal(a,[{date:'2026-12-04',equity:2020}],now).net,10);assert.deepEqual(a,before)});
test('unmarked open position never becomes zero loss',()=>{const x={...a,positions:[{entry:10,shares:10,opened:new Date(now).toISOString()}]};assert.equal(accountSnapshot(x,now).equity,null)});
test('small samples do not manufacture results',()=>{assert.equal(equityBootstrap([]).status,'INSUFFICIENT SAMPLE');assert.equal(walkStudy({}).folds.length,0);assert.equal(sensitivityReport({}).variants[0].extra,null)});
test('missed shadow quotes are excluded',()=>{const records={};const r={id:'x',baseline:1,closedAt:new Date(now).toISOString(),lastTime:now+1000,lastPnl:2,samples:1,status:'HOLD'};observeSensitivity(records,[r]);observeSensitivity(records,[{...r,lastTime:now+3000,samples:3,lastPnl:1}]);assert.equal(sensitivityReport(records).incomplete,1)});

test('partial week uses saved first observation, labeled, never fabricated',()=>{const w=weeklyGoal(a,[{date:'2026-12-07',equity:2028,firstEquity:2025}],now);assert.equal(w.net,5);assert.match(w.baselineSource,/Partial week/);assert.equal(weeklyGoal(a,[],now).net,null)});

import {lastVerifiedEquity} from './validation-lab.mjs';
test('last verified equity ignores missing values and future timestamps',()=>{const t='2026-12-07T14:59:00Z';assert.deepEqual(lastVerifiedEquity([{equity:1990,time:t},{equity:null,time:t},{equity:9999,time:'2026-12-08T15:00:00Z'}],now),{equity:1990,time:t});assert.equal(lastVerifiedEquity([],now),null)});
