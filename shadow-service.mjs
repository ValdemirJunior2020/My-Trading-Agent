import {Worker} from 'node:worker_threads';
export function startShadow(server,update){
  const env={LION_SEC_USER_AGENT:process.env.LION_SEC_USER_AGENT||process.env.SEC_USER_AGENT||''};
  const worker=new Worker(new URL('./shadow-runner.mjs',import.meta.url),{
    env,execArgv:[],resourceLimits:{maxOldGenerationSizeMb:160}
  });
  let latest;
  function unavailable(){update({...latest,mode:'SHADOW ONLY',monitor:'WORKER_OFFLINE'})}
  worker.on('error',unavailable);
  worker.on('exit',unavailable);
  worker.on('message',report=>{
    if(report?.mode!=='SHADOW ONLY'||!Array.isArray(report.symbols)||report.symbols.length>9)return;
    latest=report;update(report);
  });
  worker.unref();
  server.once('close',()=>void worker.terminate());
}
