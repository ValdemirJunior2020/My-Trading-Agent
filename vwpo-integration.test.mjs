import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=n=>readFileSync(new URL(n,import.meta.url),'utf8');
test('VWPO button opens dedicated localhost page, not a live order route',()=>{
 assert.match(read('index.html'),/id="vwpo-research-link" href="http:\/\/127\.0\.0\.1:8796\/" target="_blank"/)
});
test('launcher starts only an already-built detached sidecar and leaves exact watchdog command',()=>{
 const b=read('THE-LION-START.bat');assert.match(b,/if exist "%~dp0vwpo-research\\dist\\index\.html" call "%~dp0vwpo-research\\START-RESEARCH-SIDECAR\.bat"/);
 assert.match(b,/node lion-watchdog\.mjs %LION_START% %LION_MODE% --continuous-research %LION_SELL_MODE%/);
 const side=read('vwpo-research/START-RESEARCH-SIDECAR.bat');assert.match(side,/\/belownormal node --env-file-if-exists=\.env server\.mjs/);assert.doesNotMatch(side,/taskkill|stop-process|robinhood|npm ci/i);
});
test('sidecar data adapter cannot access Lion live or order routes',()=>{
 const a=read('vwpo-research/market-data.mjs');assert.match(a,/127\.0\.0\.1:8790\/api\/monitor/);assert.doesNotMatch(a,/\/api\/live|\/v2\/orders|robinhood\.mjs|method:\s*['"]POST/);
});
