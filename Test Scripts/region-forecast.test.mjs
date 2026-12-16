import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scoreRegionPairs} from '../Main program/Web/experiments/region-forecast.mjs';

test('directed regional paths rank every supported missing pair, not a supplied target',()=>{
    const result=scoreRegionPairs(5,[[0,1,3],[1,2,2],[1,3,2],[3,4,1],[0,3,1]]);
    assert.equal(result.status,'evaluated');
    assert(result.paths.get(2)>0); // 0 -> 2
    assert(!result.paths.has(10)); // not 2 -> 0
    assert(!result.paths.has(3)); // 0 -> 3 already visible
    assert(result.paths.get(4)>0);
    assert.equal(result.degree.get(2),8);
});

test('a reversed path is not a forward cue and budgets fail closed',()=>{
    const data=[[2,1,2],[1,0,3]];
    assert.notEqual(scoreRegionPairs(3,data).paths.get(6),undefined);
    assert(!scoreRegionPairs(3,data).paths.has(2));
    assert.deepEqual(scoreRegionPairs(3,data,{maxVisits:1}),
        {status:'limited',visits:1,paths:new Map(),degree:new Map()});
    assert.throws(()=>scoreRegionPairs(3,[[0,1,1],[0,1,3]]),/duplicate/);
});

test('Mizar adapter uses named theorem premises, not all formulas or self references',async()=>{
    const {parseBushyPremises}=await import('./mizar-corpus.mjs');
    assert.deepEqual(parseBushyPremises([
        '% comment', 'fof(t3_sample, conjecture, symbolic).', 'fof(t2_sample, axiom, symbolic).',
        'fof(d1_sample, axiom, symbolic).','fof(t2_sample, axiom, symbolic).'
    ].join('\n'),'t3_sample'),['t2_sample']);
    assert.throws(()=>parseBushyPremises('fof(t2_sample, conjecture, x).','t3_sample'),/conjecture/);
});

test('identical regional counts distinguish no connection, common middle and internal directed stitch',async()=>{
    const {stitchRegionPairs}=await import('../Main program/Web/experiments/region-forecast.mjs');
    const groups=[0,1,1,2], key=2, size=3;
    const agree=stitchRegionPairs(size,groups,[[0,1],[1,3]]);
    const separate=stitchRegionPairs(size,groups,[[0,1],[2,3]]);
    const inside=stitchRegionPairs(size,groups,[[0,1],[2,3],[1,2]]);
    const backwards=stitchRegionPairs(size,groups,[[0,1],[2,3],[2,1]]);
    assert.deepEqual([agree,separate,inside,backwards].map(x=>[x.direct.get(key)??0,x.internal.get(key)??0]),
        [[1,0],[0,0],[0,1],[0,0]]);
});

test('bounded stitch search suppresses observed pairs and refuses an incomplete result',async()=>{
    const {stitchRegionPairs}=await import('../Main program/Web/experiments/region-forecast.mjs');
    const args=[3,[0,1,2],[[0,1],[1,2],[0,2]]];
    assert.equal(stitchRegionPairs(...args).direct.has(2),false);
    assert.deepEqual(stitchRegionPairs(...args,{maxVisits:1}),
        {status:'limited',visits:1,direct:new Map(),internal:new Map()});
});

test('shortlisting preserves ties without using region IDs to fill the cap',async()=>{
    const {shortlistRegionPairs}=await import('../Main program/Web/experiments/region-forecast.mjs');
    const scores={degree:new Map([[1,10],[2,8],[3,8],[4,2]]),paths:new Map([[4,1]])};
    assert.deepEqual([...shortlistRegionPairs(scores,3)].sort(),[1,4]);
    assert.deepEqual([...shortlistRegionPairs(scores,4)].sort(),[1,2,3,4]);
});

test('shortlist verification is exact for selected pairs and does not label unselected pairs',async()=>{
    const {stitchRegionPairs,verifyRegionShortlist}=await import('../Main program/Web/experiments/region-forecast.mjs');
    let seed=8;
    for(let run=0;run<48;run++){
        const n=15,size=5,groups=Array.from({length:n},(_,i)=>i%size),edges=[];
        for(let i=0;i<n;i++) for(let j=i+1;j<n;j++){
            seed=(Math.imul(seed,1664525)+1013904223)>>>0;
            if((seed>>>24)<64) edges.push([i,j]);
        }
        const selected=new Set([1,2,3,8,9,14,16,20]);
        const full=stitchRegionPairs(size,groups,edges);
        const fast=verifyRegionShortlist(size,groups,edges,selected);
        assert.equal(fast.status,'evaluated');
        assert.deepEqual(fast.direct,new Map([...full.direct].filter(([k])=>selected.has(k))));
    }
    assert.equal(verifyRegionShortlist(3,[0,1,2],[[0,1],[1,2]],new Set([2]),{maxVisits:1}).status,'limited');
});
