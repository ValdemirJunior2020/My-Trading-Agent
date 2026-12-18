// Background read-only refresh. No submit/arm path.
export function startLiveRefresh({enabled,discover,intervalMs=45000,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 if(!enabled)return {stop(){}};
 if(typeof discover!=='function'||!Number.isFinite(intervalMs)||intervalMs<=0)throw Error('Invalid live refresh settings');
 let stopped=false,timer;
 async function run(){
  if(stopped)return;
  try{await discover()}catch{}finally{
   if(!stopped){timer=setTimer(run,intervalMs);timer?.unref?.()}
  }
 }
 void run();
 return {stop(){stopped=true;if(timer!==undefined)clearTimer(timer)}};
}
