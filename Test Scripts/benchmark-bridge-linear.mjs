import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { parseCards, readCards } from './benchmark-pdeatlas-regional.mjs';
import { readMizar } from './mizar-corpus.mjs';
import { bridgeByParallelPaths } from '../Main program/Web/experiments/anonymous-bridge.mjs';

import {bridgeFeatures,endpointCeilings,evaluate,fit} from './bridge-linear.mjs';

function collect(groups,edges){
  const n=groups.length, outs=groups.map(()=>new Set()), ins=groups.map(()=>new Set());
  for(const [a,b] of edges) if(a!==b){outs[a].add(b);ins[b].add(a);}
  const pairs=i=>[...ins[i]].flatMap(a=>[...outs[i]].filter(b=>a!==b&&groups[a]!==groups[b]).map(b=>[a,b]));
  const targets=[...groups.keys()].filter(i=>ins[i].size&&outs[i].size&&pairs(i).length)
    .map(i=>[createHash('sha256').update('anonymous-bridge-v1:'+i).digest('hex'),i]).sort().slice(0,64);
  return targets.map(([,i])=>{
    const remap=x=>x<i?x:x-1;
    const truth=new Set(pairs(i).map(([a,b])=>remap(a)*(n-1)+remap(b)));
    const visible=groups.filter((_,j)=>j!==i);
    const graph=edges.filter(([a,b])=>a!==i&&b!==i).map(([a,b])=>[remap(a),remap(b)]);
    const start=performance.now();
    const {status,scores,visits}=bridgeByParallelPaths(visible,graph);
    if(status!=='evaluated') throw Error('budget');
    const generationMs=performance.now()-start;
    const featureStart=performance.now();
    const labels=[],rows=[];
    for(const [id,v] of scores){
      labels.push(truth.has(id));
      rows.push(bridgeFeatures(v));
    }
    const featureMs=performance.now()-featureStart;
    return {truth:truth.size,rows,labels,visits,generationMs,featureMs,ceilings:endpointCeilings(n-1,truth,scores.keys())};
  });
}
function idsToIndices(ids,edges){
    const indices=new Map(ids.map((id,i)=>[id,i]));
    return edges.map(([a,b])=>[indices.get(a),indices.get(b)]);
}
const [proofFile,mizarRoot,pdeRoot]=process.argv.slice(2);
const phys=JSON.parse(readFileSync(proofFile,'utf8')),mizar=readMizar(mizarRoot),pde=parseCards(readCards(pdeRoot));
const corpora={
    physlib:collect(phys.nodes.map(([,,m])=>m.split('.').slice(0,3).join('.')),
        idsToIndices(phys.nodes.map(([id])=>id),phys.edges)),
    mizar:collect([...mizar.nodes.values()],idsToIndices([...mizar.nodes.keys()],mizar.edges)),
    pdeAtlas:collect(pde.nodes.map(n=>n.fine),pde.edges.map(e=>[e.from,e.to])),
};
const results={};
for(const [name,cases] of Object.entries(corpora)){
    const train=Object.keys(corpora).filter(n=>n!==name);
    const model=fit(train.map(n=>corpora[n]));
    const ceilings=Object.fromEntries(Object.keys(cases[0].ceilings).map(k=>[k,cases.filter(c=>c.ceilings[k]).length]));
    results[name]={train,...model,ceilings,heldOutMasks:cases.length,
        maxVisits:Math.max(...cases.map(c=>c.visits)),
        generationMs:cases.reduce((t,c)=>t+c.generationMs,0),
        featureMs:cases.reduce((t,c)=>t+c.featureMs,0),
        scores:evaluate(cases,model.w)};

}
console.log(JSON.stringify(results,null,2));
