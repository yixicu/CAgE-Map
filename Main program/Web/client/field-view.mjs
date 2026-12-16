import {field,esc} from './icons.mjs';
import {config,L} from './preferences.mjs';

// Group drawing commands, not graph records. A drag then transforms three SVG
// groups per participating field. Only edges that cross fields need new paths.
export function regionsFor(nodes){
    const groups=new Map();
    for(const n of nodes){
        const name=field(n);
        if(!groups.has(name))groups.set(name,{name,color:n.color,index:groups.size,nodes:[]});
        n.zone=groups.get(name);
        n.zone.nodes.push(n);
    }
    return groups;
}
export function batches(items,markup,zone){
    if(!items.length||!zone(items[0])&&!items[0].a?.zone)return markup.join('');
    const buckets=new Map();
    for(let i=0;i<items.length;i++){
        const group=zone(items[i]);
        if(!buckets.has(group))buckets.set(group,[]);
        buckets.get(group).push(markup[i]);
    }
    return [...buckets].map(([g,row])=>g?`<g data-zone="${g.index}">${row.join('')}</g>`:row.join('')).join('');
}

// Each neck has two smooth shoulders. The broadest contours are faintest,
// so the tint merges with the existing washes without a blur filter.
const feather=Array.from({length:10},(_,i)=>[.24+.105*i,(.073*(1-(i/10)**1.65)).toFixed(3)]);
function geometry(a,b,count) {
    const x=b.x-a.x,y=b.y-a.y,d=Math.hypot(x,y);
    const angle=Math.atan2(y,x)*180/Math.PI;
    const r=Math.min(d*.34,a.r*.75),s=Math.min(d*.34,b.r*.75);
    const neck=Math.min(Math.min(r,s)*.72,11+3.8*Math.sqrt(count));
    const c=d*.5;
    const shape=`M0 ${-r} C${c*.55} ${-r} ${c*.5} ${-neck} ${c} ${-neck}
      S${d-c*.55} ${-s} ${d} ${-s} V${s} C${d-c*.55} ${s} ${c*1.5} ${neck} ${c} ${neck}
      S${c*.55} ${r} 0 ${r}Z`;
    return {shape,angle,d,c};
}
function channel(a,b,count,id){
    const {shape,angle,d,c}=geometry(a,b,count);
    return `<g class="current" transform="translate(${a.x},${a.y}) rotate(${angle})">
        <defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="${d}">
        <stop stop-color="${a.color}" stop-opacity="0"/><stop offset=".32" stop-color="${a.color}"/>
        <stop offset=".68" stop-color="${b.color}"/><stop offset="1" stop-color="${b.color}" stop-opacity="0"/></linearGradient>
        <path id="${id}-neck" d="${shape}" fill="url(#${id})"/></defs>
        ${feather.map(([scale,alpha])=>`<use href="#${id}-neck" opacity="${alpha}" transform="scale(1,${scale})"/>`).join('')}
        ${config.arrows?`<path class="drift" transform="translate(${c},0)" d="M-6 -4L-2 0L-6 4M0 -4L4 0L0 4"/>`:''}</g>`;
}
export function overview(model,z,prefix,selected){
    const groups=model.zones,bands=[],labels=[],reserved=[],links=[];
    for(const g of groups.values()){
        const count=g.nodes.length;
        g.x=g.nodes.reduce((s,n)=>s+n.x,0)*z/count;
        g.y=g.nodes.reduce((s,n)=>s+n.y,0)*z/count;
        const rr=g.nodes.reduce((s,n)=>s+(n.x*z-g.x)**2+(n.y*z-g.y)**2,0);
        g.r=Math.max(17,Math.min(18*Math.sqrt(count),Math.sqrt(2*rr/count)));
    }
    if(selected)reserved.push({x:selected.x*z,y:selected.y*z+22,w:selected.labelWidth/2+14});
    for(const {from,to,count} of model.current.channels){
        const a=groups.get(from),b=groups.get(to);
        if(!a||!b||Math.hypot(b.x-a.x,b.y-a.y)<54)continue;
        bands.push(channel(a,b,count,prefix+'-current-'+bands.length));
        links.push({a,b,count});
        reserved.push({x:(a.x+b.x)/2,y:(a.y+b.y)/2,w:11});
    }
    const hint=L('Drag to move field · Arrow keys to nudge','拖动领域 · 方向键微调');
    for(const g of [...groups.values()].sort((a,b)=>b.nodes.length-a.nodes.length)){
        const {x,y,name,color,index}=g;
        if(g.nodes.length<4||labels.length>=28)break;
        const title=Array.from(name).length>32?Array.from(name).slice(0,32).join('')+'…':name;
        const w=Array.from(title).reduce((v,c)=>v+(c.charCodeAt(0)>255?6.8:3.75),7);
        const dy=[0,-19,19,-38,38].find(offset=>!reserved.some(r=>Math.abs(x-r.x)<w+r.w&&Math.abs(y+offset-r.y)<22));
        if(dy===undefined)continue;
        reserved.push({x,y:y+dy,w});
        labels.push(`<g class="field-grip" data-field="${index}" tabindex="0" role="group" aria-label="${esc(name)} · ${hint}" style="--tone:${color}">
          <title>${esc(name)} · ${hint}</title>
          <rect x="${x-w}" y="${y+dy-11}" width="${2*w}" height="22" rx="8"/>
          <text class="field-title" x="${x}" y="${y+dy}">${esc(title)}</text></g>`);
    }
    return {bands:bands.join(''),labels:labels.join(''),links};
}

