// Local read-only summary; all overnight training is separate from execution.
const el=(tag,content='')=>{const n=document.createElement(tag);n.textContent=content;return n};
const panel=el('section');panel.id='overnight-research';
const heading=el('h2','Overnight training archive'), intro=el('p','SHADOW ONLY · Robinhood market data · 8 PM–7 AM ET · no real orders');
const state=el('p','Checking overnight archive…');state.setAttribute('role','status');
const scroll=el('div');scroll.className='leader-scroll';const table=el('table');scroll.append(table);
const detail=el('details');detail.append(el('summary','Latest overnight coverage'));const latest=el('p');detail.append(latest);
const download=el('button','Download Overnight Research ZIP');download.type='button';download.onclick=()=>{window.location.href='/api/overnight-research/export'};
const foot=el('p','30 fully covered nights per stock is a data-collection goal, not trading readiness. Missing candles and conflicting revisions are excluded. Quotes are observed prospectively; hypothetical marks are not fills or net profit.');
panel.append(heading,intro,state,scroll,detail,download,foot);
const anchor=document.getElementById('lion-research-intelligence')??document.getElementById('market-intelligence');if(anchor)anchor.after(panel);else document.querySelector('main')?.append(panel);
const nav=document.getElementById('workspace-nav');if(nav){const a=el('a','Overnight archive');a.href='#'+panel.id;nav.append(a)}
const time=t=>t?new Date(t).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET':'Never';
let busy=false;
async function refresh(){
 if(busy)return;busy=true;
 try{
  const r=await fetch('/api/overnight-research',{cache:'no-store'});if(!r.ok)throw Error();const s=await r.json();
  state.textContent=s.status.replaceAll('_',' ')+' · '+(s.lastError?s.lastError.replaceAll('_',' ')+' · ':'')+'Snapshot '+time(s.generatedAt);
  const header=el('tr');for(const x of ['Ticker','Complete nights','Verified candles','Missing / coverage','Quote samples','Median spread (bps)','Labeled examples'])header.append(el('th',x));
  const rows=[header];
  for(const t of s.symbols){const tr=el('tr');for(const x of [t.ticker,t.completeNights+'/'+s.goalCompleteNightsPerSymbol,t.verifiedBars+'/'+t.expectedBars,(t.expectedBars-t.verifiedBars)+' / '+(t.coveragePct===null?'—':t.coveragePct+'%'),t.quoteSamples,t.medianObservedSpreadBps??'—',t.examples])tr.append(el('td',String(x)));rows.push(tr)}table.replaceChildren(...rows);
  const n=s.nights[0];latest.textContent=n?'Night ending '+n.date+' · last successful read '+time(n.lastSuccessAt)+' · '+n.symbols.map(t=>t.ticker+' '+t.observed+'/'+t.expected+' ('+t.status.toLowerCase()+')').join(' · '):'No eligible verified nights.';
 }catch{state.textContent='Overnight archive unavailable';table.replaceChildren();latest.textContent='No fresh report available'}finally{busy=false}
}
void refresh();setInterval(refresh,30000);
