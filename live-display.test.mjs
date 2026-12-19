import test from 'node:test';
import assert from 'node:assert/strict';
import {liveDisplay} from './live-display.mjs';
const now=Date.parse('2026-12-19T21:30:00Z'),stamp=new Date(now).toISOString();
const ready={armed:true,marketOpen:false,monitorEnabled:true,discovery:{accountVerified:true,portfolioSnapshot:{checkedAt:stamp},brokerDiagnostics:{reads:{get_realized_pnl:{pnlSnapshot:{checkedAt:stamp}}}}},safety:{storageHealthy:true,emergencyStopped:false,pendingIntents:0},approval:{status:'OFF'},dailyRisk:{healthy:true,halted:false},observation:{brokerState:{}},now};
test('banner distinguishes actual live mode from paper mode and closed market',()=>{
 assert.equal(liveDisplay(ready).label,'LIVE AUTO · WAITING FOR MARKET');
 assert.equal(liveDisplay({...ready,marketOpen:true}).label,'LIVE AUTO · MONITORING');
 assert.match(liveDisplay({...ready,armed:false}).label,/PAPER ONLY/);
});
test('stale broker data is refreshing, never ready; other safety blocks remain visible',()=>{
 const stale={...ready,now:now+16000,observation:{brokerState:null,reason:'Fresh dedicated Agentic cash account, portfolio and realized P/L required'}};
 assert.equal(liveDisplay(stale).label,'LIVE AUTO · WAITING FOR MARKET');
 assert.equal(liveDisplay({...stale,marketOpen:true}).label,'LIVE AUTO · REFRESHING BROKER DATA');
 assert.equal(liveDisplay({...stale,safety:{...ready.safety,emergencyStopped:true}}).label,'LIVE AUTO · BLOCKED');
 assert.equal(liveDisplay({...ready,observation:{brokerState:null,reason:'Unmatched order'}}).label,'LIVE AUTO · BLOCKED');
 assert.equal(liveDisplay({...ready,approval:{status:'ON'}}).label,'LIVE AUTO · BLOCKED');
});
