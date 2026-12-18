// Broker P/L values are accepted only from the observed get_realized_pnl
// contract, a matching account, USD, a complete window and internally
// consistent trade counts and gains. Missing data is never interpreted as zero.
export const LIVE_INITIAL_BASE=1000;
export const LIVE_START_DATE='2026-12-18';
const dec=v=>typeof v==='string'&&/^-?\d{1,12}(?:\.\d{1,12})?$/.test(v)&&Number.isFinite(Number(v))?Number(v):null;
const etDate=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
const dayValue=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(v))return null;
 const t=Date.parse(v);return Number.isFinite(t)?t:null;
};
export function normalizeLiveRealized(result,accountNumber,{startDate=LIVE_START_DATE,now=Date.now()}={}){
 const d=result?.structuredContent?.data;
 if(result?.isError||!d||d.account_number!==accountNumber||d.display_currency?.toUpperCase?.()!=='USD'||!Array.isArray(d.data_points)||!d.data_points.length)return null;
 const reported=dec(d.total_returns);
 if(reported===null)return null;
 const rows=[];
 for(const p of d.data_points){
  const start=dayValue(p?.start_time),end=dayValue(p?.end_time),count=p?.number_of_trades;
  if(start===null||end===null||end<start||end-start>172800000||!Number.isSafeInteger(count)||count<0)return null;
  const gain=p.realized_gain===null&&count===0?0:dec(p.realized_gain);
  if(gain===null)return null;
  rows.push({start,end,count,gain});
 }
 rows.sort((a,b)=>a.start-b.start);
 if(rows.some((p,i)=>i&&(p.start<=rows[i-1].start||p.start-rows[i-1].end>86400000||p.start<rows[i-1].end-1000)))return null;
 const firstDate=etDate(rows[0].start),lastDate=etDate(rows.at(-1).end),today=etDate(now);
 if(firstDate>startDate||lastDate<today)return null;
 if(Math.abs(rows.reduce((n,p)=>n+p.gain,0)-reported)>.011)return null;
 // Reject any earlier activity rather than treating deposits or unrelated
 // historical gains as Lion profits. Daily points overlapping the baseline
 // may be included only when they contain no gain or trades.
 if(rows.some(p=>etDate(p.start)<startDate&&(p.count!==0||p.gain!==0)))return null;
 const scoped=rows.filter(p=>etDate(p.start)>=startDate);
 const latest=scoped.filter(p=>etDate(p.start)===today);
 const week=new Date(today+'T12:00:00Z');week.setUTCDate(week.getUTCDate()-(week.getUTCDay()+6)%7);const weekDate=week.toISOString().slice(0,10);
 return {currency:'USD',startDate,coveredFrom:firstDate,coveredThrough:lastDate,realized:Math.round(scoped.reduce((n,p)=>n+p.gain,0)*100)/100,tradeCount:scoped.reduce((n,p)=>n+p.count,0),dailyRealized:Math.round(latest.reduce((n,p)=>n+p.gain,0)*100)/100,weeklyRealized:Math.round(scoped.filter(p=>etDate(p.start)>=weekDate).reduce((n,p)=>n+p.gain,0)*100)/100,checkedAt:new Date(now).toISOString()};
}
