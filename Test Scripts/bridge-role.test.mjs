import test from 'node:test';
import assert from 'node:assert/strict';
import { bridgeByRole } from '../Main program/Web/experiments/bridge-role.mjs';
import { bridgeByParallelPaths } from '../Main program/Web/experiments/anonymous-bridge.mjs';

test('shared dependent can suggest an endpoint without a forward path',()=>{
 const groups=['A','B','B','B'], edges=[[0,2],[1,2],[1,3]];
 assert.equal(bridgeByParallelPaths(groups,edges).scores.size,0);
 assert.deepEqual([...bridgeByRole(groups,edges).scores],[[3,1]]);
});
test('direct edges and repetition do not inflate analogue witness count',()=>{
 const groups=['A','B','B','B'],edges=[[0,2],[1,2],[1,3],[0,3],[0,2],[1,1]];
 assert.equal(bridgeByRole(groups,edges).scores.get(3),1);
});
test('budget exhaustion publishes no partial score',()=>{
 assert.deepEqual(bridgeByRole(['A','B','B','B'],[[0,2],[1,2],[1,3]],{maxVisits:4}),{status:'limited',visits:4});
});
test('sparse counts agree with an independent four-node exhaustive oracle',()=>{
 const n=6,groups=[0,1,0,1,2,2];
 let rng=91;
 for(let seed=0;seed<24;seed++){
  const edges=[],a=Array.from({length:n},()=>Array(n).fill(false));
  for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(i!==j){rng=(Math.imul(rng,1664525)+1013904223)>>>0;if((rng>>>29)<3){edges.push([i,j]);a[i][j]=true;}}
  for(const maxSharedFanIn of [2,Infinity]){
   const want=new Map();
   for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(groups[i]!==groups[j])
     for(let u=0;u<n;u++)for(let v=0;v<n;v++)if(new Set([i,j,u,v]).size===4&&a[i][v]&&a[u][v]&&a[u][j]&&a.filter(row=>row[v]).length<=maxSharedFanIn)
       want.set(i*n+j,(want.get(i*n+j)??0)+1);
   assert.deepEqual(bridgeByRole(groups,edges,{maxSharedFanIn}).scores,want);
  }
 }
});
