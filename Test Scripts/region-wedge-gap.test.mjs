import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreRegionWedgeGaps } from '../Main program/Web/experiments/region-wedge-gap.mjs';

test('a missing stitch is measured against separate upstream and downstream marginals',()=>{
    const g=['A','H','A','B','H','B'], e=[[0,1],[1,2],[3,4],[4,5],[0,5]];
    const h=scoreRegionWedgeGaps(g,e).homes.get('H');
    assert.equal(h.observedWedges,2);
    assert.equal(h.allGap,1);
    assert.equal(h.directGap,.5);
    assert.equal(h.reverseGap,.5);
    assert.deepEqual([...h.up],[['A',.5]]);
    assert.deepEqual([...h.down],[['B',.5]]);
    // Remove the gate, not the wedges; the all-pairs control is unchanged.
    const noGate=scoreRegionWedgeGaps(g,e.slice(0,-1)).homes.get('H');
    assert.equal(noGate.allGap,1);
    assert.equal(noGate.directGap,0);
    assert.equal(noGate.up.size,0);
});
test('duplicates are not additional evidence; budget yields no partial candidate',()=>{
    const g=['A','B','C'],e=[[0,1],[1,2],[0,2]];
    assert.deepEqual(scoreRegionWedgeGaps(g,e).homes,
        scoreRegionWedgeGaps(g,[...e,e[0]]).homes);
    const a=scoreRegionWedgeGaps(g,e,{budget:2});
    assert.equal(a.status,'budget-exceeded');
    assert.equal(a.homes.size,0);
});
