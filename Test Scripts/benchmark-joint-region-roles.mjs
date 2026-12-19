import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {readMizar} from './mizar-corpus.mjs';
import {parseCards,readCards} from './benchmark-pdeatlas-regional.mjs';
import {summarizeBridgeRoles} from '../Main program/Web/experiments/missing-region-roles.mjs';

const [physPath,mizarPath,pdePath] = process.argv.slice(2);
if(!pdePath)throw Error('Usage: benchmark-joint-region-roles physlib.json MPTP2078 PDEAtlas');
const phys=JSON.parse(readFileSync(physPath,'utf8'));
const mizar=readMizar(mizarPath),pde=parseCards(readCards(pdePath));
const indexed=(ids,edges)=>{
    const index=new Map(ids.map((x,i)=>[x,i]));
    return edges.map(([a,b])=>[index.get(a),index.get(b)]);
};
const order=(ids,salt)=>ids.map(i=>[createHash('sha256').update(salt+':'+i).digest('hex'),i])
    .sort().map(([,i])=>i);
const get=(m,k)=>m?.get(k)??0;
const pair=(r,a,b)=>get(r.pairs.get(a),b);
const counts=(g,neighbors)=>{
    const m=new Map();
    for(const i of neighbors)m.set(g[i],get(m,g[i])+1/neighbors.size);
    return m;
};

function evaluate(g,edges) {
    const pre=g.map(()=>new Set()),post=g.map(()=>new Set());
    for(const [a,b] of edges)if(a!==b){pre[b].add(a);post[a].add(b);}
    let eligible=g.map((_,i)=>i).filter(i=>pre[i].size&&post[i].size&&
        new Set([...pre[i],...post[i]].map(j=>g[j])).size>1);
    for(const salt of ['anonymous-bridge-v1','bridge-region-role-v1','region-wedge-gap-v1']) {
        const earlier=new Set(order(eligible,salt).slice(0,64));
        eligible=eligible.filter(i=>!earlier.has(i));
    }
    const cuts=order(eligible,'joint-region-roles-v1').slice(0,128);
    const methods=['independent','joint','holdHomeIndependent','holdHomeJoint'];
    const r={cuts:cuts.length,complete:0,hasHomeSupport:0,hasOutsideSupport:0,unseenPairMass:0,
        maxVisits:0,maxMs:0,maxGlobalSupport:0,maxTotalSupport:0,metrics:Object.fromEntries(
            methods.map(k=>[k,{count:0,tv:0,brier:0,winsVsIndependent:0,lossesVsIndependent:0}]))};
    const times=[];
    for(const cut of cuts) {
        const remap=i=>i-(i>cut);
        const regions=g.filter((_,i)=>i!==cut);
        const visible=edges.filter(([a,b])=>a!==cut&&b!==cut).map(([a,b])=>[remap(a),remap(b)]);
        const t=performance.now();
        const result=summarizeBridgeRoles(regions,visible,{joint:true,shrink:0});
        const ms=performance.now()-t;
        times.push(ms);
        r.maxMs=Math.max(r.maxMs,ms);r.maxVisits=Math.max(r.maxVisits,result.visits);
        if(result.status!=='complete'||!result.count)continue;
        const {global,homes}=result;
        // The evaluator supplies a known home, and scores only after prediction.
        const h=homes.get(g[cut])??{count:0,pairs:new Map()};
        const outside=global.count-h.count;
        const l=h.count/(h.count+5);
        const support=row=>[...row.pairs.values()].reduce((n,x)=>n+x.size,0);
        r.maxGlobalSupport=Math.max(r.maxGlobalSupport,support(global));
        r.maxTotalSupport=Math.max(r.maxTotalSupport,
            support(global)+[...homes.values()].reduce((n,row)=>n+support(row),0));
        r.complete++;r.hasHomeSupport+=Number(h.count>0);r.hasOutsideSupport+=Number(outside>0);
        const up=counts(g,pre[cut]),down=counts(g,post[cut]);
        const as=new Set([...global.up.keys(),...up.keys()]);
        const bs=new Set([...global.down.keys(),...down.keys()]);
        const tv=[0,0,0,0],sq=[0,0,0,0];
        for(const a of as)for(const b of bs) {
            const truth=get(up,a)*get(down,b);
            const gj=pair(global,a,b),hj=pair(h,a,b);
            if(!gj)r.unseenPairMass+=truth;
            const hi=get(h.up,a)*get(h.down,b);
            // Same global joint prior and shrinkage; only local dependence differs.
            const pred=[l*hi+(1-l)*gj,l*hj+(1-l)*gj];
            if(outside) {
                const exclude=(gv,hv)=>Math.max(0,(global.count*gv-h.count*hv)/outside);
                pred.push(exclude(get(global.up,a),get(h.up,a))*exclude(get(global.down,b),get(h.down,b)),
                    exclude(gj,hj));
            }
            for(let k=0;k<pred.length;k++){
                const diff=pred[k]-truth;
                tv[k]+=Math.abs(diff)/2;sq[k]+=diff**2;
            }
        }
        for(let k=0;k<(outside?4:2);k++) {
            const m=r.metrics[methods[k]],base=k-(k%2);
            m.count++;m.tv+=tv[k];m.brier+=sq[k];
            m.winsVsIndependent+=Number(tv[k]+1e-12<tv[base]);
            m.lossesVsIndependent+=Number(tv[k]-1e-12>tv[base]);
        }
    }
    times.sort((a,b)=>a-b);
    r.p95Ms=times[Math.ceil(.95*times.length)-1]??null;
    for(const m of Object.values(r.metrics)) {
        m.tv=m.count?m.tv/m.count:null;m.brier=m.count?m.brier/m.count:null;
    }
    r.unseenPairMass=r.complete?r.unseenPairMass/r.complete:null;
    return r;
}
console.log(JSON.stringify({
    physlib:evaluate(phys.nodes.map(([,,m])=>m.split('.').slice(0,3).join('.')),
        indexed(phys.nodes.map(([id])=>id),phys.edges)),
    mizar:evaluate([...mizar.nodes.values()],indexed([...mizar.nodes.keys()],mizar.edges)),
    pdeAtlas:evaluate(pde.nodes.map(x=>x.chapter+':'+x.fine),pde.edges.map(e=>[e.from,e.to]))
},null,2));
