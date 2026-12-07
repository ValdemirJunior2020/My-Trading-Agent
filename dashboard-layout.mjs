// Presentation-only workspace; actions delegate to existing controls.
const main=document.querySelector('main'),shell=document.createElement('div');shell.className='lion-workspace';
const left=document.createElement('aside'),right=document.createElement('aside');left.className='lion-sidebar lion-left';right.className='lion-sidebar lion-right';
main.before(shell);shell.append(left,main,right);
left.innerHTML='<section><small>WORKSPACE</small><h3>Quick navigation</h3><nav id="workspace-nav"></nav></section><section><h3>System status</h3><div id="side-system"></div><p class="side-muted">Market research only · No real orders</p></section><section><h3>Scanner controls</h3><div class="side-actions"><button data-control="monitor-start">Start monitoring</button><button data-control="monitor-stop">Stop monitoring</button><button data-control="monitor-emergency" class="side-danger">Emergency STOP</button></div><p id="side-control-status" role="status"></p></section>';
right.innerHTML='<section id="live-position-card"><small>REAL MARKET DATA · VIRTUAL MONEY</small><h3>Live paper position</h3><div id="live-position"></div><p id="live-position-reason" class="side-muted"></p></section><section><small>VIRTUAL ACCOUNT</small><h3>Today’s performance</h3><div id="side-performance"></div></section><section><h3>Risk limits</h3><div id="side-risk"></div></section><section><h3>Watchlist snapshot</h3><div id="side-watch"></div></section><section><h3>Training progress</h3><progress id="side-progress" max="1" value="0"></progress><div id="side-training"></div></section><section><h3>Recent activity</h3><div id="side-events"></div></section>';
const $=id=>document.getElementById(id);
const links=[['market-intelligence','Market intelligence','#monitor-settings'],['training-lab','Training lab','#training-state'],['replay-lab','Historical replay','#replay-form'],['daily-control','Daily trading','#daily-settings'],['paper-practice','Paper practice','#paper-open'],['risk-calculator','Risk calculator','#calc'],['research-journal','Research journal','#journal']];
for(const [id,label,selector] of links){const section=document.querySelector(selector)?.closest('section');if(!section)continue;section.id=id;const a=document.createElement('a');a.href='#'+id;a.textContent=label;$('workspace-nav').append(a)}
const market=$('market-intelligence');if(market)document.querySelector('.status').after(market);
left.querySelectorAll('[data-control]').forEach(b=>b.onclick=()=>{const target=$(b.dataset.control);if(target){target.click();$('side-control-status').textContent='Requested: '+b.textContent}else $('side-control-status').textContent='Scanner control unavailable'});
function rows(id,entries){const el=$(id);el.replaceChildren();for(const [label,value] of entries){const line=document.createElement('div'),l=document.createElement('span'),v=document.createElement('strong');line.className='side-row';l.textContent=label;v.textContent=String(value??'—');line.append(l,v);el.append(line)}}
const money=v=>Number.isFinite(v)?'$'+v.toFixed(2):'—';const pct=v=>Number.isFinite(v)?(v*100).toFixed(1)+'%':'—';
async function read(path){const r=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error();return r.json()}
let busy=false;async function refresh(){if(busy)return;busy=true;try{const [m,p,t]=await Promise.allSettled([read('/api/monitor'),read('/api/paper'),read('/api/training')]);if(m.status==='fulfilled'){const x=m.value;rows('side-system',[['Robinhood',x.providerConfigured?'Session initialized':'Offline'],['Scanner',x.enabled?'ON · '+x.status:x.status],['Next check',x.next?new Date(x.next).toLocaleTimeString():'—']]);rows('side-watch',(x.rows?.length?x.rows:x.config?.symbols?.map(ticker=>({ticker}))||[]).map(z=>[z.ticker,x.status==='RESEARCH'?money(z.metrics?.price)+' · '+z.status:'— · '+x.status]));}else{rows('side-system',[['Local server','Unavailable']]);rows('side-watch',[['Data','Unavailable']])}
if(p.status==='fulfilled'){const x=p.value.report,c=x.session?.config;const pos=x.livePosition,last=x.lastClosed;const signed=v=>Number.isFinite(v)?(v>=0?'+':'-')+money(Math.abs(v)):'—';const duration=sec=>Number.isFinite(sec)?Math.floor(sec/3600)+'h '+Math.floor(sec%3600/60)+'m '+sec%60+'s':'—';const all=x.livePositions||[];if(all.length){rows('live-position',[['Open positions',all.length],['Invested',money(x.invested)],['Available cash',money(x.availableCash)],['Combined unrealized',all.every(p=>Number.isFinite(p.unrealized))?signed(all.reduce((n,p)=>n+p.unrealized,0)):'Unavailable'],...all.flatMap(p=>[[p.ticker+' · '+p.source,signed(p.unrealized)],['Entry / mark',money(p.entry)+' / '+money(p.mark)],['Stop / target',money(p.stop)+' / '+money(p.target)],['Invested / held',money(p.invested)+' / '+duration(p.heldSeconds)],['Shares / quote',p.shares+' / '+p.quoteStatus]])]);$('live-position-reason').textContent='Each position has independent exits.'}else{rows('live-position',[['Position','No open position'],['Last closed',last?.ticker||'—'],['Realized P/L',signed(last?.pnl)],['Exit reason',last?.reason||'—']]);$('live-position-reason').textContent='Waiting for the next qualifying setup.'}const opened=p.value.state.trades.filter(t=>t.openedDay===x.day).length+(p.value.state.positions||[]).filter(t=>t.openedDay===x.day).length;for(const [id,v] of [['saved-max-trade',money(c?.maxTrade)],['saved-max-loss',money(c?.maxLoss)],['saved-max-trades',c?.maxTrades??'—'],['saved-ratio',c?c.minRatio+':1':'—']])if($(id))$(id).textContent=v;rows('side-performance',[['Virtual balance',money(x.balance)],['Realized P/L',money(x.realized)],['Trades',x.trades],['Win rate',pct(x.winRate)],['Session',x.automation?.status||x.session?.status||'Not configured'],['Auto research pool',x.automation?.poolSize],['Last batch checked',x.automation?.scan?.checked],['Qualified',x.automation?.scan?.qualified]]);rows('side-risk',[['Planned loss',money(c?.maxLoss)],['Per trade',money(c?.maxTrade)],['Daily trades',c?opened+' / '+c.maxTrades:'—'],['Reward/risk',c?c.minRatio+':1':'—']]);rows('side-events',(p.value.state.events||[]).slice(-5).reverse().map(e=>[new Date(e.time).toLocaleTimeString(),e.type+(e.ticker?' · '+e.ticker:'')]))}else{for(const id of ['side-performance','side-risk','side-events','live-position'])rows(id,[['Data','Unavailable']]);$('live-position-reason').textContent='Local server unavailable'}
if(t.status==='fulfilled'){const x=t.value;$('side-progress').max=Math.max(1,x.total);$('side-progress').value=x.completed;rows('side-training',[['Status',x.status],['Completed',x.completed+' / '+x.total],['Current',x.current||'—'],['Skipped',x.errors?.length??0]])}else{$('side-progress').value=0;rows('side-training',[['Data','Unavailable']])}
}finally{busy=false}}refresh();setInterval(refresh,5000);document.addEventListener('lion-settings-saved',refresh);

