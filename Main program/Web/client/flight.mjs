// World units, camera looking down local -Z, logical pixels on the HUD.
export const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
export const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
// A small body resolves into a globe only as it approaches the camera.
export const globeRadius=10;
export function starProfile(p,type){
    const key=type.trim().toLowerCase();
    let hash=17;
    for(const c of p.id+'\0'+key)hash=Math.imul(hash,31)+c.charCodeAt(0);
    hash=Math.imul(hash^(hash>>>16),0x7feb352d);
    hash=Math.imul(hash^(hash>>>15),0x846ca68b);
    p.variant=(hash>>>0)/4294967296;
    p.radius=.155+.055*p.variant+Math.min(.075,Math.log2(p.neighbours.size+1)*.021);
    p.subtype=Math.floor(3*p.variant);
    p.material=p.group||/^(axiom|law|definition|principle|公理|定律|定义|原理)$/.test(key)?2:
        /^(theorem|equation|formula|model|定理|方程|公式|模型)$/.test(key)?1:0;
}
export const dockingDistance=p=>p.radius*9.4;
export function lens(c,w,h,shift=0,boost=0){
    const a=Math.sin(c.yaw),b=Math.cos(c.yaw),s=Math.sin(c.pitch),t=Math.cos(c.pitch);
    const m=Math.cos(c.roll),n=Math.sin(c.roll);
    const right=[b*m-a*s*n,t*n,-a*m-b*s*n],up=[-b*n-a*s*m,t*m,a*n-b*s*m];
    const back=[a*t,s,b*t],eye=c.at.map((v,k)=>v+c.d*back[k]);
    const cx=w/2+shift,r2=Math.max(cx,w-cx)**2+h*h/4;
    return {right,up,back,eye,f:Math.min(h*.97,w*1.12)*(1-.12*boost),w,h,cx,boost,r2,nearest2:Infinity};
}
export function project(view,body){
    const {right,up,back,eye,f,w,h}=view;
    const x=body.xyz[0]-eye[0],y=body.xyz[1]-eye[1],z=body.xyz[2]-eye[2];
    view.nearest2=Math.min(view.nearest2,x*x+y*y+z*z);
    const d=body.d=-(x*back[0]+y*back[1]+z*back[2]);
    const k=f/Math.max(.1,Math.abs(d));
    const u=k*(x*right[0]+y*right[1]+z*right[2]);
    const v=k*(x*up[0]+y*up[1]+z*up[2]);
    // Inverse of the full-frame lens in optics.mjs, in logical pixels.
    const bend=view.boost*.92;
    const distortion=bend?Math.sqrt((1+bend)/(1+bend*(u*u+v*v)/view.r2)):1;
    body.x=view.cx+u*distortion;
    body.y=h/2-v*distortion;
    body.rawRadius=k*body.radius;
    body.r=body.rawRadius*distortion;
    body.visible=d>.12&&body.x>-body.r&&body.y>-body.r&&body.x<w+body.r&&body.y<h+body.r;
}
// True proximity is stable during a turn in place. Orbit radius alone changes
// when the camera picks another destination, even if the eye hasn't moved.
export function skyExposure(view,fitDistance,center){
    const smooth=t=>t*t*(3-2*t);
    // Between widely separated fields, local density can remain zero even at
    // a high zoom level. Give the interior a low, steady ambient sky.
    const inside=clamp((1-distance(view.eye,center)/fitDistance)*1.45,0,1);
    const ambient=.13+.39*smooth(inside);
    const outer=clamp(fitDistance*.8,5,48);
    const local=clamp(Math.log(outer*outer/Math.max(view.nearest2,1))/(2*Math.log(outer/2.5)),0,1);
    return ambient+(1-ambient)*smooth(local);
}
export function bounds(nodes){
    const xyz=[0,0,0];
    for(const p of nodes)for(let k=0;k<3;k++)xyz[k]+=p.xyz[k]/nodes.length;
    let radius=1;
    for(const p of nodes)radius=Math.max(radius,distance(xyz,p.xyz)+p.radius);
    return {xyz,radius};
}
const ease=u=>u*u*u*(10+u*(6*u-15));
export function transit(start,end,t){
    const v=ease(clamp(t,0,1));
    // Recede just enough for both endpoints to be legible during the crossing.
    const arc=distance(start.at,end.at)*.4;
    return {...start,at:end.at.map((n,i)=>start.at[i]*(1-v)+n*v),
        d:start.d*(1-v)+end.d*v+arc*4*v*(1-v)};
}
// Normalized speed of the quintic transit. Both speed and acceleration vanish at each end.
export function boostAt(t,length){
    if(t<=0||t>=1)return 0;
    return 16*t*t*(1-t)*(1-t)*clamp(length/22,0,1);
}
// Rotate the camera basis through the short arc, with the eye fixed. This
// transports the horizon even over a pole, without interpolating Euler angles.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function orient(plan,t){
    const {axis,angle,back,right,eye,range,start,end}=plan;
    const a=angle*t,c=Math.cos(a),s=Math.sin(a);
    function rotate(v){
        const q=cross(axis,v),b=(1-c)*dot(axis,v);
        return v.map((x,i)=>c*x+q[i]*s+axis[i]*b);
    }
    const z=rotate(back),x=rotate(right);
    const yaw=Math.atan2(z[0],z[2]),pitch=Math.atan2(z[1],Math.hypot(z[0],z[2]));
    const roll=Math.atan2(dot(x,cross(z,[Math.cos(yaw),0,-Math.sin(yaw)])),
        x[0]*Math.cos(yaw)-x[2]*Math.sin(yaw));
    const d=start.d+(range-start.d)*t;
    return {yaw,pitch,roll,d,at:t===1?end.at:eye.map((v,i)=>v-d*z[i]),fit:false};
}
export function planCourse(start,end,raised=false,via=false){
    const {eye,right,up,back}=lens(start,1,1);
    const range=distance(eye,end.at);
    const dir=range>1e-7?eye.map((x,i)=>(x-end.at[i])/range):back;
    const axis=cross(back,dir),sin=Math.hypot(...axis),angle=Math.atan2(sin,dot(back,dir));
    const length=raised?distance(start.at,end.at)+Math.abs(end.d-start.d):Math.abs(range-end.d);
    const turn=raised||angle<1e-6?0:Math.min(1250,220+515*angle);
    const cruise=length<1e-6?0:clamp(650+246*Math.log1p(length),760,2350)*(via?.84:1);
    const plan={eye,right,back,axis:sin<1e-10?up:axis.map(v=>v/sin),angle,range,
        start,end,raised,length,turn,cruise,duration:turn+cruise};
    if(!raised)plan.aligned=orient(plan,1);
    return plan;
}
export function sampleCourse(plan,ms){
    const {turn,cruise,start,end,raised,length,range,aligned}=plan;
    if(ms<turn)return {camera:orient(plan,ease(ms/turn)),boost:0};
    const t=ms>=plan.duration?1:clamp((ms-turn)/cruise,0,1);
    // Constant increments of log range give a gentle approach over long distances.
    const d=t===1?end.d:Math.expm1(Math.log1p(range)+ease(t)*(Math.log1p(end.d)-Math.log1p(range)));
    const camera=raised?transit(start,end,t):{...aligned,d};
    camera.fit=false;
    return {camera,boost:boostAt(t,length)};
}
export function acquire(bodies,marks,x,y,prior,nav){
    let best,score=Infinity;
    function test(p,gap,margin){
        const sticky=nav&&p===prior;
        const rank=gap/(margin*(sticky?1.62:1))+(p.fieldMark?.08:0);
        if(rank<=1&&rank<score){best=p;score=rank;}
    }
    if(nav)for(const p of marks)if(p.shown){
        const dx=Math.abs(p.x-x),dy=Math.abs(y-p.y);
        test(p,Math.hypot(Math.max(0,dx-p.half),Math.max(0,dy-9)),25);
    }
    for(const p of bodies)if(p.visible){
        const dx=p.x-x,dy=p.y-y;
        if(Math.abs(dx)>p.r+35||Math.abs(dy)>p.r+35)continue;
        const gap=Math.hypot(dx,dy);
        if(gap<=p.r&&(!best||score>=0||p.d<best.d)){best=p;score=-1;}
        else test(p,gap-p.r,nav?18:6);
    }
    return best;
}
