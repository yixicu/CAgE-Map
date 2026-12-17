import test from 'node:test';
import assert from 'node:assert/strict';
import { topBoundaryPairs, boundaryWeights } from '../Main program/Web/experiments/bridge-boundary.mjs';

test('boundary weights use visible directed cross-region degree, deduplicated',()=>{
 const r=boundaryWeights(['A','B','A'],[[0,1],[0,1],[0,2],[2,2]]);
 assert.deepEqual(r.crossOut,[2,1,1]);
 assert.deepEqual(r.crossIn,[1,2,1]);
 assert.deepEqual(r.out,[3,1,1]);
 assert.deepEqual(r.in,[1,2,2]);
});

test('bounded heap matches exact sorted product scores and never repeats a pair',()=>{
 const groups=[0,1,0,2,1,2],x=[2,5,3,0,1,4],y=[2,5,1,7,1,2];
 const priors=new Map([[1,2],[2,1],[3,.5],[5,3],[7,1]]);
 const expected=[];
 for(let a=0;a<groups.length;a++)for(let b=0;b<groups.length;b++){
   const p=priors.get(groups[a]*3+groups[b]);
   if(p)expected.push(p*x[a]*y[b]);
 }
 expected.sort((a,b)=>b-a);
 for(const k of [0,1,4,11,99]){
   const rows=topBoundaryPairs(groups,3,priors,x,y,k,17).rows;
   assert.deepEqual(rows.map(x=>x.score),expected.slice(0,k));
   assert.equal(rows.length,new Set(rows.map(x=>x.a*groups.length+x.b)).size);
 }
});
test('lazy expansion agrees with exhaustive control on seeded partitioned inputs',()=>{
 const groups=[0,1,2,0,1,2,0,1,2,0];
 let rng=85;
 const next=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng>>>28;};
 for(let i=0;i<40;i++){
    const x=groups.map(next),y=groups.map(next),priors=new Map();
    for(let g=0;g<3;g++)for(let h=0;h<3;h++){const w=next();if(g!==h&&w)priors.set(g*3+h,w);}
    const scores=groups.flatMap((g,a)=>groups.flatMap((h,b)=>priors.has(g*3+h)?[x[a]*y[b]*priors.get(g*3+h)]:[]))
      .sort((a,b)=>b-a).slice(0,20);
    const r=topBoundaryPairs(groups,3,priors,x,y,20,i);
    assert.deepEqual(r.rows.map(x=>x.score),scores);
    assert.ok(r.pushes<=priors.size+2*r.rows.length);
 }
});
