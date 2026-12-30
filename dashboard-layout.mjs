// Presentation-only workspace; actions delegate to existing controls.
const main=document.querySelector('main'),shell=document.createElement('div');shell.className='lion-workspace';
const left=document.createElement('aside'),right=document.createElement('aside');left.className='lion-sidebar lion-left';right.className='lion-sidebar lion-right';
main.before(shell);shell.append(left,main,right);
left.innerHTML='<section><small>WORKSPACE</small><h3>Quick navigation</h3><nav id="workspace-nav"></nav></section><section><h3>System status</h3><div id="side-system"></div><p class="side-muted">Market research only · No real orders</p></section><section><h3>Scanner controls</h3><div class="side-actions"><button data-control="monitor-start">Start monitoring</button><button data-control="monitor-stop">Stop monitoring</button><button data-control="monitor-emergency" class="side-danger">Emergency STOP</button></div><p id="side-control-status" role="status"></p></section>';
right.innerHTML='<section id="live-position-card"><small>REAL MARKET DATA · VIRTUAL MONEY</small><h3>Fresh Start holdings</h3><div id="live-position"></div><p id="live-position-reason" class="side-muted"></p></section><section><small>VIRTUAL ACCOUNT</small><h3>Fresh Start performance</h3><div id="side-performance"></div></section><section><h3>Risk limits</h3><div id="side-risk"></div></section><section><h3>Watchlist snapshot</h3><div id="side-watch"></div></section><section><h3>Historical research (separate)</h3><progress id="side-progress" max="1" value="0"></progress><div id="side-training"></div></section><section><h3>Recent activity</h3><div id="side-events"></div></section>';
const $=id=>document.getElementById(id);
const links=[['market-intelligence','Market intelligence','#monitor-settings'],['training-lab','Training lab','#training-state'],['replay-lab','Historical replay','#replay-form'],['risk-calculator','Risk calculator','#calc'],['research-journal','Research journal','#journal']];
for(const [id,label,selector] of links){const section=document.querySelector(selector)?.closest('section');if(!section)continue;section.id=id;const a=document.createElement('a');a.href='#'+id;a.textContent=label;$('workspace-nav').append(a)}
const market=$('market-intelligence');if(market)document.querySelector('.status').after(market);
left.querySelectorAll('[data-control]').forEach(b=>b.onclick=()=>{const target=$(b.dataset.control);if(target){target.click();$('side-control-status').textContent='Requested: '+b.textContent}else $('side-control-status').textContent='Scanner control unavailable'});
function rows(id,entries){const el=$(id);el.replaceChildren();for(const [label,value] of entries){const line=document.createElement('div'),l=document.createElement('span'),v=document.createElement('strong');line.className='side-row';l.textContent=label;v.textContent=String(value??'—');line.append(l,v);el.append(line)}}
const money=v=>Number.isFinite(v)?'$'+v.toFixed(2):'—';const pct=v=>Number.isFinite(v)?(v*100).toFixed(1)+'%':'—';
async function read(path){const r=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error();return r.json()}
let busy=false;async function refresh(){if(busy)return;busy=true;try{const [m,p,t]=await Promise.allSettled([read('/api/monitor'),read('/api/lab'),read('/api/training')]);if(m.status==='fulfilled'){const x=m.value;rows('side-system',[['Robinhood',x.providerConfigured?'Session initialized':'Offline'],['Scanner',x.enabled?'ON · '+x.status:x.status],['Next check',x.next?new Date(x.next).toLocaleTimeString():'—']]);rows('side-watch',(x.rows?.length?x.rows:x.config?.symbols?.map(ticker=>({ticker}))||[]).map(z=>[z.ticker,x.status==='RESEARCH'?money(z.metrics?.price)+' · '+z.status:'— · '+x.status]));}else{rows('side-system',[['Local server','Unavailable']]);rows('side-watch',[['Data','Unavailable']])}
if(p.status==='fulfilled'&&p.value.freshStart){const a=p.value.freshStart,signed=v=>Number.isFinite(v)?(v<0?'−':'+')+money(Math.abs(v)):'Unavailable';rows('live-position',[['Open positions',a.open.length],...a.open.flatMap(x=>[[x.ticker,signed(x.unrealized)],['Entry / mark',money(x.entry)+' / '+money(x.mark)],['Invested',money(x.invested)]])]);$('live-position-reason').textContent=a.reason;rows('side-performance',[['Current account value',money(a.equity)],['Net growth',signed(a.net)],['Weekly net',signed(a.weeklyNet)],['Realized P/L',signed(a.realized)],['Closed winners',a.wins+' / '+a.trades],['Session',a.status],['Focus symbols',a.symbols.length],['Last batch checked',a.scan?.checked],['Qualified',a.scan?.qualified]]);rows('side-risk',[['Marked-loss entry freeze',money(a.maxLoss)],['Maximum per purchase',money(a.maxTrade)],['Maximum daily entries',a.maxTrades],['Reward/risk',a.minRatio+':1']]);rows('side-events',[[a.status,a.reason]]);for(const [id,v] of [['saved-max-trade',money(a.maxTrade)],['saved-max-loss',money(a.maxLoss)],['saved-max-trades',a.maxTrades],['saved-ratio',a.minRatio+':1']])if($(id))$(id).textContent=v;}else{for(const id of ['side-performance','side-risk','side-events','live-position'])rows(id,[['Data','Unavailable']]);$('live-position-reason').textContent='Fresh Start unavailable'}
if(t.status==='fulfilled'){const x=t.value;$('side-progress').max=Math.max(1,x.total);$('side-progress').value=x.completed;rows('side-training',[['Status',x.status],['Completed',x.completed+' / '+x.total],['Current',x.current||'—'],['Skipped',x.errors?.length??0]])}else{$('side-progress').value=0;rows('side-training',[['Data','Unavailable']])}
}finally{busy=false}}refresh();setInterval(refresh,5000);document.addEventListener('lion-settings-saved',refresh);

