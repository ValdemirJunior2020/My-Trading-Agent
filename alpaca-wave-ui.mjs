const $=id=>document.getElementById(id);
const names={NVDA:'NVIDIA',MSFT:'Microsoft',AAPL:'Apple',GOOGL:'Alphabet',META:'Meta',AMZN:'Amazon',TSLA:'Tesla',AMD:'AMD',VOO:'Vanguard S&P 500'};
let model={},selected='NVDA',busy=false,commandBusy=false;
const money=v=>typeof v==='number'&&Number.isFinite(v)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v):'—';
const set=(id,v)=>$(id).textContent=v;
function rows(id,data){const el=$(id);el.replaceChildren();for(const [label,value] of data){const d=document.createElement('div'),s=document.createElement('span'),b=document.createElement('b');s.textContent=label;b.textContent=value??'—';d.append(s,b);el.append(d);}}
function table(id,data,n){const el=$(id);el.replaceChildren();for(const row of data.length?data:[['No records',...Array(n-1).fill('—')]]){const tr=document.createElement('tr');for(const item of row){const td=document.createElement('td');td.textContent=item??'—';tr.append(td);}el.append(tr);}}
function chart(bars){
 const canvas=$('chart'),ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height;ctx.clearRect(0,0,W,H);ctx.fillStyle='#0b1218';ctx.fillRect(0,0,W,H);ctx.font='13px Segoe UI';
 const b=bars?.slice(-78)||[];if(!b.length){ctx.fillStyle='#9aafb8';ctx.textAlign='center';ctx.fillText('Waiting for verified Alpaca data',W/2,H/2);return;}
 const lo=Math.min(...b.flatMap(x=>[x.l,x.lower2])),hi=Math.max(...b.flatMap(x=>[x.h,x.upper2])),span=Math.max(hi-lo,.01),left=12,right=77,top=16,bottom=32,width=W-left-right,height=H-top-bottom,x=i=>left+(i+.5)*width/b.length,y=v=>top+(hi-v)*height/span;
 ctx.textAlign='right';for(let i=0;i<=5;i++){const yy=top+i*height/5;ctx.strokeStyle='#24313a';ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(W-right,yy);ctx.stroke();ctx.fillStyle='#a4b6bc';ctx.fillText((hi-i*span/5).toFixed(2),W-5,yy+4);}
 for(const [key,color] of [['upper2','#435773'],['lower2','#435773'],['upper','#79adff'],['lower','#79adff'],['vwap','#16f4a2']]){ctx.strokeStyle=color;ctx.lineWidth=key==='vwap'?2.2:1.2;ctx.beginPath();b.forEach((v,i)=>i?ctx.lineTo(x(i),y(v[key])):ctx.moveTo(x(i),y(v[key])));ctx.stroke();}
 b.forEach((v,i)=>{ctx.strokeStyle=ctx.fillStyle=v.c>=v.o?'#17da96':'#fa6775';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x(i),y(v.h));ctx.lineTo(x(i),y(v.l));ctx.stroke();const w=Math.max(2,width/b.length*.55);ctx.fillRect(x(i)-w/2,Math.min(y(v.c),y(v.o)),w,Math.max(1,Math.abs(y(v.c)-y(v.o))));});
 ctx.textAlign='center';ctx.fillStyle='#a4b6bc';for(let i=0;i<b.length;i+=Math.max(1,Math.floor(b.length/5)))ctx.fillText(new Date(b[i].time).toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit'}),x(i),H-10);
}
function render(){const m=model,lookup=new Map((m.symbols||[]).map(x=>[x.symbol,x]));
 set('status',m.status||'LOCAL SERVER UNAVAILABLE');set('equity',money(m.account?.equity));set('cash',money(m.account?.cash));set('net',money(m.account?.net));$('net').classList.toggle('negative',(m.account?.net||0)<0);set('count',m.account?String(m.positions?.length||0):'—');
 $('start').disabled=commandBusy||!m.configured||!m.account||m.enabled||m.pending;$('pause').disabled=commandBusy||!m.enabled;
 const list=$('watch');list.replaceChildren();for(const symbol of Object.keys(names)){const button=document.createElement('button'),b=document.createElement('b'),s=document.createElement('span');button.classList.toggle('selected',symbol===selected);b.textContent=symbol;const label=document.createElement('small');label.textContent=names[symbol];b.append(document.createElement('br'),label);s.textContent=lookup.get(symbol)?.signal||'Waiting';button.append(b,s);button.onclick=()=>{selected=symbol;render();};list.append(button);}
 const w=lookup.get(selected);set('symbol',selected);set('signal',w?.signal||'Waiting for market data');chart(w?.bars);
 rows('levels',[['VWAP',money(w?.bars?.at(-1)?.vwap)],['Initial balance high',money(w?.initialHigh)],['Initial balance low',money(w?.initialLow)]]);
 rows('engine',[['Broker','Alpaca paper'],['Strategy',m.enabled?'RUNNING':'PAUSED'],['Market',m.marketOpen?'OPEN':'CLOSED / UNKNOWN'],['Order reconciliation',m.pending?'PENDING':'Clear'],['Max position',money(m.positionLimit)],['Planned risk per entry','$5.00']]);
 table('positions',(m.positions||[]).map(x=>[x.symbol,x.qty,money(x.entry),money(x.mark),money(x.pnl)]),5);table('orders',(m.orders||[]).map(x=>[x.symbol,x.side,x.qty,x.status]),4);
 const e=$('events');e.replaceChildren();for(const x of m.events||[]){const p=document.createElement('p'),t=document.createElement('time');t.textContent=new Date(x.time).toLocaleString();p.append(t,document.createTextNode(x.type+' · '+x.detail));e.append(p);}if(!e.children.length)e.textContent='No paper strategy activity.';
}
async function refresh(){if(busy||commandBusy)return;busy=true;try{const r=await fetch('/api/alpaca-wave',{cache:'no-store',signal:AbortSignal.timeout(6000)});if(!r.ok)throw Error();model=await r.json();render();}catch{model={status:'LOCAL SERVER UNAVAILABLE'};render();}finally{busy=false;}}
async function command(action){if(commandBusy)return;commandBusy=true;render();try{const r=await fetch('/api/alpaca-wave',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action}),signal:AbortSignal.timeout(6000)});const x=await r.json();if(!r.ok)throw Error(x.error||'Command failed');model=x;render();}catch(e){set('status',e.message);}finally{commandBusy=false;render();refresh();}}
$('start').onclick=()=>command('start');$('pause').onclick=()=>command('pause');refresh();setInterval(refresh,5000);
