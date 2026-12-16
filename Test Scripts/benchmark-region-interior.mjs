import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { extractProofDependencies } from './metamath-corpus.mjs';
import { readMizar } from './mizar-corpus.mjs';
import { parseCards, readCards } from './benchmark-pdeatlas-regional.mjs';
import { summarizeInterior, predictInterior } from '../Main program/Web/experiments/region-interior.mjs';

import { calibrateInterior } from '../Main program/Web/experiments/region-interior-calibration.mjs';

const [physPath,mmPath,mizarPath,pdePath]=process.argv.slice(2);
if(!pdePath) throw Error('Usage: benchmark-region-interior physlib.json set.mm MPTP2078 PDEAtlas');
const phys=JSON.parse(readFileSync(physPath,'utf8'));
const mizar=readMizar(mizarPath),pde=parseCards(readCards(pdePath));
const {theorems}=extractProofDependencies(readFileSync(mmPath,'utf8'));
const mm=[...theorems.keys()];
const toIndices=(nodes,edges)=>{
    const index=new Map(nodes.map((node,i)=>[node,i]));
    return edges.map(([a,b])=>[index.get(a),index.get(b)]);
};
const mmEdges=[...theorems].flatMap(([b,refs])=>refs.filter(a=>theorems.has(a)).map(a=>[a,b]));

function makeExamples(groups,edges) {
    const t=performance.now(), s=summarizeInterior(groups,edges);
    const examples=s.boundary.map((b,i)=>({boundary:b,interior:s.interior[i]}))
        .filter(e=>e.boundary.size>=2);
    return {examples,summaryMs:performance.now()-t};
}
const inputs={
    physlib:makeExamples(phys.nodes.map(([,,module])=>module.split('.').slice(0,3).join('.')),
        toIndices(phys.nodes.map(([id])=>id),phys.edges)),
    metamath:makeExamples(mm.map((_,i)=>Math.floor(i/640)),toIndices(mm,mmEdges)),
    mizar:makeExamples([...mizar.nodes.values()],toIndices([...mizar.nodes.keys()],mizar.edges)),
    pdeAtlas:makeExamples(pde.nodes.map(n=>n.fine),pde.edges.map(e=>[e.from,e.to])),
};

function score(examples,trainingFor) {
    const start=performance.now(),metrics={};
    let noBoundary=0,zeroInternal=0;
    examples.forEach((target,i)=>{
        // The target's interior is not passed to the estimator.
        const p=predictInterior(target.boundary,trainingFor(i));
        noBoundary+=Number(!p.usedBoundary);
        zeroInternal+=Number(!target.interior.logLoad);
        for(const method of ['global','size','boundary']) {
            const m=metrics[method]??={loadMAE:0,rolesTV:0};
            m.loadMAE+=Math.abs(target.interior.logLoad-p[method].logLoad)/examples.length;
            m.rolesTV+=target.interior.roles.reduce((s,x,j)=>s+Math.abs(x-p[method].roles[j]),0)/(2*examples.length);
        }
    });
    return {cases:examples.length,noBoundary,zeroInternal,metrics,elapsedMs:performance.now()-start};
}
function calibrated(examples,external) {
    const start=performance.now(),metrics={};
    let scored=0,scaleSupported=0;
    const folds=Math.min(8,examples.length),calibrationSize=8;
    if(examples.length<=calibrationSize) throw Error('Not enough target regions');
    for(let seed=0;seed<folds;seed++){
        // Deterministic outcome-blind order; fold scores are descriptive, not independent samples.
        const ranked=examples.map((_,i)=>[
            createHash('sha256').update('region-calibration-v1:'+seed+':'+i).digest('hex'),i
        ]).sort();
        const fit=new Set(ranked.slice(0,calibrationSize).map(([,i])=>i));
        const predict=calibrateInterior(external,examples.filter((_,i)=>fit.has(i)));
        for(const [i,target] of examples.entries()){
            if(fit.has(i)) continue;
            scored++;
            if(external.some(e=>e.boundary.size>=target.boundary.size/2&&e.boundary.size<=target.boundary.size*2))
                scaleSupported++;
            for(const [method,p] of Object.entries(predict(target.boundary))) {
                const m=metrics[method]??={loadMAE:0,rolesTV:0};
                m.loadMAE+=Math.abs(target.interior.logLoad-p.logLoad);
                m.rolesTV+=target.interior.roles.reduce((s,x,j)=>s+Math.abs(x-p.roles[j]),0)/2;
            }
        }
    }
    for(const m of Object.values(metrics)) {m.loadMAE/=scored;m.rolesTV/=scored;}
    return {folds,calibrationSize,scored,scaleSupported,metrics,elapsedMs:performance.now()-start};
}

const result={};
for(const [source,{examples,summaryMs}] of Object.entries(inputs)) {
    const external=Object.entries(inputs).filter(([name])=>name!==source).flatMap(([,r])=>r.examples);
    result[source]={summaryMs,within:score(examples,i=>examples.filter((_,j)=>j!==i)),
        external:score(examples,()=>external),calibration:calibrated(examples,external)};
}
console.log(JSON.stringify(result,null,2));