// Stretch along the motion vector and contract across it. Determinant one
// keeps the apparent area of a field constant during a pull.
export function deformation(g,dx,dy,x,y,amount){
    const length=Math.hypot(x,y)||1,u=x/length,v=y/length;
    const stretch=x||y?1+amount:1,across=1/stretch,k=stretch-across;
    const a=across+k*u*u,b=k*u*v,c=across+k*v*v;
    return {a,b,c,x:g.x+dx,y:g.y+dy,r:g.r,tx:dx+(1-a)*g.x-b*g.y,ty:dy-b*g.x+(1-c)*g.y};
}

// A trimmed support polygon follows elongated fields without treating a stray
// pin as a wall. Its twelve projection intervals are fixed for one gesture.
const axes=Array.from({length:12},(_,i)=>[Math.cos(i*Math.PI/12),Math.sin(i*Math.PI/12)]);
export function fieldPressure(groups,anchor,z){
    const bodies=groups.map(g=>{
        const trim=Math.floor(g.nodes.length*.018);
        const ranges=axes.map(([u,v])=>{
            const a=g.nodes.map(n=>z*(u*n.x+v*n.y)).sort((x,y)=>x-y);
            return [a[trim]-3,a[a.length-1-trim]+3];
        });
        return {g,ranges,weight:Math.sqrt(g.nodes.length)*(g===anchor ? .46 : 1)};
    });
    // Intersect the time intervals of overlap along all axes. Even a single
    // pointer jump across an entire field must encounter its near side first.
    function contact(a,b,dx,dy){
        let enter=-Infinity,exit=Infinity,closest=-Infinity,hit,normal;
        for(let i=0;i<axes.length;i++){
            const [u,v]=axes[i],speed=u*dx+v*dy;
            const [l,r]=a.ranges[i],[lo,hi]=b.ranges[i];
            const left=lo-r,right=l-hi;
            if(left>closest){closest=left;normal=[u,v];}
            if(right>closest){closest=right;normal=[-u,-v];}
            if(Math.abs(speed)<1e-7){
                if(left>0||right>0)return;
                continue;
            }
            const start=(speed>0?left:-right)/speed;
            if(start>enter){enter=start;hit=speed>0?[u,v]:[-u,-v];}
            exit=Math.min(exit,(speed>0?-right:left)/speed);
            if(enter>exit||enter>=1||exit<=0)return;
        }
        // Pre-existing overlap may shrink freely. Never move bodies merely
        // because a saved layout started with touching boundaries.
        const [x,y]=closest<=0?normal:hit;
        const depth=(x*dx+y*dy)*(1-Math.max(0,enter));
        if(depth>.01)return {x:x*depth,y:y*depth};
    }
    return (dx,dy)=>{
        const shifts=new Map([[anchor,{dx,dy}]]);
        const zero={dx:0,dy:0};
        for(let pass=0;pass<18;pass++){
            let changed=false;
            for(const a of bodies){
                const p=shifts.get(a.g);
                if(!p)continue;
                for(const b of bodies){
                    if(a===b||b.g.index<a.g.index&&shifts.has(b.g))continue;
                    const q=shifts.get(b.g)??zero;
                    const push=contact(a,b,p.dx-q.dx,p.dy-q.dy);
                    if(!push)continue;
                    const k=b.weight/(a.weight+b.weight);
                    p.dx-=k*push.x;p.dy-=k*push.y;
                    shifts.set(b.g,{dx:q.dx+(1-k)*push.x,dy:q.dy+(1-k)*push.y});
                    changed=true;
                }
            }
            if(!changed)break;
        }
        return shifts;
    };
}

