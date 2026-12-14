import { checkId } from "./inference.js";
import { byId, SearchBudgetExceeded } from "./navigation.js";

/** Input is an already authorized projection. No predicates, proofs, names or tags needed. */
export interface Contact { id:string; subject:string; object:string; predicate?:string }
export interface Edge { from:number; to:number; evidence:string[]; types:string[] }
export type Lens = "whole" | "roles";
export interface Partition { round:number; count:number; mergedTies:number; groups:number[]; modularity?:number; expected?:number }
export type Charge = (work:number)=>void;

export function workLimit(limit:number) {
    if (!Number.isSafeInteger(limit) || limit<1) throw new Error("Invalid organization budget");
    let visits = 0;
    return {
        charge(work:number) {
            visits += work;
            if (visits>limit) throw new SearchBudgetExceeded("Organization budget exceeded");
        },
        used:()=>visits
    };
}

export function contacts(links:readonly Contact[]) {
    const ids = new Set<string>(), nodes = new Set<string>();
    for (const {id,subject,object} of links) {
        checkId(ids,id);
        if (!subject.trim() || !object.trim()) throw new Error("Invalid endpoint");
        if (subject===object) continue;
        nodes.add(subject);
        nodes.add(object);
    }
    const names = [...nodes].sort(byId);
    const index = new Map(names.map((id,i)=>[id,i]));
    const unique = new Map<number,Edge>();
    const n = names.length;
    for (const {id,subject,object,predicate} of links) {
        if (subject===object) continue;
        const from = index.get(subject)!, to = index.get(object)!;
        const key = from*n+to;
        const edge:Edge = unique.get(key) ?? {from,to,evidence:[],types:[]};
        edge.evidence.push(id);
        if (predicate!==undefined && !edge.types.includes(predicate)) edge.types.push(predicate);
        unique.set(key,edge);
    }
    const edges = [...unique.values()].sort((a,b)=>a.from-b.from || a.to-b.to);
    for (const e of edges) {
        e.evidence.sort(byId);
        e.types.sort(byId);
    }
    return {names,index,edges};
}

/** Merge mutually strongest neighbours in parallel. Mass includes internal links,
 * so absorbing a small branch cannot reset a hub's popularity to zero. */
export function hierarchy<T extends Pick<Edge,"from"|"to">>(n:number, edges:readonly T[], offset:number, charge:Charge,
                          weight?:(from:number,to:number,edge:T)=>number,retain?:(level:Partition)=>boolean,
                          massPower:0|0.5|1=1, keepSingletons=false) {
    const width = n+offset;
    const levels:Partition[] = [];
    let round=0;
    let groups = Array.from({length:width},(_,i)=>i);
    const mass = new Float64Array(width);
    let links = new Map<number,number>();
    function join(table:Map<number,number>,a:number,b:number,count:number) {
        if (a===b) return;
        const key=Math.min(a,b)*width+Math.max(a,b);
        table.set(key,(table.get(key) ?? 0)+count);
    }
    for (const edge of edges) {
        const {from,to}=edge;
        const value=weight ? weight(from,to,edge) : 1;
        mass[from]+=value;
        mass[to+offset]+=value;
        join(links,from,to+offset,value);
    }
    // A profile graph can omit nodes that still have observed directed contacts.
    const volume=keepSingletons?mass.reduce((sum,w)=>sum+w,0):0;
    const singletons=keepSingletons?mass.reduce((sum,w)=>sum+Number(!w),0):0;
    function affinity(a:number,b:number,w:number) {
        const scale=mass[a]*mass[b];
        return massPower===1?w/scale:massPower===0?w:w/Math.sqrt(scale);
    }
    while (links.size) {
        charge(width+links.size);
        const best = new Float64Array(width);
        for (const [key,w] of links) {
            const a = Math.floor(key/width), b = key%width;
            const value=affinity(a,b,w);
            best[a] = Math.max(best[a],value);
            best[b] = Math.max(best[b],value);
        }
        const parent = groups.slice();
        function find(x:number) {
            while (parent[x]!==x) {
                parent[x] = parent[parent[x]];
                x = parent[x];
            }
            return x;
        }
        const degree = new Uint32Array(width);
        for (const [key,w] of links) {
            const a = Math.floor(key/width), b = key%width;
            const value = affinity(a,b,w);
            if (value!==best[a] || value!==best[b]) continue;
            degree[a]++;
            degree[b]++;
            const x = find(a), y = find(b);
            if (x!==y) parent[Math.max(x,y)] = Math.min(x,y);
        }
        groups = groups.map(find);
        const active = new Set<number>();
        let mergedTies = 0;
        for (let i=0;i<width;i++) {
            if (mass[i]) {
                active.add(groups[i]);
                if (groups[i]!==i) {
                    mass[groups[i]]+=mass[i];
                    mass[i]=0;
                }
            }
            if (degree[i]>1) mergedTies++;
        }
        if (active.size+singletons<=1) break;
        const level:Partition={round:++round,count:active.size+singletons,mergedTies,groups};
        // Contract only surviving boundaries. Internal contacts still count twice in mass.
        const next = new Map<number,number>();
        for (const [key,w] of links) join(next,groups[Math.floor(key/width)],groups[key%width],w);
        if (volume) {
            // Fraction of affinity internal to groups minus the independent-endpoint expectation.
            let boundary=0, expected=0;
            for (const value of next.values()) boundary+=value;
            for (const root of active) expected+=(mass[root]/volume)**2;
            level.expected=expected;
            level.modularity=1-2*boundary/volume-expected;
        }
        if (!retain || retain(level)) levels.push(level);
        links=next;
    }
    return levels;
}

