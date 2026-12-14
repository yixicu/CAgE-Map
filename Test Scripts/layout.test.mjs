import assert from 'node:assert/strict';
import {test} from 'node:test';
import {example} from '../Main program/Web/sample.mjs';
globalThis.localStorage={getItem:()=>null};
globalThis.matchMedia=()=>({addEventListener(){}});
globalThis.document={documentElement:{dataset:{},style:{setProperty(){}},classList:{toggle(){}},toggleAttribute(){}}};
const {scene,place}=await import('../Main program/Web/client/layout.mjs');
const {config}=await import('../Main program/Web/client/preferences.mjs');

import {fixture} from './layout-fixture.mjs';
function project(graph,mode='network',tab={},pins={},selected='',sameTint=false,w=1100,h=760){
    const data={round:0,destinationRound:0,...graph};
    const settings={mode,hidden:[],omit:[],focus:selected,depth:0};
    const tint=n=>sameTint?'violet':n.facets.field[0];
    const model=scene(data,settings,null,tint);
    place(data,model,settings,null,tint,tab,mode,pins,w,h);
    for(const n of model.nodes) {
        n.x=(n.u-.5)*w;n.y=(n.v-.5)*h;
        n.d=Math.hypot((n.u-.5)*2,(n.v-.5)*2);
        assert(Number.isFinite(n.d));
    }
    return model;
}
function measure({nodes,edges}){
    const mean=a=>a.reduce((s,n)=>s+n.d,0)/(a.length||1);
    const side=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
    let crosses=0,gap=Infinity,other=0,overlap=0;
    for(const n of nodes){
        let near=null,d=Infinity;
        for(const a of nodes){
            if(a===n)continue;
            const delta=Math.hypot(n.x-a.x,n.y-a.y);
            if(delta<28)overlap++;
            if(delta<d){d=delta;near=a;}
        }
        if(near?.color!==n.color)other++;
        gap=Math.min(gap,d);
    }
    for(let i=0;i<edges.length;i++){
        const {a,b}=edges[i];
        for(let j=0;j<i;j++){
            const {a:c,b:d}=edges[j];
            if(side(a,b,c)*side(a,b,d)<0&&side(c,d,a)*side(c,d,b)<0)crosses++;
        }
    }
    return {size:nodes.length,core:+mean(nodes.filter(n=>n.neighbours.size>=3)).toFixed(2),
        leaves:+mean(nodes.filter(n=>n.neighbours.size===1)).toFixed(2),
        inward:edges.filter(e=>e.order&&(e.a.d-e.b.d)*e.order>.01).length,
        overlap:overlap/2,nearestOther:other,crosses,minGap:+gap.toFixed(1)};
}
const demo=example();
const sample={nodes:demo.nodes,edges:demo.assertions.map(e=>({...e,order:e.predicate==='导出'?1:-1,verdict:e.conditions.length?'unknown':'met'}))};
const mixed=fixture(101,4);
for(let i=8;i<90;i+=5)mixed.edges.push({id:'b'+i,subject:''+i,object:''+(i+7),order:0,predicate:'Analogy',verdict:'met'});
const cases={sample,tree:fixture(85,4),mixed,star:fixture(160,159),chain:fixture(100,1,1)};
test('Compare branch spacing, straight edge intersections and closest fields',()=>{
    const metrics={};
    for(const [name,data] of Object.entries(cases)) metrics[name]=measure(project(data));
    console.table(metrics);
    const {tree,mixed,star,chain}=metrics;
    assert.equal(tree.crosses,0);
    assert(mixed.crosses<130);
    for(const row of [tree,mixed,star]){
        assert.equal(row.inward,0);
        assert(row.leaves>row.core+.15);
        assert(row.nearestOther<=row.size*.1);
    }
    for(const row of Object.values(metrics))assert.equal(row.overlap,0);
    assert(star.minGap>36);
    assert.equal(chain.inward+chain.crosses,0);
});
test('Camera changes preserve positions',()=>{
    const tab={},coords=m=>Object.fromEntries(m.nodes.map(n=>[n.id,[n.u,n.v]]));
    const before=coords(project(sample,'network',tab));
    assert.deepEqual(coords(project(sample,'network',tab,{},'convolution')),before);
    assert.deepEqual(coords(project(sample,'network',tab,{fourier:[.18,.88]})).fourier,[.18,.88]);
});
test('Precedence follows the predicate, tolerates cycles and ignores unconfirmed links',()=>{
    const {nodes}=fixture(5);
    const edge=(a,b,order,meta={})=>({id:a+'-'+b,subject:String(a),object:String(b),predicate:order===1?'Defines':'Uses',order,verdict:'met',...meta});
    const edges=[edge(0,1,1),edge(1,2,1),edge(2,1,1),edge(3,2,-1),edge(3,4,0),edge(0,4,1,{inherited:true}),edge(2,4,1,{verdict:'unknown'}),edge(0,0,1)];
    const m=project({nodes,edges},'layers');
    const u=id=>m.nodes.find(n=>n.id===String(id)).u;
    assert(u(0)<u(1)&&u(1)===u(2)&&u(2)<u(3));
    assert.equal(u(0),u(4));
});
test('Singletons stay centered, and an added hub clears existing anchors',()=>{
    const tab={};
    const one=project({...fixture(1),local:true},'network',tab);
    assert.equal(one.nodes[0].d,0);
    const fresh={...fixture(6,5),local:true};
    fresh.edges[0].object='0';
    fresh.edges.forEach(e=>e.subject='1');
    const next=project(fresh,'network',tab);
    assert.equal(next.nodes.find(n=>n.id==='0').d,0);
    assert.equal(measure(next).overlap,0);
});
test('Stable coordinates across input order, independent of colour reuse',()=>{
    const source=fixture(50),rev={nodes:source.nodes.toReversed(),edges:source.edges.toReversed()};
    const coords=(data,same=false)=>Object.fromEntries(project(data,'network',{}, {}, '',same).nodes.map(n=>[n.id,[n.u,n.v]]));
    assert.deepEqual(coords(source),coords(rev));
    assert.deepEqual(coords(source),coords(source,true));
});
test('Growth and new links update the automatic frame without losing pins',()=>{
    const tab={},coords=m=>Object.fromEntries(m.nodes.map(n=>[n.id,[n.u,n.v]]));
    const {nodes,edges}=cases.tree;
    const pins={'7':[.18,.16]};
    for(const size of [1,2,6,20,65,85]){
        const data={nodes:nodes.slice(0,size),edges:edges.slice(0,size-1)};
        assert.deepEqual(coords(project(data,'network',tab,pins)),coords(project(data,'network',{},pins)));
    }
    const changed={nodes,edges:edges.toSpliced(42,1)};
    assert.deepEqual(coords(project(changed,'network',tab,pins)),coords(project(changed,'network',{},pins)));
    assert.deepEqual(coords(project(changed,'network',tab,pins))['7'],pins['7']);
});
test('Cross-field chains fold in path order, including paths of neutral contacts',()=>{
    const data=fixture(100,1,2);
    for(const order of [1,0,-1]){
        const m=project({...data,edges:data.edges.map(e=>({...e,order}))});
        const stats=measure(m);
        assert.equal(stats.crosses,0);
        assert(stats.minGap>50);
        const byId=id=>m.nodes.find(n=>n.id===id);
        if(order>0)assert(byId('0').x<byId('1').x&&byId('0').y<byId('99').y);
        if(order<0)assert(byId('99').x<byId('98').x&&byId('99').y<byId('0').y);
    }
});
test('Approximate clearance of dense branches with quadratic bends',()=>{
    function blocked({nodes,edges}){
        let total=0;
        for(const {a,b,bend} of edges){
            const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||1;
            for(const n of nodes){
                if(n===a||n===b)continue;
                const t=((n.x-a.x)*dx+(n.y-a.y)*dy)/(d*d);
                if(t<=0||t>=1)continue;
                const normal=((n.y-a.y)*dx-(n.x-a.x)*dy)/d;
                if(Math.abs(normal-2*t*(1-t)*bend)<14)total++;
            }
        }
        return total;
    }
    assert.equal(blocked(project(cases.tree)),0);
    assert(blocked(project(cases.mixed))<8);
});
test('The dense core keeps its place beside a large fan of one-link leaves',()=>{
    const {nodes}=fixture(90,3,1),edges=[];
    const edge=(i,j,order=1)=>edges.push({id:i+'-'+j,subject:String(i),object:String(j),order,verdict:'met'});
    for(let i=0;i<10;i++)for(let j=0;j<i;j++)edge(j,i,0);
    edge(5,10);
    for(let i=11;i<90;i++)edge(10,i);
    const result=project({nodes,edges});
    assert.equal(result.nodes.find(n=>n.d===0).id,'5');
    const stats=measure(result);
    assert(stats.core<.35&&stats.leaves>.65);
    assert.equal(stats.overlap,0);
});
test('Layers have room for wide and deep proofs in both orientations',()=>{
    const old=config.axis;
    try{
        for(const axis of ['horizontal','vertical']){
            config.axis=axis;
            for(const g of [cases.star,cases.chain]){
                const m=project(g,'layers');
                assert(measure(m).minGap>42);
                const key=axis==='horizontal'?'x':'y';
                assert(m.edges.every(e=>e.a[key]<e.b[key]));
            }
        }
    }finally{config.axis=old;}
});

