// Read-only check before launching the supervised server. Never reset or repair ledgers automatically.
import {readFile} from 'node:fs/promises';
export async function checkStartupState(dir){
 for(const name of ['paper.json','lab.json','monitor-preference.json']){
  try{
   const v=JSON.parse(await readFile(new URL(name,dir),'utf8'));
   if(!v||typeof v!=='object'||Array.isArray(v))return {ok:false,file:name};
   if(name==='paper.json'&&(!Array.isArray(v.trades)||!Array.isArray(v.events)||!Number.isFinite(v.balance)))return {ok:false,file:name};
   if(name==='lab.json'&&(!v.accounts||typeof v.accounts!=='object'||Array.isArray(v.accounts)))return {ok:false,file:name};
   if(name==='monitor-preference.json'&&typeof v.enabled!=='boolean')return {ok:false,file:name};
  }catch(e){if(e.code!=='ENOENT')return {ok:false,file:name}}
 }
 return {ok:true};
}
export function startupFailureCount(previous,{everReady=false,planned=false}={}){
 return everReady?0:planned?previous:Math.min(3,previous+1);
}
