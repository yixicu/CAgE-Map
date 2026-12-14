import assert from 'node:assert/strict';
import {test} from 'node:test';
import {lumpability} from '../Main program/Web/experiments/lumpability.mjs';

const path=[[1,2],[2,3],[3,4]].flatMap(([i,j])=>[
    {from:String(i),to:String(j),rate:1},{from:String(j),to:String(i),rate:1}
]);
const labels=(...entries)=>new Map(entries.map(([state,block])=>[String(state),block]));

test('reflection orbits of the unit-rate four-vertex path have an exact quotient',()=>{
    const partition=labels([1,'outer'],[2,'inner'],[3,'inner'],[4,'outer']);
    assert.deepEqual(lumpability(partition,path),{
        status:'exact',maxSpread:0,witness:null,
        quotient:[{from:'inner',to:'outer',rate:1},{from:'outer',to:'inner',rate:1}]
    });
});
test('same quotient support cannot certify a partition that hides unequal rates',()=>{
    const partition=labels([1,'left'],[2,'left'],[3,'right'],[4,'right']);
    const got=lumpability(partition,path);
    assert.equal(got.status,'violated');
    assert.equal(got.quotient,null);
    assert.equal(got.maxSpread,1);
    assert.deepEqual(got.witness,{from:'left',to:'right',low:{state:'1',rate:0},high:{state:'2',rate:1}});
});
test('summed rates use direction, parallel transitions and explicit isolated states',()=>{
    const p=new Map([['a','A'],['b','A'],['c','B'],['d','Z']]);
    const rates=[{from:'a',to:'c',rate:1},{from:'a',to:'c',rate:2},{from:'b',to:'c',rate:3},
        {from:'a',to:'b',rate:99},{from:'c',to:'a',rate:4}];
    const r=lumpability(p,rates);
    assert.equal(r.status,'exact');
    assert.deepEqual(r.quotient,[{from:'A',to:'B',rate:3},{from:'B',to:'A',rate:4}]);
    rates.push({from:'c',to:'d',rate:1});
    assert.equal(lumpability(p,rates).status,'exact');
    p.set('d','B');
    assert.equal(lumpability(p,rates).status,'violated');
});
test('a near-equal rate is not reported as exact; invalid rates do not become evidence',()=>{
    const p=new Map([['a','A'],['b','A'],['c','B']]);
    const rates=[{from:'a',to:'c',rate:1},{from:'b',to:'c',rate:1.001}];
    assert.equal(lumpability(p,rates,{tolerance:.01}).status,'within-tolerance');
    assert.equal(lumpability(p,rates,{tolerance:.01}).quotient,null);
    for(const rate of [-1,NaN,Infinity]) assert.throws(()=>lumpability(p,[{from:'a',to:'c',rate}]));
    assert.throws(()=>lumpability(p,[{from:'missing',to:'a',rate:1}]));
    assert.throws(()=>lumpability(p,rates,{tolerance:-1}));
});

test('sparse maximum spread agrees with an independent dense oracle on small directed graphs',()=>{
    let current=191;
    function random(n) {current=(Math.imul(current,1664525)+1013904223)>>>0;return (current>>>11)%n;}
    for(let run=0;run<64;run++){
        const n=3+random(6),g=2+random(3);
        const blocks=Array.from({length:n},()=>random(g));
        const weights=Array.from({length:n},()=>Array(n).fill(0));
        const links=[];
        for(let j=0;j<2*n;j++){
            const a=random(n),b=random(n),rate=random(5);
            if(a===b)continue;
            weights[a][b]+=rate;
            links.push({from:String(a),to:String(b),rate});
        }
        let worst=0;
        const total=(node,target)=>weights[node].reduce((v,r,i)=>v+(blocks[i]===target?r:0),0);
        for(let a=0;a<n;a++)for(let b=a+1;b<n;b++)if(blocks[a]===blocks[b]){
            for(let t=0;t<g;t++)if(t!==blocks[a])worst=Math.max(worst,Math.abs(total(a,t)-total(b,t)));
        }
        const partition=new Map(blocks.map((x,i)=>[String(i),String(x)]));
        const result=lumpability(partition,links);
        assert.equal(result.maxSpread,worst);
        assert.deepEqual(lumpability(new Map([...partition].reverse()),links.slice().reverse()),result);
    }
});
