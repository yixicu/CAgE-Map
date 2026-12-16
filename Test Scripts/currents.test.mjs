import assert from 'node:assert/strict';
import {test} from 'node:test';
import {flowFixture as fixture} from './layout-fixture.mjs';
import {flowDirections} from '../Main program/Web/client/relief.mjs';
globalThis.localStorage={getItem:()=>null};
globalThis.matchMedia=()=>({addEventListener(){}});
globalThis.document={documentElement:{dataset:{},style:{setProperty(){}},classList:{toggle(){}},toggleAttribute(){}}};
const {scene,place,fieldKey}=await import('../Main program/Web/client/layout.mjs');
const {deformation,fieldPressure}=await import('../Main program/Web/client/field-view.mjs');
const {config}=await import('../Main program/Web/client/preferences.mjs');
const {field}=await import('../Main program/Web/client/icons.mjs');
const {labelSpace}=await import('../Main program/Web/client/graph.mjs');

function block(index,x,y=0){
    return {index,nodes:Array.from({length:121},(_,i)=>({x:x+(i%11-5)*8,y:y+(Math.floor(i/11)-5)*4}))};
}
test('Field pressure catches a one-frame crossing, propagates to neighbours and leaves free motion exact',()=>{
    const a=block(0,0),b=block(1,110),c=block(2,210),d=block(3,-110);
    const solve=fieldPressure([a,b,c,d],a,1);
    assert.deepEqual([...solve(12,4)],[[a,{dx:12,dy:4}]]);
    for(const x of [37,140,520,1340]){
        const s=solve(x,0),dx=g=>s.get(g)?.dx||0;
        assert(dx(b)>0&&dx(a)<x&&!s.has(d));
        assert(110+dx(b)-dx(a)>85.9);
        assert(100+dx(c)-dx(b)>85.9);
        if(x>140)assert(dx(c)>0);
    }
    assert(solve(-320,0).get(d).dx<0);
    assert.deepEqual([...solve(0,0)],[[a,{dx:0,dy:0}]]);
});
test('Thin fields may slide past each other, ignoring a lone outlier. Overlap may decrease',()=>{
    const a=block(0,0),b=block(1,110,60);
    a.nodes.push({x:85,y:60});
    assert.equal(fieldPressure([a,b],a,1)(260,0).size,1);
    const c=block(1,70),solve=fieldPressure([a,c],a,1);
    assert.equal(solve(-8,0).size,1);
    assert(Math.abs(solve(50,0).get(a).dx-solve(50,0).get(c).dx)<.01);
});

test('The label grid preserves exact collision and priority decisions across cell boundaries',()=>{
    const reserve=labelSpace(),shown=[];
    for(let i=0;i<2300;i++){
        const x=i*197%4096-2048,y=i*113%1700-850,width=28+i*17%310;
        const clear=!shown.some(p=>Math.abs(x-p.x)<(width+p.width)/2+6&&Math.abs(y-p.y)<39);
        assert.equal(reserve(x,y,width,false),clear);
        if(clear||i%101===0){
            shown.push({x,y,width});
            reserve(x,y,width,true);
        }
    }
    assert.equal(reserve(Infinity,0,100,false),false);
});
const settings={mode:'network',surface:'plane',depth:0,hidden:[],omit:[],focus:'',allNodes:true};

