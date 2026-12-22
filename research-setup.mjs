// Explicit, optional installation. Never auto-installs when Lion starts.
import {spawnSync} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {researchPython,researchEnv} from './quant-research.mjs';
const root=fileURLToPath(new URL('./',import.meta.url));
const versions=JSON.parse(readFileSync(new URL('./research-engines/versions.json',import.meta.url),'utf8'));
const selected=process.argv.slice(2);
if(selected.some(x=>!Object.hasOwn(versions,x))){console.error('Use qlib, nautilus, or alpaca.');process.exit(1)}
const env=researchEnv('qlib');
const command=process.platform==='win32'?'py':'python3.12',prefix=process.platform==='win32'?['-3.12']:[];
function execute(cmd,args){
 const result=spawnSync(cmd,args,{cwd:root,env,stdio:'inherit',windowsHide:true,shell:false});
 if(result.status!==0)throw Error('Installation step failed. Python 3.12 x64 and internet access are required.');
}
let failed=false;
for(const [name,pin] of Object.entries(versions))if(!selected.length||selected.includes(name)){
 try{
  const python=researchPython(name);
  if(!existsSync(python))execute(command,[...prefix,'-m','venv',fileURLToPath(new URL('.venv-research/'+name+'/',import.meta.url))]);
  execute(python,['-m','pip','install','--disable-pip-version-check',pin]);
  console.log(name+' installed in its separate virtual environment.');
 }catch(e){failed=true;console.error(name+': '+e.message)}
}
if(failed)process.exitCode=1;
