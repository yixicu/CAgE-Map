import { context, type Condition, type Verdict } from "./conditions.js";

export interface Reviewed {
    id: string;
    review: "pending" | "verified" | "rejected" | "revoked";
    evidence: "current" | "stale";
    evidenceId?: string;
    conditions: readonly Condition[];
}

export type Basis = { id: string; conclusion: string; conditions: readonly Condition[] } & (
    { kind: "foundation" } |
    { kind: "step"; premises: readonly string[]; ruleVersion: string }
);

export type Support = Reviewed & Basis;

export interface Snapshot {
    /** Exactly one authorized version per statement. Every active step must be complete. */
    statements: readonly { id: string; versionId: string }[];
    supports: readonly Support[];
    assumptions: readonly string[];
    context: readonly Condition[];
    /** Reviewed sets whose members cannot all hold in this same scope. */
    incompatible?: readonly { id: string; members: readonly string[] }[];
}

export function available(item: Reviewed, evaluate: (terms: readonly Condition[]) => Verdict) {
    return item.review === "verified" && item.evidence === "current" && evaluate(item.conditions) === "met";
}

export function checkId(ids: Set<string>, id: string) {
    if (typeof id !== "string" || !id.trim() || ids.has(id)) throw new Error("Missing or duplicate identity");
    ids.add(id);
}

export function inputs(support: Basis): readonly string[] {
    if (support.kind === "foundation") {
        if ("premises" in support || "ruleVersion" in support) throw new Error("Invalid foundation");
        return [];
    }
    if (support.kind !== "step" || typeof support.ruleVersion !== "string" || !support.ruleVersion.trim()
        || !Array.isArray(support.premises) || !support.premises.length) throw new Error("Invalid derivation step");
    return support.premises;
}

// AND within a step, OR across supports. Start from scratch after every withdrawal.
function closure(active: Support[], assumptions: readonly string[], excluded: Set<string>) {
    const queue: string[] = [];
    const chosen = new Map<string, Support | null>();
    const waiting = new Map<string, Support[]>();
    const missing = new Map<Support, number>();
    const contextual: Support[] = [];
    let head = 0, allowContext = false;
    function accept(id: string, support: Support | null) {
        if (excluded.has(id) || chosen.has(id)) return;
        if (!allowContext && support?.conditions.length) {
            contextual.push(support);
            return;
        }
        chosen.set(id, support);
        queue.push(id);
    }
    for (const support of active) {
        if (support.kind === "foundation") {
            accept(support.conclusion, support);
            continue;
        }
        const premises = new Set(support.premises);
        missing.set(support, premises.size);
        for (const id of premises) {
            const steps = waiting.get(id) ?? [];
            steps.push(support);
            waiting.set(id, steps);
        }
    }
    function saturate() {
        while (head < queue.length) {
            for (const step of waiting.get(queue[head++]) ?? []) {
                const count = missing.get(step)! - 1;
                missing.set(step, count);
                if (count === 0) accept(step.conclusion, step);
            }
        }
    }
    saturate();
    const unconditional = queue.length;
    allowContext = true;
    for (const support of contextual) accept(support.conclusion, support);
    saturate();
    const established = queue.length;
    for (const id of assumptions) accept(id, null);
    saturate();

    // Trace only the reachable proof. A queue position orders every premise before its first use.
    const order = new Map(queue.map((id,i) => [id,i]));
    function level(id: string) {
        const index = order.get(id);
        if (index === undefined) return 0;
        return index < unconditional ? 3 : index < established ? 2 : 1;
    }
    function trace(targets: Iterable<string>) {
        const needed = new Set(targets);
        const proof: Support[] = [];
        const assumed: string[] = [];
        for (const id of needed) {
            const support = chosen.get(id);
            if (support === null) assumed.push(id);
            if (!support) continue;
            proof.push(support);
            for (const premise of inputs(support)) needed.add(premise);
        }
        proof.sort((a,b) => order.get(a.conclusion)! - order.get(b.conclusion)!);
        return { proof, assumptions: assumed, conditions: proof.flatMap(s => s.conditions) };
    }
    return { level, trace, chosen, waiting };
}

