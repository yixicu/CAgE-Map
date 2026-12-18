import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { extractProofDependencies } from './metamath-corpus.mjs';
import { parseCards, readCards } from './benchmark-pdeatlas-regional.mjs';
import { scoreHierarchicalFlow } from '../Main program/Web/experiments/hierarchical-region-flow.mjs';

const [physPath,mmPath,pdePath] = process.argv.slice(2);
if (!pdePath) throw Error('Usage: benchmark-hierarchical-region-flow physlib.json set.mm PDEAtlas');
const phys = JSON.parse(readFileSync(physPath,'utf8'));
const mm = extractProofDependencies(readFileSync(mmPath,'utf8')).theorems;
const pde = parseCards(readCards(pdePath));
const indexed = (nodes,edges) => {
    const ids = new Map(nodes.map((x,i)=>[x,i]));
    return edges.map(([a,b])=>[ids.get(a),ids.get(b)]);
};
const opaqueOrder = (xs,salt) => xs.map(x=>[createHash('sha256').update(salt+':'+x).digest('hex'),x])
    .sort(([a],[b])=>a.localeCompare(b)).map(([,x])=>x);

function evaluate(fine, coarse, edges) {
    const indices = new Map(), parent = [];
    const ids = fine.map((id,j) => {
        if (!indices.has(id)) { indices.set(id,parent.length); parent.push(coarse[j]); }
        const k=indices.get(id);
        if (parent[k]!==coarse[j]) throw Error('Non-nested region');
        return k;
    });
    const n=parent.length, all = new Map();
    for (const [a,b] of edges) {
        const u=ids[a],v=ids[b];
        if (u===undefined||v===undefined) throw Error('Unknown vertex');
        if (u!==v) all.set(u*n+v,(all.get(u*n+v)??0)+1);
    }
    const groups = new Map([...new Set(parent)].map((x,i)=>[x,i])), m=groups.size;
    const p=parent.map(x=>groups.get(x));
    const block = key => p[Math.floor(key/n)]*m+p[key%n];
    const elig=[...all].filter(([,w])=>w>=2).map(([key])=>key);
    const fineOrder=opaqueOrder(elig,'region-transfer-v1:fine');
    const blocks=new Map();
    for(const key of elig) blocks.set(block(key),(blocks.get(block(key))??0)+1);
    const blockOrder=opaqueOrder([...blocks].filter(([,c])=>c>=2).map(([key])=>key),'region-transfer-v1:block');
    const shuffle=Array.from({length:4},(_,j)=>opaqueOrder(p.map((_,i)=>i),'region-transfer-v1:null'+j).map(i=>p[i]));
    const tasks={fine: Array.from({length:5},(_,j)=>{
        const hidden=new Set(fineOrder.filter((_,i)=>i%10===j));
        return {truth:hidden,mask:key=>hidden.has(key)};
    }),blocks:blockOrder.slice(0,20).map(b=>({
        truth:new Set(elig.filter(k=>block(k)===b)),mask:key=>block(key)===b
    }))};
    const summarize = runs => {
        const means={};
        for(const r of runs) for(const [k,v] of Object.entries(r)) means[k]=(means[k]??0)+v/runs.length;
        return means;
    };
    function ranking(candidates, truth, field) {
        const bins=new Map();
        for(const [k,v] of candidates) {
            const x=field==='uniform'?1:v[field], b=bins.get(x)??[0,0];
            b[0]++; b[1]+=Number(truth.has(k)); bins.set(x,b);
        }
        const ordered=[...bins].sort(([a],[b])=>b-a);
        return Object.fromEntries([10,30,100].map(k=>{
            let left=k, got=0;
            for(const [, [count,hit]] of ordered) {
                const used=Math.min(left,count);
                left-=used; got+=hit*used/count;
                if(!left) break;
            }
            return ['r'+k,got/truth.size];
        }));
    }
    const reports={};
    for(const [kind,cases] of Object.entries(tasks)) {
        const measurements=[];
        for(const {truth,mask} of cases) {
            if(!truth.size) continue;
            const visible=[...all].filter(([key])=>!mask(key)).map(([key,w])=>[Math.floor(key/n),key%n,w]);
            const start=performance.now(),run=scoreHierarchicalFlow(p,visible,{analogy:true});
            const ms=performance.now()-start;
            if(run.status!=='complete') throw Error('Unexpected region budget exhaustion');
            const c=run.candidates;
            const nulls=shuffle.map(s=>scoreHierarchicalFlow(s,visible));
            if(nulls.some(x=>x.status!=='complete'||x.candidates.size!==c.size)) throw Error('Invalid control');
            const pairScore=(key,field)=>c.get(key)?.[field]??0;
            const oriented=[...truth].filter(k=>!all.has((k%n)*n+Math.floor(k/n)));
            const dir = field => oriented.reduce((a,k)=>{
                const d=pairScore(k,field)-pairScore((k%n)*n+Math.floor(k/n),field);
                return a+Number(d>0)+.5*Number(d===0);
            },0);
            measurements.push({truth:truth.size, covered:[...truth].filter(k=>c.has(k)).length,
                parentEvidence:[...truth].filter(k=>c.get(k)?.parentCount>0).length,
                analogyEvidence:[...truth].filter(k=>c.get(k)?.parentCount===0&&c.get(k)?.analogy>0).length,oriented:oriented.length,
                degreeDirectionHits:dir('degree'),hierarchyDirectionHits:dir('score'),backoffDirectionHits:dir('backoffScore'),
                analogyDirectionHits:dir('analogyScore'),
                visits:run.visits,ms,pool:c.size,
                uniform:ranking(c,truth,'uniform'),degree:ranking(c,truth,'degree'),
                hierarchical:ranking(c,truth,'score'),backoff:ranking(c,truth,'backoffScore'),
                analogy:ranking(c,truth,'analogyScore'),
                shuffled:summarize(nulls.map(x=>ranking(x.candidates,truth,'score')))});
        }
        const count=k=>measurements.reduce((s,r)=>s+r[k],0);
        reports[kind]={folds:measurements.length,truth:count('truth'),covered:count('covered'),
            parentEvidence:count('parentEvidence'),analogyEvidence:count('analogyEvidence'),oriented:count('oriented'),
            direction:[count('degreeDirectionHits'),count('hierarchyDirectionHits'),count('backoffDirectionHits'),count('analogyDirectionHits')],
            maxVisits:Math.max(...measurements.map(r=>r.visits)),maxMs:Math.max(...measurements.map(r=>r.ms)),
            avgPool:count('pool')/measurements.length,
            ...Object.fromEntries(['uniform','degree','hierarchical','backoff','analogy','shuffled'].map(k=>[k,summarize(measurements.map(r=>r[k]))]))};
    }
    return {nodes:fine.length, fine:n, coarse:m, graphEdges:edges.length,reports};
}
const physModules=phys.nodes.map(([,,module])=>module.split('.'));
const mmNodes=[...mm.keys()];
const mmEdges=[...mm].flatMap(([b,refs])=>refs.filter(a=>mm.has(a)).map(a=>[a,b]));
console.log(JSON.stringify({
    physlib:evaluate(physModules.map(x=>x.slice(0,3).join('.')),physModules.map(x=>x.slice(0,2).join('.')),
        indexed(phys.nodes.map(([id])=>id),phys.edges)),
    metamathOrdinalControl:evaluate(mmNodes.map((_,i)=>Math.floor(i/640)),mmNodes.map((_,i)=>Math.floor(i/2560)),
        indexed(mmNodes,mmEdges)),
    pdeAtlas:evaluate(pde.nodes.map(x=>x.chapter+':'+x.fine),pde.nodes.map(x=>x.chapter),pde.edges.map(e=>[e.from,e.to]))
},null,2));
