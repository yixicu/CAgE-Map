import assert from 'node:assert/strict';
import {test} from 'node:test';
import {compareFramedLinearClaim} from '../Main program/Web/experiments/linear-witness.mjs';

const C='cartesian:c=1', L='light-cone:c=1';
const row=terms=>({terms,source:'fixture',revision:'r1'});
const op=(from,to,rows)=>({from,to,rows:new Map(rows.map(([axis,terms])=>[axis,row(terms)])),
    source:'fixture',revision:'r1'});
const I=op(C,C,[['t',[['t',1]]],['x',[['x',1]]]]);
const S=op(C,L,[['u',[['t',1],['x',1]]],['v',[['t',1],['x',-1]]]]);
const Sinv=op(L,C,[['t',[['u',.5],['v',.5]]],['x',[['u',.5],['v',-.5]]]]);
const B=op(C,C,[['t',[['t',1.25],['x',-.75]]],['x',[['t',-.75],['x',1.25]]]]);
const D=op(L,L,[['u',[['u',.5]]],['v',[['v',2]]]]);
const G=op(C,C,[['t',[['t',1]]],['x',[['t',-.6],['x',1]]]]);
const steps=['encode','boost','decode'];
const chain=(a,b,c)=>new Map(steps.map((name,i)=>[name,[a,b,c][i]]));
const run=(right,left=chain(I,B,I),extra={})=>compareFramedLinearClaim({
    axes:['t','x','u','v'],steps,views:[left,right],from:C,to:C,
    frames:new Map([[C,['t','x']],[L,['u','v']]]),
    approvedRevisions:new Map([['fixture','r1']]),
    claim:{output:'t',inputs:new Map([['t',0],['x',4]]),expected:-3},...extra
});

test('Cartesian boost and inverse-bridged light-cone boost give the same observable',()=>{
    const r=run(chain(S,D,Sinv));
    assert.equal(r.left.value,-3);
    assert.equal(r.right.value,-3);
    assert.deepEqual(r.ruleDelta,[]);
    assert.deepEqual(r.right.alignment.map(x=>[x.from,x.to]),[[C,L],[L,L],[L,C]]);
});

test('missing or stale bridges cannot manufacture a rule difference',()=>{
    const r=run(chain(I,D,Sinv));
    assert.equal(r.left.value,-3);
    assert.equal(r.right.status,'unmapped');
    assert.equal(r.right.blocker.reason,'frame-mismatch');
    assert.equal(r.ruleDelta,null);
    const stale=run(chain(S,D,{...Sinv,revision:'old'}));
    assert.equal(stale.right.blocker.reason,'alignment-source-not-approved');
    const missing=run(new Map([['encode',S],['boost',D]]));
    assert.equal(missing.right.blocker.reason,'operator-absent');
    const wrongEnd=run(chain(S,D,op(L,L,[['u',[['u',1]]]])));
    assert.equal(wrongEnd.right.blocker.reason,'output-frame-mismatch');
});

test('actual Galilean contrast survives both representations',()=>{
    for (const right of [chain(I,B,I),chain(S,D,Sinv)]) {
        const r=run(right,chain(I,G,I));
        assert.equal(r.change,'verdict-changed');
        assert.deepEqual(r.ruleDelta,[{axis:'t',left:1,right:1.25},{axis:'x',left:0,right:-.75}]);
    }
});

test('correctly typed bridge rejects terms outside its declared input frame',()=>{
    const wrong=op(L,L,[['u',[['t',.5]]],['v',[['v',2]]]]);
    assert.throws(()=>run(chain(S,wrong,Sinv)),/partial coefficient/);
    assert.throws(()=>run(chain(S,D,Sinv),undefined,{
        claim:{output:'u',inputs:new Map(),expected:0}
    }),/claim frame/);
});

test('unit conversion is explicit even when both frames reuse the same axis labels',()=>{
    const M='SI:m', CM='SI:cm';
    const toCm=op(M,CM,[['x',[['x',100]]]]);
    const toM=op(CM,M,[['x',[['x',.01]]]]);
    const id=op(M,M,[['x',[['x',1]]]]);
    const twiceM=op(M,M,[['x',[['x',2]]]]);
    const twiceCm=op(CM,CM,[['x',[['x',2]]]]);
    const left=chain(id,twiceM,id);
    const opts={from:M,to:M,frames:new Map([[M,['x']],[CM,['x']]]),
        claim:{output:'x',inputs:new Map([['x',3]]),expected:6}};
    const result=run(chain(toCm,twiceCm,toM),left,opts);
    assert.equal(result.right.value,6);
    assert.deepEqual(result.ruleDelta,[]);
    assert.equal(run(chain(id,twiceCm,toM),left,opts).right.blocker.reason,'frame-mismatch');
});
