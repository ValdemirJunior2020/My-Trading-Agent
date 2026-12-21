import test from 'node:test';
import assert from 'node:assert/strict';
import {liveAutoReportingReadiness} from './live-readiness.mjs';
import {liveAnalysisArchive} from './live-safety.mjs';

const ready={audit:{status:'PASS',gates:{dailyRisk:{status:'PASS'},monitoringEnabled:{status:'PASS'},approvalOff:{status:'PASS'}}},observation:{brokerState:{}},marketOpen:true};
test('readiness reporting is not order authorization and respects closed market',()=>{
 const r=liveAutoReportingReadiness(ready);
 assert.equal(r.status,'READY_FOR_SIGNAL');assert.equal(r.executionEnabled,true);assert.equal(r.orderExecutionVerified,false);
 assert.equal(liveAutoReportingReadiness({...ready,marketOpen:false}).status,'MARKET_CLOSED');
 assert.equal(liveAutoReportingReadiness({...ready,marketOpen:false}).executionEnabled,false);
});
test('failed audit, paused monitoring, approval and missing evidence never report ready',()=>{
 for(const name of ['dailyRisk','monitoringEnabled','approvalOff']){
  const audit=structuredClone(ready.audit);audit.status='FAIL';audit.gates[name].status='FAIL';
  const r=liveAutoReportingReadiness({...ready,audit});assert.equal(r.executionEnabled,false);assert.ok(r.blockers.includes(name));
 }
 assert.equal(liveAutoReportingReadiness({...ready,audit:null}).executionEnabled,false);
 assert.equal(liveAutoReportingReadiness({...ready,audit:{status:'PASS',gates:{}}}).executionEnabled,false);
 assert.equal(liveAutoReportingReadiness({...ready,observation:{reason:'Missing broker evidence'}}).executionEnabled,false);
});
function readZip(b){
 const out={};for(let offset=0;b.readUInt32LE(offset)===0x04034b50;){
  const n=b.readUInt16LE(offset+26),extra=b.readUInt16LE(offset+28),size=b.readUInt32LE(offset+18),start=offset+30+n+extra;
  out[b.subarray(offset+30,offset+30+n).toString()]=JSON.parse(b.subarray(start,start+size).toString());offset=start+size;
 }
 return out;
}
test('live export separates readiness from read-only component flags and carries one snapshot',()=>{
 for(const enabled of [true,false]){
  const files=readZip(liveAnalysisArchive({discovery:{liveAutoRequested:true,auto:{},executionEnabled:enabled,readiness:{executionEnabled:enabled},preflight:{executionEnabled:false}},safety:{executionEnabled:false},vault:{executionEnabled:!enabled},reentry:{}}));
  assert.equal(files['manifest.json'].executionEnabled,enabled);
  assert.equal(files['live-account.json'].executionEnabled,enabled);
  assert.equal(files['live-account.json'].preflight.executionEnabled,false);
  assert.equal(files['live-safety-report.json'].executionEnabled,false);
  assert.equal(files['live-safety-report.json'].systemExecutionEnabled,enabled);
  assert.equal(files['live-vault.json'].executionEnabled,enabled);
  assert.equal(files['live-account.json'].executionScope,'SYSTEM_READINESS_NOT_ORDER_AUTHORIZATION');
 }
});
