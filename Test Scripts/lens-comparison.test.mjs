import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validate} from '../Main program/Web/catalog.mjs';
import {compareHypotheses} from '../Main program/Web/lens-comparison.mjs';

const hint=(target,method='interfaces',evidence='e1')=>({
    source:{id:'lens-local-source',members:['s']},target:{id:'lens-local-'+target,members:[target]},
    method,score:.4,examples:[{evidence:[evidence]}]
});
const left={items:[hint('a'),hint('b')],evidence:[{id:'e1'}],truncated:true};
const right={items:[hint('b','interfaces','e2'),hint('a','analogy','e2')],evidence:[{id:'e2'}],limited:true};

test('compare accepts two explicit supported views, including the same view as a control',()=>{
    validate('compareHypotheses',{id:'s',leftLens:'roles',rightLens:'foundations',limit:40});
    validate('compareHypotheses',{id:'s',leftLens:'whole',rightLens:'whole'});
    for(const args of [{rightLens:'made-up'},{limit:41},{round:1}])
        assert.throws(()=>validate('compareHypotheses',{id:'s',leftLens:'whole',rightLens:'roles',...args}));
});
test('compare keeps ordered endpoints, method, per-side ranks and original evidence',()=>{
    const result=compareHypotheses(left,right);
    assert.deepEqual(result.matches,[
        {source:['s'],target:['a'],method:'interfaces',leftRanks:[1],rightRanks:[]},
        {source:['s'],target:['b'],method:'interfaces',leftRanks:[2],rightRanks:[1]},
        {source:['s'],target:['a'],method:'analogy',leftRanks:[],rightRanks:[2]}
    ]);
    assert.equal(result.left,left);
    assert.equal(result.right,right);
    assert.equal(result.comparison,'returned-ranks-only');
});
test('view-local group identifiers and member order do not control matching',()=>{
    const item=hint('x');
    const a={...item,target:{id:'role/1',members:['y','x']}};
    const b={...item,target:{id:'other/2',members:['x','y']}};
    const reversed={...a,source:b.target,target:b.source};
    const {matches}=compareHypotheses({items:[a,reversed]},{items:[b]});
    assert.deepEqual(matches.map(x=>[x.leftRanks,x.rightRanks]),[[[1],[1]],[[2],[]]]);
});

test('math/physics sample exhibits a view difference with verified evidence IDs',async()=>{
    const {registerHooks}=await import('node:module');
    const {example}=await import('../Main program/Web/sample.mjs');
    const path=new URL('../Main program/Knowledge/packages/trilium-core/src/services/knowledge/',import.meta.url);
    // The TypeScript analysis modules use compiled .js import names. Run the
    // same sources directly for this dependency-free Node 24 test.
    const hook=registerHooks({resolve(specifier,ctx,next){
        const local=ctx.parentURL?.startsWith(path.href)&&/^\.\/[a-z_]+\.js$/.test(specifier);
        return next(local?specifier.replace(/\.js$/,'.ts'):specifier,ctx);
    }});
    let observeContacts;
    try {({observeContacts}=await import(new URL('organization.ts',path)));}
    finally {hook.deregister();}
    const {assertions}=example();
    const args={id:'fourier',round:0,destinationRound:0,includeWeak:true,limit:4};
    const report=lens=>observeContacts(assertions,lens).hypotheses(args,assertions);
    const result=compareHypotheses(report('whole'),report('foundations'));
    assert.deepEqual(result.left.items.map(x=>x.target.members),[['conv'],['filter']]);
    assert.deepEqual(result.right.items.map(x=>x.target.members),[['conv'],['filter'],['series']]);
    const extra=result.matches.find(x=>x.target.includes('series'));
    assert.deepEqual([extra.leftRanks,extra.rightRanks],[[],[3]]);
    const known=new Set(assertions.map(x=>x.id));
    const witnesses=result.right.items[2].examples.flatMap(x=>x.evidence);
    assert.ok(witnesses.length && witnesses.every(x=>known.has(x)));
    assert.deepEqual(compareHypotheses(result.left,result.left).matches.map(x=>x.leftRanks),
        compareHypotheses(result.left,result.left).matches.map(x=>x.rightRanks));
});
