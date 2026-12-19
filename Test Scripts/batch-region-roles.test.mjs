import test from 'node:test';
import assert from 'node:assert/strict';
import {maskNodes, totalVariation, clusterRemainder} from './benchmark-batch-region-roles.mjs';

test('whole-node masking drops all incident arcs including internal masked arcs',()=>{
    const graph=maskNodes(['a','x','b','y','c'],
        [[0,1],[1,2],[1,3],[3,4],[4,3],[2,4],[4,0]],new Set([1,3]));
    assert.deepEqual(graph,{regions:['a','b','c'],edges:[[1,2],[2,0]]});
});
test('total variation counts absent truth mass and predicted-only mass',()=>{
    assert.equal(totalVariation(new Map([['a',.25],['b',.75]]),new Map([['a',.5],['c',.5]])),.75);
});

test('blocked order preserves seed targets, exact nested budgets and within-home order',()=>{
    const g=['A','B','A','C','B','C','C'];
    const order=[6,1,4,3,0,2,5];
    const block=clusterRemainder(g,order,2,['A','C','B']);
    assert.deepEqual(block,[6,1,0,2,3,5,4]);
    assert.deepEqual(block.slice(0,4),[6,1,0,2]);
    assert.deepEqual(block.slice(0,5),[6,1,0,2,3]);
});
