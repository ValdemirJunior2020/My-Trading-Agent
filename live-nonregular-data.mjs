import {normalizeNonRegularQuote} from './overnight-check.mjs';
import {payload} from './robinhood-data.mjs';
import {liveMarketSession,sessionIdentity} from './live-market-session.mjs';
const n=v=>typeof v==='string'&&v.trim()!==''||typeof v==='number'?Number(v):NaN;
export function nonRegularQuote(quotes,ticker,now=Date.now()){
 const s=liveMarketSession(now,true);
 if(!s.open||s.segment==='reg')throw Error('Non-regular session closed');
 const q=normalizeNonRegularQuote(quotes,ticker,now);
 if(Math.min(q.quoteTime,q.bidTime,q.askTime)<s.segmentStart)throw Error('Quote predates segment');
 return {source:'robinhood',delayed:false,sessionVerified:true,marketHours:s.marketHours,sessionIdentity:sessionIdentity(s),...q};
}
export function nonRegularSnapshot(quotes,history,ticker,now=Date.now()){
 const s=liveMarketSession(now,true),q=nonRegularQuote(quotes,ticker,now);
 const r=history?.results?.find(x=>x.symbol===ticker);
 if(r?.bounds!=='24_7_equity'||r.interval!=='5minute'||!Array.isArray(r.bars))throw Error('Unverified nonregular candle response');
 const bars=r.bars.filter(b=>{
  const t=Date.parse(b.begins_at),segment=liveMarketSession(t,true);
  return Number.isFinite(t)&&t+300000<=now&&segment.open&&b.session===segment.segment&&b.interpolated!==true;
 }).map(b=>({time:Date.parse(b.begins_at),open:n(b.open_price),high:n(b.high_price),low:n(b.low_price),close:n(b.close_price),volume:n(b.volume)})).sort((a,b)=>a.time-b.time).slice(-100);
 // Reject gaps/duplicate bars instead of manufacturing or filling missing data.
 // Retain only the most recent contiguous run, and require a current-session bar.
 let i=bars.length-1;while(i>0&&bars[i].time-bars[i-1].time===300000)i--;
 const run=bars.slice(Math.max(0,i));
 if(run.length<22||run.at(-1).time<s.segmentStart||now-run.at(-1).time-300000>390000||
    run.some(b=>!Object.values(b).every(Number.isFinite)||b.low<=0||b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close)||b.volume<0))throw Error('Incomplete nonregular candle history');
 return {...q,bars:run};
}
export async function readNonRegular({quoteCall,historyCall,tickers,clock=Date.now,quotesOnly=false}){
 const now=clock(),s=liveMarketSession(now,true),id=sessionIdentity(s);
 if(!id||s.segment==='reg')return {quotes:{},snapshots:{}};
 const symbols=[...new Set(tickers)],start=new Date(now-24*3600000).toISOString(),end=new Date(now).toISOString();
 const [q,h]=await Promise.allSettled([quoteCall({symbols}),quotesOnly?Promise.resolve(null):historyCall({symbols,start_time:start,end_time:end,interval:'5minute',bounds:'all_day_trading',adjustment_type:'none'})]);
 const t=clock();if(sessionIdentity(liveMarketSession(t,true))!==id)return {quotes:{},snapshots:{}};
 const quotes={},snapshots={};let qr,hr;
 try{qr=payload(q.value)}catch{}try{hr=payload(h.value)}catch{}
 // Like regular hours, exits need fresh quotes, not an entry candle signal.
 for(const ticker of symbols){try{quotes[ticker]=nonRegularQuote(qr,ticker,t)}catch{}try{snapshots[ticker]=nonRegularSnapshot(qr,hr,ticker,t)}catch{}}
 return {quotes,snapshots};
}