// Display-only fallback. Never feed cached equity into trading or weekly comparisons.
const verifiedValues={original:null,council:null};
function accountValue(id,live,saved){
 const now=Date.now();
 const valid=x=>x&&Number.isFinite(x.equity)&&Number.isFinite(Date.parse(x.time))&&Date.parse(x.time)<=now;
 if(valid(saved)&&(!verifiedValues[id]||Date.parse(saved.time)>Date.parse(verifiedValues[id].time)))verifiedValues[id]=saved;
 if(Number.isFinite(live)){verifiedValues[id]={equity:live,time:new Date(now).toISOString()};return {...verifiedValues[id],fresh:true}}
 return verifiedValues[id]?{...verifiedValues[id],fresh:false}:{equity:null,time:null,fresh:false};
}
function valueNote(card,view){
 if(view.fresh)return;
 card.classList.add('stale-value');
 const p=document.createElement('p');p.className='value-warning';
 p.textContent=view.time?'LAST VERIFIED · '+new Date(view.time).toLocaleString()+' · Waiting for fresh prices or server connection':'Waiting for first verified account value';
 card.append(p);
}
const validationPanel=document.createElement('section');validationPanel.id='side-validation';validationPanel.innerHTML='<small>RESEARCH ONLY · NO RULE CHANGES</small><h3>Weekly goal & validation</h3><div id="validation-values"></div>';left.append(validationPanel);
let validationBusy=false;
async function refreshValidation(){if(validationBusy)return;validationBusy=true;const root=$('validation-values');try{const r=await read('/api/validation');root.replaceChildren();const money=v=>Number.isFinite(v)?(v<0?'−':'')+'$'+Math.abs(v).toFixed(2):'Unavailable';
function card(label,value,kind='neutral'){const el=document.createElement('div'),h=document.createElement('small'),v=document.createElement('strong');el.className='lion-summary-card '+kind;h.textContent=label;v.textContent=value;el.append(h,v);root.append(el);return el}
function line(el,label,value){const row=document.createElement('div'),l=document.createElement('span'),v=document.createElement('b');row.className='lion-summary-row';l.textContent=label;v.textContent=value;row.append(l,v);el.append(row)}
function note(el,text){const p=document.createElement('p');p.className='side-muted';p.textContent=text;el.append(p)}
for(const [id,a] of Object.entries(r.accounts)){const w=a.weekly,c=card(id.toUpperCase()+' · WEEK OF '+w.week,money(w.net)+' / $100',w.net>0?'positive':w.net<0?'negative':'neutral');line(c,'Realized remaining',money(w.remaining));line(c,'Account value baseline',money(w.baseline));line(c,'Baseline source',w.baselineSource||'Unavailable');line(c,'Account value target',money(Number.isFinite(w.baseline)?w.baseline+w.target:null));line(c,'Account value growth',money(w.net));line(c,'Net remaining',money(w.netRemaining));line(c,'Sessions remaining',String(w.days));line(c,'Growth needed/day',money(w.days&&Number.isFinite(w.netRemaining)?w.netRemaining/w.days:null));line(c,'Closed trades',String(w.closed));line(c,'Capital held',money(a.learning.invested));line(c,'Bootstrap',a.bootstrap.status+' · '+a.bootstrap.sample);if(a.bootstrap.drawdown)line(c,'Drawdown P95',(100*a.bootstrap.drawdown.p95).toFixed(2)+'%');if(a.learning.best[0])line(c,'Best exit',a.learning.best[0].ticker+' '+money(a.learning.best[0].pnl));for(const p of a.learning.open)line(c,p.ticker+' · worst seen',money(p.worst))}
if(r.lastReview&&r.accounts.freshStart){const c=card('DAILY LEARNING',r.lastReview.status);note(c,r.lastReview.date+' · '+r.lastReview.text)}note(root,r.status+' · Paper observations only; no automatic promotion.')}catch{root.textContent='Validation data unavailable'}finally{validationBusy=false}}
refreshValidation();setInterval(refreshValidation,10000);

