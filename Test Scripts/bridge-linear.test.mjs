import test from 'node:test';
import assert from 'node:assert/strict';
import { bridgeFeatures, dot, fit, evaluate, endpointCeilings } from './bridge-linear.mjs';

test('fixed visible features have no candidate or target identifier input',()=>{
  assert.deepEqual(bridgeFeatures({raw:1,weighted:3,degree:7,hidden:50}),[Math.log(2),Math.log(4),Math.log(8)]);
  assert.equal(dot([2,3,4],[1,0,-1]),-2);
});

test('same-mask fit is deterministic and learns in the expected direction',()=>{
  const supported={truth:1,rows:[[2,0,0],[0,0,0]],labels:[true,false]};
  const unsupported={truth:1,rows:[[9000,0,0]],labels:[false]};
  const a=fit([[supported]]), b=fit([[supported,unsupported]]);
  assert.deepEqual(a,b);
  assert.ok(a.w[0]>0);
  assert.deepEqual(a.w.slice(1),[0,0]);
  assert.deepEqual(a.trainingMasks,[1]);
});

test('tied scores still count true pairs outside the pool and no-hit masks',()=>{
  const r=evaluate([
    {truth:3,rows:[[1,1,1],[1,1,1]],labels:[true,false]},
    {truth:1,rows:[[1,1,1]],labels:[false]},
  ],[0,0,0]).learned;
  assert.equal(r.recall10,1/6);
  assert.equal(r.precision10,1/4);
  assert.equal(r.conditionalRecall10,1);
  assert.equal(r.withinPoolAUC,.5);
  assert.equal(r.missing,1);
});

test('complete role coverage need not imply complete pair coverage',()=>{
  // Endpoint IDs use row-major pairs, with upstream/downstream roles separate.
  const truth=new Set([2,3,6,7]);
  const report=endpointCeilings(4,truth,[2,7]);
  assert.deepEqual(report,{allPairs:false,upstream:true,downstream:true,bothWithTruePartners:true,bothInPool:true});
});

test('wrong partners can cover roles without supporting any true pair',()=>{
  const report=endpointCeilings(4,new Set([3]),[2,7]);
  assert.deepEqual(report,{allPairs:false,upstream:false,downstream:false,bothWithTruePartners:false,bothInPool:true});
});
