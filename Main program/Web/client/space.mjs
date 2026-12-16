// Drawing primitives use pixels. World coordinates and camera rotations never modify a node.
const byKind=new Map([
    ['square','definition 定义 observation 观测'],
    ['diamond','theorem lemma proposition corollary 定理 引理 命题 推论 结论'],
    ['hexagon','method proof derivation 方法 证明 推导'],
    ['triangle','assumption premise axiom 假设 前提 公理'],
    ['octagon','equation identity 方程 恒等式'],
    ['pentagon','model theory 模型 理论']
].flatMap(([shape,values])=>values.split(' ').map(k=>[k,shape])));
export const shapes=['circle','square','diamond','hexagon','triangle','octagon','pentagon'];
export function shapeOf(type,custom={}) {
    if (Object.hasOwn(custom,type)&&shapes.includes(custom[type])) return custom[type];
    return byKind.get(type.toLowerCase())||'circle';
}
export function glyph(shape,r,cls) {
    const path=outline(shape,r);
    return path?`<path class="${cls}" stroke-linejoin="round" d="${path}"/>`:`<circle class="${cls}" r="${r}"/>`;
}
export function outline(shape,r) {
    const count={square:4,diamond:4,hexagon:6,triangle:3,octagon:8,pentagon:5}[shape];
    if (!count) return '';
    const angle=shape==='hexagon'?0:shape==='square'||shape==='octagon'?Math.PI/count:-Math.PI/2;
    const vertices=Array.from({length:count},(_,i)=>{
        const a=angle+2*Math.PI*i/count;
        return [Math.cos(a),Math.sin(a)];
    });
    const bounds=vertices.map(p=>p[1]);
    const mid=(Math.max(...bounds)+Math.min(...bounds))/2;
    const size=r*(shape==='square'?1.2:shape==='triangle'?1.25:shape==='diamond'?1.14:1.05);
    return `M${vertices.map(([x,y])=>
        (size*x).toFixed(2)+','+(size*(y-mid)).toFixed(2)).join('L')}Z`;
}

