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
