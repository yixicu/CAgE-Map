import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { parseCards, readCards } from './benchmark-pdeatlas-regional.mjs';
import { readMizar } from './mizar-corpus.mjs';
import { proposeBridgeGroups } from '../Main program/Web/experiments/bridge-groups.mjs';

function quality(row,pre,post) {
    const I=row.up.filter(x=>pre.has(x)).length,O=row.down.filter(x=>post.has(x)).length;
    const precisionIn=I/row.up.length,precisionOut=O/row.down.length,recallIn=I/pre.size,recallOut=O/post.size;
    const a=2*I/(row.up.length+pre.size), b=2*O/(row.down.length+post.size);
    return {f:a&&b?2*a*b/(a+b):0,precisionIn,precisionOut,recallIn,recallOut,
        exact:precisionIn===1&&precisionOut===1&&recallIn===1&&recallOut===1,
        over:recallIn===1&&recallOut===1&&(precisionIn<1||precisionOut<1)};
}
function evaluate(groups,edges){
    const n=groups.length,out=groups.map(()=>[]),ins=groups.map(()=>[]);
    for(const [a,b] of edges){out[a].push(b);ins[b].push(a);}
    // Ground truth restricts sampling/scoring only. No target endpoints are supplied.
    const truthPairs=i=>ins[i].flatMap(a=>out[i].flatMap(b=>
        a!==i&&b!==i&&a!==b&&groups[a]!==groups[b]?[[a,b]]:[]));
    const targets=[...groups.keys()].filter(i=>ins[i].length&&out[i].length&&truthPairs(i).length)
       .map(i=>[createHash('sha256').update('anonymous-bridge-v1:'+i).digest('hex'),i])
       .sort().slice(0,64).map(([,i])=>i);

    const modes=['peers','merged'],r={masks:targets.length,limited:0,maxVisits:0,maxMs:0};
    for(const mode of modes)r[mode]={meanCount:0,intactCount:0,maxF10:0,maxFOracle:0,
        exact10:0,exactOracle:0,over10:0,overOracle:0,exactMultiOracle:0,
        firstPrecisionIn:0,firstPrecisionOut:0,firstRecallIn:0,firstRecallOut:0};
    const intact=proposeBridgeGroups(groups,edges);
    for(const mode of modes)r[mode].intactCount=intact[mode]?.length??null;
    for(const cut of targets){
        const remap=x=>x<cut?x:x-1;
        const pre=new Set(ins[cut].filter(i=>i!==cut).map(remap));
        const post=new Set(out[cut].filter(i=>i!==cut).map(remap));
        const graph=edges.filter(([a,b])=>a!==cut&&b!==cut).map(([a,b])=>[remap(a),remap(b)]);
        const visible=groups.filter((_,i)=>i!==cut),start=performance.now();
        const scores=proposeBridgeGroups(visible,graph);
        r.maxVisits=Math.max(r.maxVisits,scores.visits);r.maxMs=Math.max(r.maxMs,performance.now()-start);
        if(scores.status==='limited'){r.limited++;continue;}
        for(const mode of modes){
            const s=r[mode],q=scores[mode].map(row=>quality(row,pre,post)),top=q.slice(0,10);
            s.meanCount+=q.length;
            const best=rows=>rows.reduce((x,y)=>Math.max(x,y.f),0);
            s.maxF10+=best(top);s.maxFOracle+=best(q);
            const full=q.some(x=>x.exact);
            s.exact10+=Number(top.some(x=>x.exact));s.exactOracle+=Number(full);
            s.exactMultiOracle+=Number(full&&pre.size+post.size>2);
            s.over10+=Number(top.some(x=>x.over));s.overOracle+=Number(q.some(x=>x.over));
            s.firstPrecisionIn+=q[0]?.precisionIn??0;s.firstPrecisionOut+=q[0]?.precisionOut??0;
            s.firstRecallIn+=q[0]?.recallIn??0;s.firstRecallOut+=q[0]?.recallOut??0;
        }
    }
    for(const mode of modes)for(const k of ['meanCount','maxF10','maxFOracle','firstPrecisionIn','firstPrecisionOut','firstRecallIn','firstRecallOut'])
        r[mode][k]/=r.masks;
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