const summary=document.createElement('section');
summary.id='side-lion-summary';
summary.innerHTML='<small>PRIMARY $2,000 · PAPER ONLY</small><h3>Lion live summary</h3><div id="side-lion-values"></div><p id="side-lion-freshness" class="side-muted" role="status">Loading account…</p>';
left.append(summary);
function renderLionSummary(report){
 const root=$('side-lion-values'),status=$('side-lion-freshness'),a=report?.accounts?.find(x=>x.id==='forward-2000');
 root.replaceChildren();
 if(!a){status.textContent='Account data unavailable';return}
 const signed=v=>Number.isFinite(v)?(v<0?'−':'+')+'$'+Math.abs(v).toFixed(2):'Unavailable';
 const tone=v=>Number.isFinite(v)?(v<0?'negative':v>0?'positive':'neutral'):'neutral';
 const usd=v=>Number.isFinite(v)?'$'+v.toFixed(2):'Unavailable';
 const open=Array.isArray(a.open)?a.open:null;
 const invested=open&&open.every(p=>Number.isFinite(p.invested))?open.reduce((sum,p)=>sum+p.invested,0):null;
 const net=Number.isFinite(a.equity)&&Number.isFinite(a.startingCapital)?a.equity-a.startingCapital:null;
 function card(label,value,kind){const el=document.createElement('div');el.className='lion-summary-card '+kind;const title=document.createElement('small'),val=document.createElement('strong');title.textContent=label;val.textContent=value;el.append(title,val);root.append(el);return el}
 function detail(parent,label,value,kind='neutral'){const row=document.createElement('div'),l=document.createElement('span'),v=document.createElement('b');row.className='lion-summary-row';l.textContent=label;v.textContent=value;v.className=kind;row.append(l,v);parent.append(row)}
 const profit=card('REALIZED PROFIT',signed(a.realized),tone(a.realized));
 detail(profit,'Closed winners',Number.isFinite(a.wins)&&Number.isFinite(a.trades)?a.wins+' / '+a.trades:'Unavailable');
 detail(profit,'Net account P/L',signed(net),tone(net));
 const holding=card('ON HOLD',open?open.length+' / '+(a.maxPositions??'—'):'Unavailable',open?.length?'holding':'neutral');
 detail(holding,'Invested',usd(invested));
 detail(holding,'Open P/L',signed(a.unrealized),tone(a.unrealized));
 detail(holding,'Cash',usd(a.cash));
 for(const p of open||[])detail(holding,p.ticker,signed(p.unrealized),tone(p.unrealized));
 const shadow=report.shadowProfit;
 if(shadow){const c=card('SMART PROFIT · SHADOW',signed(shadow.extra),tone(shadow.extra));detail(c,'Completed / holding',shadow.completed+' / '+shadow.pending);detail(c,'Matched exits only','Not account profit')}
 status.textContent=(report.enabled?'Monitoring enabled':'Lab stopped')+' · '+(Number.isFinite(a.equity)?'Equity available':'Live equity unavailable; quotes may be stale')+' · Updated '+new Date().toLocaleTimeString();
}
let lionSummaryBusy=false;
async function refreshLionSummary(){if(lionSummaryBusy)return;lionSummaryBusy=true;try{renderLionSummary(await read('/api/lab'))}catch{renderLionSummary(null)}finally{lionSummaryBusy=false}}
refreshLionSummary();setInterval(refreshLionSummary,5000);

