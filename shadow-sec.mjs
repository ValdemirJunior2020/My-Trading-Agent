// Company identifiers only. VOO is an ETF and has no operating-company earnings here.
export const companies=Object.freeze({MSFT:789019,AAPL:320193,GOOGL:1652044,AMZN:1018724,META:1326801,NVDA:1045810,AMD:2488,TSLA:1318605});
const day=86400000;
const isoDate=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x));
const accession=x=>typeof x==='string'&&/^\d{10}-\d{2}-\d{6}$/.test(x);
const filingLink=(cik,id)=>'https://www.sec.gov/Archives/edgar/data/'+cik+'/'+id.replaceAll('-','')+'/'+id+'-index.html';
export function filings(data,ticker,asOf){
  const cik=companies[ticker],r=data?.filings?.recent;
  if(!cik||Number(data?.cik)!==cik||!data.tickers?.includes(ticker)||!Array.isArray(r?.form))throw Error('Unverified issuer');
  const result=[];
  for(const [i,form] of r.form.entries()){
    const id=r.accessionNumber?.[i],date=r.filingDate?.[i];
    if(!/^(?:8-K|10-K|10-Q)(?:\/A)?$/.test(form)||!accession(id)||!isoDate(date)||date>asOf)continue;
    const items=String(r.items?.[i]??'').split(',').map(x=>x.trim()).filter(x=>/^\d\.\d\d$/.test(x)).slice(0,16);
    result.push({date,form,accession:id,items,earningsRelease:items.includes('2.02'),url:filingLink(cik,id)});
    if(result.length===10)break;
  }
  return result;
}
const metrics=[
  ['revenueUSD',['RevenueFromContractWithCustomerExcludingAssessedTax','Revenues','SalesRevenueNet'],'USD'],
  ['netIncomeUSD',['NetIncomeLoss'],'USD'],
  ['dilutedEPS',['EarningsPerShareDiluted'],'USD/shares']
];
export function earnings(data,ticker,asOf){
  const cik=companies[ticker],gaap=data?.facts?.['us-gaap'];
  if(!cik||Number(data?.cik)!==cik||!gaap)throw Error('Unverified financials');
  const result={};
  for(const [period,min,max] of [['quarter',80,100],['annual',350,380]]){
    const rows=metrics.map(([name,tags,unit])=>{
      const facts=tags.flatMap(tag=>(gaap[tag]?.units?.[unit]??[]).filter(x=>{
        const duration=(Date.parse(x.end)-Date.parse(x.start))/day+1;
        return isoDate(x.start)&&isoDate(x.end)&&isoDate(x.filed)&&x.filed<=asOf&&x.end<=x.filed&&
          duration>=min&&duration<=max&&Number.isFinite(x.val)&&accession(x.accn)&&/^10-[KQ](\/A)?$/.test(x.form);
      }).map(x=>({tag,end:x.end,filed:x.filed,value:x.val,accession:x.accn})));
      return [name,facts.sort((a,b)=>b.end.localeCompare(a.end)||b.filed.localeCompare(a.filed))];
    });
    const end=rows.map(([,a])=>a[0]?.end).filter(Boolean).sort().at(-1);
    if(!end){result[period]=null;continue}
    const report={end};
    for(const [name,list] of rows){
      const current=list.find(x=>x.end===end);
      if(!current){report[name]=null;continue}
      const prior=list.find(x=>x.tag===current.tag&&Math.abs((Date.parse(end)-Date.parse(x.end))/day-365)<=10);
      report[name]={...current,url:filingLink(cik,current.accession),prior:prior??null,
        yoyPct:prior?.value>0?Math.round((current.value/prior.value-1)*10000)/100:null};
    }
    const revenue=report.revenueUSD?.value,net=report.netIncomeUSD?.value;
    report.netMarginPct=revenue>0&&Number.isFinite(net)?Math.round(net/revenue*10000)/100:null;
    result[period]=report;
  }
  return result;
}
export function validContact(agent){
  return typeof agent==='string'&&agent.length<=180&&/^[ -~]+$/.test(agent)&&/\S+\s+[^\s@]+@[^\s@]+\.[^\s@]+/.test(agent);
}
export async function readJSON(url,agent,fetcher=fetch){
  const response=await fetcher(url,{redirect:'error',headers:{'User-Agent':agent,Accept:'application/json'},signal:AbortSignal.timeout(12000)});
  if(!response.ok||!response.body){await response.body?.cancel();throw Error('Source unavailable')}
  const parts=[];let size=0;
  for await(const part of response.body){
    if((size+=part.length)>24*1024*1024)throw Error('Source too large');
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
export async function loadSEC(ticker,kind,agent,date,fetcher){
  if(!validContact(agent)||!Object.hasOwn(companies,ticker))throw Error('Missing SEC configuration');
  const id=String(companies[ticker]).padStart(10,'0');
  const route=kind==='filings'?'submissions':'api/xbrl/companyfacts';
  const data=await readJSON('https://data.sec.gov/'+route+'/CIK'+id+'.json',agent,fetcher);
  return kind==='filings'?filings(data,ticker,date):earnings(data,ticker,date);
}
