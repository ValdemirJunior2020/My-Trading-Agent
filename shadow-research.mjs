import {FOCUS_SYMBOLS} from './original-focus.mjs';
import {regularSession} from './market-calendar.mjs';
import {benchmark,historyFrom,model,observe,validBar} from './shadow-model.mjs';
import {companies,loadSEC,readJSON,validContact} from './shadow-sec.mjs';

export const mode='SHADOW ONLY';
export function createResearch({agent,clock=Date.now,fetcher=fetch}={}){
  const configured=validContact(agent);
  let date,rows,histories,jobs,monitor='WAITING',lastScan=null,busy=false;
  function reset(){
    const today=regularSession(clock()).date;
    if(date===today&&rows)return;
    date=today;histories=new Map();jobs=[];lastScan=null;monitor='WAITING';
    rows=FOCUS_SYMBOLS.map(ticker=>{
      const status=!Object.hasOwn(companies,ticker)?'ETF_NA':configured?'WAITING':'SEC_CONTACT_REQUIRED';
      return {ticker,date,bars:{},feed:'WAITING_FOR_BARS',history:{status:'WAITING'},filings:{status},earnings:{status}};
    });
    for(const row of rows)for(const kind of ['history','filings','earnings']){
      if(row[kind].status==='WAITING')jobs.push({row,kind,due:0});
    }
  }
  reset();
  function scan(snapshot){
    reset();
    const now=clock();
    if(!regularSession(now).open){monitor='SESSION_CLOSED';return}
    if(snapshot?.status!=='RESEARCH'||!Array.isArray(snapshot.rows)){monitor='WAITING_FOR_MONITOR';return}
    monitor='OBSERVING';lastScan=now;
    for(const row of rows){
      const sample=snapshot.rows.find(x=>x?.ticker===row.ticker);
      try{observe(row,sample,now,histories.get(row.ticker))}catch{row.feed='INCOMPLETE_SESSION'}
    }
  }
  async function nextSource(){
    reset();
    if(busy)return;
    const job=jobs.filter(x=>x.due<=clock()).sort((a,b)=>a.due-b.due)[0];
    if(!job)return;
    busy=true;
    const {row,kind}=job,at=clock(),day=date;
    try{
      if(kind==='history'){
        const url='https://'+(job.retry?'query2':'query1')+'.finance.yahoo.com/v8/finance/chart/'+row.ticker+'?range=60d&interval=5m&includePrePost=false';
        const days=historyFrom(await readJSON(url,'LionShadowResearch/1.0',fetcher),row.ticker,day);
        if(day!==date)return;
        histories.set(row.ticker,days);
        if(row.asOf)observe(row,null,row.asOf,days,clock());
        row.history={status:days.length>=model.minFullSessions?'READY':'INSUFFICIENT_HISTORY',at,orb:benchmark(days)};
      }else{
        const data=await loadSEC(row.ticker,kind,agent,day,fetcher);
        const present=kind==='filings'?data.length:data.quarter||data.annual;
        row[kind]={status:present?'AVAILABLE':'NO_MATCHING_DATA',at,data};
      }
      job.retry=false;
      job.due=at+(kind==='filings'?900000:kind==='earnings'?14400000:row.history.status==='READY'?86400000:1800000);
    }catch{
      row[kind]={status:'UNAVAILABLE',at};
      job.retry=kind==='history'&&!job.retry;
      job.due=at+(job.retry?120000:900000);
    }finally{busy=false}
  }
  function report(){
    reset();
    const now=clock();
    return {mode,model,date,generatedAt:now,monitor,lastScan,
      sources:{candles:'Lion monitor, completed bars',history:'Yahoo Finance 60d / 5m; full prior days only',financials:'SEC EDGAR submissions and companyfacts'},
      symbols:rows.map(({bars,...row})=>({...row,barCount:Object.keys(bars).length,
        feed:row.feed==='OBSERVED'&&now-row.asOf>390000?'STALE':row.feed}))};
  }
  function checkpoint(){
    return {date,rows:rows.map(r=>({ticker:r.ticker,bars:Object.values(r.bars),lionSignalAt:r.lionSignalAt}))};
  }
  function restore(saved){
    if(saved?.date!==date||!Array.isArray(saved.rows))return;
    const now=clock();
    for(const state of rows){
      const sample=saved.rows.find(s=>s?.ticker===state.ticker);
      if(!Array.isArray(sample?.bars)||sample.bars.length>78)continue;
      // Reconstruct only validated market fields. Never load account or raw report objects.
      const bars=sample.bars.filter(b=>validBar(b)&&b.time+300000<=now&&regularSession(b.time).date===date&&regularSession(b.time).open);
      if(!bars.length)continue;
      if(bars.some(b=>b.time+300000===sample.lionSignalAt))state.lionSignalAt=sample.lionSignalAt;
      observe(state,{bars},Math.min(now,bars.at(-1).time+300000));
      state.restored=true;
    }
  }
  return {scan,nextSource,report,checkpoint,restore};
}
