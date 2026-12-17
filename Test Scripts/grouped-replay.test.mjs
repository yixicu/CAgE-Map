import assert from 'node:assert/strict';
import test from 'node:test';
import { replayRecordedSteps } from '../Main program/Web/experiments/grouped-replay.mjs';
const step=(inputs,outputs)=>({inputs,outputs});
test('identical pair arcs can mean one conjunction or two alternatives',()=>{
 const conjunct=[step(['A','B'],['C'])], alternatives=[step(['A'],['C']),step(['B'],['C'])];
 assert.deepEqual([...replayRecordedSteps(conjunct,['A'],{mode:'any'}).available],['A','C']);
 assert.deepEqual([...replayRecordedSteps(conjunct,['A']).available],['A']);
 assert.deepEqual([...replayRecordedSteps(alternatives,['A']).available],['A','C']);
 assert.equal(replayRecordedSteps(conjunct,['A','B']).witness.get('C'),0);
});
test('duplicates, unseeded cycles and exhausted budgets have explicit behavior',()=>{
 const rows=[step(['A','A'],['B']),step(['B'],['A']),step(['C'],['D']),step(['D'],['C'])];
 const result=replayRecordedSteps(rows,['A','A']);
 assert.deepEqual([...result.available],['A','B']);
 assert.equal(result.witness.get('B'),0);
 assert.equal(replayRecordedSteps(rows,['A'],{maxVisits:2}).status,'limited');
 assert.equal(replayRecordedSteps(rows,['A'],{maxVisits:2}).available,undefined);
});
test('queue agrees with fixed point on small directed multistep systems',()=>{
 let x=2026;
 const rand=n=>(x=(Math.imul(x,1664525)+1013904223)>>>0)>>>16 & (n-1);
 for(let trial=0;trial<64;trial++){
    const rows=Array.from({length:16},()=>step(Array.from({length:rand(4)},()=>rand(8)),[rand(8),rand(8)]));
    for(const mode of ['any','all']){
       const given=[rand(8)], seen=new Set(given);
       for(let count=-1;count!==seen.size;){
          count=seen.size;
          for(const {inputs,outputs} of rows)
             if(!inputs.length || (mode==='all'?inputs.every(i=>seen.has(i)):inputs.some(i=>seen.has(i))))
                for(const o of outputs) seen.add(o);
       }
       assert.deepEqual(replayRecordedSteps(rows,given,{mode}).available,seen);
    }
 }
});
