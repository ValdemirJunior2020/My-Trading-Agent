// Local research only. Model output never grants trading or order authority.
import {ollamaResearchQueue} from './ollama-research-queue.mjs';
export const RESEARCH_MODELS=Object.freeze(['qwen3.5:9b','qwen3:8b','qwen3:4b']);
const URL='http://127.0.0.1:11434/api/generate';
const text=raw=>typeof raw==='string'&&raw.trim()?raw.trim():null;

// Call directly only while owning the existing research queue (e.g. monitor commentary).
export async function generateResearch(payload,{fetcher=fetch,signal,accept=text,attemptTimeoutMs=25000}={}){
 let lastError;
 for(const model of RESEARCH_MODELS){
  signal?.throwIfAborted();
  const deadline=AbortSignal.timeout(attemptTimeoutMs),attemptSignal=signal?AbortSignal.any([signal,deadline]):deadline;
  try{
   const r=await fetcher(URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,model,stream:false,think:false,options:{num_ctx:8192,...payload.options}}),signal:attemptSignal});
   attemptSignal.throwIfAborted();
   if(!r.ok){const e=Error('HTTP '+r.status);e.serviceBusy=r.status===503;throw e}
   const j=await r.json();attemptSignal.throwIfAborted();
   const value=j.done_reason==='length'?null:accept(j.response);
   if(value===null||value===undefined||value===false)throw Error('EMPTY_RESPONSE');
   return {model,value};
  }catch(e){
   signal?.throwIfAborted();
   // Service-wide overload is handled by the existing retry schedule, not a burst of more calls.
   if(e.serviceBusy)throw e;
   lastError=e;
  }
 }
 throw lastError??Error('EMPTY_RESPONSE');
}
export function queuedResearch(payload,{fetcher=fetch,signal,accept,timeoutMs=120000,priority=0,attemptTimeoutMs}={}){
 return ollamaResearchQueue.run(actualSignal=>generateResearch(payload,{fetcher,signal:actualSignal,accept,attemptTimeoutMs}),{signal,timeoutMs,priority});
}
