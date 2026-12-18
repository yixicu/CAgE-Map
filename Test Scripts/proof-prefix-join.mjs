// Rare-first global ordering. The data values are opaque dependency identities.
export function prepareRows(input) {
    const rows = input.map(row => [...new Set(row)]), degree = new Map();
    for (const row of rows) for (const id of row) degree.set(id, (degree.get(id) ?? 0) + 1);
    const order = new Map([...degree.keys()].sort((a,b) => degree.get(a) - degree.get(b) || a - b)
        .map((id, i) => [id, i]));
    return rows.map(row => row.map(id => order.get(id)).sort((a,b) => a - b));
}

export function overlap(a, b, visit = () => true, required = 0) {
    let i = 0, j = 0, shared = 0;
    while (i < a.length && j < b.length) {
        if (shared + Math.min(a.length - i, b.length - j) < required) return 0;
        if (!visit()) return null;
        if (a[i] === b[j]) { shared++; i++; j++; }
        else if (a[i] < b[j]) i++;
        else j++;
    }
    return shared;
}

// The earliest shared ID of an eligible pair is in both prefixes. Full overlap
// (including high degree IDs not indexed in that prefix) sets the final score.
export function thresholdJoin(rows, p, q, {budget = 3_000_000} = {}) {
    if (!Number.isSafeInteger(p) || !Number.isSafeInteger(q) || p < 1 || q < p || q > 1_000_000 ||
        !Number.isSafeInteger(budget) || budget < 0 || rows.some(row => row.length > 2 ** 25))
        throw new RangeError('Invalid threshold, row length or budget');
    const ids = rows.map((_, id) => id).sort((a,b) => rows[a].length - rows[b].length || a - b);
    const prefix = new Map(), stamp = new Uint32Array(rows.length), matches = [];
    let visits = 0, verified = 0, comparisons = 0, indexed = 0, sizeSkipped = 0;
    const result = status => ({status,p,q,visits,verified,comparisons,indexed,sizeSkipped,
        matches: status === 'complete' ? matches : []});
    const canVisit = () => visits + comparisons < budget;
    const spend = () => { if (!canVisit()) return false; comparisons++; return true; };
    for (let i = 0; i < ids.length; i++) {
        const id = ids[i], row = rows[id], n = row.length;
        if (n < 2) continue;
        const minLength = Math.ceil(p * n / q);
        const size = n - Math.max(2, minLength) + 1;
        for (let j = 0; j < size; j++) {
            let list = prefix.get(row[j]);
            if (!list) prefix.set(row[j], list = {ids: [], first: 0});
            while (list.first < list.ids.length && rows[list.ids[list.first]].length < minLength) {
                if (!canVisit()) return result('budget-exceeded');
                list.first++; visits++; sizeSkipped++;
            }
            for (let k = list.first; k < list.ids.length; k++) {
                if (!canVisit()) return result('budget-exceeded');
                visits++;
                const other = list.ids[k];
                if (stamp[other] === i + 1) continue;
                stamp[other] = i + 1;
                const total = n + rows[other].length;
                const required = Math.max(2, Math.ceil(p * total / (p + q)));
                const I = overlap(row, rows[other], spend, required);
                if (I === null) return result('budget-exceeded');
                verified++;
                const U = total - I;
                if (I >= 2 && q * I >= p * U)
                    matches.push({a: Math.min(id, other), b: Math.max(id, other), I, U});
            }
            list.ids.push(id); indexed++;
        }
    }
    return result('complete');
}

export function exactRank(report, I, U) {
    if (report.status !== 'complete' || I < 2 || report.q * I < report.p * U) return null;
    let better = 0, tied = 0;
    for (const x of report.matches) {
        const d = x.I * U - I * x.U;
        if (d > 0) better++;
        else if (d === 0) tied++;
    }
    return tied ? [better + 1, better + tied] : null;
}
