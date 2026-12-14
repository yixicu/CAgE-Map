import assert from 'node:assert/strict';
import {onSphere,globeDrag,turn,rotate,compose,neutral,inverse,face,geodesic,tween,project,unproject,shapeOf}
    from '../Main program/Web/client/space.mjs';

const close=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} vs ${b}`);
const same=(a,b)=>a.forEach((v,i)=>close(v,b[i]));
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);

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
