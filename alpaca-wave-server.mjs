// Standalone paper lab; deliberately does not import server.mjs or any Robinhood code.
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createAlpacaWave } from './alpaca-wave.mjs';

const PORT = 8792;
const hosts = new Set(['127.0.0.1:'+PORT,'localhost:'+PORT]);
const origins = new Set([...hosts].map(h=>'http://'+h));
const dir = new URL('./data/',import.meta.url);
await mkdir(dir,{recursive:true});
const wave = createAlpacaWave({journal:new URL('alpaca-wave-paper.json',dir)});
const routes = new Map([
 ['/alpaca-wave',['alpaca-wave.html','text/html']],
 ['/alpaca-wave.css',['alpaca-wave.css','text/css']],
 ['/alpaca-wave-ui.mjs',['alpaca-wave-ui.mjs','text/javascript']]
]);
const headers = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; object-src 'none'; frame-ancestors 'none'"};
function json(res,status,value){res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));}
const server = http.createServer(async(req,res)=>{
 try{
  if(!hosts.has(req.headers.host))return json(res,403,{error:'Local host only'});
  const path = new URL(req.url,'http://127.0.0.1:'+PORT).pathname;
  if(path==='/'&&req.method==='GET'){res.writeHead(302,{...headers,Location:'/alpaca-wave'});return res.end();}
  if(path==='/api/alpaca-wave'){
   if(req.method==='GET')return json(res,200,wave.get());
   if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
   if(!origins.has(req.headers.origin)||req.headers['content-type']!=='application/json')return json(res,403,{error:'Local origin required'});
   let body='';for await(const chunk of req){body+=chunk;if(body.length>500)return json(res,413,{error:'Request too large'});}
   try{return json(res,200,await wave.command(JSON.parse(body).action));}catch(e){return json(res,400,{error:e.message});}
  }
  if(req.method!=='GET'||!routes.has(path))return json(res,404,{error:'Not found'});
  const [file,type]=routes.get(path);
  res.writeHead(200,{...headers,'Content-Type':type+'; charset=utf-8'});res.end(await readFile(new URL(file,import.meta.url)));
 }catch{if(!res.headersSent)json(res,500,{error:'Paper lab unavailable'});else res.end();}
});
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'Port 8792 already in use. No other process was stopped.':e.message);process.exitCode=1;});
server.listen(PORT,'127.0.0.1',()=>{
 console.log('THE LION · ALPACA PAPER ONLY: http://127.0.0.1:'+PORT+'/alpaca-wave');
 const timer=setInterval(()=>void wave.tick(),30000);timer.unref();
 server.once('close',()=>clearInterval(timer));void wave.tick();
});
