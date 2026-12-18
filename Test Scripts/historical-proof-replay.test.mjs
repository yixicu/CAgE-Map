import test from 'node:test';
import assert from 'node:assert/strict';
import { mineConsumerPairs, auditIntroductions, rankInterval } from './historical-proof-replay.mjs';

test('opaque directed proof inputs count shared prerequisites once, not common consumers', () => {
    const result = mineConsumerPairs([[0, 0, 1], [1, 0, 2], [3, 4], [3, 4]]);
    assert.equal(result.status, 'complete');
    assert.equal(result.pairs.length, 2);
    const [a, b] = result.pairs;
    assert.deepEqual([a.left, a.right, a.shared, a.jaccard], [0, 1, 2, 2 / 3]);
    assert.deepEqual([b.left, b.right, b.shared, b.jaccard], [2, 3, 2, 1]);
    assert.deepEqual(rankInterval(result.pairs, a, 'shared'), [1, 2]);
    assert.deepEqual(rankInterval(result.pairs, a, 'jaccard'), [2, 2]);
    assert.deepEqual(rankInterval(result.pairs, b, 'discounted'), [1, 2]);
});

test('ignores reversed roles, one overlap, and abstains rather than reporting truncated ranks', () => {
    assert.deepEqual(mineConsumerPairs([[], [], [0, 1], [0], [1]]).pairs, []);
    assert.equal(mineConsumerPairs([[0, 1], [0, 1]], { maxVisits: 6 }).status, 'complete');
    assert.deepEqual(mineConsumerPairs([[0, 1], [0, 1]], { maxVisits: 5 }),
        { status: 'budget-exceeded', visits: 5, pairs: [] });
});

test('future adopted helper is truth only if absent before and used by two old consumers', () => {
    const corpus = (rows, axioms = []) => ({ theorems: new Map(rows), axioms: new Set(axioms), incomplete: 0 });
    const before = corpus([['a', ['s']], ['b', ['s']], ['c', []]], ['s']);
    const after = corpus([['a', ['h', 'i', 's', 'j']], ['b', ['h', 'i', 's']],
        ['h', ['s']], ['i', ['s']], ['j', []], ['new', ['j', 'h']] ], ['s']);
    const truth = auditIntroductions(before, after);
    assert.deepEqual(truth.map(({ helper, consumers }) => [helper, consumers]), [
        ['h', ['a', 'b']], ['i', ['a', 'b']]
    ]);
});

test('fanout filtering leaves the result equal to brute intersection over eligible premises', () => {
    let seed = 103;
    const next = () => (seed = (1664525 * seed + 1013904223) >>> 0);
    for (let sample = 0; sample < 60; sample++) {
        const rows = Array.from({ length: 12 }, () =>
            Array.from({ length: 10 }, (_, i) => i).filter(() => next() >>> 29 < 3));
        const cap = 2 + (next() >>> 29);
        const popularity = Array.from({ length: 10 }, (_, x) => rows.filter(row => row.includes(x)).length);
        const expected = new Map();
        for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
            const shared = rows[i].filter(id => popularity[id] <= cap && rows[j].includes(id));
            if (shared.length >= 2) expected.set(i + ',' + j, shared.length);
        }
        const result = mineConsumerPairs(rows, { maxFanout: cap });
        assert.deepEqual(new Map(result.pairs.map(p => [p.left + ',' + p.right, p.shared])), expected);
    }
});
