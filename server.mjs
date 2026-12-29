import {createQuantResearch} from './quant-research.mjs';
import {createOvernightResearch} from './overnight-research.mjs';
import {createResearchIntelligence} from './research-intelligence.mjs';
import {liveClockStatus} from './live-clock.mjs';
import {createLivePriceMemory30d} from './live-price-memory-30d.mjs';
import {liveMarketSession,sessionIdentity} from './live-market-session.mjs';
import {readNonRegular} from './live-nonregular-data.mjs';
import {liveDisplay} from './live-display.mjs';
import {preopenChecklist} from './live-preopen.mjs';
import {approvalStatus} from './live-preview.mjs';
import {liveAutoState,observeLiveProfitPeaks,liveAutoEvidence,createDailyRisk,cancelStoppedOrder} from './live-auto.mjs';
import {priceHistory} from './price-memory.mjs';
import {supervisedBrokerState} from './live-supervised.mjs';
import {liveReadiness,liveAutoReportingReadiness} from './live-readiness.mjs';
import {observedLiveReentry} from './live-reentry.mjs';
import {createLiveExecutionCoordinator} from './live-execution-coordinator.mjs';
import {createLiveDiscovery} from './live-discovery.mjs';
import {createMarketAwareness} from './market-awareness.mjs';
import {LIVE_INITIAL_BASE} from './live-realized.mjs';
import {startLiveRefresh} from './live-refresh.mjs';
import {createLiveSafety,calculateLiveVault,liveAnalysisArchive} from './live-safety.mjs';
import {analysisArchive} from './analysis-export.mjs';
import {createValidation} from './validation-lab.mjs';
import {FOCUS_SYMBOLS,heldExitQuoteSymbols} from './original-focus.mjs';
import {createNightly} from './nightly-research.mjs';
import {monteCarlo} from './monte-carlo.mjs';
import {createLab,labStep,labReport,labCommand,upgradeLab,autoStartLab,activeAccounts,executionAccounts,ensureFreshStart,activateFreshOnly} from './lab.mjs';
import {positions,setPositions,invested,addVirtualCapital} from './portfolio.mjs';
import http from 'node:http';
import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {initial,apply,report,day} from './paper.mjs';
import {connectionCategory} from './connection-guardian.mjs';
import {appendFile} from 'node:fs/promises';
import {createMonitor} from './monitor.mjs';
import {createProvider} from './robinhood-data.mjs';
import {replay} from './replay.mjs';
import {payload,normalizeBars,normalizeQuote,regularSession} from './robinhood-data.mjs';
import {createTraining,universe} from './training.mjs';
import {eligiblePool,nextBatch,researchPool,setExpandedUniverse} from './research-universe.mjs';
import {createSmartHunter} from './smart-hunter.mjs';
import {createResearchReview} from './research-review.mjs';
import {reviewLab} from './trade-analytics.mjs';
import {loadDirectory} from './symbol-directory.mjs';
import {positionView} from './position-view.mjs';
import {automaticStep,configureAutomation} from './auto-paper.mjs';
let provider=null,historyCall=null,quoteCall=null,liveClient=null;
if(process.argv.includes('--robinhood')){try{const {connectRobinhood,marketCall}=await import('./robinhood.mjs');const client=await connectRobinhood();liveClient=client;historyCall=(args)=>marketCall(client,'get_equity_historicals',args);quoteCall=(args)=>marketCall(client,'get_equity_quotes',args);provider=createProvider((name,args,signal)=>{if(signal?.aborted)throw Error('Stopped');return marketCall(client,name,args)});console.log('Robinhood market session authenticated. '+(process.argv.includes('--live-auto')?'LIVE_AUTO requested; safety gates apply.':'Read-only Agentic discovery; orders disabled.'))}catch{console.error('Robinhood authentication failed; starting offline.')}} 
const liveDiscoveryEnabled=process.argv.includes('--robinhood')&&!process.argv.includes('--no-live-discovery');
const monitor=await createMonitor({provider,fixedSymbols:FOCUS_SYMBOLS});
const dir=new URL('./data/',import.meta.url),file=new URL('paper.json',dir),tmp=new URL('paper.tmp',dir);await mkdir(dir,{recursive:true});let state;
const liveSafety=await createLiveSafety(dir);
const liveAuto=liveDiscoveryEnabled&&process.argv.includes('--live-auto');
const allowFractionalMarket=liveAuto&&process.argv.includes('--fractional-market');
const nonRegularEnabled=liveAuto&&process.argv.includes('--overnight-sell-only');
const dailyRisk=await createDailyRisk(dir);
const priceMemoryEnabled=liveAuto; // Original 30-day buy filter is ON for live only.
const priceMemory30d=createLivePriceMemory30d({historyCall,symbols:FOCUS_SYMBOLS});
let liveInputs=null;
const liveDiscovery=createLiveDiscovery({client:liveClient,enabled:liveDiscoveryEnabled,previewTest:process.argv.includes('--live-preview-test'),onOrderRead:input=>liveSafety.reconcileBrokerRead(input),onObservedFills:async report=>{const temp=new URL('live-observed-fills.tmp',dir),target=new URL('live-observed-fills.json',dir);await writeFile(temp,JSON.stringify(report,null,2),{mode:0o600});await rename(temp,target)}});
// Live vault calculation remains fail-closed until realized P/L and inception history are verified.
const liveVault=()=>{
 const d=liveDiscovery.get(),p=d.portfolioSnapshot,r=d.brokerDiagnostics?.reads?.get_realized_pnl?.pnlSnapshot;
 const fresh=t=>Number.isFinite(Date.parse(t))&&Date.now()-Date.parse(t)>=0&&Date.now()-Date.parse(t)<=120000;
 const verified=d.accountVerified===true&&d.portfolioRead==='VERIFIED_READ_ONLY'&&!!r&&fresh(p?.checkedAt)&&fresh(r?.checkedAt);
 const vault=calculateLiveVault({initialBase:LIVE_INITIAL_BASE,base:LIVE_INITIAL_BASE,realized:r?.realized,cash:p?.cash,buyingPower:p?.buyingPower,equity:p?.totalValue,verified});
 const observed=liveAuto?autoObservation():null;const enabled=!!observed?.brokerState;return {...vault,executionEnabled:enabled,spendable:enabled?Math.max(0,Math.min(vault.spendable,observed.brokerState.cash-observed.brokerState.realized)):vault.spendable,spendableVerified:enabled||d.preflight?.cashReconciliation?.status==='RECONCILED_NORMALIZED_EVIDENCE',initialBase:LIVE_INITIAL_BASE,realized:verified?r.realized:null,dailyRealized:verified?r.dailyRealized:null,weeklyRealized:verified?r.weeklyRealized:null,tradeCount:verified?r.tradeCount:null};
};
const autoObservation=()=>liveAutoState(liveDiscovery.get(),liveDiscovery.executionContext(),liveSafety,Date.now(),nonRegularEnabled);
async function authorizeLive({account,candidate}){
 if(!liveAuto||!liveInputs||!monitorAuto)return null;
 if(candidate?.side==='BUY'&&(!liveClockStatus(liveClient).buyAllowed||!regularSession(Date.now()).open||priceMemoryEnabled&&!priceMemory30d.check(candidate.ticker,Number(candidate.limitPrice)).allowed))return null;
 await liveDiscovery.discover();const d=liveDiscovery.get(),context=liveDiscovery.executionContext(),observed=liveAutoState(d,context,liveSafety,Date.now(),nonRegularEnabled);
 if(!observed.brokerState||!await dailyRisk.check(d.portfolioSnapshot.totalValue)){if(dailyRisk.get().halted)await liveSafety.stop();return null}
 if(candidate?.side==='BUY'&&(!liveClockStatus(liveClient).buyAllowed||!regularSession(Date.now()).open||priceMemoryEnabled&&!priceMemory30d.check(candidate.ticker,Number(candidate.limitPrice)).allowed))return null;
 return liveAutoEvidence({account,candidate,observed,context,input:liveInputs,now:Date.now()});
}
const liveCoordinator=createLiveExecutionCoordinator({client:liveClient,safety:liveSafety,enabled:liveAuto,supervised:!liveAuto,authorize:authorizeLive,nonRegularEnabled,allowFractionalMarket,checkBuyPrice:priceMemoryEnabled?(ticker,price,now)=>priceMemory30d.check(ticker,price,now):null});
const liveReentryStatus=()=>{const observed=liveAuto&&autoObservation();if(observed?.brokerState){const sales=observed.brokerState.state.trades;return {mode:'ACTIVE_RULE',status:'BROKER_HISTORY_RECONCILED',accountVerified:true,observedSales:sales.length,symbols:FOCUS_SYMBOLS.map(t=>priceHistory(sales,t))}}return observedLiveReentry(liveDiscovery.get())};
// One read-only readiness snapshot for dashboard and exports. This is reporting,
 // not authorization: every actual order still passes the private gateway.
