import test from 'node:test';import assert from 'node:assert/strict';import {parseNews,mergeNews,mergeMarketNews,validateInterpretation,createMarketAwareness,NEWS_FEEDS} from './market-awareness.mjs';
const now=Date.parse('2026-12-16T20:00:00Z'),item=(date,link='https://finance.yahoo.com/test')=>'<item><title>Market &amp; Fed</title><link>'+link+'</link><pubDate>'+date+'</pubDate></item>';
test('news timestamps and URL validation',()=>{const rows=parseNews('<rss>'+item('Wed, 16 Dec 2026 19:00:00 GMT')+item('Wed, 16 Dec 2026 21:00:00 GMT')+item('Sun, 13 Dec 2026 19:00:00 GMT')+item('Wed, 16 Dec 2026 19:00:00 GMT','javascript:alert(1)')+'</rss>','Test',now);assert.equal(rows.length,1);assert.equal(rows[0].title,'Market & Fed');assert.equal(mergeNews([...rows,...rows],now).length,1);assert.equal(validateInterpretation({sentiment:'BEARISH',summary:'Test',evidence:[0]},rows).evidence[0],rows[0].url);assert.equal(validateInterpretation({sentiment:'BEARISH',summary:'Test',evidence:[1]},rows),null)});

import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
const investing=NEWS_FEEDS.filter(x=>x.name.startsWith('Investing.com'));
const primary=NEWS_FEEDS.filter(x=>!x.name.startsWith('Investing.com'));
const sample=(source,title,minutesAgo=10)=>({source,title,url:'https://example.com/'+encodeURIComponent(title),published:new Date(now-minutesAgo*60000).toISOString()});
async function tempDir(t){
 const root=await mkdtemp(join(tmpdir(),'lion-news-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 return pathToFileURL(root+sep);
}
function fixture({blocked=false}={}){
 const requests=[],ai=[];
 const fetcher=async(url,options)=>{
  requests.push(url);
  if(url==='http://127.0.0.1:11434/api/generate'){
   const body=JSON.parse(options.body);
   ai.push(body);
   return new Response(JSON.stringify({response:JSON.stringify({sentiment:'MIXED',summary:'Synthetic test only',evidence:[0]})}));
  }
  const feed=NEWS_FEEDS.find(f=>f.url===url);
  assert.ok(feed,'Unexpected network request');
  if(blocked&&investing.includes(feed))return new Response('Forbidden',{status:403});
  const title='Fixture '+NEWS_FEEDS.indexOf(feed);
  const link='https://example.com/news/'+NEWS_FEEDS.indexOf(feed);
  return new Response('<rss><channel><item><title>'+title+'</title><link>'+link+'</link><pubDate>'+new Date(now-60000).toUTCString()+'</pubDate></item></channel></rss>');
 };
 return {fetcher,requests,ai};
}
test('Investing.com supplements rather than replaces Yahoo and Fed; only RSS endpoints',()=>{
 assert.deepEqual(primary.map(f=>f.name),['Federal Reserve','Yahoo Finance · market','Yahoo Finance · focus']);
 assert.deepEqual(investing.map(f=>f.url),['https://www.investing.com/rss/news_25.rss','https://www.investing.com/rss/news_95.rss','https://www.investing.com/rss/news_356.rss']);
 const existing=Array.from({length:30},(_,i)=>sample(primary[i%3].name,'Existing '+i,60+i));
 const extra=Array.from({length:30},(_,i)=>sample(investing[i%3].name,'Extra '+i,1+i));
 const rows=mergeMarketNews([...existing,...extra,...extra],now);
 assert.equal(rows.length,30);
 assert.equal(rows.filter(x=>investing.some(f=>f.name===x.source)).length,12);
 assert.equal(rows.filter(x=>primary.some(f=>f.name===x.source)).length,18);
});
test('automatic Investing.com headlines and source attribution flow to existing local research',async t=>{
 const dir=await tempDir(t),f=fixture();
 const research=createMarketAwareness({dir,fetcher:f.fetcher,clock:()=>now,includeInvesting:true});
 await research.tick();
 const state=research.get();
 assert.equal(state.status,'FRESH');
 assert.equal(state.sources.length,6);
 assert.ok(state.sources.every(s=>s.ok&&s.count===1));
 assert.equal(state.headlines.length,6);
 assert.equal(f.ai.length,1);
 assert.equal(f.ai[0].model,'qwen3.5:9b');
 assert.equal(f.ai[0].think,false);
 for(const feed of NEWS_FEEDS)assert.ok(f.ai[0].prompt.includes(feed.name));
 assert.equal(state.interpretation.model,'qwen3.5:9b');
 assert.ok(state.headlines.some(x=>x.url===state.interpretation.evidence[0]));
 assert.equal(JSON.parse(await readFile(new URL('market-awareness.json',dir),'utf8')).headlines.length,6);
 await research.tick();
 assert.equal(f.requests.length,7,'No extra calls within five minutes');
});
test('Investing.com 403 leaves original sources and local interpretation working',async t=>{
 const dir=await tempDir(t),f=fixture({blocked:true});
 const research=createMarketAwareness({dir,fetcher:f.fetcher,clock:()=>now,includeInvesting:true});
 await research.tick();
 const state=research.get();
 assert.equal(state.status,'PARTIAL');
 assert.equal(state.headlines.length,3);
 assert.ok(state.sources.filter(s=>investing.some(x=>x.name===s.name)).every(s=>!s.ok&&s.count===0));
 assert.ok(state.sources.filter(s=>primary.some(x=>x.name===s.name)).every(s=>s.ok));
 assert.equal(state.interpretation.model,'qwen3.5:9b');
 assert.equal(f.requests.length,7,'No attempt to bypass denied RSS');
});
test('market closed: no RSS requests or AI calls',async t=>{
 const dir=await tempDir(t),f=fixture();
 const research=createMarketAwareness({dir,fetcher:f.fetcher,clock:()=>Date.parse('2026-12-20T20:00:00Z'),includeInvesting:true});
 await research.tick();
 assert.equal(f.requests.length,0);
 assert.equal(research.get().status,'WAITING');
});
test('personal-only feed disable removes cached headlines and does not contact Investing.com',async t=>{
 const dir=await tempDir(t),f=fixture();
 await createMarketAwareness({dir,fetcher:f.fetcher,clock:()=>now,includeInvesting:true}).tick();
 const disabled=fixture(),research=createMarketAwareness({dir,fetcher:disabled.fetcher,clock:()=>now,includeInvesting:false});
 await research.restore();
 assert.equal(research.get().headlines.length,3);
 assert.equal(research.get().sources.length,3);
 assert.equal(research.get().interpretation,null);
 await research.tick();
 assert.equal(disabled.requests.length,4);
 assert.ok(disabled.requests.every(u=>!u.includes('investing.com')));
 assert.equal(research.get().status,'FRESH');
 assert.equal(research.get().headlines.length,3);
 assert.equal(JSON.parse(await readFile(new URL('market-awareness.json',dir),'utf8')).history.length,1);
});
