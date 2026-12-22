import {spawnSync} from 'node:child_process';
import {researchPython,researchEnv} from './quant-research.mjs';
import {fileURLToPath} from 'node:url';
let failed=false;
for(const name of ['qlib','nautilus','alpaca']){
 console.log('Offline smoke: '+name);
 const result=spawnSync(researchPython(name),['-I','-B',fileURLToPath(new URL('./research-engines/smoke.py',import.meta.url)),name],{env:researchEnv('qlib'),stdio:'inherit',shell:false,windowsHide:true,timeout:90000});
 if(result.status!==0){failed=true;console.error(name+' smoke failed or not installed.')}
}
if(failed)process.exitCode=1;
