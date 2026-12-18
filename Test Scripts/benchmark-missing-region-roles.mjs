import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {readMizar} from './mizar-corpus.mjs';
import {extractProofDependencies} from './metamath-corpus.mjs';
import {parseCards,readCards} from './benchmark-pdeatlas-regional.mjs';
import {summarizeBridgeRoles} from '../Main program/Web/experiments/missing-region-roles.mjs';

const [mizarPath,pdePath,mmPath,physPath] = process.argv.slice(2);
if (!mmPath) throw Error('Usage: benchmark-missing-region-roles MPTP2078 PDEAtlas set.mm [physlib.json]');
function indexed(nodes,edges) {
    const index=new Map(nodes.map((n,i)=>[n,i]));
    return edges.map(([a,b])=>[index.get(a),index.get(b)]);
}
function proportions(neighbors,region) {
    const counts=new Map();
    for(const j of neighbors) {
        const k=region[j];counts.set(k,(counts.get(k)??0)+1/neighbors.size);
    }
    return counts;
}
function tv(predicted,truth) {
    if(!predicted)return 1;
    const overlap=[...truth].reduce((s,[k,v])=>s+Math.min(v,predicted.get(k)??0),0);
    return Math.max(0,1-overlap);
}
function hit(homes,id,field,k) {
    const target=homes.get(id);
    if(!target||!target[field])return 0;
    let higher=0,tied=0;
    for(const h of homes.values()) {
        higher+=Number(h[field]>target[field]);
        tied+=Number(h[field]===target[field]);
    }
    return Math.max(0,Math.min(1,(k-higher)/tied));
}
function topMass(predicted,truth) {
    if(!predicted?.size)return 0;
    const size=Math.max(...predicted.values());
    const tied=[...predicted].filter(([,v])=>v===size);
    return tied.reduce((s,[k])=>s+(truth.get(k)??0),0)/tied.length;
}
function evaluate(regions,edges) {
    const n=regions.length, up=regions.map(()=>new Set()), down=regions.map(()=>new Set());
    for(const [a,b] of edges) if(a!==b){up[b].add(a);down[a].add(b);}
    const candidates=regions.map((_,i)=>i).filter(i=>up[i].size&&down[i].size&&
        new Set([...up[i],...down[i]].map(j=>regions[j])).size>1);
    const key=(salt,i)=>createHash('sha256').update(salt+':'+i).digest('hex');
    const order=(xs,salt)=>xs.map(i=>[key(salt,i),i]).sort().map(([,i])=>i);
    const prior=new Set(order(candidates,'anonymous-bridge-v1').slice(0,64));
    const masks=order(candidates.filter(i=>!prior.has(i)),'bridge-region-role-v1').slice(0,64);
    const m={masks:masks.length,complete:0,limited:0,noHome:0,noPeers:0,maxVisits:0,maxMs:0,
        globalTV:[0,0],conditionalTV:[0,0],locationAt1:[0,0],locationAt5:[0,0],
        jointAt5:[0,0]};
    for(const cut of masks) {
        const remap=i=>i-(i>cut);
        const visibleRegions=regions.filter((_,i)=>i!==cut);
        const visibleEdges=edges.filter(([a,b])=>a!==cut&&b!==cut).map(([a,b])=>[remap(a),remap(b)]);
        const start=performance.now();
        const p=summarizeBridgeRoles(visibleRegions,visibleEdges,{budget:4_000_000});
        m.maxVisits=Math.max(m.maxVisits,p.visits);
        m.maxMs=Math.max(m.maxMs,performance.now()-start);
        if(p.status!=='complete'){m.limited++;continue;}
        // None of the following truth fields are available to the predictor.
        m.complete++;
        const id=regions[cut], a=proportions(up[cut],regions), b=proportions(down[cut],regions);
        const h=p.homes.get(id);
        m.noHome+=Number(!h);m.noPeers+=Number(!h?.count);
        for(const [i,side,y] of [[0,'up',a],[1,'down',b]]) {
            m.globalTV[i]+=tv(p.global[side],y);
            m.conditionalTV[i]+=tv(h?.[side],y);
        }
        for(const [i,field,profile] of [[0,'size',p.global],[1,'count',h]]) {
            const at5=hit(p.homes,id,field,5);
            m.locationAt1[i]+=hit(p.homes,id,field,1);
            m.locationAt5[i]+=at5;
            m.jointAt5[i]+=at5*topMass(profile?.up,a)*topMass(profile?.down,b);
        }
    }
    for(const k of ['globalTV','conditionalTV'])
        m[k]=m[k].map(v=>m.complete?v/m.complete:null);
    for(const k of ['locationAt1','locationAt5','jointAt5'])
        m[k]=m[k].map(v=>masks.length?v/masks.length:null);
    return {nodes:n,edges:edges.length,regions:new Set(regions).size,eligible:candidates.length,...m};
}
const mizar=readMizar(mizarPath),pde=parseCards(readCards(pdePath));
const mm=extractProofDependencies(readFileSync(mmPath,'utf8')).theorems;
const mmEdges=[...mm].flatMap(([b,refs])=>refs.filter(a=>mm.has(a)).map(a=>[a,b]));
const phys=physPath?JSON.parse(readFileSync(physPath,'utf8')):null;
const result={
    mizar:evaluate([...mizar.nodes.values()],indexed([...mizar.nodes.keys()],mizar.edges)),
    pdeAtlas:evaluate(pde.nodes.map(n=>n.chapter+':'+n.fine),pde.edges.map(e=>[e.from,e.to])),
    metamathOrdinal:evaluate([...mm.keys()].map((_,i)=>Math.floor(i/640)),indexed([...mm.keys()],mmEdges)),
    ...(phys?{physlib:evaluate(phys.nodes.map(([,,m])=>m.split('.').slice(0,3).join('.')),
        indexed(phys.nodes.map(([id])=>id),phys.edges))}:{}),
};
console.log(JSON.stringify(result,null,2));
