import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {createLiveSafety,calculateLiveVault,liveAnalysisArchive} from './live-safety.mjs';
async function fixture(t){const p=await mkdtemp(tmpdir()+'/lion-live-');t.after(()=>rm(p,{recursive:true,force:true}));return pathToFileURL(p+'/')}
const input={accountKey:'mock-account',ticker:'NVDA',side:'BUY',signalKey:'bar-1'};
test('vault separates realized profit from cash and buying power',()=>{const r=calculateLiveVault({initialBase:1000,base:1000,realized:63.14,cash:1063.14,buyingPower:4000,equity:1063.14,verified:true});assert.equal(r.target,63.14);assert.equal(r.spendable,1000);assert.equal(r.reserved,63.14)});
test('vault never assumes unverified profit or margin cash',()=>{assert.equal(calculateLiveVault({}).spendable,null);const r=calculateLiveVault({initialBase:1000,base:1000,realized:64,cash:20,buyingPower:5000,equity:1000,verified:true});assert.equal(r.spendable,0);assert.equal(r.shortfall,44)});
test('parallel reservations serialize and reject duplicate attempts',async t=>{const s=await createLiveSafety(await fixture(t));const r=await Promise.allSettled([s.reserve(input),s.reserve(input)]);assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal(s.get().pendingIntents,1)});
test('unresolved and unknown orders survive restart',async t=>{const dir=await fixture(t);let s=await createLiveSafety(dir);const i=await s.reserve(input);await s.reconcile(i.key,'UNKNOWN');s=await createLiveSafety(dir);await assert.rejects(s.reserve({...input,signalKey:'bar-2'}),/Unresolved/);await assert.rejects(s.reconcile(i.key,'FILLED'),/Invalid reconciliation/);await assert.rejects(s.reserve(input),/Duplicate|Unresolved/);assert.equal(s.get().pendingIntents,1)});
test('partial fills remain unresolved',async t=>{const s=await createLiveSafety(await fixture(t));let i=await s.reserve(input);await s.reconcile(i.key,'PARTIAL');await assert.rejects(s.reserve({...input,signalKey:'bar-2'}),/Unresolved/)});
test('emergency stop persists after restart and rejects new intents',async t=>{const dir=await fixture(t);let s=await createLiveSafety(dir);await s.stop();s=await createLiveSafety(dir);assert.equal(s.get().emergencyStopped,true);await assert.rejects(s.reserve(input),/latched/)});
test('corrupt durable journal fails closed',async t=>{const dir=await fixture(t);await writeFile(new URL('live-safety.json',dir),'bad');const s=await createLiveSafety(dir);assert.equal(s.get().storageHealthy,false);await assert.rejects(s.reserve(input),/latched/)});
test('separate ZIP has no raw discovery object or account numbers',()=>{const d={status:'AGENTIC_ACCOUNT_IDENTIFIED',secret:'DO_NOT_EXPORT'};const b=liveAnalysisArchive({discovery:d,reentry:{},safety:{},vault:{}});assert.equal(b.readUInt32LE(0),0x04034b50);assert.ok(b.includes(Buffer.from('LIVE READ ONLY')));assert.equal(b.includes(Buffer.from('DO_NOT_EXPORT')),false)});


test('interrupted journal write blocks recovery and preserves both records',async t=>{const dir=await fixture(t);let s=await createLiveSafety(dir);await s.reserve(input);const before=await readFile(new URL('live-safety.json',dir),'utf8');const temp=new URL('live-safety.tmp',dir);await writeFile(temp,'{"interrupted":');s=await createLiveSafety(dir);assert.equal(s.get().storageHealthy,false);assert.equal(s.get().emergencyStopped,true);await assert.rejects(s.reserve({...input,signalKey:'bar-2'}),/latched/);await s.stop();assert.equal(await readFile(temp,'utf8'),'{"interrupted":');assert.equal(await readFile(new URL('live-safety.json',dir),'utf8'),before)});
test('a corrupted journal cannot be overwritten by emergency stop',async t=>{const dir=await fixture(t);const file=new URL('live-safety.json',dir);await writeFile(file,'invalid');const s=await createLiveSafety(dir);await s.stop();assert.equal(await readFile(file,'utf8'),'invalid');assert.equal(s.get().emergencyStopped,true)});


test('unresolved intent blocks other symbols for the same account and stores exact proposed economics',async t=>{const dir=await fixture(t);let s=await createLiveSafety(dir);await s.reserve({...input,quantity:'0.25',limitPrice:'100.00'});await assert.rejects(s.reserve({...input,ticker:'VOO',signalKey:'bar-2'}),/Unresolved/);const journal=JSON.parse(await readFile(new URL('live-safety.json',dir),'utf8'));assert.equal(journal.orders[0].quantity,'0.25');assert.equal(journal.orders[0].limitPrice,'100.00');s=await createLiveSafety(dir);assert.equal(s.get().storageHealthy,true);assert.equal(s.get().pendingIntents,1)});

