import {esc,kind,field,secondary} from './icons.mjs';
import {isPicture} from './artwork.mjs';
import {L,config} from './preferences.mjs';
import {glyph,shapeOf,geodesic,neutral,turn,compose,rotate,face,tween,globeDrag,project,unproject} from './space.mjs';
import {addRelief} from './relief.mjs';
import {relationColor,scene,place,resetFrame,spacingScale,neighborhoodLimit,tidyDrop,fieldKey} from './layout.mjs';
import {nearPairs} from './branches.mjs';
import {regionsFor,batches,overview,fieldMotion} from './field-view.mjs';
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
    if (start>=end) return a.complete?['M'+path.map(([x,y])=>[ox+x,oy+y]).join('L'),'']:['',''];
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
function trace(e,z,endpoint) {
    const a=e.a,b=e.b;
    let ax=a.x*z,ay=a.y*z,bx=b.x*z,by=b.y*z;
    if(endpoint){[ax,ay]=endpoint(a);[bx,by]=endpoint(b);}
    if (a===b) {
        // A group may have internal contacts. Bend its loop towards the globe's interior.
        const theta=a.view?Math.atan2(-a.view[0],a.view[1]):0;
        const c=Math.cos(theta),s=Math.sin(theta);
        const k=a.compact&&!e.direct?clamp(a.r/28,.25,1):1;
        const at=(x,y)=>[ax+x*k*c-(y*k-a.r)*s,ay+x*k*s+(y*k-a.r)*c];
        return [`M${at(-8,0)} C${at(-43,-46)} ${at(43,-46)} ${at(8,0)}`,
            config.arrows?arrow(e,...at(0,-34.5),c,s):''];
    }
    if (a.view&&b.view) return surfaceTrace(e,z);
    const dx=bx-ax,dy=by-ay,d=Math.hypot(dx,dy)||1;
    if (d<a.r+b.r+5) return a.complete?['M'+ax+','+ay+'L'+bx+','+by,'']:['',''];
    const bend=e.bend*Math.sqrt(z);
    let x=(ax+bx)/2-dy/d*bend,y=(ay+by)/2+dx/d*bend;
    if (e.lifted) y-=Math.min(100,d*.23)*Math.sqrt(z);
    const f=(a.r+2)/(Math.hypot(x-ax,y-ay)||1),t=(b.r+2)/(Math.hypot(x-bx,y-by)||1);
    const x0=ax+(x-ax)*f,y0=ay+(y-ay)*f,x1=bx+(x-bx)*t,y1=by+(y-by)*t;
    const line=`M${x0},${y0} Q${x},${y} ${x1},${y1}`;
    const segments=a.compact&&!e.direct?2:Math.min(128,Math.max(2,Math.ceil(d*config.arrows/20500)));
    let arrows='';
    for (let i=1;config.arrows&&i<segments;i++) {
        const u=i/segments,v=1-u;
        const px=v*v*x0+2*u*v*x+u*u*x1,py=v*v*y0+2*u*v*y+u*u*y1;
        const sx=v*(x-x0)+u*(x1-x),sy=v*(y-y0)+u*(y1-y);
        arrows+=arrow(e,px,py,sx,sy);
    }
    return [line,arrows];
}

