import { checkId } from "./inference.js";

export interface Candidate {
    id: string;
    facets: Readonly<Record<string, readonly string[] | undefined>>;
    eligibility?: "eligible" | "unknown";
}

interface Dimension {
    facet: string;
    weight: number;
    costs?: readonly (readonly [string, string, number])[];
    /** Only for a declared equality test. Different known values score 1. */
    exact?: boolean;
}

export interface Rule {
    version: string;
    dimensions: readonly Dimension[];
}

function component(source: Candidate, { facet, weight, costs = [], exact }: Dimension) {
    if (!Number.isFinite(weight) || weight < 0 || (exact && costs.length)
        || (exact !== undefined && typeof exact !== "boolean")) throw new Error("Invalid dimension");
    const table = new Map<string, Map<string, number>>();
    for (const [a, b, value] of costs) {
        if (!a.trim() || !b.trim() || a === b || table.get(a)?.has(b) || !Number.isFinite(value) || value < 0 || value > 1) {
            throw new Error("Invalid or duplicate concept cost");
        }
        table.set(a, (table.get(a) ?? new Map()).set(b, value));
        table.set(b, (table.get(b) ?? new Map()).set(a, value));
    }

    function values(node: Candidate) {
        const list = Object.hasOwn(node.facets, facet) ? node.facets[facet] : undefined;
        if (list === undefined) return [];
        if (!Array.isArray(list) || list.some(id => typeof id !== "string" || !id.trim())) throw new Error("Invalid concept ID");
        return list.length < 2 ? list : [...new Set<string>(list)].sort();
    }
    const left = values(source);
    const fallback = exact ? 1 : undefined;
    return (other: Candidate) => {
        const right = values(other);
        const inputs = { facet, weight, left, right };
        if (!left.length || !right.length) return { ...inputs, lower: 0, upper: 1, reason: "missing-facet" };
        if (left.length === 1 && right.length === 1) {
            const cost = left[0] === right[0] ? 0 : table.get(left[0])?.get(right[0]) ?? fallback;
            return { ...inputs, lower: cost ?? 0, upper: cost ?? 1, reason: cost === undefined ? "missing-cost" : "defined" };
        }
        // Update both directed best matches in a single pass. Unknown may beat a known match.
        const lows = new Array<number>(right.length).fill(1);
        const highs = lows.slice();
        let lower = 0, upper = 0;
        for (const a of left) {
            let lo = 1, hi = 1;
            const row = table.get(a);
            for (let j = 0; j < right.length; j++) {
                const cost = a === right[j] ? 0 : row?.get(right[j]) ?? fallback;
                lo = Math.min(lo, cost ?? 0);
                hi = Math.min(hi, cost ?? 1);
                lows[j] = Math.min(lows[j], cost ?? 0);
                highs[j] = Math.min(highs[j], cost ?? 1);
            }
            lower += lo;
            upper += hi;
        }
        lower = (lower / left.length + lows.reduce((a,b) => a+b) / right.length) / 2;
        upper = (upper / left.length + highs.reduce((a,b) => a+b) / right.length) / 2;
        return { ...inputs, lower, upper, reason: lower === upper ? "defined" : "missing-cost" };
    };
}

export function comparison(source: Candidate, rule: Rule) {
    if (!rule.version.trim()) throw new Error("Missing rule version");
    const facets = new Set<string>();
    const measures = rule.dimensions.map(dimension => {
        checkId(facets, dimension.facet);
        return component(source, dimension);
    });
    const total = rule.dimensions.reduce((sum, d) => sum + d.weight, 0);
    if (!Number.isFinite(total) || total <= 0) throw new Error("Empty distance rule");
    return (candidate: Candidate) => {
        const components = measures.map(measure => measure(candidate));
        let lower = 0, upper = 0, known = 0;
        for (const part of components) {
            lower += part.weight * part.lower;
            upper += part.weight * part.upper;
            if (part.lower === part.upper) known += part.weight;
        }
        return {
            id: candidate.id, eligible: candidate.eligibility !== "unknown", ruleVersion: rule.version,
            components, lower: lower / total, upper: upper / total, coverage: known / total
        };
    };
}

type Bound = { id: string; lower: number; upper: number; eligible: boolean };

