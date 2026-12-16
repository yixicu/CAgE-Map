import test from 'node:test';
import assert from 'node:assert/strict';
import {flowFixture} from './layout-fixture.mjs';
import {acquire,skyExposure,planCourse,sampleCourse,boostAt,starProfile,dockingDistance,globeRadius,distance,lens,project,transit} from '../Main program/Web/client/flight.mjs';
import {skyBasis} from '../Main program/Web/client/galaxy.mjs';
import {tracks} from '../Main program/Web/client/score.mjs';

test('the four scores have distinct titles, ordered attacks and playable voices',()=>{
    const parts=new Set(['bass','strings','viola','keys','harp','celesta','flute','guitar','cello','rhodes','pad']);
    assert.equal(tracks.length,4);
    assert.equal(new Set(tracks.map(t=>t.title)).size,tracks.length);
    for(const {duration,notes} of tracks){
        assert(duration>150&&notes.length>200);
        let previous=0;
        for(const {time,part,hz,level,length} of notes){
            assert(time>=previous&&time<duration&&length>=0&&Number.isFinite(length));
            assert(hz>0&&hz<20000&&level>0&&level<1&&parts.has(part));
            previous=time;
        }
    }
});
import '../Main program/Trilium/node_modules/tsx/dist/loader.mjs';
const {positionSpace}=await import('../Main program/Web/spatial.mjs');

function density(){
    const {nodes,edges}=flowFixture(375);
    positionSpace(nodes,edges);
    const byId=new Map(nodes.map(n=>[n.id,n]));
    for(const n of nodes)n.neighbours=new Set();
    for(const {subject:a,object:b} of edges){
        byId.get(a).neighbours.add(b);byId.get(b).neighbours.add(a);
    }
    for(const n of nodes)starProfile(n,'Note');
    const fills=[],counts=[],area=new Uint8Array(132*84);
    for(const n of nodes.filter(p=>[0,4,11,83,218,360].includes(+p.id.slice(1)))){
        for(let i=0;i<8;i++){
            const view=lens({yaw:Math.PI*i/4,pitch:.6*Math.sin(i*2),roll:0,at:n.xyz,d:dockingDistance(n)},1320,840);
            area.fill(0);let count=0;
            for(const p of nodes){
                project(view,p);
                const {x,y,r}=p;
                if(p===n||!p.visible||p.d<p.radius*1.6||r<globeRadius)continue;
                count++;
                for(let k=Math.max(0,Math.floor((x-r)/10));k<Math.min(132,(x+r)/10);k++)
                    for(let j=Math.max(0,Math.floor((y-r)/10));j<Math.min(84,(y+r)/10);j++)
                        if((k*10+5-x)**2+(j*10+5-y)**2<=r*r)area[j*132+k]=1;
            }
            fills.push(area.reduce((s,v)=>s+v,0)/area.length);
            counts.push(count);
        }
    }
    const stats=values=>{values.sort((a,b)=>a-b);return [values[Math.floor(values.length*.5)],values[Math.floor(values.length*.95)],values.at(-1)];};
    return {frames:counts.length,coverage:stats(fills),count:stats(counts)};
}

test('the 1,500-body volume stays sparse across 192 different near views',()=>{
    const sample=density();
    assert.equal(sample.frames,192);
    assert(sample.count[1]<=8);
    assert(sample.coverage[1]<.01);
    console.log('Peripheral globes, p50 / p95 / max',sample);
});
test('quintic docking starts and ends at rest, and lens shift stays out of saved coordinates',()=>{
    const a={at:[0,0,0],d:2,yaw:0,pitch:0,roll:0},b={at:[42,5,18],d:4};
    for(const t of [0,1])assert.equal(boostAt(t,90),0);
    assert.equal(boostAt(.5,90),1);
    assert(boostAt(.5,4)<.2);
    for(const t of [.1,.25,.4])assert(Math.abs(boostAt(1-t,90)-boostAt(t,90))<1e-9);
    assert(distance(transit(a,b,.001).at,a.at)<.000001);
    assert(distance(transit(a,b,.999).at,b.at)<.000001);
    const p={xyz:[0,0,0],radius:1};
    project(lens(a,960,600,-95,1),p);
    assert.equal(p.x,385);
    assert.deepEqual(p.xyz,[0,0,0]);
});
test('turn in place, fly down the optical axis, dock without roll jumps or lateral drift',()=>{
    const start={at:[4,0,-2],d:3.1,yaw:.8,pitch:.62,roll:-.7};
    const initial=lens(start,900,500),eye=initial.eye;
    for(const at of [[75,10,24],[20,-6,1],eye.map((x,i)=>x+initial.back[i]*80),
        eye.map((x,i)=>x+(i===1?150:0)),eye.map((x,i)=>x-initial.back[i]*50)]){
        const p={xyz:at,radius:.25};
        const course=planCourse(start,{at,d:2.5});
        if(course.turn)for(let i=0;i<=60;i++){
            const {camera,boost}=sampleCourse(course,course.turn*i/60);
            const view=lens(camera,900,500);
            assert(distance(eye,view.eye)<1e-8);
            assert(boost<1e-15);
            assert(Math.abs(Math.acos(Math.max(-1,Math.min(1,view.back.reduce((s,n,k)=>s+n*initial.back[k],0))))-
                course.angle*(i/60)**3*(10-15*i/60+6*(i/60)**2))<1e-6);
        }
        let previous=Infinity;
        for(let i=0;i<=90;i++){
            const {camera,boost}=sampleCourse(course,course.turn+course.cruise*i/90);
            project(lens(camera,900,500,-85,boost),p);
            assert(p.visible&&Math.hypot(p.x-365,p.y-250)<1e-7);
            assert(p.d<=previous+1e-9);
            previous=p.d;
        }
        assert(Math.abs(previous-2.5)<1e-8);
        assert.equal(sampleCourse(course,course.duration).boost,0);
    }
    const arc=planCourse(start,{at:[40,22,9],d:1.6},true);
    assert(sampleCourse(arc,arc.duration*.5).camera.d>start.d);
    const zero=planCourse(start,start);
    assert(distance(sampleCourse(zero,zero.duration).camera.at,start.at)<1e-9);
});