const councilPanel=document.createElement('section');councilPanel.id='side-council';
councilPanel.innerHTML='<small>INDEPENDENT $2,000 · PAPER ONLY</small><h3>AI Council tester</h3><div id="council-values"></div><p id="council-status" class="side-muted" role="status">Loading…</p><div class="side-actions"><button id="council-toggle" disabled>Loading…</button></div>';
left.append(councilPanel);
let councilEnabled=false,councilRefreshBusy=false;
function renderCouncil(c,primary){
 const root=$('council-values');root.replaceChildren();const status=$('council-status'),button=$('council-toggle');
 if(!c){status.textContent='Tester unavailable';button.disabled=true;return}
 councilEnabled=c.enabled;button.disabled=false;button.textContent=c.enabled?'Pause tester (retain holdings)':'Resume tester';
 const money=v=>Number.isFinite(v)?(v<0?'−':'')+'$'+Math.abs(v).toFixed(2):'Unavailable';
 const signed=v=>Number.isFinite(v)?(v<0?'−':'+')+'$'+Math.abs(v).toFixed(2):'Unavailable';
 const tone=v=>Number.isFinite(v)?v<0?'negative':v>0?'positive':'neutral':'neutral';
 function card(label,value,kind){const el=document.createElement('div'),h=document.createElement('small'),v=document.createElement('strong');el.className='lion-summary-card '+kind;h.textContent=label;v.textContent=value;el.append(h,v);root.append(el);return el}
 function detail(parent,label,value,kind='neutral'){const row=document.createElement('div'),l=document.createElement('span'),v=document.createElement('b');row.className='lion-summary-row';l.textContent=label;v.textContent=value;v.className=kind;row.append(l,v);parent.append(row)}
 const net=Number.isFinite(c.equity)?c.equity-c.capital:null;
 const profit=card('COUNCIL REALIZED',signed(c.realized),tone(c.realized));detail(profit,'Net equity P/L',signed(net),tone(net));detail(profit,'Closed wins',c.wins+' / '+c.trades);detail(profit,'Cash',money(c.cash));
 const holding=card('COUNCIL HOLDING',c.open.length+' / 6',c.open.length?'holding':'neutral');detail(holding,'Open P/L',signed(c.unrealized),tone(c.unrealized));for(const p of c.open)detail(holding,p.ticker,signed(p.unrealized),tone(p.unrealized));
 const a=primary?.accounts?.find(x=>x.id==='forward-2000'),b=c.startPrimary;const original=b&&Number.isFinite(a?.equity)?a.equity-b.equity:null;
 const compare=card('SAME-PERIOD NET P/L',signed(Number.isFinite(net)&&Number.isFinite(original)?net-original:null),tone(Number.isFinite(net)&&Number.isFinite(original)?net-original:null));detail(compare,'Original Lion',signed(original),tone(original));detail(compare,'Council',signed(net),tone(net));detail(compare,'Difference above','Council minus Lion');detail(compare,'Baseline',c.startedAt?new Date(c.startedAt).toLocaleDateString():'Waiting for fresh Lion equity');
 const r=c.reviews?.[0];if(r){const research=card(r.ticker+' · AI COUNCIL',r.verdict,r.verdict==='APPROVED'?'positive':'neutral');detail(research,'Reviewed',new Date(r.completedAt).toLocaleTimeString());for(const role of ['technical','bull','bear','risk']){const v=r.votes?.[role];detail(research,role,v?.vote||'Unavailable',v?.vote==='SUPPORT'?'positive':v?.vote==='OPPOSE'?'negative':'neutral');if(v){const p=document.createElement('p');p.className='side-muted';p.textContent=v.reason;research.append(p)}}}
 status.textContent=c.status+' · '+c.reason+(c.lastError?' · '+c.lastError:'')+' · Local technical data only';
}
async function refreshCouncil(){if(councilRefreshBusy)return;councilRefreshBusy=true;try{const [c,p]=await Promise.allSettled([read('/api/council'),read('/api/lab')]);renderCouncil(c.status==='fulfilled'?c.value:null,p.status==='fulfilled'?p.value:null)}finally{councilRefreshBusy=false}}
$('council-toggle').onclick=async()=>{const button=$('council-toggle');button.disabled=true;try{const r=await fetch('/api/council',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:councilEnabled?'pause':'resume'})});if(!r.ok)throw Error('Command failed');await refreshCouncil()}catch(e){$('council-status').textContent=e.message}finally{button.disabled=false}};
refreshCouncil();setInterval(refreshCouncil,5000);

