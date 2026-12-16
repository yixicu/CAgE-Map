import assert from 'node:assert/strict';
import test from 'node:test';
import { readPdg, rankBridge, expectedRecall, maskExpression } from './benchmark-pdg-bridge.mjs';

const step = (rule, inputs=[], outputs=[], feeds=[]) => ({
  'inf rule': rule, inputs, outputs, feeds, notes:'not an input feature'
});
test('extracts ordered roles, resolves aliases and erases a global expression everywhere', () => {
  const graph = readPdg({
    derivations: { A:{steps:{x:step('x',[],['a','a'])}},
      B:{steps:{y:step('y',['b'],[],['b'])}} },
    expressions: { p:{} }, 'expr local to global':{a:'p',b:'p'}
  });
  assert.deepEqual(graph[0],{id:0,region:0,rule:'x',inputs:[],outputs:['p'],feeds:[]});
  assert.deepEqual(graph[1].inputs,['p']);
  assert.deepEqual(graph[1].feeds,['p']);
  const masked = maskExpression(graph,'p');
  assert.deepEqual(masked.map(({inputs,outputs,feeds})=>[inputs,outputs,feeds]),
    [[[],[],[]],[[],[],[]]]);
  const result = rankBridge(masked,0,1);
  assert.equal(result.candidates[0].visible,0);
  assert.equal(result.candidates[0].support,0);
  assert.throws(()=>readPdg({derivations:{A:{steps:{x:step('x',['unknown'])}}},
    expressions:{},'expr local to global':{}}),/unknown/);
});

test('uses only other derivations to fit directional rules and does not count feeds', () => {
  const s=(id,region,rule,inputs=[],outputs=[],feeds=[])=>({id,region,rule,inputs,outputs,feeds});
  const graph = [s(0,0,'A',[],['query']),s(1,0,'B'),s(2,1,'B',['query']),s(3,1,'A'),
    s(4,2,'B',[],['learn']),s(5,3,'A',['learn']),
    s(6,3,'B',[],[],['learn']),s(7,2,'A',[],['feed']),s(8,3,'B',[],[],['feed'])];
  const {candidates,trainingBridges} = rankBridge(graph,0,1);
  assert.equal(trainingBridges,1);
  const p=(a,b)=>candidates.find(x=>x.from===a&&x.to===b);
  assert.equal(p(0,2).support,0);
  assert.equal(p(1,3).support,1);
  assert.ok(p(1,3).typed>p(0,2).typed);
  assert.equal(p(0,2).visible,1);
  assert.equal(p(1,2).visible,0);
});

test('tie scores give fractional recall independent of IDs and iteration order', () => {
  const pairs=[{from:0,to:1,score:1},{from:2,to:3,score:1},{from:4,to:5,score:0}];
  const truth=new Set(['0:1','4:5']);
  assert.equal(expectedRecall(pairs,truth,'score',1),0.25);
  assert.equal(expectedRecall([...pairs].reverse(),truth,'score',1),0.25);
  assert.equal(expectedRecall(pairs,truth,'score',3),1);
});
