// Market-aware supervisor policy: no automatic starts/restarts outside regular hours.
// A deliberately stopped monitor is not a connection outage. Never terminate an
// unowned process; a different launcher or application may own port 8790.
export function watchdogDecision({session,allowRecovery=true,manualInitial=false,owned=false,childRunning=false,everReady=false,portOpen=false,monitor=null,failedChecks=0,ageMs=0,startupBlocked=false}={}){
 if(!allowRecovery)return 'PAUSED';
 if(!session?.verified||!session.open){
  if(manualInitial&&!childRunning&&!portOpen)return startupBlocked?'STARTUP_BLOCKED':'START_MANUAL';
  return 'WAIT_CLOSED';
 }
 if(!childRunning&&!portOpen)return startupBlocked?'STARTUP_BLOCKED':'START';
 if(!owned)return 'OBSERVE_EXTERNAL';
 if(!monitor){
  // Before bind, OAuth may be waiting for interactive consent (up to 30 min).
  if((everReady||ageMs>=35*60000)&&failedChecks>=3)return 'RESTART';
  return 'WAIT_STARTUP';
 }
 if(monitor.providerConfigured===false)return failedChecks>=3?'RESTART':'WATCH';
 if(monitor.enabled===false)return 'PAUSED';
 const c=monitor.connection;
 if(['NETWORK','TIMEOUT','PROVIDER','AUTHORIZATION'].includes(c?.category)&&c.failures>=3&&failedChecks>=3)return 'RESTART';
 return 'WATCH';
}

