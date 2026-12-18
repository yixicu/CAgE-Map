// Projected, explicit calls only: a matching window does not certify a subproof.
export function windows(row, width, types, mode) {
    const found = new Set();
    for (let i = 0; i + width <= row.length; i++) {
        const window = row.slice(i, i + width);
        if (mode !== 'all' && window.some(id => types.has(id)) !== (mode === 'inference'))
            continue;
        found.add(window.join(','));
    }
    return found;
}

export function mineTracePairs(rows, types, {width = 8, maxFanout = 16, budget = 8_000_000,
    mode = types.size ? 'inference' : 'all'} = {}) {
    const n = rows.length, postings = new Map(), votes = new Map();
    if (!Number.isSafeInteger(n * n) || !Number.isSafeInteger(width) || width < 1 ||
        !Number.isSafeInteger(maxFanout) || maxFanout < 2 || !Number.isSafeInteger(budget) ||
        budget < 0 || !['all','inference','syntax'].includes(mode)) throw new RangeError('Invalid limits');
    let visits = 0, droppedWindows = 0, sharedWindows = 0;
    const limited = () => ({status:'budget-exceeded',visits,pairs:[]});
    for (let i = 0; i < n; i++) {
        const work = Math.max(0, rows[i].length - width + 1);
        if (work > budget - visits) { visits = budget; return limited(); }
        visits += work;
        for (const key of windows(rows[i],width,types,mode)) {
            const entry = postings.get(key);
            if (entry === undefined) postings.set(key,i);
            else if (typeof entry === 'number') postings.set(key,[entry,i]);
            else if (entry.length <= maxFanout) entry.push(i);
        }
    }
    for (const list of postings.values()) {
        if (typeof list === 'number') continue;
        if (list.length > maxFanout) { droppedWindows++; continue; }
        sharedWindows++;
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
            if (visits === budget) return limited();
            visits++;
            const key = list[i] * n + list[j];
            let vote = votes.get(key);
            if (!vote) votes.set(key,vote = {count:0,weight:0});
            vote.count++;
            vote.weight += 1 / (list.length - 1);
        }
    }
    const pairs = [...votes].map(([key,{count,weight}]) => ({a:Math.floor(key/n),b:key%n,
        count,weight:Number(weight.toFixed(12))}));
    return {status:'complete',visits,distinctWindows:postings.size,sharedWindows,droppedWindows,pairs};
}

export function traceRank(report, a, b, field) {
    if (a > b) [a,b] = [b,a];
    const target = report.pairs.find(p => p.a === a && p.b === b);
    if (!target) return null;
    let better = 0, tied = 0;
    for (const pair of report.pairs) {
        if (pair[field] > target[field]) better++;
        if (pair[field] === target[field]) tied++;
    }
    return [better + 1,better + tied];
}
