import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareRows, thresholdJoin, exactRank, overlap } from './proof-prefix-join.mjs';

test('prefix filter matches full intersections, including duplicate input IDs and ties', () => {
    let seed = 251;
    const next = () => (seed = (1664525 * seed + 1013904223) >>> 0);
    for (let trial = 0; trial < 120; trial++) {
        const input = Array.from({ length: 17 }, () =>
            Array.from({ length: next() >>> 27 }, () => next() >>> 27));
        const rows = prepareRows(input);
        for (const [p, q] of [[1, 5], [1, 2], [13, 20], [4, 5], [1, 1]]) {
            const expected = [];
            for (let a = 0; a < rows.length; a++) for (let b = a + 1; b < rows.length; b++) {
                const I = [...new Set(input[a])].filter(x => input[b].includes(x)).length;
                const U = new Set([...input[a], ...input[b]]).size;
                if (I >= 2 && q * I >= p * U) expected.push([a, b, I, U]);
            }
            const report = thresholdJoin(rows, p, q);
            assert.equal(report.status, 'complete');
            assert.deepEqual(report.matches.map(x => [x.a, x.b, x.I, x.U])
                .sort((x,y) => x[0] - y[0] || x[1] - y[1]), expected);
        }
    }
});

test('full sets score hub evidence and a truncated pass cannot provide global ranks', () => {
    const rows = prepareRows([[0,1,2],[0,1,2],[0,1,2],[0,1,3]]);
    const full = thresholdJoin(rows, 1, 2);
    assert.equal(full.matches.length, 6);
    assert.deepEqual(exactRank(full, 3, 3), [1, 3]);
    assert.deepEqual(exactRank(full, 2, 4), [4, 6]);
    assert.equal(exactRank(full, 2, 5), null);
    assert.equal(overlap(rows[1], rows[3]), 2);
    const cut = thresholdJoin(rows, 1, 2, {budget: 3});
    assert.equal(cut.status, 'budget-exceeded');
    assert.equal(cut.visits + cut.comparisons, 3);
    assert.deepEqual(cut.matches, []);
    assert.equal(exactRank(cut, 3, 3), null);
});
