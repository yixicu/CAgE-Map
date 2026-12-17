import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import {extractProofDependencies} from './metamath-corpus.mjs';
import {shortlistAudit} from './bridge-shortlist-audit.mjs';
import { countRegionalRoles } from '../Main program/Web/experiments/bridge-region-count.mjs';

import { boundaryWeights,topBoundaryPairs } from '../Main program/Web/experiments/bridge-boundary.mjs';

function evaluate(groups,edges,limit){
    const n=groups.length,out=groups.map(()=>[]),ins=groups.map(()=>[]);
    for(const [a,b] of edges){out[a].push(b);ins[b].push(a);}
    // Ground truth restricts sampling/scoring only. No target endpoints are supplied.
    const truthPairs=i=>ins[i].flatMap(a=>out[i].flatMap(b=>
        a!==i&&b!==i&&a!==b&&groups[a]!==groups[b]?[[a,b]]:[]));
    const targets=[...groups.keys()].filter(i=>ins[i].length&&out[i].length&&truthPairs(i).length)
       .map(i=>[createHash('sha256').update('anonymous-bridge-v1:'+i).digest('hex'),i])
       .sort().slice(0,limit).map(([,i])=>i);
    const budgets=[10,100,1000,5000],modes=['degree','boundary','densityDegree','densityBoundary'];
    const fields=['recall','precision','supportedRecall','hasBothRoleSets','returned'];
    const results=Object.fromEntries(modes.map(m=>[m,Object.fromEntries(budgets.map(k=>[k,
        Object.fromEntries(fields.map(f=>[f,0]))]))]));
    const salts=[17,771];
    let limited=0,maxVisits=0,maxPrepassMs=0,maxRankingMs=0,multiEndpoint=0;
    for(const cut of targets){
        const remap=x=>x<cut?x:x-1;
        const visible=groups.filter((_,i)=>i!==cut),N=n-1;
        const graph=edges.filter(([a,b])=>a!==cut&&b!==cut).map(([a,b])=>[remap(a),remap(b)]);
        const start=performance.now(), summary=countRegionalRoles(visible,graph);
        maxVisits=Math.max(maxVisits,summary.visits);maxPrepassMs=Math.max(maxPrepassMs,performance.now()-start);
        const truthEdges=truthPairs(cut).map(([a,b])=>[remap(a),remap(b)]);
        multiEndpoint+=Number(truthEdges.length>1);
        if(summary.status==='limited'){limited++;continue;}
        const regionIds=new Map(summary.regions.map((g,i)=>[g,i])), ids=visible.map(g=>regionIds.get(g));
        const R=summary.regions.length, equal=new Map([...summary.scores.keys()].map(a=>[a,1]));
        const density=new Map([...summary.scores].map(([id,count])=>[id,count/
            (summary.sizes[Math.floor(id/R)]*summary.sizes[id%R])]));
        const w=boundaryWeights(visible,graph);
        const incoming=visible.map(()=>new Set()),outgoing=visible.map(()=>new Set());
        for(const [a,b] of graph)if(a!==b){incoming[b].add(a);outgoing[a].add(b);}
        const truth=new Map(truthEdges.map(([a,b])=>[a*N+b,[...outgoing[a]].some(v=>v!==b&&
            [...incoming[v]].some(u=>u!==a&&outgoing[u].has(b)))]));
        for(const mode of modes)for(const salt of salts){
            const boundary=mode.toLowerCase().includes('boundary'),t=performance.now();
            const {rows}=topBoundaryPairs(ids,R,mode.startsWith('density')?density:equal,
                boundary?w.crossOut:w.out,boundary?w.crossIn:w.in,budgets.at(-1),salt);
            maxRankingMs=Math.max(maxRankingMs,performance.now()-t);
            const audit=shortlistAudit(rows,N,truth,budgets);
            for(const k of budgets)for(const f of fields)results[mode][k][f]+=+audit[k][f];
        }
    }
    for(const mode of modes)for(const k of budgets)for(const f of fields)
        results[mode][k][f]/=salts.length*(f==='hasBothRoleSets'?1:targets.length||1);
    return {nodes:n,edges:edges.length,masks:targets.length,multiEndpoint,limited,maxVisits,maxPrepassMs,maxRankingMs,results};
}

const bytes=readFileSync(process.argv[2]), parsed=extractProofDependencies(bytes.toString('utf8'));
const labels=[...parsed.theorems.keys()], indices=new Map(labels.map((label,i)=>[label,i]));
const groups=labels.map((_,i)=>Math.floor(i/640)), edges=[];
labels.forEach((label,b)=>{for(const ref of parsed.theorems.get(label)){const a=indices.get(ref);if(a!==undefined)edges.push([a,b]);}});
const res={sha256:createHash('sha256').update(bytes).digest('hex'),whole:evaluate(groups,edges,4),windows:{}};
// Predeclare four 8-block windows before inspecting prediction results.
for(const first of [0,16,32,48]){
    const lo=first*640,hi=(first+8)*640;
    const local=edges.filter(([a,b])=>a>=lo&&a<hi&&b>=lo&&b<hi).map(([a,b])=>[a-lo,b-lo]);
    res.windows[first]=evaluate(groups.slice(lo,hi),local,16);
}
console.log(JSON.stringify(res,null,2));
