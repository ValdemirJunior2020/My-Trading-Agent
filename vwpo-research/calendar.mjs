// US regular-session research calendar. Unknown years fail closed.
// Cross-check: https://www.nyse.com/trade/hours-calendars
const holidays = new Set(['2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25','2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24']);
const early = new Set(['2026-11-27','2026-12-24','2027-11-26']);
const formatter = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function session(t=Date.now()){
  if(!Number.isFinite(t))return {verified:false,open:false,date:null};
  const a=Object.fromEntries(formatter.formatToParts(new Date(t)).map(x=>[x.type,x.value]));
  const date=[a.year,a.month,a.day].join('-'), minute=Number(a.hour)*60+Number(a.minute);
  const verified=date>='2026-01-01'&&date<='2027-12-31';
  const tradingDay=verified&&!holidays.has(date)&&!['Sat','Sun'].includes(a.weekday);
  const closeMinute=early.has(date)?780:960;
  return {verified,date,minute,tradingDay,open:tradingDay&&minute>=570&&minute<closeMinute,closeMinute,earlyClose:early.has(date)};
}
export function nextSettlement(date){
  // One modeled next regular trading day; unknown calendar never releases funds.
  let t=Date.parse(date+'T17:00:00Z');if(!Number.isFinite(t))return null;
  for(let i=0;i<10;i++){t+=86400000;const s=session(t);if(!s.verified)return null;if(s.tradingDay)return s.date}
  return null;
}
