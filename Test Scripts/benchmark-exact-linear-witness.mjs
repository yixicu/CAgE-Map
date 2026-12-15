import {performance} from 'node:perf_hooks';
import {comparePartialLinearClaim} from '../Main program/Web/experiments/linear-witness.mjs';

const axes=Array.from({length:32},(_,i)=>'x'+i);
const steps=Array.from({length:32},(_,i)=>'step'+i);
const rows=new Map(axes.map((axis,i)=>[axis,{source:'benchmark',revision:'1',terms:[
    [axis,.5],[axes[(i+1)%axes.length],.5]
]}]));
const view=new Map(steps.map(step=>[step,rows]));
const base={axes,steps,views:[view,view],approvedRevisions:new Map([['benchmark','1']]),
    claim:{output:'x0',inputs:new Map(axes.map(axis=>[axis,1])),expected:1}};
const modes=['float64','exact-dyadic'];
function run(arithmetic){
    const start=performance.now(),out=comparePartialLinearClaim({...base,arithmetic});
    if(out.left.status!=='supported'||out.right.status!=='supported'||out.ruleDelta.length)
        throw Error('Benchmark control failed');
    return [performance.now()-start,out.left.visits];
}
for(let i=0;i<20;i++) for(const mode of modes) run(mode);
const samples=Object.fromEntries(modes.map(mode=>[mode,[]]));
let visits;
for(let i=0;i<100;i++) for(const mode of i%2?[...modes].reverse():modes){
    const [elapsed,count]=run(mode);
    samples[mode].push(elapsed);
    if(visits!==undefined&&visits!==count) throw Error('Visit budgets differ');
    visits=count;
}
const stats=Object.fromEntries(modes.map(mode=>{
    const values=samples[mode].sort((a,b)=>a-b);
    return [mode,{p50ms:values[49],p95ms:values[94]}];
}));
console.log(JSON.stringify({node:process.version,steps:steps.length,axes:axes.length,visitsPerSide:visits,...stats}));
