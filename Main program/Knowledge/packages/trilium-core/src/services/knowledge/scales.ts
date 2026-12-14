import { byId, SearchBudgetExceeded, union, type Member, type Navigation } from "./navigation.js";
import { checkId } from "./inference.js";

export interface Unit {
    id: string;
    members: readonly Member[];
    via?: { pivot:string; predicate:string; reverse:boolean };
}
export interface Resolution { limit: number; tolerance: number; maxVisits?: number; background?: readonly Member[] }
const eps = 1e-12;
type Curve = ReturnType<Navigation["response"]>;

function value(row: Curve, depth: number) {
    const i = Math.min(row.cumulative.length-1,Math.floor(depth));
    const y = row.cumulative[i], next = row.cumulative[i+1] ?? y;
    return y+(next-y)*(depth-i);
}

function ceiling(row: Curve, depth:number) {
    const last = row.cumulative.length-1;
    return Math.min(1,value(row,depth)+row.residual*Math.max(0,Math.min(1,depth-last)));
}

function eventual(row:Curve) {
    return Math.min(1,row.cumulative[row.cumulative.length-1]+row.residual);
}

// With controls, rank by excess reach. Each cumulative curve increases, but
// their difference need not. Bound both sides of every future comparison.
function bounds(row:Curve & {control?:Curve}, depth:number) {
    const reach = value(row,depth), control = row.control;
    const baseline = control ? value(control,depth) : 0;
    return { reach, baseline, lower:reach-(control ? ceiling(control,depth) : 0),
        upper:ceiling(row,depth)-baseline, floor:reach-(control ? eventual(control) : 0),
        future:eventual(row)-baseline };
}

/** Local, overlapping units with a named organizing relation. Only admitted
 * nonterminal moves from a known pivot participate. No transitive fact is implied. */
export function roleUnits(net:Navigation, sources:readonly Member[], pivots:readonly string[],
                          limit:number, maxVisits=2_000_000) {
    if (!Number.isSafeInteger(limit) || limit<1) throw new Error("Invalid unit budget");
    const omit = new Set(union(sources).map(m=>m.id));
    const seen = new Set<string>();
    const units:Unit[] = [];
    let visits = 0;
    for (const pivot of new Set([...omit,...pivots])) {
        const groups = new Map<string,{values:string[]; predicate:string; reverse:boolean}>();
        for (const arc of net.exits(pivot)) for (const move of arc.moves) {
            if (++visits>maxVisits) throw new SearchBudgetExceeded("Unit discovery budget exceeded");
            if (move.terminal || omit.has(arc.to)) continue;
            const {reverse,fact:{predicate}} = move;
            const key = JSON.stringify([pivot,predicate,reverse]);
            const group = groups.get(key) ?? {values:[] as string[],predicate,reverse};
            group.values.push(arc.to);
            groups.set(key,group);
        }
        for (const [id,{values,predicate,reverse}] of [...groups].sort(([a],[b])=>byId(a,b))) {
            if (values.length<2) continue;
            const members = values.sort(byId);
            const key = JSON.stringify(members);
            if (seen.has(key)) continue;
            seen.add(key);
            if (units.length===limit) return {units,visits,truncated:true};
            units.push({id,members,via:{pivot,predicate,reverse}});
        }
    }
    return {units,visits,truncated:false};
}

/** Rank a declared collection of nodes or overlapping units. Sweep actual first-hit
 * curves, including crossings between integer depths. No global list of resolutions. */
