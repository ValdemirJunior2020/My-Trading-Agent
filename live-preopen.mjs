import {LIVE_MAX_PURCHASE_CENTS} from './live-rule-policy.mjs';
import {approvalStatus} from './live-preview.mjs';
import {liveLimitToolsVerified} from './live-order-gateway.mjs';
// Read-only report; never calls an order tool or arms the gateway.
export function preopenChecklist({discovery:d,context,safety,observation,armed,dailyRisk,monitorEnabled,coordinator,marketOpen,now=Date.now()}={}){
 const fresh=at=>Number.isFinite(Date.parse(at))&&Date.parse(at)<=now&&now-Date.parse(at)<=15000;
 const obs=d?.preflight?.cashReconciliation?.observation,approval=approvalStatus(d?.previewReport,now),s=observation?.brokerState;
 const gate=(ok,fix,detail=null)=>({status:ok?'PASS':'FAIL',fix:ok?null:fix,detail});
 const gates={
  accountVerified:gate(d?.accountVerified===true&&!!context?.account,'Reconnect the saved Robinhood MCP session; select the unique eligible Agentic account.'),
  freshPortfolio:gate(d?.portfolioRead==='VERIFIED_READ_ONLY'&&fresh(d?.portfolioSnapshot?.checkedAt),'Refresh get_portfolio; verify USD balances and an observation no older than 15 seconds.'),
  cashObservation:gate([obs?.cashCents,obs?.unleveragedBuyingPowerCents,obs?.unsettledCents,obs?.pendingDepositCents,obs?.observedCeilingCents].every(n=>Number.isSafeInteger(n)&&n>=0)&&obs.pendingDepositCents===0,'Refresh get_accounts/get_portfolio; confirm unleveraged buying power, cash, unsettled funds, and zero pending deposits.',obs??null),
  orderHistoryReconciled:gate(!!s&&safety?.pendingIntents===0,'Inspect get_equity_orders and positions; resolve unmatched, pending or external orders and cash/P&L differences. '+(observation?.reason??'')),
  orderToolSchema:gate(liveLimitToolsVerified(context?.tools),'Refresh MCP tools/list; review_equity_order and place_equity_order must expose the expected quantity, limit price, time in force, market hours and ref_id (placement) fields.'),
  approvalOff:gate(approval.status==='OFF',approval.status==='ON'?approval.message:'Start with --live-preview-test and refresh; review_equity_order must return customer_approval_required=false.',approval),
  safetyJournalHealthy:gate(safety?.storageHealthy===true,'Restore a verified safety journal backup; do not delete or reset the journal.'),
  emergencyStopClear:gate(safety?.emergencyStopped===false,'Investigate the persistent emergency stop and reconcile broker orders before any restart. Do not delete safety files.'),
  purchaseLimit:gate(!!s&&s.purchaseLimit===LIVE_MAX_PURCHASE_CENTS/100,'Resolve broker ledger/purchase-cap discrepancy: '+(observation?.reason??'refresh the broker account.'),s?{tier:'STANDARD',purchaseLimit:s.purchaseLimit,profitableRoundTrips:s.tradeStats?.profitableRoundTrips,buys:s.tradeStats?.buys}:null),
  liveAutoRequested:gate(armed===true,'Stop the old process and use LIVE-AUTO-START.bat.'),
  dailyRisk:gate(dailyRisk?.healthy===true&&dailyRisk?.halted===false,'Inspect daily risk journal and the 5% halt; do not reset the journal.'),
  monitoringEnabled:gate(monitorEnabled===true,'Check the saved monitor preference and investigate any intentional stop.')
 };
 const reportAt=Date.parse(coordinator?.checkedAt);
 const candidate=marketOpen&&Number.isFinite(reportAt)&&reportAt<=now&&now-reportAt<=90000?coordinator.candidate??null:null;
 return {status:Object.values(gates).every(g=>g.status==='PASS')?'PASS':'FAIL',checkedAt:new Date(now).toISOString(),gates,firstSignal:{status:candidate?'PASS':'WAIT',candidate,detail:candidate?'Latest evaluated candidate; per-order checks still required.':'No fresh qualified signal yet; normal before market open.'},marketOpen:!!marketOpen,executionVerified:false};
}