function compare(a: number, b: number, idA: string, idB: string) {
    return a - b || (idA < idB ? -1 : idA > idB ? 1 : 0);
}

function aheadOfCutoff(sorted: Bound[], k: number, key: "lower" | "upper") {
    const cutoff = sorted[k - 1];
    const next = sorted[k];
    return (item: Bound, value: number) => {
        if (!cutoff) return true;
        const inFirstK = (key === "lower" || item.eligible)
            && compare(item[key], cutoff[key], item.id, cutoff.id) <= 0;
        const other = inFirstK ? next : cutoff;
        return !other || compare(value, other[key], item.id, other.id) < 0;
    };
}

/** Rows must have unique IDs. In compact mode keep both k+1 cutoffs, never page before scoring. */
export function rankBounds<T extends Bound>(rows: Iterable<T>, k: number, compact = false) {
    if (!Number.isSafeInteger(k) || k < 1) throw new Error("Invalid limit");
    const possible: T[] = [], certain: T[] = [];
    function trim(list: T[], key: "lower" | "upper") {
        list.sort((a,b) => compare(a[key], b[key], a.id, b.id));
        if (compact && list.length > k+1) list.length = k+1;
    }
    let count = 0;
    for (const row of rows) {
        count++;
        possible.push(row);
        if (row.eligible) certain.push(row);
        if (compact && possible.length >= 2*(k+1)) trim(possible, "lower");
        if (compact && certain.length >= 2*(k+1)) trim(certain, "upper");
    }
    trim(possible, "lower");
    trim(certain, "upper");
    const guaranteed = aheadOfCutoff(possible, k, "lower");
    const notExcluded = aheadOfCutoff(certain, k, "upper");
    const next = compact ? possible[k] : undefined;
    if (next) possible.pop();
    return {
        count, unresolvedOutside: !!next && notExcluded(next, next.lower),
        rows: possible.map(item => ({
            ...item,
            rank: item.eligible && guaranteed(item, item.upper) ? "guaranteed"
                : notExcluded(item, item.lower) ? "undetermined" : "excluded"
        }))
    };
}

export function neighborhood(source: Candidate, candidates: Iterable<Candidate>, rule: Rule, k: number, compact = true) {
    const measure = comparison(source, rule);
    function* scores() {
        const ids = new Set<string>();
        checkId(ids, source.id);
        for (const item of candidates) {
            checkId(ids, item.id);
            yield measure(item);
        }
    }
    return rankBounds(scores(), k, compact);
}

export function neighbors(source: Candidate, candidates: readonly Candidate[], rule: Rule, k: number) {
    return neighborhood(source, candidates, rule, k, false).rows;
}

export interface Contrast { id: string; source: string; closer: string; farther: string }

/** Strict preferences on fixed observations. w mixes the normalized scores w*A + (1-w)*B. */
export function calibrate(a: Rule, b: Rule, probes: readonly Contrast[], lookup: (id: string) => Candidate) {
    if (!probes.length) throw new Error("Missing comparison standards");
    const seen = new Set<string>();
    const margins = probes.map(({ id, source, closer, farther }) => {
        checkId(seen, id);
        const three = [source,closer,farther].map(lookup);
        if (new Set(three.map(c => c.id)).size !== 3 || three.some(c => c.eligibility === "unknown")) {
            throw new Error("Need three distinct eligible observations");
        }
        function margin(rule: Rule) {
            const measure = comparison(three[0],rule);
            const near = measure(three[1]), far = measure(three[2]);
            return { worst: far.lower - near.upper, best: far.upper - near.lower };
        }
        return { id, a: margin(a), b: margin(b) };
    });
    function interval(bound: "worst" | "best") {
        let min = 0, max = 1, openMin = false, openMax = false;
        for (const row of margins) {
            const left = row.b[bound], right = row.a[bound];
            if (left <= 0 && right <= 0) return null;
            if (left <= 0) {
                min = Math.max(min,-left/(right-left));
                openMin = true;
            } else if (right <= 0) {
                max = Math.min(max,left/(left-right));
                openMax = true;
            }
        }
        return min < max ? { min, max, openMin, openMax } : null;
    }
    // The optimistic interval is only an outer bound when unknown costs are shared.
    return { a: a.version, b: b.version, margins, guaranteed: interval("worst"), outer: interval("best") };
}