// Give a whole field a connected patch before placing its members. The
// fraction of space left along a cut scales with boundary length, not area.
function patches(items){
    const groups=new Map();
    for(const n of items){
        let g=groups.get(n.region);
        if(!g)groups.set(n.region,g={nodes:[],u:0,v:0});
        g.nodes.push(n);g.u+=n.u;g.v+=n.v;
    }
    if(groups.size<2)return {nodes:items,count:items.length,gap:0};
    for(const g of groups.values()){
        g.count=g.nodes.length;g.gap=0;g.u/=g.count;g.v/=g.count;
    }
    function split(list){
        if(list.length===1)return list[0];
        const count=list.reduce((sum,g)=>sum+g.count,0);
        const span=k=>list.reduce((m,g)=>Math.max(m,g[k]),-Infinity)-list.reduce((m,g)=>Math.min(m,g[k]),Infinity);
        const axis=span('u')>span('v')?'u':'v';
        list.sort((a,b)=>a[axis]-b[axis]);
        let cut=1,left=list[0].count;
        while(cut<list.length-1&&left+list[cut].count/2<count/2)left+=list[cut++].count;
        const a=split(list.slice(0,cut)),b=split(list.slice(cut));
        const seam=Math.ceil(1.7*Math.sqrt(Math.min(left,count-left)));
        return {a,b,count,seam,gap:a.gap+b.gap+seam};
    }
    return split([...groups.values()]);
}
export function onSphere(items,occupied=[]) {
    if(!items.length)return;
    const tree=patches(items);
    const extra=Math.min(tree.gap,Math.ceil(items.length*.46));
    const count=items.length+occupied.length+extra;
    let slots=Array.from({length:count},(_,i)=>{
        const y=1-2*(i+.5)/count,r=Math.sqrt(1-y*y),a=i*Math.PI*(3-Math.sqrt(5));
        return [r*Math.sin(a),y,r*Math.cos(a)];
    });
    if(occupied.length){
        // Samples are ordered by latitude. Only nearby rows can cover a slot.
        // Take distinct open slots even when hundreds of nodes arrive together.
        const span=Math.ceil(2*Math.sqrt(count)),gap=new Float64Array(count).fill(Infinity);
        for(const [x,y,z] of occupied){
            const center=Math.floor((1-y)*count/2);
            for(let i=Math.max(0,center-span);i<=Math.min(count-1,center+span);i++){
                const [a,b,c]=slots[i];
                gap[i]=Math.min(gap[i],(x-a)**2+(y-b)**2+(z-c)**2);
            }
        }
        slots=slots.map((_,i)=>i).sort((i,j)=>gap[j]-gap[i]).slice(0,items.length).map(i=>slots[i]);
    }
    function assign(nodes,points) {
        if (nodes.length===1) { nodes[0].unit=points[0]; return; }
        const extent=a=>Math.max(...a)-Math.min(...a);
        const span=[0,1,2].map(i=>extent(points.map(p=>p[i])));
        const i=span.indexOf(Math.max(...span));
        const k=extent(nodes.map(n=>n.u))>extent(nodes.map(n=>n.v))?'u':'v';
        nodes.sort((a,b)=>a[k]-b[k]);
        points.sort((a,b)=>a[i]-b[i]);
        const m=nodes.length>>1;
        assign(nodes.slice(0,m),points.slice(0,m));
        assign(nodes.slice(m),points.slice(m));
    }
    function fill(branch,points){
        if(branch.nodes)return assign(branch.nodes.slice(),points);
        const {a,b,gap,seam}=branch;
        // Cut across the longest dimension, leaving a strip of empty
        // Fibonacci sites between patches. No pairwise distance matrix.
        let axis=0,widest=-1;
        for(let i=0;i<3;i++){
            let lo=1,hi=-1;
            for(const p of points){lo=Math.min(lo,p[i]);hi=Math.max(hi,p[i]);}
            if(hi-lo>widest){axis=i;widest=hi-lo;}
        }
        points.sort((p,q)=>p[axis]-q[axis]);
        const spare=points.length-branch.count;
        const used=a.count+Math.round(spare*a.gap/gap);
        const next=a.count+Math.round(spare*(a.gap+seam)/gap);
        fill(a,points.slice(0,used));
        fill(b,points.slice(next));
    }
    fill(tree,slots);
}
export const neutral=[1,0,0,0];
const norm=v=>{const s=Math.hypot(...v)||1; return v.map(x=>x/s);};
const product=([a,b,c,d],[e,f,g,h])=>[a*e-b*f-c*g-d*h,a*f+b*e+c*h-d*g,a*g-b*h+c*e+d*f,a*h+b*g-c*f+d*e];
export const compose=(delta,q)=>norm(product(delta,q));
export const inverse=([a,b,c,d])=>[a,-b,-c,-d];
export const rotate=(q,[x,y,z])=>product(product(q,[0,x,y,z]),inverse(q)).slice(1);
export function turn(dx,dy) {
    const a=Math.hypot(dx,dy);
    return a?[Math.cos(a/2),-dy*Math.sin(a/2)/a,dx*Math.sin(a/2)/a,0]:neutral;
}
// Y is the globe's polar axis. Keeping the three controls separate avoids
// accumulating an unintended roll when the user alternates two strokes.
export function globePose(yaw,pitch,roll){
    const y=yaw/2,p=pitch/2,r=roll/2;
    return product([Math.cos(r),0,0,Math.sin(r)],product(
        [Math.cos(p),Math.sin(p),0,0],[Math.cos(y),0,Math.sin(y),0]));
}
export function globeAngles(m){
    const pitch=Math.atan2(m[7],Math.hypot(m[6],m[8]));
    if(Math.abs(Math.cos(pitch))<1e-7)return {yaw:0,pitch,roll:Math.atan2(m[3],m[0])};
    return {yaw:Math.atan2(-m[6],m[8]),pitch,roll:Math.atan2(-m[1],m[4])};
}
export function globeCenter([x,y,z],roll=0){
    return globePose(Math.atan2(-x,z),Math.atan2(y,Math.hypot(x,z)),roll);
}
export function face(q,unit) {
    const [x,y,z]=rotate(q,unit);
    const d=Math.hypot(x,y);
    if (d<1e-12) return z>0?q:compose([0,0,1,0],q);
    const angle=Math.atan2(d,z)/2,k=Math.sin(angle)/d;
    return compose([Math.cos(angle),y*k,-x*k,0],q);
}
// One rotation for a whole selection preserves angular distances on the globe.
export function globeDrag(q,unit,dx,dy) {
    const [a,b,c]=rotate(q,unit);
    const x=a+dx,y=b+dy,r=Math.max(1,Math.hypot(x,y));
    const u=x/r,v=y/r,w=Math.sign(c||1)*Math.sqrt(Math.max(0,1-x*x-y*y));
    const dot=a*u+b*v+c*w;
    const change=dot<-.999999999?[0,-b,a,0]:[1+dot,b*w-c*v,c*u-a*w,a*v-b*u];
    return compose(inverse(q),compose(change,q));
}
export function tween(from,to,t) {
    const sign=to.reduce((a,x,i)=>a+x*from[i],0)<0?-1:1;
    return norm(to.map((x,i)=>(1-t)*from[i]+t*sign*x));
}

