// The ranker only receives the old dependency lists, with opaque integer IDs.
// A shared incoming proof dependency casts one vote for its old co-consumers.
export function mineConsumerPairs(rows, { maxVisits = 3_000_000, maxFanout = 64 } = {}) {
    const n = rows.length, postings = new Map(), counts = new Uint32Array(n);
    if (!Number.isSafeInteger(n * n) || !Number.isSafeInteger(maxVisits) || maxVisits < 0 ||
        !Number.isSafeInteger(maxFanout) || maxFanout < 2) throw new RangeError('Invalid limits');
    let visits = 0, skippedPremises = 0;
    const abstain = () => ({ status: 'budget-exceeded', visits, pairs: [] });
    for (let consumer = 0; consumer < n; consumer++) {
        const unique = new Set();
        for (const premise of rows[consumer]) {
            if (visits === maxVisits) return abstain();
            visits++;
            if (unique.has(premise)) continue;
            unique.add(premise);
            let list = postings.get(premise);
            if (!list) postings.set(premise, list = []);
            if (list.length <= maxFanout) list.push(consumer);
        }
        counts[consumer] = unique.size;
    }
    const evidence = new Map();
    for (const list of postings.values()) {
        if (list.length > maxFanout) { skippedPremises++; continue; }
        for (let i = 0; i < list.length; i++) {
            const offset = list[i] * n;
            for (let j = i + 1; j < list.length; j++) {
                if (visits === maxVisits) return abstain();
                visits++;
                const key = offset + list[j];
                let value = evidence.get(key);
                if (!value) evidence.set(key, value = { shared: 0, discounted: 0 });
                value.shared++;
                value.discounted += 1 / (list.length - 1);
            }
        }
    }
    const pairs = [];
    for (const [key, { shared, discounted }] of evidence) {
        if (shared < 2) continue;
        const left = Math.floor(key / n), right = key % n;
        pairs.push({ left, right, shared, discounted: Number(discounted.toFixed(12)),
            jaccard: shared / (counts[left] + counts[right] - shared) });
    }
    return { status: 'complete', visits, skippedPremises, pairs };
}

export function rankInterval(pairs, candidate, field) {
    let strictlyAhead = 0, equal = 0;
    for (const pair of pairs) {
        if (pair[field] > candidate[field]) strictlyAhead++;
        if (pair[field] === candidate[field]) equal++;
    }
    return [strictlyAhead + 1, strictlyAhead + equal];
}

// Run after the old-only candidate set is fixed. Cross-version identity is by label;
// this detects new labels and adoption, not semantic novelty or identity across renames.
export function auditIntroductions(before, after) {
    const adoption = new Map();
    for (const [name, premises] of after.theorems) {
        if (!before.theorems.has(name)) continue;
        for (const premise of new Set(premises)) {
            if (!after.theorems.has(premise) || before.theorems.has(premise) ||
                before.axioms.has(premise)) continue;
            if (!adoption.has(premise)) adoption.set(premise, []);
            adoption.get(premise).push(name);
        }
    }
    return [...adoption.entries()].filter(([, consumers]) => consumers.length >= 2)
        .map(([helper, consumers]) => ({ helper, consumers }));
}
