import {esc,kind,field,secondary} from './icons.mjs';
import {isPicture} from './artwork.mjs';
import {L,config} from './preferences.mjs';
import {glyph,shapeOf,geodesic,neutral,turn,compose,rotate,face,tween,globeDrag,project,unproject} from './space.mjs';
import {addRelief} from './relief.mjs';
import {relationColor,scene,place,resetFrame,spacingScale} from './layout.mjs';
import {areaSelection} from './selection.mjs';
import {contextMenu} from './context.mjs';

const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
function caption(n,limit) {
    const suffix=n.group?.members.length>1?' +'+(n.group.members.length-1):'';
    const name=Array.from(suffix?n.title.slice(0,-suffix.length):n.title);
    return name.length>limit?name.slice(0,limit).join('')+'…'+suffix:n.title;
}
// All lengths below are in screen pixels. Only the coordinates follow the
// camera. The same curve drives its visible stroke, hit area and arrowheads.
function arrow(e,px,py,sx,sy) {
    const scale=(e.direct?5:4.2)/(Math.hypot(sx,sy)||1),tx=sx*scale,ty=sy*scale;
    return `M${px+tx} ${py+ty}L${px-tx-.76*ty} ${py-ty+.76*tx}L${px-tx+.76*ty} ${py-ty-.76*tx}Z`;
}
function surfaceTrace(e,z) {
    const {a,b}=e,r=a.radius*z;
    const ox=a.x*z-a.view[0]*r,oy=a.y*z-a.view[1]*r;
    const path=geodesic(a.view,b.view,e.lane*Math.sqrt(z),r);
    const lengths=[0];
    let total=0;
    for (let i=1;i<path.length;i++) {
        const [x,y]=path[i-1];
        total+=Math.hypot(path[i][0]-x,path[i][1]-y);
        lengths.push(total);
    }
    const start=a.r+2,end=total-b.r-2;
    if (start>=end) return ['',''];
    let line='',arrows='';
    const segments=Math.min(128,Math.max(2,Math.ceil(total*config.arrows/20500)));
    let next=1;
    for (let i=1;i<path.length;i++) {
        const lo=lengths[i-1],hi=lengths[i];
        if (hi<=start||lo>=end||lo===hi) continue;
        const [x,y]=path[i-1],dx=path[i][0]-x,dy=path[i][1]-y;
        const at=d=>[ox+x+dx*(d-lo)/(hi-lo),oy+y+dy*(d-lo)/(hi-lo)];
        if (!line) line='M'+at(start);
        line+='L'+at(Math.min(hi,end));
        while (config.arrows&&next<segments) {
            const d=start+(end-start)*next/segments;
            if (d>hi) break;
            arrows+=arrow(e,...at(d),dx,dy);
            next++;
        }
    }
    return [line,arrows];
}
function trace(e,z) {
    const a=e.a,b=e.b;
    const ax=a.x*z,ay=a.y*z,bx=b.x*z,by=b.y*z;
    if (a===b) {
        // A group may have internal contacts. Bend its loop towards the globe's interior.
        const theta=a.view?Math.atan2(-a.view[0],a.view[1]):0;
        const c=Math.cos(theta),s=Math.sin(theta);
        const at=(x,y)=>[ax+x*c-(y-a.r)*s,ay+x*s+(y-a.r)*c];
        return [`M${at(-8,0)} C${at(-43,-46)} ${at(43,-46)} ${at(8,0)}`,
            config.arrows?arrow(e,...at(0,-34.5),c,s):''];
    }
    if (a.view&&b.view) return surfaceTrace(e,z);
    const dx=bx-ax,dy=by-ay,d=Math.hypot(dx,dy)||1;
    if (d<a.r+b.r+5) return ['',''];
    const bend=e.bend*Math.sqrt(z);
    let x=(ax+bx)/2-dy/d*bend,y=(ay+by)/2+dx/d*bend;
    if (e.lifted) y-=Math.min(100,d*.23)*Math.sqrt(z);
    const f=(a.r+2)/(Math.hypot(x-ax,y-ay)||1),t=(b.r+2)/(Math.hypot(x-bx,y-by)||1);
    const x0=ax+(x-ax)*f,y0=ay+(y-ay)*f,x1=bx+(x-bx)*t,y1=by+(y-by)*t;
    const line=`M${x0},${y0} Q${x},${y} ${x1},${y1}`;
    const segments=Math.min(128,Math.max(2,Math.ceil(d*config.arrows/20500)));
    let arrows='';
    for (let i=1;config.arrows&&i<segments;i++) {
        const u=i/segments,v=1-u;
        const px=v*v*x0+2*u*v*x+u*u*x1,py=v*v*y0+2*u*v*y+u*u*y1;
        const sx=v*(x-x0)+u*(x1-x),sy=v*(y-y0)+u*(y1-y);
        arrows+=arrow(e,px,py,sx,sy);
    }
    return [line,arrows];
}

