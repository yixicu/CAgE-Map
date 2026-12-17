import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { readPinnedPdg } from './benchmark-pdg-bridge.mjs';
import { replayRecordedSteps } from '../Main program/Web/experiments/grouped-replay.mjs';

const source=readPinnedPdg(process.argv[2]),start=performance.now();
const totals={derivations:0,steps:0,cases:0,affectedCases:0,affectedDerivations:0,
    outputProbes:0,anyReachable:0,allReplayable:0,extra:0,maxVisits:0};
let lorentz=[];
for(const [id,derivation] of Object.entries(source.derivations)){
    // Scope IDs to each derivation: a shared formula identity is not a license to import proofs.
    const steps=Object.values(derivation.steps).map(s=>({inputs:s.inputs,outputs:s.outputs}));
    totals.derivations++; totals.steps+=steps.length;
    const initial=new Set(steps.filter(s=>!s.inputs.length).flatMap(s=>s.outputs));
    const ordered=steps.filter(s=>s.inputs.length);
    const inputs=new Set(ordered.flatMap(s=>s.inputs)),outputs=new Set(ordered.flatMap(s=>s.outputs));
    for(const input of inputs) if(!outputs.has(input)) initial.add(input);
    // Feeds are fixed background parameters, not replay obligations in this audit.
    const targets=[...outputs].filter(x=>!initial.has(x));
    const complete=replayAll(ordered,initial).available;
    assert.ok(targets.every(x=>complete.has(x)));
    let affected=false;
    for(const held of [...initial].filter(x=>inputs.has(x))){
        const seeds=[...initial].filter(x=>x!==held);
        const pair=replayRecordedSteps(ordered,seeds,{mode:'any'});
        const grouped=replayAll(ordered,seeds);
        assert.equal(pair.status,'evaluated');
        assert.ok([...grouped.available].every(x=>pair.available.has(x)));
        const p=targets.filter(x=>pair.available.has(x)).length;
        const g=targets.filter(x=>grouped.available.has(x)).length;
        totals.cases++; totals.outputProbes+=targets.length;
        totals.anyReachable+=p;totals.allReplayable+=g;totals.extra+=p-g;
        totals.affectedCases+=Number(p>g);affected||=p>g;
        totals.maxVisits=Math.max(totals.maxVisits,pair.visits,grouped.visits);
        if(id==='551770') lorentz.push({targets:targets.length,pair:p,grouped:g});
    }
    totals.affectedDerivations+=Number(affected);
}
function replayAll(steps,seeds){
    const r=replayRecordedSteps(steps,seeds);
    assert.equal(r.status,'evaluated');
    return r;
}
console.log(JSON.stringify({...totals,lorentz,elapsedMs:performance.now()-start},null,2));