function draw(data,tab={},options={},pins={}){
    const names=new Map(data.nodes.map(n=>[n.id,n]));
    const opts={...settings,...options};
    const m=scene(data,opts,names,field);
    place(data,m,opts,names,field,tab,opts.mode+data.round,pins,1200,820);
    return m;
}
function centers(m,axis='u'){
    return Object.fromEntries([...Map.groupBy(m.nodes,field)].map(([f,a])=>[f,a.reduce((s,n)=>s+n[axis],0)/a.length]));
}
function aggregate(data){
    const groups=data.nodes.map(n=>({id:'g'+n.id,members:[n.id]}));
    const flows=data.edges.map(e=>({from:'g'+e.subject,to:'g'+e.object,contacts:[{subject:e.subject,object:e.object,evidence:[e.id],types:[e.predicate]}]}));
    return {...data,groups,flows,round:1,destinationRound:1};
}
const positions=m=>Object.fromEntries(m.nodes.map(n=>[n.id,[n.u,n.v]]));
test('Prerequisite votes count distinct contacts and survive a member removal only with independent support',()=>{
    const orders=[1,1,-1,-1,1,1];
    const edges=orders.map((order,id)=>({id,order,verdict:id===4?'unknown':'met',inherited:id===5}));
    const flow=(...pairs)=>({from:'p',to:'q',contacts:pairs.map(([subject,object,...evidence])=>({subject,object,evidence}))});
    const flows=[
        flow(['a','x',0,1],['b','y',0],['c','z',0,2],['d','w',4,5]),
        flow(['a','x',2],['b','x',3]),
        flow(['a','x',0],['x','y',1],['b','z',2]),
        flow(['a','x',2],['b','y',3]),
        flow(['a','x',0],['b','y',2]),
        {...flow(['a','x',0],['b','y',1]),to:'p'}
    ];
    const untouched=structuredClone(flows);
    assert.deepEqual(flowDirections(flows,edges),{net:[2,-2,1,-2,0,2],margins:{0:1,1:0,2:-1,3:1}});
    assert.deepEqual(flows,untouched);
});
test('A field offset moves its members once, relative to pins, and survives view rebuilds',()=>{
    const data=fixture(65),tab={},pins={B3:[.4,.6]};
    data.nodes.find(n=>n.id==='D7').facets.field.push('B');
    const base=positions(draw(data,tab,{},pins));
    pins[fieldKey('B')]=[.21,-.1];
    for(const cache of [tab,tab,{}]){
        const now=positions(draw(data,cache,{},pins));
        for(const [id,[x,y]] of Object.entries(base)){
            assert.deepEqual(now[id],id.startsWith('B')?[x+.21,y-.1]:[x,y]);
        }
    }
    delete pins[fieldKey('B')];
    assert.deepEqual(positions(draw(data,tab,{},pins)),base);
});
test('The preview preserves area and translates the center exactly, including at rest',()=>{
    const g={x:121,y:-60,r:14};
    for(const [x,y] of [[0,0],[1,0],[-37,18],[14,-45]]){
        const {a,b,c,tx,ty}=deformation(g,12,-8,x,y,.16);
        assert(Math.abs(a*c-b*b-1)<1e-10);
        assert(Math.abs(a*g.x+b*g.y+tx-g.x-12)<1e-10);
        assert(Math.abs(b*g.x+c*g.y+ty-g.y+8)<1e-10);
    }
});
test('Reversing the evidence reverses the field trend along either reading direction',()=>{
    const data=fixture(),old=config.axis;
    const reversed={...data,edges:data.edges.map(e=>({...e,order:-e.order}))};
    try {
        for(const axis of ['horizontal','vertical']){
            config.axis=axis;
            for(const graph of [data,reversed]){
                const m=draw(graph),c=centers(m,axis==='horizontal'?'u':'v');
                const sign=graph===data?1:-1;
                assert((c.B-c.A)*sign>0&&(c.C-c.B)*sign>0&&(c.D-c.B)*sign>0);
                assert.equal(m.current.channels.length,3);
                assert.equal(m.edges.length,data.edges.length);
                const pair=m.current.channels.find(e=>e.from==='A'||e.to==='A');
                assert.deepEqual(pair,{from:sign===1?'A':'B',to:sign===1?'B':'A',count:6});
            }
        }
    }finally{config.axis=old;}
});
test('Only confirmed distinct pairs affect the field layout. Pins, filters and other layouts stay independent',()=>{
    const data=fixture(60),tab={};
    const original=structuredClone(data);
    const m=draw(data,tab);
    assert.deepEqual(data,original);
    const same={...data,nodes:data.nodes.toReversed(),edges:[
        ...data.edges.toReversed(),
        {...data.edges.at(-1),id:'duplicate'},
        {...data.edges.at(-1),id:'pending',object:'D2',inherited:true},
        {...data.edges.at(-1),id:'unknown',subject:'C3',verdict:'unknown'}]};
    assert.deepEqual(positions(draw(same)),positions(m));
    assert.deepEqual(positions(draw(data,tab,{focus:'D5'})),positions(m));
    assert.deepEqual(positions(draw(data,tab,{}, {D5:[.4,.8]})).D5,[.4,.8]);
    assert(!draw(data,tab,{hidden:['Requires']}).current);
    assert(!draw(data,tab,{mode:'field'}).current);
    assert(!draw(data,tab,{mode:'layers'}).current);
});
test('A small field map reserves the caption margin after repulsion',()=>{
    const m=draw(fixture(10));
    assert(m.current);
    for(const n of m.nodes)assert(n.u>.045&&n.u<.955&&n.v>.05&&n.v<.95);
});
test('A single upstream hub, neutral links or a fragile net majority cannot create a trend band',()=>{
    const data=fixture(),internal=data.edges.filter(e=>e.subject[0]===e.object[0]);
    const edge=(subject,object)=>({id:subject+object,subject,object,predicate:'Defines',order:1,verdict:'met'});
    const fan=['B1','B2','B3','C1'].map(id=>edge('A0',id));
    assert(!draw({...data,edges:internal.concat(fan)}).current);
    assert(!draw({...data,edges:data.edges.map(e=>({...e,order:0}))}).current);
    const weak=internal.concat(fan,edge('A1','B4'),edge('B0','A2'),edge('C3','D4'));
    assert.equal(draw({...data,edges:weak}).current.channels.length,0);
    const balanced=internal.concat(fan,fan.map(e=>({...e,id:e.id+'reverse',order:-1})));
    assert(!draw({...data,edges:balanced}).current);
});
test('Macro placement reads the original evidence without changing aggregate arrows or depending on navigation history',()=>{
    const data=fixture(60),higher=aggregate(data),tab={};
    const original=structuredClone(higher);
    const base=draw(data,tab);
    const macro=draw(higher,tab);
    const withSummary={...higher,directions:flowDirections(higher.flows,higher.edges)};
    assert.deepEqual(positions(draw(withSummary)),positions(macro));
    assert.deepEqual(positions(draw(higher)),positions(macro));
    assert.deepEqual(higher,original);
    assert.deepEqual(macro.current.channels,base.current.channels);
    for(const [i,e] of macro.edges.entries()){
        assert.equal(e.order,data.edges[i].order);
        assert.equal(e.subject,higher.flows[i].from);
        assert.equal(e.object,higher.flows[i].to);
    }
    for(const key of ['u','v']){
        const a=centers(base,key),b=centers(macro,key);
        for(const f in a)assert(Math.abs(a[f]-b[f])<.1);
    }
});
