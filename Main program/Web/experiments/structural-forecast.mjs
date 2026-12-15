// Offline structural baseline; input is an already reviewed/filtered snapshot.
// No text, external model, automatic writes, or implication checking.
const key=(...parts)=>JSON.stringify(parts);
const id=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const get=(map,k,init)=>{if(!map.has(k)) map.set(k,init()); return map.get(k);};
class WorkLimit extends Error {}
function budget(max) {
    if (!Number.isSafeInteger(max)||max<1||max>2_000_000) throw Error('Invalid work budget');
    let visits=0;
    return {tick(){if(visits===max) throw new WorkLimit('Structural work budget exhausted'); visits++;},
        get visits(){return visits;}};
}

function snapshot(graph,cueKind,work) {
    const {nodes,edges,family}=graph;
    if (!id(family)||!Array.isArray(nodes)||!Array.isArray(edges)) throw Error('Invalid snapshot');
    const byId=new Map(), profiles=new Map(), out=new Map(), flux=new Map(), cues=[];
    for (const n of nodes) {
        work.tick();
        if (!id(n.id)||!id(n.type)||!id(n.region)||byId.has(n.id)) throw Error('Invalid node');
        byId.set(n.id,n);
        const counts=get(profiles,n.region,()=>new Map());
        counts.set(n.type,(counts.get(n.type)??0)+1);
    }
    const roles=new Map();
    for (const [region,counts] of profiles) {
        let max=0, leaders=[];
        for (const [type,count] of counts) {
            work.tick();
            if (count>max){leaders=[type];max=count;}
            else if(count===max) leaders.push(type);
        }
        roles.set(region,leaders.sort(cmp));
    }
    const ids=new Set();
    for (const e of edges) {
        work.tick();
        const a=byId.get(e.from), b=byId.get(e.to);
        if (!a||!b||!id(e.kind)||!id(e.id)||ids.has(e.id)) throw Error('Invalid edge');
        ids.add(e.id);
        if (e.kind===cueKind) {
            if (a.region!==b.region) cues.push(e);
        } else {
            get(get(out,a.id,()=>new Map()),b.id,()=>new Set()).add(e.kind);
            if (a.region!==b.region) get(flux,key(a.region,b.region),()=>new Set()).add(e.kind);
        }
    }
    function patterns(a,b) {
        const found=new Set();
        for (const [mid,inKinds] of out.get(a.id)??[]) {
            work.tick();
            if(mid===a.id||mid===b.id) continue;
            const outKinds=out.get(mid)?.get(b.id);
            if(!outKinds) continue;
            for(const ik of inKinds) for(const ok of outKinds) {
                work.tick();
                found.add(key(byId.get(mid).type,ik,ok));
            }
        }
        return found;
    }
    // Same non-semantic cue defines reference orientation at both resolutions.
    function* boundaries() {
        const seenRegions=new Set(),seenPorts=new Set();
        for(const cue of cues) {
            work.tick();
            const a=byId.get(cue.from), b=byId.get(cue.to), ra=roles.get(a.region), rb=roles.get(b.region);
            const coarse=key(a.region,b.region), fine=key(a.id,b.id);
            if(!seenRegions.has(coarse)) {
                seenRegions.add(coarse);
                const known=new Set();
                for(const [dir,ks] of [['forward',flux.get(coarse)],['reverse',flux.get(key(b.region,a.region))]])
                    for(const k of ks??[]){work.tick();known.add(key(dir,k));}
                yield {resolution:'regions',ports:[a.region,b.region],context:key(ra,rb),known,cue:cue.id};
            }
            if(!seenPorts.has(fine)) {
                seenPorts.add(fine);
                yield {resolution:'bridges',ports:[a.id,b.id],context:key(ra,rb,a.type,b.type),
                    known:patterns(a,b),cue:cue.id};
            }
        }
    }
    return boundaries();
}

export function fitStructuralForecast(graphs,{cueKind='context',minFamilies=2,maxFitWork=1_000_000}={}) {
    if(!id(cueKind)||!Array.isArray(graphs)||graphs.length<2||graphs.length>64||
       !Number.isSafeInteger(minFamilies)||minFamilies<2||minFamilies>graphs.length)
        throw Error('Invalid fit options');
    const families=new Set(), fitted=new Map(), work=budget(maxFitWork);
    function learn(k,outcome,family) {
        work.tick();
        get(get(fitted,k,()=>new Map()),outcome,()=>new Set()).add(family);
    }
    for(const graph of graphs) {
        if(families.has(graph.family)) throw Error('Duplicate training family');
        families.add(graph.family);
        for(const d of snapshot(graph,cueKind,work)) for(const outcome of d.known) {
            learn(key(d.resolution,d.context),outcome,graph.family);
            learn(key(d.resolution),outcome,graph.family);
        }
    }
    const fitVisits=work.visits;
    return {fitVisits,predict(graph,{baseline=false,maxWork=250_000,maxLocations=500}={}) {
        if(families.has(graph.family)) throw Error('Prediction family overlaps training');
        if(!Number.isSafeInteger(maxLocations)||maxLocations<1||maxLocations>5000)
            throw Error('Invalid location budget');
        const work=budget(maxWork),regions=[],bridges=[];
        try {
            for(const d of snapshot(graph,cueKind,work)) {
                if(regions.length+bridges.length===maxLocations) throw new WorkLimit();
                const learned=fitted.get(baseline?key(d.resolution):key(d.resolution,d.context));
                const options=[];
                for(const [pattern,seen] of learned??[]) {
                    work.tick();
                    if(seen.size>=minFamilies&&!d.known.has(pattern)) options.push([pattern,seen.size]);
                }
                options.sort(([a,x],[b,y])=>y-x||cmp(a,b));
                const candidates=options.slice(0,5).map(([pattern,familySupport])=>({
                    pattern:JSON.parse(pattern), familySupport
                }));
                const status=!candidates.length?'unsupported':
                    candidates[1]?.familySupport===candidates[0].familySupport?'ambiguous':'candidate';
                const output=d.resolution==='regions'?regions:bridges;
                output.push({ports:d.ports,cue:d.cue,context:JSON.parse(d.context),status,candidates});
            }
            return {status:regions.length?'evaluated':'no-boundary-cue',visits:work.visits,regions,bridges};
        } catch(error) {
            if(error instanceof WorkLimit) return {status:'limited',visits:work.visits,regions:[],bridges:[]};
            throw error;
        }
    }};
}
