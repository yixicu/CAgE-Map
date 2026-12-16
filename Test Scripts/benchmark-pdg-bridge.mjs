// Exploratory, offline Physics Derivation Graph benchmark. No formula enters the scorer.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const PIN = '41a0fd196269936525fb8d2ea74a32a5cb25ff41';
const index = (map,key) => {
  if (!map.has(key)) map.set(key,[]);
  return map.get(key);
};
const count = (map,key) => map.set(key,(map.get(key) ?? 0)+1);
const key = (a,b) => a+':'+b;
const ruleKey = (a,b) => JSON.stringify([a.rule,b.rule]);

export function readPdg(data, { preserveSlots = false } = {}) {
  const steps=[];
  const refs = list => {
    const slots = list.map(local=>{
      const global=data['expr local to global'][local];
      if (!Object.hasOwn(data.expressions,global)) throw new Error('unknown expression: '+local);
      return global;
    });
    return preserveSlots ? slots : [...new Set(slots)];
  };
  Object.values(data.derivations).forEach((derivation,region)=>{
    for(const s of Object.values(derivation.steps)) {
      if (typeof s['inf rule']!=='string') throw new Error('missing categorical rule');
      steps.push({id:steps.length,region,rule:s['inf rule'],inputs:refs(s.inputs),
        outputs:refs(s.outputs),feeds:refs(s.feeds)});
    }
  });
  return steps;
}

export function maskExpression(steps,expression) {
  return steps.map(s=>({...s,...Object.fromEntries(
    ['inputs','outputs','feeds'].map(role=>[role,s[role].filter(x=>x!==expression)]))}));
}

export function bridgeIndex(steps) {
  const incoming=new Map(), outgoing=new Map();
  for(const s of steps) {
    for(const id of new Set(s.inputs)) index(incoming,id).push(s);
    for(const id of new Set(s.outputs)) index(outgoing,id).push(s);
  }
  const result=new Map();
  for(const [id,producers] of outgoing) {
    const consumers=incoming.get(id) ?? [];
    for(const from of producers) for(const to of consumers)
      if(from.region!==to.region) index(result,id).push([from,to]);
  }
  return result;
}

export function rankBridge(visible,source,target) {
  if(source===target) throw new Error('distinct regions expected');
  const train=visible.filter(s=>s.region!==source && s.region!==target);
  const opportunities=new Map(), support=new Map();
  let visits=0, trainingBridges=0;
  const pairs=new Set();
  for(const records of bridgeIndex(train).values()) for(const [a,b] of records) {
    const id=key(a.id,b.id);
    if(pairs.has(id)) continue;
    pairs.add(id);
    count(support,ruleKey(a,b));
    trainingBridges++;
  }
  // Count possible ordered pairs by category, not by scanning the Cartesian product of steps.
  const totals=new Map(), regions=new Map();
  for(const s of train) {
    count(totals,s.rule);
    if(!regions.has(s.region)) regions.set(s.region,new Map());
    count(regions.get(s.region),s.rule);
  }
  function addPairs(hist,sign) {
    let n=0;
    for(const [a,x] of hist) for(const [b,y] of hist) {
      const k=JSON.stringify([a,b]), delta=sign*x*y;
      opportunities.set(k,(opportunities.get(k)??0)+delta);
      n+=delta;
      visits++;
    }
    return n;
  }
  let total=addPairs(totals,1);
  for(const hist of regions.values()) total+=addPairs(hist,-1);
  const prior=total ? trainingBridges/total : 0;
  const candidates=[];
  const aList=visible.filter(s=>s.region===source), bList=visible.filter(s=>s.region===target);
  const incoming=new Map(bList.map(b=>[b.id,new Set(b.inputs)]));
  for(const a of aList) for(const b of bList) {
    const k=ruleKey(a,b), n=support.get(k)??0;
    const shared=a.outputs.reduce((sum,x)=>sum+Number(incoming.get(b.id).has(x)),0);
    candidates.push({from:a.id,to:b.id,support:n,uniform:1,visible:shared,
      degree:(1+a.outputs.length)*(1+b.inputs.length),
      typed:(n+20*prior)/((opportunities.get(k)??0)+20)});
    visits++;
  }
  return {candidates,trainingBridges,visits};
}