test('galaxy orientation belongs to the sky, not to the graph or the camera target',()=>{
    const initial={at:[0,0,0],d:200,yaw:0,pitch:0,roll:0};
    const basis=skyBasis(lens(initial,1280,880));
    assert.deepEqual(skyBasis(lens({...initial,at:[25,-18,-60],d:1.9},1100,630,-130,1)),basis);
    // Galactic center in ICRS mesh order. It should be slightly above right.
    const center=[-.87343705,-.48383507,.05487566];
    const dot=(x,y)=>x.reduce((s,v,i)=>s+v*y[i],0);
    const projected=basis.map(axis=>dot(axis,center));
    assert(distance(projected,[.916515139*.28,.4*.28,-.96])<1e-6);
    for(let i=0;i<48;i++){
        const v=skyBasis(lens({...initial,yaw:i*.23,pitch:Math.sin(i)*1.55,roll:.47*i},800,500));
        for(let a=0;a<3;a++)for(let b=0;b<=a;b++)assert(Math.abs(dot(v[a],v[b])-Number(a===b))<1e-6);
    }
});
test('Milky Way fades in smoothly, including an empty gap between fields, and stays steady during turns',()=>{
    const center=[0,0,0],start={at:center,d:20,yaw:0,pitch:0,roll:0};
    const home={xyz:center,radius:.2};
    const exposure=c=>{
        const v=lens(c,1200,800);project(v,home);
        return skyExposure(v,200,center);
    };
    let prior=0;
    for(let i=0;i<=260;i++){
        const level=exposure({...start,d:200*Math.pow(.01,i/260)});
        assert(level>=prior&&level<=1&&(!prior||level-prior<.012));
        prior=level;
    }
    assert.equal(prior,1);
    assert(skyExposure(lens(start,1200,800),200,center)>.45);
    const plan=planCourse(start,{at:[140,32,4],d:2});
    for(let i=0;i<=20;i++)
        assert(Math.abs(exposure(sampleCourse(plan,i*plan.turn/20).camera)-exposure(start))<1e-8);
});

test('forward aim and inverse color lens coincide even with the reader open',()=>{
    const a={at:[0,0,0],d:10,yaw:0,roll:0,pitch:0};
    for(const shift of [0,-200,235])for(const boost of [.1,.54,1]){
        const view=lens(a,1200,700,shift,boost);
        for(const x of [-6,-2,0,2,6]){
            const p={xyz:[x,2,0],radius:.1};
            project(view,p);
            const u=p.x-view.cx,v=350-p.y;
            const undo=Math.sqrt(1+.92*boost*(1-(u*u+v*v)/view.r2));
            assert(Math.hypot(u/undo-x*view.f/10,v/undo-2*view.f/10)<1e-8);
        }
    }
});

test('body subtype is stable across renames, field changes and changes of degree',()=>{
    for(const [kind,material] of [['Equation',1],['Definition',2],['Method',0]]){
        const catalog=new Set();
        for(let i=0;i<150;i++){
            const n={id:'test-'+i,neighbours:new Set()};
            starProfile(n,kind);
            const {subtype,variant}=n;
            assert.equal(n.material,material);
            catalog.add(subtype);
            n.title='Renamed';n.color='#dd3399';n.neighbours.add('other');
            starProfile(n,kind.toUpperCase());
            assert.equal(n.variant,variant);
            assert.equal(n.subtype,subtype);
        }
        assert.deepEqual(catalog,new Set([0,1,2]));
    }
});

