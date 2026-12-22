// Standalone research only. A lock prevents duplicate repo workers.
import {fork} from 'node:child_process';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const runner=fileURLToPath(new URL('./lion-companion.mjs',import.meta.url));
const lock=await new Promise(resolve=>{const s=createServer();s.once('error',()=>resolve(null));s.listen(8793,'127.0.0.1',()=>resolve(s))});
if(!lock){console.log('Shadow supervisor already running or port 8793 unavailable. No duplicate started.');process.exit(0)}
let stopping=false,child=null;
function stop(){if(stopping)return;stopping=true;lock.close();child?.kill()}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,stop);
if(process.send)process.on('disconnect',stop);
try{
 while(!stopping){
  child=fork(runner,[],{stdio:['inherit','inherit','inherit','ipc']});
  let last=Date.now();
  child.on('message',m=>{if(m?.kind==='shadow-published')last=Date.now()});
  const done=new Promise(resolve=>{child.once('exit',resolve);child.once('error',resolve)});
  const watch=setInterval(()=>{
   if(Date.now()-last>180000){console.error('Shadow report has not published for 3 minutes. Restarting research only.');child?.kill('SIGKILL')}
  },10000);
  await done;clearInterval(watch);child=null;
  if(!stopping)await delay(5000);
 }
}finally{stop()}
