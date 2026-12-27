import { randomUUID } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';

export const SYMBOLS = Object.freeze(['NVDA','MSFT','AAPL','GOOGL','META','AMZN','TSLA','AMD','VOO']);
export const PAPER = 'https://paper-api.alpaca.markets';
export const DATA = 'https://data.alpaca.markets';
const terminal = new Set(['filled','canceled','expired','rejected']);
const number = x => x !== null && x !== '' && x !== undefined && Number.isFinite(Number(x)) ? Number(x) : null;
const et = t => new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(t).reduce((a,x)=>(a[x.type]=x.value,a),{});
export function sessionStamp(t){ const p=et(t);return {day:p.year+'-'+p.month+'-'+p.day,minute:Number(p.hour)*60+Number(p.minute)}; }
// Bar VWAP is the feed's own volume-weighted price. OHLC4 fallback is not used.
export function wave(raw, now) {
 const session=sessionStamp(now), bars=[];
 for(const x of raw||[]){
  const t=Date.parse(x.t), p=Number.isFinite(t)?sessionStamp(t):null;
  if(!p||p.day!==session.day||p.minute<570||p.minute>=960||t+300000>now)continue;
  if(![x.o,x.h,x.l,x.c,x.v,x.vw].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>0)||x.l>Math.min(x.o,x.c)||x.h<Math.max(x.o,x.c)||x.vw<x.l||x.vw>x.h)continue;
  bars.push({...x,time:t});
 }
 bars.sort((a,b)=>a.time-b.time);
 if(new Set(bars.map(b=>b.time)).size!==bars.length)return {bars:[],signal:'DATA INVALID'};
 let weighted=0,vol=0,squared=0;
 const points=bars.map(b=>{vol+=b.v;weighted+=b.vw*b.v;squared+=b.vw*b.vw*b.v;const vwap=weighted/vol,sd=Math.sqrt(Math.max(0,squared/vol-vwap*vwap));return {...b,vwap,upper:vwap+sd,lower:vwap-sd,upper2:vwap+2*sd,lower2:vwap-2*sd};});
 const z=points.at(-1), y=points.at(-2), prev=points.at(-3);
 if(!z||!y||!prev||points.length<12||now-z.time>660000||sessionStamp(points[0].time).minute!==570||points.some((b,i)=>i&&b.time-points[i-1].time!==300000))return {bars:points,signal:'WAITING FOR COMPLETE SESSION'};
 const ib=points.slice(0,12), high=Math.max(...ib.map(b=>b.h)),low=Math.min(...ib.map(b=>b.l));
 let signal='WATCHING';
 if(z.vwap>y.vwap&&prev.c>prev.upper&&y.c>y.upper&&z.l<=Math.max(z.upper,high)&&z.c>z.upper&&z.c>high&&z.c>z.o)signal='DISCOVERY RETEST';
 else if(z.vwap>y.vwap&&y.c>y.vwap&&z.l<=z.vwap&&z.c>z.vwap&&z.c>z.o)signal='VWAP BOUNCE';
 else if(y.c<y.lower&&z.c>z.lower&&z.c<z.vwap&&z.c>z.o)signal='RETURN TO VALUE';
 // A volume-profile fade is intentionally not inferred from OHLCV bars.
 return {bars:points,signal,initialHigh:high,initialLow:low,last:z};
}
export function createAlpacaWave({env=process.env,fetcher=fetch, journal,now=Date.now}={}) {
 const key=env.LION_ALPACA_PAPER_KEY||'', secret=env.LION_ALPACA_PAPER_SECRET||'';
 const configured=key.startsWith('PK')&&!!secret;
 const limit=Number(env.LION_ALPACA_MAX_POSITION||600);
 const validLimit=Number.isFinite(limit)&&limit>0&&limit<=1000;
 let state={enabled:false,pending:null,owned:null,lastBar:null,events:[],baseline:null},view={status:configured?'READY TO CONNECT':'PAPER CREDENTIALS REQUIRED',configured,enabled:false,feed:'IEX',symbols:[],account:null,positions:[],orders:[],events:[]},busy=false,loaded=false;
 const save=async()=>{if(!journal)throw Error('Journal required');await writeFile(new URL(journal.href+'.tmp'),JSON.stringify(state,null,2),{mode:0o600});await rename(new URL(journal.href+'.tmp'),journal);};
 async function init(){if(loaded)return;try{const v=JSON.parse(await readFile(journal,'utf8'));if(!v||!Array.isArray(v.events)||typeof v.enabled!=='boolean')throw Error();state={...state,...v,enabled:false};}catch(e){if(e.code!=='ENOENT')throw Error('Paper journal unavailable');}loaded=true;}
 async function request(base,path,method='GET',body){
  if(!configured||![PAPER,DATA].includes(base)||!path.startsWith('/v2/')||base===DATA&&method!=='GET')throw Error('Paper-only route blocked');
  const r=await fetcher(base+path,{method,redirect:'error',signal:AbortSignal.timeout(12000),headers:{'APCA-API-KEY-ID':key,'APCA-API-SECRET-KEY':secret,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  if(!r.ok)throw Error('Alpaca request failed (HTTP '+r.status+')'); return r.json();
 }
 const event=(type,detail)=>{state.events.push({time:new Date(now()).toISOString(),type,detail});state.events=state.events.slice(-200);};
 const reduced=o=>({id:o.client_order_id,symbol:o.symbol,side:o.side,status:o.status,qty:o.qty,filledQty:o.filled_qty,fillPrice:o.filled_avg_price});
 async function tick(){
  if(busy)return get();busy=true;
  try{
   await init();
   if(!configured||!validLimit){view.status= !configured?'PAPER CREDENTIALS REQUIRED':'INVALID PAPER POSITION LIMIT';return get();}
   const [a,c,p,orders]=await Promise.all([request(PAPER,'/v2/account'),request(PAPER,'/v2/clock'),request(PAPER,'/v2/positions'),request(PAPER,'/v2/orders?status=open&limit=500')]);
   if(a.status!=='ACTIVE'||a.trading_blocked!==false||!Array.isArray(p)||!Array.isArray(orders)||typeof c.is_open!=='boolean'||number(a.equity)===null||number(a.cash)===null)throw Error('Paper account not verified');
   if(state.baseline===null){state.baseline=number(a.equity);await save();}
   view={...view,status:c.is_open?'MARKET OPEN':'MARKET CLOSED',account:{equity:number(a.equity),cash:number(a.cash),net:number(a.equity)-state.baseline,lastEquity:number(a.last_equity)},positions:p.map(x=>({symbol:x.symbol,qty:x.qty,entry:number(x.avg_entry_price),mark:number(x.current_price),pnl:number(x.unrealized_pl),value:number(x.market_value)})),orders:orders.map(reduced),marketOpen:c.is_open};
   if(state.pending){
    const beforeReconcile=structuredClone(state);
    try{
     const o=await request(PAPER,'/v2/orders:by_client_order_id?client_order_id='+encodeURIComponent(state.pending.id));
     if(o.client_order_id!==state.pending.id||o.symbol!==state.pending.symbol||o.side!==state.pending.side)throw Error();
     if(!terminal.has(o.status)){view.status='PAPER ORDER '+o.status;return get();}
     const filled=number(o.filled_qty);
     if(filled===null||filled<0)throw Error();
     if(state.pending.side==='buy'&&filled>0)state.owned={symbol:o.symbol,qty:filled,entry:number(o.filled_avg_price),stop:state.pending.stop,target:state.pending.target};
     if(state.pending.side==='sell'&&filled>0&&state.owned){state.owned.qty-=filled;if(state.owned.qty<=0)state.owned=null;}
     event('ORDER '+o.status.toUpperCase(),o.symbol+' '+o.side+' · '+filled+' filled');state.pending=null;await save();
     return get(); // Obtain fresh broker positions on next cycle.
    }catch{state=beforeReconcile;state.enabled=false;view.status='ORDER RECONCILIATION REQUIRED · NO NEW ORDERS';return get();}
   }
   if(!c.is_open)return get();
   const t=now(), start=new Date(t-18*3600000).toISOString();
   const query=new URLSearchParams({symbols:SYMBOLS.join(','),timeframe:'5Min',start,end:new Date(t).toISOString(),feed:'iex',limit:'10000',adjustment:'raw'});
   const result=await request(DATA,'/v2/stocks/bars?'+query);
   if(result.next_page_token||!result.bars||typeof result.bars!=='object')throw Error('Incomplete market response');
   const scans=SYMBOLS.map(symbol=>({symbol,...wave(result.bars[symbol],t)}));view.symbols=scans;
   if(!state.enabled)return get();
   if(orders.length){view.status='OPEN PAPER ORDER · WAITING';return get();}
   if(p.some(x=>x.side!=='long'||x.symbol!==state.owned?.symbol)||p.length!==Number(!!state.owned)||state.owned&&Number(p[0]?.qty)!==state.owned.qty){view.status='ACCOUNT POSITION MISMATCH · PAUSED';state.enabled=false;return get();}
   const submit=async(side,symbol,qty,z,stop,target)=>{
    const id='lion-wave-'+randomUUID();state.pending={id,symbol,side,stop,target};state.lastBar=z.time;event('ORDER INTENT',symbol+' '+side+' '+qty);await save();
    try{const o=await request(PAPER,'/v2/orders','POST',{symbol,qty:String(qty),side,type:'limit',limit_price:(side==='buy'?Math.ceil(z.c*100)/100:Math.floor(z.c*100)/100).toFixed(2),time_in_force:'day',extended_hours:false,client_order_id:id});if(o.client_order_id!==id||o.symbol!==symbol||o.side!==side)throw Error();view.status='PAPER ORDER ACKNOWLEDGED · AWAITING FILL';}
    catch{view.status='ORDER ACK UNKNOWN · RECONCILIATION REQUIRED';}
   };
   if(state.owned){
    const w=scans.find(x=>x.symbol===state.owned.symbol),z=w?.last;
    if(z&&z.time!==state.lastBar&&(z.c<=state.owned.stop||z.c>=state.owned.target)){await submit('sell',w.symbol,state.owned.qty,z,null,null);}
   }else{
    const w=scans.find(x=>['DISCOVERY RETEST','VWAP BOUNCE','RETURN TO VALUE'].includes(x.signal)&&x.last.time!==state.lastBar);
    if(w){const z=w.last,stop=Math.min(z.l,z.vwap),target=z.c+2*(z.c-stop),qty=Math.floor(Math.min(limit,number(a.cash))/(Math.ceil(z.c*100)/100));if(qty>0&&stop<z.c&&qty*(z.c-stop)<=5&&sessionStamp(t).minute<930)await submit('buy',w.symbol,qty,z,stop,target);}
   }
   return get();
  }catch{state.enabled=false;view.status='ALPACA DATA UNAVAILABLE · NO NEW ORDERS';view.marketOpen=false;view.account=null;view.symbols=[];view.positions=[];view.orders=[];return get();}
  finally{busy=false;}
 }
 function get(){return {...view,enabled:state.enabled,pending:!!state.pending,events:state.events.slice().reverse(),positionLimit:validLimit?limit:null};}
 async function command(action){if(busy)throw Error('Cycle in progress; try again');busy=true;try{await init();if(action==='start'){if(!configured||!validLimit||state.pending||!view.account)throw Error('Paper connection or reconciliation required');state.enabled=true;}else if(action==='pause')state.enabled=false;else throw Error('Unknown action');event(action.toUpperCase(),'Alpaca paper only');await save();return get();}catch(e){state.enabled=false;throw e;}finally{busy=false;}}
 return {get,tick,command};
}
