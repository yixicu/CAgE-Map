import assert from 'node:assert/strict';
import {test} from 'node:test';
import {compareLinearClaim} from '../Main program/Web/experiments/linear-witness.mjs';

const axes=['ct','x','y'],steps=['boost'];
// Passive boosts along x. Coordinates are in units with c=1, beta=0.6.
const beta=.6,gamma=1/Math.sqrt(1-beta*beta);
const galileo=[['ct','ct',1],['x','ct',-beta],['x','x',1],['y','y',1]];
const lorentz=[['ct','ct',gamma],['ct','x',-gamma*beta],['x','ct',-gamma*beta],
    ['x','x',gamma],['y','y',1]];
const view=(...rows)=>new Map(rows);
const transformations=[view(['boost',galileo]),view(['boost',lorentz])];
const probe=(values,tolerance=0)=>compareLinearClaim({axes,steps,views:transformations,
    claim:{output:'ct',inputs:new Map(Object.entries(values)),expected:0,tolerance}});

test('unchanged operation graph gives different longitudinal simultaneity verdicts',()=>{
    const {left,right,change}=probe({ct:0,x:5,y:0});
    assert.equal(left.status,'supported');
    assert.equal(right.status,'contradicted');
    assert.equal(right.value,-3.75);
    assert.deepEqual(right.terms,[['ct',1.25],['x',-.75]]);
    assert.deepEqual(left.steps,['boost']);
    assert.deepEqual(right.steps,left.steps);
    assert.equal(change,'verdict-changed');
});
test('transverse simultaneity is preserved; absent orientation is not zero',()=>{
    const transverse=probe({ct:0,x:0,y:5});
    assert.equal(transverse.right.value,0);
    assert.equal(transverse.change,'same-verdict');
    const unknown=probe({ct:0});
    assert.equal(unknown.left.status,'supported');
    assert.equal(unknown.right.status,'unknown');
    assert.deepEqual(unknown.right.missing,['x']);
    assert.equal(unknown.right.value,null);
    assert.equal(unknown.change,'incomplete');
});
test('sparse witnesses cancel unknown inputs and respect the order of composition',()=>{
    const a=[['x','x',1],['x','y',1],['y','y',1]];
    const b=[['x','x',1],['y','x',1],['y','y',1]];
    const c=[['x','x',1],['x','y',-1],['y','y',1]];
    const config={axes:['x','y'],steps:['first','second'],views:[view(['first',a],['second',b]),view(['first',b],['second',a])],
        claim:{output:'x',inputs:new Map([['x',2]]),expected:2}};
    const r=compareLinearClaim(config);
    assert.deepEqual(r.left.terms,[['x',1],['y',1]]);
    assert.deepEqual(r.right.terms,[['x',2],['y',1]]);
    config.views[1]=view(['first',a],['second',c]);
    const x=compareLinearClaim(config).right;
    assert.deepEqual(x.terms,[['x',1]]);
    assert.equal(x.status,'supported');
});
test('missing rules and exhausted work are incomplete, not negative evidence',()=>{
    const got=compareLinearClaim({axes,steps,views:[view(),transformations[1]],maxVisits:1,
        claim:{output:'ct',inputs:new Map(),expected:0}});
    assert.equal(got.left.status,'unmapped');
    assert.equal(got.right.status,'limited');
    assert.equal(got.change,'incomplete');
});
test('refuses invalid axis labels and nonfinite or duplicate coefficients',()=>{
    for(const bad of [
        [['ct','z',1]],[['ct','ct',Infinity]],[['ct','ct',1],['ct','ct',2]]
    ]) assert.throws(()=>compareLinearClaim({axes,steps,views:[view(['boost',bad]),transformations[1]],
        claim:{output:'ct',inputs:new Map(),expected:0}}));
    assert.throws(()=>probe({ct:Infinity}));
});

test('rule differences are explainable without observing a numeric outcome',()=>{
    const r=probe({ct:0});
    assert.deepEqual(r.ruleDelta,[{axis:'ct',left:1,right:1.25},
        {axis:'x',left:0,right:-.75}]);
    assert.equal(r.change,'incomplete');
    assert.deepEqual(probe({ct:0,x:0,y:5}).ruleDelta,r.ruleDelta);
    const missing=compareLinearClaim({axes,steps,views:[view(),transformations[1]],
        claim:{output:'ct',inputs:new Map(),expected:0}});
    assert.equal(missing.ruleDelta,null);
});