export function scaleSearch(net: Navigation, sources: readonly Member[], units: readonly Unit[],
                            { limit, tolerance, maxVisits = 2_000_000, background }: Resolution) {
    if (!units.length || !Number.isSafeInteger(limit) || limit<1) throw new Error("Invalid unit search");
    const origins = new Set(union(sources).map(m=>m.id));
    if (background && (!background.length || union(background).some(m=>origins.has(m.id)))) {
        throw new Error("Expected disjoint background");
    }
    const seen = new Set<string>(), groups = new Set<string>();
    let visits = 0, horizon = 0;
    const curves = units.map(({ id,members }) => {
        checkId(seen,id);
        const group = union(members).sort((a,b)=>byId(a.id,b.id));
        checkId(groups,JSON.stringify(group));
        const curve = net.response(sources,members,tolerance,maxVisits-visits);
        visits += curve.visits;
        const control = background && net.response(background,members,tolerance,maxVisits-visits);
        visits += control?.visits ?? 0;
        horizon = Math.max(horizon,curve.cumulative.length-1,(control?.cumulative.length ?? 1)-1);
        return { ...curve,control,id,size:group.length };
    });
    const comparable = curves.filter(r=>r.external>0 && r.control?.external!==0);

    function ranking(depth: number) {
        if (!Number.isFinite(depth) || depth<0) throw new Error("Invalid resolution");
        const all = comparable.map(row=>({id:row.id,size:row.size,overlap:row.overlap,...bounds(row,depth)}));
        all.sort((a,b)=>b.lower-a.lower || byId(a.id,b.id));
        const scored = all.filter(row=>row.upper>0);
        const cutoff = scored[limit-1]?.lower ?? 0;
        // Include ties and all unresolved competitors, even if this exceeds the display limit.
        const rows = scored.filter(row=>row.upper+eps>=cutoff);
        const floor = all.slice(0,limit).reduce((min,r)=>Math.min(min,r.floor),Infinity);
        const stable = scored.length>=limit
            ? floor>0 && all.slice(limit).every(row=>row.future+eps<floor)
            : all.every(row=>row.floor>0 || row.future<=0);
        const tied = rows.some((row,i)=>i>0 && rows[i-1].lower-row.lower<=eps);
        const active = scored.filter(r=>r.lower>0).length;
        return { rows, active, stable, tied, exact:rows.every(row=>row.upper===row.lower) };
    }

    const signature = (s:ReturnType<typeof ranking>)=>JSON.stringify([s.rows.map(x=>x.id),s.tied,s.exact,s.stable,s.active]);
    type Band = { start:number; end:number; order:string; depth:number };
    const bands: Band[] = [];
    for (let step=1; step<=horizon; step++) {
        const cuts = new Set([step-1,step]);
        visits += curves.length;
        if (visits>maxVisits) throw new SearchBudgetExceeded("Scale comparison budget exceeded");
        const cut = (start:number,end:number)=>{
            if (start*end<0) cuts.add(step-1+start/(start-end));
        };
        const lines = comparable.map(row=>({left:bounds(row,step-1),right:bounds(row,step)}));
        for (const {left:x,right:y} of lines) {
            cut(x.lower,y.lower);
            cut(x.upper,y.upper);
            cut(x.floor,y.floor);
            cut(x.future,y.future);
            if (x.lower<=0 && y.lower<=0) continue;
            for (const {left:a,right:b} of lines) {
                if (x===a) continue;
                if (++visits>maxVisits) throw new SearchBudgetExceeded("Scale comparison budget exceeded");
                cut(x.lower-a.lower,y.lower-b.lower);
                cut(x.lower-a.upper,y.lower-b.upper);
                cut(x.floor-a.future,y.floor-b.future);
            }
        }
        const points = [...cuts].sort((a,b)=>a-b);
        for (let i=1; i<points.length; i++) {
            const start = points[i-1], end = points[i];
            if (end-start<=eps) continue;
            visits += 2*curves.length;
            if (visits>maxVisits) throw new SearchBudgetExceeded("Scale comparison budget exceeded");
            const midpoint = (start+end)/2;
            const sample = ranking(midpoint);
            if (!sample.rows.some(row=>row.lower>0)) continue;
            const order = signature(sample);
            const depth = signature(ranking(end))===order ? end : midpoint;
            const last = bands[bands.length-1];
            if (last && last.order===order && start-last.end<=eps) {
                last.end=end;
                if (!Number.isInteger(last.depth) && Number.isInteger(depth)) last.depth=depth;
            } else bands.push({ start,end,order,depth });
        }
    }
    const proposals = bands.map(({start,end,depth})=>({ start,end,depth,...ranking(depth) }));
    // One path witnesses contact at a positive membership level. It cannot explain
    // the numerical aggregate by itself, which sums over all paths and levels.
    function witness(id:string, depth:number) {
        const unit = units.find(u=>u.id===id);
        if (!unit) throw new Error("Unknown unit");
        const weights = new Map(union(unit.members).map(m=>[m.id,m.weight]));
        const sourcesByLevel = new Map<number,string[]>();
        for (const source of union(sources)) {
            const level = weights.get(source.id) ?? 0;
            const ids = sourcesByLevel.get(level) ?? [];
            ids.push(source.id);
            sourcesByLevel.set(level,ids);
        }
        let budget = maxVisits;
        for (const [level,ids] of sourcesByLevel) {
            const goals = [...weights].filter(([,weight])=>weight>level).map(([key])=>key);
            if (!goals.length) continue;
            const field = net.toward(goals,depth,budget);
            budget -= field.visits;
            for (const source of ids) if (field.score(source)>0) {
                const path = field.describe(source).path;
                const target = path[path.length-1].to;
                return { source, target, membership:weights.get(target), path };
            }
        }
        return null;
    }
    return { version:net.version, sources, units, background, visits, horizon, curves, proposals, ranking, witness };
}
