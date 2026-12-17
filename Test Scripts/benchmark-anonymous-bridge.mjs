import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { parseCards, readCards } from './benchmark-pdeatlas-regional.mjs';
import { readMizar } from './mizar-corpus.mjs';
import { bridgeByParallelPaths } from '../Main program/Web/experiments/anonymous-bridge.mjs';

function evaluate(groups,edges){
    const n=groups.length,out=groups.map(()=>[]),ins=groups.map(()=>[]);
    for(const [a,b] of edges){out[a].push(b);ins[b].push(a);}
    // Ground truth restricts sampling/scoring only. No target endpoints are supplied.
    const truthPairs=i=>ins[i].flatMap(a=>out[i].flatMap(b=>
        a!==i&&b!==i&&a!==b&&groups[a]!==groups[b]?[[a,b]]:[]));
    const targets=[...groups.keys()].filter(i=>ins[i].length&&out[i].length&&truthPairs(i).length)
       .map(i=>[createHash('sha256').update('anonymous-bridge-v1:'+i).digest('hex'),i])
       .sort().slice(0,64).map(([,i])=>i);
    const metrics={uniform:0,degree:0,raw:0,weighted:0};
    let coveredCases=0,coverage=0,allPairs=0,limited=0,maxVisits=0,maxMs=0,sumCandidates=0;
    const control=bridgeByParallelPaths(groups,edges);
    for(const i of targets){
        const remap=x=>x<i?x:x-1;
        const truth=new Set(truthPairs(i).map(([a,b])=>remap(a)*(n-1)+remap(b)));
        allPairs+=truth.size;
        const graph=edges.filter(([a,b])=>a!==i&&b!==i).map(([a,b])=>[remap(a),remap(b)]);
        const visible=groups.filter((_,j)=>j!==i);
        const time=performance.now(), result=bridgeByParallelPaths(visible,graph);
        maxMs=Math.max(maxMs,performance.now()-time);
        maxVisits=Math.max(maxVisits,result.visits);
        if(result.status==='limited'){limited++;continue;}
        const {scores}=result;
        sumCandidates+=scores.size;
        const supported=[...truth].filter(id=>scores.has(id)).length;
        coverage+=supported/truth.size;coveredCases+=Number(supported>0);
        for(const metric of Object.keys(metrics)){
            const bins=new Map();
            for(const [k,v] of scores){
                const score=metric==='uniform'?1:v[metric];
                const b=bins.get(score)??[0,0];
                b[0]++;b[1]+=Number(truth.has(k));bins.set(score,b);
            }
            let budget=10, hits=0;
            for(const [, [cnt,good]] of [...bins].sort(([a],[b])=>b-a)) {
                const used=Math.min(budget,cnt);hits+=used*good/cnt;budget-=used;
                if(!budget) break;
            }
            metrics[metric]+=hits/truth.size;
        }
    }
    for(const m of Object.keys(metrics)) metrics[m]/=targets.length;
    return {nodes:n,edges:edges.length,masks:targets.length,allPairs,limited,
        coveredCases,pairCoverage:coverage/targets.length,meanCandidates:sumCandidates/targets.length,
        unmaskedCandidates:control.scores?.size??null,metrics,maxVisits,maxMs};
}
function idsToIndices(ids,edges){
    const indices=new Map(ids.map((id,i)=>[id,i]));
    return edges.map(([a,b])=>[indices.get(a),indices.get(b)]);
}
const [proofFile,mizarRoot,pdeRoot]=process.argv.slice(2);
const phys=JSON.parse(readFileSync(proofFile,'utf8')),mizar=readMizar(mizarRoot),pde=parseCards(readCards(pdeRoot));
console.log(JSON.stringify({
    physlib:evaluate(phys.nodes.map(([,,m])=>m.split('.').slice(0,3).join('.')),
        idsToIndices(phys.nodes.map(([id])=>id),phys.edges)),
    mizar:evaluate([...mizar.nodes.values()],idsToIndices([...mizar.nodes.keys()],mizar.edges)),
    pdeAtlas:evaluate(pde.nodes.map(n=>n.fine),pde.edges.map(e=>[e.from,e.to])),
},null,2));
