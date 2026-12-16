// Arity is an annotation diagnostic, not evidence that two missing references co-refer.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { readPinnedPdg, readPdg, maskExpression, bridgeIndex, expectedRecall }
  from './benchmark-pdg-bridge.mjs';

const roles = ['inputs','outputs','feeds'];
const key = (a,b) => a+':'+b;
const eligible = steps => steps.filter(s=>!s.rule.startsWith('declare '));

export function fitArities(visible, withheld) {
  const histogram=new Map();
  for(const s of visible) {
    if(withheld.has(s.region)) continue;
    if(!histogram.has(s.rule)) histogram.set(s.rule,{inputs:new Map(),outputs:new Map()});
    for(const role of ['inputs','outputs']) {
      const counts=histogram.get(s.rule)[role], n=s[role].length;
      counts.set(n,(counts.get(n)??0)+1);
    }
  }
  const mode=counts=>[...counts].sort(([n,a],[m,b])=>b-a||n-m)[0][0];
  return new Map([...histogram].map(([rule,h])=>[rule,{inputs:mode(h.inputs),outputs:mode(h.outputs)}]));
}

export function deficitPairs(visible, arity, source, target) {
  const deficient=(s,k)=>s[k].length<arity.get(s.rule)?.[k];
  const hasSource=source!==undefined, hasTarget=target!==undefined;
  const producers=visible.filter(s=>(!hasSource||s.region===source)&&deficient(s,'outputs'));
  const consumers=visible.filter(s=>(!hasTarget||s.region===target)&&deficient(s,'inputs'));
  return producers.flatMap(a=>consumers.filter(b=>b.region!==a.region)
    .map(b=>({from:a.id,to:b.id,score:1})));
}

export function sharedOrSeparate(full, expression, source) {
  const fresh=Symbol('separate hidden expression');
  const separateFull=full.map(s=>s.region!==source?s:{...s,...Object.fromEntries(
    roles.map(role=>[role,s[role].map(x=>x===expression?fresh:x)]))});
  return {separateFull,sharedVisible:maskExpression(full,expression),
    separateVisible:maskExpression(maskExpression(separateFull,expression),fresh)};
}

function schemaFrom(data) {
  return new Map(Object.entries(data['inference rules']).map(([rule,spec])=>{
    const inputs=spec['number of inputs'], outputs=spec['number of outputs'];
    assert.ok([inputs,outputs].every(n=>Number.isInteger(n) && n>=0));
    return [rule,{inputs,outputs}];
  }));
}

function audit(data) {
  const steps=readPdg(data,{preserveSlots:true}), full=eligible(steps), schema=schemaFrom(data);
  const metrics=Object.fromEntries(['declared','learned'].map(name=>[name,
    {r1:0,r5:0,candidates:0,covered:0,abstentions:0}]));
  let cases=0,truePairs=0,ambiguousCases=0,globalCandidates=0;
  const stepById=new Map(full.map(s=>[s.id,s]));
  for(const [expr,edges] of bridgeIndex(full)) {
    const groups=new Map();
    for(const [a,b] of edges) {
      const g=key(a.region,b.region);
      if(!groups.has(g)) groups.set(g,[]);
      groups.get(g).push([a,b]);
    }
    globalCandidates+=deficitPairs(eligible(maskExpression(steps,expr)),schema).length;
    for(const records of groups.values()) {
      const [[a,b]]=records;
      const truth=new Set(records.map(([from,to])=>key(from.id,to.id)));
      const {sharedVisible,separateVisible,separateFull}=sharedOrSeparate(steps,expr,a.region);
      assert.deepEqual(sharedVisible,separateVisible);
      assert.ok(steps.every((s,i)=>roles.every(role=>s[role].length===separateFull[i][role].length)));
      const alternateBridge=bridgeIndex(eligible(separateFull));
      for(const [identity,bridge] of alternateBridge) {
        // Assert removal of the tested identity, not of unrelated visible shared expressions.
        if(identity===expr || typeof identity==='symbol')
          assert.ok(!bridge.some(([from,to])=>from.region===a.region && to.region===b.region));
      }
      ambiguousCases++;
      const visible=eligible(sharedVisible);
      const learned=fitArities(visible,new Set([a.region,b.region]));
      for(const [name,arity] of [['declared',schema],['learned',learned]]) {
        const candidates=deficitPairs(visible,arity,a.region,b.region);
        assert.ok(candidates.every(c=>stepById.get(c.from).region===a.region && stepById.get(c.to).region===b.region));
        const result=metrics[name];
        result.candidates+=candidates.length;
        result.covered+=candidates.filter(c=>truth.has(key(c.from,c.to))).length;
        result.abstentions+=Number(candidates.length===0);
        result.r1+=expectedRecall(candidates,truth,'score',1);
        result.r5+=expectedRecall(candidates,truth,'score',5);
      }
      cases++;
      truePairs+=truth.size;
    }
  }
  for(const m of Object.values(metrics)) { m.r1/=cases; m.r5/=cases; }
  return {cases,truePairs,ambiguousCases,globalCandidates,
    unmaskedCandidates:deficitPairs(full,schema).length,metrics};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(audit(readPinnedPdg(process.argv[2])),null,2));
}
