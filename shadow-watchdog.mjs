// Standalone research only: never starts Lion or calls a trading endpoint.
import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const runner=fileURLToPath(new URL('./lion-companion.mjs',import.meta.url));
let stopping=false,child=null;
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stopping=true;child?.kill()});
while(!stopping){
 child=fork(runner,[],{stdio:['inherit','inherit','inherit','ipc']});
 let last=Date.now();
 child.on('message',m=>{if(m?.kind==='shadow-published')last=Date.now()});
 const done=new Promise(resolve=>{
  child.once('exit',resolve);child.once('error',resolve);
 });
 const watch=setInterval(()=>{
  if(Date.now()-last>180000){
   console.error('Shadow report has not published for 3 minutes. Restarting research only.');
   child.kill('SIGKILL');
  }
 },10000);
 await done;clearInterval(watch);child=null;
 if(!stopping)await delay(5000);
}
