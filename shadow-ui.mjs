const element=(tag,text,cls)=>{
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(cls)el.className=cls;
  return el;
};
const panel=element('section');
panel.id='shadow-study';
const title=element('h2','Time Machine'),status=element('p','Waiting for research…');
const list=element('div'),details=element('div'),summary=element('small');
panel.append(element('small','SHADOW RESEARCH · NO ORDER ACCESS'),title,status,list,details,summary);
(document.getElementById('market-intelligence')||document.querySelector('main .status')).after(panel);
const nav=element('a','Time Machine');
nav.href='#shadow-study';
document.getElementById('workspace-nav')?.append(nav);
const et=t=>new Date(t).toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'})+' ET';
const usd=n=>Number.isFinite(n)?n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}):'—';
const pct=n=>Number.isFinite(n)?n.toFixed(1)+'%':'—';
const label=s=>(s||'waiting').replaceAll('_',' ').toLowerCase();
let current,selected='MSFT';
function render(){
  const {symbols,monitor,lastScan,model}=current;
  status.textContent=label(monitor)+(lastScan?' · Last scan '+et(lastScan):'');
  list.replaceChildren();details.replaceChildren();summary.textContent='';
  if(!symbols?.length)return;
  for(const row of symbols){
    const b=element('button',row.ticker);
    b.type='button';b.setAttribute('aria-pressed',String(row.ticker===selected));
    b.onclick=()=>{selected=row.ticker;render();list.querySelector('[aria-pressed=true]').focus({preventScroll:true})};
    list.append(b);
  }
  const row=symbols.find(x=>x.ticker===selected)||symbols[0];
  const range=row.range;
  const info=element('p',label(row.feed)+(row.asOf?' · Bar close '+et(row.asOf):'')+
    (range?.high?' · Opening range '+usd(range.low)+' – '+usd(range.high):' · Waiting for 9:30–9:45 ET bars'));
  details.append(info);
  const cards=element('div',undefined,'shadow-cards');
  for(const [name,signal] of [['Opening range breakout',row.orb],['Lion breakout signal',row.lion]]){
    const card=element('article'),sim=signal?.simulation,obs=signal?.observed;
    card.append(element('strong',name),element('p',signal?'First signal '+et(signal.signalAt):'No signal observed'));
    if(sim?.runs){
      card.append(element('b',pct(100*sim.exits/sim.runs)+' simulated exits'),
        element('p',pct(100*sim.openNegative/sim.runs)+' open at a loss · '+pct(100*sim.openNonnegative/sim.runs)+' open at or above break-even'),
        element('p','Average P/L including open marks '+usd(sim.meanMarkedUSD)+' · 5th percentile '+usd(sim.p05USD)));
    }else card.append(element('p','History · '+label(sim?.status||row.history.status)));
    if(obs)card.append(element('small',label(obs.status)+' · '+usd(obs.pnl)));
    cards.append(card);
  }
  details.append(cards);
  const h=row.history.orb;
  if(h)details.append(element('p',h.tradableTriggers+' historical opening breakouts in '+h.sessions+' full sessions · Average marked P/L '+usd(h.meanMarkedUSD)));
  details.append(element('h3','SEC filings and earnings'));
  if(row.filings.status==='ETF_NA')details.append(element('p','ETF · Company earnings do not apply.'));
  else if(row.filings.status==='SEC_CONTACT_REQUIRED')details.append(element('p','Set LION_SEC_USER_AGENT to your name and email to enable SEC requests.'));
  else{
    details.append(element('p','Filings '+label(row.filings.status)+' · Earnings '+label(row.earnings.status)));
    for(const [period,r] of Object.entries(row.earnings.data||{})){
      if(!r)continue;
      details.append(element('strong',period+' ended '+r.end),
        element('p','Revenue '+usd(r.revenueUSD?.value)+' ('+pct(r.revenueUSD?.yoyPct)+' YoY) · Diluted EPS '+usd(r.dilutedEPS?.value)+' ('+pct(r.dilutedEPS?.yoyPct)+' YoY) · Net margin '+pct(r.netMarginPct)));
    }
    for(const f of row.filings.data?.slice(0,4)||[]){
      const link=element('a',f.date+' · '+f.form+(f.earningsRelease?' · Earnings release':''));
      link.href=f.url;link.target='_blank';link.rel='noopener noreferrer';details.append(link);
    }
  }
  summary.textContent=model.runs.toLocaleString()+' simulations per signal · $'+model.notionalUSD+' hypothetical position · 5 bps per side · Through session close only. Open marks are unrealized. Both ZIPs include this study.';
}
async function update(){
  try{
    const response=await fetch('/api/shadow',{cache:'no-store',signal:AbortSignal.timeout(5000)});
    if(!response.ok)throw Error();
    current=await response.json();render();
  }catch{status.textContent='Research unavailable';list.replaceChildren();details.replaceChildren();summary.textContent=''}
  finally{setTimeout(update,30000)}
}
void update();
