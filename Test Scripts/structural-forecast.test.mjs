import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fitStructuralForecast} from '../Main program/Web/experiments/structural-forecast.mjs';

function fixture(family,rare=false) {
    const id=s=>family+'-'+s;
    const node=(n,type,region)=>({id:id(n),type,region:id(region)});
    const nodes=[node('a','port','A'),node('b','port','B'),node('m',rare?'bridge-2':'bridge-1','M')];
    for(let i=0;i<3;i++) nodes.push(node('l'+i,rare?'role-2':'role-1','A'),node('r'+i,'target','B'));
    const edge=(n,from,to,kind)=>({id:id(n),from:id(from),to:id(to),kind});
    return {family,nodes,edges:[edge('cue','a','b','context'),edge('in','a','m','input'),
        edge('out','m','b','output'),rare?edge('flow','r1','l1','transfer'):edge('flow','l1','r1','derive')]};
}
const training=()=>[fixture('s1'),fixture('s2'),fixture('s3'),fixture('s4',true),fixture('s5',true)];
function masked(graph,{bridge=true,region=true,cue=false}={}) {
    const m=graph.family+'-m';
    return {...graph,nodes:bridge?graph.nodes.filter(n=>n.id!==m):graph.nodes,
        edges:graph.edges.filter(e=>!(bridge&&(e.from===m||e.to===m)||
            region&&e.id.endsWith('-flow')||cue&&e.kind==='context'))};
}

test('whole-node and whole cross-region relation holdouts score separately',()=>{
    const model=fitStructuralForecast(training());
    const caseGraph=fixture('unseen',true);
    const visible=masked(caseGraph);
    const {regions,bridges}=model.predict(visible);
    assert.deepEqual(regions[0].candidates[0].pattern,['reverse','transfer']);
    assert.deepEqual(bridges[0].candidates[0].pattern,['bridge-2','input','output']);
    assert.deepEqual(bridges[0].ports,['unseen-a','unseen-b']);
    assert.equal(regions[0].candidates[0].familySupport,2);
    assert.deepEqual(model.predict(visible,{baseline:true}).regions[0].candidates[0].pattern,['forward','derive']);
    assert.deepEqual(model.predict(visible,{baseline:true}).bridges[0].candidates[0].pattern,['bridge-1','input','output']);
});

test('no surviving cross-region cue means no forecast; known patterns are not re-proposed',()=>{
    const model=fitStructuralForecast(training());
    const hidden=model.predict(masked(fixture('no-cue',true),{cue:true}));
    assert.equal(hidden.regions.length+hidden.bridges.length,0);
    const full=model.predict(fixture('present',true));
    assert.deepEqual(full.bridges[0].candidates,[]);
    assert.deepEqual(full.regions[0].candidates,[]);
    assert.throws(()=>model.predict(masked(fixture('s4',true))),/family/);
});

test('node-ID changes cannot change scores and a visible unknown role is not a negative',()=>{
    const model=fitStructuralForecast(training());
    const base=masked(fixture('q',true));
    const other={...base,nodes:base.nodes.map(n=>({...n,id:'renamed'+n.id})).reverse(),
        edges:base.edges.map(e=>({...e,from:'renamed'+e.from,to:'renamed'+e.to})).reverse()};
    assert.deepEqual(model.predict(base).regions[0].candidates,model.predict(other).regions[0].candidates);
    const unseen={...base,nodes:base.nodes.map(n=>n.type==='role-2'?{...n,type:'unseen-role'}:n)};
    assert.equal(model.predict(unseen).regions[0].status,'unsupported');
});

test('budget exhaustion does not return a partial forecast as complete',()=>{
    const model=fitStructuralForecast(training());
    const run=model.predict(masked(fixture('unseen',true)),{maxWork:2});
    assert.equal(run.status,'limited');
    assert.equal(run.visits,2);
    assert.deepEqual(run.bridges,[]);
});

test('visible twins cannot establish a shared bridge exists',()=>{
    const complete=fixture('twin',true);
    const removed=masked(complete);
    const noBridge=fixture('twin',true);
    noBridge.nodes=noBridge.nodes.filter(n=>n.id!=='twin-m');
    noBridge.edges=noBridge.edges.filter(e=>e.kind==='context');
    const model=fitStructuralForecast(training());
    assert.deepEqual(model.predict(removed),model.predict(noBridge));
    assert.equal(model.predict(noBridge).bridges[0].status,'candidate');
});

test('ties across equally supported mechanisms remain ambiguous',()=>{
    const examples=[fixture('f1',true),fixture('f2',true),fixture('f3',true),fixture('f4',true)];
    examples[2].nodes[2].type='bridge-3';
    examples[3].nodes[2].type='bridge-3';
    const got=fitStructuralForecast(examples).predict(masked(fixture('u',true))).bridges[0];
    assert.equal(got.status,'ambiguous');
    assert.deepEqual(got.candidates.map(x=>x.familySupport),[2,2]);
});
