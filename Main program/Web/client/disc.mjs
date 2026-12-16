import {esc,field} from './icons.mjs';
import {discProject} from './space.mjs';

const clamp=x=>Math.max(0,Math.min(1,x));
function ease(x){
    const t=clamp(x);
    return t*t*(3-2*t);
}

// Ease the transition across a factor of three in local spacing. A single
// large wheel notch used to cross the entire close-up range on dense maps.
export function skyBlend(z,density){
    return ease(Math.log(Math.min(.40,density)*z/.48)/Math.log(4));
}
// Screen overlap alone does not make two points neighbours.
export function observe(nodes,cam,w,h,size,selected,reserve,blend){
    const z=cam.z;
    const visible=n=>Math.abs(n.x*z+cam.x-w/2)<w*.5&&Math.abs(n.y*z+cam.y-h/2)<h*.5;
    let focus=selected;
    if(!focus||!visible(focus)){
        let best=Infinity;
        for(const n of nodes){
            const d=(n.x*z+cam.x-w/2)**2+(n.y*z+cam.y-h/2)**2;
            if(d<best){best=d;focus=n;}
        }
    }
    const unit=Math.max(180,Math.min(w*.4,h*.58)),home=field(focus);
    const span=unit*.64/z,near=[];
    for(const n of nodes){
        const direct=n===focus||focus.neighbours.has(n.id)||n.onPath||n.chosen;
        const dx=n.gx-focus.gx,dy=n.gy-focus.gy,dz=n.height-focus.height;
        const d2=(dx*dx+dy*dy+dz*dz)/(span*span);
        const same=field(n)===home;
        const weight=direct?1:1/(1+d2*(same?2:8));
        n.prominence=weight;
        n.rank=weight+(n===focus?4:direct?2:0)-.0001*Math.min(d2,1000);
        // A direct link earns a label, not a full-sized planet at any distance.
        const depth=Math.sqrt(n.perspective);
        const radius=n===focus ? .81 : direct ? .33+.25/(1+d2) : .096+.37*weight;
        n.magnitude=1+blend*(Math.max(.08,Math.min(n===focus ? .84 : .62,radius*depth))-1);
        n.remote=blend>.53&&weight<.42;
        if(visible(n)&&weight>.4)near.push(n);
    }
    near.sort((a,b)=>b.rank-a.rank);
    // Limit the guide count, not the number of knowledge nodes or links.
    const guides=near.slice(0,12);
    // Place the most important labels first. Draw away from the landing
    // point of the height guide and keep this decision during rotation.
    for(const n of guides){
        const r=n.baseSize*(n.chosen||n.onPath?1:size*n.magnitude);
        reserve(n.x*z,n.y*z,2*r,true,r);
    }
    const captions=new Map();
    for(const n of guides){
        const x=n.x*z,y=n.y*z;
        const half=n.font/2+(n.chosen?6:2),offset=n.baseSize+n.font/2+5;
        const width=n.labelWidth+(n.chosen?18:0);
        const prefer=n.dropY*z>8?-1:1;
        for(const side of [prefer,-prefer]){
            const cy=y+side*offset;
            if(cy+cam.y<half||cy+cam.y+half>h||!reserve(x,cy,width,false,half))continue;
            captions.set(n,side);
            break;
        }
        if(n===focus&&!captions.has(n))captions.set(n,prefer);
        const side=captions.get(n);
        if(side)reserve(x,y+side*offset,width,true,half);
    }
    return {blend,focus,home,guides,unit,captions,reserve,meters:new Map()};
}

const round=Math.round;
// Distribute samples across the whole list. A fixed stride can hide
// entire fields in libraries that interleave two or more subjects.
export function skySample(nodes){
    const count=2400;
    if(nodes.length<=count)return nodes;
    return Array.from({length:count},(_,i)=>{
        const jitter=(i*.61803398875)%1;
        return nodes[Math.floor((i+jitter)*nodes.length/count)];
    });
}
export function meterPath(n,z,roll){
    const dx=n.dropX*z,dy=n.dropY*z;
    return [`M0 0L${dx} ${dy}`,`translate(${dx} ${dy}) rotate(${roll*180/Math.PI})`];
}
const angle=cam=>cam.roll*180/Math.PI;
const stop=(offset,opacity)=>`<stop offset="${offset}" stop-color="currentColor" stop-opacity="${opacity}"/>`;

