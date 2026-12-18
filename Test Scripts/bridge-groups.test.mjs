import test from 'node:test';
import assert from 'node:assert/strict';
import { proposeBridgeGroups } from '../Main program/Web/experiments/bridge-groups.mjs';

const groups=['a','a','a','mid','mid','b','b','b'];
const edges=[[0,3],[1,3],[3,5],[3,6],[0,4],[2,4],[4,5],[4,7]];
test('shared anchors can propose a joint group lacking some two-hop pairs',()=>{
 const r=proposeBridgeGroups(groups,edges);
 assert.equal(r.status,'evaluated');
 assert.deepEqual(r.merged.map(({up,down,witnesses})=>({up,down,witnesses})),[
   {up:[0,1,2],down:[5,6,7],witnesses:[3,4]},
 ]);
 assert.equal(r.peers.length,2);
});
test('duplicate edges add no witnesses and the explicit visit cap abstains',()=>{
 assert.deepEqual(proposeBridgeGroups(groups,[...edges,edges[0]]).merged,proposeBridgeGroups(groups,edges).merged);
 assert.deepEqual(proposeBridgeGroups(groups,edges,{maxVisits:1}),{status:'limited',visits:1});
});
test('different hidden multiplicities can yield identical visible candidates',()=>{
 const mask=full=>full.filter(([a,b])=>a<8&&b<8);
 const one=[...edges,[1,8],[2,8],[8,6],[8,7]];
 const two=[...edges,[1,8],[8,6],[2,9],[9,7]];
 assert.deepEqual(proposeBridgeGroups(groups,mask(one)),proposeBridgeGroups(groups,mask(two)));
});