/** Probability of one as-yet unrecorded destination. Both models use exactly
 * the same candidate set, smoothing and exclusion of self/known endpoints. */
export function predictor(n:number, edges:readonly Edge[], offset:number, level:Partition, charge:Charge, target=level) {
    const {groups} = level, width = groups.length;
    charge(width+edges.length);
    const destination = new Float64Array(n).fill(1);
    const prior = new Float64Array(width);
    const outgoing = new Float64Array(width);
    const counts = new Map<number,number>();
    const known = new Map<number,Set<number>>();
    for (const {from,to} of edges) {
        const g = groups[from], h = target.groups[to+offset];
        const key = g*width+h;
        counts.set(key,(counts.get(key) ?? 0)+1);
        outgoing[g]++;
        destination[to]++;
        const set = known.get(from) ?? new Set<number>();
        set.add(to);
        known.set(from,set);
    }
    for (let i=0;i<n;i++) prior[target.groups[i+offset]] += destination[i];
    const total = n+edges.length;
    function factor(from:number,to:number) {
        const g = groups[from], h = target.groups[to+offset];
        const count = counts.get(g*width+h) ?? 0;
        // Two prior observations per row and an equal mixture with the degree model.
        return .5+.5*(count*total/prior[h]+2)/(outgoing[g]+2);
    }
    // The untouched groups have the minimum multiplier and cannot beat the
    // renormalized degree baseline. Build buckets only for interactive lookups.
    function buckets() {
        const targets = new Map<number,number[]>(), neighbors = new Map<number,number[]>();
        function append(map:Map<number,number[]>,key:number,id:number) {
            const list = map.get(key) ?? [];
            list.push(id);
            map.set(key,list);
        }
        for (let i=0;i<n;i++) append(targets,target.groups[i+offset],i);
        for (const ids of targets.values()) ids.sort((a,b)=>destination[b]-destination[a] || a-b);
        for (const k of counts.keys()) append(neighbors,Math.floor(k/width),k%width);
        return {targets,neighbors};
    }
    let index:ReturnType<typeof buckets>|undefined;
    function row(from:number, visit=charge) {
        const seen = known.get(from) ?? new Set<number>();
        let base = total-destination[from], model = total-destination[from]*factor(from,from);
        visit(seen.size+1);
        for (const to of seen) {
            base -= destination[to];
            model -= destination[to]*factor(from,to);
        }
        const score = (to:number) => {
            if (from===to || seen.has(to)) throw new Error("Expected an unrecorded contact");
            const probability = destination[to]*factor(from,to)/model;
            const baseline = destination[to]/base;
            return {probability,baseline,bits:Math.log2(probability/baseline)};
        };
        function shortlist(limit:number,weight=1) {
            if (!Number.isSafeInteger(limit) || limit<1) throw new Error("Invalid suggestion limit");
            if (!index) visit(n+counts.size);
            const {targets,neighbors} = index ??= buckets();
            const rows:(ReturnType<typeof score>&{to:number})[] = [];
            const nearby=neighbors.get(groups[from]) ?? [];
            let examined=0;
            for (const h of nearby) {
                let count=0, cutoff=0;
                for (const to of targets.get(h)!) {
                    visit(1);
                    examined++;
                    if (to===from || seen.has(to)) continue;
                    const item=score(to);
                    if (item.bits+Math.log2(weight)<=1e-10 || item.probability+1e-12<cutoff) break;
                    rows.push({to,...item});
                    if (++count===limit) cutoff=item.probability;
                }
            }
            rows.sort((a,b)=>b.probability-a.probability || a.to-b.to);
            const cutoff=rows[limit-1]?.probability ?? 0;
            return {examined,groups:nearby.length,rows:rows.filter(r=>r.probability+1e-12>=cutoff)};
        }
        return Object.assign(score,{shortlist});
    }
    return {row};
}

