// Hypotheses about sets of endpoints only; no claim of mediator identity.
export function proposeBridgeGroups(groups,edges,{maxVisits=2_000_000,maxPorts=12,maxPeers=8}={}){
    for(const x of [maxVisits,maxPorts,maxPeers])if(!Number.isSafeInteger(x)||x<0)
        throw RangeError('Invalid group budget');
    if(maxPeers<2)throw RangeError('At least two peers are required');
    const n=groups.length,inc=groups.map(()=>new Set()),out=groups.map(()=>new Set());
    if(!Number.isSafeInteger(n*n))throw RangeError('Graph too large');
    const anchors=new Map(),peers=new Map(),merged=new Map();
    let visits=0;
    const spend=()=>visits<maxVisits&&(visits++,true);
    const limited=()=>({status:'limited',visits});
    const record=(map,u,d,w)=>{
        const up=[...u].sort((a,b)=>a-b),down=[...d].sort((a,b)=>a-b);
        const key=up.join(',')+'|'+down.join(',');
        const witnesses=[...w].sort((a,b)=>a-b),score=witnesses.length/(up.length+down.length);
        if(!map.has(key)||map.get(key).score<score)map.set(key,{up,down,witnesses,score});
    };
    for(const [a,b] of edges){
        if(!spend())return limited();
        if(!out[a]||!inc[b])throw Error('Unknown endpoint');
        if(a!==b){out[a].add(b);inc[b].add(a);}
    }
    for(let i=0;i<n;i++){
        if(!spend())return limited();
        if(!inc[i].size||!out[i].size||inc[i].size>maxPorts||out[i].size>maxPorts)continue;
        let cross=false;
        for(const a of inc[i])for(const b of out[i]){
            if(!spend())return limited();
            if(groups[a]===groups[b])continue;
            cross=true;
            const key=a*n+b,row=anchors.get(key);
            if(row===null)continue;
            if(!row)anchors.set(key,[i]);
            else if(row.length===maxPeers)anchors.set(key,null);
            else row.push(i);
        }
        if(cross)record(peers,inc[i],out[i],[i]);
    }
    for(const witnesses of anchors.values()){
        if(!spend())return limited();
        if(!witnesses||witnesses.length<2)continue;
        const up=new Set(),down=new Set();
        for(const i of witnesses){
            for(const a of inc[i]){if(!spend())return limited();up.add(a);}
            for(const b of out[i]){if(!spend())return limited();down.add(b);}
        }
        if(up.size>maxPorts||down.size>maxPorts)continue;
        record(merged,up,down,witnesses);
    }
    const sort=m=>[...m.values()].sort((a,b)=>b.score-a.score||a.witnesses[0]-b.witnesses[0]);
    return {status:'evaluated',visits,peers:sort(peers),merged:sort(merged)};
}
