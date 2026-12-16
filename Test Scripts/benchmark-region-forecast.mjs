import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {extractProofDependencies,maskBridge,predictSupport} from './metamath-corpus.mjs';
import {readMizar} from './mizar-corpus.mjs';
import {scoreRegionPairs,stitchRegionPairs,shortlistRegionPairs,verifyRegionShortlist} from '../Main program/Web/experiments/region-forecast.mjs';

import {scoreRoleAnalogies} from '../Main program/Web/experiments/region-role-analogy.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const fresh=process.argv.includes('--fresh');
const [physPath,mmPath,mizarDir]=process.argv.slice(2).filter(x=>x!=='--fresh');
if(!physPath||!mmPath) throw Error('Usage: node benchmark-region-forecast.mjs physlib.json set.mm');
const physBytes=readFileSync(physPath), mmBytes=readFileSync(mmPath);
const phys=JSON.parse(physBytes);
const {theorems}=extractProofDependencies(mmBytes.toString('utf8'));
const mmNodes=[...theorems.keys()], known=new Set(mmNodes);
const mmEdges=[...theorems].flatMap(([to,refs])=>refs.filter(n=>known.has(n)).map(n=>[n,to]));

const average=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const percentile=(xs,p)=>[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*p)-1];
function stable(ids,salt){
    return ids.map(id=>[sha(salt+':'+id),id]).sort().map(([,id])=>id);
}
function hit(scores,truth,k){
    const bins=new Map();
    for(const [id,score] of scores){
        const bin=bins.get(score)??[0,0]; bin[0]++; bin[1]+=Number(truth.has(id));bins.set(score,bin);
    }
    let hits=0;
    for(const [, [count,good]] of [...bins].sort(([a],[b])=>b-a)){
        if(k===0) break;const n=Math.min(k,count);hits+=n/count*good;k-=n;
    }
    return hits/truth.size;
}
function orderedBenchmark(nodes,edges,groupOf){
    const groups=[...new Set(nodes.map(groupOf))].sort();
    const groupIndex=new Map(groups.map((g,i)=>[g,i]));
    const lookup=new Map(nodes.map(n=>[n,groupIndex.get(groupOf(n))]));
    const n=groups.length, all=new Map();
    const indices=new Map(nodes.map((node,i)=>[node,i])), nodeRegions=nodes.map(node=>lookup.get(node));
    const raw=edges.map(([a,b])=>[indices.get(a),indices.get(b)]);
    for(const [from,to] of edges){
        const i=lookup.get(from),j=lookup.get(to);
        if(i===undefined||j===undefined) throw Error('Edge outside benchmark');
        if(i===j) continue;
        const k=i*n+j;
        all.set(k,(all.get(k)??0)+1);
    }
    const eligible=[...all].filter(([,n])=>n>=2).map(([k])=>k);
    const foldSize=Math.max(1,Math.floor(eligible.length/10));
    const prior=Array.from({length:5},(_,seed)=>stable(eligible,'ordered-v1:'+seed).slice(0,foldSize));
    const previous=new Set(prior.flat());
    const reserved=stable(eligible.filter(k=>!previous.has(k)),'ordered-unseen-v2');
    const masks=fresh
        ? Array.from({length:Math.min(5,Math.floor(reserved.length/foldSize))},
            (_,i)=>reserved.slice(i*foldSize,(i+1)*foldSize))
        : prior;
    if(!masks.length) throw Error('No fresh folds');
    const runs=[];
    for(const mask of masks){
        const truth=new Set(mask);
        if(!truth.size) throw Error('No eligible pairs');
        const visible=[...all].filter(([k])=>!truth.has(k)).map(([k,w])=>[Math.floor(k/n),k%n,w]);
        const start=performance.now();
        const result=scoreRegionPairs(n,visible);
        const ms=performance.now()-start;
        if(result.status!=='evaluated') throw Error('Benchmark exhausted budget');
        const roleStart=performance.now();
        const role=scoreRoleAnalogies(n,visible.map(([from,to,count])=>({from,to,count})));
        const roleMs=performance.now()-roleStart;
        if(role.limited) throw Error('Role analogy exhausted budget');
        const roleScores=Object.fromEntries(['weighted','binary'].map(kind=>
            [kind,new Map([...role.scores].map(([k,v])=>[k,v[kind]]))]));
        const out=Array(n).fill(0), incoming=Array(n).fill(0);
        for(const [i,j,w] of visible){out[i]+=w;incoming[j]+=w;}
        const visibleRaw=raw.filter(([i,j])=>!truth.has(nodeRegions[i]*n+nodeRegions[j]));
        const t=performance.now(), stitched=stitchRegionPairs(n,nodeRegions,visibleRaw);
        const stitchMs=performance.now()-t;
        if(stitched.status!=='evaluated') throw Error('Stitch benchmark exhausted budget');
        const support=(scores)=>[...truth].filter(k=>scores.has(k)).length/truth.size;
        const zeroOut=[...truth].filter(k=>!out[Math.floor(k/n)]).length/truth.size;
        const zeroIn=[...truth].filter(k=>!incoming[k%n]).length/truth.size;
        const normalized=new Map([...stitched.direct].map(([k,w])=>[k,w/result.degree.get(k)]));
        if([...normalized.values()].some(x=>!Number.isFinite(x))) throw Error('Unexpected stitch outside degree coverage');
        let oriented=0,wins=0,ties=0;
        for(const k of truth){
            const reverse=(k%n)*n+Math.floor(k/n);
            if(all.has(reverse)) continue;
            oriented++;
            const a=result.paths.get(k)??0,b=result.paths.get(reverse)??0;
            wins+=Number(a>b);ties+=Number(a===b);
        }
        const covered=[...truth].filter(k=>result.paths.has(k)).length/truth.size;
        const t1=performance.now();
        const fullDirect=stitchRegionPairs(n,nodeRegions,visibleRaw,{includeInternal:false});
        const fullDirectMs=performance.now()-t1;
        if(fullDirect.status!=='evaluated'||fullDirect.direct.size!==stitched.direct.size||
            [...stitched.direct].some(([k,w])=>fullDirect.direct.get(k)!==w))
            throw Error('Direct-only verification diverged from exact counts');
        const shortlists=[64,256].map(cap=>{
            const t0=performance.now(),selected=shortlistRegionPairs(result,cap);
            const selectedResult=verifyRegionShortlist(n,nodeRegions,visibleRaw,selected);
            const elapsed=performance.now()-t0;
            const restriction=new Map([...stitched.direct].filter(([k])=>selected.has(k)));
            if(selectedResult.status!=='evaluated'||selectedResult.direct.size!==restriction.size||
                [...restriction].some(([k,w])=>selectedResult.direct.get(k)!==w))
                throw Error('Sparse shortlist diverged from exact counts');
            const forecast=new Map(selectedResult.direct);
            // Outdegree×indegree backfill is marked as prior, not stitch evidence.
            // Evidence ranks first; among prior-only candidates the degree score remains monotone.
            for(const k of selected) if(!forecast.has(k))
                forecast.set(k,result.degree.get(k)/(1+result.degree.get(k))*.5);
            return {cap,size:selected.size,coverage:[...truth].filter(k=>selected.has(k)).length/truth.size,
                recall:hit(forecast,truth,truth.size),verifiedRecall:hit(selectedResult.direct,truth,truth.size),
                visits:selectedResult.visits,ms:elapsed};
        });
        runs.push({roleRecall:hit(roleScores.weighted,truth,truth.size),
            binaryRoleRecall:hit(roleScores.binary,truth,truth.size),
            roleCoverage:support(roleScores.weighted),roleVisits:role.visits,roleMs,shortlists,fullDirectMs,fullDirectVisits:fullDirect.visits,hidden:truth.size,degreeRecall:hit(result.degree,truth,truth.size),
            pathRecall:hit(result.paths,truth,truth.size),pathCoverage:covered,
            directionWin:oriented?wins/oriented:null,directionTie:oriented?ties/oriented:null,
            degreeCoverage:support(result.degree),zeroOut,zeroIn,
            directCoverage:support(stitched.direct),internalCoverage:support(stitched.internal),
            directRecall:hit(stitched.direct,truth,truth.size),
            normalizedRecall:hit(normalized,truth,truth.size),
            internalRecall:hit(stitched.internal,truth,truth.size),
            stitchVisits:stitched.visits,stitchMs,visits:result.visits,ms});
    }
    return {nodes:nodes.length,edges:edges.length,regions:n,visibleBeforeMask:all.size,
        folds:masks.length,distinctMasked:new Set(masks.flat()).size,
        shortlist:[0,1].map(i=>{
            const rows=runs.map(r=>r.shortlists[i]);
            return {cap:rows[0].cap,...Object.fromEntries(['size','coverage','recall','verifiedRecall','visits']
                .map(k=>[k,average(rows.map(r=>r[k]))])),p95ms:percentile(rows.map(r=>r.ms),.95)};
        }),
        ...Object.fromEntries(['hidden','degreeRecall','roleRecall','binaryRoleRecall','roleCoverage','roleVisits','pathRecall','pathCoverage','directionWin','directionTie','visits','degreeCoverage','zeroOut','zeroIn','directCoverage','internalCoverage',
            'directRecall','normalizedRecall','internalRecall','stitchVisits','fullDirectVisits']
            .map(k=>[k,average(runs.map(r=>r[k]).filter(x=>x!==null))])),p95ms:percentile(runs.map(r=>r.ms),.95),roleP95ms:percentile(runs.map(r=>r.roleMs),.95),stitchP95ms:percentile(runs.map(r=>r.stitchMs),.95),fullDirectP95ms:percentile(runs.map(r=>r.fullDirectMs),.95)};
}
const modules=new Map(phys.nodes.map(([id,,module])=>[id,module]));
const positions=new Map(mmNodes.map((id,i)=>[id,i]));
const macros={
    physlibDomain:orderedBenchmark([...modules.keys()],phys.edges,id=>modules.get(id).split('.').slice(0,2).join('.')),
    physlibSubdomain:orderedBenchmark([...modules.keys()],phys.edges,id=>modules.get(id).split('.').slice(0,3).join('.')),
    metamathBlocks:orderedBenchmark(mmNodes,mmEdges,id=>Math.floor(positions.get(id)/640)),
};
if(mizarDir){
    const mizar=readMizar(mizarDir);
    macros.mizarArticles=orderedBenchmark([...mizar.nodes.keys()],mizar.edges,id=>mizar.nodes.get(id));
}
const nodes=[...modules.keys()],graph={nodes,edges:phys.edges};
const incoming=new Set(phys.edges.map(([,v])=>v)),outgoing=new Map();
for(const [u,v] of phys.edges){
    const set=outgoing.get(u)??[];set.push(v);outgoing.set(u,set);
}
const hidden=stable(nodes.filter(id=>incoming.has(id)&&outgoing.has(id)),'physics-holdout-v1').slice(0,128);
const anchors=hidden.map(id=>{
    const {visible,answer}=maskBridge(graph,id),anchor=stable(outgoing.get(id),'anchor-v1')[0];
    const t=performance.now(),out=predictSupport(visible,anchor),ms=performance.now()-t;
    if(out.status!=='evaluated') throw Error('Anchored scorer exhausted budget');
    const truth=new Set(answer.incoming);
    return {degree:hit(out.degree,truth,10),twoHop:hit(out.paths,truth,10),
        coverage:Number(out.paths.size>0),candidateRecall:[...truth].filter(id=>out.paths.has(id)).length/truth.size,
        visits:out.visits,ms};
});
console.log(JSON.stringify({split:fresh?'ordered-unseen-v2':'ordered-v1',sha256:{physlib:sha(physBytes),metamath:sha(mmBytes)},macros,
    physlibAnchored:{examples:anchors.length,...Object.fromEntries(['degree','twoHop','coverage','candidateRecall','visits']
        .map(k=>[k,average(anchors.map(r=>r[k]))])),p95ms:percentile(anchors.map(r=>r.ms),.95)}},null,2));
