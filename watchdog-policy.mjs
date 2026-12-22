// Separate process recovery from permission to trade. Continuous research
// allows recovery outside market hours without changing the server order mode.
export function recoveryWindow(session,continuousResearch=false){return session?.verified===true&&(session.open===true||continuousResearch===true)}
export function watchdogDecision({session,continuousResearch=false,allowRecovery=true,manualInitial=false,owned=false,childRunning=false,everReady=false,portOpen=false,monitor=null,failedChecks=0,ageMs=0,startupBlocked=false}={}){
 if(!allowRecovery)return 'PAUSED';
 if(!recoveryWindow(session,continuousResearch)){
  if(manualInitial&&!childRunning&&!portOpen)return startupBlocked?'STARTUP_BLOCKED':'START_MANUAL';
  return 'WAIT_CLOSED';
 }
 if(!childRunning&&!portOpen)return startupBlocked?'STARTUP_BLOCKED':'START';
 if(!owned)return 'OBSERVE_EXTERNAL';
 if(!monitor){
  if((everReady||ageMs>=35*60000)&&failedChecks>=3)return 'RESTART';
  return 'WAIT_STARTUP';
 }
 if(monitor.providerConfigured===false)return failedChecks>=3?'RESTART':'WATCH';
 if(monitor.enabled===false)return 'PAUSED';
 if((['NETWORK','TIMEOUT','PROVIDER','AUTHORIZATION'].includes(monitor.connection?.category)&&monitor.connection.failures>=3||continuousResearch&&monitor.overnightConnectionFailed===true)&&failedChecks>=3)return 'RESTART';
 return 'WATCH';
}

// Only confirmed repeated transport errors or a stuck in-flight broker read
// are grounds for overnight recovery. Missing candles, rate limits, and
// incomplete/old historical data do not request a restart.
export function overnightConnectionFailed(h,now){
 if(h?.mode!=='SHADOW_ONLY'||h.enabled!==true||h.storage!=='OK'||!Number.isFinite(h.lastHistoryAttemptAt)||!Number.isFinite(now)||h.lastHistoryAttemptAt>now)return false;
 const age=now-h.lastHistoryAttemptAt;
 if(h.busy===true&&age>5*60000)return true;
 return age<=15*60000&&h.connectionFailures>=3&&['NETWORK','TIMEOUT','PROVIDER','AUTHORIZATION'].includes(h.lastConnectionCategory);
}
