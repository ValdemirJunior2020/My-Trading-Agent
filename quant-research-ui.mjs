const make=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el};
const panel=make('section');panel.id='quant-research';
panel.append(make('h2','Lion Quant Research Lab'),make('p','SHADOW ONLY · research engines cannot authorize real orders.'));
const status=make('p','Waiting for research report…');status.setAttribute('role','status');panel.append(status);
const cards=make('div');cards.className='lion-quant-grid';panel.append(cards);
const specs=[
 ['qlib','Qlib · Quant researcher','Chronological holdout · fixed ridge model vs historical mean'],
 ['nautilus','NautilusTrader · Replay engineer','Observed bid/ask · independent one-share simulations'],
 ['alpaca','Alpaca MCP · Paper broker','Separate paper account · explicit operator tests only']
];
const views={};
for(const [key,title,description] of specs){
 const card=make('article');card.className='lion-quant-card';const avatar=make('img');avatar.src='/agentrig-idle.webp';avatar.alt='';avatar.loading='lazy';
 const content=make('div');content.append(make('h3',title),make('small',description));
 const line=make('p','Waiting…'),details=make('p');content.append(line,details);card.append(avatar,content);cards.append(card);views[key]={avatar,line,details};
}
const download=make('button','Save Quant Lab report');download.type='button';download.onclick=()=>{location.href='/api/quant-research/export'};
panel.append(download,make('p','Research only. Model scores and hypothetical fills are not forecasts or real profits. Quote depth is assumed, not measured. The replay uses a fixed 60-minute exit, not Lion’s live strategy.'));
const anchor=document.getElementById('overnight-research')??document.getElementById('lion-research-intelligence');if(anchor)anchor.after(panel);else document.querySelector('main')?.append(panel);
const nav=document.getElementById('workspace-nav');if(nav){const a=make('a','Quant lab');a.href='#quant-research';nav.append(a)}
const nice=s=>(s??'WAITING').replaceAll('_',' ');
const date=t=>Number.isFinite(t)?new Date(t).toLocaleString('en-US',{timeZone:'America/New_York'})+' ET':'Not yet';
let busy=false;
async function refresh(){
 if(busy)return;busy=true;
 try{
  const r=await fetch('/api/quant-research',{cache:'no-store'});if(!r.ok)throw Error();const d=await r.json();
  status.textContent=nice(d.status)+' · '+(d.completeSymbolNights??0)+' complete symbol-nights · '+(d.examples??0)+' labeled examples · '+(d.totalQuoteCases??0)+' observed quote scenarios · '+date(d.checkedAt);
  for(const [key] of specs){const v=views[key],e=key==='alpaca'?d.alpaca:d.engines?.[key];v.line.textContent=nice(e?.status);
   v.avatar.src='/agentrig-'+(d.status==='RUNNING'&&key!=='alpaca'?'working':e?.status==='RESEARCH_COMPLETE'||e?.status==='PAPER_CONNECTED'||e?.status==='PAPER_ORDER_ACKNOWLEDGED'?'done':e?.status?.includes('ERROR')?'unavailable':'idle')+'.webp';
   v.details.textContent=key==='qlib'?(e?.status==='RESEARCH_COMPLETE'?'Holdout: '+e.testSamples+' samples · MAE '+e.maePct+'% · baseline '+e.baselineMaePct+'% · direction '+e.directionAccuracyPct+'%':'Requires ≥13 nights, ≥50 training and ≥20 holdout examples.'):key==='nautilus'?(e?.status==='RESEARCH_COMPLETE'?e.roundTrips+' simulated round trips · average net scenario $'+e.averageScenarioPnlUSD+' · '+e.positiveScenarios+' positive · '+e.incomplete+' incomplete':'Requires fresh recorded quotes at entry and around the 60-minute mark.'):'Last operator check: '+date(d.alpacaCheckedAt)+(e?.positions!==undefined?' · '+e.positions+' paper positions · '+e.openOrders+' open orders':' · Configure paper credentials locally.');
  }
 }catch{status.textContent='Quant research unavailable';for(const v of Object.values(views)){v.line.textContent='Unavailable';v.details.textContent='';v.avatar.src='/agentrig-unavailable.webp'}}finally{busy=false}
}
void refresh();setInterval(refresh,30000);
