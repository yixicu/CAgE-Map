import {performance} from 'node:perf_hooks';
import {fitStructuralForecast} from '../Main program/Web/experiments/structural-forecast.mjs';

function graph(family,n,complete) {
    const nodes=[],edges=[];
    for(let i=0;i<n;i++) {
        const rare=i%2===1, a='a'+i,b='b'+i,m='m'+i;
        nodes.push({id:a,region:a,type:rare?'B':'A'},{id:b,region:b,type:'C'});
        edges.push({id:'cue'+i,from:a,to:b,kind:'context'});
        if(complete) {
            nodes.push({id:m,region:m,type:rare?'q':'r'});
            edges.push({id:'in'+i,from:a,to:m,kind:'in'},{id:'out'+i,from:m,to:b,kind:'out'},
                {id:'macro'+i,from:rare?b:a,to:rare?a:b,kind:rare?'transfer':'derive'});
        }
    }
    return {family,nodes,edges};
}
const model=fitStructuralForecast(['f1','f2','f3'].map(f=>graph(f,500,true)));
const held=graph('holdout',1600,false);
function run(baseline=false) {
    const start=performance.now(),r=model.predict(held,{maxLocations:4000,baseline});
    if(r.status!=='evaluated'||r.regions.length!==1600||r.bridges.length!==1600) throw Error('Coverage mismatch');
    const duration=performance.now()-start;
    const macro=r.regions.filter((x,i)=>x.status==='candidate'&&x.candidates[0].pattern[1]===(i%2?'transfer':'derive')).length;
    const micro=r.bridges.filter((x,i)=>x.status==='candidate'&&x.candidates[0].pattern[0]===(i%2?'q':'r')).length;
    return {duration,macro,micro,visits:r.visits};
}
for(let i=0;i<5;i++) run();
const samples=Array.from({length:40},()=>run());
const times=samples.map(x=>x.duration).sort((a,b)=>a-b);
const baseline=run(true);
console.log(JSON.stringify({fitVisits:model.fitVisits,visibleNodes:held.nodes.length,
    visibleEdges:held.edges.length,visits:samples[0].visits,macro:samples[0].macro,micro:samples[0].micro,
    unambiguousBaseline:{macro:baseline.macro,micro:baseline.micro},
    p50ms:times[19],p95ms:times[37]}));