export function fieldMotion(model,world,anchor,z,updateEdge,rigid,preview){
    const groups=[...model.zones.values()];
    const solve=fieldPressure(groups,anchor,z);
    const layers=groups.map(()=>[]);
    if(!preview)for(const el of world.querySelectorAll('[data-zone]')){
        layers[el.dataset.zone].push({el,unit:el.closest('.tints')?z:1});
    }
    const headings=groups.map(()=>null);
    for(const el of world.querySelectorAll('[data-field]'))headings[el.dataset.field]=el;
    const currents=[...world.querySelectorAll('.current')].map((el,i)=>({
        ...model.channels[i],el,neck:el.querySelector('defs path'),gradient:el.querySelector('linearGradient'),arrow:el.querySelector('.drift')
    }));
    const bridges=preview?[]:model.edges.filter(e=>e.a.zone!==e.b.zone);
    const pose=new Map(),close=new Set();
    for(const {a,b} of currents){
        if(a===anchor)close.add(b);
        if(b===anchor)close.add(a);
    }
    const endpoint=n=>{
        const p=pose.get(n.zone),x=n.x*z,y=n.y*z;
        return p?[p.a*x+p.b*y+p.tx,p.b*x+p.c*y+p.ty]:[x,y];
    };
    let x=0,y=0,solution,tailX=0,tailY=0,last=0,raf,done,released;
    function paint(now){
        raf=0;
        solution??=solve(x,y);
        const {dx,dy}=solution.get(anchor);
        const decay=Math.exp(-Math.min(70,now-last||16)/82);
        last=now;
        const fade=done?Math.max(0,1-(now-released)/210)**2:1;
        if(done&&!fade)return done();
        if(rigid){tailX=dx;tailY=dy;}
        const vx=dx-tailX,vy=dy-tailY,speed=Math.hypot(vx,vy);
        const pull=Math.min(1,Math.hypot(dx,dy)/55)*fade;
        const pressure=Math.hypot(x-dx,y-dy);
        const squash=rigid?0:Math.min(.075,pressure/(anchor.r+80)*.45)*fade;
        const active=pressure?deformation(anchor,dx,dy,x-dx,y-dy,-squash):
            deformation(anchor,dx,dy,vx,vy,Math.min(.085,speed/(anchor.r+80)*.6)*fade);
        const changed=new Set(pose.keys());
        pose.clear();pose.set(anchor,active);
        for(const g of groups){
            if(g===anchor)continue;
            const offset=solution.get(g);
            if(offset){
                pose.set(g,deformation(g,offset.dx,offset.dy,offset.dx,offset.dy,-squash*.75));
                continue;
            }
            if(rigid)continue;
            const x=active.x-g.x,y=active.y-g.y,d=Math.hypot(x,y)||1;
            const gap=d-anchor.r-g.r;
            const reach=close.has(g)?145:84;
            if(gap>=reach)continue;
            const influence=pull*(1-Math.max(0,gap)/reach)**2;
            const shift=influence*Math.max(0,Math.min(close.has(g)?8:4,gap*.18));
            pose.set(g,deformation(g,x/d*shift,y/d*shift,x,y,Math.min(influence*.055,shift/g.r)));
        }
        preview?.(pose);
        for(const g of pose.keys())changed.add(g);
        for(const g of changed){
            const p=pose.get(g);
            for(const {el,unit} of layers[g.index]){
                if(p)el.setAttribute('transform',`matrix(${p.a} ${p.b} ${p.b} ${p.c} ${p.tx/unit} ${p.ty/unit})`);
                else el.removeAttribute('transform');
            }
            const label=headings[g.index];
            if(label)label.setAttribute('transform',p?`translate(${p.x-g.x} ${p.y-g.y})`:'');
        }
        for(const e of bridges)if(changed.has(e.a.zone)||changed.has(e.b.zone))updateEdge(e,endpoint);
        for(const {a,b,count,el,neck,gradient,arrow} of currents){
            if(!changed.has(a)&&!changed.has(b))continue;
            const from=pose.get(a)||a,to=pose.get(b)||b;
            const {shape,angle,d,c}=geometry(from,to,count);
            el.setAttribute('transform',`translate(${from.x} ${from.y}) rotate(${angle})`);
            el.setAttribute('opacity',Math.max(0,Math.min(1,(d-24)/30)));
            neck.setAttribute('d',shape);
            gradient.setAttribute('x2',d);
            arrow?.setAttribute('transform',`translate(${c} 0)`);
        }
        tailX=dx-vx*decay;tailY=dy-vy*decay;
        if(done||speed>.45)raf=requestAnimationFrame(paint);
    }
    headings[anchor.index]?.classList.add('moving');
    return {
        move(u,v){
            if(u!==x||v!==y){x=u;y=v;solution=null;}
            if(!raf)raf=requestAnimationFrame(paint);
        },
        offsets(){return solution??=solve(x,y);},
        release(finish){
            if(rigid)return finish();
            released=performance.now();done=finish;
            if(!raf)raf=requestAnimationFrame(paint);
        },
        clear(){
            cancelAnimationFrame(raf);
            for(const g of pose.keys())for(const {el} of layers[g.index])el.removeAttribute('transform');
        }
    };
}
