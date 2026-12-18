import {ollamaResearchQueue} from './ollama-research-queue.mjs';
import {connectionCategory,retrySeconds} from './connection-guardian.mjs';
import {readFile,writeFile,rename,mkdir,appendFile} from 'node:fs/promises';
import {defaults,analyze,explain} from './market.mjs';
import {evaluate,rank} from './opportunity.mjs';
export async function createMonitor({provider=null,fixedSymbols=null,dir=new URL('./data/',import.meta.url),explainFn=explain,clock=Date.now}={}){
 await mkdir(dir,{recursive:true});const settingsFile=new URL('monitor-settings.json',dir);let config={...structuredClone(defaults),consolidationMinutes:20};
 try{config={...config,...JSON.parse(await readFile(settingsFile,'utf8'))}}catch(e){if(e.code!=='ENOENT')throw e}
 if(fixedSymbols)config.symbols=[...fixedSymbols];
 let enabled=false,busy=false,controller=null,timer=null,generation=0;let snapshot={status:'STOPPED',rows:[],next:null,activity:'Not started',config};const seen=new Map();let failures=0,lastSuccess=null,lastFailure=null,connection='WAITING',category=null;
 let commentaryBusy=false,commentaryController=null,lastCommentary=null;
 const log=async event=>appendFile(new URL('market-events.jsonl',dir),JSON.stringify({time:new Date().toISOString(),...event})+'\n');
 function publish(status,activity,rows=[]){snapshot={status,activity,rows,next:null,config}}
 function commentaryForDisplay(){return lastCommentary&&clock()-lastCommentary.time<=300000?'AI research from '+new Date(lastCommentary.time).toLocaleTimeString('en-US',{timeZone:'America/New_York'})+' ET (earlier scan; not a trading signal): '+lastCommentary.text:'AI commentary pending; validated market data retained.'}
 function requestCommentary(rows,g){
  snapshot.commentary=commentaryForDisplay();
  if(commentaryBusy)return;
  commentaryBusy=true;const c=new AbortController();commentaryController=c;const observedAt=clock();
  const data=rows.map(({ticker,status,reason,metrics})=>({ticker,status,reason,metrics}));
  void ollamaResearchQueue.run(signal=>explainFn(data,signal),{signal:c.signal,timeoutMs:120000,priority:0}).then(text=>{
   if(enabled&&g===generation){lastCommentary={text,time:observedAt};if(snapshot.status==='RESEARCH')snapshot.commentary=commentaryForDisplay()}
  }).catch(async e=>{if(enabled&&g===generation&&!c.signal.aborted){if(snapshot.status==='RESEARCH')snapshot.commentary=lastCommentary&&clock()-lastCommentary.time<=300000?commentaryForDisplay():'AI commentary unavailable; validated market data retained.';await log({type:'ai-commentary-error',stage:'OLLAMA',category:connectionCategory(e)}).catch(()=>{})}}).finally(()=>{commentaryBusy=false;if(commentaryController===c)commentaryController=null});
 }
 async function tick(){if(!enabled||busy)return;busy=true;const g=generation;controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),45000);let stage='SESSION';
 try{if(!provider){publish('INSUFFICIENT DATA','Robinhood adapter not verified',config.symbols.map(ticker=>({ticker,status:'INSUFFICIENT DATA',reason:'No verified connection'})));return}
 publish('CHECKING','Checking verified exchange session');const session=await provider.session(controller.signal);if(!session?.verified||!session.open){connection='WAITING FOR SESSION';publish('SUSPENDED','Exchange session closed or unverified');return}
 stage='MARKET_DATA';const rows=[];const batch=typeof provider.snapshots==='function'?await provider.snapshots(config.symbols,controller.signal):Object.fromEntries(await Promise.all(config.symbols.map(async ticker=>{try{return [ticker,await provider.snapshot(ticker,controller.signal)]}catch{return [ticker,null]}})));
 if(!enabled||g!==generation)return;
 for(const ticker of config.symbols){const raw=batch[ticker];if(!raw){rows.push({ticker,status:'INSUFFICIENT DATA',reason:'Missing verified market snapshot'});continue}const result=analyze(raw,clock());rows.push(evaluate({ticker,...result},raw,config,null,clock()))}
 if(rows.every(r=>r.status==='INSUFFICIENT DATA')){failures++;category='INCOMPLETE_DATA';connection='RETRYING';lastFailure=new Date().toISOString();publish('INSUFFICIENT DATA','Incomplete or stale feed; retry scheduled',rows);await log({type:'connection-error',stage,category,failures}).catch(()=>{});return}
 const partial=rows.some(r=>r.status==='INSUFFICIENT DATA');if(failures)await log({type:'connection-recovered',previousFailures:failures,partial}).catch(()=>{});failures=0;category=null;connection=partial?'PARTIAL':'CONNECTED';lastSuccess=new Date().toISOString();
 rows.splice(0,rows.length,...rank(rows));publish('RESEARCH','Validated snapshots; AI commentary is unverified interpretation',rows);
 requestCommentary(rows,g);
 if(!enabled||g!==generation)return;
 stage='LOGGING';
 for(const row of rows){const key=row.status+'|'+row.reason;if(seen.get(row.ticker)!==key){await log({type:'signal-change',ticker:row.ticker,status:row.status,reason:row.reason,metrics:row.metrics,pattern:row.pattern,consolidation:row.consolidation,rankScore:row.rankScore,dataTime:row.time});seen.set(row.ticker,key)}}
 }catch(e){if(enabled&&g===generation){if(stage==='LOGGING'){await log({type:'monitor-log-error',category:connectionCategory(e)}).catch(()=>{})}else{failures++;category=connectionCategory(e);connection=category==='AUTHORIZATION'?'AUTHORIZATION REQUIRED':'RETRYING';lastFailure=new Date().toISOString();publish('SUSPENDED','Market monitoring unavailable: '+category);await log({type:'connection-error',stage,category,failures}).catch(()=>{})}}}
 finally{clearTimeout(timeout);busy=false;if(enabled){const delay=failures?retrySeconds(failures,config.seconds,category):config.seconds;snapshot.next=new Date(Date.now()+delay*1000).toISOString();timer=setTimeout(tick,delay*1000)}}
 }
 return {get:()=>({...snapshot,providerConfigured:!!provider,enabled,connection:{status:enabled?connection:'STOPPED',failures,lastSuccess,lastFailure,category}}),async command(a){if(a.type==='stop'||a.type==='emergency'){enabled=false;generation++;clearTimeout(timer);controller?.abort();commentaryController?.abort();lastCommentary=null;publish('STOPPED','Monitoring stopped');await log({type:a.type});return}
 if(a.type==='settings'){if(!Array.isArray(a.symbols)||a.symbols.length<1||a.symbols.length>20||a.symbols.some(x=>typeof x!=='string'||!/^[A-Z][A-Z0-9.]{0,9}$/.test(x))||!Number.isInteger(a.seconds)||a.seconds<60||a.seconds>300||!Number.isInteger(a.consolidationMinutes)||a.consolidationMinutes<15||a.consolidationMinutes>60||a.consolidationMinutes%5!==0)throw Error('Use 1–20 valid symbols and 60–300 seconds');if(enabled||busy)throw Error('Stop monitoring before changing settings');config={symbols:fixedSymbols?[...fixedSymbols]:[...new Set(a.symbols)],seconds:a.seconds,consolidationMinutes:a.consolidationMinutes};const tmp=new URL('monitor-settings.tmp',dir);await writeFile(tmp,JSON.stringify(config));await rename(tmp,settingsFile);publish('STOPPED','Settings saved');return}
 if(a.type==='start'){if(enabled||busy)return;enabled=true;await log({type:'start'});void tick();return}throw Error('Unknown monitor command')}}
}
