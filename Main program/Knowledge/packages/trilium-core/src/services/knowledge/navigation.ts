import type { Condition } from "./conditions.js";
import { checkId } from "./inference.js";
import { projectRelations, type Assertion } from "./relations.js";

export interface Policy {
    version: string;
    /** Explicit view strengths override note metadata. A terminal move cannot act as an intermediate step. */
    moves: readonly { predicate: string; reverse?: boolean; strength: number; terminal?: boolean }[];
}

export type Member = string | { id: string; weight: number };
export type Arrival = "any" | "forward" | "reverse";
export class SearchBudgetExceeded extends Error {}
type Fact = ReturnType<typeof projectRelations>[number];
export type Move = { fact: Fact; reverse: boolean; strength: number; terminal: boolean };
export type Hop = Move & { from: string; to: string; chance: number };
export type Arc = { from: string; to: string; moves: Move[]; onward?: Move; divisor: number };
type Cell = { reach: number; previous: number; first: number; direct: number; pathMass: number; next?: Arc };

function finish(arc: Arc, arrival: Arrival) {
    return arrival === "any" ? arc.moves[0] : arc.moves.find(m => m.reverse === (arrival === "reverse"));
}

function checkBudget(scale: number, maxVisits: number, arrival: Arrival) {
    if (!Number.isFinite(scale) || scale < 0 || !Number.isSafeInteger(Math.ceil(scale))
        || !Number.isSafeInteger(maxVisits) || maxVisits < 0 || !["any","forward","reverse"].includes(arrival)) {
        throw new Error("Invalid navigation scale, budget or direction");
    }
}

export function union(...groups: readonly (readonly Member[])[]) {
    const weights = new Map<string,number>();
    for (const group of groups) for (const member of group) {
        const { id, weight } = typeof member === "string" ? { id: member, weight: 1 } : member;
        if (!id.trim() || !Number.isFinite(weight) || weight <= 0 || weight > 1) throw new Error("Invalid membership");
        weights.set(id,Math.max(weight,weights.get(id) ?? 0));
    }
    return Array.from(weights, ([id,weight]) => ({ id, weight }));
}

export function byId(a: string, b: string) {
    return a < b ? -1 : a > b ? 1 : 0;
}

