import http from 'node:http';
import {mkdir,readFile,writeFile,rename,open,unlink,stat} from 'node:fs/promises';
import {join,resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {snapshot} from './market-data.mjs';
import {session} from './calendar.mjs';
import {newState,step,publicState} from './engine.mjs';
const root=fileURLToPath(new URL('.',import.meta.url)),dist=join(root,'dist');
const port=Number(process.env.VWPO_PORT||8796);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid VWPO_PORT');
const dir=join(root,'data'),file=join(dir,'state.json'),lock=join(dir,'research.lock');
await mkdir(dir,{recursive:true});
let lockHandle;
try{lockHandle=await open(lock,'wx')}catch(e){
 if(e.code!=='EEXIST')throw e;
 let pid;try{pid=Number(await readFile(lock,'utf8'))}catch{}
 if(!Number.isInteger(pid)||pid<=0)throw Error('Research lock requires manual inspection');
 try{process.kill(pid,0);throw Error('Research lab already running')}catch(x){if(x.code!=='ESRCH')throw x}
 await unlink(lock);lockHandle=await open(lock,'wx')
}
await lockHandle.writeFile(String(process.pid));await lockHandle.close();
let state;
try{state=JSON.parse(await readFile(file,'utf8'));if(state.version!==1||state.accounts?.length!==2||!Array.isArray(state.events)||!state.accounts.every(a=>a.initial===500&&Number.isFinite(a.cash)&&Array.isArray(a.positions)&&Array.isArray(a.unsettled)&&Array.isArray(a.trades)))throw Error('Invalid research state')}
catch(e){if(e.code!=='ENOENT'){await unlink(lock);throw Error('Research state cannot be read; preserve it and investigate')}state=newState()}
const save=async s=>{const tmp=file+'.tmp';await writeFile(tmp,JSON.stringify(s,null,2),{mode:0o600});await rename(tmp,file)};
await save(state);
let serial=Promise.resolve(),busy=false,shutting=false;
function transaction(fn){const p=serial.then(fn);serial=p.catch(()=>{});return p}
async function baseline(){
 try{
  const r=await fetch('http://127.0.0.1:8790/api/lab',{method:'GET',redirect:'error',signal:AbortSignal.timeout(4000)});if(!r.ok)return null;
  const a=(await r.json()).freshStart;if(!a||!Number.isFinite(a.equity)||!Number.isFinite(a.net))return null;
  return {label:'Lion Fresh Start (existing paper, different baseline)',equity:a.equity,net:a.net,realized:Number.isFinite(a.realized)?a.realized:null,observedAt:new Date().toISOString()};
 }catch{return null}
}
async function lionEvidence(){
 try{
  const r=await fetch('http://127.0.0.1:8790/api/research-intelligence',{method:'GET',redirect:'error',signal:AbortSignal.timeout(4000)});
  if(!r.ok)return null;const j=await r.json(),report=j.lastReport;
  if(j.mode!=='RESEARCH_ONLY'||j.orderAccess!==false||!report||!report.ticker)return null;
  const sources=(report.sources||[]).filter(x=>/^[NFE]/.test(x.id)&&typeof x.url==='string').slice(0,12).flatMap(x=>{try{const u=new URL(x.url);if(u.protocol!=='https:'||u.username||u.password)return [];return [{label:String(x.label).slice(0,160),asOf:String(x.asOf).slice(0,50),title:String(x.data?.title||x.data?.name||x.data?.form||x.label).slice(0,260),url:u.href}]}catch{return []}});
  return {ticker:String(report.ticker).slice(0,10),finishedAt:report.finishedAt,status:report.status,sources,coverage:report.coverage};
 }catch{return null}
}
async function aiCommentary(s){
 if(process.env.VWPO_OLLAMA!=='1'||s.feed.status!=='CONNECTED')return null;
 const rows=s.watchlist.filter(x=>x.qualified).slice(0,3).map(({symbol,strategy,score,reason})=>({symbol,strategy,score,reason}));
 if(!rows.length)return null;
 const model=process.env.VWPO_OLLAMA_MODEL||'qwen3:4b';
 try{const r=await fetch('http://127.0.0.1:11434/api/generate',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(20000),body:JSON.stringify({model,stream:false,keep_alive:0,options:{temperature:0,num_predict:120},prompt:'Summarize only supplied research evidence; no recommendations, new facts, prices or orders. Unverified interpretation: '+JSON.stringify(rows)})});if(!r.ok)return null;const v=await r.json();return {model,text:String(v.response||'').slice(0,1200),at:new Date().toISOString()}}catch{return null}
}
let aiAt=0;
async function tick(){
 if(busy||shutting)return;busy=true;
 try{
  const now=Date.now(),ss=session(now),feed=ss.open?await snapshot(now):{source:process.env.VWPO_DATA_SOURCE==='alpaca'?'Alpaca paper':'Lion monitor',kind:'READ_ONLY',status:'CLOSED',reason:ss.verified?'Regular market closed · monitoring resumes automatically':'Calendar unverified',rows:[]};
  const [base,evidence]=await Promise.all([baseline(),lionEvidence()]);await transaction(async()=>{const next=step(state,feed,Date.now());next.baseline=base??state.baseline;next.externalEvidence=evidence??state.externalEvidence??null;const item=next.research.agents.find(a=>a.name==='Fundamental & news');if(item&&evidence){item.status=evidence.sources.length?'DATED EVIDENCE':'NO DATA';item.detail=evidence.ticker+' · '+evidence.sources.length+' source records, context only'}await save(next);state=next});
  if(Date.now()-aiAt>1800000){aiAt=Date.now();const note=await aiCommentary(state);if(note)await transaction(async()=>{const next={...state,commentary:note};await save(next);state=next})}
 }catch{await transaction(async()=>{state={...state,paused:true,feed:{status:'PAUSED',reason:'Persistence or engine error; investigate before resuming'}};await save(state).catch(()=>{})})}finally{busy=false}
}
const send=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body))};
const origin=new Set(['http://127.0.0.1:'+port,'http://localhost:'+port]);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};
const server=http.createServer(async(req,res)=>{
 try{
  if(!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host))return send(res,403,{error:'Loopback host required'});
  const url=new URL(req.url,'http://127.0.0.1:'+port);
  if(req.method==='GET'&&url.pathname==='/api/health')return send(res,200,{service:'vwpo-research-lab',mode:'SIMULATED_ONLY',status:state.feed.status,paused:state.paused});
  if(req.method==='GET'&&url.pathname==='/api/state')return send(res,200,publicState(state));
  if(req.method==='GET'&&url.pathname==='/api/export'){res.writeHead(200,{'Content-Type':'application/json','Content-Disposition':'attachment; filename="vwpo-research-report.json"','Cache-Control':'no-store'});return res.end(JSON.stringify(publicState(state),null,2))}
  if(req.method==='POST'&&url.pathname==='/api/control'){
   if(!origin.has(req.headers.origin)||req.headers['content-type']!=='application/json')return send(res,403,{error:'Local origin only'});
   let body='';for await(const chunk of req){body+=chunk;if(body.length>512)return send(res,413,{error:'Too large'})}
   const p=JSON.parse(body);if(!['pause','resume'].includes(p.action))return send(res,400,{error:'Only pause/resume allowed'});
   await transaction(async()=>{const next={...state,paused:p.action==='pause'};await save(next);state=next});return send(res,200,{paused:state.paused});
  }
  if(req.method!=='GET'||url.pathname.startsWith('/api/'))return send(res,404,{error:'Not found'});
  const path=url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname);
  const target=resolve(dist,'.'+path);if(!target.startsWith(resolve(dist)+String.fromCharCode(process.platform==='win32'?92:47))||!types[extname(target)])return send(res,404,{error:'Not found'});
  const content=await readFile(target);res.writeHead(200,{'Content-Type':types[extname(target)],'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"});return res.end(content);
 }catch(e){return send(res,e.code==='ENOENT'?404:500,{error:e.code==='ENOENT'?'Dashboard not built: npm run build':'Research request failed'})}
});
server.on('error',async()=>{await unlink(lock).catch(()=>{});console.error('Research port unavailable; Lion untouched.');process.exit(1)});
server.listen(port,'127.0.0.1',()=>{console.log('VWPO Research Lab: http://127.0.0.1:'+port+' · SIMULATED ONLY');void tick()});
const timer=setInterval(tick,60000);
async function stop(){if(shutting)return;shutting=true;clearInterval(timer);server.close();await serial;await unlink(lock).catch(()=>{});process.exit(0)}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
