import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {extractProofDependencies,maskBridge,predictSupport} from './metamath-corpus.mjs';

const path=process.argv[2];
if(!path) throw Error('Usage: node benchmark-metamath-bridges.mjs /path/to/set.mm');
const source=readFileSync(path);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const start=performance.now();
const {theorems,axioms,incomplete}=extractProofDependencies(source.toString('utf8'));
const extractMs=performance.now()-start;
const all=[...theorems.keys()];
const families=[
    ['group theory','sylow1'],['real analysis','ivth'],['integral calculus','ftc1'],
    ['geometry','pythag'],['number theory','lgsval'],['linear algebra','dimkerim'],
    ['probability','bayesth'],['topology','heibor'],
];
const used=new Set();
const stable=(ids,salt)=>ids.map(id=>[hash(salt+':'+id),id]).sort().map(([,id])=>id);
function topK(scores,truth,k=10) {
    const buckets=new Map();
    for(const [node,score] of scores) {
        const b=buckets.get(score)??{count:0,hits:0};
        b.count++;
        if(truth.has(node)) b.hits++;
        buckets.set(score,b);
    }
    let hits=0;
    for(const [,b] of [...buckets].sort(([a],[b])=>b-a)) {
        if(!k) break;
        const take=Math.min(k,b.count);
        hits+=take/b.count*b.hits; // Expected recall across ties; cannot use theorem label order.
        k-=take;
    }
    return hits/truth.size;
}
const report=[];
for(const [family,seed] of families) {
    const center=all.indexOf(seed);
    if(center<200||center+200>=all.length) throw Error('Unresolved corpus seed '+seed);
    const nodes=all.slice(center-200,center+201);
    if(nodes.some(n=>used.has(n))) throw Error('Overlapping windows');
    nodes.forEach(n=>used.add(n));
    const block=new Set(nodes);
    const edges=nodes.flatMap(to=>theorems.get(to).filter(from=>block.has(from)).map(from=>[from,to]));
    const graph={nodes,edges};
    const eligible=nodes.map(node=>({node,...maskBridge(graph,node).answer}))
        .filter(c=>c.incoming.length&&c.outgoing.length);
    const sample=stable(eligible.map(x=>x.node),'held-out-v1').slice(0,64);
    const index=new Map(eligible.map(x=>[x.node,x]));
    let degree=0, paths=0, covered=0, visits=0;
    const times=[];
    for(const hidden of sample){
        const {visible,answer}=maskBridge(graph,hidden);
        const anchor=stable(index.get(hidden).outgoing,'anchor-v1')[0];
        const t=performance.now();
        const got=predictSupport(visible,anchor);
        times.push(performance.now()-t);
        if(got.status!=='evaluated') throw Error('Unexpected limited case');
        const truth=new Set(answer.incoming);
        degree+=topK(got.degree,truth);
        paths+=topK(got.paths,truth);
        covered+=Number(got.paths.size>0);
        visits+=got.visits;
    }
    times.sort((a,b)=>a-b);
    const n=sample.length;
    const mean=x=>n?Number((x/n).toFixed(4)):null;
    report.push({family,seed,nodes:nodes.length,edges:edges.length,eligible:eligible.length,masked:n,
        degreeRecall10:mean(degree),visibleTwoHopRecall10:mean(paths),visibleTwoHopCoverage:mean(covered),
        meanVisits:mean(visits),p95ms:n?times[Math.ceil(n*.95)-1]:null});
}
console.log(JSON.stringify({sha256:hash(source),assertions:axioms.size+theorems.size,
    usedProofReferences:[...theorems.values()].reduce((n,row)=>n+row.length,0),incomplete,extractMs,report},null,2));