/** Compile once per complete, authorized snapshot, context and navigation policy. */
export function navigation(graph: { nodes: readonly { id: string }[]; assertions: readonly Assertion[] },
                           given: readonly Condition[], policy: Policy) {
    const scope = new Set<string>();
    for (const node of graph.nodes) checkId(scope,node.id);
    function requireNode(id: string) {
        if (!scope.has(id)) throw new Error("Outside navigation snapshot");
    }
    if (!policy.version.trim()) throw new Error("Missing policy version");
    const routes = new Map<string, Policy["moves"][number][]>();
    for (const move of policy.moves) {
        const row = routes.get(move.predicate) ?? [];
        if (!move.predicate.trim() || (move.reverse !== undefined && typeof move.reverse !== "boolean")
            || (move.terminal !== undefined && typeof move.terminal !== "boolean") || !Number.isFinite(move.strength) || move.strength <= 0 || move.strength > 1
            || row.some(m => !!m.reverse === !!move.reverse)) throw new Error("Invalid or duplicate move");
        row.push(move);
        routes.set(move.predicate,row);
    }
    const outgoing = new Map<string,Map<string,Arc>>(), incoming = new Map<string,Arc[]>();
    const facts = projectRelations([...scope],graph.assertions,[...routes.keys()],given);
    for (const fact of facts) {
        if (fact.subject === fact.object) continue;
        for (const rule of routes.get(fact.predicate)!) {
            const { reverse = false, terminal = false, strength } = rule;
            const [from,to] = reverse ? [fact.object,fact.subject] : [fact.subject,fact.object];
            const row = outgoing.get(from) ?? new Map<string,Arc>();
            const arc: Arc = row.get(to) ?? { from, to, moves: [], divisor: 1 };
            arc.moves.push({ fact, reverse, strength, terminal });
            row.set(to,arc);
            outgoing.set(from,row);
        }
    }
    for (const row of outgoing.values()) {
        let sum = 0;
        for (const arc of row.values()) {
            arc.moves.sort((a,b) => b.strength-a.strength || byId(a.fact.predicate,b.fact.predicate)
                || Number(a.reverse)-Number(b.reverse));
            arc.onward = arc.moves.find(move => !move.terminal);
            sum += arc.moves[0].strength;
            const back = incoming.get(arc.to) ?? [];
            back.push(arc);
            incoming.set(arc.to,back);
        }
        for (const arc of row.values()) arc.divisor = Math.max(1,sum);
    }

    // Propagate only first arrivals, in reverse. A goal absorbs paths immediately.
    function toward(goals: readonly string[], scale: number, maxVisits = 2_000_000, arrival: Arrival = "any",
                    stop: readonly string[] = []) {
        checkBudget(scale,maxVisits,arrival);
        if (!goals.length) throw new Error("Missing goals");
        const targets = new Set(goals);
        const blocked = new Set(stop);
        for (const id of blocked) {
            requireNode(id);
            if (targets.has(id)) throw new Error("Overlapping absorbing nodes");
        }
        let frontier = new Map<string,number>();
        const cells = new Map<string,Cell>();
        for (const target of targets) {
            requireNode(target);
            frontier.set(target,1);
            cells.set(target,{ reach: 1, previous: 1, first: 0, direct: 0, pathMass: 1 });
        }
        let visits = 0;
        for (let d = 1; frontier.size && d <= Math.ceil(scale); d++) {
            const next = new Map<string,number>();
            const fraction = Math.min(1,scale-(d-1));
            for (const [id,mass] of frontier) {
                const suffix = cells.get(id)!;
                for (const arc of incoming.get(id) ?? []) {
                    if (++visits > maxVisits) throw new Error("Navigation work budget exceeded");
                    const move = d === 1 ? finish(arc,arrival) : arc.onward;
                    if (!move || targets.has(arc.from) || blocked.has(arc.from)) continue;
                    const chance = move.strength / arc.divisor;
                    const delta = chance * mass;
                    if (!delta) continue;
                    const cell: Cell = cells.get(arc.from) ?? { reach: 0, previous: 0, first: d, direct: 0, pathMass: 0 };
                    if (d === 1) cell.direct = Math.max(cell.direct,move.strength);
                    cell.reach += fraction*delta;
                    cell.previous += Math.min(1,Math.max(0,scale-d))*delta;
                    // Keep one strongest shortest witness, with a strictly decreasing remaining depth.
                    const pathMass = chance * suffix.pathMass;
                    if (cell.first === d && (pathMass > cell.pathMass ||
                        (pathMass === cell.pathMass && (!cell.next || id < cell.next.to)))) {
                        cell.next = arc;
                        cell.pathMass = pathMass;
                    }
                    cells.set(arc.from,cell);
                    next.set(arc.from,(next.get(arc.from) ?? 0) + delta);
                }
            }
            frontier = next;
        }

        function score(id: string) {
            requireNode(id);
            return Math.min(1,cells.get(id)?.reach ?? 0);
        }
        function trail(start: string, first = cells.get(start)?.next) {
            const path: Hop[] = [];
            let arc = first;
            while (arc) {
                const move = targets.has(arc.to) ? finish(arc,arrival)! : arc.onward!;
                path.push({ from: arc.from, to: arc.to, ...move, chance: move.strength/arc.divisor });
                arc = cells.get(arc.to)!.next;
            }
            return path;
        }
        function describe(id: string) {
            const reach = score(id);
            const cell = cells.get(id);
            return { id, reach, first: cell?.first ?? null, direct: cell?.direct ?? 0,
                gain: reach - Math.min(1,cell?.previous ?? 0), path: trail(id) };
        }
        function guide(id: string, limit: number) {
            const reach = score(id);
            if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("Invalid guide limit");
            const choices: { arc: Arc; contribution: number }[] = [];
            if (reach && !targets.has(id)) for (const arc of outgoing.get(id)?.values() ?? []) {
                const end = targets.has(arc.to);
                const move = end ? finish(arc,arrival) : arc.onward;
                const after = end ? Math.min(1,scale) : cells.get(arc.to)?.previous;
                if (move && after) choices.push({ arc, contribution: move.strength / arc.divisor * after });
            }
            choices.sort((a,b) => b.contribution-a.contribution || byId(a.arc.to,b.arc.to));
            const steps: { next: string; contribution: number; path: Hop[]; alternatives: Move[] }[] = [];
            let displayed = 0;
            for (const {arc,contribution} of choices) {
                if (steps.length === limit) break;
                const path = trail(id,arc);
                if (path.some(step => step.to === id)) continue;
                steps.push({ next: arc.to, contribution, path, alternatives: arc.moves });
                displayed += contribution;
            }
            return { reach, atGoal: targets.has(id), steps, remaining: targets.has(id) ? 0 : Math.max(0,reach-displayed) };
        }
        function members() {
            return Array.from(cells.keys(), id => ({ id, weight: score(id) }));
        }
        function from(group: readonly Member[]) {
            let overlap = 0, external = 0, covered = 0, total = 0, gain = 0;
            for (const { id, weight } of union(group)) {
                const value = score(id);
                if (targets.has(id)) { overlap += weight; continue; }
                external += weight;
                if (value > 0) covered += weight;
                total += weight*value;
                gain += weight*(value-Math.min(1,cells.get(id)?.previous ?? 0));
            }
            return { overlap, external, covered, reach: external ? total/external : null, gain: external ? gain/external : null };
        }
        return { goals: [...targets], version: policy.version, scale, arrival, visits, score, describe, guide, members, from };
    }

    /** Suggest unfamiliar destinations without having a landmark in advance. Repeated visits
     * give an upper bound only. Confirm contenders by absorbing the target on first contact. */
    function discover(group: readonly Member[], scale: number, limit: number,
                      { arrival = "any" as Arrival, exclude = [] as readonly string[], maxVisits = 2_000_000 } = {}) {
        checkBudget(scale,maxVisits,arrival);
        if (!Number.isSafeInteger(limit) || limit < 1 || !group.length) throw new Error("Invalid discovery request");
        const sources = union(group);
        const omitted = new Set(exclude);
        const total = sources.reduce((sum,m) => sum+m.weight,0);
        let wave = new Map<string,number>(), visits = 0;
        const upper = new Map<string,{ bound: number; first: number; exact: boolean }>();
        for (const { id,weight } of sources) {
            requireNode(id);
            omitted.add(id);
            wave.set(id,weight/total);
        }
        const starts = wave;
        for (let depth=1; depth<=Math.ceil(scale) && wave.size; depth++) {
            const next = new Map<string,number>();
            for (const [id,mass] of wave) for (const arc of outgoing.get(id)?.values() ?? []) {
                if (++visits > maxVisits) throw new Error("Navigation work budget exceeded");
                const last = finish(arc,arrival);
                if (!omitted.has(arc.to)) {
                    // Record arrivals in either direction, even when an arrival cannot score.
                    // Without self-loops a repeat requires at least two more moves.
                    const entry = upper.get(arc.to) ?? { bound: 0, first: depth, exact: true };
                    if (last) {
                        const value = mass * (last.strength/arc.divisor) * Math.min(1,scale-(depth-1));
                        entry.bound = Math.min(1,entry.bound+value);
                        if (depth-entry.first >= 2) entry.exact = false;
                    }
                    upper.set(arc.to,entry);
                }
                if (arc.onward && depth < scale) {
                    const value = mass * (arc.onward.strength/arc.divisor);
                    if (value) next.set(arc.to,(next.get(arc.to) ?? 0)+value);
                }
            }
            wave = next;
        }

        const order = [...upper].filter(([,v]) => v.bound > 0)
            .sort(([a,x],[b,y]) => y.bound-x.bound || byId(a,b));
        type Result = { id: string; reach: number; witness?: ReturnType<Field["describe"]> };
        const rows: Result[] = [];
        let checked = 0;
        function confirm(id: string) {
            const field = toward([id],scale,maxVisits-visits,arrival);
            visits += field.visits;
            checked++;
            let reach = 0, best = 0, origin = "";
            for (const [start,weight] of starts) {
                const part = weight*field.score(start);
                reach += part;
                if (part > best || (part === best && start < origin)) { best = part; origin = start; }
            }
            return { id, reach: Math.min(1,reach), witness: origin ? field.describe(origin) : undefined };
        }
        function trim() {
            rows.sort((a,b) => b.reach-a.reach || byId(a.id,b.id));
            if (rows.length > limit+1) rows.length = limit+1;
        }
        for (const [id,{bound,exact}] of order) {
            // Between trims the previous cutoff stays conservative.
            if (rows.length >= limit && bound + 1e-12 < rows[limit-1].reach) break;
            const result = exact ? { id, reach: bound } : confirm(id);
            if (!result.reach) continue;
            rows.push(result);
            if (rows.length === limit || rows.length >= 2*(limit+1)) trim();
        }
        trim();
        const page = rows.slice(0,limit).map(row => {
            const witness = row.witness ?? confirm(row.id).witness;
            if (!witness) throw new Error("Unresolved navigation witness");
            return { ...row, witness };
        });
        return { version: policy.version, scale, arrival, visits, checked, candidates: order.length,
            rows: page, tiedOutside: rows.length>limit && rows[limit-1].reach-rows[limit].reach <= 1e-12 };
    }
    // Expected maximum target membership encountered on a path, excluding initial overlap.
    function response(group: readonly Member[], goals: readonly Member[], tolerance: number, maxVisits: number) {
        checkBudget(0,maxVisits,"any");
        if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance >= 1 || !group.length || !goals.length) {
            throw new Error("Invalid response query");
        }
        const rewards = new Map(union(goals).map(m => [m.id,m.weight]));
        const sources = union(group);
        let visits = 0, overlap = 0, external = 0, pending = 0;
        function visit(count=1) {
            visits += count;
            if (visits > maxVisits) throw new SearchBudgetExceeded("Response work budget exceeded");
        }
        for (const {id,weight} of sources) {
            requireNode(id);
            const shared = rewards.get(id) ?? 0;
            overlap += weight*shared;
            external += weight*(1-shared);
        }
        for (const id of rewards.keys()) requireNode(id);
        // Integrate over the distinct membership levels. A weak peripheral hit
        // absorbs only its share, leaving the stronger levels free to continue.
        const slices:{level:number; reachable:Set<string>; wave:Map<string,number>}[] = [];
        let previous = 0;
        for (const level of [...new Set(rewards.values())].sort((a,b)=>a-b)) {
            if (!external) break;
            visit(sources.length+rewards.size);
            const reachable = new Set<string>();
            for (const [id,w] of rewards) if (w>=level) reachable.add(id);
            for (const id of reachable) {
                for (const arc of incoming.get(id) ?? []) {
                    visit();
                    if ((rewards.get(id) ?? 0)>=level || arc.onward) reachable.add(arc.from);
                }
            }
            const wave = new Map<string,number>();
            for (const {id,weight} of sources) {
                if (!reachable.has(id) || (rewards.get(id) ?? 0)>=level) continue;
                const mass = weight*(level-previous)/external;
                wave.set(id,mass);
                pending += mass;
            }
            previous = level;
            if (wave.size) slices.push({level,reachable,wave});
        }
        const cumulative = [0];
        while (pending > tolerance) {
            let gain = 0;
            pending = 0;
            for (const slice of slices) {
                if (!slice.wave.size) continue;
                const next = new Map<string,number>();
                for (const [id,mass] of slice.wave) for (const arc of outgoing.get(id)?.values() ?? []) {
                    visit();
                    if (!slice.reachable.has(arc.to)) continue;
                    if ((rewards.get(arc.to) ?? 0)>=slice.level) gain += mass*(arc.moves[0].strength/arc.divisor);
                    else if (arc.onward) {
                        const value = mass*(arc.onward.strength/arc.divisor);
                        if (value) next.set(arc.to,(next.get(arc.to) ?? 0)+value);
                        pending += value;
                    }
                }
                slice.wave = next;
            }
            cumulative.push(Math.min(1,cumulative[cumulative.length-1]+gain));
        }
        return { overlap, external, cumulative, residual: Math.min(1,pending), visits };
    }
    function exits(id: string) {
        requireNode(id);
        return outgoing.get(id)?.values() ?? [];
    }
    // Actual orientations only. Policy reversals are navigation aids, never
    // additional evidence in a structural projection.
    function contacts() {
        return facts.flatMap(f=>f.supports.map(({id})=>({id,subject:f.subject,object:f.object,predicate:f.predicate})));
    }
    const contactCount=facts.reduce((count,f)=>count+f.supports.length,0);
    return { toward, discover, response, exits, contacts, contactCount, contains: (id: string) => scope.has(id),
        allows: (predicate: string) => routes.has(predicate), version: policy.version };
}

export type Navigation = ReturnType<typeof navigation>;
export type Field = ReturnType<Navigation["toward"]>;
