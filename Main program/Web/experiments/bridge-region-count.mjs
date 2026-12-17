const add=(map,key,count)=>{
    if(count) map.set(key,(map.get(key)??0)+count);
};

// Exact region sums of bridgeByRole, without materializing endpoint pairs.
export function countRegionalRoles(groups,edges,{maxVisits=2_000_000,maxSharedFanIn=Infinity}={}){
    const n=groups.length, regions=[...new Set(groups)], r=regions.length;
    if(!Number.isSafeInteger(n*n)||!Number.isSafeInteger(maxVisits)||maxVisits<0)
        throw RangeError('Invalid search bounds');
    if(!(maxSharedFanIn===Infinity||Number.isSafeInteger(maxSharedFanIn)&&maxSharedFanIn>=0))
        throw RangeError('Invalid shared-dependent fan-in cap');
    const key=new Map(regions.map((g,i)=>[g,i])), group=groups.map(g=>key.get(g));
    const sizes=regions.map(()=>0), ins=groups.map(()=>[]), seen=groups.map(()=>new Set());
    const histogram=groups.map(()=>new Map()), scores=new Map();
    let visits=0;
    const spend=()=>visits<maxVisits&&(visits++,true);
    const limited=()=>({status:'limited',visits});
    for(const g of group){if(!spend())return limited();sizes[g]++;}
    for(const [a,b] of edges){
        if(!spend())return limited();
        if(!seen[a]||!ins[b])throw Error('Unknown endpoint');
        if(a===b||seen[a].has(b))continue;
        seen[a].add(b);ins[b].push(a);add(histogram[a],group[b],1);
    }
    for(let v=0;v<n;v++){
        if(!spend())return limited();
        if(ins[v].length<2||ins[v].length>maxSharedFanIn)continue;
        const parents=new Map(), dest=new Map(), diagonal=new Map();
        for(const u of ins[v]){
            if(!spend())return limited();
            add(parents,group[u],1);
            for(const [h,count] of histogram[u]){
                if(!spend())return limited();
                const adjusted=count-Number(h===group[v]); // b ≠ v
                add(dest,h,adjusted);add(diagonal,group[u]*r+h,adjusted);
            }
        }
        for(const [g,count] of parents)for(const [h,total] of dest){
            if(!spend())return limited();
            if(g===h)continue;
            const id=g*r+h;
            const product=count*total;
            const weight=product-(diagonal.get(id)??0); // a ≠ u
            if(!Number.isSafeInteger(product)||!Number.isSafeInteger(weight+(scores.get(id)??0)))
                throw RangeError('Motif count exceeds exact integer range');
            add(scores,id,weight);
        }
    }
    return {status:'evaluated',regions,sizes,scores,visits};
}

// Benchmark only: fractions are the inclusion chances if sampling the last
// bucket uniformly. The slot budget is not a timing or witness-check budget.
export function allocatePairSpace(scores,sizes,budget,mode){
    if(!Number.isSafeInteger(budget)||budget<0||!['raw','density','size'].includes(mode))
        throw RangeError('Invalid allocation');
    const r=sizes.length;
    const rows=[...scores].map(([k,s])=>{
        const space=sizes[Math.floor(k/r)]*sizes[k%r];
        return {k,space,score:mode==='raw'?s:mode==='density'?s/space:space};
    }).sort((a,b)=>b.score-a.score||a.k-b.k);
    let used=0;
    const fractions=new Map();
    for(const {k,space} of rows){
        if(used===budget)break;
        const slots=Math.min(budget-used,space);
        fractions.set(k,slots/space);used+=slots;
    }
    return {used,fractions};
}
