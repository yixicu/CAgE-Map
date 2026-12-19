// Summarize typical directed bridge roles by home region. The caller passes
// a visible-only graph after applying review, direction and condition policy.
// The output is a population prior, not evidence that any node is missing.
// Optional pairs are empirical (unshrunk), unlike the smoothed marginals.
export function summarizeBridgeRoles(regions, edges, {shrink=5,budget=2_000_000,joint=false}={}) {
    if (!Number.isFinite(shrink)||shrink<0||!Number.isSafeInteger(budget)||budget<0)
        throw new RangeError('Invalid limits');
    const n=regions.length, ins=Array.from({length:n},()=>new Set());
    const outs=Array.from({length:n},()=>new Set()), homes=new Map();
    let visits=0;
    const spend=()=>{if(visits===budget)return false;visits++;return true;};
    const limited=()=>({status:'budget-exceeded',visits,homes:new Map(),global:null});
    const empty=()=>({size:0,count:0,up:new Map(),down:new Map(),...(joint?{pairs:new Map()}:{})});
    const global=empty();
    for(const [a,b] of edges) {
        if(!spend())return limited();
        if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<0||a>=n||b>=n)
            throw new RangeError('Invalid endpoint');
        if(a!==b){outs[a].add(b);ins[b].add(a);}
    }
    for(let i=0;i<n;i++) {
        if(!spend())return limited();
        const id=regions[i];
        let h=homes.get(id);
        if(!h)homes.set(id,h=empty());
        h.size++;
        if(!ins[i].size||!outs[i].size)continue;
        // With only one shared neighbor region all endpoint pairs are internal
        // to that region, even if the bridge node itself lives elsewhere.
        const up=new Map(),down=new Map();
        for(const [neighbors, counts] of [[ins[i],up],[outs[i],down]]) for(const j of neighbors) {
            if(!spend())return limited();
            const r=regions[j]; counts.set(r,(counts.get(r)??0)+1);
        }
        if(up.size===1&&down.size===1&&down.has(up.keys().next().value))continue;
        h.count++;global.count++;
        if(joint)for(const [a,u] of up)for(const [b,d] of down) {
            if(!spend())return limited();
            const mass=(u/ins[i].size)*(d/outs[i].size);
            for(const row of [h,global]) {
                let dest=row.pairs.get(a);
                if(!dest)row.pairs.set(a,dest=new Map());
                dest.set(b,(dest.get(b)??0)+mass);
            }
        }
        for(const [counts,side,length] of [[up,'up',ins[i].size],[down,'down',outs[i].size]]) {
            for(const [key,value] of counts) {
                for(const row of [h,global]) row[side].set(key,(row[side].get(key)??0)+value/length);
            }
        }
    }
    if(joint)for(const row of [global,...homes.values()])for(const dest of row.pairs.values()) {
        for(const [b,mass] of dest) {
            if(!spend())return limited();
            dest.set(b,mass/row.count);
        }
    }
    for(const side of ['up','down']) {
        global[side]=global.count ? new Map([...global[side]].map(([k,v])=>[k,v/global.count])):null;
        for(const h of homes.values()) {
            const total=h.count+shrink;
            if(!global[side]||!total){h[side]=null;continue;}
            const mixed=new Map();
            for(const [key,p] of global[side]) {
                if(!spend())return limited();
                const score=((h[side].get(key)??0)+shrink*p)/total;
                if(score)mixed.set(key,score);
            }
            h[side]=mixed;
        }
    }
    return {status:'complete',visits,homes,global,count:global.count};
}
