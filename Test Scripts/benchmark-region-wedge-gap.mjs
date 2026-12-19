import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {readMizar} from './mizar-corpus.mjs';
import {parseCards,readCards} from './benchmark-pdeatlas-regional.mjs';
import {scoreRegionWedgeGaps} from '../Main program/Web/experiments/region-wedge-gap.mjs';

const [physPath,mizarPath,pdePath] = process.argv.slice(2);
if(!pdePath)throw Error('Usage: benchmark-region-wedge-gap physlib.json MPTP2078 PDEAtlas');
const phys=JSON.parse(readFileSync(physPath,'utf8'));
const mizar=readMizar(mizarPath),pde=parseCards(readCards(pdePath));
const indexed=(nodes,edges)=>{
    const ids=new Map(nodes.map((x,i)=>[x,i]));
    return edges.map(([a,b])=>[ids.get(a),ids.get(b)]);
};
const stable=(ids,seed)=>ids.map(i=>[createHash('sha256').update(seed+':'+i).digest('hex'),i])
    .sort().map(([,i])=>i);
const fields=['population','bridges','unfiltered','gated','reversedGate'];
function hit(scores,target,field,k) {
    const v=scores.get(target)?.[field];
    if(!v)return 0;
    let higher=0,equal=0;
    for(const h of scores.values()) {
        if(Math.abs(h[field]-v)<1e-12)equal++;
        else if(h[field]>v)higher++;
    }
    return Math.max(0,Math.min(1,(k-higher)/equal));
}
function evaluate(g,edges) {
    const pre=g.map(()=>new Set()),post=g.map(()=>new Set());
    for(const [a,b] of edges)if(a!==b){pre[b].add(a);post[a].add(b);}
    const eligible=g.map((_,i)=>i).filter(i=>pre[i].size&&post[i].size&&
        new Set([...pre[i],...post[i]].map(j=>g[j])).size>1);
    const old=new Set(stable(eligible,'anonymous-bridge-v1').slice(0,64));
    const replay=stable(eligible.filter(i=>!old.has(i)),'bridge-region-role-v1').slice(0,64);
    const neither=new Set([...old,...replay]);
    const fresh=stable(eligible.filter(i=>!neither.has(i)),'region-wedge-gap-v1').slice(0,64);
    const intact=scoreRegionWedgeGaps(g,edges);
    if(intact.status!=='complete')throw Error('Intact baseline did not complete');
    return Object.fromEntries([['replay',replay],['fresh',fresh]].map(([label,masks])=>{
        const r={masks:masks.length,complete:0,maxVisits:0,maxMs:0,aboveIntact:0,belowIntact:0,
            intactPositive:[...intact.homes.values()].filter(x=>x.gated>0).length,
            regions:intact.homes.size,recall:Object.fromEntries(fields.map(x=>[x,[0,0,0]]))};
        for(const cut of masks) {
            const remap=i=>i-(i>cut);
            const regions=g.filter((_,i)=>i!==cut);
            const visible=edges.filter(([a,b])=>a!==cut&&b!==cut).map(([a,b])=>[remap(a),remap(b)]);
            const t=performance.now(),result=scoreRegionWedgeGaps(regions,visible);
            r.maxMs=Math.max(r.maxMs,performance.now()-t);r.maxVisits=Math.max(r.maxVisits,result.visits);
            if(result.status!=='complete')continue;
            r.complete++;
            // Only the evaluator uses the erased node's region and intact graph.
            const target=g[cut];
            const delta=(result.homes.get(target)?.gated??0)-(intact.homes.get(target)?.gated??0);
            r.aboveIntact+=Number(delta>1e-10);r.belowIntact+=Number(delta < -1e-10);
            for(const field of fields) for(const [i,k] of [1,5,10].entries())
                r.recall[field][i]+=hit(result.homes,target,field,k)/masks.length;
        }
        return [label,r];
    }));
}
console.log(JSON.stringify({
    physlib:evaluate(phys.nodes.map(([,,m])=>m.split('.').slice(0,3).join('.')),
        indexed(phys.nodes.map(([id])=>id),phys.edges)),
    mizar:evaluate([...mizar.nodes.values()],indexed([...mizar.nodes.keys()],mizar.edges)),
    pdeAtlas:evaluate(pde.nodes.map(x=>x.chapter+':'+x.fine),pde.edges.map(e=>[e.from,e.to]))
},null,2));
