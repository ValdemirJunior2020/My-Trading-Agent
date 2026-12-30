// Read-only personal-use research subprocess; no broker credentials or order APIs.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {existsSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {FOCUS_SYMBOLS} from './original-focus.mjs';
export const RESEARCH_CATEGORIES=Object.freeze({earnings:'Earnings calendar',news:'Company news',fundamentals:'Financial fundamentals',shortInterest:'Short interest',insiders:'Insider activity',analysts:'Analyst ratings',institutions:'Institutional activity'});
const keys=Object.keys(RESEARCH_CATEGORIES), run=promisify(execFile);
const script=fileURLToPath(new URL('./research-intelligence-provider.py',import.meta.url));
const missing=(status='UNAVAILABLE')=>Object.fromEntries(keys.map(k=>[k,{status}]));
function selectPython(env){
 if(env.LION_RESEARCH_PYTHON&&isAbsolute(env.LION_RESEARCH_PYTHON)&&existsSync(env.LION_RESEARCH_PYTHON))return env.LION_RESEARCH_PYTHON;
 if(process.platform!=='win32'||!env.USERPROFILE)return null;
 const root=join(env.USERPROFILE,'Downloads','TRADING-TOOLS','ALPACA-DAILY-TRADING','VWPO-Research-Lab','research');
 return ['openbb','tradingagents'].map(k=>join(root,'.venv-'+k,'Scripts','python.exe')).find(existsSync)??null;
}
const safeEnv=env=>Object.fromEntries(Object.entries(env).filter(([k])=>/^(path|systemroot|windir|temp|tmp|tmpdir|userprofile|home|localappdata|appdata|lang|lc_all)$/i.test(k)));
function bounded(value,depth=0){
 if(depth>4)return null;
 if(typeof value==='string')return value.slice(0,300);
 if(typeof value==='number'&&Number.isFinite(value))return value;
 if(value===null)return null;
 if(Array.isArray(value))return value.slice(0,5).map(v=>bounded(v,depth+1));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).slice(0,18).filter(([k])=>/^[A-Za-z][A-Za-z0-9 _-]{0,60}$/.test(k)&&!['constructor','prototype'].includes(k)).map(([k,v])=>[k,bounded(v,depth+1)]));
 return null;
}
export function normalizeSupplement(raw,ticker,now){
 const out=missing();
 if(raw?.symbol===ticker)for(const k of keys){
  const row=raw.categories?.[k];
  if(row?.status==='RATE_LIMITED'){out[k]={status:'RATE_LIMITED'};continue}
  if(row?.status!=='RECEIVED'||!row.data||typeof row.data!=='object'||!Object.keys(row.data).length)continue;
  out[k]={status:'RECEIVED',data:bounded(row.data),note:typeof row.note==='string'?row.note.slice(0,300):'Provider data; contextual only.'};
 }
 return {ticker,checkedAt:now,categories:out};
}
export function createResearchSupplement({env=process.env,clock=Date.now,python=selectPython(env),invoke=run}={}){
 const cache=new Map();let backoff=0;
 return {configured:!!python,async get(ticker,signal){
  const now=clock();const unavailable=status=>({ticker,checkedAt:now,categories:missing(status)});
  if(!FOCUS_SYMBOLS.includes(ticker))return unavailable('NOT_APPLICABLE');
  if(!python)return unavailable('PYTHON_NOT_CONFIGURED');
  if(signal?.aborted)return unavailable('CANCELLED');
  const prior=cache.get(ticker);if(prior&&now-prior.checkedAt<60*60000)return structuredClone(prior);
  if(now<backoff)return unavailable('RATE_LIMITED');
  try{
   const {stdout}=await invoke(python,['-I',script,ticker],{env:safeEnv(env),signal,timeout:60000,maxBuffer:65536,windowsHide:true,encoding:'utf8'});
   signal?.throwIfAborted();const result=normalizeSupplement(JSON.parse(stdout),ticker,clock());
   if(Object.values(result.categories).some(r=>r.status==='RATE_LIMITED'))backoff=clock()+30*60000;
   cache.set(ticker,result);return structuredClone(result);
  }catch{return unavailable(signal?.aborted?'CANCELLED':'UNAVAILABLE')}
 }};
}
