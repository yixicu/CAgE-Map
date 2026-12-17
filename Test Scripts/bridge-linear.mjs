// Offline benchmark helpers. Fitted weights rank candidates; they are not probabilities.
import {performance} from 'node:perf_hooks';

export const bridgeFeatures=({raw,weighted,degree})=>[Math.log1p(raw),Math.log1p(weighted),Math.log1p(degree)];

export function endpointCeilings(size,truth,candidates) {
  const upstream=id=>Math.floor(id/size),downstream=id=>id%size;
  const pre=new Set(),post=new Set(),hitPre=new Set(),hitPost=new Set(),allPre=new Set(),allPost=new Set();
  for(const id of truth){pre.add(upstream(id));post.add(downstream(id));}
  let found=0;
  for(const id of new Set(candidates)){
    const a=upstream(id),b=downstream(id);
    if(pre.has(a)) allPre.add(a);
    if(post.has(b)) allPost.add(b);
    if(truth.has(id)){found++;hitPre.add(a);hitPost.add(b);}
  }
  const up=hitPre.size===pre.size, down=hitPost.size===post.size;
  return {allPairs:found===truth.size,upstream:up,downstream:down,
    bothWithTruePartners:up&&down,bothInPool:allPre.size===pre.size&&allPost.size===post.size};
}

export const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export function fit(corpora) {
  const batches=corpora.map(cases=>cases.flatMap(({labels,rows},i)=>{
    const positive=[],other=[];
    labels.forEach((t,j)=>(t?positive:other).push(rows[j]));
    if(!positive.length||!other.length) return [];
    let rng=(i+73)*93811;
    const draw=n=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return Math.floor(rng*n/4294967296);};
    return [Array.from({length:64},()=>{const a=positive[draw(positive.length)],b=other[draw(other.length)];return a.map((x,j)=>x-b[j]);})];
  }));
  const batchesFlat=batches.map(b=>b.flat());
  let w=[0,0,0];
  for(let it=0;it<500;it++){
    const g=w.map(x=>0.05*x);
    for(const b of batchesFlat){
      for(const d of b){
        const coeff=1/(1+Math.exp(dot(d,w)))/(b.length*batches.length);
        for(let j=0;j<g.length;j++)g[j]-=coeff*d[j];
      }
    }
    w=w.map((x,j)=>x-0.04*g[j]);
  }
  return {w,trainingMasks:batches.map(x=>x.length)};
}
export function evaluate(cases,w){
  const methods={uniform:[0,0,0],raw:[1,0,0],weighted:[0,1,0],degree:[0,0,1],equal:[1,1,1],learned:w};
  const out={};
  for(const [k,weights] of Object.entries(methods)){
    let R=0,P=0,A=0,Q=0,c=0,cc=0,missing=0,coverage=0;
    const start=performance.now();let scoreMs=0;
    for(const {truth,rows,labels} of cases){
      const bins=new Map();
      const t=performance.now(),ss=rows.map(x=>dot(x,weights));scoreMs+=performance.now()-t;
      ss.forEach((s,j)=>{const b=bins.get(s)??[0,0];b[0]++;b[1]+=Number(labels[j]);bins.set(s,b);});
      const supported=labels.filter(Boolean).length;
      coverage+=supported/truth;
      const negatives=labels.length-supported;
      let budget=10, hits=0, auc=0, seenNeg=0;
      for(const [, [cnt,pos]] of [...bins].sort(([a],[b])=>b-a)){
        const take=Math.min(budget,cnt);
        hits+=take*pos/cnt;budget-=take;
        const neg=cnt-pos;seenNeg+=neg;auc+=pos*(negatives-seenNeg+neg/2);
      }
      if(supported===0)missing++;
      else {Q+=hits/supported;cc++;}
      if(supported&&negatives){A+=auc/(supported*negatives);c++;}
      const size=Math.min(10,labels.length);
      R+=hits/truth;P+=size?hits/size:0;
    }
    out[k]={recall10:R/cases.length,precision10:P/cases.length,withinPoolAUC:c?A/c:null,conditionalRecall10:cc?Q/cc:null,missing,coverage:coverage/cases.length,scoreMs,evaluationMs:performance.now()-start};
  }
  return out;
}
