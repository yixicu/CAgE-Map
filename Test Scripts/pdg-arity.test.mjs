import assert from 'node:assert/strict';
import test from 'node:test';
import { fitArities, deficitPairs, sharedOrSeparate } from './audit-pdg-arity.mjs';
const s=(id,region,rule,inputs=[],outputs=[],feeds=[])=>({id,region,rule,inputs,outputs,feeds});

test('counts slots rather than distinct expression identities; feeds cannot fill inputs',()=>{
  const steps=[s(0,0,'p'),s(1,1,'c',['x','x']),s(2,1,'c',['x'],[],['y'])];
  const schema=new Map([['p',{inputs:0,outputs:1}],['c',{inputs:2,outputs:0}]]);
  assert.deepEqual(deficitPairs(steps,schema,0,1),[{from:0,to:2,score:1}]);
});

test('learns modal arity using separate derivations; unseen rules abstain',()=>{
  const steps=[s(0,0,'p',[],['q','q']),s(1,1,'p',[],['x','x']),
    s(2,2,'p',[],['x']),s(3,3,'p',[],['y']),s(4,0,'c',['q'])];
  assert.deepEqual([...fitArities(steps,new Set([0,1]))],[['p',{inputs:0,outputs:1}]]);
});

test('the same visible observation admits shared and separate missing nodes',()=>{
  const steps=[s(0,0,'p',[],['q','q'],['q']),s(1,1,'c',['q'],[],['z']),s(2,2,'c',['x'])];
  const result=sharedOrSeparate(steps,'q',0);
  assert.deepEqual(result.sharedVisible,result.separateVisible);
  assert.notEqual(result.separateFull[0].outputs[0],result.separateFull[1].inputs[0]);
  assert.equal(result.separateFull[0].outputs.length,2);
  assert.equal(result.separateFull[0].feeds.length,1);
  assert.deepEqual(result.separateVisible[1].feeds,['z']);
});