// Disjoint exercises meet at shared prerequisites and multi-parent joins.
function joinedBranches(){
    const nodes=[],edges=[];
    function add(id,field,...parents) {
        nodes.push({id,title:id,facets:{field:[field]}});
        for(const p of parents){
            const e={id:'e'+edges.length,verdict:'met'};
            edges.push(edges.length%3?{...e,subject:id,object:p,predicate:'Requires',order:-1}
                :{...e,subject:p,object:id,predicate:'Derives',order:1});
        }
        return id;
    }
    const root=add('root','Base'), shared=add('shared','Base',root);
    for(const field of ['A','B','C','D']){
        const node=(i,...inputs)=>add(field+i,field,...inputs);
        const start=node(1,shared),left=node(2,start),right=node(3,start);
        const join=node(4,left,right,node(5));
        const step=node(6,join),other=node(7,node(8));
        node(9,node(10,step,other));
        node(11,step);node(12,node(13,right));node(14,left);
        node(15,node(16,node(17,start)));
    }
    return {nodes,edges};
}

test('Multiple parents and one-link premises keep their sectors and outward order',()=>{
    const graph=joinedBranches();
    for(const [w,h] of [[1100,760],[760,850],[1600,760]]) {
        const m=project(graph,'network',{}, {},'',false,w,h);
        assert.equal(m.edges.length,graph.edges.length);
        const radius=n=>Math.hypot(n.x,n.y);
        for(const {a,b,order} of m.edges){
            assert((b.d-a.d)*order>0,`normalized order of ${a.id}, ${b.id}`);
            assert((radius(b)-radius(a))*order>0,`screen order of ${a.id}, ${b.id}`);
        }
        // Each noncentral field occupies a single angular interval, including the seam.
        const ring=m.nodes.filter(n=>n.color!=='Base').sort((a,b)=>Math.atan2(a.y,a.x)-Math.atan2(b.y,b.x));
        const transitions=ring.filter((n,i)=>ring.at(i-1).color!==n.color);
        assert.equal(transitions.length,4);
        const {crosses,minGap}=measure(m);
        assert(crosses<16&&minGap>40);
    }
});

test('Deep forks can grow beyond the viewport without folding back or dropping a pin',()=>{
    const nodes=[],edges=[];
    const node=(id,field)=>nodes.push({id,title:id,facets:{field:[field]}});
    node('root','Base');
    for(const field of ['A','B','C']){
        let parent='root';
        for(let i=1;i<=24;i++){
            const id=field+i;
            node(id,field);
            edges.push({id,subject:id,object:parent,predicate:'Requires',order:-1,verdict:'met'});
            parent=id;
        }
    }
    const graph={nodes,edges},tab={};
    const m=project(graph,'network',tab);
    assert(m.nodes.some(n=>n.d>1));
    assert(m.edges.every(e=>e.a.d>e.b.d));
    const stats=measure(m);
    assert.equal(stats.crosses,0);
    assert(stats.minGap>32);
    const pin=[.29,.83];
    const pinned=project(graph,'network',tab,{A5:pin}).nodes.find(n=>n.id==='A5');
    assert.deepEqual([pinned.u,pinned.v],pin);
});
