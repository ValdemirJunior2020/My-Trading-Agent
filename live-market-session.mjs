// Explicit opt-in only. Weekend equity sessions and nonregular holiday/eve
// schedules are excluded until independently verified. Regular mode unchanged.
import {regularSession} from './market-calendar.mjs';
const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function local(now){
 const p=Object.fromEntries(fmt.formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 return {weekday:p.weekday,minute:Number(p.hour)*60+Number(p.minute)};
}
const business=t=>{const s=regularSession(t);return s.verified&&!s.holiday&&!s.earlyClose&&!['Sat','Sun'].includes(local(t).weekday)};
export function liveMarketSession(now=Date.now(),enabled=false){
 const s=regularSession(now);
 if(!enabled||!s.verified||s.open)return {...s,marketHours:'regular_hours',segment:'reg'};
 const {minute,weekday}=local(now);
 const segment=minute<420?'overnight':minute<570?'pre':minute<1200?'post':'overnight';
 const start=minute<420?0:minute<570?420:minute<1200?960:1200;
 const end=minute<420?420:minute<570?570:minute<1200?1200:1440;
 const eligible=minute<420?business(now)&&weekday!=='Sun'&&weekday!=='Sat':
  minute<1200?business(now)&&minute>=420:
  (weekday==='Sun'||business(now))&&business(now+86400000);
 const open=eligible&&!(s.earlyClose||s.holiday);
 const hh=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
 return {...s,open,closeMinute:end,segment,marketHours:segment==='overnight'?'all_day_hours':'extended_hours',
  start:hh(start),end:hh(end),segmentStart:now-(minute-start)*60000-now%60000};
}
export function sessionIdentity(s){return s.open?s.date+':'+s.segment+':'+s.marketHours:null}
