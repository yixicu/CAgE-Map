import { checkId } from "./inference.js";
import { byId, union, type Field, type Member, type Navigation } from "./navigation.js";

export interface Landmark { id: string; goals: readonly string[] }
type Step = ReturnType<Field["guide"]>["steps"][number];
type Arm = { landmark: string; step: Step };
type Bridge = { id: string; strength: number; arms: Arm[] };
type Coverage = { landmark: string; entry: string; low: number; high: number };

function validateLimit(limit: number) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("Invalid display budget");
}

/** Compare a small set of tasks in one view. An entry may simultaneously serve several tasks. */
export function survey(network: Navigation, landmarks: readonly Landmark[], scale: number,
                       exclude: readonly string[] = [], maxVisits = 2_000_000) {
    if (!landmarks.length) throw new Error("Missing landmarks");
    const fields = new Map<string,Field>();
    const seen = new Set<string>();
    const destinations = new Set<string>();
    const omit = new Set(exclude);
    const candidates = new Map<string, Map<string,number>>();
    let visits = 0;
    for (const item of landmarks) {
        checkId(seen,item.id);
        checkId(destinations,JSON.stringify([...new Set(item.goals)].sort()));
        for (const id of item.goals) omit.add(id);
    }
    for (const item of landmarks) {
        const field = network.toward(item.goals,scale,maxVisits-visits);
        visits += field.visits;
        fields.set(item.id,field);
        for (const { id,weight } of field.members()) {
            if (omit.has(id)) continue;
            const row = candidates.get(id) ?? new Map<string,number>();
            row.set(item.id,weight);
            candidates.set(id,row);
        }
    }

    function field(key: string) {
        const found = fields.get(key);
        if (!found) throw new Error("Unknown landmark");
        return found;
    }

    function select(limit: number, prior: Set<string>, retain: boolean) {
        const best = new Map<string,number>();
        const allocations: Coverage[] = [];
        const entries: { id: string; gain: number; ties: number; directions: { landmark: string; route: ReturnType<Field["describe"]> }[] }[] = [];
        while (entries.length < limit) {
            let winner = "", increase = 0, ties = 0;
            for (const [id,row] of candidates) {
                if (retain && !prior.has(id)) continue;
                let gain = 0;
                // Diminishing returns for improving a direction that already has a good entry.
                for (const [key,value] of row) gain += Math.max(0,Math.sqrt(value)-Math.sqrt(best.get(key) ?? 0));
                if (gain > increase) {
                    winner = id;
                    increase = gain;
                    ties = 0;
                } else if (gain && gain === increase) {
                    ties++;
                    if (prior.has(id) === prior.has(winner) ? id < winner : prior.has(id)) winner = id;
                }
            }
            if (!increase) break;
            const directions = Array.from(candidates.get(winner)!, ([key,value]) => {
                const low = best.get(key) ?? 0;
                if (value > low) {
                    allocations.push({ landmark: key, entry: winner, low, high: value });
                    best.set(key,value);
                }
                return { landmark: key, route: field(key).describe(winner) };
            });
            entries.push({ id: winner, gain: increase/fields.size, ties, directions });
        }
        const coverage = [...best.values()].reduce((sum,x) => sum+x,0)/fields.size;
        const utility = entries.reduce((sum,x) => sum+x.gain,0);
        return { entries, allocations, coverage, utility, unrepresented: [...fields.keys()].filter(k => !best.has(k)) };
    }

    function overview(limit: number, previous: readonly string[] = []) {
        validateLimit(limit);
        const prior = new Set(previous);
        const proposed = select(limit,prior,false);
        if (prior.size) {
            // Re-evaluate old entries from scratch. Never carry scores or paths across a zoom.
            const kept = select(limit,prior,true);
            if (kept.utility > proposed.utility ||
                (kept.utility === proposed.utility && kept.entries.length <= proposed.entries.length
                    && kept.unrepresented.length <= proposed.unrepresented.length
                    && proposed.entries.some(e => !prior.has(e.id)))) return kept;
        }
        return proposed;
    }

    function compare(left: string, right: string) {
        const a = field(left), b = field(right);
        let common = 0, total = 0;
        for (const row of candidates.values()) {
            const x = row.get(left) ?? 0, y = row.get(right) ?? 0;
            common += Math.min(x,y);
            total += Math.max(x,y);
        }
        return { leftToRight: b.from(a.goals), rightToLeft: a.from(b.goals),
            shared: common, combined: total, overlap: total ? common/total : null };
    }

    // The same question can have different local answers. Compare the uses of each role
    // and expose the two real routes, without inventing an edge between their endpoints.
    function analogy(left: readonly Member[], right: readonly Member[]) {
        const a = union(left), b = union(right);
        for (const item of [...a,...b]) field(landmarks[0].id).score(item.id);
        const sharedIds = new Set(a.map(x=>x.id));
        const overlap = new Set(b.filter(x=>sharedIds.has(x.id)).map(x=>x.id));
        const sources = [a,b].map(list => list.filter(x=>!overlap.has(x.id)));
        let common = 0, total = 0, leftMass = 0, rightMass = 0;
        const roles = Array.from(fields, ([landmark, projection]) => {
            const [first,second] = sources.map(group => {
                const record = projection.from(group);
                let origin = "", strongest = 0;
                for (const { id,weight } of group) {
                    const value = projection.score(id)*weight;
                    if (value>strongest && !projection.goals.includes(id)) {
                        strongest = value;
                        origin = id;
                    }
                }
                return { ...record, witness: origin ? projection.describe(origin) : null };
            });
            const x = first.reach ?? 0, y = second.reach ?? 0;
            leftMass += x;
            rightMass += y;
            common += Math.min(x,y);
            total += Math.max(x,y);
            return { landmark, left:first, right:second, shared:Math.min(x,y) };
        });
        return { roles, overlap:[...overlap], agreement:leftMass && rightMass ? common/total : null,
            sharedStrength:common/fields.size };
    }

    // Require two different exits. A common trunk alone cannot make every upstream node a bridge.
    function bridges(left: string, right: string, limit: number) {
        validateLimit(limit);
        const l = field(left).goals, r = field(right).goals;
        // Reaching the other clue first is a failure. Keep its weight in the denominator.
        const a = network.toward(l,scale,maxVisits,"any",r);
        const b = network.toward(r,scale,maxVisits-a.visits,"any",l);
        const found: Bridge[] = [];
        let count = 0;
        function trim() {
            found.sort((x,y) => y.strength-x.strength || byId(x.id,y.id));
            if (found.length > limit+1) found.length = limit+1;
        }
        for (const [id,row] of candidates) {
            if (!row.has(left) || !row.has(right)) continue;
            // Each exit can disqualify at most one on the opposite side.
            const first = a.guide(id,2).steps, second = b.guide(id,2).steps;
            let best: Bridge | undefined;
            for (const x of first) for (const y of second) {
                if (x.next === y.next) continue;
                const strength = Math.min(x.contribution,y.contribution);
                if (!best || strength > best.strength) {
                    best = { id, strength, arms: [{landmark:left,step:x},{landmark:right,step:y}] };
                }
            }
            if (best) {
                found.push(best);
                count++;
                if (found.length >= 2*(limit+1)) trim();
            }
        }
        trim();
        return { count, rows: found.slice(0,limit), visits: a.visits+b.visits,
            tiedOutside: found.length > limit && found[limit-1].strength-found[limit].strength <= 1e-12 };
    }
    return { version: network.version, scale, visits, field, overview, compare, analogy, bridges };
}

