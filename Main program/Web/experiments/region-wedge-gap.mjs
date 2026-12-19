// For each center region, compare actual directed two-step counts against
// independence of the two visible endpoint-region marginals. The deficit is
// a structural diagnostic; independence is not a theorem about knowledge.
export function scoreRegionWedgeGaps(regions,edges,{budget=2_000_000}={}) {
    if(!Number.isSafeInteger(budget)||budget<0)throw new RangeError('Invalid budget');
    const n=regions.length, groups=new Map();
    const ids=regions.map(r=>{
        if(!groups.has(r))groups.set(r,groups.size);
        return groups.get(r);
    });
    const names=[...groups.keys()],m=names.length;
    if(!Number.isSafeInteger(m*m))throw new RangeError('Too many regions');
    const ins=ids.map(()=>new Set()),outs=ids.map(()=>new Set()), direct=new Set();
    let visits=0;
    const spend=()=>{if(visits===budget)return false;visits++;return true;};
    const limited=()=>({status:'budget-exceeded',visits,homes:new Map()});
    const inc=(map,key,w)=>map.set(key,(map.get(key)??0)+w);
    for(const [a,b] of edges) {
        if(!spend())return limited();
        if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<0||a>=n||b>=n)
            throw new RangeError('Invalid endpoint');
        if(a===b)continue;
        outs[a].add(b);ins[b].add(a);direct.add(ids[a]*m+ids[b]);
    }
    const rows=names.map(()=>({population:0,bridges:0,observedWedges:0,
        inbound:new Map(),outbound:new Map(),seen:new Map()}));
    for(let i=0;i<n;i++) {
        if(!spend())return limited();
        const h=rows[ids[i]];h.population++;
        if(!ins[i].size||!outs[i].size)continue;
        const a=new Map(),b=new Map();
        for(const [counts,side] of [[a,ins[i]],[b,outs[i]]]) for(const j of side) {
            if(!spend())return limited();
            inc(counts,ids[j],1);
        }
        if(a.size>1||b.size>1||!b.has(a.keys().next().value))h.bridges++;
        for(const [x,l] of a) for(const [y,r] of b) {
            if(!spend())return limited();
            const w=l*r;
            if(!Number.isSafeInteger(h.observedWedges+w))throw new RangeError('Wedge counts overflow');
            h.observedWedges+=w;
            inc(h.inbound,x,w);inc(h.outbound,y,w);inc(h.seen,x*m+y,w);
        }
    }
    const homes=new Map();
    for(const [h,{population,bridges,observedWedges,inbound,outbound,seen}] of rows.entries()) {
        const row={population,bridges,observedWedges,allGap:0,directGap:0,reverseGap:0,
            up:new Map(),down:new Map()};
        for(const [a,around] of inbound) for(const [b,toward] of outbound) {
            if(!spend())return limited();
            if(a===b)continue;
            const expected=(around/observedWedges)*toward;
            const gap=expected-(seen.get(a*m+b)??0);
            if(gap<=1e-12)continue;
            row.allGap+=gap;
            if(direct.has(b*m+a))row.reverseGap+=gap;
            if(direct.has(a*m+b)) {
                row.directGap+=gap;
                inc(row.up,names[a],gap);inc(row.down,names[b],gap);
            }
        }
        const norm=Math.sqrt(observedWedges+1);
        row.unfiltered=row.allGap/norm;
        row.gated=row.directGap/norm;
        row.reversedGate=row.reverseGap/norm;
        homes.set(names[h],row);
    }
    return {status:'complete',visits,homes};
}
