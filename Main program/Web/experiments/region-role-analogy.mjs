// Alternating source/sink analogy, not a forward path or proof of a dependency.
export function scoreRoleAnalogies(size,cells,{maxVisits=2_000_000}={}) {
    if(!Number.isInteger(size)||size<0||size>512) throw RangeError('Expected at most 512 regions');
    if(!Number.isSafeInteger(maxVisits)||maxVisits<0) throw RangeError('Invalid visit cap');
    const rows=Array.from({length:size},()=>new Map()), columns=Array.from({length:size},()=>[]);
    const scores=new Map();
    let visits=0;
    const limited=()=>({limited:true,scores:new Map(),visits});
    for(const {from,to,count} of cells) {
        if(visits===maxVisits) return limited();
        visits++;
        if(!rows[from]||!rows[to]||from===to||!Number.isSafeInteger(count)||count<=0||rows[from].has(to))
            throw Error('Expected unique weighted cross-region cells');
        rows[from].set(to,count);
        columns[to].push([from,count]);
    }
    for(let a=0;a<size;a++){
        const analogs=new Map();
        // Accumulate source-source overlap once; then transfer each analogue's outgoing profile.
        for(const [v,av] of rows[a]) for(const [u,uv] of columns[v]) {
            if(visits===maxVisits) return limited();
            visits++;
            if(u===a) continue;
            const hit=analogs.get(u)??{weighted:0,binary:0};
            hit.weighted+=av*uv;
            hit.binary++;
            analogs.set(u,hit);
        }
        for(const [u,overlap] of analogs) for(const [b,ub] of rows[u]) {
            if(visits===maxVisits) return limited();
            visits++;
            if(a===b||rows[a].has(b)) continue;
            const k=a*size+b, hit=scores.get(k)??{weighted:0,binary:0};
            hit.weighted+=overlap.weighted*ub;
            hit.binary+=overlap.binary;
            if(!Number.isSafeInteger(hit.weighted)) throw RangeError('Weighted motif count exceeds exact integer range');
            scores.set(k,hit);
        }
    }
    return {limited:false,scores,visits};
}
