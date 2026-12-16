import assert from 'node:assert/strict';
import {onSphere,globeDrag,turn,rotate,compose,neutral,inverse,face,geodesic,tween,project,unproject,shapeOf,
    cameraBasis,globeAngles,globePose,globeCenter,discCamera,discLens,discProject,discGround,discThickness,viewVector,groundDelta,planeHeight,rollAngle,planeTransform}
    from '../Main program/Web/client/space.mjs';

const close=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} vs ${b}`);
const same=(a,b)=>a.forEach((v,i)=>close(v,b[i]));
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);

for(const roll of [-2.9,-.7,0,1.6,2.4]){
    const cam={roll,leanX:.23,leanY:-.36,pitch:1.12,yaw:.8,q:turn(.5,-.3)};
    const unit=[.23,.91,-.1];
    same(viewVector(cameraBasis('sphere',cam),unit),rotate(cam.q,unit));
    for(const surface of ['plane','strata']){
        const basis=cameraBasis(surface,cam);
        const p=viewVector(basis,[88,32,19]),q=viewVector(basis,[45,-30,19]);
        same(groundDelta(basis,p[0]-q[0],p[1]-q[1]),[43,62]);
        close(dot(p,p),88**2+32**2+19**2);
        const initial=cameraBasis(surface,{...cam,roll:0,yaw:0,leanX:0,leanY:0});
        const [x,y]=viewVector(initial,[88,32,0]);
        const [a,b,c,d]=planeTransform(initial,basis);
        same([a*x+c*y,b*x+d*y],viewVector(basis,[88,32,0]).slice(0,2));
    }
}
for(const [leanX,leanY] of [[.14,-.29],[-.43,.18],[0,0]]){
    const legacy={leanX,leanY,roll:.2,yaw:-.09,pitch:1.03};
    same(cameraBasis('plane',legacy),cameraBasis('plane',discCamera(legacy)));
}
for(const yaw of [-1,0,.7,2.8]){
    const b=cameraBasis('plane',{disc:true,yaw,pitch:1.47,roll:-.45});
    const [x,y]=viewVector(b,[51,76,0]);
    same(groundDelta(b,x,y),[51,76]);
    const a=viewVector(b,[0,0,34]),c=viewVector(b,[0,0,-34]);
    assert(Math.hypot(a[0]-c[0],a[1]-c[1])>67);
}
assert(discThickness(1200,1.5,50)>discThickness(1200,1.5,4000)*6);
for(const pitch of [0,.5,.89,1.36,1.47])for(const yaw of [-2.7,.3,1.4]){
    const m=cameraBasis('plane',{disc:true,pitch,yaw,roll:-.37});
    const lens=discLens(m,1300,700,57,[.3,.81]);
    for(const x of [-900,-1,360,2800])for(const y of [-1400,-61,0,310])for(const z of [-57,0,53]){
        const p=discProject({},m,lens,x,y,z);
        same(discGround(m,lens,p.x,p.y,z),[x,y]);
        const base=discProject({},m,lens,x,y,0);
        same([p.x+p.dropX,p.y+p.dropY],[base.x,base.y]);
        assert(p.perspective>0&&p.perspective<2);
    }
}
close(rollAngle(0,350,800),0);
assert(rollAngle(150,-120,800)>rollAngle(150,120,800));
close(rollAngle(40,80,800),-rollAngle(-40,80,800));
const elevations=Array.from({length:100},(_,i)=>planeHeight('n'+i));
assert(elevations.every(x=>x>=0&&x<=1)&&new Set(elevations).size>80);
close(planeHeight('n34'),elevations[34]);

// Alternating yaw / tilt must never roll the map, even across the seam.
for(const pitch of [-Math.PI/2,-1.25,.12,1.3,Math.PI/2])for(const yaw of [-3.2,-1.1,.9,3.24]){
    const q=globePose(yaw,pitch,.26);
    const m=cameraBasis('sphere',{q});
    const pose=globeAngles(m);
    same(cameraBasis('sphere',{q:globePose(pose.yaw,pose.pitch,pose.roll)}),m);
    same(rotate(globeCenter(m.slice(6),.26),m.slice(6)),[0,0,1]);
}
// Deliberately mix the source coordinates. Test actual angular distances,
// including across the longitude seam and when one region is very small.
for(const sizes of [[300,300,300,300],[800,244,73,52,31,2]]){
    const members=sizes.flatMap((n,region)=>Array.from({length:n},(_,i)=>({u:Math.cos(i),v:Math.sin(i),region})));
    onSphere(members);
    let foreign=0;
    for(const n of members){
        close(dot(n.unit,n.unit),1);
        let best=-2,zone;
        for(const p of members){
            if(p===n)continue;
            const d=dot(n.unit,p.unit);
            if(d>best){best=d;zone=p.region;}
        }
        if(zone!==n.region)foreign++;
    }
    console.log('Globe nearest outside field',foreign,'/',members.length);
    assert(foreign<members.length*.035);
}
const fixed=Array.from({length:519},(_,i)=>({u:i,v:i%9}));
const arriving=Array.from({length:1860},(_,i)=>({u:i%12,v:i}));
onSphere(fixed);
const units=fixed.map(n=>n.unit),saved=JSON.stringify(units);
onSphere(arriving,units);
assert.equal(JSON.stringify(units),saved);
assert.equal(new Set([...fixed,...arriving].map(n=>String(n.unit))).size,2379);
for(const {unit} of arriving)assert(units.every(v=>dot(v,unit)<.9999));

for (const count of [1,2,29,160]) {
    const nodes=Array.from({length:count},(_,i)=>({u:Math.sin(i),v:Math.cos(i)}));
    onSphere(nodes);
    assert.equal(new Set(nodes.map(n=>String(n.unit))).size,count);
    let q=neutral;
    for (let i=0;i<1000;i++) q=compose(turn(Math.sin(i*.21)*.07,Math.cos(i*.51)*.1),q);
    close(Math.hypot(...q),1);
    nodes.forEach(({unit:a},i)=>{
        const b=nodes[(i+1)%count].unit;
        const x=rotate(q,a),y=rotate(q,b);
        same(rotate(inverse(q),x),a);
        close(dot(a,b),dot(x,y));
        const move=globeDrag(q,a,.2,-.3);
        close(Math.hypot(...move),1);
        close(dot(a,b),dot(rotate(move,a),rotate(move,b)));
        const next=face(q,a);
        same(rotate(next,a),[0,0,1]);
        for (const t of [0,.25,.5,.9,1]) {
            const u=tween(q,next,t);
            close(dot(rotate(u,a),rotate(u,b)),dot(a,b));
        }
        for (const lane of [-24,0,24]) {
            const path=geodesic(x,y,lane,337);
            for (const pt of path) assert(Math.hypot(...pt)<=337.00001);
            same(path[0],x.slice(0,2).map(v=>v*337));
            same(path.at(-1),y.slice(0,2).map(v=>v*337));
        }
    });
}
same(rotate(face(neutral,[0,0,-1]),[0,0,-1]),[0,0,1]);
for (const p of geodesic([1,0,0],[-1,0,0],17,200)) assert(Math.hypot(...p)<=200.0001);
for (const yaw of [-4,-.12,0,1,3]) for (const pitch of [.24,.91,1.18,1.35]) {
    const [x,y]=project([125,-49,0],yaw,pitch);
    same(unproject(x,y,yaw,pitch),[125,-49]);
    const upper=project([125,-49,100],yaw,pitch);
    close(upper[0],x);
    assert(upper[1]<y);
}
assert.equal(shapeOf('Theorem'),'diamond');
assert.equal(shapeOf('定义'),'square');
assert.equal(shapeOf('自定',{自定:'pentagon'}),'pentagon');
assert.equal(shapeOf('constructor'),'circle');
console.log('Rigid rotation, sphere sampling, projected curves, inverse drag and type defaults passed');