function washes(nodes,prefix,unit) {
    // Limit each halo to the closest other field. A stray pin or a long
    // branch cannot stretch the background across unrelated territory.
    const colors=new Map();
    const row=nodes.map(n=>{
        const key=field(n);
        if(!colors.has(key))colors.set(key,{id:prefix+'-wash-'+colors.size,color:n.color});
        return {n,key,id:colors.get(key).id,x:n.x,y:n.y,near:120**2,foreign:Infinity,density:0};
    });
    const gradients=[...colors.values()].map(({id,color})=>`<radialGradient id="${id}">
        <stop stop-color="${color}" stop-opacity=".19"/>
        <stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`);
    nearPairs(row,200*unit,200*unit,(a,b)=>{
        const d=((a.x-b.x)**2+(a.y-b.y)**2)/(unit*unit);
        if(a.key===b.key){
            a.near=Math.min(a.near,d);b.near=Math.min(b.near,d);
            const strength=Math.max(0,1-d/112**2);
            a.density+=strength;b.density+=strength;
        }else{
            a.foreign=Math.min(a.foreign,d);b.foreign=Math.min(b.foreign,d);
        }
    });
    const glows=row.map(({x,y,id,near,foreign,density})=>{
        const r=unit*Math.min(Math.sqrt(foreign),Math.max(96,1.65*Math.sqrt(near)));
        return `<circle cx="${x}" cy="${y}" r="${r}" opacity="${1/(1+.23*density)}" fill="url(#${id})"/>`;
    });
    return gradients.join('')+batches(nodes,glows,n=>n.zone);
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
// Index only the horizontal bins touched by each caption. Check exact overlap
// in those bins and adjacent rows, keeping the previous priority and spacing.
export function labelSpace(){
    const cells=new Map();
    return (x,y,width,insert)=>{
        const r=width/2+3,row=Math.floor(y/39);
        const first=Math.floor((x-r)/128),last=Math.floor((x+r)/128);
        if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||!Number.isSafeInteger(row))return false;
        for(let col=first;col<=last;col++){
            const key=row*65536+col;
            if(insert){
                if(!cells.has(key))cells.set(key,[]);
                cells.get(key).push({x,y,r});
            }else for(let j=-1;j<=1;j++){
                const nearby=cells.get(key+j*65536);
                if(nearby)for(const p of nearby)if(Math.abs(x-p.x)<p.r+r&&Math.abs(y-p.y)<39)return false;
            }
        }
        return true;
    };
}
export function network(root,actions) {
    const {visit,inspect,choose,connect,hide}=actions;
    let data,settings,model,names,tint,w,h,drag,cam,pins,pinKey,world,regions,mini,frame,lit,runner;
    let mode,tab,ratio,bw,bh,radius,bounds,mousePointer,usedChord=false;
    let dense,density,painted,settle,cursor,geometry,detailZ;
    const fitPadding=16;
    const area=visit?areaSelection(root):null;
    const menu=visit?contextMenu({...actions,fit,dragLink}):null;
    const active=n=>n.id===settings.selected||n.group?.members.includes(settings.selected);
    const selected=()=>model.nodes.find(n=>settings.route?n.id===settings.route.ids[0]:active(n)&&!n.upper);
    const point=(evt,svg)=>{
        if(svg)return new DOMPoint(evt.clientX,evt.clientY).matrixTransform(svg.getScreenCTM().inverse());
        const rect=root.getBoundingClientRect();
        return {x:evt.clientX-rect.left,y:evt.clientY-rect.top};
    };
    function updateEdge(e,endpoint) {
        const [line,arrows]=trace(e,cam.z,endpoint);
        e.el.children[1].setAttribute('d',line);
        e.el.children[2].setAttribute('d',arrows);
        e.el.children[3].setAttribute('d',line);
        if(dense)e.el.classList.toggle('bridge',Math.hypot(e.a.x-e.b.x,e.a.y-e.b.y)*cam.z>104);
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
        regions.querySelector('.tints').innerHTML=config.regions?washes(nodes.filter(n=>!n.rear&&!n.upper),root.id,dense?density:1):'';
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
    function positionNode(n) {
        const k=n.r/n.baseSize;
        n.el.setAttribute('transform',`translate(${n.x*cam.z} ${n.y*cam.z})`+(k===1?'':' scale('+k+')'));
    }
    function position(reflow=false,dirty) {
        if (!world||!cam) return;
        const board=world.ownerSVGElement;
        if(dense&&!reflow&&painted){
            const k=cam.z/painted.z;
            board.style.transform=`translate(${cam.x-painted.x*k}px,${cam.y-painted.y*k}px) scale(${k})`;
        } else {
            clearTimeout(settle);
            board.style.transform='';
            painted={x:cam.x,y:cam.y,z:cam.z};
            world.setAttribute('transform',`translate(${cam.x} ${cam.y})`);
        }
        if (reflow&&reflow!=='pan') {
            const z=cam.z;
            area?.scale(z);
            regions.setAttribute('transform','scale('+z+')');
            const size=dense?clamp(density*z,.19,1):1;
            const summary=dense&&mode==='plane'&&model.current&&config.regions&&size<.62;
            const k=z/detailZ;
            // In this zoom interval glyph radii and positions scale together. Reuse
            // the drawing, but lay out the headings and flow arrows in screen pixels.
            const reuse=reflow==='zoom'&&summary&&model.channels&&!settings.selected&&!area?.tool&&!lead&&
                density*z>=.19&&density*detailZ>=.19&&density*detailZ<.62&&k>=.8&&k<=1.25;
            if(model.current&&dense&&mode==='plane'){
                const view=summary?overview(model,z,root.id,selected()):null;
                model.channels=view?.links;
                world.querySelector('.currents').innerHTML=view?.bands??'';
                world.querySelector('.field-headings').innerHTML=view?.labels??'';
                world.classList.toggle('summarized',!!view);
            }
            if(reuse){
                if(k===1)geometry.removeAttribute('transform');
                else geometry.setAttribute('transform','scale('+k+')');
            }else {
                geometry.removeAttribute('transform');
                detailZ=z;
                placeMarks(z,size,summary,dirty);
            }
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
    function placeMarks(z,size,summary,dirty){
        const fields=new Set(),reserve=labelSpace();
        if(dense&&!dirty)world.style.setProperty('--caption-scale',1/size);
        const priority=n=>active(n)?4:n.onPath?3:n.upper?2:n.rear?0:1;
        const order=summary?(dirty?.nodes??model.nodes):model.nodes.slice().sort((a,b)=>priority(b)-priority(a)||(dense?b.neighbours.size-a.neighbours.size:0));
        for (const n of order) {
            const x=n.x*z,y=n.y*z;
            if(!dirty||dirty.nodes.has(n)){
                n.r=n.baseSize*(active(n)||n.upper?1:size);
                positionNode(n);
            }
            const sparse=size<.62&&!n.upper;
            const hide=!n.onPath&&(!active(n)||n.upper)&&(summary||n.rear||
                sparse&&(fields.has(field(n))||n.neighbours.size<3)||
                !reserve(x,y,n.labelWidth,false));
            n.el.classList.toggle('crowded',!!hide);
            if(!hide&&sparse)fields.add(field(n));
            if(!hide)reserve(x,y,n.labelWidth,true);
        }
        for (const e of dirty?.edges??model.edges) updateEdge(e);
    }
    function center(animate=false,dirty) {
        cancelAnimationFrame(frame);
        clearTimeout(settle);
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
            if(faceNode||z!==from.z||t===0)position(true,dirty);
            else if(t===1)position(animating?'pan':true,dirty);
            else position();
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
        const animating=animate&&n&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (animating) {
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
        finishField(false);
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
    function zoom(factor,anchor=cursor) {
        if (!cam||!world||drag) return;
        // Zoom controls reuse the last position over the drawing, never their own rectangle.
        const {x,y}=anchor?point(anchor):{x:w/2,y:h/2};
        finishField();
        highlight(null);
        menu?.close();
        cancelAnimationFrame(frame);
        clearTimeout(settle);
        cam.centered=false;
        cam.manualZoom=true;
        const prev=cam.z;
        cam.z=clamp(prev*factor,.025,6);
        cam.x=x-(x-cam.x)*cam.z/prev;
        cam.y=y-(y-cam.y)*cam.z/prev;
        frame=requestAnimationFrame(()=>{
            if(!dense)return position(true);
            // Transform the existing drawing during wheel input. Refit glyphs once at rest.
            position();
            settle=setTimeout(()=>position('zoom'),130);
        });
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
    function nodeMarkup(n,i){
        const importance=config.importance?Math.min(1,Math.log2(1+n.neighbours.size+(n.group?.members.length??0))/4):.45;
        const radius=n.picture?(active(n)?19:13+4*importance):(active(n)?16:(n.group?10:7)+7*importance);
        n.r=n.baseSize=radius*config.nodeSize/100*(w<480?.84:1);
        n.compact=dense;
        n.complete=dense||settings.allNodes;
        n.font=clamp(config.labelSize+(active(n)?2:3*importance-1)-(w<480?1:0),10,22);
        n.shape=n.group?'hexagon':shapeOf(kind(n),config.shapes);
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
          ${dense&&!active(n)?'':glyph(picture?'circle':n.shape,r+10,'halo')}${glyph(picture?'circle':n.shape,r+4,'ring')}${mark}
          ${n.onPath?`<text y="4" class="number step">${settings.route.ids.indexOf(n.id)}</text>`:
            n.group?`<text y="4" class="number">${n.group.members.length}</text>`:active(n)&&!picture?'<circle r="5" fill="#fff"/>':''}
          ${active(n)?`<rect class="label-bg" rx="7" width="${n.labelWidth+18}" height="${n.font+10}" x="${-n.labelWidth/2-9}" y="${r+2}"/>`:''}
          ${badge}<text class="caption" y="${r+n.font+5}">${esc(label)}</text>
          ${n.group?'':dense?`<use class="grip" href="#${root.id}-actions" x="${r+8}" y="${-r}" data-grip="actions"/>`:`<g class="grip" transform="translate(${r+8} ${-r})" data-grip="actions">
            <title>${L('Node actions','节点操作')}</title>
            <circle r="10"/><path d="M-4 0h.1 M0 0h.1 M4 0h.1" stroke-width="2.4"/>
          </g>`}</g>`;
    }
    // A click on a complete, unfiltered plane only changes the two markers and their incident edges.
    function refocus(previous,reset) {
        menu?.close();
        highlight(null);
        world.classList.toggle('selected',!!settings.selected);
        const dirty={nodes:new Set(),edges:new Set()};
        for(const n of model.nodes)if(n.id===previous||active(n)){
            dirty.nodes.add(n);
            for(const e of n.incident)dirty.edges.add(e);
            const old=n.el,i=Number(old.dataset.node);
            old.insertAdjacentHTML('afterend',nodeMarkup(n,i));
            n.el=old.nextElementSibling;
            old.remove();
            mini.querySelector('svg').children[i].setAttribute('r',active(n)?15:8);
        }
        for(const e of dirty.edges){
            const direct=active(e.a)||active(e.b);
            if(direct===e.direct)continue;
            e.direct=direct;
            e.el.classList.toggle('direct',direct);
        }
        focusContrast(dirty);
        if(lead)hint(lead);
        const changed=detailZ===cam.z?dirty:undefined;
        if(reset)center(true,changed);
        else {cam.centered=false;position(true,changed);}
    }
    function draw(reset=true,changed=false,focusChanged=false) {
        if (!data||!root.clientWidth||!root.clientHeight) return;
        finishField(false);
        fieldUndo=null;
        cancelAnimationFrame(frame);
        clearTimeout(settle);
        menu?.close();
        highlight(null);
        if(area?.tool)area.use('',cam);
        model=scene(data,settings,names,tint);
        const {nodes,edges,truncated}=model;
        dense=nodes.length>200;
        density=dense?Math.sqrt(root.clientWidth*root.clientHeight/nodes.length)*spacingScale()/72:1;
        root.classList.remove('chord');
        painted=cursor=detailZ=null;
        world=geometry=regions=mini=lit=runner=drag=null;
        if (!nodes.length) {
            root.innerHTML='<div class="empty">'+L('No nodes in this view','当前视角没有可显示的节点')+'</div>';
            return;
        }
        if (cam&&w&&h) {cam.x*=root.clientWidth/w;cam.y*=root.clientHeight/h;}
        w=root.clientWidth; h=root.clientHeight;
        if (changed||!cam) cam={x:0,y:0,z:1,q:neutral,yaw:-.09,pitch:.98,centered:true};
        const base=mode==='strata';
        const layoutLens=base||!data.round&&!data.destinationRound?'whole':data.lens;
        pinKey='map-pos:'+settings.key+':'+layoutLens+':'+(base?0:data.round)+':'+(base?0:data.destinationRound)+':'+settings.mode+
            (settings.allNodes&&data.total>neighborhoodLimit?':all':'')+(mode==='sphere'?':sphere':'');
        pins=settings.manual?.key===pinKey?settings.manual.points:JSON.parse(localStorage.getItem(pinKey)||'{}');
        ratio=place(data,model,settings,names,tint,tab,pinKey,pins,w,h);
        if(dense&&mode==='plane'&&model.current)model.zones=regionsFor(nodes);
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
        for (const n of nodes){
            n.picture=!n.group&&pictureFor(kind(n));
            n.incident=[];
        }
        const strokes=edges.map((e,i)=>{
            e.a.incident.push(e);
            if(e.a!==e.b)e.b.incident.push(e);
            e.direct=active(e.a)||active(e.b);
            const color=e.color||relationColor(e.predicate);
            const label=e.a.title+' → '+e.b.title+' · '+e.predicate+(e.inherited?L(' · Awaiting review',' · 继承待审'):e.verdict!=='met'?L(' · Unmet conditions',' · 条件未成立'):'');
            const width=e.flow?1.4+Math.min(3.5,Math.log2(e.flow.count)):e.direct?1.95:1.55;
            return `<g class="arc ${e.flow?'aggregate':''} ${e.flow?.distributed?'distributed':''} ${e.onPath?'on-route':''} ${e.direct?'direct':''} ${e.inherited?'pending':e.verdict!=='met'?'unknown':''}" data-edge="${i}" role="button" tabindex="0" aria-label="${esc(label)}" style="--edge:${color};--width:${width}px">
                <title>${esc(label)}</title><path class="stroke"/><path class="arrows"/><path class="hit"/></g>`;
        });
        const paths=batches(edges,strokes,e=>e.a.zone===e.b.zone?e.a.zone:null);
        const points=batches(nodes,nodes.map(nodeMarkup),n=>n.zone);
        if(dense)symbols.push(`<g id="${root.id}-actions" data-grip="actions"><title>${L('Node actions','节点操作')}</title>
            <circle r="10"/><path d="M-4 0h.1 M0 0h.1 M4 0h.1" stroke-width="2.4"/></g>`);
        const axes=model.cross&&mode==='plane'?`<text x="${w/2-.28*Math.min(w,h*ratio)*spacingScale()}" y="18">${L('From','出发')} · L${data.round}</text><text x="${w/2+.28*Math.min(w,h*ratio)*spacingScale()}" y="18">${L('To','目标')} · L${data.destinationRound}</text>`:'';
        root.innerHTML=`<svg viewBox="0 0 ${w} ${h}" class="board ${mode} ${dense?'dense':''}" aria-label="${L('Knowledge graph','知识节点和有向关系')}">
           ${symbols.length?'<defs>'+symbols.join('')+'</defs>':''}<g class="world ${settings.route?'routing':settings.selected?'selected':''}"><g class="regions"><g class="guides"></g><g class="tints"></g><g class="axes">${axes}</g><g class="stems"></g></g><g class="currents"></g><g class="geometry"><g class="back-points"></g>${paths}<g class="front-points">${points}</g></g><g class="field-headings"></g></g></svg>
           <button class="minimap" aria-label="${L('Map navigator','图谱导航')}" title="${L('Click to navigate','点击定位')}" hidden><svg viewBox="0 0 ${w} ${h}">${nodes.map(n=>`<circle r="${active(n)?15:8}" fill="${n.color}"/>`).join('')}<rect/></svg></button>
           ${model.relief?.limited?'<small class="limited">'+L('Selected flows','部分聚合连线')+'</small>':truncated||data.local?'<small class="limited">'+(L('Nearby','附近')+' · '+nodes.length+' / '+(model.macro?data.groups.length:data.total??data.nodes.length))+'</small>':''}`;
        world=root.querySelector('.world');regions=root.querySelector('.regions');
        geometry=world.querySelector('.geometry');
        world.querySelectorAll('.point').forEach(el=>nodes[el.dataset.node].el=el);
        world.querySelectorAll('.arc').forEach(el=>edges[el.dataset.edge].el=el);
        if(settings.selected)focusContrast();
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
        if (changed&&!settings.route&&(settings.allNodes||data.total>neighborhoodLimit)){
            fit();
            if(settings.selected&&!settings.allNodes){
                const n=selected();
                if(n&&mode==='plane'){
                    const radius=k=>Math.max(1,...nodes.map(q=>Math.abs(q[k]-n[k])));
                    cam.z=Math.min(cam.z,Math.max(1,w-100)/(2*radius('x')),Math.max(1,h-86)/(2*radius('y')));
                }
                center();
            }
            return;
        }
        projectScene();
        if(!visit&&spacingScale()>1.35)return fit();
        if (settings.pan&&focusChanged&&!changed&&!settings.route&&!reset) cam.centered=false;
        if (reset||changed||cam.centered) center(!changed&&focusChanged);
        else position(true);
    }
    const canvas=root.parentElement.id==='canvas'?root.parentElement:root;
    canvas.addEventListener('wheel',e=>{
        if (!world||drag||e.target!==canvas&&!root.contains(e.target)) return;
        e.preventDefault();
        const unit=e.deltaMode===1?16:e.deltaMode===2?h:1;
        if(!e.deltaY)return;
        cursor={clientX:e.clientX,clientY:e.clientY};
        zoom(Math.exp(clamp(-e.deltaY*unit*.0016,-.45,.45)));
    },{passive:false});
    // One screen-space label follows the camera. Keep it out of the SVG and exported images.
    function placeTitle() {
        const {n,box,width,height}=runner;
        const x=cam.x+n.x*cam.z,y=cam.y+n.y*cam.z;
        const r=n.r*cam.z/detailZ,top=y+r+1;
        box.style.left=clamp(x-width/2,2,w-width-2)+'px';
        box.style.top=clamp(top+height>h?y-r-height-2:top,0,h-height)+'px';
    }
    function showTitle(n) {
        runner?.box.remove();
        runner=null;
        if (!n||!n.clipped&&!world.classList.contains('summarized')) return;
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
    let hoverTimer,hoverTarget;
    const touched=[];
    function hover(el){
        if(el===hoverTarget)return;
        clearTimeout(hoverTimer);
        hoverTarget=el;
        if(el!==lit)hoverTimer=setTimeout(()=>highlight(el),el?(dense?110:65):60);
    }
    function highlight(el) {
        clearTimeout(hoverTimer);
        hoverTarget=el;
        if(lit===el||!world)return;
        lit=el;
        for(const [target,style] of touched)target.classList.remove(style);
        touched.length=0;
        function mark(target,style){
            target.classList.add(style);
            touched.push([target,style]);
        }
        const current=el&&model.nodes[el.dataset.node];
        showTitle(current);
        if(!el)return;
        const hovered=model.edges[el.dataset.edge];
        const near=e=>{
            mark(e.el,'near');
            mark(e.a.el,'contact');mark(e.b.el,'contact');
        };
        if(hovered){
            mark(hovered.el,'hover-link');
            if(!model.relief)return near(hovered);
            const support=new Set(hovered.flow?.contacts.flatMap(c=>c.evidence)??[hovered.id]);
            for(const e of model.edges)if(e===hovered||support.has(e.id)||
                !hovered.flow&&e.flow?.contacts.some(c=>c.evidence.includes(hovered.id)))near(e);
            return;
        }
        if(!current)return;
        mark(el,'resting');
        if(!model.relief&&!current.group?.near){
            for(const edge of current.incident)near(edge);
            return;
        }
        const related=new Set([current,...(current.base||[])]);
        if(model.relief)model.relief.places.forEach((n,i)=>{
            if(n===current||n.base.includes(current)){
                related.add(n);
                mark(regions.querySelector('.stems').children[i],'hot');
            }
        });
        if(current.group?.near){
            const peers=new Set(current.group.near.map(row=>row.group));
            for(const n of model.nodes)if(n.group&&peers.has(n.id))mark(n.el,'peer');
        }
        for(const e of model.edges)if(e.a===current||e.b===current||
            e.lifted&&(related.has(e.a)||related.has(e.b)))near(e);
    }
    function focusContrast(dirty){
        const n=selected();
        if(!n&&!world.querySelector('.point.dim'))return;
        // Only a change from one visible selection to another keeps the rest dim.
        const affected=dirty?.nodes.size===2?new Set(dirty.nodes):null;
        if(affected)for(const e of dirty.edges){affected.add(e.a);affected.add(e.b);}
        for(const p of affected??model.nodes)p.el.classList.toggle('dim',!!n&&!active(p)&&
            !n.neighbours.has(p.id)&&!p.base?.includes(n)&&!p.onPath);
    }
    root.onpointerleave=()=>highlight(null);
    root.addEventListener('focusin',e=>{if (e.target.matches(':is(.point,.arc):focus-visible')) highlight(e.target);});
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
        if(tool&&geometry.hasAttribute('transform'))position(true);
        area.use(tool,cam);
    }
    const snapshot=list=>list.map(n=>({n,u:n.u,v:n.v,unit:n.unit,pin:Object.hasOwn(pins,n.id)?pins[n.id]:null}));
    function restorePoints(rows){
        for(const {n,u,v,unit} of rows)Object.assign(n,{u,v,unit});
    }
    function lift(rows,edges){
        // Repaint the moving portion separately. Slots preserve SVG hit order after a drop or cancel.
        const overlay=world.ownerSVGElement.cloneNode(false),layer=world.cloneNode(false);
        overlay.style.cssText='position:absolute;inset:0;pointer-events:none';
        overlay.setAttribute('aria-hidden','true');
        layer.setAttribute('transform',`translate(${cam.x} ${cam.y})`);
        overlay.append(layer);
        const slots=new Map();
        for(const {el} of [...edges,...rows.map(row=>row.n)]){
            const slot=document.createComment('');
            slots.set(el,slot);el.replaceWith(slot);
            layer.append(el);
        }
        root.append(overlay);
        return ()=>{
            for(const [el,slot] of slots)slot.replaceWith(el);
            overlay.remove();
        };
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
        if(!drag||!dense||mode!=='plane'||painted?.z!==cam.z)return reproject();
        // Keep the expensive washes, mini-map and label pass for pointerup.
        if(!drag.edges){
            drag.edges=[...new Set(rows.flatMap(row=>row.n.incident))];
            drag.lower=lift(rows,drag.edges);
        }
        const edges=drag.edges;
        cancelAnimationFrame(frame);
        frame=requestAnimationFrame(()=>{
            for(const {n} of rows){
                n.x=w/2+(n.u-.5)*bw;
                n.y=h/2+(n.v-.5)*bh;
                positionNode(n);
            }
            for(const e of edges)updateEdge(e);
            if(runner)placeTitle();
        });
    }
    function savePositions(rows,undo=false){
        for(const {n,pin} of rows) {
            const [du,dv]=pins[fieldKey(field(n))]??[0,0];
            const value=undo?pin:mode==='sphere'?n.unit:[n.u-du,n.v-dv];
            if(value)Object.defineProperty(pins,n.id,{value,writable:true,enumerable:true,configurable:true});
            else delete pins[n.id];
        }
        if(settings.manual?.key!==pinKey)localStorage.setItem(pinKey,JSON.stringify(pins));
    }
    let motion,fieldUndo;
    function finishField(repaint=true){
        if(!motion)return;
        motion.clear();motion=null;
        root.classList.remove('carrying');
        if(repaint&&world){projectScene();position(true);}
    }
    function placeField(group,offset){
        const key=fieldKey(group.name);
        const [u,v]=pins[key]??[0,0],[x,y]=offset??[0,0];
        for(const n of group.nodes){n.u+=x-u;n.v+=y-v;}
        if(offset)pins[key]=offset;
        else delete pins[key];
        if(settings.manual?.key!==pinKey)localStorage.setItem(pinKey,JSON.stringify(pins));
        cam.centered=false;
    }
    function moveField(group,dx,dy,repeat=false){
        const before=pins[fieldKey(group.name)];
        if(!repeat||fieldUndo?.group!==group)fieldUndo={group,before};
        placeField(group,[(before?.[0]??0)+dx/(bw*cam.z),(before?.[1]??0)+dy/(bh*cam.z)]);
    }
    function gripAt(el){
        const index=el?.closest('.field-grip')?.dataset.field;
        return index===undefined?null:[...model.zones.values()][Number(index)];
    }
    function paintField(group){
        projectScene();position(true);
        (world.querySelector('[data-field="'+group.index+'"]')??root).focus({preventScroll:true});
    }
    function undoMove(){
        if(fieldUndo&&!drag&&!area.tool){
            finishField(false);
            const {group,before}=fieldUndo;
            fieldUndo=null;placeField(group,before);paintField(group);
            return;
        }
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
        highlight(null);
        drag={pt:point(e),el,n,grip,old:{...cam},pointer:e.pointerId,pan:settings.pan||e.shiftKey||e.button===1};
        if(area?.tool&&e.button===0&&!drag.pan&&grip!=='link'){
            fieldUndo=null;
            root.focus({preventScroll:true});
            const list=area.begin(drag,cam);
            if(list)drag.rows=snapshot(list);
        }else if(!drag.pan&&!grip){
            drag.zone=area&&model.channels&&(gripAt(e.target)||((e.ctrlKey||e.metaKey)&&n?.zone));
            if(drag.zone){
                e.preventDefault();
                root.focus({preventScroll:true});
                drag.pt={x:e.clientX,y:e.clientY};
                drag.rigid=e.altKey||matchMedia('(prefers-reduced-motion: reduce)').matches;
            }else if(n&&!n.upper)drag.rows=snapshot([n]);
        }
        const pivot=mode==='strata'&&!settings.route&&selected();
        if (pivot) drag.pivot={node:pivot,x:pivot.x,y:pivot.y};
        root.setPointerCapture(e.pointerId);
    }
    function dragLink(e,n) {
        if(geometry.hasAttribute('transform')||dense&&world.ownerSVGElement.style.transform)position(true);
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
        if(motion)finishField();
        if(geometry.hasAttribute('transform')||model.channels&&world.ownerSVGElement.style.transform)position(true);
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
            if(!drag&&!e.target.closest('.minimap'))cursor={clientX:e.clientX,clientY:e.clientY};
            if ((e.buttons&3)===3) chord(e);
            else if (drag?.chord) cancel(false);
        }
        if (!drag&&!motion&&!area?.tool&&e.pointerType==='mouse') hover(e.target.closest('.point,.arc'));
        if (!drag||e.pointerId!==drag.pointer) return;
        const {x,y}=drag.zone?{x:e.clientX,y:e.clientY}:point(e),dx=x-drag.pt.x,dy=y-drag.pt.y;
        if (!drag.moved&&Math.hypot(dx,dy)<5) return;
        drag.moved=true;
        if(drag.zone){
            if(!motion){
                root.classList.add('carrying');
                motion=fieldMotion(model,world,drag.zone,cam.z,updateEdge,drag.rigid);
            }
            motion.move(dx,dy);return;
        }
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
        if(gesture.zone){
            if(moved){
                const dx=e.clientX-gesture.pt.x,dy=e.clientY-gesture.pt.y;
                moveField(gesture.zone,dx,dy);
                motion.move(dx,dy);
                motion.release(()=>finishField());
            }else if(n)activate(el,e);
            return;
        }
        if (grip==='actions') return openMenu(e,el,false,true);
        if (grip==='link') {
            if (target||!moved) connect(target?.dataset.key,n.id);
            return;
        }
        if(batch)area.finish(gesture);
        else if(!moved&&e.button===0&&!area?.tool)activate(el,e);
        if(moved&&rows){
            fieldUndo=null;
            if(batch)area.setUndo({rows,original:gesture.original});
            else if(mode==='plane'&&!e.altKey){
                const width=bw*cam.z,height=bh*cam.z;
                const travel=Math.hypot((n.u-rows[0].u)*width,(n.v-rows[0].v)*height);
                const [dx,dy]=tidyDrop(model,n,width,height,travel);
                if(dx||dy){
                    n.u+=dx/width;n.v+=dy/height;
                    if(!gesture.edges)reproject();
                }
            }
            if(gesture.edges)reproject();
            savePositions(rows);
        }
    };
    function cancel(restore=true) {
        if (!drag) return;
        drag.lower?.();
        if (restore&&drag.moved&&!drag.grip) {
            cam=drag.old;
            if(drag.zone)finishField(false);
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
        if(drag||!root.parentElement.contains(e.target)||e.altKey)return;
        if(e.ctrlKey||e.metaKey){
            if(e.key.toLowerCase()==='z'&&(area.tool||fieldUndo)){e.preventDefault();undoMove();}
            return;
        }
        const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
        if(!area.tool){
            const zone=gripAt(e.target);
            if(zone&&delta){
                e.preventDefault();
                finishField(false);
                const size=e.shiftKey?24:4;
                moveField(zone,delta[0]*size,delta[1]*size,e.repeat);
                paintField(zone);
            }
            return;
        }
        if(!delta||!area.members.length)return;
        e.preventDefault();
        const rows=snapshot(area.members),step=(e.shiftKey?24:4)/cam.z,original=area.state;
        shift(rows,delta[0]*step,delta[1]*step,null,original.shape);
        savePositions(rows);
        if(!e.repeat)area.setUndo({rows,original});
    });
    root.onkeydown=e=>{
        const el=e.target.closest('[data-node],[data-edge]');
        if(e.target===root&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&['+','=','-'].includes(e.key)){
            e.preventDefault();return zoom(e.key==='-'?1/1.22:1.22);
        }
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
        finishField();
        const surface=prefs.surface||config.surface;
        const changed=settings?.allNodes!==prefs.allNodes||tab!==(prefs.tab||root)||surface!==mode||
            (surface!=='strata'&&(data?.round!==snapshot.round||data?.destinationRound!==snapshot.destinationRound));
        const focusChanged=settings?.selected!==prefs.selected;
        const previous=settings?.selected;
        const reuse=focusChanged&&dense&&!changed&&world&&data===snapshot&&mode==='plane'&&
            prefs.allNodes&&!model.macro&&!prefs.route&&!prefs.tag&&!prefs.category&&!prefs.origin&&
            !prefs.kind&&!prefs.omit.length&&!area?.tool&&w===root.clientWidth&&h===root.clientHeight;
        tab=prefs.tab||root;mode=surface;
        data=snapshot;settings=prefs;names=lookup;tint=color;
        root.classList.toggle('panning',!!prefs.pan);
        if(reuse)return refocus(previous,reset);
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
        draw(true,!!settings.allNodes);
    }};
}