// The old plane camera tilted its normal along the shortest arc. Express
// that identical rotation as roll, inclination and azimuth for saved views.
export function discCamera(saved){
    if(saved.disc||saved.leanX==null)return saved;
    const {leanX:x,leanY:y}=saved,r=Math.hypot(x,y);
    const spin=r?Math.atan2(x,-y):0;
    return {...saved,disc:true,yaw:-spin,pitch:Math.asin(Math.min(1,r)),roll:(saved.roll||0)+spin};
}
// Half-thickness follows the mean spacing in this layout, including a
// neighbourhood cut from a much larger library. The store stays planar.
export const discThickness=(width,ratio,count)=>width*Math.min(.046,.35/Math.sqrt(Math.max(1,count)*ratio));

// Orthographic camera. Rows give the screen X/Y and line-of-sight axes in
// world coordinates. Trigonometry and quaternion composition run once per view.
export function cameraBasis(surface,cam){
    if(surface==='sphere'){
        const x=rotate(cam.q,[1,0,0]),y=rotate(cam.q,[0,1,0]),z=rotate(cam.q,[0,0,1]);
        return [x[0],y[0],z[0],x[1],y[1],z[1],x[2],y[2],z[2]];
    }
    let m;
    if(surface==='strata'||surface==='plane'&&cam.disc){
        const c=Math.cos(cam.yaw),s=Math.sin(cam.yaw),v=Math.cos(cam.pitch),t=Math.sin(cam.pitch);
        m=[c,-s,0,s*v,c*v,-t,s*t,c*t,v];
    }else{
        // Rotate the ground normal to (x,y,z) along the shortest arc.
        const {leanX:x=0,leanY:y=0}=cam,z=Math.sqrt(Math.max(0,1-x*x-y*y)),k=1/(1+z);
        m=[1-x*x*k,-x*y*k,x,-x*y*k,1-y*y*k,y,-x,-y,z];
    }
    if(cam.roll){
        const c=Math.cos(cam.roll),s=Math.sin(cam.roll);
        for(let i=0;i<3;i++){
            const a=m[i],b=m[i+3];
            m[i]=c*a-s*b;m[i+3]=s*a+c*b;
        }
    }
    return m;
}
export function viewVector(m,[x,y,z],out=[]){
    out[0]=m[0]*x+m[1]*y+m[2]*z;
    out[1]=m[3]*x+m[4]*y+m[5]*z;
    out[2]=m[6]*x+m[7]*y+m[8]*z;
    return out;
}
// Dragging an object keeps its height fixed. Invert only the two ground axes.
export function groundDelta(m,dx,dy){
    const det=m[0]*m[4]-m[1]*m[3];
    return [(m[4]*dx-m[1]*dy)/det,(m[0]*dy-m[3]*dx)/det];
}
export function planeTransform(from,to){
    const [a,b]=groundDelta(from,1,0),[c,d]=groundDelta(from,0,1);
    return [to[0]*a+to[1]*b,to[3]*a+to[4]*b,to[0]*c+to[1]*d,to[3]*c+to[4]*d];
}
// Intersect a bounded perspective frustum with the disk. Keep its horizon
// above the highest point to give every pick a unique inverse at fixed Z.
// Clamp the scale on both sides, including objects behind the eye.
export function discLens(m,bw,bh,thickness,eye=[.5,.5]){
    const t=Math.min(1,(.91-m[8])/.67);
    if(!thickness||t<=0)return;
    const x=(eye[0]-.5)*bw,y=(eye[1]-.5)*bh;
    const f=Math.max(.146*bw,1.55*thickness/m[8])/(t*t*(3-2*t));
    return {x,y,f,u:m[0]*x+m[1]*y,v:m[3]*x+m[4]*y};
}
const bounded=q=>Math.min(3.4,Math.max(.54,q));
export function discProject(n,m,lens,x,y,z,cx=0,cy=0){
    n.gx=x;n.gy=y;
    let k=1,q=1;
    if(lens){
        x-=lens.x;y-=lens.y;
        cx+=lens.u;cy+=lens.v;
        const floor=1-(m[6]*x+m[7]*y)/lens.f;
        k=1/bounded(floor-m[8]*z/lens.f);
        q=1/bounded(floor);
    }
    const u=m[0]*x+m[1]*y,v=m[3]*x+m[4]*y;
    n.perspective=k;
    n.x=cx+k*(u+m[2]*z);
    n.y=cy+k*(v+m[5]*z);
    n.dropX=cx+q*u-n.x;n.dropY=cy+q*v-n.y;
    return n;
}
export function discGround(m,lens,u,v,z){
    let x=0,y=0;
    if(lens){
        x=lens.x;y=lens.y;u-=lens.u;v-=lens.v;
        const limit=lens.f*m[8],den=limit-m[2]*u-m[5]*v;
        const q=den<=0?3.4:bounded((limit-z)/den);
        u*=q;v*=q;
    }
    const [a,b]=groundDelta(m,u-m[2]*z,v-m[5]*z);
    return [x+a,y+b];
}
export function project(point,yaw,pitch){
    return viewVector(cameraBasis('strata',{yaw,pitch}),point);
}
export function unproject(dx,dy,yaw,pitch){
    return groundDelta(cameraBasis('strata',{yaw,pitch}),dx,dy);
}
// A reproducible visual offset. Never encode confidence or semantic distance.
export function planeHeight(id){
    let h=2166136261;
    for(let i=0;i<id.length;i++)h=Math.imul(h^id.charCodeAt(i),16777619);
    h=Math.imul(h^(h>>>16),0x7feb352d);
    return ((h^(h>>>15))>>>0)/4294967296;
}
// Only horizontal travel turns the camera. Vertical distance changes sensitivity.
export function rollAngle(dx,dy,height){
    const gain=Math.pow(2,Math.max(-1.5,Math.min(1.5,-3*dy/height)));
    return dx*gain*Math.PI/Math.max(340,height*.72);
}

// Sample a great circle in world space. Normalization keeps even the offset lanes
// for parallel assertions on the sphere. The endpoints can coincide in projection.
export function geodesic(a,b,lane,radius) {
    const [x,y,z]=a,[u,v,w]=b;
    const dot=Math.max(-1,Math.min(1,x*u+y*v+z*w));
    let normal=[y*w-z*v,z*u-x*w,x*v-y*u];
    const length=Math.hypot(...normal);
    const angle=Math.atan2(length,dot);
    if (length<1e-12) normal=Math.abs(z)<.9?[y,-x,0]:[0,z,-y];
    const [l,m,n]=norm(normal);
    const dx=m*z-n*y,dy=n*x-l*z,dz=l*y-m*x;
    const steps=Math.max(4,Math.min(54,Math.ceil(angle*Math.sqrt(radius/2))));
    const path=[];
    for (let i=0;i<=steps;i++) {
        const t=i/steps,s=Math.sin(t*angle),c=Math.cos(t*angle);
        const h=Math.sin(t*Math.PI)*lane/(radius||1),scale=radius/Math.sqrt(1+h*h);
        path.push([(x*c+dx*s+l*h)*scale,(y*c+dy*s+m*h)*scale]);
    }
    return path;
}