export function analyze(input: Snapshot) {
    const evaluate = context(input.context);
    const statements = new Set<string>(), versions = new Set<string>();
    for (const { id, versionId } of input.statements) {
        checkId(statements, id);
        checkId(versions, versionId);
    }
    function requireVersion(id: string) {
        if (!versions.has(id)) throw new Error("Incomplete statement snapshot");
    }
    input.assumptions.forEach(requireVersion);
    const constraints = new Set<string>();
    for (const { id, members } of input.incompatible ?? []) {
        checkId(constraints, id);
        if (new Set(members).size < 2) throw new Error("Invalid incompatibility");
        members.forEach(requireVersion);
    }
    const seen = new Set<string>();
    const active: Support[] = [];
    const alternatives = new Map<string, { support: Support; reason: string }[]>();
    for (const support of input.supports) {
        checkId(seen, support.id);
        if (support.review !== "verified") continue;
        const reason = support.evidence === "current" ? evaluate(support.conditions) : "stale";
        if (reason === "met") {
            requireVersion(support.conclusion);
            inputs(support).forEach(requireVersion);
            active.push(support);
        }
        const list = alternatives.get(support.conclusion) ?? [];
        list.push({ support, reason });
        alternatives.set(support.conclusion, list);
    }

    const excluded = new Set<string>();
    const raw = closure(active, input.assumptions, excluded);
    const conflicts = (input.incompatible ?? []).filter(c => c.members.every(id => raw.chosen.has(id)));
    for (const conflict of conflicts) for (const id of conflict.members) excluded.add(id);
    // Quarantine every participant and recompute. Independent proofs elsewhere remain usable.
    const clean = excluded.size ? closure(active, input.assumptions, excluded) : raw;
    // An incoming use is a whole step with all of its co-premises, never a new implication.
    function stepsUsing(versionId: string) {
        requireVersion(versionId);
        return (clean.waiting.get(versionId) ?? []).map(step => {
            const missing = inputs(step).filter(id => !clean.chosen.has(id));
            const state = excluded.has(step.conclusion) || missing.some(id => excluded.has(id)) ? "conflict"
                : missing.length ? "missing-premise" : clean.chosen.get(step.conclusion) === step ? "selected" : "enabled";
            return { step, state, missing };
        });
    }
    function explain(target: string) {
        requireVersion(target);
        const supportIds: string[] = [];
        const blocked: { id: string; reason: string }[] = [];
        const gaps: { conclusion: string; via?: string; reason: string; missing: string[]; conditions?: readonly Condition[] }[] = [];
        const pending = new Set([target]);
        for (const conclusion of pending) {
            const options = alternatives.get(conclusion) ?? [];
            const unresolved = !clean.chosen.has(conclusion);
            if (!options.length && unresolved) gaps.push({ conclusion, reason: "no-support", missing: [] });
            for (const { support, reason } of options) {
                const missing = reason === "met" ? inputs(support).filter(id => !clean.chosen.has(id)) : [];
                const cause = excluded.has(conclusion) ? "conflict" : missing.length ? "missing-premise" : reason;
                if (conclusion === target) {
                    if (cause === "met") supportIds.push(support.id);
                    else blocked.push({ id: support.id, reason: cause });
                }
                if (!unresolved) continue;
                gaps.push({ conclusion, via: support.id, reason: cause, missing, conditions: support.conditions });
                for (const id of missing) pending.add(id);
            }
        }
        const level = clean.level(target);
        const status = excluded.has(target) ? "conflict" : !level ? "not-derived"
            : clean.chosen.get(target) === null ? "assumed" : level === 3 ? "derived" : "conditional";
        return {
            target, context: input.context, status, ...clean.trace([target]), blocked, gaps, conflicts,
            conflictEvidence: raw.trace(excluded),
            // Enabled direct steps can include cycles. Only the traced proof is grounded.
            supportIds
        };
    }
    function rejected(id: string) {
        requireVersion(id);
        return (alternatives.get(id) ?? []).filter(a => a.reason !== "met")
            .map(({support,reason}) => ({ id: support.id, reason }));
    }
    return { explain, stepsUsing, rejected, level: clean.level, conflicts };
}

