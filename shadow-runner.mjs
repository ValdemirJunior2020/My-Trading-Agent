// Dedicated worker, or independent no-restart companion. Only GET Lion's public monitor view.
import {parentPort} from 'node:worker_threads';
import {writeFile,rename,mkdir,readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {createResearch} from './shadow-research.mjs';
import {regularSession} from './market-calendar.mjs';
import {zipStore} from './analysis-export.mjs';

const study=createResearch({agent:process.env.LION_SEC_USER_AGENT||process.env.SEC_USER_AGENT});
const folder=new URL('./data/',import.meta.url);
const standalone=!parentPort;
const cache=new URL(standalone?'shadow-standalone-bars.json':'shadow-worker-bars.json',folder);
await mkdir(folder,{recursive:true});
try{
  const saved=JSON.parse(await readFile(cache,'utf8'));
  study.restore(saved);
}catch{}
if(standalone){
  console.log('Shadow mode only. Leave this window open. Ctrl+C stops research only.');
  console.log('Send the dated lion-shadow-analysis ZIP in data/ with your usual ZIP. Updated every 30 seconds.');
}
let savedBars;
async function saveBars(){
  const next=JSON.stringify(study.checkpoint());
  if(next===savedBars)return;
  const temp=new URL('shadow-bars-'+process.pid+'.tmp',folder);
  await writeFile(temp,next);
  await rename(temp,cache);
  savedBars=next;
}
async function publish(){
  const result=study.report();
  try{await saveBars()}catch{result.persistence='UNAVAILABLE'}
  if(parentPort)return parentPort.postMessage(result);
  const bytes=zipStore([['shadow-research.json',JSON.stringify(result,null,2)]]);
  const tmp=new URL('shadow-'+process.pid+'.tmp',folder);
  await writeFile(tmp,bytes);
  await rename(tmp,new URL('lion-shadow-analysis-'+result.date+'.zip',folder));
  console.log(new Date().toLocaleTimeString(),result.monitor,'•',result.symbols.filter(r=>r.history.status==='READY').length,
    'histories ready • SEC',result.symbols.find(r=>r.ticker==='MSFT').filings.status);
}
async function poll(){
  let snapshot;
  if(regularSession().open){
    try{
      const r=await fetch('http://127.0.0.1:8790/api/monitor',{method:'GET',redirect:'error',signal:AbortSignal.timeout(3500)});
      if(r.ok)snapshot=await r.json();
    }catch{}
  }
  study.scan(snapshot);
  await publish();
}
async function sources(){
  for(;;){
    await study.nextSource();
    await delay(2500);
  }
}
void sources().catch(()=>{});
for(;;){
  try{await poll()}catch{if(standalone)console.error('Unable to update shadow ZIP. Check permissions and retry.') }
  await delay(30000);
}
