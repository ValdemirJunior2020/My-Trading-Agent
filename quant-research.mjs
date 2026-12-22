// Offline research process boundary. Never imports the Robinhood client,
// execution coordinator, safety journal, or paper account.
import {spawn} from 'node:child_process';
import {access,readFile,writeFile,rename} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {regularSession} from './market-calendar.mjs';
const root=new URL('./',import.meta.url);
export const researchPython=(engine)=>fileURLToPath(new URL('.venv-research/'+engine+'/'+(process.platform==='win32'?'Scripts/python.exe':'bin/python'),root));
const names={qlib:'Qlib',nautilus:'NautilusTrader',alpaca:'Alpaca MCP'};
const fields=new Set(['engine','version','status','samples','nights','requiredNights','requiredTrainSamples','requiredTestSamples','trainSamples','testSamples','trainNights','testNights','holdoutStart','model','maePct','baselineMaePct','directionAccuracyPct','beatsBaseline','candidates','sampledDepthShares','assumedFeeBpsPerSide','maximumEntryUSD','roundTrips','incomplete','summedScenarioPnlUSD','averageScenarioPnlUSD','positiveScenarios','positions','openOrders','orderState']);
const codes=new Set(['SETUP_REQUIRED','INSUFFICIENT_DATA','INSUFFICIENT_OBSERVED_QUOTES','RESEARCH_COMPLETE','NO_COMPLETE_SIMULATED_FILLS','ENGINE_ERROR','PAPER_CREDENTIALS_REQUIRED','PAPER_ACCOUNT_UNVERIFIED','PAPER_CONNECTED','PAPER_OPEN_ORDERS_BLOCK','PAPER_POSITION_BLOCK','PAPER_CASH_BLOCK','PAPER_ACK_UNVERIFIED_CHECK_BROKER','PAPER_ORDER_ACKNOWLEDGED','PAPER_CHECK_FAILED']);
const status=(engine,code)=>({engine:names[engine],status:code});
export function cleanResearchResult(engine,value){
 if(value?.engine!==names[engine]||!codes.has(value.status))return status(engine,'ENGINE_ERROR');
 const out={};
 for(const [k,v] of Object.entries(value))if(fields.has(k)&&(v===null||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v)||typeof v==='string'&&v.length<=80&&/^[a-zA-Z0-9 ._:-]+$/.test(v)))out[k]=v;
 return out;
}
export function researchEnv(engine,env=process.env){
 const clean={};for(const [k,v] of Object.entries(env))if(['PATH','SYSTEMROOT','WINDIR','TEMP','TMP','TMPDIR','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','SYSTEMDRIVE'].includes(k.toUpperCase()))clean[k]=v;
 Object.assign(clean,{OMP_NUM_THREADS:'1',MKL_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',NUMEXPR_NUM_THREADS:'1',PYTHONUTF8:'1'});
 if(engine==='alpaca')for(const k of ['LION_ALPACA_PAPER_KEY','LION_ALPACA_PAPER_SECRET'])if(env[k])clean[k]=env[k];
 return clean;
}
export async function runResearchWorker(engine,input,{onChild=()=>{},timeoutMs=90000}={}){
 if(!Object.hasOwn(names,engine))throw Error('Unknown research engine');
 const python=researchPython(engine);try{await access(python)}catch{return status(engine,'SETUP_REQUIRED')}
 return new Promise(resolve=>{
  let buffer='',done=false,timer;const child=spawn(python,['-I','-B',fileURLToPath(new URL('research-engines/'+engine+'_worker.py',root))],{cwd:fileURLToPath(root),env:researchEnv(engine),stdio:['pipe','pipe','ignore'],windowsHide:true,shell:false});
  const finish=v=>{if(done)return;done=true;clearTimeout(timer);onChild(null);resolve(v)};
  onChild(child);timer=setTimeout(()=>{child.kill();finish(status(engine,'ENGINE_ERROR'))},timeoutMs);
  child.stdout.setEncoding('utf8');child.stdout.on('data',s=>{buffer+=s;if(buffer.length>65536){child.kill();finish(status(engine,'ENGINE_ERROR'))}});
  child.on('error',()=>finish(status(engine,'ENGINE_ERROR')));
  child.on('close',code=>{try{finish(code===0?cleanResearchResult(engine,JSON.parse(buffer.trim())):status(engine,engine==='alpaca'?'PAPER_CHECK_FAILED':'ENGINE_ERROR'))}catch{finish(status(engine,'ENGINE_ERROR'))}});
  child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(input));
 });
}
export async function saveResearchReport(file,value){
 const tmp=new URL(file.href+'.'+process.pid+'.tmp');await writeFile(tmp,JSON.stringify(value,null,2),{mode:0o600});await rename(tmp,file);
}
export function createQuantResearch({dir,getDataset,clock=Date.now,run=runResearchWorker,enabled=true}){
 const file=new URL('quant-research.json',dir),alpacaFile=new URL('quant-alpaca-status.json',dir);
 let data={mode:'SHADOW_ONLY',orderAccess:false,status:'WAITING_FOR_ARCHIVE',engines:{qlib:status('qlib','SETUP_REQUIRED'),nautilus:status('nautilus','SETUP_REQUIRED')}},busy=false,lastAttempt=-Infinity,child=null,stopped=false;
 async function restore(){try{
  const v=JSON.parse(await readFile(file,'utf8'));
  if(v.mode==='SHADOW_ONLY'&&v.orderAccess===false&&typeof v.datasetHash==='string'&&Number.isFinite(v.checkedAt))data={mode:'SHADOW_ONLY',orderAccess:false,status:'RESEARCH_REPORT',datasetHash:v.datasetHash,checkedAt:v.checkedAt,completeSymbolNights:v.completeSymbolNights,examples:v.examples,totalQuoteCases:v.totalQuoteCases,engines:{qlib:cleanResearchResult('qlib',v.engines?.qlib),nautilus:cleanResearchResult('nautilus',v.engines?.nautilus)}};
 }catch{}}
 async function tick(){
  const now=clock(),session=regularSession(now);
  // Run away from regular market hours and the last 30 minutes before open.
  const minute=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',hourCycle:'h23',minute:'2-digit'}).format(new Date(now)).replace(':',''));
  if(!enabled||stopped||busy||!session.verified||session.open||minute>=900&&minute<930||now-lastAttempt<30*60000)return;
  lastAttempt=now;busy=true;
  try{
   const dataset=getDataset();if(!dataset){data={...data,status:'ARCHIVE_UNAVAILABLE'};return}
   const hash=createHash('sha256').update(JSON.stringify(dataset)).digest('hex');
   const retry=['SETUP_REQUIRED','ENGINE_ERROR'].some(x=>Object.values(data.engines).some(v=>v.status===x));
   if(data.datasetHash===hash&&!retry)return;
   const engines={};
   for(const engine of ['qlib','nautilus']){
    if(stopped||regularSession(clock()).open)return;
    engines[engine]=cleanResearchResult(engine,await run(engine,dataset,{onChild:c=>child=c}));
   }
   if(stopped)return;
   data={mode:'SHADOW_ONLY',orderAccess:false,status:'RESEARCH_REPORT',checkedAt:clock(),datasetHash:hash,completeSymbolNights:dataset.completeSymbolNights,examples:dataset.examples.length,totalQuoteCases:dataset.totalQuoteCases,engines};
   await saveResearchReport(file,data);
  }catch{data={...data,status:'RESEARCH_UNAVAILABLE'}}finally{busy=false;child=null}
 }
 async function get(){
  let alpaca=status('alpaca','PAPER_CREDENTIALS_REQUIRED');let alpacaCheckedAt=null;
  try{const a=JSON.parse(await readFile(alpacaFile,'utf8'));alpaca=cleanResearchResult('alpaca',a.result);alpacaCheckedAt=Number.isFinite(a.checkedAt)?a.checkedAt:null}catch{}
  return {...data,status:!enabled?'DISABLED':busy?'RUNNING':data.status,alpaca,alpacaCheckedAt};
 }
 return {restore,tick,get,stop(){stopped=true;child?.kill()}};
}