const liveStatus=()=>{
 const now=Date.now(),discovery=liveDiscovery.get(),context=liveDiscovery.executionContext(),safety=liveSafety.get(),reentry=liveReentryStatus(),observation=liveAuto?liveAutoState(discovery,context,liveSafety,now,nonRegularEnabled):null;
 const marketOpen=liveMarketSession(now,nonRegularEnabled).open,approval=approvalStatus(discovery.previewReport,now),risk=dailyRisk.get(),coordinator=liveCoordinator.get();
 let display=liveDisplay({armed:liveAuto,marketOpen,monitorEnabled:monitorAuto,discovery,safety,approval,dailyRisk:risk,observation,now});
 const audit=liveAuto?preopenChecklist({discovery,context,safety,observation,armed:liveAuto,dailyRisk:risk,monitorEnabled:monitorAuto,coordinator,marketOpen,now}):null;
 const readiness=liveAuto?liveAutoReportingReadiness({audit,observation,marketOpen}):liveReadiness({discovery,safety,reentry,now});
 const executionEnabled=readiness.executionEnabled===true;
 const clockStatus=liveAuto?liveClockStatus(liveClient,now):{status:'OFF',buyAllowed:false};
 if(liveAuto&&display.label==='LIVE AUTO · MONITORING'&&!executionEnabled)display={label:'LIVE AUTO · BLOCKED',detail:readiness.blockers.join(', ')||readiness.status};
 if(nonRegularEnabled&&!regularSession(now).open&&display.label==='LIVE AUTO · MONITORING')display={...display,detail:'SELL ONLY outside regular hours. No purchases; qualifying full whole-share profitable limit exits require fresh broker evidence and per-order review.'};
 display={...display,detail:display.detail+' · 30-day price memory: '+(priceMemoryEnabled?'ON':'OFF')+(liveAuto&&clockStatus.status!=='OK'?' · '+clockStatus.reason:'')};
 return {...discovery,liveAutoRequested:liveAuto,clockStatus,allowFractionalMarket,nonRegularEnabled,nonRegularOrderPolicy:nonRegularEnabled?'SELL_ONLY':'DISABLED',priceMemory30d:priceMemoryEnabled?priceMemory30d.report():{mode:'OFF'},display,approval,safety:{...safety,executionScope:'JOURNAL_ONLY_NO_ORDER_SUBMISSION'},vault:{...liveVault(),executionEnabled,executionScope:'SYSTEM_READINESS_NOT_ORDER_AUTHORIZATION'},reentry,readiness,supervised:(({status,reason})=>({status,reason}))(supervisedBrokerState(discovery)),auto:liveAuto?(({status,reason,brokerState,lastClosedTrade})=>({status,reason,tradeStats:brokerState?.tradeStats??null,purchaseLimit:brokerState?.purchaseLimit??null,lastClosedTrade:brokerState?.state?.trades?.at(-1)??lastClosedTrade??null,dailyRisk:risk,profitPolicy:'LIVE_TRAILING_PROFIT_1_DOLLAR_PEAK_30_PERCENT_GIVEBACK_90_CENT_FLOOR'}))(observation):null,coordinator:{...coordinator,executionScope:'COORDINATOR_CONFIGURED_MODE'},preflight:discovery.preflight?{...discovery.preflight,executionScope:'LEGACY_SETTLEMENT_RESULT_WITH_SHARED_CASH_OBSERVATIONS',explicitSettledCashRequirementAppliesToLiveAuto:false}:null,executionEnabled};
};
try{state=JSON.parse(await readFile(file,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e;state=initial()}
setPositions(state,positions(state));
for(const t of state.trades){t.openedDay??=day(t.opened);t.closedDay??=day(t.closed)}
const labFile=new URL('lab.json',dir),labTmp=new URL('lab.tmp',dir);let lab;try{lab=JSON.parse(await readFile(labFile,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e;lab=createLab()}const needsLabMigration=!lab.accounts['hold-until-profit']||!lab.accounts['forward-5000']||!lab.accounts['forward-2000'];upgradeLab(lab);const freshCreated=ensureFreshStart(lab);const retired=activateFreshOnly(lab);const labStarted=autoStartLab(lab);if(needsLabMigration||labStarted||freshCreated||retired){await writeFile(labTmp,JSON.stringify(lab,null,2));await rename(labTmp,labFile)}
const validation=createValidation({dir,accounts:()=>({freshStart:lab.freshStart.account}),shadow:()=>[],freshReport:()=>labReport(lab).freshStart,freshSamples:()=>lab.freshStart.samples});await validation.restore();
const training=createTraining({history:historyCall,dir});await training.restore();
const marketAwareness=createMarketAwareness({dir});await marketAwareness.restore();
// Research-only projection: no broker client, live journal, or order authority.
const researchIntelligence=createResearchIntelligence({dir,getInput:()=>({monitor:monitor.get(),news:marketAwareness.get(),memory:priceMemoryEnabled?priceMemory30d.report():null,paperTrades:lab.freshStart.account.trades})});await researchIntelligence.restore();
const overnightResearch=createOvernightResearch({dir,historyCall,quoteCall,enabled:process.env.LION_OVERNIGHT_RESEARCH!=='0'});await overnightResearch.restore();
const quantResearch=createQuantResearch({dir,getDataset:()=>overnightResearch.quantDataset(),enabled:process.env.LION_OVERNIGHT_RESEARCH!=='0'});await quantResearch.restore();
const monitorPreference=new URL('monitor-preference.json',dir);let monitorAuto=true;try{monitorAuto=JSON.parse(await readFile(monitorPreference,'utf8')).enabled!==false}catch(e){if(e.code!=='ENOENT')throw e}
async function saveMonitorPreference(enabled){monitorAuto=enabled;const p=new URL('monitor-preference.tmp',dir);await writeFile(p,JSON.stringify({enabled}));await rename(p,monitorPreference)}
const nightly=createNightly({dir,training,symbols:universe,accounts:()=>executionAccounts(lab)});await nightly.restore();
let directorySource='loading';let directoryCount=0;let directoryBusy=false;async function refreshDirectory(){if(directoryBusy)return;directoryBusy=true;try{const result=await loadDirectory(dir);setExpandedUniverse(result.symbols);directorySource=result.source;directoryCount=result.symbols.length;console.log('Research directory: '+directoryCount+' symbols · '+directorySource)}finally{directoryBusy=false}};refreshDirectory();setInterval(refreshDirectory,3600000).unref();
let queue=Promise.resolve();
const review=createResearchReview({dir});const smart=createSmartHunter();let autoBusy=false,lastTrainingDay=null,scanOffset=0;
const poolFor=()=>[...FOCUS_SYMBOLS];
async function cycle(){if(autoBusy||!provider||(!lab.enabled&&!liveAuto))return;autoBusy=true;try{
 const now=Date.now(),session=regularSession(now),watch=monitor.get().config.symbols,pool=poolFor(),batch=nextBatch(pool,scanOffset,20),symbols=[],quotes={},snapshots={},position=state.position;const held=[];const labHeld=lab.enabled?Object.values(executionAccounts(lab)).flatMap(positions):[];const allHeld=[...new Map([...held,...labHeld].map(p=>[p.ticker,p])).values()];
 async function readQuotes(tickers){const out={};for(let i=0;i<tickers.length;i+=20){const group=tickers.slice(i,i+20);try{const data=payload(await quoteCall({symbols:group}));for(const ticker of group)try{out[ticker]=normalizeQuote(data,ticker,Date.now())}catch{}}catch(e){smart.failure();await appendFile(new URL('market-events.jsonl',dir),JSON.stringify({time:new Date().toISOString(),type:'execution-feed-error',stage:'SNAPSHOTS',category:connectionCategory(e)})+'\n').catch(()=>{})}}return out}
 async function applyCycle(input){const job=queue.then(async()=>{if(lab.enabled){const copy=structuredClone(lab);if(labStep(copy,{now:Date.now(),...input})){if(!Object.values(executionAccounts(copy)).some(s=>s.automation.armed))copy.enabled=false;await writeFile(labTmp,JSON.stringify(copy,null,2));await rename(labTmp,labFile);lab=copy}}});queue=job.catch(()=>{});await job}
 if(allHeld.length&&session.open)Object.assign(quotes,await readQuotes(allHeld.map(p=>p.ticker)));
 // Position exits run before any discovery or historical requests.
 await applyCycle({quotes,exitOnly:true});
 if((lab.enabled||liveAuto)&&session.open&&training.get().status!=='RUNNING'&&pool.length){const found=await readQuotes(pool);smart.discover(pool,session.date,100);smart.observe(pool,found,Date.now());try{Object.assign(snapshots,await provider.snapshots(pool))}catch{smart.failure()}const currentlyHeld=[...new Set(Object.values(executionAccounts(lab)).flatMap(positions).map(p=>p.ticker))];const refreshed=await readQuotes(currentlyHeld);await applyCycle({quotes:refreshed,snapshots,symbols:pool});
  // Independent preview from the actual verified account's observed initial balance, not paper holdings.
  if(liveDiscoveryEnabled){
   liveInputs={config:lab.freshStart?.account?.session?.config,quotes:{...found,...refreshed},snapshots,symbols:pool};
   if(liveAuto){await liveDiscovery.discover({waitForExisting:true});const d=liveDiscovery.get(),ctx=liveDiscovery.executionContext();let observed=autoObservation();
    const safe=d.accountVerified&&d.portfolioRead==='VERIFIED_READ_ONLY'&&await dailyRisk.check(d.portfolioSnapshot.totalValue);
    if(!safe&&dailyRisk.get().halted)await liveSafety.stop();
    await cancelStoppedOrder({client:liveClient,safety:liveSafety,context:ctx});
    if(safe&&monitorAuto&&observed.brokerState){
     // Real holdings are independent of paper holdings and the entry focus.
     // Refresh only held exit-only symbols, keeping them out of candidate snapshots.
     const exitSymbols=heldExitQuoteSymbols(observed.brokerState.positions,pool);
     Object.assign(liveInputs.quotes,await readQuotes(exitSymbols));
     const saved=await observeLiveProfitPeaks({observed,context:ctx,safety:liveSafety,quotes:liveInputs.quotes});observed=saved?autoObservation():{brokerState:null}
    }
    await liveCoordinator.cycle({...liveInputs,account:ctx?.account,tools:ctx?.tools,brokerState:safe&&monitorAuto?observed.brokerState:null});
   }else await liveCoordinator.cycle({...liveInputs,brokerState:supervisedBrokerState(liveDiscovery.get()).brokerState});
  }
 }
 // Separate non-regular live cycle; the regular provider/monitor and paper loop remain unchanged.
 if(!session.open&&nonRegularEnabled&&liveMarketSession(now,true).open){
  liveInputs=null;
  await liveDiscovery.discover({waitForExisting:true});
  const d=liveDiscovery.get(),ctx=liveDiscovery.executionContext();
  const safe=d.accountVerified&&d.portfolioRead==='VERIFIED_READ_ONLY'&&await dailyRisk.check(d.portfolioSnapshot.totalValue);
  if(!safe&&dailyRisk.get().halted)await liveSafety.stop();
  await cancelStoppedOrder({client:liveClient,safety:liveSafety,context:ctx});
  let observed=autoObservation();
  if(safe&&monitorAuto&&observed.brokerState&&ctx){
   const heldSymbols=observed.brokerState.positions.map(p=>p.ticker);
   const data=heldSymbols.length?await readNonRegular({quoteCall,tickers:heldSymbols,quotesOnly:true}).catch(()=>({quotes:{},snapshots:{}})):{quotes:{},snapshots:{}};
   liveInputs={config:lab.freshStart?.account?.session?.config,...data,symbols:[]};
   // Recheck private broker snapshots after the market reads; no stale authorization.
   await liveDiscovery.discover({waitForExisting:true});
   const freshContext=liveDiscovery.executionContext(),freshD=liveDiscovery.get();
   observed=autoObservation();
   const riskOK=freshD.accountVerified&&freshD.portfolioRead==='VERIFIED_READ_ONLY'&&await dailyRisk.check(freshD.portfolioSnapshot.totalValue);
   if(!riskOK&&dailyRisk.get().halted)await liveSafety.stop();
   const saved=riskOK&&monitorAuto&&observed.brokerState&&await observeLiveProfitPeaks({observed,context:freshContext,safety:liveSafety,quotes:liveInputs.quotes});
   await liveCoordinator.cycle({...liveInputs,account:freshContext?.account,tools:freshContext?.tools,brokerState:saved?autoObservation().brokerState:null});
  }else await liveCoordinator.cycle({brokerState:null});
 }
 // Avoid background commentary competing with time-critical Council inference.
 if(!session.open&&!(nonRegularEnabled&&liveMarketSession(now,true).open)){if(liveDiscoveryEnabled)await liveCoordinator.cycle({brokerState:liveAuto?autoObservation().brokerState:supervisedBrokerState(liveDiscovery.get()).brokerState,config:lab.freshStart?.account?.session?.config});void review.update(reviewLab(executionAccounts(lab)))}

 }catch(e){const category=connectionCategory(e);console.error('Automatic paper cycle unavailable: '+category+'; no new fill assumed');await appendFile(new URL('market-events.jsonl',dir),JSON.stringify({time:new Date().toISOString(),type:'execution-feed-error',stage:'CYCLE',category})+'\n').catch(()=>{})}finally{autoBusy=false}}
const routes={'/quant-research-ui.mjs':['quant-research-ui.mjs','text/javascript'],'/overnight-research-ui.mjs':['overnight-research-ui.mjs','text/javascript'],'/research-intelligence-ui.mjs':['research-intelligence-ui.mjs','text/javascript'],'/research-intelligence.css':['research-intelligence.css','text/css'],'/agentrig-idle.webp':['agentrig-idle.webp','image/webp'],'/agentrig-working.webp':['agentrig-working.webp','image/webp'],'/agentrig-done.webp':['agentrig-done.webp','image/webp'],'/agentrig-unavailable.webp':['agentrig-unavailable.webp','image/webp'],'/lab-ui.mjs':['lab-ui.mjs','text/javascript'],'/dashboard-layout.mjs':['dashboard-layout.mjs','text/javascript'],'/training-ui.mjs':['training-ui.mjs','text/javascript'],'/replay-ui.mjs':['replay-ui.mjs','text/javascript'],'/':['index.html','text/html'],'/app.mjs':['app.mjs','text/javascript'],'/risk.mjs':['risk.mjs','text/javascript'],'/style.css':['style.css','text/css'],'/paper-ui.mjs':['paper-ui.mjs','text/javascript'],'/monitor-ui.mjs':['monitor-ui.mjs','text/javascript'],'/decision-help.mjs':['decision-help.mjs','text/javascript'],'/chart.mjs':['chart.mjs','text/javascript'],'/session-ui.mjs':['session-ui.mjs','text/javascript']};
const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value))};
function serveLionVideo(req,res,moduleURL) {
  import('node:fs').then(({createReadStream,stat})=>{
    const file=new URL('./The-Lion.mp4',moduleURL);
    stat(file,(err,info)=>{
      if(err || !info.isFile() || !info.size){res.writeHead(404);return res.end()}
      const size=info.size;
      let start=0,end=size-1;
      const range=req.headers.range;
      const headers={'Content-Type':'video/mp4','Accept-Ranges':'bytes','Cache-Control':'private, no-cache','X-Content-Type-Options':'nosniff'};
      if(range){
        const match=/^bytes=(\d*)-(\d*)$/.exec(range);
        if(match && match[1]){
          start=Number(match[1]);
          if(match[2]) end=Math.min(end,Number(match[2]));
        }else if(match && match[2]) start=Math.max(0,size-Number(match[2]));
        else start=size;
        if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end()}
        headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
      }
      headers['Content-Length']=end-start+1;
      res.writeHead(range?206:200,headers);
      if(req.method==='HEAD')return res.end();
      const stream=createReadStream(file,{start,end});
      stream.on('error',()=>res.destroy());
      res.on('close',()=>stream.destroy());
      stream.pipe(res);
    });
  }).catch(()=>{res.writeHead(500);res.end()});
}
const server=http.createServer(async(req,res)=>{
 if(req.headers.host!=='127.0.0.1:8790'&&req.headers.host!=='localhost:8790')return json(res,403,{error:'Local host only'});
 if(req.url==='/The-Lion.mp4' && (req.method==='GET'||req.method==='HEAD')) return serveLionVideo(req,res,import.meta.url);
 if(req.url==='/api/live/reentry'&&req.method==='GET')return json(res,200,liveReentryStatus());
 if(req.url==='/api/live/status'&&req.method==='GET')return json(res,200,liveStatus());
 if(req.url==='/api/live/preopen'&&req.method==='GET'){
  await liveDiscovery.refreshForSnapshot();const d=liveDiscovery.get(),context=liveDiscovery.executionContext();
  return json(res,200,preopenChecklist({discovery:d,context,safety:liveSafety.get(),observation:liveAutoState(d,context,liveSafety,Date.now(),nonRegularEnabled),armed:liveAuto,dailyRisk:dailyRisk.get(),monitorEnabled:monitorAuto,coordinator:liveCoordinator.get(),marketOpen:liveMarketSession(Date.now(),nonRegularEnabled).open}));
 }
 if(req.url==='/api/live/discover'&&req.method==='POST'){
  if(!['http://127.0.0.1:8790','http://localhost:8790'].includes(req.headers.origin)||req.headers['content-type']!=='application/json')return json(res,403,{error:'Local origin required'});
  if(liveDiscovery.get().status==='INACTIVE')return json(res,403,{error:'Live discovery disabled'});
  await liveDiscovery.discover({waitForExisting:true});return json(res,200,liveStatus());
 }
 if(req.url==='/api/live/analysis-export'&&req.method==='GET'){
  try{await liveDiscovery.refreshForSnapshot();const status=liveStatus();const archive=liveAnalysisArchive({discovery:status,reentry:status.reentry,safety:status.safety,vault:status.vault});
   res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="lion-live-analysis.zip"','Content-Length':archive.length,'Cache-Control':'no-store'});return res.end(archive)
  }catch{return json(res,500,{error:'Live analysis export unavailable'})}
 }
 if(req.url==='/api/analysis-export'&&req.method==='GET'){try{const archive=await analysisArchive(dir);res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="lion-analysis.zip"','Content-Length':archive.length,'Cache-Control':'no-store'});return res.end(archive)}catch{return json(res,500,{error:'Analysis export unavailable'})}}
 if(req.url==='/api/quant-research'&&req.method==='GET')return json(res,200,await quantResearch.get());
 if(req.url==='/api/quant-research/export'&&req.method==='GET'){
  res.writeHead(200,{'Content-Type':'application/json','Content-Disposition':'attachment; filename="lion-quant-research.json"','Cache-Control':'no-store'});return res.end(JSON.stringify(await quantResearch.get(),null,2));
 }
 if(req.url==='/api/overnight-research/health'&&req.method==='GET')return json(res,200,overnightResearch.health());
 if(req.url==='/api/overnight-research'&&req.method==='GET')return json(res,200,overnightResearch.get());
 if(req.url==='/api/overnight-research/export'&&req.method==='GET'){
  try{const bytes=overnightResearch.exportArchive();res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="lion-overnight-research.zip"','Content-Length':bytes.length,'Cache-Control':'no-store'});return res.end(bytes)}catch{return json(res,500,{error:'Overnight research archive unavailable'})}
 }
 if(req.url==='/api/research-intelligence'&&req.method==='GET')return json(res,200,researchIntelligence.get());
 if(req.url==='/api/research-intelligence'&&req.method==='POST'){
  if(!['http://127.0.0.1:8790','http://localhost:8790'].includes(req.headers.origin)||req.headers['content-type']!=='application/json')return json(res,403,{error:'Local origin required'});
  try{let body='';for await(const c of req){body+=c;if(body.length>1000)throw Error('Request too large')}
   const a=JSON.parse(body);
   if(a.type==='run'){const result=researchIntelligence.request(a.ticker);return json(res,result.accepted?202:409,result)}
   if(a.type==='auto'&&typeof a.enabled==='boolean')return json(res,200,await researchIntelligence.setAuto(a.enabled));
   if(a.type==='cancel'){researchIntelligence.stop();return json(res,200,researchIntelligence.get())}
   return json(res,400,{error:'Unknown research action'})
  }catch(e){return json(res,400,{error:'Invalid research request'})}
 }
 if(req.url==='/api/market-awareness'&&req.method==='GET')return json(res,200,marketAwareness.get());
 if(req.url==='/api/validation'&&req.method==='GET')return json(res,200,validation.get());
 if(req.url==='/api/smart-hunter'&&req.method==='GET')return json(res,200,smart.report(poolFor(),Date.now()));
 if(req.url==='/api/lab/review'&&req.method==='GET')return json(res,200,review.get());
 if(req.url.startsWith('/api/monte-carlo?')&&req.method==='GET'){try{const q=new URL(req.url,'http://127.0.0.1').searchParams,id=q.get('account')||'breakout';const a=id==='main'?state:Object.hasOwn(lab.accounts,id)?lab.accounts[id]:null;if(!a)throw Error('Unknown account');const options={method:q.get('method')||'bootstrap',mode:q.get('mode')||'dollar',runs:Number(q.get('runs')||2000),start:id==='main'?Number(q.get('start')||100):id==='forward-2000'?2000:id==='forward-5000'?5000:500,riskPct:Number(q.get('riskPct')||.01),stopOut:Number(q.get('stopOut')||.2)};return json(res,200,monteCarlo(a.trades,options))}catch(e){return json(res,400,{error:e.message})}}
 if(req.url==='/api/lab/analytics'&&req.method==='GET')return json(res,200,reviewLab(executionAccounts(lab)));
 if(req.url==='/api/universe'&&req.method==='GET')return json(res,200,{directorySource,directoryCount,universe:FOCUS_SYMBOLS.length,batchSize:FOCUS_SYMBOLS.length,scanOffset});
 if(req.url==='/api/lab'&&req.method==='GET')return json(res,200,labReport(lab));
 if(req.url==='/api/lab'&&req.method==='POST'){if(!['http://127.0.0.1:8790','http://localhost:8790'].includes(req.headers.origin)||req.headers['content-type']!=='application/json')return json(res,403,{error:'Local origin required'});try{let body='';for await(const c of req){body+=c;if(body.length>1000)throw Error('Request too large')}const action=JSON.parse(body);const job=queue.then(async()=>{const copy=structuredClone(lab);labCommand(copy,action.type);await writeFile(labTmp,JSON.stringify(copy,null,2));await rename(labTmp,labFile);lab=copy});queue=job.catch(()=>{});await job;return json(res,200,labReport(lab))}catch(e){return json(res,400,{error:e.message})}}
 if(req.url==='/api/nightly'&&req.method==='GET')return json(res,200,nightly.get());
 if(req.url==='/api/training'&&req.method==='GET')return json(res,200,{...training.get(),universe,nightly:nightly.get()});
 if(req.url==='/api/training'&&req.method==='POST'){if(!['http://127.0.0.1:8790','http://localhost:8790'].includes(req.headers.origin)||req.headers['content-type']!=='application/json')return json(res,403,{error:'Local origin required'});try{let body='';for await(const c of req){body+=c;if(body.length>4000)throw Error('Request too large')}const a=JSON.parse(body);if(a.type==='start')training.start(a);else if(a.type==='stop')await nightly.stop();else if(a.type==='auto-enable')await nightly.enable();else throw Error('Unknown training action');return json(res,200,training.get())}catch(e){return json(res,400,{error:e.message})}}
 if(req.url==='/api/replay'&&req.method==='POST'){
 if(!['http://127.0.0.1:8790','http://localhost:8790'].includes(req.headers.origin)||req.headers['content-type']!=='application/json')return json(res,403,{error:'Local origin required'});
 try{if(!historyCall)throw Error('Start with Robinhood authentication');let body='';for await(const c of req){body+=c;if(body.length>4000)throw Error('Request too large')}const {ticker,date}=JSON.parse(body);if(typeof ticker!=='string'||!/^[A-Z][A-Z0-9.]{0,9}$/.test(ticker)||typeof date!=='string'||!/^2026-(11|12)-[0-9]{2}$/.test(date))throw Error('Use a ticker and a November or December 2026 date');const start=new Date(date+'T14:30:00Z'),end=new Date(date+'T21:00:00Z');if(!Number.isFinite(start.getTime())||start.toISOString().slice(0,10)!==date||end.getTime()>Date.now())throw Error('Choose a completed historical session');const r=await historyCall({symbols:[ticker],start_time:start.toISOString(),end_time:end.toISOString(),interval:'5minute',bounds:'regular',adjustment_type:'none'});const bars=normalizeBars(payload(r),ticker,end.getTime()).filter(b=>b.time>=start.getTime()&&b.time<end.getTime());const result={ticker,date,...replay(bars)};await writeFile(new URL('last-replay.json',dir),JSON.stringify(result,null,2));return json(res,200,result)}catch(e){return json(res,400,{error:e.message})}
 }
 if(req.url==='/api/monitor'&&req.method==='GET')return json(res,200,monitor.get());
 if(req.url==='/api/monitor'&&req.method==='POST'){
 if(!['http://127.0.0.1:8790','http://localhost:8790'].includes(req.headers.origin)||req.headers['content-type']!=='application/json')return json(res,403,{error:'Local origin required'});
 try{let body='';for await(const chunk of req){body+=chunk;if(body.length>16000)throw Error('Request too large')}const a=JSON.parse(body);if(a.type==='emergency'||liveAuto&&a.type==='stop')await liveSafety.stop().catch(()=>{});if(['start','stop','emergency'].includes(a.type))await saveMonitorPreference(a.type==='start');await monitor.command(a);if(a.type==='emergency'){const task=queue.then(async()=>{const copy=structuredClone(lab);labCommand(copy,'stop');await writeFile(labTmp,JSON.stringify(copy,null,2));await rename(labTmp,labFile);lab=copy});queue=task.catch(()=>{});await task}if(a.type==='emergency'||a.type==='stop'){const task=queue.then(async()=>{const next=structuredClone(state);if(next.automation){next.automation.armed=next.position?.source==='AUTO PAPER';next.automation.exitRequested=next.automation.armed;next.automation.status='STOPPED'}apply(next,{type:next.session?(a.type==='emergency'?'session-emergency':'session-stop'):'stop'});await writeFile(tmp,JSON.stringify(next,null,2));await rename(tmp,file);state=next});queue=task.catch(()=>{});await task}return json(res,200,monitor.get())}catch(e){return json(res,400,{error:e.message})}
 }
 if(req.url==='/api/paper'&&req.method==='GET')return json(res,200,{state,report:{...report(state),livePosition:positionView(state),livePositions:positions(state).map(position=>positionView({position})),invested:invested(state),availableCash:state.balance-invested(state),lastClosed:state.trades.at(-1)||null,automation:state.automation?{...state.automation,poolSize:eligiblePool(monitor.get().config.symbols,state.session.config).length}:null}});
 if(req.url==='/api/paper'&&req.method==='POST')return json(res,403,{error:'Legacy paper account retired. Use Fresh Start controls.'});
 if(false&&req.url==='/api/paper'&&req.method==='POST'){
  if(!['http://127.0.0.1:8790','http://localhost:8790'].includes(req.headers.origin)||req.headers['content-type']!=='application/json')return json(res,403,{error:'Local origin required'});
  try{let body='';for await(const chunk of req){body+=chunk;if(body.length>16000)throw Error('Request too large')}const action=JSON.parse(body);
  const task=queue.then(async()=>{let next=structuredClone(state);try{if(action.type==='session-config'){apply(next,action);const funded=action.config.mode==='automatic'&&action.config.virtualTopUp===true?addVirtualCapital(next,action.config.budget):0;next.session.config.virtualTopUp=false;configureAutomation(next,next.session.config);if(funded){next.automation.peak=next.balance;next.automation.startBalance=next.balance}if(next.automation.armed&&provider&&monitorAuto)void monitor.command({type:'start'}).catch(()=>{})}else if(action.type==='session-start'&&next.session?.config.mode==='automatic'){if(next.position||next.session.status==='EMERGENCY')throw Error('Close position or save settings to reset emergency');configureAutomation(next,next.session.config)}else{if(['session-stop','session-pause','session-emergency','stop'].includes(action.type)&&next.automation){next.automation.armed=next.position?.source==='AUTO PAPER';next.automation.exitRequested=next.automation.armed;next.automation.status='STOPPED'}apply(next,action)}}catch(e){next=structuredClone(state);next.events.push({time:new Date().toISOString(),type:'rejected',action:action.type,reason:e.message});await writeFile(tmp,JSON.stringify(next,null,2));await rename(tmp,file);state=next;throw e}await writeFile(tmp,JSON.stringify(next,null,2));await rename(tmp,file);state=next});queue=task.catch(()=>{});await task;return json(res,200,{state,report:report(state)})}catch(e){return json(res,400,{error:e.message})}
 }
 const route=routes[new URL(req.url,'http://127.0.0.1:8790').pathname];if(req.method!=='GET'||!route){res.writeHead(404);return res.end('Not found')}
 try{const data=await readFile(new URL(route[0],import.meta.url));res.writeHead(200,{'Content-Type':route[1]+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; img-src 'self' https://cdn.dribbble.com/userupload/41659568/file/original-fc62d611dcaed571b78baf0fbbe0be6e.gif; object-src 'none'; frame-ancestors 'none'"});res.end(data)}catch{res.writeHead(500);res.end('Unavailable')}
});server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'Port 8790 already occupied. Close the previous THE LION instance.':e.message);process.exitCode=1});server.listen(8790,'127.0.0.1',async()=>{console.log('THE LION: http://127.0.0.1:8790');const overnightTimer=setInterval(()=>void overnightResearch.tick().catch(()=>{}),30000);overnightTimer.unref();const quantTimer=setInterval(()=>void quantResearch.tick(),60000);quantTimer.unref();server.once('close',()=>{clearInterval(quantTimer);quantResearch.stop()});server.once('close',()=>clearInterval(overnightTimer));const researchTimer=setInterval(()=>{try{researchIntelligence.tick()}catch{}},30000);researchTimer.unref();server.once('close',()=>{clearInterval(researchTimer);researchIntelligence.stop()});if(priceMemoryEnabled&&historyCall){const memoryTimer=setInterval(()=>void priceMemory30d.refreshOne(),30000);memoryTimer.unref();server.once('close',()=>clearInterval(memoryTimer));void priceMemory30d.refreshOne()}const liveRefresh=startLiveRefresh({enabled:liveDiscoveryEnabled&&!!liveClient,discover:async()=>{const d=await liveDiscovery.discover({waitForExisting:true});if(liveAuto&&d.accountVerified&&d.portfolioRead==='VERIFIED_READ_ONLY'&&!await dailyRisk.check(d.portfolioSnapshot.totalValue)&&dailyRisk.get().halted)await liveSafety.stop();if(liveAuto)await cancelStoppedOrder({client:liveClient,safety:liveSafety,context:liveDiscovery.executionContext()});return d},intervalMs:45000});server.once('close',()=>liveRefresh.stop());setInterval(cycle,15000);void cycle();setInterval(()=>void marketAwareness.tick().catch(()=>{}),30000);void marketAwareness.tick().catch(()=>{});setInterval(()=>void validation.tick(),5000);if(historyCall){setInterval(()=>void nightly.tick(),30000);void nightly.tick()}if(provider&&monitorAuto&&lab.autoStart!==false&&state.session?.status!=='EMERGENCY'){try{await monitor.command({type:'start'});console.log('Automatic market monitoring enabled. Paper execution remains separate.')}catch{console.error('Automatic monitoring could not start; retrying on next startup.')}}});


