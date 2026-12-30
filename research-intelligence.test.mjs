import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {buildResearchEvidence,parseResearchAnswer,createResearchIntelligence,RESEARCH_ROLES} from './research-intelligence.mjs';
const NOW=Date.parse('2026-12-22T16:00:00Z'),iso=t=>new Date(t).toISOString();
const input=(now=NOW)=>({
 monitor:{status:'RESEARCH',rows:['NVDA','VOO'].map(ticker=>({ticker,status:'WAIT',time:iso(now-1000),metrics:{price:140,rsi:51,relativeBarVolume:0.7,secret:'not included'},private:'ignored'}))},
 memory:{asOfDate:'2026-12-22',expectedSessions:20,symbols:[{ticker:'NVDA',status:'READY',observedSessions:20,highestPrice:150}]},
 news:{headlines:[{title:'Nvidia releases report',source:'Company news',published:iso(now-10000),url:'https://example.com/nvda'},{title:'Federal Reserve policy',source:'Federal Reserve',published:iso(now-2000),url:'https://example.com/macro'}]},
 paperTrades:[{ticker:'NVDA',entry:130,exit:131,pnl:1,closed:iso(now-600000),accountId:'DO NOT COPY'}],
 brokerAccount:'DO NOT COPY'
});
const supplement={configured:false,get:async()=>null};
const sec={configured:true,get:async()=>({status:'RECEIVED',filings:[{form:'10-Q',date:'2026-12-01',url:'https://www.sec.gov/example'}],facts:[]})};
async function fixture(t,opts={}){const path=await mkdtemp(tmpdir()+'/lion-agents-');t.after(()=>rm(path,{recursive:true,force:true}));return createResearchIntelligence({dir:pathToFileURL(path+'/'),clock:()=>NOW,getInput:input,sec,supplement,...opts})}
const response=({sources,onStart})=>{onStart();return {model:'local-test',value:{status:'OBSERVATIONS',finding:'Dated evidence reviewed.',limitations:'Limited sample.',evidenceIds:[sources[0].id]}}};
test('projects only allowed and dated sources, no live account or paper identifiers',()=>{
 const e=buildResearchEvidence({...input(),ticker:'NVDA',now:NOW});
 assert.deepEqual(e.roles.quant,['Q1','Q2']);assert.equal(e.coverage.paperSample,1);assert.equal(e.coverage.companyHeadlines,1);assert.equal(e.coverage.macroHeadlines,1);
 assert.doesNotMatch(JSON.stringify(e),/DO NOT COPY|secret|private/);
 assert.equal(e.sources.find(x=>x.id==='Q2').data.buyRule,'Strictly below high; equal or higher skipped; current day excluded');
});
test('stale and future scanner evidence, partial history, stale news rejected',()=>{
 const x=input();x.monitor.rows[0].time=iso(NOW-90001);x.monitor.rows[1].time=iso(NOW+1);x.memory.symbols[0].observedSessions=19;x.news.headlines[0].published=iso(NOW-49*3600000);
 const e=buildResearchEvidence({...x,ticker:'NVDA',now:NOW});assert.deepEqual(e.roles.quant,[]);assert.equal(e.coverage.marketProxy,false);assert.equal(e.coverage.companyHeadlines,0);assert.throws(()=>buildResearchEvidence({...x,ticker:'BAD',now:NOW}));
});
test('observations must cite supplied evidence; malformed model outputs rejected',()=>{
 const good={status:'OBSERVATIONS',finding:'Review',limitations:'Limited',evidenceIds:['Q1']};
 assert.deepEqual(parseResearchAnswer(JSON.stringify(good),['Q1']),good);
 assert.equal(parseResearchAnswer(JSON.stringify({...good,evidenceIds:['invented']}),['Q1']),null);
 assert.equal(parseResearchAnswer(JSON.stringify({...good,evidenceIds:[]}),['Q1']),null);
 assert.equal(parseResearchAnswer('not JSON',[]),null);
});
test('five roles run sequentially, supervisor gets only prior observations, report persists',async t=>{
 const path=await mkdtemp(tmpdir()+'/lion-agents-');t.after(()=>rm(path,{recursive:true,force:true}));const args={dir:pathToFileURL(path+'/'),clock:()=>NOW,getInput:input,sec,supplement};const seen=[];
 const c=createResearchIntelligence({...args,runner:async a=>{seen.push(a.role.id);if(a.role.id==='supervisor')assert.deepEqual(a.sources.map(x=>x.id),['A_equity','A_macro','A_quant','A_risk']);return response(a)}});
 assert.equal(c.request('NVDA').accepted,true);assert.equal(c.request('NVDA').accepted,false);await c.whenIdle();
 assert.deepEqual(seen,RESEARCH_ROLES.map(x=>x.id));assert.equal(c.get().lastReport.status,'COMPLETE');assert.equal(c.get().orderAccess,false);
 const raw=await readFile(path+'/lion-research-intelligence.json','utf8');assert.doesNotMatch(raw,/DO NOT COPY|accountId/);
 const copy=createResearchIntelligence(args);await copy.restore();assert.equal(copy.get().lastReport.ticker,'NVDA');assert.equal(copy.get().history.length,1);assert.equal(copy.request('NVDA').accepted,false);
});
test('model failure is partial, no fabricated supervisor completion',async t=>{
 const c=await fixture(t,{runner:async a=>{if(a.role.id==='risk')throw Error('network');return response(a)}});c.request('NVDA');await c.whenIdle();assert.equal(c.get().lastReport.status,'PARTIAL');assert.equal(c.get().lastReport.agents[3].status,'UNAVAILABLE');
});
test('no data means no model invocation',async t=>{
 const c=await fixture(t,{sec:{configured:false,get:async()=>({status:'CONTACT_NOT_CONFIGURED'})},getInput:()=>({}),runner:()=>assert.fail('Should not call inference')});c.request('NVDA');await c.whenIdle();assert.equal(c.get().lastReport.status,'NO_DATA');assert.ok(c.get().lastReport.agents.every(a=>a.status==='NO_DATA'));
});
test('automatic regular hours cadence, pause, and cancellation independent of live trading',async t=>{
 let now=NOW;const c=await fixture(t,{clock:()=>now,getInput:()=>input(now),runner:async a=>response(a)});
 c.tick();await c.whenIdle();assert.equal(c.get().lastReport.ticker,'NVDA');c.tick();await c.whenIdle();assert.equal(c.get().history.length,1);now+=30*60000;c.tick();await c.whenIdle();assert.equal(c.get().lastReport.ticker,'GOOGL');
 await c.setAuto(false);now+=30*60000;c.tick();assert.equal(c.get().active,null);await c.setAuto(true);now=Date.parse('2026-12-22T23:00:00Z');c.tick();assert.equal(c.get().active,null);
 c.request('NVDA');c.stop();await c.whenIdle();assert.equal(c.get().lastReport.status,'CANCELLED');
});
test('real model adapter shares queue, retries existing models, validates JSON result',async t=>{
 const seen=[];const c=await fixture(t,{fetcher:async(url,opts)=>{assert.equal(url,'http://127.0.0.1:11434/api/generate');const req=JSON.parse(opts.body);seen.push(req.model);assert.equal(req.stream,false);const match=/Evidence: (\[.*\])$/.exec(req.prompt);const rows=JSON.parse(match[1]);return {ok:true,json:async()=>({response:JSON.stringify({status:'OBSERVATIONS',finding:'Evidence reviewed',limitations:'Limited',evidenceIds:[rows[0].id]})})}}});
 c.request('NVDA');await c.whenIdle();assert.equal(c.get().lastReport.status,'COMPLETE');assert.equal(seen.length,5);
});

test('all seven supplemental categories become dated, cited research-only evidence',()=>{
 const keys=['earnings','news','fundamentals','shortInterest','insiders','analysts','institutions'];
 const categories=Object.fromEntries(keys.map(k=>[k,{status:'RECEIVED',data:{value:1},note:'Dated fixture'}]));
 const e=buildResearchEvidence({...input(),ticker:'NVDA',now:NOW,supplement:{ticker:'NVDA',checkedAt:NOW,categories}});
 for(const k of keys){assert.equal(e.coverage.supplement[k],'RECEIVED');assert.ok(e.roles.equity.includes('Y_'+k));assert.ok(e.sources.find(x=>x.id==='Y_'+k).data.contextOnly)}
 assert.ok(e.roles.risk.includes('Y_earnings'));
 const stale=buildResearchEvidence({...input(),ticker:'NVDA',now:NOW,supplement:{ticker:'NVDA',checkedAt:NOW-3*3600000,categories}});
 assert.ok(keys.every(k=>stale.coverage.supplement[k]==='UNAVAILABLE'));
});
