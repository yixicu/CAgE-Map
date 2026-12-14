import { context, type Condition } from "./conditions.js";
import { available, checkId, type Reviewed } from "./inference.js";

export interface Assertion extends Reviewed {
    subject: string;
    predicate: string;
    object: string;
    basis: string;
}

/** Only node-to-node assertions from the authorized snapshot belong here. */
export function projectRelations(nodes: readonly string[], assertions: readonly Assertion[],
                                 predicates: readonly string[], given: readonly Condition[]) {
    const evaluate = context(given);
    const scope = new Set(nodes);
    const allowed = new Set(predicates);
    const ids = new Set<string>();
    const facts = new Map<string, { subject: string; predicate: string; object: string; supports: Assertion[] }>();
    for (const item of assertions) {
        checkId(ids, item.id);
        const { subject, predicate, object } = item;
        if (!scope.has(subject) || !scope.has(object) || !allowed.has(predicate) || !available(item, evaluate)) continue;
        const key = JSON.stringify([subject, predicate, object]);
        const fact = facts.get(key) ?? { subject, predicate, object, supports: [] };
        fact.supports.push(item);
        facts.set(key, fact);
    }
    return [...facts.values()];
}

type Fact = ReturnType<typeof projectRelations>[number];
type Direction = "forward" | "reverse" | "both";
type Hop = { fact: Fact; reversed: boolean; from: string; to: string; predicate?: string };

/** Backlinks refer to the original support. Only a declared inverse gets a predicate. */
export function relationIndex(facts: readonly Fact[], inverses: readonly (readonly [string,string])[] = []) {
    const inverse = new Map<string, string>();
    for (const [a,b] of inverses) {
        if (!a.trim() || !b.trim() || inverse.has(a) || inverse.has(b)) throw new Error("Invalid inverse pair");
        inverse.set(a,b);
        inverse.set(b,a);
    }
    const graph = new Map<string, Hop[]>();
    function add(hop: Hop) {
        const list = graph.get(hop.from) ?? [];
        list.push(hop);
        graph.set(hop.from, list);
    }
    for (const fact of facts) {
        add({ fact, reversed: false, from: fact.subject, to: fact.object, predicate: fact.predicate });
        add({ fact, reversed: true, from: fact.object, to: fact.subject, predicate: inverse.get(fact.predicate) });
    }
    return {
        links: (id: string) => (graph.get(id) ?? []).filter(hop => !hop.reversed || hop.to !== id),
        path: (start: string, end: string, direction: Direction, maxDepth: number, maxVisits = 10000) =>
            traverse(graph, start, end, direction, maxDepth, maxVisits)
    };
}

/** Shortest navigation path within the selected types and context. Never a proof. */
export function findPath(facts: readonly Fact[], start: string, end: string,
                         direction: Direction, maxDepth: number, maxVisits = 10000) {
    return relationIndex(facts).path(start, end, direction, maxDepth, maxVisits);
}

function traverse(graph: Map<string, Hop[]>, start: string, end: string, direction: Direction, maxDepth: number, maxVisits: number) {
    if (!["forward", "reverse", "both"].includes(direction) || !Number.isSafeInteger(maxDepth) || maxDepth < 0
        || !Number.isSafeInteger(maxVisits) || maxVisits < 1) {
        throw new Error("Invalid traversal limits");
    }
    const previous = new Map<string, Hop>();
    const queue = [{ id: start, depth: 0 }];
    let visits = 0;
    for (let i = 0; i < queue.length && start !== end && !previous.has(end); i++) {
        const { id, depth } = queue[i];
        if (depth >= maxDepth) continue;
        for (const hop of graph.get(id) ?? []) {
            if (direction !== "both" && hop.reversed !== (direction === "reverse")) continue;
            if (++visits > maxVisits) return { status: "truncated", path: [] };
            if (hop.to === start || previous.has(hop.to)) continue;
            previous.set(hop.to, hop);
            if (hop.to === end) break;
            queue.push({ id: hop.to, depth: depth + 1 });
        }
    }
    if (start !== end && !previous.has(end)) return { status: "not-found-within-depth", path: [] };
    const path: Hop[] = [];
    let last = previous.get(end);
    while (last) {
        path.push(last);
        last = previous.get(last.from);
    }
    return { status: "found", path: path.reverse() };
}
