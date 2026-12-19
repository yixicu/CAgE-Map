import test from 'node:test';
import assert from 'node:assert/strict';
import {maskNodes, totalVariation} from './benchmark-batch-region-roles.mjs';

test('whole-node masking drops all incident arcs including internal masked arcs',()=>{
    const graph=maskNodes(['a','x','b','y','c'],
        [[0,1],[1,2],[1,3],[3,4],[4,3],[2,4],[4,0]],new Set([1,3]));
    assert.deepEqual(graph,{regions:['a','b','c'],edges:[[1,2],[2,0]]});
});
test('total variation counts absent truth mass and predicted-only mass',()=>{
    assert.equal(totalVariation(new Map([['a',.25],['b',.75]]),new Map([['a',.5],['c',.5]])),.75);
});
