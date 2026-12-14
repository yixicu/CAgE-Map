import { classifier, type Vocabulary } from "./classification.js";
import { calibrate, comparison, rankBounds, type Candidate, type Contrast, type Rule } from "./distance.js";
import { inputs, impact, type Snapshot, type prove } from "./inference.js";
import { generalize, type Shape } from "./generalize.js";

/** Fixed literals, typed placeholders, and ordered operator applications. */
export type Term = string | { symbol: string; sort: string } | readonly [string, ...Term[]];

export interface Profile {
    node: string;
    versionId: string;
    facets: Readonly<Record<string, readonly string[]>>;
    patterns?: Readonly<Record<string, Term>>;
}

export interface Feature { facet: string; value: string }

/** Attach measured effects only to the version actually affected. Absence is no positive evidence. */
export function dependenceProfiles(snapshot: Snapshot & { statements: readonly (Profile & { id: string })[] },
                                   version: string, trials: Parameters<typeof impact>[1]) {
    const effects = impact(snapshot, trials);
    const loss = "loss/" + name(version), weaker = "weaker/" + version;
    const byVersion = new Map<string,Record<string,string[]>>();
    for (const effect of effects) {
        for (const [axis, ids] of [[loss,effect.lost],[weaker,effect.weakened]] as const) {
            for (const id of ids) {
                const values = byVersion.get(id) ?? Object.create(null);
                (values[axis] ??= []).push(effect.id);
                byVersion.set(id,values);
            }
        }
    }
    const profiles = snapshot.statements.map((s: Profile) => {
        if (Object.hasOwn(s.facets,loss) || Object.hasOwn(s.facets,weaker)) throw new Error("Reserved experiment facet");
        const values = byVersion.get(s.versionId);
        return values ? { ...s, facets: { ...s.facets, ...values } } : s;
    });
    return { version, context: snapshot.context, assumptions: snapshot.assumptions, effects, profiles };
}

/** Encode one selected proof without expanding shared subproofs into a tree.
 * Premise slots are ordered by the rule contract. Evidence IDs are kept on the proof.
 */
export function proofPattern(result: ReturnType<typeof prove>): Term {
    if (result.status !== "derived" && result.status !== "conditional") throw new Error("No grounded derivation");
    const byId = new Map(result.proof.map(step => [step.conclusion, step]));
    const pending = new Set([result.target]);
    const reference = (symbol: string) => ({ symbol, sort: byId.get(symbol)?.kind ?? "assumption" });
    const records: Term[] = [];
    for (const id of pending) {
        const step = byId.get(id);
        if (step?.kind !== "step") continue;
        const premises = inputs(step);
        for (const premise of premises) pending.add(premise);
        records.push([step.ruleVersion, reference(id), ...premises.map(reference)]);
    }
    if (!records.length) throw new Error("No derivation steps");
    return ["proof", reference(result.target), ...records];
}

function name(value: string) {
    if (typeof value !== "string" || !value.trim()) throw new Error("Invalid name");
    return value;
}

/** Preserve operator order, type and variable sharing. No algebraic or physical equivalence implied. */
export function patternKey(term: Term) {
    const variables = new Map<string, { index: number; sort: string }>();
    let remaining = 4096;
    function visit(t: Term, depth: number): unknown {
        if (depth > 64 || --remaining < 0) throw new Error("Pattern too large");
        if (typeof t === "string") return name(t);
        if ("symbol" in t) {
            const key = name(t.symbol);
            const variable = variables.get(key) ?? { index: variables.size, sort: name(t.sort) };
            if (variable.sort !== t.sort) throw new Error("Inconsistent symbol type");
            variables.set(key, variable);
            return [variable.index, variable.sort];
        }
        if (!Array.isArray(t) || t.length < 2) throw new Error("Missing operator or argument");
        if (t.length-1 > remaining) throw new Error("Pattern too large");
        return [name(t[0]), ...t.slice(1).map(arg => visit(arg, depth+1))];
    }
    return JSON.stringify(visit(term, 0));
}