const validationPanel=document.createElement('section');validationPanel.id='side-validation';validationPanel.innerHTML='<small>RESEARCH ONLY · NO RULE CHANGES</small><h3>Weekly goal & validation</h3><div id="validation-values"></div>';left.append(validationPanel);
let validationBusy=false;
async function refreshValidation(){if(validationBusy)return;validationBusy=true;const root=$('validation-values');try{const r=await read('/api/validation');root.replaceChildren();const money=v=>Number.isFinite(v)?(v<0?'−':'')+'$'+Math.abs(v).toFixed(2):'Unavailable';
function card(label,value,kind='neutral'){const el=document.createElement('div'),h=document.createElement('small'),v=document.createElement('strong');el.className='lion-summary-card '+kind;h.textContent=label;v.textContent=value;el.append(h,v);root.append(el);return el}
function line(el,label,value){const row=document.createElement('div'),l=document.createElement('span'),v=document.createElement('b');row.className='lion-summary-row';l.textContent=label;v.textContent=value;row.append(l,v);el.append(row)}
function note(el,text){const p=document.createElement('p');p.className='side-muted';p.textContent=text;el.append(p)}
for(const [id,a] of Object.entries(r.accounts)){const w=a.weekly,c=card(id.toUpperCase()+' · WEEK OF '+w.week,money(w.realized)+' / $100',w.realized>0?'positive':w.realized<0?'negative':'neutral');line(c,'Realized remaining',money(w.remaining));line(c,'Net equity change',money(w.net));line(c,'Net remaining',money(w.netRemaining));line(c,'Sessions remaining',String(w.days));line(c,'Realized pace/day',money(w.pace));line(c,'Closed trades',String(w.closed));line(c,'Capital held',money(a.learning.invested));line(c,'Bootstrap',a.bootstrap.status+' · '+a.bootstrap.sample);if(a.bootstrap.drawdown)line(c,'Drawdown P95',(100*a.bootstrap.drawdown.p95).toFixed(2)+'%');if(a.learning.best[0])line(c,'Best exit',a.learning.best[0].ticker+' '+money(a.learning.best[0].pnl));for(const p of a.learning.open)line(c,p.ticker+' · worst seen',money(p.worst))}
const v=card('VALIDATION LAB',r.walkForward.status);line(v,'Walk-forward folds',String(r.walkForward.folds.length));line(v,'Sensitivity matched',String(r.sensitivity.sample)+' / '+r.sensitivity.observed);line(v,'Incomplete paths',String(r.sensitivity.incomplete));for(const x of r.sensitivity.variants)line(v,'Giveback '+Math.round(x.giveback*100)+'%',money(x.extra));note(v,r.sensitivity.note);if(r.lastReview){const c=card('DAILY LEARNING',r.lastReview.status);note(c,r.lastReview.date+' · '+r.lastReview.text)}note(root,r.status+' · Paper observations only; no automatic promotion.')}catch{root.textContent='Validation data unavailable'}finally{validationBusy=false}}
refreshValidation();setInterval(refreshValidation,10000);
