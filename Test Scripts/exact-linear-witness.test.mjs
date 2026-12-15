import assert from 'node:assert/strict';
import {test} from 'node:test';
import {comparePartialLinearClaim} from '../Main program/Web/experiments/linear-witness.mjs';

const row=terms=>({terms,source:'synthetic',revision:'1'});
const matrix=rows=>new Map(rows.map(([axis,terms])=>[axis,row(terms)]));
const chain=(first,last)=>new Map([['first',matrix(first)],['last',matrix(last)]]);
const options=(left,right,inputs=new Map([['x',1]]))=>({
    axes:['x','a','b','c','o'],steps:['first','last'],views:[left,right],
    claim:{output:'o',expected:1,inputs},
    approvedRevisions:new Map([['synthetic','1']])
});
const dyadic=(mantissa,exponent=0)=>({mantissa,exponent});
const exact=config=>comparePartialLinearClaim({...config,arithmetic:'exact-dyadic'});

test('row serialization order cannot create a verdict or erase a dependency in exact mode',()=>{
    const start=['a','b','c'].map(axis=>[axis,[['x',1]]]);
    const N=2**53;
    const l=chain(start,[['o',[['a',N],['b',1],['c',-N]]]]);
    const r=chain(start,[['o',[['a',N],['c',-N],['b',1]]]]);
    assert.equal(comparePartialLinearClaim(options(l,r)).change,'verdict-changed');
    const got=exact(options(l,r));
    assert.equal(got.left.status,'supported');
    assert.equal(got.right.status,'supported');
    assert.deepEqual(got.left.value,dyadic('1'));
    assert.deepEqual(got.ruleDelta,[]);
    const unknown=exact(options(l,r,new Map()));
    assert.equal(unknown.left.status,'unknown');
    assert.equal(unknown.right.status,'unknown');
    assert.deepEqual(unknown.left.terms,[['x',dyadic('1')]]);
    assert.deepEqual(unknown.ruleDelta,[]);
});

test('exact coefficient multiplication keeps a dependency below double underflow',()=>{
    const small=chain([['a',[['x',Number.MIN_VALUE]]]],[['o',[['a',Number.MIN_VALUE]]]]);
    const zero=chain([],[['o',[]]]);
    const got=exact(options(small,zero,new Map()));
    assert.equal(got.left.status,'unknown');
    assert.deepEqual(got.ruleDelta,[{axis:'x',left:dyadic('1',-2148),right:dyadic('0')}]);
    const noInput=exact({...options(small,zero),claim:{output:'o',expected:0,inputs:new Map([['x',1]])}});
    assert.equal(noInput.left.status,'contradicted');
    assert.equal(noInput.right.status,'supported');
});

test('oversized exact accumulation returns limited without numeric delta',()=>{
    const tough=chain([['a',[['x',1]]],['b',[['x',2**-80]]]],[['o',[['a',1],['b',1]]]]);
    const one=chain([['a',[['x',1]]]],[['o',[['a',1]]]]);
    const got=exact({...options(tough,one),maxExactBits:64});
    assert.equal(got.left.status,'limited');
    assert.equal(got.left.limit,'exact-bit-budget');
    assert.equal(got.left.value,null);
    assert.equal(got.right.status,'supported');
    assert.equal(got.ruleDelta,null);
});

test('randomized dyadic witnesses match an independent integer sum and tolerance oracle',()=>{
    let seed=23;
    function sample(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>16)%1025-512;}
    const normalized=(m,e)=>{
        if (m===0n) return dyadic('0');
        while (m%2n===0n){m/=2n;e++;}
        return dyadic(String(m),e);
    };
    for(let i=0;i<64;i++){
        const a=sample(),b=sample(),c=sample(),d=sample(),x=sample(),y=sample();
        const first=[['a',[['x',a/32],['y',b/32]]],['b',[['x',c/32],['y',d/32]]]];
        const last=[['o',[['a',x/128],['b',y/128]]]];
        const view=chain(first,last);
        const result=exact({...options(view,view),axes:['x','y','a','b','o'],
            claim:{output:'o',inputs:new Map([['x',1],['y',-1]]),expected:0,tolerance:1/2}}).left;
        const v=(BigInt(a)-BigInt(b))*BigInt(x)+(BigInt(c)-BigInt(d))*BigInt(y);
        assert.deepEqual(result.value,normalized(v,-12));
        assert.equal(result.status,v<=2048n&&v>=-2048n?'supported':'contradicted');
    }
});
