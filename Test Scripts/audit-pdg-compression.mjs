import { performance } from 'node:perf_hooks';
import { readPinnedPdg } from './benchmark-pdg-bridge.mjs';
import { projectMediators,scanCompression } from '../Main program/Web/experiments/mediator-compression.mjs';

const json=readPinnedPdg(process.argv[2]);

function inspect(globalIdentity){
const start=performance.now(),source=new Map(),steps=[];
for(const [region,derivation] of Object.entries(json.derivations))for(const step of Object.values(derivation.steps)){
    const i=steps.length;
    steps.push({region,declared:step.inputs.length===0});
    for(const [side,ids] of [['down',step.inputs],['up',step.outputs]])for(const local of ids){
        const id=globalIdentity?json['expr local to global'][local]:local;
        if(!id)throw Error('Missing expression identity');
        if(!source.has(id))source.set(id,{id,up:[],down:[]});
        source.get(id)[side].push(i);
    }
}
const records=[...source.values()];
const distinct=(a,b)=>steps[a].region!==steps[b].region;
const eligible=(a,b)=>!steps[a].declared&&distinct(a,b);
function audit(allowPair){
    const p=projectMediators(records,{allowPair}), result=scanCompression(p.arcs);
    if(p.status!=='evaluated'||result.status!=='evaluated')throw Error('Audit budget exhausted');
    return {arcs:p.arcs.length,compressible:result.groups.length,
        common:result.groups.filter(g=>g.common.length).length,projectionVisits:p.visits,scanVisits:result.visits,
        shape32:result.groups.filter(g=>g.down.length===2).length,
        shape23:result.groups.filter(g=>g.up.length===2).length};
}
const intact=projectMediators(records,{allowPair:eligible});
let masks=0,truePairs=0,disappear=0,remainingIndependent=0;
for(const {id,up,down} of records){
    const keys=new Set(up.flatMap(a=>down.filter(b=>eligible(a,b)).map(b=>a*steps.length+b)));
    if(!keys.size)continue;
    masks++;truePairs+=keys.size;
    const after=projectMediators(records,{allowPair:eligible,masked:new Set([id])});
    const index=new Map(after.arcs.map(e=>[e.from*steps.length+e.to,e.via]));
    for(const e of intact.arcs){
        const key=e.from*steps.length+e.to,wanted=e.via.filter(x=>x!==id),observed=index.get(key)??[];
        if(wanted.join()!==observed.join())throw Error('Projection carried incorrect support through mask');
        if(keys.has(key)){
            if(observed.length)remainingIndependent++;
            else disappear++;
        }
    }
}
return {steps:steps.length,all:audit(()=>true),withoutDeclarations:audit(a=>!steps[a].declared),
    crossDerivation:audit(eligible),maskAudit:{masks,truePairs,disappear,remainingIndependent},
    elapsedMs:performance.now()-start};
}
console.log(JSON.stringify({globalIdentity:inspect(true),localIdentityControl:inspect(false)},null,2));
