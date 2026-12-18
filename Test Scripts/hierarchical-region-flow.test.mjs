import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreHierarchicalFlow } from '../Main program/Web/experiments/hierarchical-region-flow.mjs';

test('only visible same-direction parent evidence lifts an absent fine pair', () => {
    const parent = [0,0,1,1,2,2,3,3];
    const rows = [[0,4,3],[5,2,3],[1,3,20],[3,1,1],[2,6,3],[6,0,3]];
    const x = scoreHierarchicalFlow(parent, rows);
    const ab = x.candidates.get(2), ba = x.candidates.get(16);
    assert.equal(x.status,'complete');
    assert.equal(x.candidates.has(11),false); // 1→3 visible
    assert.equal(ab.parentCount,20);
    assert.equal(ba.parentCount,1);
    assert(ab.score / ab.degree > ba.score / ba.degree);
    // Recompute on a masked block, not on a cached summary.
    const masked = rows.filter(([a,b]) => !(parent[a]===0 && parent[b]===1));
    assert.equal(scoreHierarchicalFlow(parent,masked).candidates.get(2).parentCount,0);
});

test('diagonal fine pairs do not inflate opportunity and zero boundaries do not guess', () => {
    const x = scoreHierarchicalFlow([0,0,1,1,2], [[0,1,3],[1,0,2],[2,0,5]]);
    const v = x.candidates.get(2*5+1);
    assert.equal(v.parentExpected,5*10/10);
    assert(!x.candidates.has(4));
    assert.equal(scoreHierarchicalFlow([0,1,2], [[0,1,3]], {budget:1}).status,'budget-exceeded');
});
