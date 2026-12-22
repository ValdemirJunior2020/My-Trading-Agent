import {spawn,fork} from 'node:child_process';
import {createServer as lockServer,createConnection} from 'node:net';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {regularSession} from './market-calendar.mjs';
import {liveMarketSession} from './live-market-session.mjs';
const nonRegularEnabled=process.argv.includes('--live-auto')&&process.argv.includes('--overnight-sell-only');
const continuousResearch=process.argv.includes('--continuous-research');
const operatingSession=()=>liveMarketSession(Date.now(),nonRegularEnabled);
import {watchdogDecision,recoveryWindow,overnightConnectionFailed} from './watchdog-policy.mjs';
import {checkStartupState,startupFailureCount} from './watchdog-startup.mjs';
const root=new URL('./',import.meta.url),cwd=fileURLToPath(root),pref=new URL('data/monitor-preference.json',root);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const portOpen=port=>new Promise(resolve=>{const s=createConnection({host:'127.0.0.1',port});let done=false;const finish=v=>{if(done)return;done=true;s.destroy();resolve(v)};s.setTimeout(2000);s.on('connect',()=>finish(true));s.on('error',()=>finish(false));s.on('timeout',()=>finish(false))});
async function monitoringAllowed(){try{const s=JSON.parse(await readFile(pref,'utf8'));return s.enabled!==false}catch(e){return e.code==='ENOENT'}}
async function monitorState(){try{const r=await fetch('http://127.0.0.1:8790/api/monitor',{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!r.ok)return null;const s=await r.json();return typeof s.providerConfigured==='boolean'&&typeof s.enabled==='boolean'?s:null}catch{return null}}
async function overnightState(){try{const r=await fetch('http://127.0.0.1:8790/api/overnight-research/health',{cache:'no-store',signal:AbortSignal.timeout(3000)});return r.ok?await r.json():null}catch{return null}}
function acquire(){return new Promise(resolve=>{const s=lockServer();s.once('error',()=>resolve(null));s.listen(8792,'127.0.0.1',()=>resolve(s))})}
async function main(){
 if(continuousResearch&&process.argv.includes('--live-24h'))throw Error('Continuous research cannot be combined with overnight orders');
 if(process.argv.includes('--market-status')){console.log(JSON.stringify(regularSession(),null,2));return}
 const lock=await acquire();if(!lock){console.log('Lion watchdog already running or its lock port 8792 is unavailable. No duplicate started.');return}
 let child=null,childStart=0,everReady=false,failures=0,lastAction='',nextStart=0,stop=false,opened=false,manualInitial=process.argv.includes('--manual'),lastOllamaAttempt=0,ollamaChild=null,startupFailures=0,plannedExit=false,shadowChild=null,lastShadowAttempt=0;
 const say=msg=>{if(msg!==lastAction){console.log(new Date().toISOString()+' · '+msg);lastAction=msg}};
 function start(){
  child=spawn(process.execPath,['server.mjs','--robinhood',...(process.argv.includes('--live-auto')?['--live-auto','--live-preview-test',...(nonRegularEnabled?['--overnight-sell-only']:[]),...(process.argv.includes('--fractional-market')?['--fractional-market']:[]),...(process.argv.includes('--price-memory-30d')?['--price-memory-30d']:[])]:[])],{cwd,stdio:'inherit',windowsHide:false});childStart=Date.now();everReady=false;plannedExit=false;failures=0;nextStart=Date.now()+120000;
  const current=child;const ended=()=>{if(child===current){startupFailures=startupFailureCount(startupFailures,{everReady,planned:plannedExit&&everReady});child=null;nextStart=Date.now()+120000;failures=0;everReady=false}};current.on('error',ended);current.on('exit',ended);
  say(process.argv.includes('--live-auto')?'Launching explicit LIVE_AUTO with read-only approval preview.':'Launching Lion supervised with saved Robinhood session; authorize manually if requested.');
 }
 async function ensureOllama(){
  if(stop||ollamaChild||Date.now()-lastOllamaAttempt<120000||await portOpen(11434)||stop)return;
  lastOllamaAttempt=Date.now();const p=spawn('ollama',['serve'],{cwd,stdio:'ignore',windowsHide:true});ollamaChild=p;
  p.on('error',()=>{if(ollamaChild===p)ollamaChild=null});p.on('exit',()=>{if(ollamaChild===p)ollamaChild=null});
 }
 async function ensureShadow(){
  if(stop||!continuousResearch||shadowChild||Date.now()-lastShadowAttempt<120000||await portOpen(8793)||stop)return;
  lastShadowAttempt=Date.now();const p=fork(fileURLToPath(new URL('./shadow-watchdog.mjs',root)),[],{cwd,stdio:['inherit','inherit','inherit','ipc'],windowsHide:true});shadowChild=p;
  const ended=()=>{if(shadowChild===p)shadowChild=null};p.on('error',ended);p.on('exit',ended);
 }
 async function haltOwned(){
  const p=child;if(!p)return;
  plannedExit=true;p.kill();for(let i=0;i<10&&child===p;i++)await wait(500);
  if(child===p)p.kill('SIGKILL'); // only the process created by this watchdog
  nextStart=Date.now()+120000;
 }
 const shutdown=()=>{if(stop)return;stop=true;lock.close();if(child)child.kill();if(ollamaChild)ollamaChild.kill();if(shadowChild)shadowChild.kill()};
 process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
 console.log(continuousResearch?('Lion watchdog running. Continuous research recovery; '+(nonRegularEnabled?'outside regular hours: SELL ONLY.':'real orders remain regular-hours only.')+' Ctrl+C stops supervision and owned research.'):'Lion watchdog running. Automatic recovery during verified '+(nonRegularEnabled?'regular equity hours and nonregular SELL ONLY':'regular equity hours')+' (ET). Ctrl+C stops supervision.');
 try{
  while(!stop){
   const session=operatingSession(),allowRecovery=await monitoringAllowed(),port=await portOpen(8790),m=port?await monitorState():null;
   await ensureShadow();
   if(m){
    if(m.providerConfigured){everReady=true;startupFailures=0}
    const c=m.connection;
    if(continuousResearch&&!regularSession(Date.now()).open&&m.providerConfigured)m.overnightConnectionFailed=overnightConnectionFailed(await overnightState(),Date.now());
    failures=m.providerConfigured===false||(['NETWORK','TIMEOUT','PROVIDER','AUTHORIZATION'].includes(c?.category)&&c.failures>=3)||m.overnightConnectionFailed?failures+1:0
   }
   else if(child)failures++;else failures=0;
   const action=watchdogDecision({startupBlocked:startupFailures>=3,session,continuousResearch,allowRecovery:allowRecovery||manualInitial,manualInitial,owned:!!child,childRunning:!!child,everReady,portOpen:port,monitor:m,failedChecks:failures,ageMs:Date.now()-childStart});
   // Recovery permission is separate from order session permission.
   if((action==='START'||action==='START_MANUAL')&&Date.now()>=nextStart&&!stop){
    const sessionNow=operatingSession();
    if(manualInitial||recoveryWindow(sessionNow,continuousResearch)&&await monitoringAllowed()){
     const check=await checkStartupState(new URL('data/',root));
     if(!check.ok){say('Startup blocked: '+check.file+' is invalid or unreadable. Ledger preserved. Repair from a verified backup and relaunch manually.');startupFailures=3;manualInitial=false;continue}
     await ensureOllama();
     if(!stop&&!(await portOpen(8790))&&(manualInitial||recoveryWindow(operatingSession(),continuousResearch)&&await monitoringAllowed())){start();manualInitial=false}
    }
   }else if(action==='RESTART'&&Date.now()>=nextStart&&!stop&&recoveryWindow(operatingSession(),continuousResearch)&&await monitoringAllowed()){
    say('Persistent broker/server outage detected. Restarting only the owned Lion process.');await haltOwned();
   }else if(action==='STARTUP_BLOCKED'){say('Automatic startup paused after repeated startup failures or invalid persisted state. Check the existing logs and relaunch manually; no ledger was reset.')}
   else if(action==='WAIT_CLOSED'){say('Market closed or calendar unverified; no automatic recovery. Waiting.')}
   else if(action==='PAUSED'){say('Monitoring intentionally stopped; automatic recovery paused.')}
   else if(action==='OBSERVE_EXTERNAL'){say('Port already in use by an external process; observing without terminating it.')}
   else if(action==='WATCH'){say('Lion process is running; connection supervised.')}
   if(port&&m&&!opened){opened=true;manualInitial=false;if(process.platform==='win32'){const browser=spawn('cmd.exe',['/d','/c','start','','http://127.0.0.1:8790/'],{windowsHide:true,stdio:'ignore'});browser.on('error',()=>{})}}
   if(recoveryWindow(session,continuousResearch)&&allowRecovery&&m&&action==='WATCH')await ensureOllama();
   if(!stop)await wait(15000);
  }
 }finally{shutdown()}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(()=>{console.error('Lion watchdog failed; no orders enabled.');process.exitCode=1});

