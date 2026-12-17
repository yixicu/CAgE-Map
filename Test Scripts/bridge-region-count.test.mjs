import test from 'node:test';
import assert from 'node:assert/strict';
import { countRegionalRoles, allocatePairSpace } from '../Main program/Web/experiments/bridge-region-count.mjs';
import { bridgeByRole } from '../Main program/Web/experiments/bridge-role.mjs';

test('exact coarse counts equal summing the fine distinct-witness scores',()=>{
 const g=['A','B','A','C','B','C'];
 let rng=32;
 for(let i=0;i<64;i++){
   const e=[];
   for(let a=0;a<g.length;a++)for(let b=0;b<g.length;b++){
    rng=(Math.imul(rng,1664525)+1013904223)>>>0;
    if(rng>>>29<4)e.push([a,b],[a,b]);
   }
   for(const maxSharedFanIn of [1,3,Infinity]){
     const fine=bridgeByRole(g,e,{maxSharedFanIn});
     const coarse=countRegionalRoles(g,e,{maxSharedFanIn});
     const oracle=new Map();
     for(const [k,v] of fine.scores){
       const a=coarse.regions.indexOf(g[Math.floor(k/g.length)]);
       const b=coarse.regions.indexOf(g[k%g.length]);
       const key=a*coarse.regions.length+b;
       oracle.set(key,(oracle.get(key)??0)+v);
     }
     assert.deepEqual(coarse.scores,oracle);
   }
 }
});
test('budget overflow exposes no partial map',()=>{
 assert.deepEqual(countRegionalRoles(['A','B'],[[0,1]],{maxVisits:2}),{status:'limited',visits:2});
});
test('fractional last bucket charges exactly the same slot budget',()=>{
 const scores=new Map([[1,7],[2,3]]);
 const r=allocatePairSpace(scores,[2,2,3],5,'raw');
 assert.equal(r.used,5);
 assert.deepEqual(r.fractions,new Map([[1,1],[2,1/6]]));
});
