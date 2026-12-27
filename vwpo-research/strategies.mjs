import {session} from './calendar.mjs';
import {FIVE,validateBars,fresh} from './market-data.mjs';
export const STRATEGIES=['Price discovery','VWAP bounce','Return to value','Value-area rejection','Opening range breakout','Momentum pullback','Mean reversion'];
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
export function ema(xs,n){if(xs.length<n)return null;let v=avg(xs.slice(0,n));for(const x of xs.slice(n))v+=(x-v)*2/(n+1);return v}
export function indicators(row,now){
 const bars=validateBars(row.bars,now),today=bars.filter(b=>session(b.time).date===session(now).date);
 if(today.length<3||session(today[0].time).minute!==570||today.some((x,i)=>i&&x.time-today[i-1].time!==FIVE)||now-today.at(-1).time-FIVE>390000||bars.length<26)return null;
 const all=bars.map(b=>b.close),last=today.at(-1),prev=today.at(-2),vol=today.reduce((a,b)=>a+b.volume,0);
 if(!vol)return null;
 const tp=b=>(b.high+b.low+b.close)/3,vwap=today.reduce((a,b)=>a+tp(b)*b.volume,0)/vol;
 const sigma=Math.sqrt(today.reduce((a,b)=>a+(tp(b)-vwap)**2*b.volume,0)/vol);
 const e9=ema(all,9),e21=ema(all,21),e12=ema(all,12),e26=ema(all,26);
 const changes=all.slice(-15).slice(1).map((x,i)=>x-all.slice(-15)[i]);
 const gain=avg(changes.map(x=>Math.max(x,0))),loss=avg(changes.map(x=>Math.max(-x,0))),rsi=loss===0?(gain===0?50:100):100-100/(1+gain/loss);
 const atr=avg(bars.slice(-14).map((b,i)=>{const p=bars[bars.length-15+i].close;return Math.max(b.high-b.low,Math.abs(b.high-p),Math.abs(b.low-p))}));
 const prior=bars.slice(-21,-1),priorVolume=avg(prior.map(b=>b.volume)),relVolume=priorVolume>0?last.volume/priorVolume:0;
 const or=today.slice(0,6),ib=today.slice(0,12),resistance=Math.max(...prior.map(x=>x.high)),support=Math.min(...prior.map(x=>x.low));
 return {vwap,sigma,e9,e21,macd:e12-e26,rsi,atr,relVolume,support,resistance,openingHigh:or.length===6?Math.max(...or.map(x=>x.high)):null,openingLow:or.length===6?Math.min(...or.map(x=>x.low)):null,initialHigh:ib.length===12?Math.max(...ib.map(x=>x.high)):null,initialLow:ib.length===12?Math.min(...ib.map(x=>x.low)):null,last,prev,bars:today.length,spread:row.spread};
}
export function analyze(row,now,marketTrend=null){
 const m=indicators(row,now),notReady=!m||!fresh(row,now);
 if(notReady)return {symbol:row.symbol,qualified:false,score:0,reason:'Waiting for fresh quote and continuous opening-to-current completed bars',metrics:m,strategies:[]};
 const {last:l,prev:p,vwap:v,sigma:s,e9,e21,atr,relVolume,openingHigh,resistance,rsi}=m,up=e9>e21,green=l.close>l.open,above=l.close>v;
 const candidates=[
 ['Price discovery',up&&above&&l.close>resistance&&relVolume>=1.45,84,'Break of recent resistance with elevated relative bar volume'],
 ['VWAP bounce',up&&p.close>=v-atr*.35&&l.low<=v+atr*.25&&above&&green,78,'VWAP retest with upward recovery'],
 ['Return to value',p.close<v&&above&&green&&relVolume>=1,68,'Recovery from below session VWAP'],
 ['Value-area rejection',false,0,'Unavailable: requires trade-level volume profile; OHLCV is not enough'],
 ['Opening range breakout',m.bars>6&&openingHigh!==null&&p.close<=openingHigh&&l.close>openingHigh&&above&&relVolume>=1.2,82,'Completed close above opening range'],
 ['Momentum pullback',up&&above&&p.close<e9&&l.close>e9&&green,74,'Trend resumption above short EMA'],
 ['Mean reversion',s>0&&p.close<v-s&&l.close>p.close&&green&&rsi<55,63,'Recovery from lower VWAP deviation band']
 ].map(([name,qualifies,score,reason])=>({name,qualified:Boolean(qualifies),score:qualifies?score:0,reason}));
 const top=candidates.filter(x=>x.qualified).sort((a,b)=>b.score-a.score)[0];
 const blocks=[];if(rsi>76)blocks.push('RSI overextended');if(!(atr>0))blocks.push('ATR unavailable');if(m.relVolume<.45)blocks.push('Low relative bar volume');if(marketTrend==='DOWN')blocks.push('Benchmark trend down');if(marketTrend===null)blocks.push('Benchmark context unavailable');if(row.price<l.close*.99||row.price>l.close*1.01)blocks.push('Quote diverges from completed candle');
 const score=top?Math.min(100,top.score+Math.min(8,Math.round(relVolume*2))):0;
 return {symbol:row.symbol,qualified:Boolean(top)&&!blocks.length,score,reason:blocks.length?blocks.join(' · '):top?.reason||'No setup confirmed',strategy:top?.name||null,strategies:candidates,metrics:m};
}
