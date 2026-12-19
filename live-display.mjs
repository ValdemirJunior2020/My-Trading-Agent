// Presentation only. Never authorizes an order or changes a safety gate.
export function liveDisplay({armed,marketOpen,monitorEnabled,discovery,safety,approval,dailyRisk,observation,now=Date.now()}={}){
 const show=(label,detail)=>({label,detail});
 if(armed!==true)return show('PAPER ONLY · REAL ORDERS OFF','Paper trading and market research. Live automatic trading is not requested.');
 const blocked=detail=>show('LIVE AUTO · BLOCKED',detail);
 if(safety?.emergencyStopped===true||dailyRisk?.halted===true)return blocked('Emergency STOP or daily risk halt is active.');
 if(safety?.storageHealthy!==true||dailyRisk?.healthy!==true)return blocked('Safety journal or daily risk state unavailable.');
 if(safety.pendingIntents!==0)return blocked('An existing order must reconcile before another may be submitted.');
 if(monitorEnabled!==true)return blocked('Monitoring is paused.');
 if(discovery?.accountVerified!==true)return blocked('Waiting for verified Robinhood Agentic account.');
 if(approval?.status!=='OFF')return blocked(approval?.message??'Broker approval status unavailable.');
 const fresh=t=>Number.isFinite(Date.parse(t))&&Date.parse(t)<=now&&now-Date.parse(t)<=15000;
 const stale=!fresh(discovery?.portfolioSnapshot?.checkedAt)||!fresh(discovery?.brokerDiagnostics?.reads?.get_realized_pnl?.pnlSnapshot?.checkedAt);
 const refreshing=stale&&observation?.reason==='Fresh dedicated Agentic cash account, portfolio and realized P/L required';
 if(!observation?.brokerState&&!refreshing)return blocked(observation?.reason??'Broker execution evidence unavailable.');
 if(!marketOpen)return show('LIVE AUTO · WAITING FOR MARKET','Paper and real accounts are separate. Market closed; fresh broker evidence and order review are required at the next eligible session.');
 if(refreshing)return show('LIVE AUTO · REFRESHING BROKER DATA','Waiting for fresh account and realized P/L evidence. No new order may be submitted using stale data.');
 return show('LIVE AUTO · MONITORING','Paper and real accounts are separate. Orders require a qualifying signal, fresh broker evidence and per-order review.');
}
