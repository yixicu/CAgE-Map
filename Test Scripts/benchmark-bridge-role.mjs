import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { parseCards, readCards } from './benchmark-pdeatlas-regional.mjs';
import { readMizar } from './mizar-corpus.mjs';
import { bridgeByParallelPaths } from '../Main program/Web/experiments/anonymous-bridge.mjs';

import { bridgeByRole } from '../Main program/Web/experiments/bridge-role.mjs';
import { endpointCeilings } from './bridge-linear.mjs';

function measure(scores,truth) {
    let hit=0;
    for(const id of truth) hit+=Number(scores.has(id));
    return hit/truth.size;
}
function rank(scores,truth) {
    const bins=new Map();
    for(const [id,s] of scores){
        const row=bins.get(s)??[0,0];
        row[0]++;row[1]+=Number(truth.has(id));bins.set(s,row);
    }
    let left=10,hit=0;
    for(const [, [count,good]] of [...bins].sort(([a],[b])=>b-a)){
        const use=Math.min(count,left);hit+=use*good/count;left-=use;if(!left)break;
    }
    return hit/truth.size;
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
    const r={masks:targets.length,limited:0,plainCoverage:0,roleCoverage:0,unionCoverage:0,
        newMatchedMasks:0,completeRolesPlain:0,completeRolesUnion:0,allPairsUnion:0,roleRecall10:0,
        meanRoleCandidates:0,meanUnionCandidates:0,maxVisits:0,maxMs:0};
    const intact=bridgeByRole(groups,edges,options);
    r.intactRoleCandidates=intact.scores?.size??null;
    for(const i of targets){
        const remap=x=>x<i?x:x-1;
        const truth=new Set(truthPairs(i).map(([a,b])=>remap(a)*(n-1)+remap(b)));
        const graph=edges.filter(([a,b])=>a!==i&&b!==i).map(([a,b])=>[remap(a),remap(b)]);
        const visible=groups.filter((_,j)=>j!==i);
        const plain=bridgeByParallelPaths(visible,graph);
        if(plain.status!=='evaluated') throw Error('Baseline exceeded budget');
        const t=performance.now(), role=bridgeByRole(visible,graph,options);
        r.maxMs=Math.max(r.maxMs,performance.now()-t);r.maxVisits=Math.max(r.maxVisits,role.visits);
        const candidates=role.scores??new Map();
        if(!role.scores)r.limited++;
        const union=new Set([...plain.scores.keys(),...candidates.keys()]);
        const a=measure(plain.scores,truth),b=measure(candidates,truth),c=measure(union,truth);
        r.plainCoverage+=a;r.roleCoverage+=b;r.unionCoverage+=c;r.newMatchedMasks+=Number(a===0&&b>0);
        r.meanRoleCandidates+=candidates.size;r.meanUnionCandidates+=union.size;
        r.completeRolesPlain+=Number(endpointCeilings(n-1,truth,plain.scores.keys()).bothWithTruePartners);
        const complete=endpointCeilings(n-1,truth,union);
        r.completeRolesUnion+=Number(complete.bothWithTruePartners);r.allPairsUnion+=Number(complete.allPairs);
        r.roleRecall10+=rank(candidates,truth);
    }
    for(const k of ['plainCoverage','roleCoverage','unionCoverage','meanRoleCandidates','meanUnionCandidates','roleRecall10'])
        r[k]/=r.masks;
    return r;
}
function idsToIndices(ids,edges){
    const indices=new Map(ids.map((id,i)=>[id,i]));
    return edges.map(([a,b])=>[indices.get(a),indices.get(b)]);
}
const [proofFile,mizarRoot,pdeRoot,fanIn]=process.argv.slice(2);
const options=fanIn===undefined?{}:{maxSharedFanIn:Number(fanIn)};
const phys=JSON.parse(readFileSync(proofFile,'utf8')),mizar=readMizar(mizarRoot),pde=parseCards(readCards(pdeRoot));
console.log(JSON.stringify({
    physlib:evaluate(phys.nodes.map(([,,m])=>m.split('.').slice(0,3).join('.')),
        idsToIndices(phys.nodes.map(([id])=>id),phys.edges)),
    mizar:evaluate([...mizar.nodes.values()],idsToIndices([...mizar.nodes.keys()],mizar.edges)),
    pdeAtlas:evaluate(pde.nodes.map(n=>n.fine),pde.edges.map(e=>[e.from,e.to])),
},null,2));
