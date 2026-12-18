import { readFileSync } from 'node:fs';
import { extractProofDependencies } from './metamath-corpus.mjs';
import { auditIntroductions } from './historical-proof-replay.mjs';
import { windows, mineTracePairs, traceRank } from './proof-trace-windows.mjs';

const [parent, child] = process.argv.slice(2);
if (!parent || !child || process.argv.length !== 4)
    throw Error('Provide whole parent and child set.mm snapshots');
function read(path) {
    const g = extractProofDependencies(readFileSync(path,'utf8'),{trace:true});
    for (const [id,ordered] of g.traces) {
        const used = [...new Set(ordered)], expected = g.theorems.get(id);
        if (used.length !== expected.length || used.some((label,i) => label !== expected[i]))
            throw Error('Projection and dependency sets disagree');
    }
    return g;
}
const before = read(parent), labels = [...before.traces.keys()];
const ids = new Map(labels.map((id,i) => [id,i])), vocabulary = new Map();
const toOpaque = row => row.map(label => {
    if (!vocabulary.has(label)) vocabulary.set(label,vocabulary.size);
    return vocabulary.get(label);
});
const rows = [...before.traces.values()].map(toOpaque);
const types = new Set(toOpaque([...before.provable]));
const width = 8;
const passes = ['all','inference','syntax'].map(mode => {
    const start = performance.now();
    return {mode,...mineTracePairs(rows,types,{mode,width}),ms:performance.now()-start};
});

// Read the later snapshot only after all search is finished.
const after = read(child);
const targets = auditIntroductions(before,after).map(({helper,consumers}) => {
    const helperTrace = toOpaque(after.traces.get(helper)), pairs = [];
    for (let i = 0; i < consumers.length; i++) for (let j = i + 1; j < consumers.length; j++) {
        const a = ids.get(consumers[i]), b = ids.get(consumers[j]);
        pairs.push({
            consumers:[consumers[i],consumers[j]],
            measurements:passes.map(pass => {
                const A = windows(rows[a],width,types,pass.mode), B = windows(rows[b],width,types,pass.mode);
                const common = [...A].filter(key => B.has(key));
                const helperWindows = windows(helperTrace,width,types,pass.mode);
                return {mode:pass.mode,common:common.length,reappeared:common.filter(key => helperWindows.has(key)).length,
                    countRank:traceRank(pass,a,b,'count'),weightRank:traceRank(pass,a,b,'weight')};
            })
        });
    }
    return {helper,pairs};
});
console.log(JSON.stringify({rows:rows.length,calls:rows.reduce((n,row)=>n+row.length,0),
    passes:passes.map(({pairs,...pass})=>({...pass,pool:pairs.length})),targets,
    maxRSSKiB:process.resourceUsage().maxRSS},null,2));
