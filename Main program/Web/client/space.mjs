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
    const count={square:4,diamond:4,hexagon:6,triangle:3,octagon:8,pentagon:5}[shape];
    if (!count) return `<circle class="${cls}" r="${r}"/>`;
    const angle=shape==='hexagon'?0:shape==='square'||shape==='octagon'?Math.PI/count:-Math.PI/2;
    const vertices=Array.from({length:count},(_,i)=>{
        const a=angle+2*Math.PI*i/count;
        return [Math.cos(a),Math.sin(a)];
    });
    const bounds=vertices.map(p=>p[1]);
    const mid=(Math.max(...bounds)+Math.min(...bounds))/2;
    const size=r*(shape==='square'?1.2:shape==='triangle'?1.25:shape==='diamond'?1.14:1.05);
    return `<path class="${cls}" stroke-linejoin="round" d="M${vertices.map(([x,y])=>
        (size*x).toFixed(2)+','+(size*(y-mid)).toFixed(2)).join('L')}Z"/>`;
}

// Match equal-area sphere samples to the existing layout by successive spatial medians.
// Only used on initial placement. Members retain their anchors when the focus moves.
export function onSphere(items) {
    const slots=items.map((_,i)=>{
        const y=1-2*(i+.5)/items.length,r=Math.sqrt(1-y*y),a=i*Math.PI*(3-Math.sqrt(5));
        return [r*Math.sin(a),y,r*Math.cos(a)];
    });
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
    if (items.length) assign(items.slice(),slots);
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

// Orthographic camera looking down on a stack of parallel planes.
export function project([x,y,height],yaw,pitch) {
    const c=Math.cos(yaw),s=Math.sin(yaw),depth=x*s+y*c;
    return [x*c-y*s,depth*Math.cos(pitch)-height*Math.sin(pitch),depth*Math.sin(pitch)+height*Math.cos(pitch)];
}
export function unproject(dx,dy,yaw,pitch) {
    const y=dy/Math.cos(pitch),c=Math.cos(yaw),s=Math.sin(yaw);
    return [dx*c+y*s,y*c-dx*s];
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