function washes(nodes,prefix) {
    // Limit each halo to the closest other field. A stray pin or a long
    // branch cannot stretch the background across unrelated territory.
    const colors=new Map();
    const row=nodes.map(n=>{
        const key=field(n);
        if(!colors.has(key))colors.set(key,{id:prefix+'-wash-'+colors.size,color:n.color});
        return {n,key,id:colors.get(key).id};
    });
    const gradients=[...colors.values()].map(({id,color})=>`<radialGradient id="${id}">
        <stop stop-color="${color}" stop-opacity=".19"/>
        <stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`);
    return gradients.join('')+row.map(({n,key,id})=>{
        let near=120**2,foreign=Infinity,density=0;
        for(const other of row)if(n!==other.n){
            const d=(n.x-other.n.x)**2+(n.y-other.n.y)**2;
            if(other.key===key){
                near=Math.min(near,d);
                density+=Math.max(0,1-d/112**2);
            }
            else foreign=Math.min(foreign,d);
        }
        const r=Math.min(Math.sqrt(foreign),Math.max(96,1.65*Math.sqrt(near)));
        return `<circle cx="${n.x}" cy="${n.y}" r="${r}" opacity="${1/(1+.23*density)}" fill="url(#${id})"/>`;
    }).join('');
}
function globeGrid(q,r,cx,cy) {
    let path='';
    function arc(sample) {
        let visible=false;
        for (let i=0;i<=60;i++) {
            const [x,y,z]=rotate(q,sample(Math.PI*i/30));
            if (z>=0) path+=(visible?'L':'M')+(cx+x*r).toFixed(1)+' '+(cy+y*r).toFixed(1);
            visible=z>=0;
        }
    }
    for (let i=0;i<6;i++) {
        const a=i*Math.PI/6;
        arc(t=>[Math.cos(a)*Math.cos(t),Math.sin(t),Math.sin(a)*Math.cos(t)]);
    }
    for (let i=-2;i<=2;i++) {
        const a=i*Math.PI/6;
        arc(t=>[Math.cos(t)*Math.cos(a),Math.sin(a),Math.sin(t)*Math.cos(a)]);
    }
    return `<circle class="disc" cx="${cx}" cy="${cy}" r="${r}"/><path d="${path}"/>`;
}
export function network(root,actions) {
    const {visit,inspect,choose,connect,hide}=actions;
    let data,settings,model,names,tint,w,h,drag,cam,pins,pinKey,world,regions,mini,frame,lit,runner;
    let mode,tab,ratio,bw,bh,radius,bounds,mousePointer,usedChord=false;
    const fitPadding=16;
    const area=visit?areaSelection(root):null;
    const menu=visit?contextMenu({...actions,fit,dragLink}):null;
    const active=n=>n.id===settings.selected||n.group?.members.includes(settings.selected);
    const selected=()=>model.nodes.find(n=>settings.route?n.id===settings.route.ids[0]:active(n)&&!n.upper);
    const point=(evt,svg=root.querySelector('.board'))=>new DOMPoint(evt.clientX,evt.clientY).matrixTransform(svg.getScreenCTM().inverse());
    function updateEdge(e) {
        const [line,arrows]=trace(e,cam.z);
        e.el.children[1].setAttribute('d',line);
        e.el.children[2].setAttribute('d',arrows);
        e.el.children[3].setAttribute('d',line);
    }
    function projectScene() {
        const {nodes,edges,relief}=model;
        let guides='',stems='';
        bw=Math.min(w,h*ratio);bh=bw/ratio;
        if (mode==='sphere') {
            radius=Math.max(30,Math.min(w,h)*.45*spacingScale());
            guides=globeGrid(cam.q,radius,w/2,h/2);
            for (const n of nodes) {
                n.view=rotate(cam.q,n.unit);
                n.radius=radius;
                n.x=w/2+n.view[0]*radius;n.y=h/2+n.view[1]*radius;
                const rear=n.view[2]<0;
                if (n.rear!==rear) {
                    n.rear=rear;
                    n.el.classList.toggle('rear',rear);
                    world.querySelector(rear?'.back-points':'.front-points').append(n.el);
                }
            }
            for (const e of edges) {
                e.el.classList.toggle('rear',e.a.rear&&e.b.rear);
                e.el.classList.toggle('horizon',e.a.rear!==e.b.rear);
            }
        } else if (mode==='strata') {
            const levels=[0,...(relief?.levels??[])];
            const rise=relief?h*(levels.length>2?.65:.56)*config.altitude/100:0;
            const extent=(Math.abs(Math.cos(cam.yaw))*bw+Math.abs(Math.sin(cam.yaw))*bh)/w;
            const size=.92/Math.max(1,extent);
            bw*=size;bh*=size;
            const at=(u,v,i)=>{
                const z=rise*(i/Math.max(1,levels.length-1)-.5);
                const [x,y]=project([(u-.5)*bw,(v-.5)*bh,z],cam.yaw,cam.pitch);
                return [w/2+x,h/2+y];
            };
            for(const p of relief?.places??[]){
                p.u=p.average('u')+p.offsetU;
                p.v=p.average('v')+p.offsetV;
            }
            for (const n of nodes) [n.x,n.y]=at(n.u,n.v,levels.indexOf(n.upper||0));
            const deck=spacingScale()/2;
            levels.forEach((level,i)=>{
                const outline=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>at(.5+u*deck,.5+v*deck,i));
                const [x,y]=outline.reduce((a,b)=>a[0]<b[0]?a:b);
                guides+=`<path class="deck ${i?'upper':''}" d="M${outline.join('L')}Z"/><text x="${x+12}" y="${y-9}">L${level}</text>`;
            });
            for (const n of relief?.places??[]) {
                stems+=`<path class="stem ${active(n)?'pinned':''}" d="${n.base.map(b=>`M${b.x} ${b.y}L${n.x} ${n.y}`).join('')}"/>`;
            }
        } else {
            for (const n of nodes) {n.x=w/2+(n.u-.5)*bw;n.y=h/2+(n.v-.5)*bh;}
        }
        regions.querySelector('.guides').innerHTML=guides;
        regions.querySelector('.stems').innerHTML=stems;
        regions.querySelector('.tints').innerHTML=config.regions?washes(nodes.filter(n=>!n.rear&&!n.upper),root.id):'';
        const xs=nodes.map(n=>n.x),ys=nodes.map(n=>n.y);
        if(mode==='sphere'){xs.push(w/2-radius,w/2+radius);ys.push(h/2-radius,h/2+radius);}
        const left=Math.min(0,Math.min(...xs)-42),top=Math.min(0,Math.min(...ys)-32);
        const right=Math.max(w,Math.max(...xs)+42),bottom=Math.max(h,Math.max(...ys)+44);
        bounds={left,top,right,bottom};
        mini?.querySelector('svg').setAttribute('viewBox',[left,top,right-left,bottom-top].join(' '));
        if (mini) mini.querySelectorAll('circle').forEach((el,i)=>{
            el.setAttribute('cx',nodes[i].x);
            el.setAttribute('cy',nodes[i].y);
        });
    }
    function position(reflow=false) {
        if (!world||!cam) return;
        world.setAttribute('transform',`translate(${cam.x} ${cam.y})`);
        if (reflow) {
            const z=cam.z;
            area?.scale(z);
            regions.setAttribute('transform','scale('+z+')');
            const placed=[];
            const priority=n=>active(n)?4:n.onPath?3:n.upper?2:n.rear?0:1;
            for (const n of model.nodes.slice().sort((a,b)=>priority(b)-priority(a))) {
                const x=n.x*z,y=n.y*z;
                n.el.setAttribute('transform',`translate(${x} ${y})`);
                const hide=!n.onPath&&(!active(n)||n.upper)&&(n.rear||
                    placed.some(p=>Math.abs(x-p.x)<(p.labelWidth+n.labelWidth)/2+6&&Math.abs(y-p.y)<39));
                n.el.classList.toggle('crowded',!!hide);
                if (!hide) placed.push({x,y,labelWidth:n.labelWidth});
            }
            for (const e of model.edges) updateEdge(e);
            world.classList.toggle('overview',z<.7||model.edges.length>350);
            const out=root.parentElement.querySelector('#zoom');
            if (out) out.textContent=Math.round(z*100)+'%';
        }
        if (runner) placeTitle();
        if (mini) {
            mini.hidden=cam.x+bounds.left*cam.z>=-fitPadding&&cam.y+bounds.top*cam.z>=-fitPadding&&
                cam.x+bounds.right*cam.z<=w+fitPadding&&cam.y+bounds.bottom*cam.z<=h+fitPadding;
            const rect=mini.querySelector('rect');
            for (const [k,v] of Object.entries({x:-cam.x,y:-cam.y,width:w,height:h})) rect.setAttribute(k,v/cam.z);
        }
    }
    function center(animate=false) {
        cancelAnimationFrame(frame);
        const n=selected(),from={...cam};
        const faceNode=mode==='sphere'&&n;
        const next=faceNode?face(cam.q,n.unit):cam.q;
        let z=cam.z;
        if (n&&model.relief&&!cam.manualZoom) {
            const units=model.relief.places.filter(p=>p.base.includes(n));
            const extent=k=>Math.max(1,...units.map(p=>Math.abs(p[k]-n[k])));
            z=clamp(Math.min((w/2-55)/extent('x'),(h/2-55)/extent('y')),.48,1);
        }
        if (settings.route&&mode==='sphere') z=1;
        const x=w/2-(faceNode?w/2:n?.x??w/2)*z;
        const y=h/2-(faceNode?h/2:n?.y??h/2)*z;
        const start=performance.now();
        cam.centered=true;
        function move(t) {
            cam.z=from.z+(z-from.z)*t;
            cam.x=from.x+(x-from.x)*t;
            cam.y=from.y+(y-from.y)*t;
            if (faceNode) {cam.q=tween(from.q,next,t);projectScene();}
            position(t===1||t===0||faceNode||z!==from.z);
        }
        if (settings.route&&mode!=='sphere') {
            const path=model.nodes.filter(n=>n.onPath);
            const bounds=k=>[Math.min(...path.map(n=>n[k])),Math.max(...path.map(n=>n[k]))];
            const [left,right]=bounds('x'),[top,bottom]=bounds('y');
            cam.z=Math.max(.025,Math.min(1,(w-108)/(right-left||1),(h-145)/(bottom-top||1)));
            cam.x=(w-(left+right)*cam.z)/2;
            cam.y=(h-(top+bottom)*cam.z)/2-23;
            position(true);
            return;
        }
        if (animate&&n&&!matchMedia('(prefers-reduced-motion: reduce)').matches) {
            move(0);
            const step=now=>{
                const t=clamp((now-start)/200,0,1);
                move(1-(1-t)**3);
                if (t<1) frame=requestAnimationFrame(step);
            };
            frame=requestAnimationFrame(step);
        } else move(1);
    }
    function fit() {
        if (!world) return;
        cancelAnimationFrame(frame);
        cam.z=1;cam.manualZoom=false;
        if(!area?.tool){
            cam.yaw=-.09;cam.pitch=cam.layers>1?1.18:.98;
            cam.q=mode==='sphere'&&selected()?face(neutral,selected().unit):neutral;
        }
        projectScene();
        if (settings.route) return center();
        // Fit the whole surface. The separate focus command follows the selection.
        const {left,top,right,bottom}=bounds;
        const expand=right-left>w+fitPadding||bottom-top>h+fitPadding;
        cam.z=expand?Math.min(1,Math.max(1,w-110)/(right-left),Math.max(1,h-96)/(bottom-top)):1;
        // The small padding allowance must not shift a frame that already fits.
        cam.x=expand?(w-(left+right)*cam.z)/2:0;
        cam.y=expand?(h-(top+bottom)*cam.z)/2:0;
        cam.centered=false;
        position(true);
    }
    function zoom(factor,x=w/2,y=h/2) {
        if (!cam||!world) return;
        menu?.close();
        cancelAnimationFrame(frame);
        cam.centered=false;
        cam.manualZoom=true;
        const prev=cam.z;
        cam.z=clamp(prev*factor,.025,6);
        cam.x=x-(x-cam.x)*cam.z/prev;
        cam.y=y-(y-cam.y)*cam.z/prev;
        frame=requestAnimationFrame(()=>position(true));
    }
    // This is an annotation of the projected points. Never touch forces, arcs or camera.
    let lead;
    function hint(item) {
        if (!item&&!lead) return;
        lead=item;
        root.querySelectorAll('.signal-mark').forEach(el=>el.remove());
        if (!lead||!model) return;
        const marked=[];
        for (const [side,unit] of [['source',lead.source],['target',lead.target]]) {
            const members=new Set(unit.members);
            const group=unit.round&&model.nodes.find(n=>n.group&&n.id===unit.id&&
                n.group.members.length===members.size&&n.group.members.every(id=>members.has(id)));
            const points=group?[group]:model.nodes.filter(n=>!n.group&&members.has(n.id));
            for (const n of points) {
                n.el.querySelector('.target').insertAdjacentHTML('afterend',
                    `<circle class="signal-mark signal-${side}" r="${n.r+9}" pathLength="100"/>`);
            }
            marked.push(group?members.size:points.length);
        }
        return marked;
    }
    function draw(reset=true,changed=false,focusChanged=false) {
        if (!data||!root.clientWidth||!root.clientHeight) return;
        cancelAnimationFrame(frame);
        menu?.close();
        if(area?.tool)area.use('',cam);
        model=scene(data,settings,names,tint);
        const {nodes,edges,truncated}=model;
        root.classList.remove('chord');
        world=mini=lit=runner=drag=null;
        if (!nodes.length) {
            root.innerHTML='<div class="empty">'+L('No nodes in this view','当前视角没有可显示的节点')+'</div>';
            return;
        }
        if (cam&&w&&h) {cam.x*=root.clientWidth/w;cam.y*=root.clientHeight/h;}
        w=root.clientWidth; h=root.clientHeight;
        if (changed||!cam) cam={x:0,y:0,z:1,q:neutral,yaw:-.09,pitch:.98,centered:true};
        const base=mode==='strata';
        const layoutLens=base||!data.round&&!data.destinationRound?'whole':data.lens;
        pinKey='map-pos:'+settings.key+':'+layoutLens+':'+(base?0:data.round)+':'+(base?0:data.destinationRound)+':'+settings.mode+(mode==='sphere'?':sphere':'');
        pins=settings.manual?.key===pinKey?settings.manual.points:JSON.parse(localStorage.getItem(pinKey)||'{}');
        ratio=place(data,model,settings,names,tint,tab,pinKey,pins,w,h);
        if (base&&!settings.route) addRelief(model,data.companion||data,relationColor,names,tint);
        if (base) {
            const count=model.relief?.levels.length||0;
            if (cam.layers!==count) {cam.layers=count;cam.pitch=count>1?1.18:.98;}
        }
        const pictures=new Map(),symbols=[];
        function pictureFor(type){
            if(!pictures.has(type)){
                const source=Object.hasOwn(config.shapes,type)&&config.shapes[type];
                const id=isPicture(source)?'pic-'+(root.id||'demo')+'-'+symbols.length:'';
                if(id)symbols.push(`<symbol id="${id}" viewBox="0 0 96 96"><image width="96" height="96" href="${source}"/></symbol>`);
                pictures.set(type,id);
            }
            return pictures.get(type);
        }
        for (const n of nodes) {
            n.picture=!n.group&&pictureFor(kind(n));
            const importance=config.importance?Math.min(1,Math.log2(1+n.neighbours.size+(n.group?.members.length??0))/4):.45;
            const radius=n.picture?(active(n)?19:13+4*importance):(active(n)?16:(n.group?10:7)+7*importance);
            n.r=radius*config.nodeSize/100*(w<480?.84:1);
            n.font=clamp(config.labelSize+(active(n)?2:3*importance-1)-(w<480?1:0),10,22);
            n.shape=n.group?'hexagon':shapeOf(kind(n),config.shapes);
        }
        const paths=edges.map((e,i)=>{
            e.direct=active(e.a)||active(e.b);
            const color=e.color||relationColor(e.predicate);
            const label=e.a.title+' → '+e.b.title+' · '+e.predicate+(e.inherited?L(' · Awaiting review',' · 继承待审'):e.verdict!=='met'?L(' · Unmet conditions',' · 条件未成立'):'');
            const width=e.flow?1.4+Math.min(3.5,Math.log2(e.flow.count)):e.direct?1.95:1.55;
            return `<g class="arc ${e.flow?'aggregate':''} ${e.flow?.distributed?'distributed':''} ${e.onPath?'on-route':''} ${e.direct?'direct':''} ${e.inherited?'pending':e.verdict!=='met'?'unknown':''}" data-edge="${i}" role="button" tabindex="0" aria-label="${esc(label)}" style="--edge:${color};--width:${width}px">
                <title>${esc(label)}</title><path class="stroke"/><path class="arrows"/><path class="hit"/></g>`;
        }).join('');
        const points=nodes.map((n,i)=>{
            const r=n.r;
            const extras=n.group?[]:secondary(n);
            // Stack to the upper left, clear of the caption and upper-right action handle.
            const picture=n.picture;
            const layers=picture?[]:extras.slice(0,6);
            const step=Math.min(Math.max(3.5,r*.36),r*1.18/layers.length);
            const stack=layers.reverse().map((f,j)=>{
                const z=layers.length-j;
                return `<g class="field-layer" transform="translate(${-step*z} ${-step*z})"
                    fill="${tint({facets:{field:[f]}})}" opacity="${Math.max(.78,1-.04*z)}">${glyph(n.shape,r,'layer-face')}</g>`;
            }).join('');
            const mark=picture?`<use class="node-picture" href="#${picture}" x="${-r}" y="${-r}" width="${2*r}" height="${2*r}"/>`:stack+glyph(n.shape,r,'dot');
            const count=extras.length;
            const badge=picture&&count?`<g class="field-badge" transform="translate(${r+2} ${Math.max(3,Math.min(.78*r,r-3))})">
                <circle r="${count>9?8:6.8}"/><text y="0.5">${count}</text></g>`:'';
            const label=caption(n,n.group?8:w<480?7:10);
            n.clipped=label!==n.title;
            n.labelWidth=Math.max(28,Array.from(label).reduce((v,c)=>v+(c.charCodeAt(0)>255?1:.62)*n.font,0));
            return `<g role="button" tabindex="0" aria-label="${esc(n.title)}" data-shape="${picture?'icon':n.shape}" data-level="${n.upper||0}" class="point ${picture?'illustrated':''} ${n.upper?'raised':''} ${n.onPath?'on-route':''} ${active(n)?'chosen':''} ${n.level>1?'far':''}" data-node="${i}" data-key="${esc(n.id)}" style="--tone:${n.color};--label:${n.font}px">
              <title>${esc(n.title)}${n.group?' · '+n.group.members.length+L(' members',' 个成员'):extras.length?' · '+esc([n.facets.field[0],...extras].join(' · ')):''}</title>
              <circle r="${Math.max(19,r+6)}" class="target"/>
              ${glyph(picture?'circle':n.shape,r+10,'halo')}${glyph(picture?'circle':n.shape,r+4,'ring')}${mark}
              ${n.onPath?`<text y="4" class="number step">${settings.route.ids.indexOf(n.id)}</text>`:
                n.group?`<text y="4" class="number">${n.group.members.length}</text>`:active(n)&&!picture?'<circle r="5" fill="#fff"/>':''}
              ${active(n)?`<rect class="label-bg" rx="7" width="${n.labelWidth+18}" height="${n.font+10}" x="${-n.labelWidth/2-9}" y="${r+2}"/>`:''}
              ${badge}<text class="caption" y="${r+n.font+5}">${esc(label)}</text>
              ${n.group?'':`<g class="grip" transform="translate(${r+8} ${-r})" data-grip="actions">
                <title>${L('Node actions','节点操作')}</title>
                <circle r="10"/><path d="M-4 0h.1 M0 0h.1 M4 0h.1" stroke-width="2.4"/>
              </g>`}</g>`;
        }).join('');
        const axes=model.cross&&mode==='plane'?`<text x="${w/2-.28*Math.min(w,h*ratio)*spacingScale()}" y="18">${L('From','出发')} · L${data.round}</text><text x="${w/2+.28*Math.min(w,h*ratio)*spacingScale()}" y="18">${L('To','目标')} · L${data.destinationRound}</text>`:'';
        root.innerHTML=`<svg viewBox="0 0 ${w} ${h}" class="board ${mode}" aria-label="${L('Knowledge graph','知识节点和有向关系')}">
           ${symbols.length?'<defs>'+symbols.join('')+'</defs>':''}<g class="world ${settings.route?'routing':settings.selected?'selected':''}"><g class="regions"><g class="guides"></g><g class="tints"></g><g class="axes">${axes}</g><g class="stems"></g></g><g class="back-points"></g>${paths}<g class="front-points">${points}</g></g></svg>
           <button class="minimap" aria-label="${L('Map navigator','图谱导航')}" title="${L('Click to navigate','点击定位')}" hidden><svg viewBox="0 0 ${w} ${h}">${nodes.map(n=>`<circle r="${active(n)?15:8}" fill="${n.color}"/>`).join('')}<rect/></svg></button>
           ${model.relief?.limited?'<small class="limited">'+L('Selected flows','部分聚合连线')+'</small>':truncated||data.local?'<small class="limited">'+(truncated?L('Showing 160 nodes','邻近 160 个节点'):L('Local · '+data.nodes.length+' nodes','局部观察 · '+data.nodes.length+' 个节点'))+'</small>':''}`;
        world=root.querySelector('.world');regions=root.querySelector('.regions');
        world.querySelectorAll('.point').forEach((el,i)=>nodes[i].el=el);
        world.querySelectorAll('.arc').forEach((el,i)=>edges[i].el=el);
        if (lead) hint(lead);
        mini=root.querySelector('.minimap');
        mini.onclick=e=>{
            if (!e.detail) return fit();
            const {x,y}=point(e,mini.querySelector('svg'));
            cancelAnimationFrame(frame);
            cam.centered=false;
            cam.x=w/2-x*cam.z;cam.y=h/2-y*cam.z;
            position();
        };
        projectScene();
        if(!visit&&spacingScale()>1.35)return fit();
        if (settings.pan&&focusChanged&&!changed&&!settings.route&&!reset) cam.centered=false;
        if (reset||changed||cam.centered) center(!changed&&focusChanged);
        else position(true);
    }
    root.addEventListener('wheel',e=>{
        if (!world||drag) return;
        e.preventDefault();
        const {x,y}=point(e);
        zoom(Math.exp(clamp(-e.deltaY*.0016,-.45,.45)),x,y);
    },{passive:false});
    // One screen-space label follows the camera. Keep it out of the SVG and exported images.
    function placeTitle() {
        const {n,box,width,height}=runner;
        const x=cam.x+n.x*cam.z,y=cam.y+n.y*cam.z;
        const top=y+n.r+1;
        box.style.left=clamp(x-width/2,2,w-width-2)+'px';
        box.style.top=clamp(top+height>h?y-n.r-height-2:top,0,h-height)+'px';
    }
    function showTitle(n) {
        runner?.box.remove();
        runner=null;
        if (!n?.clipped) return;
        const box=document.createElement('div'),label=document.createElement('span');
        box.className='running-title';
        box.setAttribute('aria-hidden','true');
        box.style.fontSize=n.font+'px';
        box.style.borderColor=n.color;
        box.style.maxWidth=Math.min(w-6,Math.max(126,n.labelWidth+22))+'px';
        label.textContent=n.title;
        box.append(label);
        root.append(box);
        const shift=label.offsetWidth-box.clientWidth+16;
        if (shift>0) {
            box.style.setProperty('--slide',-shift+'px');
            box.style.setProperty('--duration',Math.max(2,shift/36)+'s');
        }
        runner={n,box,width:box.offsetWidth,height:box.offsetHeight};
        placeTitle();
    }
    function highlight(el) {
        if (lit===el||!world) return;
        lit=el;
        const current=el&&model.nodes[el.dataset.node];
        showTitle(current);
        const hovered=el&&model.edges[el.dataset.edge];
        if (hovered&&model.relief) {
            world.querySelectorAll('.peer').forEach(el=>el.classList.remove('peer'));
            const kept=new Set([hovered.a,hovered.b]);
            const support=new Set(hovered.flow?.contacts.flatMap(c=>c.evidence)??[hovered.id]);
            for (const e of model.edges) {
                const matches=e===hovered||support.has(e.id)||(!hovered.flow&&e.flow?.contacts.some(c=>c.evidence.includes(hovered.id)));
                e.el.classList.toggle('dim',!matches);
                e.el.classList.toggle('near',!!matches);
                if (matches) {kept.add(e.a);kept.add(e.b);}
            }
            for (const n of model.nodes) n.el.classList.toggle('dim',!kept.has(n));
            regions.querySelectorAll('.stem.hot').forEach(el=>el.classList.remove('hot'));
            return;
        }
        const related=new Set([current,...(current?.base||[])]);
        const peers=new Set(current?.group?.near?.map(row=>row.group));
        if (model.relief) model.relief.places.forEach((n,i)=>{
            const near=n===current||n.base.includes(current);
            if (near) related.add(n);
            regions.querySelector('.stems').children[i].classList.toggle('hot',near);
        });
        for (const n of model.nodes) {
            const peer=!!n.group&&peers.has(n.id);
            n.el.classList.toggle('peer',peer);
            n.el.classList.toggle('dim',!!current&&!peer&&!related.has(n)&&!current.neighbours.has(n.id));
        }
        for (const e of model.edges) {
            const near=!!current&&(e.a===current||e.b===current||e.lifted&&(related.has(e.a)||related.has(e.b)));
            e.el.classList.toggle('dim',!!current&&!near);
            e.el.classList.toggle('near',!!near);
        }
    }
    root.onpointerleave=()=>highlight(null);
    root.addEventListener('focusin',e=>{if (e.target.matches('.point:focus-visible')) highlight(e.target);});
    root.addEventListener('focusout',e=>{if (lit===e.target) highlight(null);});
    function openMenu(e,el,keyboard=false,toggle=false) {
        const node=model?.nodes[el?.dataset.node],edge=model?.edges[el?.dataset.edge];
        const rect=(el||root).getBoundingClientRect();
        const at=keyboard||toggle;
        menu?.open(at?rect.left+rect.width/2:e.clientX,at?rect.top+rect.height/2:e.clientY,
            node,edge,settings.selected,keyboard,toggle);
    }
    root.oncontextmenu=e=>{
        e.preventDefault();
        if (!usedChord&&!drag&&!area?.tool) openMenu(e,e.target.closest('[data-node],[data-edge]'));
    };
    if (menu) root.parentElement.addEventListener('contextmenu',e=>{
        if (e.target===root.parentElement) {e.preventDefault();openMenu(e,null);}
    });
    function selectTool(tool=area.tool?'':'box') {
        if(!world)return;
        cancel();menu?.close();highlight(null);
        area.use(tool,cam);
    }
    const snapshot=list=>list.map(n=>({n,u:n.u,v:n.v,unit:n.unit,pin:Object.hasOwn(pins,n.id)?pins[n.id]:null}));
    function restorePoints(rows){
        for(const {n,u,v,unit} of rows)Object.assign(n,{u,v,unit});
    }
    function shift(rows,dx,dy,anchor,shape){
        if(rows.some(row=>active(row.n)))cam.centered=false;
        if(mode==='sphere'){
            const start=rows.find(row=>row.n===anchor)??rows[0];
            const rotation=globeDrag(cam.q,start.unit,dx/radius,dy/radius);
            for(const {n,unit} of rows)n.unit=rotate(rotation,unit);
            if(shape)area.slide([],0,0);
        }else{
            const [du,dv]=mode==='strata'?unproject(dx,dy,cam.yaw,cam.pitch):[dx,dy];
            for(const {n,u,v} of rows){n.u=u+du/bw;n.v=v+dv/bh;}
            if(shape)area.slide(shape,dx,dy);
        }
        reproject();
    }
    function savePositions(rows,undo=false){
        for(const {n,pin} of rows) {
            const value=undo?pin:mode==='sphere'?n.unit:[n.u,n.v];
            if(value)Object.defineProperty(pins,n.id,{value,writable:true,enumerable:true,configurable:true});
            else delete pins[n.id];
        }
        if(settings.manual?.key!==pinKey)localStorage.setItem(pinKey,JSON.stringify(pins));
    }
    function undoMove(){
        if(!area.undo||drag)return;
        const {rows,original}=area.undo;
        restorePoints(rows);
        area.restore(original);
        savePositions(rows,true);
        area.setUndo(null);
        reproject();
    }
    function begin(e,el,n,grip) {
        cancelAnimationFrame(frame);
        drag={pt:point(e),el,n,grip,old:{...cam},pointer:e.pointerId,pan:settings.pan||e.shiftKey||e.button===1};
        if(area?.tool&&e.button===0&&!drag.pan&&grip!=='link'){
            root.focus({preventScroll:true});
            const list=area.begin(drag,cam);
            if(list)drag.rows=snapshot(list);
        }else if(n&&!n.upper&&!drag.pan&&!grip)drag.rows=snapshot([n]);
        const pivot=mode==='strata'&&!settings.route&&selected();
        if (pivot) drag.pivot={node:pivot,x:pivot.x,y:pivot.y};
        root.setPointerCapture(e.pointerId);
    }
    function dragLink(e,n) {
        begin(e,n.el,n,'link');
        highlight(null);
        const line=document.createElementNS('http://www.w3.org/2000/svg','line');
        line.setAttribute('class','draft-link');
        line.setAttribute('x1',cam.x+n.x*cam.z);
        line.setAttribute('y1',cam.y+n.y*cam.z);
        line.setAttribute('x2',drag.pt.x);
        line.setAttribute('y2',drag.pt.y);
        root.querySelector('.board').append(line);
        drag.line=line;
    }
    // The second mouse button can arrive as a pointermove, without another pointerdown.
    function chord(e) {
        if (!world||drag?.chord||usedChord||mousePointer===undefined||e.target.closest('.minimap')) return;
        usedChord=true;
        menu?.close();
        const restore=drag?.moved&&!drag.grip;
        cancel();
        begin({clientX:e.clientX,clientY:e.clientY,pointerId:mousePointer},null,null,null);
        if (restore) {projectScene();position(true);}
        drag.pan=drag.chord=true;
        root.classList.add('chord');
    }
    root.onmousedown=e=>{
        if ((e.buttons&3)===3) {e.preventDefault();chord(e);}
    };
    root.onpointerdown=e=>{
        if (e.pointerType==='mouse') {
            usedChord=false;
            mousePointer=e.pointerId;
        }
        if ((e.button!==0&&e.button!==1)||!world||drag||e.target.closest('.minimap')) return;
        if (e.button===1) e.preventDefault();
        const el=e.target.closest('[data-node],[data-edge]');
        begin(e,el,model.nodes[el?.dataset.node],e.target.closest('[data-grip]')?.dataset.grip);
    };
    function reproject(orbit) {
        cancelAnimationFrame(frame);
        frame=requestAnimationFrame(()=>{
            projectScene();
            if (orbit?.pivot) {
                const {node,x,y}=orbit.pivot;
                cam.x=orbit.old.x+(x-node.x)*cam.z;
                cam.y=orbit.old.y+(y-node.y)*cam.z;
            }
            position(true);
        });
    }
    root.onpointermove=e=>{
        if (e.pointerType==='mouse') {
            if ((e.buttons&3)===3) chord(e);
            else if (drag?.chord) cancel(false);
        }
        if (!drag&&!area?.tool&&e.pointerType==='mouse') highlight(e.target.closest(model?.relief?'.point,.arc':'.point'));
        if (!drag||e.pointerId!==drag.pointer) return;
        const {x,y}=point(e), dx=x-drag.pt.x,dy=y-drag.pt.y;
        if (!drag.moved&&Math.hypot(dx,dy)<5) return;
        drag.moved=true;
        const {old}=drag;
        if(drag.trace)return area.sweep(drag,{x,y},cam,model.nodes);
        if (drag.grip) {
            if (drag.line) {
                drag.line.setAttribute('x2',x);
                drag.line.setAttribute('y2',y);
                const over=document.elementFromPoint(e.clientX,e.clientY)?.closest('.point');
                const hover=over&&over!==drag.el&&!model.nodes[over.dataset.node].group?over:null;
                drag.target?.classList.remove('drop');
                hover?.classList.add('drop');
                drag.target=hover;
            }
            return;
        }
        const a=dx/cam.z,b=dy/cam.z;
        if(drag.rows)shift(drag.rows,a,b,drag.n,drag.original?.shape);
        else {
            cam.centered=false;
            if (mode==='plane'||drag.pan) {
                cam.x=old.x+dx;cam.y=old.y+dy;position();
            } else if (mode==='sphere') {
                cam.q=compose(turn(a/radius,b/radius),old.q);reproject();
            } else {
                cam.yaw=old.yaw+a*4/w;
                cam.pitch=clamp(old.pitch-b*2/h,.24,1.35);
                reproject(drag);
            }
        }
    };
    function activate(el,event) {
        if (!el) return;
        if (el.hasAttribute('data-edge')) return inspect(model.edges[el.dataset.edge]);
        const n=model.nodes[el.dataset.node];
        if (n.group) choose(n.group);
        else if (event.ctrlKey||event.metaKey||event.key==='Enter') visit(n.id,event.ctrlKey||event.metaKey);
        else actions.focus(n.id);
    }
    root.onpointerup=e=>{
        if (!drag||drag.pointer!==e.pointerId) return;
        if (drag.chord) return cancel(false);
        const gesture=drag;
        const {el,moved,n,grip,target,batch,rows}=gesture;
        cancel(false);
        if (grip==='actions') return openMenu(e,el,false,true);
        if (grip==='link') {
            if (target||!moved) connect(target?.dataset.key,n.id);
            return;
        }
        if(batch)area.finish(gesture);
        else if(!moved&&e.button===0&&!area?.tool)activate(el,e);
        if(moved&&rows){
            if(batch)area.setUndo({rows,original:gesture.original});
            savePositions(rows);
        }
    };
    function cancel(restore=true) {
        if (!drag) return;
        if (restore&&drag.moved&&!drag.grip) {
            cam=drag.old;
            if(drag.rows)restorePoints(drag.rows);
            if(drag.original)area.restore(drag.original);
            reproject();
        }
        if (drag.chord) root.classList.remove('chord');
        drag.line?.remove();
        drag.target?.classList.remove('drop');
        drag=null;
        highlight(null);
    }
    root.onmouseup=e=>{if (drag?.chord&&(e.buttons&3)!==3) cancel(false);};
    root.onpointercancel=root.onlostpointercapture=()=>cancel(!drag?.chord);
    window.addEventListener('blur',()=>cancel(!drag?.chord));
    if(area)document.addEventListener('keydown',e=>{
        if(e.defaultPrevented||e.isComposing||!root.clientWidth||document.querySelector('dialog[open]')||
            e.target.closest('textarea,input,select,[contenteditable]'))return;
        if(e.key==='Escape'&&(drag||area.tool)){
            e.preventDefault();
            if(drag)cancel();else selectTool('');
            return;
        }
        if(!area.tool||drag||!root.parentElement.contains(e.target)||e.altKey)return;
        if(e.ctrlKey||e.metaKey){
            if(e.key.toLowerCase()==='z'){e.preventDefault();undoMove();}
            return;
        }
        const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
        if(!delta||!area.members.length)return;
        e.preventDefault();
        const rows=snapshot(area.members),step=(e.shiftKey?24:4)/cam.z,original=area.state;
        shift(rows,delta[0]*step,delta[1]*step,null,original.shape);
        savePositions(rows);
        if(!e.repeat)area.setUndo({rows,original});
    });
    root.onkeydown=e=>{
        const el=e.target.closest('[data-node],[data-edge]');
        if (e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey) {
            e.preventDefault();return openMenu(e,el,true);
        }
        if (!el) return;
        if(area?.tool){
            if(['Enter',' '].includes(e.key)){e.preventDefault();area.toggle(model.nodes[el.dataset.node]);}
            return;
        }
        if (el.matches('.point')&&!model.nodes[el.dataset.node].group&&['+','-','Delete'].includes(e.key)) {
            e.preventDefault();
            return e.key==='+'?connect(null,el.dataset.key):hide(el.dataset.key);
        }
        if (['Enter',' '].includes(e.key)) {e.preventDefault();activate(el,e);}
    };
    new ResizeObserver(()=>{if (w!==root.clientWidth||h!==root.clientHeight) draw(false);}).observe(root);
    return {show(snapshot,prefs,lookup,color,reset=true) {
        const surface=prefs.surface||config.surface;
        const changed=tab!==(prefs.tab||root)||surface!==mode||
            (surface!=='strata'&&(data?.round!==snapshot.round||data?.destinationRound!==snapshot.destinationRound));
        const focusChanged=settings?.selected!==prefs.selected;
        tab=prefs.tab||root;mode=surface;
        data=snapshot;settings=prefs;names=lookup;tint=color;
        root.classList.toggle('panning',!!prefs.pan);
        draw(reset,changed,focusChanged);
    },fit,zoom,hint,selectTool,undoMove,pan(on) {
        if(on&&area?.tool)selectTool('');
        settings.pan=on;
        root.classList.toggle('panning',on);
        if (on&&cam) {cancelAnimationFrame(frame);cam.centered=false;}
    },flows(){return model?.edges.filter(e=>e.flow).map(e=>e.flow)??[];},visible(){return model?.nodes.map(n=>n.id)??[];},
    checkpoint() {
        if (!world) throw Error(L('Empty canvas','当前画布为空'));
        return {manual:{key:pinKey,points:pins},camera:{...cam,x:cam.x/w,y:cam.y/h}};
    },
    restore(saved) {
        if (!world) return;
        cancelAnimationFrame(frame);
        cam={...cam,...saved,x:saved.x*w,y:saved.y*h};
        projectScene();
        if (cam.centered) center(); else position(true);
    },
    reset(){
        if (settings.manual?.key===pinKey) settings.manual.points={};
        else localStorage.removeItem(pinKey);
        resetFrame(tab);
        draw();
    }};
}