// A non-interactive sky of directions. Only off-screen members contribute
// light. Visible nodes retain their single precise, editable projection.
export function panorama(nodes,cam,w,h,basis,view,prefix,light,regions,reserve,lens){
    const {focus,blend,guides,unit,home}=view,{z}=cam;
    const c=Math.cos(cam.roll),s=Math.sin(cam.roll);
    const x0=focus.x*z+cam.x,y0=focus.y*z+cam.y;
    const ox=x0+focus.dropX*z,oy=y0+focus.dropY*z;
    const tilt=Math.cos(cam.pitch),slope=Math.sin(cam.pitch);
    const X=w*(.39+.22*clamp(ox/w)),Y=h*(.39+.22*clamp(oy/h));
    const haze=prefix+'-haze',orbit=angle(cam);
    const parts=[],glows=new Map();
    const background=light?'#eff4fd':'#050b1b';
    const rule=light?'#335372':'#bcdcff';
    parts.push(`<rect x="${-w*2}" y="${-h*2}" width="${w*5}" height="${h*5}" fill="${background}" opacity=".96"/>`);
    function mist(x,y,rx,ry,color,k){
        if(!glows.has(color)){
            const id=haze+glows.size;
            glows.set(color,id);
            parts.push(`<defs><radialGradient id="${id}" color="${color}">${stop(0,.42)}${stop(.46,.21)}${stop(1,0)}</radialGradient></defs>`);
        }
        parts.push(`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${orbit} ${x} ${y})" fill="url(#${glows.get(color)})" opacity="${k}"/>`);
    }
    if(regions){
        mist(X,Y,w*1.1,Math.max(135,h*(.28+.46*tilt)),focus.color,.24);
        mist(X,Y,w*.87,Math.max(56,h*(.08+.32*tilt)),focus.color,.16);
        for(const n of guides){
            const r=n===focus?92:31;
            mist(round(n.x*z+cam.x),round(n.y*z+cam.y),r,r,n.color,n===focus ? .78:.36);
        }
    }
    const yaw=Math.cos(cam.yaw),sin=Math.sin(cam.yaw);
    const fields=new Map();
    for(const [i,n] of nodes.entries()){
        const u=n.x*z+cam.x,v=n.y*z+cam.y;
        const outside=Math.max(-u,u-w,-v,v-h);
        const name=field(n);
        // The uncompressed central view is the only source of hit targets.
        if(outside<0&&!n.remote)continue;
        let group=fields.get(name);
        if(!group)fields.set(name,group={name,color:n.color,x:0,y:0,count:0,stars:['','','','']});
        let x=u,y=v;
        if(outside>=0){
            const dx=n.gx-focus.gx,dy=n.gy-focus.gy;
            const d=Math.sqrt(dx*dx+dy*dy+(n.height-focus.height)**2);
            if(!d)continue;
            // Preserve bearings. Less foreshortening for context than for
            // the working plane keeps distant arms legible near the horizon.
            const r=1/(.8*d+unit*.41);
            const U=(dx*yaw-dy*sin)*r*w*.48;
            const V=((dx*sin+dy*yaw)*(.34+.66*tilt)-slope*n.height*2)*r*h*.45;
            x=X+c*U-s*V;y=Y+s*U+c*V;
            const tier=outside<35?0:outside<85?1:i%11===0?3:i%3===0?2:1;
            group.stars[tier]+='M'+round(x)+' '+round(y)+'h.01';
        }
        group.x+=x;group.y+=y;group.count++;
    }
    const groups=[...fields.values()].filter(g=>g.count).sort((a,b)=>b.count-a.count);
    let named=0;
    for(const g of groups){
        const x=round(g.x/g.count),y=round(g.y/g.count);
        const width=Math.min(210,55+Math.sqrt(g.count)*6);
        if(regions&&g.count>1&&glows.size<36)mist(x,y,width,width*(.31+.46*tilt),g.color,.31*Math.min(1,g.count/15));
        if(g.stars[3])parts.push(`<path d="${g.stars[3]}" fill="none" stroke="${g.color}" stroke-linecap="round" stroke-width="6" opacity=".095"/>`);
        for(const [i,path] of g.stars.entries())if(path)
            parts.push(`<path d="${path}" fill="none" stroke="${g.color}" stroke-linecap="round" stroke-width="${.88+Math.max(0,i-1)*.66}" opacity="${.16+.21*i}"/>`);
        if(g.count<2||g.name===home||named>=7)continue;
        const name=Array.from(g.name).slice(0,22).join('');
        const len=14+Array.from(name).length*10;
        if(len>w-30)continue;
        const tx=Math.min(w-12-len/2,Math.max(12+len/2,x));
        for(const ty of [y-39,y+45,y-66,y+72]){
            if(ty<28||ty>h-12||!reserve(tx-cam.x,ty-cam.y,len,false,11))continue;
            reserve(tx-cam.x,ty-cam.y,len,true,11);
            parts.push(`<text class="sky-field" x="${tx}" y="${ty}" text-anchor="middle" fill="${rule}" stroke="${background}" stroke-width="4" paint-order="stroke fill">${esc(name)}</text>`);
            named++;break;
        }
    }
    if(cam.pitch>.15){
        const a=ease((cam.pitch-.15)/.55);
        parts.push(`<g class="equator" stroke="${rule}" fill="none" opacity="${a}">`);
        const p={};
        for(const f of [.22,.55,1,1.6]){
            let path='';
            for(let i=0;i<64;i++){
                const t=i*Math.PI/32,r=f*unit/z;
                discProject(p,basis,lens,focus.gx+r*Math.cos(t),focus.gy+r*Math.sin(t),0,w/2,h/2);
                path+=(i?'L':'M')+round(cam.x+z*p.x)+' '+round(cam.y+z*p.y);
            }
            parts.push(`<path d="${path}Z" opacity="${.33-.11*f}" stroke-dasharray="${f===.55?'none':'3 6'}"/>`);
        }
        parts.push('</g>');
        for(const n of guides){
            const x=n.x*z+cam.x,y=n.y*z+cam.y;
            const dx=n.dropX*z,dy=n.dropY*z;
            if(dx*dx+dy*dy<17**2)continue;
            const color=light?'#344a72':n.color;
            view.meters.set(n,null);
            const [line,foot]=meterPath(n,z,cam.roll);
            parts.push(`<g class="altimeter" transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="1.25" opacity="${a*(n===focus ? 1:.84)}">
                <path d="${line}" stroke-dasharray="3 3"/>
                <ellipse transform="${foot}" rx="6" ry="${Math.max(1.6,6*tilt)}"/></g>`);
        }
    }
    return `<g opacity="${blend}">${parts.join('')}</g>`;
}
