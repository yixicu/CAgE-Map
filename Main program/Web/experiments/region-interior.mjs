// Directed node roles are [isolated, out only, in only, both].
const zeros=()=>[0,0,0,0];
const tv=(a,b)=>a.reduce((sum,x,i)=>sum+Math.abs(x-b[i]),0)/2;

// Input edges are unique directed pairs in the source graph.
export function summarizeInterior(groups,edges) {
    const n=groups.length, boundaryRole=new Uint8Array(n), insideRole=new Uint8Array(n);
    const statistics=new Map();
    for(const group of groups) {
        if(!statistics.has(group)) statistics.set(group,{size:0,edges:0,boundary:zeros(),inside:zeros()});
        statistics.get(group).size++;
    }
    for(const [a,b] of edges) {
        if(a===b) continue;
        const from=groups[a],to=groups[b];
        if(!statistics.has(from)||!statistics.has(to)) throw Error('Unknown edge endpoint');
        const same=from===to, roles=same?insideRole:boundaryRole;
        roles[a]|=1; roles[b]|=2;
        if(same) statistics.get(from).edges++;
    }
    for(let i=0;i<n;i++){
        const s=statistics.get(groups[i]);
        s.boundary[boundaryRole[i]]++;
        s.inside[insideRole[i]]++;
    }
    const summaries=[...statistics.values()];
    return {groups:[...statistics.keys()],
        boundary:summaries.map(s=>({size:s.size,roles:s.boundary.map(x=>x/s.size)})),
        interior:summaries.map(s=>({logLoad:Math.log1p(s.edges/s.size),roles:s.inside.map(x=>x/s.size)}))};
}

function mean(examples,weights) {
    let logLoad=0,mass=0;
    const roles=zeros();
    examples.forEach(({interior},i)=>{
        const w=weights?.[i]??1;
        logLoad+=w*interior.logLoad;
        mass+=w;
        for(let j=0;j<4;j++) roles[j]+=w*interior.roles[j];
    });
    return {logLoad:logLoad/mass,roles:roles.map(x=>x/mass)};
}

function nearest(training,k,distance) {
    const distances=training.map(distance);
    const ordered=[...distances].sort((a,b)=>a-b);
    const cutoff=ordered[Math.min(k,ordered.length)-1];
    const strictlyBefore=ordered.findIndex(d=>d===cutoff);
    const tied=ordered.filter(d=>d===cutoff).length;
    return mean(training,distances.map(d=>d<cutoff?1:d===cutoff?
        (Math.min(k,ordered.length)-strictlyBefore)/tied:0));
}

export function predictInterior(boundary,training,{k=5}={}) {
    if(!Number.isInteger(k)||k<1) throw RangeError('Expected positive k');
    if(!training.length) return {status:'insufficient'};
    const sizeDistance=e=>Math.abs(Math.log(e.boundary.size/boundary.size));
    const size=nearest(training,k,sizeDistance);
    const usedBoundary=boundary.roles[0]<1;
    return {status:'evaluated',usedBoundary,global:mean(training),size,
        boundary:usedBoundary?nearest(training,k,e=>sizeDistance(e)+tv(e.boundary.roles,boundary.roles)):size};
}
