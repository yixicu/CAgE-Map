import test from 'node:test';
import assert from 'node:assert/strict';
import { projectMediators, scanCompression } from '../Main program/Web/experiments/mediator-compression.mjs';

test('mask before projection removes only the hidden source of each arc',()=>{
 const x=[{id:'x',up:[0,1,2],down:[3,4]},{id:'y',up:[0],down:[3]}];
 const intact=projectMediators(x);
 assert.equal(intact.arcs.length,6);
 assert.deepEqual(intact.arcs.find(e=>e.from===0&&e.to===3).via,['x','y']);
 assert.deepEqual(projectMediators(x,{masked:new Set(['x'])}).arcs,[{from:0,to:3,via:['y']}]);
});

test('shared mediator is classified as known compression, not a new bridge',()=>{
 const {arcs}=projectMediators([{id:'x',up:[0,1,2],down:[3,4]}]);
 const {groups}=scanCompression(arcs);
 assert.deepEqual(groups,[{up:[0,1,2],down:[3,4],common:['x'],savedArcs:1}]);
});

test('absence of a single common mediator can be explained by distinct visible mediators',()=>{
 const {arcs}=projectMediators([{id:'x',up:[0,1],down:[3,4]},{id:'y',up:[2],down:[3,4]}]);
 assert.deepEqual(scanCompression(arcs).groups,[{up:[0,1,2],down:[3,4],common:[],savedArcs:1}]);
 assert.deepEqual(scanCompression(arcs,{maxVisits:1}),{status:'limited',visits:1});
});
test('bounded screen agrees with brute-force profitable rectangle existence',()=>{
 let rng=523;
 for(let round=0;round<80;round++){
   const edges=[],seen=new Set();
   for(let a=0;a<4;a++)for(let b=4;b<8;b++){
     rng=(Math.imul(rng,1664525)+1013904223)>>>0;
     if((rng>>>29)<4){edges.push({from:a,to:b,via:['known']});seen.add(a*8+b);}
   }
   let exists=false;
   for(let a=1;a<16;a++)for(let b=1;b<16;b++){
     const up=[0,1,2,3].filter(i=>a&(1<<i)),down=[0,1,2,3].filter(i=>b&(1<<i));
     if(up.length*down.length<=up.length+down.length)continue;
     exists||=up.every(i=>down.every(j=>seen.has(i*8+j+4)));
   }
   assert.equal(scanCompression(edges).groups.length>0,exists);
 }
});
