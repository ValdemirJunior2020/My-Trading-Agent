// Research-only UI. The avatars are real AgentRig model animation renders.
const roles=[
 ['equity','Equity Research','Company & filings'],
 ['macro','Macro Strategy','Market context'],
 ['quant','Quant Research','Technical evidence'],
 ['risk','Risk Analysis','Challenge & uncertainty'],
 ['supervisor','Research Supervisor','Coordinate findings']
];
const labels={WAITING:'Waiting',COLLECTING:'Collecting evidence',QUEUED:'Queued for Ollama',ANALYZING:'Analyzing',COMPLETE:'Report complete',NO_DATA:'Insufficient evidence',UNAVAILABLE:'Unavailable',CANCELLED:'Cancelled'};
const el=(tag,cls='',txt='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=txt;return n};
const panel=el('section','lion-research');panel.id='lion-research-intelligence';
panel.innerHTML='<div class="lr-heading"><div><small>LION RESEARCH DIVISION</small><h2>Research Intelligence V2</h2></div><span class="lr-badge">RESEARCH ONLY</span></div><p class="lr-intro">Four specialist analysts and one supervisor · local Ollama · no access to orders</p><div class="lr-controls"><label>Research symbol<select id="lr-ticker" aria-label="Research symbol"></select></label><button id="lr-run" type="button">Run research</button><button id="lr-auto" class="lr-secondary" type="button">Pause automatic research</button><button id="lr-cancel" class="lr-secondary" type="button" hidden>Cancel round</button></div><p id="lr-state" class="lr-state" role="status">Connecting to local research service…</p><div class="lr-progress"><span id="lr-progress-label">Waiting for first report</span><progress id="lr-progress" value="0" max="5" aria-label="Specialists completed or resolved"></progress></div><div class="lr-grid" id="lr-grid"></div><div id="lr-report" class="lr-report"></div><p id="lr-sec" class="lr-foot"></p><p class="lr-foot">Avatars: <a href="https://github.com/ValyrianTech/AgentRig" target="_blank" rel="noopener noreferrer">AgentRig by Valyrian Tech</a> · MIT · Original model animations rendered locally. Research roles inspired by <a href="https://github.com/TauricResearch/TradingAgents" target="_blank" rel="noopener noreferrer">TradingAgents</a>.</p>';
const market=document.getElementById('market-intelligence');if(market)market.before(panel);else document.querySelector('main')?.append(panel);
const nav=document.getElementById('workspace-nav');if(nav){const link=el('a','','Research Intelligence');link.href='#'+panel.id;nav.append(link)}
const $=id=>document.getElementById(id),grid=$('lr-grid'),report=$('lr-report'),ticker=$('lr-ticker'),run=$('lr-run'),auto=$('lr-auto'),cancel=$('lr-cancel');
const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
const terminal=new Set(['COMPLETE','NO_DATA','UNAVAILABLE','CANCELLED']);
const cards=new Map();
for(const [id,name,desc] of roles){
 const card=el('article','lr-agent');card.dataset.role=id;
 const img=el('img','lr-avatar');img.alt='';img.width=224;img.height=224;img.src='/agentrig-idle.webp';
 const stage=el('div','lr-stage');stage.append(img);
 const dot=el('span','lr-dot');stage.append(dot);
 const info=el('div','lr-agent-info'),title=el('h3','',name),brief=el('small','',desc),status=el('p','lr-agent-status','Waiting');
 info.append(title,brief,status);card.append(stage,info);grid.append(card);cards.set(id,{card,img,status});
}
let latest=null,loading=false,actionBusy=false,signature='',message='';
const date=t=>{if(!t||!Number.isFinite(Date.parse(t)))return '—';return new Date(t).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET'};
const safeLink=x=>{try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null}catch{return null}};
function setCards(agents,t){
 for(const [id,c] of cards){
  const a=agents?.find(x=>x.id===id),s=a?.status??'WAITING';c.card.dataset.state=s;c.status.textContent=(labels[s]??s)+(t?' · '+t:'');
  const anim=motion.matches?'idle':s==='ANALYZING'?'working':s==='COMPLETE'?'done':['UNAVAILABLE','NO_DATA'].includes(s)?'unavailable':'idle';
  const src='/agentrig-'+anim+'.webp';if(c.img.getAttribute('src')!==src)c.img.src=src;
 }
}
function findings(r,label){
 const div=el('div','lr-findings');div.append(el('h3','',label+' · '+r.ticker+' · '+r.status),el('p','lr-foot','Started '+date(r.startedAt)+(r.finishedAt?' · Finished '+date(r.finishedAt):'')+' · Unverified model interpretation'));
 if(r.coverage){const c=r.coverage;div.append(el('p','lr-evidence','Evidence: scanner '+(c.market?'received':'missing')+' · 30-day history '+(c.priceMemory?'verified':'missing')+' · SEC '+c.sec.replaceAll('_',' ').toLowerCase()+' · '+c.paperSample+' closed simulated trades · '+(c.companyHeadlines+c.macroHeadlines)+' headlines'))}
 if(r.coverage?.supplement){
  const labels={earnings:'Earnings calendar',news:'Company news',fundamentals:'Fundamentals',shortInterest:'Short interest',insiders:'Insider activity',analysts:'Analyst ratings',institutions:'Institutional activity'};
  const board=el('div','lr-extra');for(const [key,label] of Object.entries(labels)){
   const state=r.coverage.supplement[key]??'UNAVAILABLE',item=el('div','lr-extra-item');
   item.dataset.state=state;item.append(el('strong','',label),el('small','',state.replaceAll('_',' ').toLowerCase()));board.append(item);
  }
  div.append(board,el('p','lr-foot','Supplementary Yahoo Finance evidence · dated, personal research only · see Evidence sources for values and dates.'));
 }
 for(const a of r.agents??[]){
  if(!a.result&&!a.reason)continue;const details=el('details','lr-detail');details.open=a.id==='supervisor';const summary=el('summary','',a.name+' — '+(labels[a.status]??a.status));details.append(summary);
  if(a.result){details.append(el('p','',a.result.finding),el('p','lr-limit','Limitations: '+a.result.limitations),el('p','lr-foot','Evidence: '+(a.result.evidenceIds.join(', ')||'none')+' · '+(a.model||'Local model')))}else details.append(el('p','',a.reason));
  div.append(details);
 }
 if(r.sources?.length){const details=el('details','lr-detail');details.append(el('summary','','Evidence sources ('+r.sources.length+')'));for(const s of r.sources){const p=el('p','lr-source',s.id+' · '+s.label+' · '+(s.asOf??'—')+' ');const url=safeLink(s.url);if(url){const a=el('a','','Open source');a.href=url;a.target='_blank';a.rel='noopener noreferrer';p.append(a)}const data=el('pre','lr-source-data',JSON.stringify(s.data,null,2));details.append(p,data)}div.append(details)}
 return div;
}
function render(s){
 latest=s;if(!ticker.options.length)for(const symbol of s.tickers??[]){const o=el('option','',symbol);o.value=symbol;ticker.append(o)}
 const r=s.active??s.lastReport;setCards(r?.agents,r?.ticker);
 run.disabled=actionBusy||!!s.active;cancel.hidden=!s.active;cancel.disabled=actionBusy;auto.disabled=actionBusy;auto.textContent=s.autoEnabled?'Pause automatic research':'Resume automatic research';
 $('lr-state').textContent=message||(s.active?'Researching '+s.active.ticker+' · one specialist at a time':s.autoEnabled?'Auto: every 30 minutes during regular hours · waits for fresh scanner evidence':'Automatic research paused')+(s.storage!=='OK'?' · Report storage unavailable':'');
 $('lr-progress').value=(r?.agents??[]).filter(a=>terminal.has(a.status)).length;
 $('lr-progress-label').textContent=r?r.ticker+' · '+$('lr-progress').value+'/5 resolved · '+r.status:'Waiting for first report';
 $('lr-sec').textContent=s.secConfigured?'SEC public-data contact configured; filings and available as-reported facts only.':'SEC public filings optional. Set LION_SEC_USER_AGENT (name + email) before launch to enable. No contact is included in reports.';
 $('lr-sec').textContent+=' · Supplementary Yahoo research: '+(s.supplementConfigured?'local Python detected; coverage depends on provider':'Python not configured; see README');
 const key=JSON.stringify([s.active?.status,s.active?.ticker,s.active?.agents,s.active?.coverage,s.lastReport]);if(key===signature)return;signature=key;
 const open=new Map([...report.querySelectorAll('details')].map(d=>[d.querySelector('summary')?.textContent,d.open]));
 report.replaceChildren();if(s.active)report.append(findings(s.active,'Current round'));if(s.lastReport)report.append(findings(s.lastReport,'Last completed round'));if(!r)report.append(el('p','lr-foot','Reports appear here once specialists receive verified evidence.'));
 for(const d of report.querySelectorAll('details'))if(open.has(d.querySelector('summary')?.textContent))d.open=open.get(d.querySelector('summary')?.textContent);
}
async function refresh(){if(loading)return;loading=true;try{const r=await fetch('/api/research-intelligence',{cache:'no-store'});if(!r.ok)throw Error();render(await r.json())}catch{$('lr-state').textContent='Local research service unavailable';run.disabled=auto.disabled=true}finally{loading=false}}
async function command(body){actionBusy=true;message='';if(latest)render(latest);try{const response=await fetch('/api/research-intelligence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)message=data.reason||data.error||'Research request declined'}catch{message='Research request unavailable'}finally{actionBusy=false;await refresh();if(latest)render(latest);if(message)setTimeout(()=>{message='';void refresh()},7000)}}
run.onclick=()=>command({type:'run',ticker:ticker.value});auto.onclick=()=>{if(latest)command({type:'auto',enabled:!latest.autoEnabled})};cancel.onclick=()=>command({type:'cancel'});motion.addEventListener('change',()=>{if(latest)render(latest)});void refresh();setInterval(refresh,2500);
