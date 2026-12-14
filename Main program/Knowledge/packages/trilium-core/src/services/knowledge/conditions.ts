/** Conditions are conjunctions. Scope identifies the system the quantity belongs to. */
export type Condition = { scope: string; name: string } & (
    { value: boolean } |
    { unit: string; min?: number; max?: number; openMin?: boolean; openMax?: boolean }
);

export type Verdict = "met" | "unmet" | "unknown" | "conflict";
type Interval = { unit: string; min: number; max: number; openMin: boolean; openMax: boolean };

function intersect(a: Interval, b: Interval): Interval | null {
    const min = Math.max(a.min, b.min);
    const max = Math.min(a.max, b.max);
    const openMin = (a.min === min && a.openMin) || (b.min === min && b.openMin);
    const openMax = (a.max === max && a.openMax) || (b.max === max && b.openMax);
    if (min > max || (min === max && (openMin || openMax))) return null;
    return { unit: a.unit, min, max, openMin, openMax };
}

function constraints(terms: readonly Condition[]) {
    if (!Array.isArray(terms)) throw new Error("Invalid condition list");
    const result = new Map<string, boolean | Interval>();
    for (const term of terms) {
        if (typeof term.scope !== "string" || !term.scope.trim()
            || typeof term.name !== "string" || !term.name.trim()) throw new Error("Missing quantity identity");
        const key = JSON.stringify([term.scope, term.name]);
        const prior = result.get(key);
        if ("value" in term) {
            if (typeof term.value !== "boolean" || "unit" in term || "min" in term || "max" in term
                || "openMin" in term || "openMax" in term) throw new Error("Invalid predicate");
            if (prior !== undefined && prior !== term.value) return null;
            result.set(key, term.value);
        } else {
            if (typeof term.unit !== "string" || !term.unit.trim() || (term.min === undefined && term.max === undefined)
                || (term.openMin !== undefined && typeof term.openMin !== "boolean")
                || (term.openMax !== undefined && typeof term.openMax !== "boolean")
                || (term.min !== undefined && !Number.isFinite(term.min))
                || (term.max !== undefined && !Number.isFinite(term.max))
                || (term.openMax && term.max === undefined) || (term.openMin && term.min === undefined)) {
                throw new Error("Invalid interval");
            }
            const range = {
                unit: term.unit, min: term.min ?? -Infinity, max: term.max ?? Infinity,
                openMin: term.openMin ?? false, openMax: term.openMax ?? false
            };
            // Require one canonical unit per quantity within an input, never compare unlike units.
            if (prior !== undefined && (typeof prior === "boolean" || prior.unit !== range.unit)) {
                throw new Error("Incompatible representations of one quantity");
            }
            const combined = intersect(prior ?? range, range);
            if (!combined) return null;
            result.set(key, combined);
        }
    }
    return result;
}

export function context(given: readonly Condition[]) {
    const known = constraints(given);
    if (!known) throw new Error("Contradictory context");
    return (conditions: readonly Condition[]): Verdict => {
        const required = constraints(conditions);
        if (!required) return "conflict";
        let verdict: Verdict = "met";
        for (const [key, need] of required) {
            const have = known.get(key);
            if (have === undefined || typeof have !== typeof need) {
                verdict = "unknown";
            } else if (typeof need === "boolean" || typeof have === "boolean") {
                if (have !== need) return "unmet";
            } else if (have.unit !== need.unit) {
                verdict = "unknown";
            } else {
                const common = intersect(have, need);
                if (!common) return "unmet";
                if (common.min !== have.min || common.max !== have.max
                    || common.openMin !== have.openMin || common.openMax !== have.openMax) verdict = "unknown";
            }
        }
        return verdict;
    };
}
