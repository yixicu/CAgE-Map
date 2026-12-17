// Propose cross-region endpoint pairs, not named intermediate nodes.
export function bridgeByParallelPaths(groups,edges,{maxVisits=2_000_000}={}) {
    const n=groups.length;
    if(!Number.isSafeInteger(n*n)||!Number.isSafeInteger(maxVisits)||maxVisits<0)
        throw RangeError('Invalid search bounds');
    const incoming=groups.map(()=>new Set()),outgoing=groups.map(()=>new Set());
    let visits=0;
    const limited=()=>({status:'limited',visits});
    for(const [a,b] of edges) {
        if(visits>=maxVisits) return limited();
        visits++;
        if(!incoming[b]||!outgoing[a]) throw Error('Unknown endpoint');
        if(a!==b){incoming[b].add(a);outgoing[a].add(b);}
    }
    const scores=new Map();
    for(let w=0;w<n;w++){
        const inverse=1/(incoming[w].size*outgoing[w].size);
        for(const a of incoming[w]) for(const b of outgoing[w]){
            if(visits>=maxVisits) return limited();
            visits++;
            if(a===b||groups[a]===groups[b]) continue;
            const id=a*n+b, row=scores.get(id)??{raw:0,weighted:0,degree:outgoing[a].size*incoming[b].size};
            row.raw++;row.weighted+=inverse;
            scores.set(id,row);
        }
    }
    return {status:'evaluated',scores,visits};
}