// For each question the selected entries cover disjoint intervals [0, best reach].
// Intersect the intervals across views. These are changes of representation, never graph edges.
function changes(before: Coverage[], after: Coverage[]) {
    const shifts: { landmark: string; from: string | null; to: string | null; amount: number }[] = [];
    for (const a of before) {
        let high = 0;
        for (const b of after) {
            if (a.landmark !== b.landmark) continue;
            high = Math.max(high,b.high);
            const amount = Math.min(a.high,b.high)-Math.max(a.low,b.low);
            if (amount > 0 && a.entry !== b.entry) shifts.push({ landmark:a.landmark, from:a.entry, to:b.entry, amount });
        }
        const lost = a.high-Math.max(a.low,high);
        if (lost>0) shifts.push({ landmark:a.landmark, from:a.entry, to:null, amount:lost });
    }
    const prior = new Map(before.map(a => [a.landmark,a.high]));
    for (const b of after) {
        const gain = b.high - Math.max(b.low,prior.get(b.landmark) ?? 0);
        if (gain>0) shifts.push({ landmark:b.landmark, from:null, to:b.entry, amount:gain });
    }
    return shifts;
}

/** Keep only the summaries, not the full projections at every resolution. */
export function zoom(network: Navigation, landmarks: readonly Landmark[], scales: readonly number[],
                     limit: number, maxVisits = 2_000_000) {
    let previous: string[] = [];
    let before: Coverage[] = [];
    return scales.map(scale => {
        const view = survey(network,landmarks,scale,[],maxVisits);
        maxVisits -= view.visits;
        const summary = view.overview(limit,previous);
        const ids = summary.entries.map(row => row.id);
        const entered = ids.filter(id => !previous.includes(id));
        const retired = previous.filter(id => !ids.includes(id));
        const shifts = changes(before,summary.allocations);
        before = summary.allocations;
        previous = ids;
        return { version: network.version, scale, entered, retired, shifts, ...summary };
    });
}
