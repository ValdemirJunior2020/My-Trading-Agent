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
