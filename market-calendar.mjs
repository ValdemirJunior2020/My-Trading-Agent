// US regular equity sessions, cross-checked against NYSE and Nasdaq
// official published calendars for 2026 and 2027. Unknown years fail closed.
// https://www.nyse.com/trade/hours-calendars
// https://www.nasdaq.com/market-activity/stock-market-holiday-schedule
const holidays=new Set(['2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25','2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24']);
const early=new Set(['2026-11-27','2026-12-24','2027-11-26']);
const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function regularSession(now=Date.now()){
 if(!Number.isFinite(now))return {verified:false,open:false};
 const parts=Object.fromEntries(fmt.formatToParts(new Date(now)).map(p=>[p.type,p.value]));
 const date=parts.year+'-'+parts.month+'-'+parts.day,minute=Number(parts.hour)*60+Number(parts.minute);
 if(date<'2026-01-01'||date>'2027-12-31')return {verified:false,open:false,date};
 const closed=holidays.has(date)||['Sat','Sun'].includes(parts.weekday),end=early.has(date)?780:960;
 return {verified:true,open:!closed&&minute>=570&&minute<end,date,closeMinute:end,holiday:holidays.has(date),earlyClose:early.has(date)};
}
