// This is the only entry point for Alpaca. No automatic orders, no live account.
import {mkdir} from 'node:fs/promises';
import {runResearchWorker,saveResearchReport} from './quant-research.mjs';
const args=process.argv.slice(2);let request={action:'status'};
if(args.length){
 const [cmd,side,ticker,limit,clientId,confirm]=args;
 if(args.length!==6||cmd!=='--paper-order'||confirm!=='--confirm-paper-only'||!['buy','sell'].includes(side)||!/^[A-Z]{1,5}$/.test(ticker)||!/^\d{1,3}(\.\d{1,2})?$/.test(limit)||!/^lion-paper-[A-Za-z0-9-]{1,30}$/.test(clientId)){console.error('Usage: npm run research:alpaca -- --paper-order buy|sell TICKER LIMIT lion-paper-UNIQUE --confirm-paper-only');process.exit(1)}
 request={action:'paper-order',side,ticker,limit,clientId,confirm:'PAPER_ONLY'};
}
let result=await runResearchWorker('alpaca',request);
if(request.action==='paper-order'&&['ENGINE_ERROR','PAPER_CHECK_FAILED'].includes(result.status))result={engine:'Alpaca MCP',status:'PAPER_ACK_UNVERIFIED_CHECK_BROKER'};
const dir=new URL('./data/',import.meta.url);await mkdir(dir,{recursive:true});
await saveResearchReport(new URL('quant-alpaca-status.json',dir),{checkedAt:Date.now(),result});
console.log(JSON.stringify(result,null,2));
if(!['PAPER_CONNECTED','PAPER_ORDER_ACKNOWLEDGED'].includes(result.status))process.exitCode=1;
