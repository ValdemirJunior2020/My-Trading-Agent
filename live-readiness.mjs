// Production readiness is derived from authenticated read-only observations,
// not from unit-test counts, user balance claims or simulated paper results.
// No HTTP input can arm the execution gateway.
const fresh=(at,now,max=120000)=>Number.isFinite(Date.parse(at))&&Date.parse(at)<=now&&now-Date.parse(at)<=max;
export function liveReadiness({discovery:d,safety:s,reentry:r,now=Date.now()}={}){
 const blockers=new Set(d?.preflight?.blockers??['BROKER_PREFLIGHT_UNAVAILABLE']);
 if(d?.accountVerified!==true||d?.portfolioRead!=='VERIFIED_READ_ONLY'||!fresh(d?.portfolioSnapshot?.checkedAt,now))blockers.add('FRESH_AGENTIC_ACCOUNT_REQUIRED');
 if(d?.preflight?.cashReconciliation?.status!=='RECONCILED_NORMALIZED_EVIDENCE')blockers.add('BROKER_CASH_RECONCILIATION_REQUIRED');
 if(s?.storageHealthy!==true||s?.emergencyStopped!==false)blockers.add('SAFETY_JOURNAL_OR_EMERGENCY_STOP');
 if(s?.pendingIntents!==0)blockers.add('UNRESOLVED_LOCAL_ORDER');
 const order=d?.brokerDiagnostics?.orderAudit;
 if(order?.status!=='COMPLETE_EMPTY_OR_TERMINAL'||order?.activeCount!==0)blockers.add('BROKER_OPEN_ORDER_STATE_UNVERIFIED');
 if(r?.mode!=='ACTIVE_RULE'||r?.accountVerified!==true)blockers.add('INCEPTION_PRICE_MEMORY_UNVERIFIED');
 return {status:'BLOCKED',executionEnabled:false,blockers:[...blockers],cashObservation:d?.preflight?.cashReconciliation?.observation??null,brokerOrderAudit:order??null,checkedAt:new Date(now).toISOString()};
}

// Presentation only. Independent per-order review and authorization remain mandatory.
export function liveAutoReportingReadiness({audit,observation,marketOpen}={}){
 const gates=audit?.gates;
 const blockers=Object.entries(gates??{}).filter(([,gate])=>gate.status!=='PASS').map(([key])=>key);
 if(!gates||!Object.keys(gates).length||audit?.status!=='PASS'&&!blockers.length)blockers.push('LIVE_AUTO_CHECKLIST_UNAVAILABLE');
 if(!observation?.brokerState)blockers.push(observation?.reason??'BROKER_STATE_UNAVAILABLE');
 const enabled=marketOpen===true&&blockers.length===0&&audit?.status==='PASS';
 return {status:blockers.length?'BLOCKED':marketOpen===true?'READY_FOR_SIGNAL':'MARKET_CLOSED',blockers,executionEnabled:enabled,executionScope:'SYSTEM_READINESS_NOT_ORDER_AUTHORIZATION',orderExecutionVerified:false};
}
