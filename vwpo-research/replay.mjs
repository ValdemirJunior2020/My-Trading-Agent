// Historical replay from a user-supplied JSON array of {time, rows} snapshots.
// Each row must carry a historical contemporaneous quote and completed OHLCV bars.
// No synthetic price series or future candle access; reports are local simulations.
import {readFile,writeFile} from 'node:fs/promises';
import {newState,step,publicState,config} from './engine.mjs';
import {STRATEGIES} from './strategies.mjs';
const file=process.argv[2];if(!file)throw Error('Usage: npm run replay -- path/to/historical-snapshots.json');
const points=JSON.parse(await readFile(file,'utf8'));if(!Array.isArray(points)||!points.length)throw Error('No snapshots');
for(let i=0;i<points.length;i++){const x=points[i];if(!Number.isFinite(x.time)||!Array.isArray(x.rows)||(i&&x.time<=points[i-1].time))throw Error('Snapshots must be ordered and unique')}
const out={source:file,fillModel:'LOCAL SIMULATION',samples:points.length,first:points[0].time,last:points.at(-1).time,results:[]};
for(const strategy of ['ALL',...STRATEGIES]){
 let s=newState();for(const x of points)s=step(s,{source:'User historical snapshots',kind:'HISTORICAL',status:'CONNECTED',rows:x.rows},x.time,{...config(),enabledStrategies:strategy==='ALL'?null:[strategy]});
 out.results.push({strategy,accounts:publicState(s,points.at(-1).time).accounts});
}
await writeFile('backtest-result.json',JSON.stringify(out,null,2));console.log('Wrote backtest-result.json · no claim of future performance');
