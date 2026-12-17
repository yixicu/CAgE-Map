import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { parseCards, readCards } from './benchmark-pdeatlas-regional.mjs';
import { readMizar } from './mizar-corpus.mjs';
import { countRegionalRoles } from '../Main program/Web/experiments/bridge-region-count.mjs';

import { boundaryWeights,topBoundaryPairs } from '../Main program/Web/experiments/bridge-boundary.mjs';

function evaluate(groups,edges){
    const n=groups.length,out=groups.map(()=>[]),ins=groups.map(()=>[]);
    for(const [a,b] of edges){out[a].push(b);ins[b].push(a);}
    // Ground truth restricts sampling/scoring only. No target endpoints are supplied.
    const truthPairs=i=>ins[i].flatMap(a=>out[i].flatMap(b=>
        a!==i&&b!==i&&a!==b&&groups[a]!==groups[b]?[[a,b]]:[]));
    const targets=[...groups.keys()].filter(i=>ins[i].length&&out[i].length&&truthPairs(i).length)
       .map(i=>[createHash('sha256').update('anonymous-bridge-v1:'+i).digest('hex'),i])
       .sort().slice(0,64).map(([,i])=>i);
    const modes=['degree','boundary','densityDegree','densityBoundary'], K=50_000, salts=[17,771];
    const results=Object.fromEntries(modes.map(m=>[m,{recall5k:0,recall50k:0,supported50k:0,
        completeRoles:0,exactPoolCases:0,meanPairs:0,maxPushes:0,maxHeap:0,maxMs:0}]));
    for(const cut of targets){
        const remap=x=>x<cut?x:x-1;
        const visible=groups.filter((_,i)=>i!==cut),N=n-1;
        const graph=edges.filter(([a,b])=>a!==cut&&b!==cut).map(([a,b])=>[remap(a),remap(b)]);
        const summary=countRegionalRoles(visible,graph);
        if(summary.status==='limited')throw Error('Regional prepass reached cap');
        const regionIds=new Map(summary.regions.map((g,i)=>[g,i])), ids=visible.map(g=>regionIds.get(g));
        const R=summary.regions.length;
        const equal=new Map([...summary.scores.keys()].map(a=>[a,1]));
        const density=new Map([...summary.scores].map(([id,count])=>[id,count/
            (summary.sizes[Math.floor(id/R)]*summary.sizes[id%R])]));
        const w=boundaryWeights(visible,graph);
        const incoming=visible.map(()=>new Set()),outgoing=visible.map(()=>new Set());
        for(const [a,b] of graph)if(a!==b){incoming[b].add(a);outgoing[a].add(b);}
        const pairs=truthPairs(cut).map(([a,b])=>[remap(a),remap(b)]);
        const truth=new Map();
        const pre=new Set(),post=new Set();
        for(const [a,b] of pairs){
            pre.add(a);post.add(b);
            truth.set(a*N+b,[...outgoing[a]].some(v=>v!==b&&[...incoming[v]].some(u=>u!==a&&outgoing[u].has(b))));
        }
        for(const mode of modes)for(const salt of salts){
            const boundary=mode.toLowerCase().includes('boundary'),r=results[mode];
            const start=performance.now();
            const {rows,pushes,peakHeap}=topBoundaryPairs(ids,R,mode.startsWith('density')?density:equal,
                boundary?w.crossOut:w.out,boundary?w.crossIn:w.in,K,salt);
            r.maxMs=Math.max(r.maxMs,performance.now()-start);
            r.maxPushes=Math.max(r.maxPushes,pushes);r.maxHeap=Math.max(r.maxHeap,peakHeap);r.meanPairs+=rows.length;
            let hit=0,top=0,supported=0;
            const aHit=new Set(), bHit=new Set();
            rows.forEach(({a,b},j)=>{
                const key=a*N+b;
                if(!truth.has(key))return;
                hit++;if(j<5000)top++;
                if(truth.get(key)){supported++;aHit.add(a);bHit.add(b);}
            });
            r.exactPoolCases+=Number(hit===truth.size);
            r.completeRoles+=Number(aHit.size===pre.size&&bHit.size===post.size);
            r.recall5k+=top/truth.size;r.recall50k+=hit/truth.size;r.supported50k+=supported/truth.size;
        }
    }
    for(const r of Object.values(results))for(const field of ['recall5k','recall50k','supported50k','meanPairs','completeRoles','exactPoolCases'])
        r[field]/=salts.length*(field==='completeRoles'||field==='exactPoolCases'?1:targets.length);
    return {masks:targets.length,salts,results};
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
