import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {readMizar} from './mizar-corpus.mjs';
import {parseCards,readCards} from './benchmark-pdeatlas-regional.mjs';
import {summarizeBridgeRoles} from '../Main program/Web/experiments/missing-region-roles.mjs';

export function maskNodes(regions,edges,hidden) {
    const index=new Int32Array(regions.length).fill(-1),kept=[];
    for(let i=0;i<regions.length;i++)if(!hidden.has(i)) {
        index[i]=kept.length;kept.push(regions[i]);
    }
    return {regions:kept,edges:edges.flatMap(([a,b])=>
        index[a]<0||index[b]<0 ? [] : [[index[a],index[b]]])};
}

// Keep the initial evaluation mask fixed; only reorder the background cuts.
export function clusterRemainder(regions,order,prefix,regionOrder) {
    const bins=new Map(regionOrder.map(r=>[r,[]]));
    for(const i of order.slice(prefix))bins.get(regions[i]).push(i);
    return order.slice(0,prefix).concat([...bins.values()].flat());
}

export function totalVariation(p,q) {
    let l1=0;
    for(const [k,v] of p)l1+=Math.abs(v-(q.get(k)??0));
    for(const [k,v] of q)if(!p.has(k))l1+=v;
    return l1/2;
}

const indexed=(ids,edges)=>{
    const index=new Map(ids.map((x,i)=>[x,i]));
    return edges.map(([a,b])=>[index.get(a),index.get(b)]);
};
const ranked=(g,seed)=>g.map((_,i)=>[createHash('sha256').update('batch-region-v1:'+seed+':'+i).digest('hex'),i])
    .sort().map(([,i])=>i);
const distribution=(g,neighbors)=>{
    const m=new Map();
    for(const i of neighbors)m.set(g[i],(m.get(g[i])??0)+1/neighbors.size);
    return m;
};

function evaluate(g,edges,{blocked=false}={}) {
    const pre=g.map(()=>new Set()),post=g.map(()=>new Set());
    for(const [a,b] of edges)if(a!==b){pre[b].add(a);post[a].add(b);}
    const scored=new Map();
    for(let i=0;i<g.length;i++)if(pre[i].size&&post[i].size&&
        new Set([...pre[i],...post[i]].map(j=>g[j])).size>1) {
        scored.set(i,{up:distribution(g,pre[i]),down:distribution(g,post[i])});
    }
    const ratios=[.1,.3,.5],runs=Object.fromEntries(ratios.map(f=>[f,[]]));
    const homes=[...new Set(g)];
    for(let seed=0;seed<10;seed++){
        const order=ranked(g,seed);
        // Same targets at all rates for this seed; extra deletions are NOT scored.
        const prefix=Math.floor(.1*g.length);
        const targets=order.slice(0,prefix).filter(i=>scored.has(i));
        const cuts=blocked?clusterRemainder(g,order,prefix,
            homes.map(h=>[createHash('sha256').update('blocked-region-v1:'+seed+':'+h).digest('hex'),h])
                .sort().map(([,h])=>h)):order;
        for(const f of ratios) {
            const hidden=new Set(cuts.slice(0,Math.floor(f*g.length)));
            const visible=maskNodes(g,edges,hidden);
            const t=performance.now();
            const summary=summarizeBridgeRoles(visible.regions,visible.edges);
            const row={targets:targets.length,scored:0,noLocal:0,noHome:0,up:0,down:0,globalUp:0,globalDown:0,
                visits:summary.visits,summaryMs:performance.now()-t};
            if(summary.status==='complete'&&summary.global.count)for(const i of targets){
                const h=summary.homes.get(g[i]),q=scored.get(i);
                if(!h?.count)row.noLocal++;
                if(!h)row.noHome++;
                // A home absent from the visible graph falls back to global, never the intact graph.
                for(const side of ['up','down']) {
                    row[side]+=totalVariation(h?.[side]??summary.global[side],q[side]);
                    row[side==='up'?'globalUp':'globalDown']+=totalVariation(summary.global[side],q[side]);
                }
                row.scored++;
            }
            runs[f].push(row);
        }
    }
    const totals=Object.fromEntries(Object.entries(runs).map(([f,rows])=>{
        const result={targets:0,scored:0,noLocal:0,noHome:0,up:0,down:0,globalUp:0,globalDown:0,
            maxVisits:0,maxSummaryMs:0,betterSeedsUp:0,betterSeedsDown:0};
        for(const row of rows) {
            for(const key of ['targets','scored','noLocal','noHome','up','down','globalUp','globalDown'])
                result[key]+=row[key];
            result.maxVisits=Math.max(result.maxVisits,row.visits);
            result.maxSummaryMs=Math.max(result.maxSummaryMs,row.summaryMs);
            result.betterSeedsUp+=Number(row.up<row.globalUp-1e-12);
            result.betterSeedsDown+=Number(row.down<row.globalDown-1e-12);
        }
        for(const key of ['up','down','globalUp','globalDown'])
            result[key]=result.scored?result[key]/result.scored:null;
        return [f,result];
    }));
    return {nodes:g.length,edges:edges.length,eligible:scored.size,totals,runs};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
    const [physPath,mizarPath,pdePath,mode]=process.argv.slice(2);
    const opts={blocked:mode==='--blocked'};
    if(mode!==undefined&&!opts.blocked)throw Error('Unknown option '+mode);
    if(!pdePath)throw Error('Usage: benchmark-batch-region-roles physlib.json MPTP2078 PDEAtlas');
    const phys=JSON.parse(readFileSync(physPath,'utf8'));
    const mizar=readMizar(mizarPath),pde=parseCards(readCards(pdePath));
    console.log(JSON.stringify({
        physlib:evaluate(phys.nodes.map(([,,m])=>m.split('.').slice(0,3).join('.')),
            indexed(phys.nodes.map(([id])=>id),phys.edges),opts),
        mizar:evaluate([...mizar.nodes.values()],indexed([...mizar.nodes.keys()],mizar.edges),opts),
        pdeAtlas:evaluate(pde.nodes.map(x=>x.chapter+':'+x.fine),pde.edges.map(e=>[e.from,e.to]),opts)
    },null,2));
}
