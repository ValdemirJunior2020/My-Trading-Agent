import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {watchdogDecision,recoveryWindow,overnightConnectionFailed} from './watchdog-policy.mjs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8').replace(/\r\n/g,'\n');
test('single launcher defaults to full live without interactive prompt; explicit paper remains supervised',()=>{
 const bat=read('THE-LION-START.bat');
 assert.match(bat,/set "LION_MODE=""?\n|set "LION_MODE="\n/);
 assert.match(bat,/if \/i "%~1"=="--live-auto" \(set "LION_MODE=--live-auto"/);
 assert.match(bat,/if defined LION_PAPER if defined LION_MODE goto usage/);
 assert.match(bat,/if not defined LION_MODE if defined LION_FRACTIONAL_MODE goto usage/);
 assert.match(bat,/if not defined LION_MODE if defined LION_SELL_MODE goto usage/);
 assert.match(bat,/if not defined LION_MODE if defined LION_MEMORY_MODE goto usage/);
 assert.deepEqual(readdirSync(new URL('./',import.meta.url)).filter(x=>/^(THE-LION-START|START|LIVE-AUTO-START)\.bat$/i.test(x)),['THE-LION-START.bat']);
 assert.doesNotMatch(bat,/^\s*choice\b|Choose S or L/im);
 assert.match(bat,/if not "%~1"=="" goto parse\ngoto full_live\n:full_live/);
 assert.match(bat,/:full_live\nset "LION_MODE=--live-auto"\nset "LION_SELL_MODE=--overnight-sell-only"\nset "LION_FRACTIONAL_MODE=--fractional-market"\nset "LION_MEMORY_MODE=--price-memory-30d"\ngoto parsed/);
 assert.match(bat,/REAL ORDERS ENABLED/);
 assert.doesNotMatch(bat,/node[^\n]*--live-24h|-Live24h/);
});
test('Windows task requires explicit live flag and retains only opt-in options',()=>{
 const script=read('THE-LION-AUTO-START.ps1'),bat=read('THE-LION-START.bat');
 assert.match(script,/if \(!\$LiveAuto\) \{ throw/);
 assert.match(script,/Write-Warning 'REAL ORDERS ENABLED/);
 assert.match(script,/\$startupArgs = '--startup --live-auto'/);
 assert.match(bat,/if defined LION_INSTALL \(\n if not defined LION_MODE goto usage/);
 assert.doesNotMatch(script,/--live-24h|Live24h/);assert.match(script,/New-ScheduledTaskAction[^\n]+\$startupArgs/);
});
test('continuous recovery cannot be combined with legacy overnight live order flags',()=>{
 const r=spawnSync(process.execPath,['lion-watchdog.mjs','--continuous-research','--live-auto','--live-24h'],{cwd:new URL('./',import.meta.url),encoding:'utf8',timeout:5000});
 assert.equal(r.status,1);assert.match(r.stderr,/watchdog failed/);
 const watchdog=read('lion-watchdog.mjs');assert.match(watchdog,/if\(continuousResearch&&process\.argv\.includes\('--live-24h'\)\)throw Error/);
});
test('verified closed-market recovery allowed only via research flag, STOP/unknown calendar/circuit breaker remain intact',()=>{
 const closed={verified:true,open:false},unknown={verified:false,open:false};
 assert.equal(recoveryWindow(closed,true),true);assert.equal(recoveryWindow(closed,false),false);assert.equal(recoveryWindow(unknown,true),false);
 assert.equal(watchdogDecision({session:closed,continuousResearch:true}),'START');assert.equal(watchdogDecision({session:closed}),'WAIT_CLOSED');
 assert.equal(watchdogDecision({session:closed,continuousResearch:true,allowRecovery:false}),'PAUSED');
 assert.equal(watchdogDecision({session:closed,continuousResearch:true,startupBlocked:true}),'STARTUP_BLOCKED');
 assert.equal(watchdogDecision({session:closed,continuousResearch:true,portOpen:true}),'OBSERVE_EXTERNAL');
 assert.equal(watchdogDecision({session:unknown,continuousResearch:true}),'WAIT_CLOSED');
});
test('owned server recovers from confirmed overnight transport failure or stuck read, but not from missing bars or throttling',()=>{
 const now=Date.parse('2026-12-22T02:00:00Z'),h={mode:'SHADOW_ONLY',enabled:true,storage:'OK',busy:false,lastHistoryAttemptAt:now-60000,connectionFailures:3,lastConnectionCategory:'NETWORK'};
 assert.ok(overnightConnectionFailed(h,now));assert.ok(overnightConnectionFailed({...h,busy:true,lastHistoryAttemptAt:now-6*60000,connectionFailures:0},now));
 for(const change of [{connectionFailures:2},{lastConnectionCategory:'RATE_LIMIT'},{lastConnectionCategory:'UNKNOWN'},{lastHistoryAttemptAt:now-16*60000},{enabled:false},{storage:'UNAVAILABLE'}])assert.equal(overnightConnectionFailed({...h,...change},now),false);
 const args={session:{verified:true,open:false},continuousResearch:true,owned:true,childRunning:true,everReady:true,portOpen:true,monitor:{providerConfigured:true,enabled:true,overnightConnectionFailed:true},failedChecks:3};assert.equal(watchdogDecision(args),'RESTART');
 assert.equal(watchdogDecision({...args,monitor:{...args.monitor,enabled:false}}),'PAUSED');
 assert.equal(watchdogDecision({...args,monitor:{...args.monitor,overnightConnectionFailed:false}}),'WATCH');
});
test('unified supervisor owns Shadow with a duplicate lock; reports retain entry analysis and heartbeat',()=>{
 const watchdog=read('lion-watchdog.mjs'),shadow=read('shadow-watchdog.mjs'),companion=read('lion-companion.mjs');
 assert.match(watchdog,/fork\(fileURLToPath\(new URL\('\.\/shadow-watchdog\.mjs'/);
 assert.match(watchdog,/portOpen\(8793\)/);assert.match(shadow,/s.listen\(8793,'127.0.0.1'/);
 assert.match(shadow,/process\.on\('disconnect',stop\)/);assert.match(companion,/process\.on\('disconnect',\(\)=>process.exit\(0\)\)/);
 assert.match(companion,/entry-investigation\.json/);assert.match(companion,/shadow-published/);assert.match(companion,/EPERM','EBUSY','EACCES/);
});


test('explicit flags preserve sell-only and fractional opt-in; price memory is on for live only',()=>{
 const bat=read('THE-LION-START.bat'),task=read('THE-LION-AUTO-START.ps1'),watchdog=read('lion-watchdog.mjs'),server=read('server.mjs');
 assert.match(bat,/if \/i "%~1"=="--overnight-sell-only" \(set "LION_SELL_MODE=--overnight-sell-only"/);
 assert.match(bat,/if \/i "%~1"=="--fractional-market" \(set "LION_FRACTIONAL_MODE=--fractional-market"/);
 assert.match(task,/\$startupArgs \+= ' --overnight-sell-only'/);
 assert.match(watchdog,/nonRegularEnabled\?\['--overnight-sell-only'\]/);
 assert.match(server,/const nonRegularEnabled=liveAuto&&process\.argv\.includes\('--overnight-sell-only'\)/);
 assert.match(server,/nonRegularOrderPolicy:nonRegularEnabled\?'SELL_ONLY':'DISABLED'/);
 assert.match(server,/tickers:heldSymbols,quotesOnly:true/);
 assert.match(server,/const priceMemoryEnabled=liveAuto;/);
 assert.match(server,/checkBuyPrice:priceMemoryEnabled\?/);
 assert.match(server,/priceMemory30d:priceMemoryEnabled\?priceMemory30d.report\(\):\{mode:'OFF'\}/);
});
