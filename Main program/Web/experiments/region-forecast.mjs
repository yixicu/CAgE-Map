// Rank unobserved ordered region pairs from the visible quotient only.
// Weights count graph relations, not physical rates or logical entailment.
export function scoreRegionPairs(size, visible, {maxVisits=2_000_000}={}) {
    if(!Number.isInteger(size)||size<2||size>512||!Array.isArray(visible)||
       !Number.isSafeInteger(maxVisits)||maxVisits<1||maxVisits>10_000_000)
        throw Error('Invalid region search shape');
    const rows=Array.from({length:size},()=>new Map()),out=Array(size).fill(0),inc=Array(size).fill(0);
    const degree=new Map(),paths=new Map();
    let visits=0;
    const spend=()=>visits<maxVisits&&(++visits,true);
    const limited=()=>({status:'limited',visits,paths:new Map(),degree:new Map()});
    for(const [from,to,w] of visible){
        if(!spend()) return limited();
        if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=size||to>=size||
            from===to||!Number.isSafeInteger(w)||w<1||rows[from].has(to))
            throw Error('Invalid or duplicate region edge');
        rows[from].set(to,w);
        out[from]+=w;inc[to]+=w;
        if(!Number.isSafeInteger(out[from])||!Number.isSafeInteger(inc[to]))
            throw Error('Regional edge count overflow');
    }
    for(let i=0;i<size;i++){
        for(let j=0;j<size;j++){
            if(!spend()) return limited();
            if(i!==j&&out[i]&&inc[j]&&!rows[i].has(j)) degree.set(i*size+j,out[i]*inc[j]);
        }
        for(const [mid,w1] of rows[i]) for(const [j,w2] of rows[mid]){
            if(!spend()) return limited();
            if(i===j||rows[i].has(j)) continue;
            const k=i*size+j;
            paths.set(k,(paths.get(k)??0)+(w1/out[i])*(w2/out[mid]));
        }
    }
    return {status:'evaluated',visits,paths,degree};
}

// Keep witnesses at the node level. For each middle node store only counts
// by neighboring region, so combinatorial work is on distinct region pairs.
export function stitchRegionPairs(size,groups,edges,{maxVisits=10_000_000,includeInternal=true}={}) {
    return countStitches(size,groups,edges,maxVisits,null,includeInternal);
}

export function verifyRegionShortlist(size,groups,edges,selected,{maxVisits=10_000_000}={}) {
    if(!(selected instanceof Set)||selected.size>4096||
        [...selected].some(k=>!Number.isInteger(k)||k<0||k>=size*size||
            Math.floor(k/size)===k%size)) throw Error('Invalid region shortlist');
    const {status,visits,direct}=countStitches(size,groups,edges,maxVisits,selected,false);
    return {status,visits,direct};
}

// Split budget between marginal and quotient evidence. A tie bucket is added
// whole or left out; declaration/region IDs never decide membership.
export function shortlistRegionPairs({degree,paths},cap) {
    if(!(degree instanceof Map)||!(paths instanceof Map)||!Number.isInteger(cap)||cap<1||cap>4096)
        throw Error('Invalid shortlist inputs');
    const selected=new Set();
    function add(scores,quota){
        const buckets=new Map();
        for(const [key,score] of scores){
            if(selected.has(key)) continue;
            if(!buckets.has(score)) buckets.set(score,[]);
            buckets.get(score).push(key);
        }
        for(const [,keys] of [...buckets].sort(([a],[b])=>b-a)){
            if(keys.length>quota) break;
            for(const key of keys) selected.add(key);
            quota-=keys.length;
        }
    }
    add(degree,Math.ceil(cap/2));
    add(paths,cap-selected.size);
    add(degree,cap-selected.size);
    return selected;
}

function countStitches(size,groups,edges,maxVisits,selected,includeInternal) {
    if(!Number.isInteger(size)||size<2||size>512||!Array.isArray(groups)||groups.length>1_000_000||
        groups.some(x=>!Number.isInteger(x)||x<0||x>=size)||!Array.isArray(edges)||
        !Number.isSafeInteger(maxVisits)||maxVisits<1||maxVisits>20_000_000)
        throw Error('Invalid stitch search shape');
    const inbound=new Array(groups.length),outbound=new Array(groups.length);
    const known=new Set(),within=[],direct=new Map(),internal=new Map();
    const sources=new Set(),targets=new Set();
    if(selected) for(const k of selected){sources.add(Math.floor(k/size));targets.add(k%size);}
    let visits=0;
    const spend=()=>visits<maxVisits&&(++visits,true);
    const limited=()=>({status:'limited',visits,direct:new Map(),internal:new Map()});
    function increment(index,node,region){
        const row=index[node]??(index[node]=new Map());
        row.set(region,(row.get(region)??0)+1);
    }
    for(const edge of edges){
        if(!spend()) return limited();
        const [from,to]=edge, a=groups[from],b=groups[to];
        if(!Number.isInteger(from)||!Number.isInteger(to)||a===undefined||b===undefined)
            throw Error('Invalid stitch endpoint');
        if(a===b){
            if(includeInternal&&from!==to) within.push(edge);
        } else {
            const pair=a*size+b;
            if(!selected||selected.has(pair)) known.add(pair);
            if(!selected||sources.has(a)) increment(inbound,to,a);
            if(!selected||targets.has(b)) increment(outbound,from,b);
        }
    }
    function join(first,second,scores){
        if(!first||!second) return true;
        for(const [i,a] of first) for(const [k,b] of second){
            if(!spend()) return false;
            const pair=i*size+k;
            if(i!==k&&!known.has(pair)&&(!selected||selected.has(pair))){
                const total=(scores.get(pair)??0)+a*b;
                if(!Number.isSafeInteger(total)) throw Error('Stitch count overflow');
                scores.set(pair,total);
            }
        }
        return true;
    }
    for(let v=0;v<groups.length;v++){
        if(!spend()||!join(inbound[v],outbound[v],direct)) return limited();
    }
    for(const [a,b] of within){
        if(!spend()||!join(inbound[a],outbound[b],internal)) return limited();
    }
    return {status:'evaluated',visits,direct,internal};
}
