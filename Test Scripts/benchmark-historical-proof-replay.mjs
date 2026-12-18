import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { extractProofDependencies } from './metamath-corpus.mjs';
import { mineConsumerPairs, auditIntroductions, rankInterval } from './historical-proof-replay.mjs';

const paths = process.argv.slice(2);
if (paths.length !== 2) throw Error('Provide whole parent and child set.mm snapshots');
function read(path) {
    const bytes = readFileSync(path);
    return { sha256: createHash('sha256').update(bytes).digest('hex'),
        graph: extractProofDependencies(bytes.toString('utf8')) };
}

const before = read(paths[0]), labels = [...before.graph.theorems.keys()];
const ids = new Map(labels.map((label, i) => [label, i]));
const premiseIds = new Map();
const rows = [...before.graph.theorems.values()].map(premises => premises.map(label => {
    if (!premiseIds.has(label)) premiseIds.set(label, premiseIds.size);
    return premiseIds.get(label);
}));
const fanout = new Uint32Array(premiseIds.size);
for (const row of rows) for (const id of row) fanout[id]++;
const fields = ['shared', 'jaccard', 'discounted', 'degreeProduct'];
// Pre-fixed alternatives. Include abstentions, do not tune using the child.
const runs = [16, 64].map(maxFanout => {
    const start = performance.now();
    const result = mineConsumerPairs(rows, { maxFanout });
    const milliseconds = performance.now() - start;
    for (const p of result.pairs) p.degreeProduct = rows[p.left].length * rows[p.right].length;
    return { maxFanout, milliseconds, ...result };
});

// Only the evaluation stage reads the child. The ranker receives no labels, changed
// theorem list, future vocabulary, future helper count, or anchor from this version.
const after = read(paths[1]);
const truth = auditIntroductions(before.graph, after.graph);
const reports = runs.map(({ pairs, ...run }) => ({
    ...run, poolSize: pairs.length,
    truths: truth.map(({ helper, consumers }) => {
        const adopted = [];
        for (let i = 0; i < consumers.length; i++) for (let j = i + 1; j < consumers.length; j++) {
            const a = ids.get(consumers[i]), b = ids.get(consumers[j]);
            const left = Math.min(a, b), right = Math.max(a, b);
            const candidate = pairs.find(p => p.left === left && p.right === right);
            const rightInputs = new Set(rows[right]);
            const sharedInputs = rows[left].filter(x => rightInputs.has(x));
            const rawShared = sharedInputs.length;
            const retainedShared = sharedInputs.filter(x => fanout[x] <= run.maxFanout).length;
            adopted.push({ consumers: [consumers[i], consumers[j]], rawShared, retainedShared,
                ranks: candidate ? Object.fromEntries(fields.map(field =>
                    [field, rankInterval(pairs, candidate, field)])) : null });
        }
        return { helper, adopted };
    })
}));
console.log(JSON.stringify({
    before: before.sha256, after: after.sha256, theorems: rows.length,
    references: rows.reduce((sum, row) => sum + row.length, 0),
    incomplete: [before.graph.incomplete, after.graph.incomplete], reports
}, null, 2));