export function prove(input: Snapshot, target: string) {
    return analyze(input).explain(target);
}

/** Shared losses under explicit interventions. No inference from the number of links. */
export function impact(input: Snapshot, scenarios: readonly { id: string; withdraw: readonly string[] }[]) {
    const before = analyze(input);
    const ids = new Set<string>();
    const known = new Set(input.supports.map(s => s.id));
    return scenarios.map(({ id, withdraw }) => {
        checkId(ids, id);
        const removed = new Set(withdraw);
        if (!removed.size || withdraw.some(key => !known.has(key))) throw new Error("Invalid withdrawal");
        const after = analyze({ ...input, supports: input.supports.filter(s => !removed.has(s.id)) });
        const lost: string[] = [], weakened: string[] = [], gained: string[] = [];
        for (const { versionId: key } of input.statements) {
            const a = before.level(key), b = after.level(key);
            if (a && !b) lost.push(key);
            else if (a > b) weakened.push(key);
            else if (a < b) gained.push(key);
        }
        return { id, withdraw, lost, weakened, gained, conflicts: after.conflicts };
    });
}

const configurations = ["background", "left", "right", "both"] as const;
const patterns = {
    "0001": "joint", "0111": "either", "0101": "left", "0011": "right",
    "1111": "background", "0000": "unresolved"
} as const;

/** Sufficiency relative to a fixed background. Switch only current, reviewed foundations. */
export function interplay(input: Snapshot, left: readonly string[], right: readonly string[], targets: readonly string[]) {
    const evaluate = context(input.context);
    const foundations = new Map(input.supports.map(s => [s.id,s]));
    const groups = [new Set(left),new Set(right)];
    const changed = new Set<string>();
    for (const group of groups) {
        if (!group.size) throw new Error("Missing input group");
        const versions = new Set<string>();
        for (const id of group) {
            const s = foundations.get(id);
            if (!s || s.kind !== "foundation" || !available(s,evaluate)) throw new Error("Ineligible foundation");
            if (changed.has(s.conclusion) || input.assumptions.includes(s.conclusion)) throw new Error("Overlapping inputs");
            versions.add(s.conclusion);
        }
        for (const version of versions) changed.add(version);
    }
    const known = new Set(input.statements.map(s => s.versionId));
    const ids = [...new Set(targets)];
    if (ids.some(id => !known.has(id))) throw new Error("Unknown target version");
    const external = ids.filter(id => !changed.has(id));
    function run(which: typeof configurations[number]) {
        return analyze({ ...input, supports: input.supports.filter(s =>
            (!groups[0].has(s.id) || which === "left" || which === "both") &&
            (!groups[1].has(s.id) || which === "right" || which === "both")) });
    }
    const runs = configurations.map(which => {
        const result = run(which);
        return { which, levels: external.map(result.level), conflicts: result.conflicts,
            rejected: which === "both" ? external.map(result.rejected) : undefined };
    });
    const conflict = runs.some(r => r.conflicts.length);
    const rows = external.map((id,i) => {
        const levels = runs.map(r => r.levels[i]);
        // A temporary assumption is insufficient. A conditional proof needs its context.
        const bits = levels.map(x => Number(x >= 2)).join("");
        const state = conflict ? "conflict" : patterns[bits as keyof typeof patterns] ?? "inconsistent";
        return { id, levels, state, rejected: runs[3].rejected![i] };
    });
    const established = rows.filter(r => r.levels[3] >= 2).length;
    const joint = rows.filter(r => r.state === "joint").length;
    const either = rows.filter(r => r.state === "either").length;
    const denominator = !conflict && established && !rows.some(r => r.state === "inconsistent") ? established : null;
    return {
        left, right, context: input.context, assumptions: input.assumptions, rows,
        excluded: ids.filter(id => changed.has(id)), runs: runs.map(({which,conflicts}) => ({which,conflicts})),
        denominator, jointShare: denominator ? joint/denominator : null, eitherShare: denominator ? either/denominator : null,
        explain: (which: typeof configurations[number], id: string) => run(which).explain(id)
    };
}
