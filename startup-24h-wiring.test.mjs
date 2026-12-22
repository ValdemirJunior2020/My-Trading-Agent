import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8').replace(/\r\n/g,'\n');
test('Windows scheduled task persists explicitly opted-in 24-hour mode and preserves other modes',()=>{
 const script=read('THE-LION-AUTO-START.ps1');
 assert.match(script,/param\(\[switch\]\$LiveAuto, \[switch\]\$Live24h\)/);
 assert.match(script,/if \(\$Live24h -and !\$LiveAuto\) \{ throw /);
 assert.match(script,/\$startupArgs = if \(\$Live24h\) \{ '--startup --live-auto --live-24h' \} elseif \(\$LiveAuto\) \{ '--startup --live-auto' \} else \{ '--startup' \}/);
 assert.match(script,/New-ScheduledTaskAction[^\n]+\$startupArgs/);
});
test('Windows startup launcher forwards 24-hour flag only with explicit live mode',()=>{
 const bat=read('THE-LION-START.bat');
 assert.match(bat,/if \/i "%~2"=="--live-auto" \(\s+if \/i "%~3"=="--live-24h" \(\s+node lion-watchdog\.mjs --startup --manual --live-auto --live-24h\s+\) else \(\s+node lion-watchdog\.mjs --startup --manual --live-auto\s+\)\s+\) else \(\s+node lion-watchdog\.mjs --startup/);
 const watchdog=read('lion-watchdog.mjs');
 assert.match(watchdog,/const nonRegularEnabled=process\.argv\.includes\('--live-auto'\)&&process\.argv\.includes\('--live-24h'\)/);
 assert.match(watchdog,/nonRegularEnabled\?\['--live-24h'\]:\[\]/);
});
test('24-hour registration option updates task without starting a duplicate watchdog',()=>{
 const bat=read('LIVE-AUTO-24H-START.bat');
 assert.match(bat,/if \/i "%~1"=="--install-autostart" \(\s+powershell [^\n]+ -LiveAuto -Live24h\s+if errorlevel 1 exit \/b 1\s+exit \/b 0\s+\)/);
 assert.match(bat,/node lion-watchdog\.mjs --manual --live-auto --live-24h/);
 assert.doesNotMatch(read('LIVE-AUTO-START.bat'),/--live-24h|-Live24h/);
});
