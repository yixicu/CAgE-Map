import assert from 'node:assert/strict';
import test from 'node:test';
import { bridgeByParallelPaths } from '../Main program/Web/experiments/anonymous-bridge.mjs';
test('finds candidate endpoints without a supplied source, target or middle',()=>{
 const r=bridgeByParallelPaths([0,0,1,2,2],[[0,2],[1,2],[2,3],[2,4],[4,3]]);
 assert.equal(r.status,'evaluated');
 assert.deepEqual(r.scores.get(3),{raw:1,weighted:.25,degree:2});
 assert.equal(r.scores.has(3*5+0),false);
 assert.equal(r.scores.has(2*5+4),false);
 assert.equal(r.scores.size,5);
});
test('three-hop or disconnected halves are not asserted as a two-hop witness',()=>{
 const r=bridgeByParallelPaths([0,0,1,1,2],[[0,2],[3,4],[2,3]]);
 assert.equal(r.scores.has(4),false);
 assert.equal(bridgeByParallelPaths([0,1,2],[[0,1],[1,2]],{maxVisits:1}).status,'limited');
 assert.equal(bridgeByParallelPaths([0,1,2],[[0,1],[1,2]],{maxVisits:1}).scores,undefined);
});
