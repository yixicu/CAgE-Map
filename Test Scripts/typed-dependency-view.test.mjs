import assert from 'node:assert/strict';
import test from 'node:test';
import {projectDependencies, maskDependencyArc} from '../Main program/Web/experiments/typed-dependency-view.mjs';
import {summarizeInterior} from '../Main program/Web/experiments/region-interior.mjs';
const edge=(id,subject,predicate,object,supported=true)=>Object.freeze({subject,predicate,object,supports:supported?[Object.freeze({id})]:[]});

test('mixed storage directions produce one dependency view without changing raw records',()=>{
 const raw=Object.freeze([edge('r',1,'Requires',0),edge('d',1,'Derives',2),
    edge('a',2,'Analogy',0),edge('f',0,'Defines',2),edge('c',0,'Implies',2,false)]);
 const {arcs,excluded}=projectDependencies(raw);
 assert.deepEqual(arcs.map(a=>[a.from,a.to]),[[0,1],[1,2]]);
 assert.equal(arcs[0].evidence[0],raw[0]);
 assert.deepEqual(excluded.map(e=>e.reason),['unsupportedKind','unsupportedKind','noEligibleSupport']);
 assert.deepEqual(summarizeInterior([0,0,0],arcs.map(a=>[a.from,a.to])).interior[0].roles,
    [0,1/3,1/3,1/3]);
 assert.equal(raw[0].subject,1);
});

test('a holdout removes all statements supporting one eligible arc, not its reverse',()=>{
 const raw=[edge('r',1,'Requires',0),edge('d',0,'Derives',1),edge('rev',1,'Derives',0),
    edge('a',0,'Analogy',1)];
 assert.equal(projectDependencies(raw).arcs[0].evidence.length,2);
 assert.deepEqual(maskDependencyArc(raw,0,1).map(x=>x.supports[0].id),['rev','a']);
 assert.deepEqual(projectDependencies(maskDependencyArc(raw,0,1)).arcs.map(a=>[a.from,a.to]),[[1,0]]);
 assert.throws(()=>projectDependencies([{...raw[0],supports:'malformed'}]),/supports/);
});