test('one attraction per logical pair even with extra weak assertions and inverse descriptions',()=>{
    const {nodes,edges}=flowFixture(12);
    const first=edges[0];
    const xyz=()=>nodes.map(n=>n.xyz);
    positionSpace(nodes,edges);
    const base=xyz();
    positionSpace(nodes,[...edges,{...first,id:'extra',confidence:.2},
        {...first,id:'reverse',subject:first.object,object:first.subject,predicate:'Requires'},
        {...first,id:'unmet',subject:'D0',verdict:'missing'},
        {...first,id:'held',subject:'A7',inherited:true}]);
    assert.deepEqual(xyz(),base);
    positionSpace(nodes,edges,[],[],()=>{});
    assert.notDeepEqual(xyz(),base);
    const isolated=xyz();
    positionSpace(nodes,[]);
    assert.deepEqual(xyz(),isolated);
});
test('macro attraction ignores conflict-only flows, while their contact remains in the model',()=>{
    const {nodes}=flowFixture(5);
    const groups=[{id:'g',members:['A1','A2']},{id:'h',members:['B2','B3']}];
    const links=[{id:'neg',subject:'A1',object:'B3',predicate:'Contradicts'}];
    const flows=[{from:'g',to:'h',count:1,contacts:[{evidence:['neg']}]}];
    positionSpace(nodes,[],groups);
    const p=groups.map(n=>n.xyz);
    positionSpace(nodes,links,groups,flows);
    assert.deepEqual(groups.map(n=>n.xyz),p);
    assert.equal(flows[0].count,1);
});

test('space is deterministic, sparse contacts influence all axes and inactive evidence has zero effect',()=>{
    const {nodes,edges}=flowFixture(90);
    const positions=()=>nodes.map(n=>n.xyz);
    positionSpace(nodes,[]);
    const initial=positions();
    positionSpace(nodes,edges.map((e,i)=>i%2?{...e,confidence:0}:{...e,predicate:'contradicts'}));
    assert.deepEqual(positions(),initial);
    function mean(){
        const map=new Map(nodes.map(n=>[n.id,n.xyz]));
        return edges.reduce((s,e)=>s+distance(map.get(e.subject),map.get(e.object)),0)/edges.length;
    }
    const loose=mean();
    positionSpace(nodes,edges);
    const result=positions();
    assert(mean()<loose*.7);
    assert(result.some((v,i)=>v[2]!==initial[i][2]));
    for(let i=0;i<nodes.length;i++)for(let j=0;j<i;j++)assert(distance(result[i],result[j])>=2.597);
    positionSpace(nodes,edges);
    assert.deepEqual(positions(),result);
    console.log('Average edge distance',loose.toFixed(2),'->',mean().toFixed(2));
});

test('isolated, coincident and aggregated systems remain distinct',()=>{
    const {nodes,edges}=flowFixture(6);
    const groups=Array.from({length:50},(_,i)=>({id:'G'+i,members:['A1','A2']}));
    positionSpace(nodes,edges,groups,[{from:'G1',to:'G2',count:3}]);
    assert.equal(new Set(groups.map(g=>g.xyz.join())).size,groups.length);
    assert(groups.every(g=>g.xyz.every(Number.isFinite)));
    const letters=['a','b','c'].map(id=>({id}));
    positionSpace(letters,[]);
    assert(letters.every(n=>n.xyz.every(Number.isFinite)));
    positionSpace([],[]);
});

test('near and far positions agree with the reticle across pitch, turn and roll',()=>{
    const start={at:[12,-4,3],d:26,yaw:.9,roll:.7,pitch:-.4};
    const end={at:[-25,40,2],d:6};
    const view=lens(start,920,640);
    const n={xyz:start.at,radius:1};
    project(view,n);
    assert(n.visible&&Math.hypot(n.x-460,n.y-320)<1e-9);
    const behind={xyz:view.eye.map((v,i)=>v+view.back[i]*4),radius:.25};
    project(view,behind);
    assert(!behind.visible);
    assert.equal(acquire([n,behind],[],460,320,null,true),n);
    assert.deepEqual(transit(start,end,0),start);
    assert.deepEqual(transit(start,end,1),{...start,...end});
    const mid=transit(start,end,.5);
    assert(mid.d>start.d&&mid.d>end.d);
});

test('field locks use wider release radius and do not intercept ordinary work clicks',()=>{
    const mark={x:100,y:80,half:40,shown:true,fieldMark:true};
    const pick=(x,prior,nav=true)=>acquire([],[mark],x,80,prior,nav);
    assert.equal(pick(100,null,false),undefined);
    assert.equal(pick(115),mark);
    assert.equal(pick(170),undefined);
    assert.equal(pick(170,mark),mark);
    assert.equal(pick(205,mark),undefined);
});