export interface Evaluation {
    round:number; count:number; mergedTies:number; bits:number; pairedBits:number;
    withoutBestSource:number; withoutBestTarget:number; cold:number; warmBits:number|null;
    withoutBestSourceGroup:number; withoutBestTargetGroup:number;
    stability:number; admissible:boolean;
}

/** Refit every round without both directions and all evidence for a held pair.
 * Repeated rounds beyond a training hierarchy's end make the baseline prediction. */
export function randomSequence(seed:number) {
    return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

export type LocalScore = {from:Float64Array; to:Float64Array};
export function evaluate(n:number, edges:Edge[], offset:number, levels:Partition[], charge:Charge,
                         folds?:number, local?:LocalScore[]) {
    const pairs = new Map<number,Edge[]>();
    for (const e of edges) {
        const key = Math.min(e.from,e.to)*n+Math.max(e.from,e.to);
        const list = pairs.get(key) ?? [];
        list.push(e);
        pairs.set(key,list);
    }
    const accum = levels.map(()=>({from:new Float64Array(n),to:new Float64Array(n),
        paired:0,cold:0,warm:0,agreement:0}));
    if (!levels.length) return [];
    const units = [...pairs.values()];
    const sizes = new Map<Edge,number>();
    for (const pair of units) for (const edge of pair) sizes.set(edge,pair.length);
    const bins = Math.min(folds ?? (pairs.size<=192 ? pairs.size : 8),pairs.size);
    const batches = Array.from({length:bins},()=>new Set<Edge>());
    const random = randomSequence(folds===undefined ? 8216 : 5701);
    for (let i=units.length-1;i>0;i--) {
        const j = Math.floor(random()*(i+1));
        [units[i],units[j]] = [units[j],units[i]];
    }
    units.forEach((unit,i)=>unit.forEach(edge=>batches[i%bins].add(edge)));
    for (const hold of batches) {
        charge(edges.length);
        const train = edges.filter(edge=>!hold.has(edge));
        const fitted = hierarchy(n,train,offset,charge);
        const incident = new Set(train.flatMap(e=>[e.from,e.to+offset]));
        for (const [i,level] of levels.entries()) {
            const a = accum[i], other = fitted[i];
            const estimate = other && predictor(n,train,offset,other,charge);
            const width = level.groups.length;
            const fullSize = new Uint32Array(width), heldSize = new Uint32Array(width);
            const joint = new Map<number,number>();
            if (other) {
                charge(width);
                for (let j=0;j<width;j++) {
                    const full = level.groups[j], held = other.groups[j], key = full*width+held;
                    fullSize[full]++;
                    heldSize[held]++;
                    joint.set(key,(joint.get(key) ?? 0)+1);
                }
            }
            const queries = new Map<number,ReturnType<ReturnType<typeof predictor>["row"]>>();
            for (const edge of hold) {
                const {from,to} = edge;
                if (estimate && !queries.has(from)) queries.set(from,estimate.row(from));
                const bits = queries.get(from)?.(to).bits ?? 0;
                a.from[from] += bits;
                a.to[to] += bits;
                a.paired += bits/sizes.get(edge)!;
                if (!incident.has(from) || !incident.has(to+offset)) a.cold++;
                else a.warm += bits;
                if (!other) continue;
                // Jaccard agreement on the partners of each affected endpoint.
                for (const x of [from,to+offset]) {
                    const full = level.groups[x], held = other.groups[x];
                    const both = joint.get(full*width+held)!-1;
                    const either = fullSize[full]+heldSize[held]-both-2;
                    if (either) a.agreement += both/either/2;
                }
            }
        }
    }
    const rows:Evaluation[] = levels.map(({round,count,mergedTies},i)=>{
        const a = accum[i], total = a.from.reduce((x,y)=>x+y,0);
        local?.push({from:a.from,to:a.to});
        const worst = (scores:Float64Array)=>total-scores.reduce((best,x)=>Math.max(best,x),0);
        // A single successful group does not validate an entire scale. Attribute
        // the held-out gains to full-view groups only after prediction.
        const grouped = (values:Float64Array,start:number)=>{
            const sums = new Float64Array(n+offset);
            for (let j=0;j<n;j++) sums[levels[i].groups[start+j]]+=values[j];
            return worst(sums);
        };
        const withoutBestSourceGroup = grouped(a.from,0), withoutBestTargetGroup = grouped(a.to,offset);
        const withoutBestSource = worst(a.from), withoutBestTarget = worst(a.to);
        const bits = total/edges.length, pairedBits = a.paired/pairs.size;
        const warmBits = a.cold===edges.length ? null : a.warm/(edges.length-a.cold);
        const stability = a.agreement/edges.length;
        const admissible = Math.min(bits,pairedBits,withoutBestSource,withoutBestTarget,withoutBestSourceGroup,
            withoutBestTargetGroup,warmBits ?? 0,stability)>1e-10;
        return {round,count,mergedTies,bits,pairedBits,withoutBestSource,withoutBestTarget,withoutBestSourceGroup,withoutBestTargetGroup,
            cold:a.cold,warmBits,stability,admissible};
    });
    return rows;
}

/** Reuse the identical seeded, loop-free directed null for the full graph
 * or the contacts within a single fixed source/destination block. */
export function* rewired(n:number,edges:Edge[],charge:Charge) {
    const random = randomSequence(8216);
    const original = new Set(edges.map(e=>e.from*n+e.to));
    for (let repeat=0;repeat<24;repeat++) {
        const sample = edges.map(e=>({...e}));
        const occupied = new Set(original);
        const attempts = edges.length*40;
        charge(attempts);
        for (let j=0;j<attempts;j++) {
            const x = Math.floor(random()*sample.length), y = Math.floor(random()*sample.length);
            const a=sample[x], b=sample[y];
            if (a.from===b.to || b.from===a.to || occupied.has(a.from*n+b.to) || occupied.has(b.from*n+a.to)) continue;
            occupied.delete(a.from*n+a.to);
            occupied.delete(b.from*n+b.to);
            [a.to,b.to] = [b.to,a.to];
            occupied.add(a.from*n+a.to);
            occupied.add(b.from*n+b.to);
        }
        const changed = sample.filter(e=>!original.has(e.from*n+e.to)).length;

        sample.sort((a,b)=>a.from-b.from || a.to-b.to);
        yield {changed,sample};
        if (!changed) break;
    }
}
