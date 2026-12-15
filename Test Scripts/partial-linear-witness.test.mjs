import assert from 'node:assert/strict';
import {test} from 'node:test';
import {comparePartialLinearClaim, compareLinearClaim} from '../Main program/Web/experiments/linear-witness.mjs';

const row=(terms,source='mechanics',revision='r1')=>({terms,source,revision});
const view=(rows)=>new Map([['boost',new Map(rows)]]);
const identity=view([['ct',row([['ct',1]])]]);
const onlySpace=view([['x',row([['x',1]])]]);
const config=(right,extra={})=>({axes:['ct','x'],steps:['boost'],views:[identity,right],
    approvedRevisions:new Map([['mechanics','r1']]),
    claim:{output:'ct',inputs:new Map([['ct',1]]),expected:0},...extra});

test('an omitted desired row is unmapped, not a declaration of zero',()=>{
    const legacy=compareLinearClaim(config(new Map(),{views:[
        new Map([['boost',[['ct','ct',1]]]]),new Map([['boost',[['x','x',1]]]])
    ]}));
    assert.equal(legacy.right.status,'supported');
    const r=comparePartialLinearClaim(config(onlySpace));
    assert.equal(r.left.status,'contradicted'); // Irrelevant x row may be absent.
    assert.equal(r.right.status,'unmapped');
    assert.deepEqual(r.right.blocker,{step:'boost',index:0,axis:'ct',reason:'row-absent'});
    assert.equal(r.ruleDelta,null);
    assert.equal(r.change,'incomplete');
});

test('explicit zero has a revisioned witness; stale or unreviewed zero does not',()=>{
    const r=comparePartialLinearClaim(config(view([['ct',row([])]])));
    assert.equal(r.right.status,'supported');
    assert.deepEqual(r.right.terms,[]);
    assert.deepEqual(r.right.evidence,[{step:'boost',axis:'ct',source:'mechanics',revision:'r1'}]);
    assert.deepEqual(r.ruleDelta,[{axis:'ct',left:1,right:0}]);
    for (const candidate of [row([],'mechanics','old'),row([],'unreviewed')]) {
        const observed=comparePartialLinearClaim(config(view([['ct',candidate]])));
        assert.equal(observed.right.blocker.reason,'source-not-approved');
        assert.equal(observed.ruleDelta,null);
    }
});

test('only demanded rows along the ordered chain are checked',()=>{
    const spatialInput=view([['ct',row([['x',2]])]]);
    const result=comparePartialLinearClaim(config(view([['ct',row([['x',2]])]]),{
        steps:['first','boost'],views:[
            new Map([['first',new Map([['ct',row([['ct',1]])]])],...identity]),
            new Map([['first',new Map([['ct',row([['ct',1]])]])],...spatialInput])
        ]
    }));
    assert.deepEqual(result.right.blocker,{step:'first',index:0,axis:'x',reason:'row-absent'});
    assert.equal(result.left.status,'contradicted');
});

test('approved nonzero rule with missing input is unknown rather than unmapped',()=>{
    const result=comparePartialLinearClaim(config(view([['ct',row([['x',2]])]])));
    assert.equal(result.right.status,'unknown');
    assert.deepEqual(result.right.missing,['x']);
    assert.deepEqual(result.ruleDelta,[{axis:'ct',left:1,right:0},{axis:'x',left:0,right:2}]);
});

test('empty and repeated operations obey independent limits and deduplicate evidence',()=>{
    assert.throws(()=>comparePartialLinearClaim(config(identity,{steps:Array(257).fill('boost')})),/shape/);
    const repeated=comparePartialLinearClaim(config(identity,{steps:Array(10).fill('boost')}));
    assert.equal(repeated.left.evidence.length,1);
    const zero=view([['ct',row([])]]);
    assert.equal(comparePartialLinearClaim(config(zero,{steps:['boost','boost'],maxVisits:1})).right.status,'supported');
    const limited=comparePartialLinearClaim(config(identity,{steps:['boost','boost'],maxVisits:1}));
    assert.equal(limited.right.status,'limited');
    assert.equal(limited.ruleDelta,null);
    assert.equal(limited.right.visits,1);
});


test('unrelated rows do not consume the same coefficient budget as full compilation',()=>{
    const axes=Array.from({length:128},(_,i)=>'a'+i);
    const full=new Map([['step',axes.map(axis=>[axis,axis,1])]]);
    const partial=new Map([['step',new Map(axes.map(axis=>[axis,row([[axis,1]])]))]]);
    const options={axes,steps:['step'],maxVisits:4,
        approvedRevisions:new Map([['mechanics','r1']]),
        claim:{output:'a0',inputs:new Map([['a0',1]]),expected:1}};
    assert.equal(compareLinearClaim({...options,views:[full,full]}).left.status,'limited');
    const checked=comparePartialLinearClaim({...options,views:[partial,partial]}).left;
    assert.equal(checked.status,'supported');
    assert.equal(checked.visits,3);
    assert.equal(checked.evidence.length,1);
});
