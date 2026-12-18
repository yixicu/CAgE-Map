import test from 'node:test';
import assert from 'node:assert/strict';
import { extractProofDependencies } from './metamath-corpus.mjs';
import { mineTracePairs, traceRank } from './proof-trace-windows.mjs';

test('trace preserves repeated assertions but omits hypotheses and saved references', () => {
    const source='$c wff |- $. $v x $. fx $f wff x $. term $a wff x $. ax $a |- x $. ' +
        'comp $p |- x $= ( term ax ) ABBZDC $. plain $p |- x $= fx comp comp ax $.';
    const g = extractProofDependencies(source,{trace:true});
    assert.deepEqual(g.traces.get('comp'),['term','term','ax']);
    assert.deepEqual(g.traces.get('plain'),['comp','comp','ax']);
    assert.deepEqual(g.theorems.get('comp'),['term','ax']);
    assert.deepEqual([...g.provable],['ax','comp','plain']);
    assert.equal(extractProofDependencies(source).traces,undefined);
});

test('window indexing respects order, type filter, duplicate windows, and occurrence cap', () => {
    const rows = [[1,2,1,2], [1,2], [2,1], [1,2]];
    const opts = {width:2,maxFanout:2};
    const filtered = mineTracePairs(rows, new Set([8]), opts);
    assert.equal(filtered.pairs.length,0);
    const full = mineTracePairs(rows,new Set(),opts);
    assert.equal(full.droppedWindows,1); // [1,2] has three distinct consumers.
    assert.deepEqual(full.pairs,[{a:0,b:2,count:1,weight:1}]);
    assert.deepEqual(traceRank(full,0,2,'count'),[1,1]);
    assert.equal(traceRank(full,1,3,'count'),null);
    const cut = mineTracePairs(rows,new Set(),{...opts,budget:5});
    assert.equal(cut.status,'budget-exceeded');
    assert.deepEqual(cut.pairs,[]);
});

test('bounded index matches all-pairs reference with three marker filters', () => {
    let state = 51;
    const rand = k => ((state = (state * 1664525 + 1013904223) >>> 0) >>> 16) % k;
    for (let f = 0; f < 60; f++) {
        const rows = Array.from({length:12}, () => Array.from({length:rand(12)}, () => rand(4)));
        const width = 1 + rand(4), maxFanout = 2 + rand(6);
        for (const mode of ['all','inference','syntax']) {
            const direct = rows.map(row => {
                const keys = new Set();
                for (let i = width; i <= row.length; i++) {
                    const w = row.slice(i-width,i), marked = w.includes(3);
                    if (mode === 'all' || marked === (mode === 'inference')) keys.add(String(w));
                }
                return keys;
            });
            const expected = new Map();
            for (let a=0; a<rows.length; a++) for (let b=a+1; b<rows.length; b++) {
                const common = [...direct[a]].filter(x => direct[b].has(x) &&
                    direct.filter(s => s.has(x)).length <= maxFanout);
                if (common.length) expected.set(a+','+b,common.length);
            }
            const result = mineTracePairs(rows,new Set([3]),{mode,width,maxFanout});
            assert.deepEqual(new Map(result.pairs.map(x=>[x.a+','+x.b,x.count])),expected);
        }
    }
});
