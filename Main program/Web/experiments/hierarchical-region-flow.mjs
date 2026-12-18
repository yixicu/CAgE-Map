// Input is an already-filtered single directed relation view on fine regions.
// A coarse block's excess over degree opportunity adjusts the fine-pair prior;
// observed fine pairs are not candidates. No hidden-edge counts or labels enter.
export function scoreHierarchicalFlow(parent, rows, { pseudocount = 5, budget = 250_000 } = {}) {
    const n = parent.length;
    if (!Number.isSafeInteger(n * n) || !Number.isSafeInteger(budget) || budget < 0 ||
        !Number.isFinite(pseudocount) || pseudocount <= 0) throw RangeError('Invalid limits');
    const groups = new Map();
    const region = parent.map(id => {
        if (!groups.has(id)) groups.set(id, groups.size);
        return groups.get(id);
    });
    const m = groups.size, out = new Float64Array(n), incoming = new Float64Array(n);
    const fine = new Set(), coarse = new Map();
    let total = 0, visits = 0;
    const limited = () => ({status:'budget-exceeded',visits,candidates:new Map()});
    for (const [a,b,w] of rows) {
        if (visits === budget) return limited();
        visits++;
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || a >= n || b < 0 || b >= n ||
            a === b || !Number.isSafeInteger(w) || w <= 0 || !Number.isSafeInteger(total + w))
            throw RangeError('Invalid weighted fine edge');
        fine.add(a*n+b);
        out[a] += w; incoming[b] += w; total += w;
        const key = region[a]*m+region[b];
        coarse.set(key,(coarse.get(key)??0)+w);
    }
    const o = new Float64Array(m), i = new Float64Array(m), diagonal = new Float64Array(m);
    for (let a=0; a<n; a++) {
        const g = region[a];
        o[g] += out[a]; i[g] += incoming[a]; diagonal[g] += out[a]*incoming[a];
    }
    const candidates = new Map();
    for (let a=0; a<n; a++) {
        if (!out[a]) continue;
        for (let b=0; b<n; b++) {
            if (visits === budget) return limited();
            visits++;
            const key=a*n+b;
            if (a===b || !incoming[b] || fine.has(key)) continue;
            const ga = region[a], gb = region[b], degree = out[a]*incoming[b]/total;
            const base = Math.max(0, o[ga]*i[gb]-(ga===gb ? diagonal[ga] : 0))/total;
            const parentCount = coarse.get(ga*m+gb)??0;
            const score = degree*(parentCount+pseudocount)/(base+pseudocount);
            candidates.set(key,{degree,score,parentCount,parentExpected:base});
        }
    }
    return {status:'complete',visits,candidates};
}
