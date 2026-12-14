// Run in a fresh Node process. Synthetic directed ring, not a production map.
import assert from 'node:assert/strict';
import {lumpability} from '../Main program/Web/experiments/lumpability.mjs';

const states=20_000,blocks=2_000,warmRuns=24;
const partition=new Map(Array.from({length:states},(_,i)=>[String(i),String(i%blocks)]));
const rates=Array.from({length:states},(_,i)=>({from:String(i),to:String((i+1)%states),rate:1}));
const times=[];
for(let i=0;i<=warmRuns;i++){
    const t=performance.now();
    const result=lumpability(partition,rates);
    times.push(performance.now()-t);
    assert.equal(result.status,'exact');
    assert.equal(result.quotient.length,blocks);
}
const coldMs=times.shift(),warm=times.sort((a,b)=>a-b);
const percentile=p=>warm[Math.ceil(p*warm.length)-1];
rates[0].rate=1.125;
const counterexample=lumpability(partition,rates);
assert.equal(counterexample.status,'violated');
assert.equal(counterexample.maxSpread,.125);
console.log(JSON.stringify({
    node:process.version,states,transitions:rates.length,blocks,warmRuns,coldMs,
    warmP50Ms:percentile(.5),warmP95Ms:percentile(.95),peakRssKiB:process.resourceUsage().maxRSS
},null,2));