export function expectedRecall(candidates,truth,score,k) {
  const scores=new Map();
  for(const c of candidates) index(scores,c[score]).push(c);
  let left=k, hits=0;
  for(const v of [...scores.keys()].sort((a,b)=>b-a)) {
    const group=scores.get(v), used=Math.min(left,group.length);
    for(const c of group) if(truth.has(key(c.from,c.to))) hits+=used/group.length;
    left-=used;
    if(!left) break;
  }
  return hits/truth.size;
}

function benchmark(steps) {
  // Exclude declaration endpoints from the target and candidate definition.
  // Their references are still erased globally before constructing visible features.
  const eligible=steps.filter(s=>!s.rule.startsWith('declare '));
  const bridges=bridgeIndex(eligible);
  const metrics=['uniform','degree','visible','typed'];
  const results=Object.fromEntries(metrics.map(score=>[score,{r1:0,r5:0}]));
  const cases=[];
  for(const [expression,edges] of bridges) {
    const masked=maskExpression(steps,expression).filter(s=>!s.rule.startsWith('declare '));
    const byRegion=new Map();
    for(const [a,b] of edges) index(byRegion,key(a.region,b.region)).push([a,b]);
    for(const edges of byRegion.values()) {
      const [[a,b]]=edges;
      const truth=new Set(edges.map(([from,to])=>key(from.id,to.id)));
      const t=performance.now();
      const {candidates,trainingBridges,visits}=rankBridge(masked,a.region,b.region);
      const ms=performance.now()-t;
      for(const metric of metrics) {
        results[metric].r1+=expectedRecall(candidates,truth,metric,1);
        results[metric].r5+=expectedRecall(candidates,truth,metric,5);
      }
      const trueCandidates=candidates.filter(c=>truth.has(key(c.from,c.to)));
      cases.push({a:a.region,b:b.region,truth:truth.size,candidates:candidates.length,
        coverage:trueCandidates.filter(c=>c.support>0).length,
        visible:trueCandidates.filter(c=>c.visible>0).length,trainingBridges,visits,ms});
    }
  }
  for(const r of Object.values(results)) for(const k of Object.keys(r)) r[k]/=cases.length;
  const sum = field => cases.reduce((a,c)=>a+c[field],0);
  return {steps:steps.length,regions:new Set(steps.map(s=>s.region)).size,
    expressions:bridges.size,regionPairs:new Set(cases.map(c=>key(c.a,c.b))).size,
    cases:cases.length,trueStepPairs:sum('truth'),candidatePairs:sum('candidates'),
    truePairsWithTrainingSupport:sum('coverage'),truePairsWithOtherVisibleExpression:sum('visible'),
    minTrainingBridges:Math.min(...cases.map(c=>c.trainingBridges)),
    maxTrainingBridges:Math.max(...cases.map(c=>c.trainingBridges)),
    maxVisits:Math.max(...cases.map(c=>c.visits)),medianScoreMs:[...cases.map(c=>c.ms)].sort((a,b)=>a-b)[Math.floor(cases.length/2)],
    maxScoreMs:Math.max(...cases.map(c=>c.ms)),results};
}

export function readPinnedPdg(path) {
  const buf=readFileSync(path);
  const sha=createHash('sha1').update('blob '+buf.length+'\0').update(buf).digest('hex');
  if(sha!==PIN) throw new Error('wrong PDG source blob: '+sha);
  return JSON.parse(buf);
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(benchmark(readPdg(readPinnedPdg(process.argv[2]))),null,2));
}
