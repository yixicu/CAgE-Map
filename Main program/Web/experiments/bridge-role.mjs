// Sparse A A^T A role analogy, counting four-distinct-node witnesses.
// A retrieved pair is only a structural location, not a missing vertex claim.
export function bridgeByRole(groups,edges,{maxVisits=2_000_000,maxSharedFanIn=Infinity}={}) {
    const n=groups.length;
    if(!Number.isSafeInteger(n*n)||!Number.isSafeInteger(maxVisits)||maxVisits<0)
        throw RangeError('Invalid search bounds');
    if(!(maxSharedFanIn===Infinity||Number.isSafeInteger(maxSharedFanIn)&&maxSharedFanIn>=0))
        throw RangeError('Invalid shared-dependent fan-in cap');
    const out=groups.map(()=>new Set()), inc=groups.map(()=>new Set());
    const scores=new Map();
    let visits=0;
    const limited=()=>({status:'limited',visits});
    for(const [a,b] of edges){
        if(visits===maxVisits) return limited();
        visits++;
        if(!out[a]||!inc[b]) throw Error('Unknown endpoint');
        if(a!==b){out[a].add(b);inc[b].add(a);}
    }
    for(let a=0;a<n;a++){
        const peers=new Map();
        for(const v of out[a]) {
            if(visits===maxVisits) return limited();
            visits++;
            if(inc[v].size>maxSharedFanIn) continue;
            for(const u of inc[v]) {
                if(visits===maxVisits) return limited();
                visits++;
                if(u!==a) peers.set(u,(peers.get(u)??0)+1);
            }
        }
        for(const [u,count] of peers) for(const b of out[u]){
            if(visits===maxVisits) return limited();
            visits++;
            if(a===b||groups[a]===groups[b]) continue;
            // If b is itself a shared child, do not count it as interior witness v.
            const distinct=count-Number(out[a].has(b)&&inc[b].size<=maxSharedFanIn);
            if(distinct>0) scores.set(a*n+b,(scores.get(a*n+b)??0)+distinct);
        }
    }
    return {status:'evaluated',scores,visits};
}
