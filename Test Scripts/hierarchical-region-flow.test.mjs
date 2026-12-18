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

test('absent coarse cells can use directed role evidence without treating unknown as contradicted',()=>{
    const parent = [0,0,1,1,2,2,3,3,4,4];
    // A→V←U→B. Other edges establish visible boundary of both directions.
    const edges = [[0,4,2],[6,4,2],[6,2,2],[8,2,2],[2,8,2],[8,0,2]];
    const x=scoreHierarchicalFlow(parent,edges,{analogy:true});
    const forward=x.candidates.get(2), reverse=x.candidates.get(20);
    assert.equal(forward.parentCount,0);
    assert.equal(forward.backoffScore,forward.degree);
    assert.equal(forward.analogy,0.5); // two visible sources of B, one shares A's destination.
    assert.equal(forward.analogyScore,forward.degree*1.5);
    assert.equal(reverse.analogy,0);
    assert.equal(reverse.analogyScore,reverse.degree);
    const noWitness=scoreHierarchicalFlow(parent,edges.filter(([a,b])=>a!==6||b!==4),{analogy:true});
    assert.equal(noWitness.candidates.get(2).analogy,0);
    const capped=scoreHierarchicalFlow(parent,edges,{analogy:true,budget:8});
    assert.equal(capped.status,'budget-exceeded');
    assert.equal(capped.candidates.size,0);
});