/** A row is a single reviewed observation. A node can contribute several independent rows. */
export function profileIndex(profiles: Iterable<Profile>, vocabularies: Readonly<Record<string, Vocabulary>> = {}) {
    const classify = new Map(Object.entries(vocabularies).map(([axis, v]) => [axis, classifier(v)]));
    const versions = Object.fromEntries(Object.entries(vocabularies).map(([axis,v]) => [axis,v.version]));
    type Column = Feature & { rows: Set<string> };
    const columns = new Map<string, Map<string, Column>>();
    const rows = new Map<string, { candidate: Candidate; node: string; features: Column[] }>();
    const nodes = new Map<string, Candidate[]>();
    for (const profile of profiles) {
        const id = name(profile.versionId);
        const node = name(profile.node);
        if (rows.has(id)) throw new Error("Duplicate observation");
        const features: Column[] = [];
        const facets: Record<string, readonly string[]> = Object.create(null);
        function index(axis: string, value: string) {
            const values = columns.get(axis) ?? new Map<string, Column>();
            const column = values.get(value) ?? { facet: axis, value, rows: new Set<string>() };
            column.rows.add(id);
            features.push(column);
            values.set(value, column);
            columns.set(axis, values);
        }
        for (const [axis, values] of Object.entries(profile.facets)) {
            if (name(axis).startsWith("@") || !Array.isArray(values)) throw new Error("Invalid facet");
            const classification = classify.get(axis)?.(values);
            facets[axis] = classification?.values ?? [...new Set(values.map(name))];
            if (classification) {
                for (const category of classification.categories) index(axis, category.id);
            } else {
                for (const value of facets[axis]) index(axis, value);
            }
        }
        for (const [axis, pattern] of Object.entries(profile.patterns ?? {})) {
            const key = "@" + name(axis);
            const value = patternKey(pattern);
            facets[key] = [value];
            index(key, value);
        }
        const candidate = { id, facets };
        rows.set(id, { candidate, node, features });
        const siblings = nodes.get(node) ?? [];
        siblings.push(candidate);
        nodes.set(node, siblings);
    }

    function requireRow(id: string) {
        const row = rows.get(id);
        if (!row) throw new Error("Unknown observation");
        return row;
    }

    // Intersect the smallest posting first. Compute only the requested closed group.
    function group(filters: readonly Feature[]) {
        const required: Column[] = [];
        for (const { facet, value } of filters) {
            const canonical = classify.get(facet)?.([value]).values[0] ?? value;
            const column = columns.get(facet)?.get(canonical);
            if (!column) return { versions, matches: [], common: [] };
            required.push(column);
        }
        required.sort((a,b) => a.rows.size-b.rows.size);
        const matches: { node: string; versionId: string }[] = [];
        let common: Set<Column> | undefined;
        for (const id of required[0]?.rows ?? rows.keys()) {
            if (!required.every(column => column.rows.has(id))) continue;
            const row = requireRow(id);
            matches.push({ node: row.node, versionId: id });
            if (!common) common = new Set(row.features);
            else for (const col of common) if (!col.rows.has(id)) common.delete(col);
        }
        return { versions, matches, common: Array.from(common ?? [], ({ facet, value }) => ({ facet, value })) };
    }

    function near(versionId: string, rule: Rule, k: number) {
        const source = requireRow(versionId);
        const measure = comparison(source.candidate, rule);
        function* scores() {
            for (const [id, observations] of nodes) {
                if (id === source.node) continue;
                let best = measure(observations[0]), possible = best;
                for (let i = 1; i < observations.length; i++) {
                    const score = measure(observations[i]);
                    if (score.upper < best.upper || (score.upper === best.upper && score.id < best.id)) best = score;
                    if (score.lower < possible.lower || (score.lower === possible.lower && score.id < possible.id)) possible = score;
                }
                // Both bounds minimize whole observations, never independently chosen dimensions.
                yield { id, eligible: true, lower: possible.lower, upper: best.upper, possible, best };
            }
        }
        return { versionId, versions, ruleVersion: rule.version, ...rankBounds(scores(), k, true) };
    }
    /** Learn one local template, then compare once per distinct normalized pattern. */
    function family(axis: string, seeds: readonly string[]) {
        if (new Set(seeds).size < 2) throw new Error("Need distinct observations");
        const facet = "@" + name(axis);
        const keys = seeds.map(id => {
            const key = requireRow(id).candidate.facets[facet]?.[0];
            if (!key) throw new Error("Missing seed pattern");
            return key;
        });
        const { template, match } = generalize(keys);
        const matches: { node: string; versionId: string; bindings: Shape[] }[] = [];
        let unknown = rows.size;
        for (const [key, column] of columns.get(facet)!) {
            unknown -= column.rows.size;
            const bindings = match(key);
            if (!bindings) continue;
            for (const versionId of column.rows) matches.push({ node: requireRow(versionId).node, versionId, bindings });
        }
        return { axis, seeds, template, matches, unknown };
    }
    function weights(a: Rule, b: Rule, probes: readonly Contrast[]) {
        return calibrate(a,b,probes,id => requireRow(id).candidate);
    }
    return { group, near, family, weights };
}
