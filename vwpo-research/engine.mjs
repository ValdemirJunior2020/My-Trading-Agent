import {randomUUID} from 'node:crypto';
import {session,nextSettlement} from './calendar.mjs';
import {SYMBOLS,fresh,validateBars} from './market-data.mjs';
import {analyze,indicators} from './strategies.mjs';
export const INITIAL=500, MODEL_SLIPPAGE=.0005, COST=.01;
const round=n=>Math.round(n*100)/100, qtyFloor=n=>Math.floor(n*1e6)/1e6;
function account(id){return {id,initial:INITIAL,cash:INITIAL,unsettled:[],positions:[],trades:[],marks:{},daily:[],high:INITIAL,drawdown:0,entries:{},equity:INITIAL,realized:0,lastAction:'Waiting for qualified data',lastSignal:null,entryBars:{}}}
export function newState(){return {version:1,paused:false,createdAt:new Date().toISOString(),lastTick:null,session:null,feed:{status:'WAITING',reason:'Awaiting first scan'},watchlist:[],charts:{},accounts:[account('carryover'),account('intraday')],events:[],research:{status:'WAITING',agents:[]},baseline:null}}
function event(s,now,kind,detail){s.events.push({time:new Date(now).toISOString(),kind,detail});if(s.events.length>2000)s.events.splice(0,s.events.length-2000)}
export function release(a,date){const due=a.unsettled.filter(x=>x.date!==null&&x.date<=date);a.cash=round(a.cash+due.reduce((n,x)=>n+x.amount,0));a.unsettled=a.unsettled.filter(x=>x.date===null||x.date>date)}
export function equity(a){return round(a.cash+a.unsettled.reduce((s,x)=>s+x.amount,0)+a.positions.reduce((s,p)=>s+p.qty*(a.marks[p.symbol]?.bid??p.entry)*(1-MODEL_SLIPPAGE)-COST,0))}
export function summary(a,now=Date.now()){
  const pos=a.positions.map(p=>{const m=a.marks[p.symbol],mark=m?.bid??null,net=mark===null?null:round(p.qty*mark*(1-MODEL_SLIPPAGE)-COST-p.cost);return {...p,mark,unrealized:net,markTime:m?.time??null,stale:!m||now-m.time>90000,holdingHours:(now-p.openedAt)/3600000}});
  const wins=a.trades.filter(t=>t.net>0),losses=a.trades.filter(t=>t.net<0),grossWin=wins.reduce((s,t)=>s+t.net,0),grossLoss=-losses.reduce((s,t)=>s+t.net,0);
  return {id:a.id,initial:a.initial,cash:a.cash,unsettled:round(a.unsettled.reduce((s,x)=>s+x.amount,0)),equity:equity(a),net:round(equity(a)-a.initial),realized:round(a.realized),unrealized:pos.some(p=>p.unrealized===null)?null:round(pos.reduce((s,p)=>s+p.unrealized,0)),invested:round(pos.reduce((s,p)=>s+p.cost,0)),locked:round(pos.filter(p=>p.unrealized!==null&&p.unrealized<0).reduce((s,p)=>s+p.cost,0)),positions:pos,trades:a.trades.length,wins:wins.length,winRate:a.trades.length?wins.length/a.trades.length:null,averageWin:wins.length?round(grossWin/wins.length):null,averageLoss:losses.length?round(-grossLoss/losses.length):null,profitFactor:grossLoss?grossWin/grossLoss:null,drawdown:a.drawdown,averageHoldingHours:a.trades.length?a.trades.reduce((s,x)=>s+(x.closedAt-x.openedAt)/3600000,0)/a.trades.length:null,lastAction:a.lastAction,history:a.daily,tradeHistory:a.trades.slice(-100)};
}
function mark(a,row){if(!a.marks[row.symbol]||row.time>a.marks[row.symbol].time)a.marks[row.symbol]={bid:row.bid,time:row.time}}
function buy(a,c,row,now,ss,config){
 a.entryBars??={};const signalBar=c.metrics.last.time;if(a.positions.length||a.entries[ss.date]>=config.maxDailyEntries||a.cash<=1||a.entryBars[row.symbol]>=signalBar)return false;
 const price=row.ask*(1+MODEL_SLIPPAGE),max=Math.min(config.maxPosition,a.cash),qty=qtyFloor((max-COST)/price);
 if(!(qty>0)||qty*price<1)return false;
 const cost=Math.ceil((qty*price+COST)*100-1e-8)/100;
 if(cost>a.cash||cost>config.maxPosition)return false;
 a.cash=round(a.cash-cost);a.positions.push({id:randomUUID(),symbol:row.symbol,qty,entry:price,cost,openedAt:now,openedDate:ss.date,strategy:c.strategy,stop:Math.max(.01,price-c.metrics.atr*1.5),targetNet:config.targetNet,quoteKind:row.quoteKind,bestNet:null,lastObserved:row.time});
 a.entries[ss.date]=(a.entries[ss.date]||0)+1;a.entryBars[row.symbol]=signalBar;a.lastAction='Simulated BUY '+row.symbol+' · '+c.strategy;a.lastSignal=c.strategy;return true;
}
function checkExit(a,p,row,now,ss,config){
 if(!row||!fresh(row,now)||row.time<=p.lastObserved)return null;
 p.lastObserved=row.time;
 const proceeds=Math.floor((p.qty*row.bid*(1-MODEL_SLIPPAGE)-COST)*100+1e-8)/100,net=round(proceeds-p.cost);
 p.bestNet=Math.max(p.bestNet??-Infinity,net);
 let reason=null;
 if(config.trailing){
    if(net>=p.targetNet&&p.bestNet>=p.targetNet&&net<=Math.max(p.targetNet,p.bestNet*.7))reason='Trailing profit';
 }else if(net>=p.targetNet)reason='Net profit target';
 if(a.id==='intraday'&&!reason){if(ss.date!==p.openedDate)reason='Unresolved close from prior session';else if(ss.minute>=ss.closeMinute-5)reason='Intraday session close';else if(row.bid<=p.stop)reason='Intraday ATR stop'}
 if(!reason)return null;
 const settlement=nextSettlement(ss.date);
 const trade={id:p.id,symbol:p.symbol,qty:p.qty,entry:p.entry,exit:row.bid*(1-MODEL_SLIPPAGE),cost:p.cost,proceeds,net,strategy:p.strategy,openedAt:p.openedAt,closedAt:now,reason,settlement,fillType:'LOCAL_SIMULATION',quoteKind:row.quoteKind};
 a.trades.push(trade);a.realized=round(a.realized+net);a.unsettled.push({date:settlement,amount:proceeds});a.positions=a.positions.filter(x=>x.id!==p.id);a.lastAction='Simulated SELL '+p.symbol+' · '+reason;return trade;
}
export function config(env=process.env){
 const x=Number(env.VWPO_MAX_POSITION??125),n=Number(env.VWPO_TARGET_NET??1);
 return {maxPosition:Number.isFinite(x)?Math.max(1,Math.min(INITIAL,x)):125,targetNet:Number.isFinite(n)?Math.max(.01,Math.min(50,n)):1,maxDailyEntries:2,trailing:env.VWPO_TRAILING==='1',enabledStrategies:null}
}
function daily(a,date){const row={date,equity:a.equity,realized:a.realized};if(a.daily.at(-1)?.date===date)a.daily[a.daily.length-1]=row;else a.daily.push(row)}
export function step(state,feed,now=Date.now(),cfg=config()){
 const s=structuredClone(state),ss=session(now);s.session=ss;s.lastTick=new Date(now).toISOString();
 s.feed={source:feed.source,kind:feed.kind,status:feed.status,reason:feed.reason,rows:feed.rows?.length??0};
 const rows=(feed.rows||[]).filter(r=>SYMBOLS.includes(r.symbol)&&fresh(r,now)&&ss.open);
 for(const r of rows){const old=s.charts[r.symbol]?.bars??[];r.bars=validateBars([...old,...r.bars],now);s.charts[r.symbol]={symbol:r.symbol,price:r.price,time:r.time,quoteKind:r.quoteKind,bars:r.bars}}
 const bench=rows.find(r=>r.symbol==='VOO')||rows.find(r=>r.symbol==='SPY'),bm=bench?indicators(bench,now):null;
 const trend=bm?(bm.e9>=bm.e21?'UP':'DOWN'):null;
 const candidates=rows.map(r=>analyze(r,now,trend)).map(c=>{
   if(Array.isArray(cfg.enabledStrategies)&&!cfg.enabledStrategies.includes(c.strategy)){const next=c.strategies.filter(x=>x.qualified&&cfg.enabledStrategies.includes(x.name)).sort((a,b)=>b.score-a.score)[0];return {...c,qualified:c.qualified&&!!next,strategy:next?.name??null,score:next?.score??0,reason:next?.reason??'Strategy disabled'}}return c
 }).sort((a,b)=>Number(b.qualified)-Number(a.qualified)||b.score-a.score);
 s.watchlist=SYMBOLS.map(symbol=>{const c=candidates.find(x=>x.symbol===symbol);const r=rows.find(x=>x.symbol===symbol);return c?{...c,price:r.price,time:r.time}:{symbol,qualified:false,score:0,reason:'No fresh eligible quote',price:null,time:null}}).sort((a,b)=>Number(b.qualified)-Number(a.qualified)||b.score-a.score);
 for(const a of s.accounts){
  release(a,ss.date);for(const r of rows)mark(a,r);
  if(ss.open&&!s.paused&&feed.status==='CONNECTED'){
   let sold=false;
   for(const p of [...a.positions]){const t=checkExit(a,p,rows.find(r=>r.symbol===p.symbol),now,ss,cfg);if(t){sold=true;event(s,now,'SELL',a.id+' '+t.symbol+' '+t.net.toFixed(2)+' USD simulated')}}
   if(!sold&&!a.positions.length&&ss.minute<ss.closeMinute-20){const c=candidates.find(x=>x.qualified);if(c&&buy(a,c,rows.find(r=>r.symbol===c.symbol),now,ss,cfg))event(s,now,'BUY',a.id+' '+c.symbol+' · '+c.strategy)}
  }
  if(a.positions.length&&a.id==='intraday'&&!ss.open)a.lastAction='Unclosed intraday position: waiting for next verified session/quote; no invented fill';
  a.equity=equity(a);a.high=Math.max(a.high,a.equity);a.drawdown=Math.max(a.drawdown,(a.high-a.equity)/a.high);
  if(ss.tradingDay)daily(a,ss.date);
 }
 s.research={status:feed.status==='CONNECTED'?'OBSERVED':'WAITING',agents:[
  {name:'Market intelligence',status:trend??'UNAVAILABLE',detail:bm?'Benchmark EMA trend from completed bars':'Awaiting benchmark'},
  {name:'Technical analyst',status:candidates.length?'COMPLETE':'WAITING',detail:candidates.find(x=>x.qualified)?.strategy??'No qualified setup'},
  {name:'Entry investigator',status:candidates.some(x=>x.qualified)?'QUALIFIED':'NO TRADE',detail:candidates[0]?.reason??'Data unavailable'},
  {name:'Risk guardian',status:s.paused?'PAUSED':ss.open?'GUARDED':'CLOSED',detail:'Freshness, long-only allowlist, cash and exposure gates'},
  {name:'Fundamental & news',status:'NOT WIRED',detail:'No verified news/fundamental feed configured; no claims fabricated'}
 ]};
 return s;
}
export function publicState(s,now=Date.now()){return {...s,accounts:s.accounts.map(a=>summary(a,now)),settings:config(),mode:'LOCAL PAPER SIMULATION · NO BROKER ORDERS'}}
