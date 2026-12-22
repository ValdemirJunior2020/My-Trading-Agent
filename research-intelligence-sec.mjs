// Public SEC research only. An optional contact is sent exclusively to data.sec.gov.
const CIK=Object.freeze({MSFT:789019,AAPL:320193,GOOGL:1652044,AMZN:1018724,META:1326801,NVDA:1045810,AMD:2488,TSLA:1318605});
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x));
const accession=x=>typeof x==='string'&&/^\d{10}-\d{2}-\d{6}$/.test(x);
const link=(cik,id)=>'https://www.sec.gov/Archives/edgar/data/'+cik+'/'+id.replaceAll('-','')+'/'+id+'-index.html';
const validContact=x=>typeof x==='string'&&x.length<=180&&/^[ -~]+$/.test(x)&&/\S+\s+[^\s@]+@[^\s@]+\.[^\s@]+/.test(x);
export function parseSecFilings(data,ticker,asOf){
 const cik=CIK[ticker],r=data?.filings?.recent;if(!cik||Number(data?.cik)!==cik||!data.tickers?.includes(ticker)||!Array.isArray(r?.form))throw Error('Unverified issuer');
 return r.form.flatMap((form,i)=>{
  const id=r.accessionNumber?.[i],day=r.filingDate?.[i];
  if(!/^(?:8-K|10-K|10-Q)(?:\/A)?$/.test(form)||!accession(id)||!date(day)||day>asOf)return [];
  return [{form,date:day,earningsRelease:String(r.items?.[i]??'').split(',').map(x=>x.trim()).includes('2.02'),url:link(cik,id)}];
 }).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5);
}
export function parseSecFacts(data,ticker,asOf){
 const cik=CIK[ticker],g=data?.facts?.['us-gaap'];if(!cik||Number(data?.cik)!==cik||!g)throw Error('Unverified financials');
 const fields=[['Revenue (USD)',['RevenueFromContractWithCustomerExcludingAssessedTax','Revenues','SalesRevenueNet'],'USD'],['Net income (USD)',['NetIncomeLoss'],'USD'],['Diluted EPS (USD/share)',['EarningsPerShareDiluted'],'USD/shares']];
 return ['quarter','annual'].flatMap(period=>fields.flatMap(([name,tags,unit])=>{
  const rows=tags.flatMap(tag=>(g[tag]?.units?.[unit]??[]).filter(x=>{
   const days=(Date.parse(x.end)-Date.parse(x.start))/86400000+1;
   return date(x.start)&&date(x.end)&&date(x.filed)&&x.end<=x.filed&&x.filed<=asOf&&Number.isFinite(x.val)&&accession(x.accn)&&/^10-[KQ](\/A)?$/.test(x.form)&&(period==='quarter'?days>=80&&days<=100:days>=350&&days<=380);
  }).map(x=>({...x,tag}))).sort((a,b)=>b.end.localeCompare(a.end)||b.filed.localeCompare(a.filed)||tags.indexOf(a.tag)-tags.indexOf(b.tag));
  const x=rows[0];if(!x)return [];
  const prior=rows.find(p=>p.tag===x.tag&&Math.abs((Date.parse(x.end)-Date.parse(p.end))/86400000-365)<=10);
  return [{name,period,start:x.start,end:x.end,filed:x.filed,value:x.val,yoyPct:prior?.val>0?Math.round((x.val/prior.val-1)*10000)/100:null,url:link(cik,x.accn)}];
 }));
}
export function createResearchSec({contact=process.env.LION_SEC_USER_AGENT||process.env.SEC_USER_AGENT,fetcher=fetch,clock=Date.now}={}){
 const cache=new Map();return {configured:validContact(contact),async get(ticker,signal){
  if(!CIK[ticker])return {status:'NOT_APPLICABLE',filings:[],facts:[]};
  if(!validContact(contact))return {status:'CONTACT_NOT_CONFIGURED',filings:[],facts:[]};
  const prior=cache.get(ticker),now=clock();if(prior&&now-prior.checkedAt<6*3600000)return structuredClone(prior);
  const cik=String(CIK[ticker]).padStart(10,'0'),asOf=new Date(now).toISOString().slice(0,10);
  async function read(path){
   signal?.throwIfAborted();const timeout=AbortSignal.timeout(15000);
   const r=await fetcher('https://data.sec.gov/'+path,{redirect:'error',headers:{'User-Agent':contact,Accept:'application/json'},signal:signal?AbortSignal.any([signal,timeout]):timeout});
   if(!r.ok)throw Error('SEC unavailable');const body=await r.text();if(body.length>24000000)throw Error('SEC payload too large');return JSON.parse(body);
  }
  let filings=[],facts=[];try{filings=parseSecFilings(await read('submissions/CIK'+cik+'.json'),ticker,asOf)}catch{}signal?.throwIfAborted();
  try{facts=parseSecFacts(await read('api/xbrl/companyfacts/CIK'+cik+'.json'),ticker,asOf)}catch{}signal?.throwIfAborted();
  const result={checkedAt:now,status:filings.length&&facts.length?'RECEIVED':filings.length||facts.length?'PARTIAL':'UNAVAILABLE',filings,facts};
  if(result.status!=='UNAVAILABLE')cache.set(ticker,result);return structuredClone(result);
 }};
}
