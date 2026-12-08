// Isolated paper experiment inspired by TradingAgents specialist roles.
// No broker execution, no external financial data tools, and no access to primary account.
import {readFile,writeFile,rename} from 'node:fs/promises';
import {initial} from './paper.mjs';
import {defaults} from './session.mjs';
import {automaticStep,configureAutomation,fresh} from './auto-paper.mjs';
import {positions,invested} from './portfolio.mjs';
import {positionView} from './position-view.mjs';
import {regularSession} from './robinhood-data.mjs';
import {analyze} from './market.mjs';
import {signalFor} from './lab-strategies.mjs';
import {regimeFor} from './guard.mjs';
import {goalContext,goalPrompt} from './council-goal.mjs';
const START=2000, ROLES=['technical','bull','bear','risk'];
const instructions={
 technical:'Assess the verified completed-bar trend, relative volume and breakout strength.',
 bull:'Assess the strongest evidence for continuation; do not invent facts.',
 bear:'Challenge the breakout and identify reversal or overextension risk.',
 risk:'Assess spread, volatility, and whether evidence supports taking this paper setup.'
};
export function createCouncilState(){
 const s=initial();s.balance=START;s.session={config:{...defaults(),budget:START,objective:20,maxLoss:20,maxTrade:200,maxPositions:6,maxTrades:12,holdMinProfit:1,holdLosers:true,earlyProfit:0,trailingProfit:false,closeAtEnd:false,stopAtGoal:true,mode:'automatic'}};
 configureAutomation(s,s.session.config);
 return {version:1,enabled:true,account:s,startedAt:null,startPrimary:null,reviews:[],status:'WAITING FOR MARKET',lastError:null};
}
export function eligibleCouncilCandidates(snapshots,symbols,now){
 const out=[];
 for(const ticker of new Set(symbols)){
  if(!/^[A-Z][A-Z0-9.]{0,9}$/.test(ticker))continue;
  const q=snapshots[ticker];if(!fresh(q,now))continue;
  const a=analyze(q,now);if(!signalFor('breakout',a)||regimeFor(a.bars)==='HIGH VOLATILITY'||a.metrics.spread>.002)continue;
  out.push({ticker,bar:a.bars.at(-1).time,score:a.score,metrics:a.metrics,last:a.bars.slice(-4)});
 }
 return out.sort((a,b)=>b.score-a.score||a.ticker.localeCompare(b.ticker)).slice(0,3);
}
export function parseCouncilVote(raw){
 let x;try{x=JSON.parse(raw)}catch{return null}
 if(!x||!['SUPPORT','WAIT','OPPOSE'].includes(x.vote)||typeof x.reason!=='string'||!x.reason.trim())return null;
 return {vote:x.vote,reason:x.reason.trim().slice(0,300)};
}
export function councilVerdict(votes){
 return ROLES.every(r=>votes[r]&&['SUPPORT','WAIT','OPPOSE'].includes(votes[r].vote))&&votes.technical.vote==='SUPPORT'&&votes.bull.vote==='SUPPORT'&&votes.risk.vote==='SUPPORT'&&votes.bear.vote!=='OPPOSE'?'APPROVED':'WAIT';
}
export function approvedSymbols(reviews,candidates,now){
 return candidates.filter(c=>reviews.some(r=>r.ticker===c.ticker&&r.bar===c.bar&&r.verdict==='APPROVED'&&Number.isFinite(r.completedAt)&&now>=r.completedAt&&now-r.completedAt<=180000)).map(c=>c.ticker);
}
export function councilReport(s,now=Date.now()){
 const a=s.account,open=positions(a).map(position=>positionView({position},now)),unrealized=open.every(p=>Number.isFinite(p.unrealized))?open.reduce((n,p)=>n+p.unrealized,0):null;
 return {enabled:s.enabled,status:s.status,startedAt:s.startedAt,startPrimary:s.startPrimary,capital:START,balance:a.balance,cash:a.balance-invested(a),realized:a.trades.reduce((n,t)=>n+t.pnl,0),equity:unrealized===null?null:a.balance+unrealized,unrealized,open,trades:a.trades.length,wins:a.trades.filter(t=>t.pnl>0).length,reviews:s.reviews.slice(-10).reverse(),lastError:s.lastError,reason:a.automation.reason,model:'qwen3:8b',mode:'LOCAL AI COUNCIL · PAPER ONLY'};
}
export function councilStep(s,{now=Date.now(),quotes={},snapshots={},symbols=[],primary=null}={}){
 if(!s.enabled||!regularSession(now).open)return false;
 if(!s.startedAt){
  if(!primary||!Number.isFinite(primary.equity)||!Number.isFinite(primary.realized))return false;
  s.startedAt=new Date(now).toISOString();s.startPrimary={equity:primary.equity,realized:primary.realized,trades:primary.trades};
 }
 const candidates=eligibleCouncilCandidates(snapshots,symbols,now);
 const approved=approvedSymbols(s.reviews,candidates,now);
 // Existing engine alone owns sizing, entry guards and $1 net / hold-loser exits.
 automaticStep(s.account,{now,quotes,snapshots,symbols:approved,exitOnly:!approved.length,strategy:'hold-until-profit'});
 s.status=approved.length?'AI APPROVAL AVAILABLE':'MONITORING · WAITING FOR AI APPROVAL';
 return true;
}
export function createCouncil({dir,fetcher=fetch,clock=Date.now}){
 const file=new URL('council-paper.json',dir),tmp=new URL('council-paper.tmp',dir);
 let state=createCouncilState(),busy=false,lastLaunch=0,queue=Promise.resolve(),healthy=true,epoch=0;
 function transact(fn){const job=queue.then(async()=>{const next=structuredClone(state);if(!fn(next))return;await writeFile(tmp,JSON.stringify(next,null,2));await rename(tmp,file);state=next});queue=job.catch(()=>{healthy=false});return job}
 async function vote(role,candidate,goal){
  const r=await fetcher('http://127.0.0.1:11434/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:'qwen3:8b',stream:false,think:false,format:'json',prompt:'You are the '+role+' specialist in a paper-trading research experiment. '+instructions[role]+' Only use the supplied technical data. No news, fundamentals or sentiment data is available. Missing evidence must not be invented. Return JSON only: {"vote":"SUPPORT|WAIT|OPPOSE","reason":"short evidence-based reason"}. SUPPORT means supports a simulated breakout entry, not a promise of profit. Data: '+JSON.stringify(candidate)+'\n'+goalPrompt(goal),options:{temperature:0,num_predict:180}}),signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error('Local model unavailable');const j=await r.json(),v=parseCouncilVote(j.response);if(!v)throw Error('Invalid AI vote');return v;
 }
 return {
  async restore(){try{const saved=JSON.parse(await readFile(file,'utf8'));if(saved.version!==1||!saved.account||!Array.isArray(saved.reviews))throw Error('Invalid council state');state=saved}catch(e){if(e.code!=='ENOENT'){healthy=false;state.enabled=false;state.status='STATE UNAVAILABLE · NOT RESET';state.lastError='Existing council file could not be restored'}}},
  get(){const r=councilReport(state,clock());return {...r,status:!healthy?'STORAGE UNAVAILABLE · PAUSED':busy?'AI SPECIALISTS REVIEWING':r.status}},
  researchAccount(){return healthy&&state.startedAt?structuredClone(state.account):null},
  held(){return positions(state.account).map(p=>p.ticker)},
  async pause(){epoch++;if(!healthy)return;await transact(s=>{s.enabled=false;s.status='PAUSED · POSITIONS RETAINED';return true})},
  async resume(){if(!healthy)throw Error('Council storage unavailable');await transact(s=>{s.enabled=true;s.status='WAITING FOR MARKET';return true})},
  async step(input){if(!healthy)return;await transact(s=>councilStep(s,input))},
  research(snapshots,symbols){
   const now=clock();if(!healthy||!state.enabled||!regularSession(now).open||busy||now-lastLaunch<60000||positions(state.account).length>=6)return;
   const held=new Set(positions(state.account).map(p=>p.ticker));
   const candidate=eligibleCouncilCandidates(snapshots,symbols,now).find(c=>!held.has(c.ticker)&&!state.reviews.some(r=>r.ticker===c.ticker&&r.bar===c.bar));
   if(!candidate)return;busy=true;lastLaunch=now;const generation=epoch;
   void(async()=>{const votes={};let error=null,goal=null;try{let validation=null;try{validation=JSON.parse(await readFile(new URL('validation-lab.json',dir),'utf8'))}catch{}goal=goalContext(structuredClone(state.account),validation,clock());for(const role of ROLES){if(generation!==epoch||!state.enabled)throw Error('Research paused');votes[role]=await vote(role,candidate,goal)}}catch(e){error=String(e.message).slice(0,200)}
    try{if(generation!==epoch||!healthy)return;await transact(s=>{if(!s.enabled)return false;s.reviews.push({ticker:candidate.ticker,bar:candidate.bar,startedAt:now,completedAt:clock(),goal,votes,verdict:error?'WAIT':councilVerdict(votes),error});s.lastError=error;return true})}catch{}finally{busy=false}
   })().catch(()=>{busy=false});
  }
 };
}