const exportPanel=document.createElement('section');exportPanel.innerHTML='<h3>Download logs</h3><div class="side-actions"><button id="download-analysis">Download AI Analysis ZIP</button></div><p id="download-status" class="side-muted" role="status">Paper trading history and diagnostics. No authentication files.</p>';left.append(exportPanel);
$('download-analysis').onclick=async()=>{const b=$('download-analysis'),msg=$('download-status');b.disabled=true;msg.textContent='Preparing archive…';try{const r=await fetch('/api/analysis-export',{cache:'no-store',signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error('Export unavailable');const blob=await r.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='lion-analysis-'+new Date().toISOString().replace(/[:.]/g,'-')+'.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);msg.textContent='ZIP prepared. Check your downloads.'}catch(e){msg.textContent='Download failed. Try again.'}finally{b.disabled=false}};

// Fresh Start uses its own persisted ledger and last verified valuation.
const freshPanel=document.createElement('section');freshPanel.id='side-fresh-start';freshPanel.innerHTML='<small>STARTED AT $2,000 · PAPER ONLY</small><h3>Lion Fresh Start</h3><div id="fresh-start-values"></div><p id="fresh-start-status" class="side-muted" role="status"></p>';left.prepend(freshPanel);
// Display only: never changes the ledger, trading budget, or broker balances.
function futureFundAmount(a){
 return Number.isFinite(a?.fundAvailable)?a.fundAvailable:null;
}
function renderFutureFund(a){
 const root=$('future-fund-values');root.replaceChildren();
 const available=futureFundAmount(a),card=document.createElement('div'),label=document.createElement('small'),value=document.createElement('strong');
 card.className='lion-summary-card account-value '+(available>0?'positive':'neutral');
 label.textContent='POTENTIAL PROFIT ALLOCATION';value.textContent=available===null?'Unavailable':money(available);card.append(label,value);
 for(const [name,amount] of [['Current trading base',a?.capitalBase],['Reinvested profit',a?.reinvestedProfit],['Next capital milestone',a?.nextMilestone],['Current account value',a?.equity],['Net account growth',Number.isFinite(a?.equity)?a.equity-2000:null],['Realized profit/loss',a?.realized]]){
  const row=document.createElement('div'),l=document.createElement('span'),v=document.createElement('b');row.className='lion-summary-row';l.textContent=name;v.textContent=Number.isFinite(amount)?(amount<0?'−':'')+money(Math.abs(amount)):'Unavailable';row.append(l,v);card.append(row);
 }
 const note=document.createElement('p');note.className='side-muted';note.textContent=available===null?'Waiting for fresh account data. No allocation calculated from stale prices.':'Simulated, before taxes. Only surplus above the current capital base; reinvested profit excluded. Not transferred or reserved cash.';card.append(note);root.append(card);
}
const futureFundPanel=document.createElement('section');futureFundPanel.id='side-future-fund';futureFundPanel.innerHTML='<small>FRESH START · CAPITAL LADDER · PAPER ONLY</small><h3>Joaquim’s Future Fund</h3><div id="future-fund-values"></div>';freshPanel.after(futureFundPanel);
const memoryPanel=document.createElement('section');memoryPanel.innerHTML='<small>ACTIVE · RE-ENTRY PROTECTION</small><h3>Lion Price Memory</h3><div id="price-memory-values"></div><p class="side-muted">30-minute cooldown after every sale. Above the last profitable exit requires stronger breakout evidence. Past prices do not guarantee recovery.</p>';futureFundPanel.after(memoryPanel);
function renderPriceMemory(m){const root=$('price-memory-values');root.replaceChildren();if(!m){root.textContent='Price memory unavailable';return}const entries=[['Protection mode',m.mode],['Blocked in last entry scan',m.blockedLatestScan??0],['Tracked entry sessions',m.observedSessions],['Observed purchases',m.observedEntries],['Caution purchases',m.cautionEntries],['Caution holdings open',m.cautionOpen],['Caution sales / net',m.cautionClosed.count+' / '+money(m.cautionClosed.net)],['Other observed sales / net',m.comparisonClosed.count+' / '+money(m.comparisonClosed.net)]];for(const s of m.symbols){entries.push([s.ticker+' · last profitable exit',money(s.lastExit)]);if(s.highestObserved!==null)entries.push(['Highest observed trade price',money(s.highestObserved)]);if(s.averageWinningHoldMinutes!==null)entries.push(['Avg winning hold',Math.round(s.averageWinningHoldMinutes)+' min']);const x=m.latestScan.find(x=>x.ticker===s.ticker);if(x)entries.push(['Last qualified scan',x.decision+(Number.isFinite(x.abovePct)?' · '+x.abovePct.toFixed(2)+'% vs exit':'')]);if(x?.reasons.length)entries.push(['Re-entry decision',x.reasons.join('; ')])}rows('price-memory-values',entries)}
const vaultPanel=document.createElement('section');vaultPanel.id='lion-profit-vault';vaultPanel.innerHTML='<small>PAPER ACCOUNT · CASH RESERVATION</small><h3>Lion Profit Vault</h3><div class="vault-emblem" aria-hidden="true"><span>$</span></div><div id="profit-vault-values" aria-live="polite"></div><p class="side-muted">Reserved from new purchases until compounded. Included in account value. Open holdings can still lose value. No broker transfer.</p>';freshPanel.after(vaultPanel);
function renderProfitVault(a){
 const v=a?.profitVault,root=$('profit-vault-values');root.replaceChildren();
 if(!v||!Number.isFinite(v.reserved)||!Number.isFinite(v.target)||!Number.isFinite(v.shortfall)){root.textContent='Vault unavailable';return}
 const label=document.createElement('small'),amount=document.createElement('strong'),status=document.createElement('p');label.textContent='PROTECTED CASH';amount.className='vault-balance';amount.textContent=money(v.reserved);status.className='vault-status';status.textContent=v.shortfall>0?'Reserve shortfall':v.target>0?'Reserved from purchases':'No realized surplus';root.append(label,amount,status);
 for(const [name,value] of [['Target reserve',v.target],['Reserve shortfall',v.shortfall],['Spendable cash',v.spendable],['Trading base',a.capitalBase],['Next capital milestone',a.nextMilestone],['Weekly realized profit',a.weeklyRealized]]){const row=document.createElement('div'),l=document.createElement('span'),b=document.createElement('b');row.className='lion-summary-row';l.textContent=name;b.textContent=money(value);row.append(l,b);root.append(row)}
 if(Number.isFinite(a.weeklyRealized)&&Number.isFinite(a.weeklyTarget)&&a.weeklyTarget>0){const progress=document.createElement('progress');progress.max=a.weeklyTarget;progress.value=Math.max(0,Math.min(a.weeklyTarget,a.weeklyRealized));progress.setAttribute('aria-label','Weekly realized profit target');root.append(progress)}

 const daily=document.createElement('div');daily.className='vault-daily';
 const heading=document.createElement('h3');heading.textContent='Today’s realized profit';daily.append(heading);
 const total=document.createElement('strong');total.className='vault-daily-total';total.textContent=Number.isFinite(a.dailyRealized)?(a.dailyRealized>=0?'+':'−')+money(Math.abs(a.dailyRealized)):'Unavailable';total.style.color=a.dailyRealized<0?'#f87171':'#34d399';daily.append(total);
 const note=document.createElement('p');note.className='side-muted';note.textContent='Closed trades today · contributions to net reserve, not separate transfers.';daily.append(note);
 if(!Array.isArray(a.dailyVaultActivity)||!a.dailyVaultActivity.length){const p=document.createElement('p');p.textContent=Array.isArray(a.dailyVaultActivity)?'No closed trades today':'Activity unavailable';daily.append(p)}
 for(const trade of a.dailyVaultActivity||[]){const row=document.createElement('div'),label=document.createElement('span'),value=document.createElement('b');row.className='lion-summary-row';label.textContent=trade.ticker+' · '+(Number.isFinite(Date.parse(trade.closed))?new Date(trade.closed).toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'}):'—');value.textContent=Number.isFinite(trade.pnl)?(trade.pnl>=0?'+':'−')+money(Math.abs(trade.pnl)):'—';value.style.setProperty('color',trade.pnl<0?'#f87171':'#34d399','important');row.append(label,value);daily.append(row)}
 root.append(daily);
}
let freshBusy=false;async function refreshFreshStart(){if(freshBusy)return;freshBusy=true;const root=$('fresh-start-values'),status=$('fresh-start-status');try{const report=await read('/api/lab'),a=report.freshStart;if(!a)throw Error('Tester not initialized');root.replaceChildren();const signed=v=>Number.isFinite(v)?(v<0?'−':'+')+'$'+Math.abs(v).toFixed(2):'Unavailable';const tone=v=>Number.isFinite(v)?v<0?'negative':v>0?'positive':'neutral':'neutral';const view=accountValue('freshStart',a.equity,a.lastVerified);const c=document.createElement('div'),h=document.createElement('small'),val=document.createElement('strong');c.className='lion-summary-card account-value '+tone(Number.isFinite(view.equity)?view.equity-2000:null);h.textContent='CURRENT ACCOUNT VALUE';val.textContent=money(view.equity);c.append(h,val);valueNote(c,view);root.append(c);const detail=(label,value,kind='neutral')=>{const row=document.createElement('div'),l=document.createElement('span'),v=document.createElement('b');row.className='lion-summary-row';l.textContent=label;v.textContent=value;v.className=kind;row.append(l,v);c.append(row)};detail('NET ACCOUNT GROWTH',signed(a.net),tone(a.net));detail('Weekly net / $100 target',signed(a.weeklyNet),tone(a.weeklyNet));detail('Realized P/L',signed(a.realized),tone(a.realized));detail('Unrealized P/L',signed(a.unrealized),tone(a.unrealized));detail('Available cash (includes vault)',money(a.cash));detail('Cash available for purchases',money(a.profitVault?.spendable));detail('Invested capital',money(a.invested));detail('Current trading base',money(a.capitalBase));detail('Next capital milestone',money(a.nextMilestone));detail('Maximum per purchase',money(a.maxTrade));detail('Daily profit objective',money(a.dailyObjective)+(a.stopAtGoal?' · stops entries':' · tracking only'));detail('Daily purchase limit',String(a.maxTrades));detail('Closed winners',a.wins+' / '+a.trades);detail('Holdings',a.open.length+' / 6');for(const p of a.open)detail(p.ticker,signed(p.unrealized),tone(p.unrealized));detail('Observed sessions',String(a.daysObserved));detail('Exit rule','SELL ≥ $1 net; otherwise HOLD');detail('Focus',a.symbols.join(' · '));status.textContent=a.status+' · '+a.reason;renderFutureFund(a);renderProfitVault(a);renderPriceMemory(a.priceMemory)}catch{root.replaceChildren();renderFutureFund(null);renderProfitVault(null);renderPriceMemory(null);status.textContent='Fresh Start data unavailable; reconnecting'}finally{freshBusy=false}}refreshFreshStart();setInterval(refreshFreshStart,5000);

const newsPanel=document.createElement('section');newsPanel.innerHTML='<small>RESEARCH ONLY · NO TRADE CHANGES</small><h3>Lion Market Awareness</h3><div id="market-awareness-values"></div>';memoryPanel.after(newsPanel);
let newsBusy=false;async function refreshMarketAwareness(){if(newsBusy)return;newsBusy=true;const root=$('market-awareness-values');try{const s=await read('/api/market-awareness');root.replaceChildren();const summary=document.createElement('p');summary.textContent=s.status+' · '+(s.updated?new Date(s.updated).toLocaleString():'Waiting for market hours');root.append(summary);const insight=document.createElement('p');insight.textContent=s.interpretation?s.interpretation.sentiment+' · '+s.interpretation.summary:'AI interpretation unavailable; no sentiment assumed.';root.append(insight);for(const source of s.sources){const p=document.createElement('p');p.className='side-muted';p.textContent=source.name+' · '+(source.ok?source.count+' recent items':'Unavailable');root.append(p)}for(const item of s.headlines.slice(0,8)){const p=document.createElement('p'),a=document.createElement('a'),url=new URL(item.url);if(url.protocol!=='https:')continue;a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent=item.title;p.append(a,document.createTextNode(' · '+item.source+' · '+new Date(item.published).toLocaleString()));root.append(p)}}catch{root.textContent='News unavailable; trading engine unaffected.'}finally{newsBusy=false}}refreshMarketAwareness();setInterval(refreshMarketAwareness,30000);


// BEGIN LION REAL MONEY SOON UI
// LION SOON UI V2 — display only; no order or account access.
{
  const sidebar = document.querySelector('.lion-right');
  if (sidebar && !document.getElementById('lion-real-money-soon')) {
    const node = (tag, cls, content) => {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      if (content !== undefined) el.textContent = content;
      return el;
    };
    const section = (id, label, name) => {
      const el = node('section');
      el.id = id;
      el.append(node('small', '', label), node('h3', '', name));
      return el;
    };
    const row = (label, value = '—') => {
      const el = node('div', 'lion-summary-row');
      el.append(node('span', '', label), node('b', '', value));
      return el;
    };
    const rows = (el, labels) => labels.forEach(label => el.append(row(label)));
    const muted = content => node('p', 'side-muted', content);
    const block = (label, value) => {
      const el = node('div', 'lion-summary-card account-value neutral');
      el.append(node('small', '', label), node('strong', '', value));
      return el;
    };
    const account = section('lion-real-money-soon', 'REAL MONEY · INACTIVE', 'Lion Fresh Start');
    const summary = block('CURRENT ACCOUNT VALUE', 'SOON');
    rows(summary, ['NET ACCOUNT GROWTH','Weekly net / target','Realized P/L','Unrealized P/L','Available cash (includes vault)','Cash available for purchases','Invested capital','Current trading base','Next capital milestone','Maximum per purchase','Daily profit objective','Daily purchase limit','Closed winners','Holdings','Observed sessions','Exit rule','Focus']);
    const liveNote=muted('Live trading is not enabled. Awaiting Robinhood Agentic account integration.');
    const brokerValues=node('div');
    const brokerCash=row('Broker reported cash'), brokerBuyingPower=row('Broker buying power'), brokerEquities=row('Equity holdings value'),plannedLimit=row('Planned maximum · orders off');
    brokerValues.append(brokerCash,brokerBuyingPower,brokerEquities,plannedLimit);
    const refreshAccount=node('button','','Refresh Robinhood account');
    refreshAccount.type='button';refreshAccount.disabled=true;
    const proposalNote=muted('Supervised: waiting for fresh broker data.'),fillNote=muted('Broker fill ledger: waiting for order history.');
    const approvalNote=muted('Robinhood trade approval: awaiting read-only preview.');
    account.append(summary,brokerValues,refreshAccount,liveNote,approvalNote,proposalNote,fillNote);
    let liveBusy=false;
    const usd=v=>Number.isFinite(v)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v):'—';
    function renderLive(s){
      const display=s?.display??{label:'TRADING MODE · STATUS UNAVAILABLE',detail:'Unable to verify the current execution mode. Check the local server.'};
      const banner=document.querySelector('.status');banner.querySelector('strong').textContent=display.label;banner.querySelector('p').textContent=display.detail;
      const snapshot=s?.portfolioSnapshot;
      const verified=s?.accountVerified===true&&s?.portfolioRead==='VERIFIED_READ_ONLY'&&snapshot?.currency==='USD';
      const age=verified?Date.now()-Date.parse(snapshot.checkedAt):null;
      const current=verified&&Number.isFinite(age)&&age>=0&&age<=60000;
      const automatic=!!s?.auto;account.firstElementChild.textContent=verified?(automatic?'REAL MONEY · LIVE AUTO REQUESTED':'REAL MONEY · READ ONLY'):'REAL MONEY · INACTIVE';
      summary.querySelector('strong').textContent=verified?usd(snapshot.totalValue):'SOON';
      brokerCash.lastElementChild.textContent=verified?usd(snapshot.cash):'—';
      brokerBuyingPower.lastElementChild.textContent=verified?usd(snapshot.buyingPower):'—';
      brokerEquities.lastElementChild.textContent=verified?usd(snapshot.equityValue):'—';
      const plan=s?.preflight?.capitalObservation;plannedLimit.lastElementChild.textContent=current&&s?.preflight?.nonBorrowingAccount&&Number.isFinite(plan?.plannedMaximumPerPurchaseCents)?usd(plan.plannedMaximumPerPurchaseCents/100):'—';
      if(automatic){plannedLimit.firstElementChild.textContent='Current purchase cap';plannedLimit.lastElementChild.textContent=usd(s.auto.purchaseLimit)}else plannedLimit.firstElementChild.textContent='Planned maximum · orders off';
      const v=s?.vault;
      const active=v?.status==='CALCULATED';
      const setRow=(root,label,value)=>{for(const item of root.querySelectorAll('.lion-summary-row'))if(item.firstElementChild?.textContent===label)item.lastElementChild.textContent=value};
      if(typeof balance!=='undefined'){
        vault.firstElementChild.textContent=active?(automatic?'REAL MONEY · CASH RESERVATION':'REAL MONEY · CASH RESERVATION · READ ONLY'):'REAL MONEY · CASH RESERVATION · INACTIVE';
        balance.querySelector('.vault-balance').textContent=active?usd(v.reserved):'SOON';
        balance.querySelector('.vault-status').textContent=active?(automatic?'Calculated cash reservation':'Calculated cash reservation · orders disabled'):'Awaiting verified broker P/L';
        for(const [label,value] of [['Target reserve',v?.target],['Reserve shortfall',v?.shortfall],['Spendable cash',v?.spendableVerified?v.spendable:null],['Trading base',v?.base],['Next capital milestone',v?.nextMilestone],['Weekly realized profit',v?.weeklyRealized]])setRow(balance,label,active?usd(value):'—');
        balance.querySelector('.vault-daily-total').textContent=active?usd(v.dailyRealized):'—';
        setRow(summary,'Realized P/L',active?usd(v.realized):'—');
        setRow(summary,'Cash available for purchases',active&&v.spendableVerified?usd(v.spendable):'—');
        setRow(summary,'Current trading base',active?usd(v.base):'—');
        setRow(summary,'Next capital milestone',active?usd(v.nextMilestone):'—');
      }
      approvalNote.textContent=s?.approval?.message??'Robinhood trade approval: awaiting read-only preview.';
      const proposal=s?.coordinator, candidate=proposal?.candidate, expires=Date.parse(proposal?.expiresAt);
      const canReview=current&&s?.safety?.storageHealthy===true&&s?.safety?.emergencyStopped===false&&s?.safety?.pendingIntents===0&&s?.supervised?.status==='READY_FOR_MANUAL_PROPOSAL'&&proposal?.status==='AWAITING_MANUAL_APPROVAL'&&candidate&&Number.isFinite(expires)&&expires>Date.now();
      proposalNote.textContent=automatic?(display.label+' · '+display.detail+' · Purchase cap '+usd(s.auto.purchaseLimit)+' · Profitable round trips: '+(s.auto.tradeStats?.profitableRoundTrips??'—')):canReview?'SUPERVISED · '+candidate.side+' '+candidate.quantity+' '+candidate.ticker+' · proposed limit '+usd(Number(candidate.limitPrice))+' · Review and manually place in Robinhood. Expires '+new Date(expires).toLocaleTimeString():'SUPERVISED · '+(s?.supervised?.reason??'Waiting for fresh broker data.');
      const last=s?.auto?.lastClosedTrade;
      if(automatic&&last?.reason==='STOP_LOSS')proposalNote.textContent+=' · Stop-loss exit: '+usd(last.pnl)+' realized P/L';
      // LIVE BROKER HOLDINGS V1 — read-only rendering, independent of paper.
      const positionReport=s?.brokerDiagnostics?.positionSnapshot;
      const holdingsVerified=verified&&positionReport?.status==='READ_ONLY_NORMALIZED'&&Array.isArray(positionReport.positions);
      const holdings=holdingsVerified?positionReport.positions.filter(p=>typeof p?.ticker==='string'&&Number.isFinite(Number(p.quantity))&&Number(p.quantity)>0):[];
      setRow(summary,'Holdings',holdingsVerified?String(holdings.length):'—');
      setRow(summary,'Available cash (includes vault)',verified?usd(snapshot.cash):'—');
      const costs=holdings.map(p=>p.averageBuyPrice!=null&&Number.isFinite(Number(p.averageBuyPrice))&&Number(p.averageBuyPrice)>0?Number(p.quantity)*Number(p.averageBuyPrice):NaN);
      const costKnown=holdingsVerified&&costs.every(Number.isFinite);
      setRow(summary,'Invested capital',costKnown?'≈ '+usd(costs.reduce((sum,n)=>sum+n,0)):'—');
      setRow(summary,'Maximum per purchase',automatic?usd(s.auto.purchaseLimit):'—');
      setRow(summary,'Exit rule',typeof s?.auto?.profitPolicy==='string'&&s.auto.profitPolicy.includes('030_PERCENT_PEAK')?'0.30% net peak / trailing':'See active profit policy');
      let liveDetails=document.getElementById('lion-broker-holdings-v1');
      if(!liveDetails){liveDetails=node('section');liveDetails.id='lion-broker-holdings-v1';summary.after(liveDetails);}
      liveDetails.replaceChildren(node('h3','','Real broker holdings'),muted(holdingsVerified?(current?'Latest verified broker snapshot':'Last reported broker snapshot; refreshing'):'Holdings unavailable; not treated as empty.'));
      if(holdingsVerified){
        if(!holdings.length)liveDetails.append(muted('No reported open holdings.'));
        for(const p of holdings)liveDetails.append(row(p.ticker+' · '+Number(p.quantity)+' share(s)',p.averageBuyPrice!=null&&Number.isFinite(Number(p.averageBuyPrice))&&Number(p.averageBuyPrice)>0?usd(Number(p.averageBuyPrice))+' avg':'Cost unavailable'));
        if(costKnown)liveDetails.append(row('Reported acquisition cost',usd(costs.reduce((sum,n)=>sum+n,0))),muted('Reported average cost; not verified tax basis. No per-stock mark inferred.'));
      }
      const brokerFills=s?.brokerDiagnostics?.observedFills;
      liveDetails.append(node('h3','','Recent real executions'));
      const fills=verified&&brokerFills?.status==='BROKER_FILLS_OBSERVED'&&Array.isArray(brokerFills.fills)?brokerFills.fills.filter(f=>typeof f?.ticker==='string'&&['BUY','SELL'].includes(f.side)&&Number.isFinite(Number(f.quantity))&&Number(f.quantity)>0&&Number.isFinite(Number(f.price))&&Number(f.price)>0&&Number.isFinite(Date.parse(f.at))).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,6):[];
      if(!fills.length)liveDetails.append(muted('No recent verified executions available.'));
      for(const f of fills){
        const line=row(f.side+' '+Number(f.quantity)+' '+f.ticker,usd(Number(f.price)));
        liveDetails.append(line,muted(new Date(f.at).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET'));
      }

      const history=s?.brokerDiagnostics?.observedFills;
      fillNote.textContent=history?.status==='BROKER_FILLS_OBSERVED'?'Broker executions observed: '+history.fillCount+(history.feesComplete?' · Fee data present':' · Fee data incomplete'):'Broker fill ledger: '+(history?.reason??'waiting for order history');
      renderLiveMemory(s?.reentry);
      refreshAccount.disabled=liveBusy||['INACTIVE','OFFLINE','CHECKING'].includes(s?.status);
      liveNote.textContent=verified?(current?'Verified broker snapshot · auto-refresh · ':'Last broker snapshot (refreshing automatically) · ')+new Date(snapshot.checkedAt).toLocaleString()+(automatic?' · '+(display.label.replace('LIVE AUTO · ',''))+' · ':' · Orders disabled. ')+(s?.safety?.emergencyStopped?'Emergency STOP latched. ':'')+'Buying power is not vault-adjusted spendable cash.'+(!automatic&&s?.preflight?.cashReconciliation?.reason?' '+s.preflight.cashReconciliation.reason.replaceAll('_',' ')+'.':''):s?.accountVerified?'Agentic account verified; portfolio schema pending. Orders disabled.':s?.status==='CHECKING'?'Checking Robinhood account automatically…':'Live trading disabled. '+(s?.accountSelection&&s.accountSelection!=='NOT_ATTEMPTED'?s.accountSelection:'Awaiting Agentic account verification.');
    }
    async function liveStatus(){
      if(liveBusy)return;
      try{const r=await fetch('/api/live/status',{cache:'no-store'});if(!r.ok)throw Error('Unavailable');renderLive(await r.json())}catch{renderLive({status:'OFFLINE'});liveNote.textContent='Live account status unavailable. Execution state unknown.';}
    }
    refreshAccount.onclick=async()=>{
      if(liveBusy)return;liveBusy=true;refreshAccount.disabled=true;liveNote.textContent='Checking Robinhood account…';
      try{const r=await fetch('/api/live/discover',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',cache:'no-store'});if(!r.ok)throw Error('Unavailable');const s=await r.json();liveBusy=false;renderLive(s)}catch{liveBusy=false;renderLive({status:'READY'});liveNote.textContent='Account refresh failed. Execution state unknown.'}
    };
    void liveStatus();setInterval(liveStatus,15000);

    const vault = section('lion-live-vault-soon', 'REAL MONEY · CASH RESERVATION · INACTIVE', 'Lion Profit Vault');
    const emblem = node('div','vault-emblem');
    emblem.setAttribute('aria-hidden','true');
    emblem.append(node('span','','$'));
    const balance = node('div');
    balance.id = 'live-profit-vault-values';
    balance.append(node('small','','PROTECTED CASH'),node('strong','vault-balance','SOON'),node('p','vault-status','Live reserve not available'));
    rows(balance, ['Target reserve','Reserve shortfall','Spendable cash','Trading base','Next capital milestone','Weekly realized profit']);
    const progress = node('progress','vault-inactive-progress');
    progress.setAttribute('aria-label','Weekly live realized profit target not available');
    progress.max = 1; progress.value = 0;
    const daily = node('div','vault-daily');
    daily.append(node('h3','','Today’s realized profit'),node('strong','vault-daily-total','—'),muted('Live closed trades will appear here.'));
    balance.append(progress,daily);
    vault.append(emblem,balance,muted('Live reserve status and cash movements are not available until the account is connected.'));

    const fund = section('lion-live-future-soon', 'REAL MONEY · CAPITAL LADDER · INACTIVE', 'Joaquim’s Future Fund');
    const allocation = block('POTENTIAL PROFIT ALLOCATION','SOON');
    rows(allocation,['Current trading base','Reinvested profit','Next capital milestone','Current account value','Net account growth','Realized profit/loss']);
    fund.append(allocation,muted('No live allocation calculated.'));

    const price = section('lion-live-price-memory-soon','REAL MONEY · RE-ENTRY PROTECTION','Lion Price Memory');
    const priceValues = node('div'), symbols = node('div');
    const priceNote=muted('Waiting for verified Robinhood history.');
    price.append(priceValues,symbols,priceNote);
    function renderLiveMemory(r){
      const monitoring=r?.mode==='SHADOW_MONITORING',enforced=r?.mode==='ACTIVE_RULE',active=enforced||r?.mode==='BROKER_HISTORY_REVIEW';
      price.firstElementChild.textContent='REAL MONEY · RE-ENTRY PROTECTION · '+(enforced?'ACTIVE':active?'RULE REVIEW':monitoring?'SHADOW':'WAITING');
      priceValues.replaceChildren(row('Protection mode',enforced?'ACTIVE':active?'RULE REVIEW':monitoring?'SHADOW MONITORING':'WAITING'),row('Blocked in last entry scan',r?.blockedLatestScan??'—'),row('Tracked entry sessions'),row('Observed purchases'),row('Caution purchases'),row('Caution holdings open'),row('Caution sales / net'),row('Other observed sales / net'),row('Observed live sales',r?.observedSales??'—'));
      const values=Array.isArray(r?.symbols)?r.symbols:[];
      symbols.replaceChildren(...values.flatMap(x=>[row(x.ticker+' · last profitable exit',usd(x.lastExit)),row('Highest observed trade price',usd(x.highestObserved)),row('Avg winning hold',Number.isFinite(x.averageWinningHoldMinutes)?Math.round(x.averageWinningHoldMinutes)+' min':'—')]));
      priceNote.textContent=monitoring?'Broker reports no closed trades or open holdings. Live price memory is separate from paper. Orders remain disabled.':enforced?'Re-entry rule uses reconciled live executions.':active?'Verified broker history reviewed. Orders remain disabled.':'Waiting for complete, fresh Robinhood trade history. New live orders remain disabled.';
    }
    renderLiveMemory();

    const awareness = section('lion-live-market-soon','SHARED RESEARCH ONLY · NO TRADE CHANGES','Lion Market Awareness');
    const marketValues = node('div');
    awareness.append(marketValues);
    const paperMarket = document.getElementById('market-awareness-values');
    const mirrorMarket = () => {
      if (!paperMarket || !paperMarket.childNodes.length) {
        marketValues.replaceChildren(muted('Waiting for shared market research.'));
        return;
      }
      // Copy only rendered research content. No additional network requests or AI engine.
      marketValues.replaceChildren(...Array.from(paperMarket.childNodes,n=>n.cloneNode(true)));
    };
    mirrorMarket();
    if (paperMarket) new MutationObserver(mirrorMarket).observe(paperMarket,{childList:true,subtree:true,characterData:true});

    const logs = section('lion-live-logs-soon','REAL MONEY · READ ONLY','Download logs');
    const actions = node('div','side-actions');
    const button = node('button','','Download Live Analysis ZIP');
    button.type = 'button'; button.disabled = false;
    button.onclick=async()=>{
      button.disabled=true;liveLogNote.textContent='Refreshing broker evidence automatically and preparing ZIP…';
      try{const response=await fetch('/api/live/analysis-export',{cache:'no-store'});if(!response.ok)throw Error('Export unavailable');const url=URL.createObjectURL(await response.blob());const a=node('a');a.href=url;a.download='lion-live-analysis-'+new Date().toISOString().replace(/[:.]/g,'-')+'.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);liveLogNote.textContent='Read-only live analysis downloaded.';}catch{liveLogNote.textContent='Live analysis download failed.'}finally{button.disabled=false}
    };
    const liveLogNote=muted('Separate live account diagnostics · no credentials or account numbers.');
    actions.append(button);
    logs.append(actions,liveLogNote);
    sidebar.prepend(account,vault,fund,price,awareness,logs);
    // Existing right-side paper widgets remain unchanged; label their group.
    const separator = section('lion-right-paper-label','PAPER ACCOUNT','Existing paper diagnostics');
    logs.after(separator);
  }
}
// END LION REAL MONEY SOON UI


