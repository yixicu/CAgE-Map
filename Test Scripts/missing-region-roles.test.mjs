import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeBridgeRoles } from '../Main program/Web/experiments/missing-region-roles.mjs';

test('both directions are normalized per visible bridge, counting unique neighbors', () => {
    const x = summarizeBridgeRoles(['a','b','c','a','b','d'],
        [[0,1],[0,1],[3,1],[1,2],[2,4],[4,5]],{shrink:0});
    assert.equal(x.status,'complete');
    assert.equal(x.homes.get('b').count,2);
    const profile = x.homes.get('b');
    assert.deepEqual([...profile.up],[['a',.5],['c',.5]]);
    assert.deepEqual([...profile.down],[['c',.5],['d',.5]]);
    assert.equal(x.homes.get('a').count,0);
});

test('only nontrivial cross-region roles contribute, and budget fails closed',()=>{
    const x = summarizeBridgeRoles(['q','q','q','z'],[[0,1],[1,2]]);
    assert.equal(x.count,0);
    assert.equal(x.homes.get('z').up,null);
    assert.equal(summarizeBridgeRoles(['a','b'],[[0,1]],{budget:1}).status,'budget-exceeded');
});

test('reversing visible arcs swaps both role profiles without changing home priors',()=>{
    const g=['A','B','C','B','D','C'],e=[[0,1],[1,2],[1,4],[4,3],[3,5]];
    const a=summarizeBridgeRoles(g,e);
    const b=summarizeBridgeRoles(g,e.map(([x,y])=>[y,x]));
    for(const [key,x] of a.homes) {
        const y=b.homes.get(key);
        assert.equal(x.count,y.count);
        assert.deepEqual(x.up,y.down);
        assert.deepEqual(x.down,y.up);
    }
});

test('same-center pairs exclude artificial cross-lane combinations',()=>{
    const g=['A','H','B','C','H','D'];
    const e=[[0,1],[1,2],[3,4],[3,4],[4,5]];
    const opts={joint:true,shrink:0};
    const x=summarizeBridgeRoles(g,e,opts);
    const h=x.homes.get('H');
    assert.equal(h.pairs.get('A').get('B'),.5);
    assert.equal(h.pairs.get('A').get('D'),undefined);
    assert.equal(h.up.get('A')*h.down.get('D'),.25);
    const y=summarizeBridgeRoles(g,e.map(([a,b])=>[b,a]),opts);
    assert.equal(y.global.pairs.get('B').get('A'),.5);
    assert.equal(y.global.pairs.get('D').get('C'),.5);
    assert.equal(summarizeBridgeRoles(g,e,{shrink:0}).global.pairs,undefined);
});

test('joint support is per bridge, allows same-endpoint region mass, and fails closed on budget',()=>{
    const g=['A','A','H','A','B','C','H','D'];
    const e=[[0,2],[1,2],[2,3],[2,4],[5,6],[6,7]];
    const r=summarizeBridgeRoles(g,e,{joint:true,shrink:0});
    assert.equal(r.global.pairs.get('A').get('A'),.25);
    assert.equal(r.global.pairs.get('A').get('B'),.25);
    assert.equal(r.global.pairs.get('C').get('D'),.5);
    const limited=summarizeBridgeRoles(g,e,{joint:true,shrink:0,budget:r.visits-1});
    assert.equal(limited.status,'budget-exceeded');
    assert.equal(limited.homes.size,0);
});
