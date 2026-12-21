import {createLiveOrderGateway} from './live-order-gateway.mjs';
import {planFreshIntent} from './live-fresh-planner.mjs';
// An internal coordinator, not an HTTP order endpoint. Production defaults to
// read-only; a trusted adapter must supply fresh evidence at BOTH gateway checks.
export function createLiveExecutionCoordinator({client,safety,enabled=false,authorize=null,getProductionReadiness=null,supervised=false,clock=Date.now,nonRegularEnabled=false}={}){
 const gateway=createLiveOrderGateway({client,safety,enabled,authorize,clock,nonRegularEnabled});let busy=false,reviewDay=null,wholeRejected=new Set(),report={mode:supervised?'SUPERVISED_MANUAL':enabled?'LIVE_AUTO':'SHADOW',status:'WAITING_FOR_BROKER_STATE',executionEnabled:false};
 const set=(status,extra={})=>{report={mode:supervised?'SUPERVISED_MANUAL':enabled?'LIVE_AUTO':'SHADOW',status,executionEnabled:enabled&&!supervised,checkedAt:new Date(clock()).toISOString(),...extra};return structuredClone(report)};
 return {get:()=>structuredClone(report),async cycle({account,tools,brokerState,config,quotes,snapshots,symbols}={}){
  if(busy)return structuredClone(report);busy=true;
  try{
   const safe=safety?.get();if(!safe||safe.storageHealthy!==true||safe.emergencyStopped!==false||safe.pendingIntents!==0)return set('BLOCKED',{reason:'Safety stop, unavailable journal or unresolved order'});
   const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(clock()));
   if(reviewDay!==day){wholeRejected=new Set();reviewDay=day}
   const wholeOnlySymbols=()=>[...new Set([...(brokerState?.wholeOnlySymbols??[]),...wholeRejected])];
   let planned=planFreshIntent({brokerState,config,quotes,snapshots,symbols,wholeOnlySymbols:wholeOnlySymbols(),now:clock()});
   if(!planned.candidate)return set(planned.status,{reason:planned.reason??'No candidate'});
   if(supervised)return set('AWAITING_MANUAL_APPROVAL',{candidate:planned.candidate,expiresAt:new Date(clock()+60000).toISOString(),reason:'Review and manually enter the order in Robinhood. Lion does not submit.'});
   if(!enabled||brokerState.shadowOnly===true||brokerState.verifiedForExecution!==true||typeof authorize!=='function')return set('SHADOW_INTENT',{candidate:planned.candidate,reason:'No authenticated order authorization'});
   if(typeof getProductionReadiness==='function'){const readiness=getProductionReadiness();if(readiness?.executionEnabled!==true||readiness?.blockers?.length!==0)return set('BLOCKED',{candidate:planned.candidate,reason:'Production broker readiness not established'});}
   const rejected=[];
   for(let i=0;i<=(symbols?.length??0);i++){
    const outcome=await gateway.submit({account,tools,candidate:planned.candidate});
    if(!outcome.fractionalRejected)return set(outcome.status,{candidate:planned.candidate,reason:outcome.reason??'Awaiting broker reconciliation',fractionalRejections:rejected});
    const ticker=planned.candidate.ticker;wholeRejected.add(ticker);rejected.push({ticker,reason:outcome.reason});
    planned=planFreshIntent({brokerState,config,quotes,snapshots,symbols,wholeOnlySymbols:wholeOnlySymbols(),now:clock()});
    if(!planned.candidate)return set('WAIT',{reason:'No affordable qualifying whole-share or supported fractional candidate; '+outcome.reason,fractionalRejections:rejected});
   }
   return set('BLOCKED',{reason:'Fractional review alternatives exhausted',fractionalRejections:rejected});
  }catch{return set('BLOCKED',{reason:'Execution coordinator unavailable; no assumed order fill'})}finally{busy=false}
 }};
}
