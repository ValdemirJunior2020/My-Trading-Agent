// Process-local research queue. Never used for market data or trading decisions.
export function createOllamaResearchQueue({maxPending=8}={}){
 let running=false;const waiting=[];
 function drain(){
  if(running)return;
  const job=waiting.shift();if(!job)return;
  job.signal?.removeEventListener('abort',job.cancel);
  if(job.signal?.aborted){job.reject(job.signal.reason);drain();return}
  running=true;
  const timeout=AbortSignal.timeout(job.timeoutMs),signal=job.signal?AbortSignal.any([job.signal,timeout]):timeout;
  Promise.resolve().then(()=>{signal.throwIfAborted();return job.task(signal)}).then(job.resolve,job.reject).finally(()=>{running=false;drain()});
 }
 return {run(task,{signal,timeoutMs=120000,priority=0}={}){
  if(signal?.aborted)return Promise.reject(signal.reason);
  if(waiting.length>=maxPending)return Promise.reject(new Error('Ollama research queue full'));
  return new Promise((resolve,reject)=>{
   const job={task,signal,timeoutMs,priority,resolve,reject,cancel:null};
   job.cancel=()=>{const i=waiting.indexOf(job);if(i>=0){waiting.splice(i,1);reject(signal.reason)}};
   signal?.addEventListener('abort',job.cancel,{once:true});
   const i=waiting.findIndex(x=>x.priority<priority);if(i<0)waiting.push(job);else waiting.splice(i,0,job);drain();
  });
 }};
}
export const ollamaResearchQueue=createOllamaResearchQueue();
// Keep queue ownership until the entire non-streaming response is parsed.
export function queuedOllamaJson(fetcher,url,request,{timeoutMs=120000,priority=0,signal}={}){
 return ollamaResearchQueue.run(async actualSignal=>{
  const r=await fetcher(url,{...request,signal:actualSignal});
  const body=r.ok?await r.json():null;
  return {ok:r.ok,status:r.status,json:async()=>body};
 },{timeoutMs,priority,signal});
}
