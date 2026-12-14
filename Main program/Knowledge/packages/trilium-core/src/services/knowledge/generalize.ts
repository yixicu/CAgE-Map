// Internal normalized terms from patternKey. Typed placeholders are [number, sort].
// An application starts with its operator name. A hole binds a whole differing subtree.
export type Shape = string | [number, string] | [string, ...Shape[]];
type Template = string | [number, string] | [string, ...Template[]] | { hole: number };

function application(t: Shape): t is [string, ...Shape[]] {
    return Array.isArray(t) && typeof t[0] === "string";
}

/** Restricted first-order anti-unification. No rewriting, commutation or inferred units. */
export function generalize(keys: string[]) {
    const holes = new Map<string,number>();
    let fixed = 0;
    function shared(terms: Shape[]): Template {
        const first = terms[0];
        if (application(first) && terms.every(application) && terms.every(t => t[0] === first[0] && t.length === first.length)) {
            fixed++;
            return [first[0], ...first.slice(1).map((_,i) => shared(terms.map(t => t[i+1])))];
        }
        if (typeof first === "string" && terms.every(t => t === first)) {
            fixed++;
            return first;
        }
        // Typed roles must survive in every example. Check sharing through match() below.
        if (terms.some(t => Array.isArray(t) && !application(t))) {
            if (!Array.isArray(first) || application(first)) throw new Error("Incompatible typed roles");
            fixed++;
            return first;
        }
        const key = JSON.stringify(terms);
        const hole = holes.get(key) ?? holes.size;
        holes.set(key, hole);
        return { hole };
    }

    const template = shared(keys.map(key => JSON.parse(key)));
    if (!Array.isArray(template) || typeof template[0] !== "string" || fixed < 2) throw new Error("No informative shared structure");
    function match(key: string) {
        const values: Shape[] = [];
        const roles = new Map<number, number>();
        const used = new Set<number>();
        function fits(pattern: Template, term: Shape): boolean {
            if (typeof pattern === "string") return term === pattern;
            if ("hole" in pattern) {
                const prior = values[pattern.hole];
                if (prior !== undefined) return JSON.stringify(term) === JSON.stringify(prior);
                values[pattern.hole] = term;
                return true;
            }
            if (!Array.isArray(term)) return false;
            const label = pattern[0];
            if (typeof label === "number") {
                const index = term[0];
                if (typeof index !== "number" || pattern[1] !== term[1]) return false;
                if (roles.has(label)) return roles.get(label) === index;
                if (used.has(index)) return false;
                roles.set(label, index);
                used.add(index);
                return true;
            }
            return application(term) && term[0] === label && pattern.length === term.length &&
                pattern.every((part,i) => i === 0 || (typeof part !== "number" && fits(part,term[i])));
        }
        return fits(template, JSON.parse(key)) ? values : null;
    }
    if (!keys.every(key => match(key))) throw new Error("Incompatible typed roles or shared variables");
    return { template, match };
}
