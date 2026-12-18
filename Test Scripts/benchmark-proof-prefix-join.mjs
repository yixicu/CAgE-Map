import { readFileSync } from 'node:fs';
import { extractProofDependencies } from './metamath-corpus.mjs';
import { auditIntroductions } from './historical-proof-replay.mjs';
import { prepareRows, overlap, thresholdJoin, exactRank } from './proof-prefix-join.mjs';

const [parent, child] = process.argv.slice(2);
if (!parent || !child || process.argv.length !== 4)
    throw Error('Provide whole parent and child set.mm snapshots');
const before = extractProofDependencies(readFileSync(parent, 'utf8'));
const ids = new Map([...before.theorems.keys()].map((id, i) => [id, i]));
const premises = new Map();
const indexStart = performance.now();
const rows = prepareRows([...before.theorems.values()].map(row => row.map(id => {
    if (!premises.has(id)) premises.set(id, premises.size);
    return premises.get(id);
})));
const preparationMs = performance.now() - indexStart;
// Separate research-only cost probe; thresholds do not depend on targets.
const passes = [3_000_000, 300_000_000].flatMap(budget => [[4,5],[13,20],[1,2]].map(([p,q]) => {
    const start = performance.now();
    return { budget, ...thresholdJoin(rows, p, q, {budget}), searchMs: performance.now() - start };
}));
// The child is not read until all fixed parent-only passes have concluded.
const after = extractProofDependencies(readFileSync(child, 'utf8'));
const targets = auditIntroductions(before, after).map(({helper, consumers}) => {
    const pairs = [];
    for (let i = 0; i < consumers.length; i++) for (let j = i + 1; j < consumers.length; j++) {
        const a = rows[ids.get(consumers[i])], b = rows[ids.get(consumers[j])];
        const I = overlap(a, b), U = a.length + b.length - I;
        pairs.push({ consumers: [consumers[i], consumers[j]], I, U,
            intervals: passes.map(pass => {
                const rank = exactRank(pass, I, U);
                return rank ?? (I < 2 || pass.q * I < pass.p * U
                    ? 'subthreshold' : 'budget-censored');
            }) });
    }
    return { helper, pairs };
});
console.log(JSON.stringify({ rows: rows.length, preparationMs, targets, processMaxRSSKiB: process.resourceUsage().maxRSS,
    passes: passes.map(({matches,...pass}) => ({...pass,count:matches.length})) }, null, 2));
