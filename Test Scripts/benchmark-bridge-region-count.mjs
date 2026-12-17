import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { parseCards, readCards } from './benchmark-pdeatlas-regional.mjs';
import { readMizar } from './mizar-corpus.mjs';
import { countRegionalRoles,allocatePairSpace } from '../Main program/Web/experiments/bridge-region-count.mjs';

function evaluate(groups,edges){
    const n=groups.length,out=groups.map(()=>[]),ins=groups.map(()=>[]);
    for(const [a,b] of edges){out[a].push(b);ins[b].push(a);}
    // Ground truth restricts sampling/scoring only. No target endpoints are supplied.
    const truthPairs=i=>ins[i].flatMap(a=>out[i].flatMap(b=>
        a!==i&&b!==i&&a!==b&&groups[a]!==groups[b]?[[a,b]]:[]));
    const targets=[...groups.keys()].filter(i=>ins[i].length&&out[i].length&&truthPairs(i).length)
       .map(i=>[createHash('sha256').update('anonymous-bridge-v1:'+i).digest('hex'),i])
       .sort().slice(0,64).map(([,i])=>i);
    const modes=['raw','density','size'], budget=50_000;
    const r={masks:targets.length,limited:0,maxVisits:0,maxMs:0,meanUncappedSupport:0,uniformSpaceRecall:0,
        ...Object.fromEntries(modes.map(m=>[m,{recall:0,slots:0,completeRolesInWholeBuckets:0}]))};
    for(const cut of targets){
        const remap=x=>x<cut?x:x-1;
        const visible=groups.filter((_,i)=>i!==cut);
        const graph=edges.filter(([a,b])=>a!==cut&&b!==cut).map(([a,b])=>[remap(a),remap(b)]);
        const start=performance.now(), summary=countRegionalRoles(visible,graph);
        r.maxVisits=Math.max(r.maxVisits,summary.visits);r.maxMs=Math.max(r.maxMs,performance.now()-start);
        if(summary.status==='limited'){r.limited++;continue;}
        // Evaluator oracle: probe truth pairs only AFTER computing coarse scores.
        const incoming=visible.map(()=>new Set()),outgoing=visible.map(()=>new Set());
        for(const [a,b] of graph)if(a!==b){incoming[b].add(a);outgoing[a].add(b);}
        const truth=truthPairs(cut).map(([a,b])=>[remap(a),remap(b)]);
        const supported=truth.filter(([a,b])=>[...outgoing[a]].some(v=>v!==b&&
            [...incoming[v]].some(u=>u!==a&&outgoing[u].has(b))));
        r.meanUncappedSupport+=supported.length/truth.length;
        const key=new Map(summary.regions.map((g,i)=>[g,i])),regions=summary.regions.length;
        const bucket=(a,b)=>key.get(visible[a])*regions+key.get(visible[b]);
        const total=[...summary.scores.keys()].reduce((sum,k)=>sum+
            summary.sizes[Math.floor(k/regions)]*summary.sizes[k%regions],0);
        r.uniformSpaceRecall+=total?supported.length/truth.length*Math.min(1,budget/total):0;
        const pred=new Set(truth.map(([a])=>a)),succ=new Set(truth.map(([,b])=>b));
        for(const mode of modes){
            const {fractions,used}=allocatePairSpace(summary.scores,summary.sizes,budget,mode);
            const p=new Set(),s=new Set();
            for(const [a,b] of supported){
                const chance=fractions.get(bucket(a,b))??0;
                r[mode].recall+=chance/truth.length;
                if(chance===1){p.add(a);s.add(b);}
            }
            r[mode].completeRolesInWholeBuckets+=Number(p.size===pred.size&&s.size===succ.size);
            r[mode].slots+=used;
        }
    }
    r.meanUncappedSupport/=r.masks;r.uniformSpaceRecall/=r.masks;
    for(const mode of modes){r[mode].recall/=r.masks;r[mode].slots/=r.masks;}
    return r;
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
