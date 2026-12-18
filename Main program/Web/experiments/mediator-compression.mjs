function guard(maxVisits){
    if(!Number.isSafeInteger(maxVisits)||maxVisits<0)throw RangeError('Invalid visit budget');
    return {visits:0,maxVisits,spend(){return this.visits<this.maxVisits&&(this.visits++,true);},
        limited(){return {status:'limited',visits:this.visits};}};
}

// The caller supplies vetted directional ports, never inferred formulas.
export function projectMediators(records,{masked=new Set(),maxVisits=2_000_000,allowPair=()=>true}={}){
    const budget=guard(maxVisits),rows=new Map();
    for(const {id,up,down} of records){
        if(!budget.spend())return budget.limited();
        if(masked.has(id))continue;
        const u=new Set(),d=new Set();
        for(const a of up){if(!budget.spend())return budget.limited();u.add(a);}
        for(const b of down){if(!budget.spend())return budget.limited();d.add(b);}
        for(const from of u)for(const to of d){
            if(!budget.spend())return budget.limited();
            if(from===to||!allowPair(from,to))continue;
            if(!rows.has(from))rows.set(from,new Map());
            const row=rows.get(from);
            if(!row.has(to))row.set(to,new Set());
            row.get(to).add(id);
        }
    }
    const arcs=[];
    for(const [from,row] of rows)for(const [to,via] of row)arcs.push({from,to,via:[...via]});
    return {status:'evaluated',visits:budget.visits,arcs};
}

// An exact existence screen for positive arc savings with unit arc cost.
// It reports 3+×2 or 2×3+ witnesses, not all maximal rectangles.
export function scanCompression(arcs,{maxVisits=2_000_000}={}){
    const budget=guard(maxVisits),rows=new Map(),cols=new Map(),groups=[];
    const put=(matrix,a,b,value)=>{
        if(!matrix.has(a))matrix.set(a,new Map());
        matrix.get(a).set(b,value);
    };
    for(const {from,to,via} of arcs){
        if(!budget.spend())return budget.limited();
        if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from===to||
           rows.get(from)?.has(to)||!via.length)throw Error('Expected distinct projected arcs with provenance');
        const ids=new Set();
        for(const id of via){if(!budget.spend())return budget.limited();ids.add(id);}
        put(rows,from,to,ids);put(cols,to,from,ids);
    }
    for(const [index,transpose] of [[rows,false],[cols,true]]){
        const buckets=new Map();
        for(const [u,neighbors] of index){
            const keys=[...neighbors.keys()].sort((a,b)=>a-b);
            for(let i=0;i<keys.length;i++)for(let j=i+1;j<keys.length;j++){
                if(!budget.spend())return budget.limited();
                const key=keys[i]+','+keys[j];
                if(!buckets.has(key))buckets.set(key,{a:keys[i],b:keys[j],nodes:[]});
                buckets.get(key).nodes.push(u);
            }
        }
        for(const {a,b,nodes} of buckets.values()){
            if(!budget.spend())return budget.limited();
            if(nodes.length<3)continue;
            const common=new Set(index.get(nodes[0]).get(a));
            for(const u of nodes){
                if(!budget.spend())return budget.limited();
                for(const id of common){
                    if(!budget.spend())return budget.limited();
                    if(!index.get(u).get(a).has(id)||!index.get(u).get(b).has(id))common.delete(id);
                }
            }
            const sorted=nodes.sort((a,b)=>a-b);
            groups.push({up:transpose?[a,b]:sorted,down:transpose?sorted:[a,b],
                common:[...common],savedArcs:nodes.length-2});
        }
    }
    return {status:'evaluated',visits:budget.visits,groups};
}
