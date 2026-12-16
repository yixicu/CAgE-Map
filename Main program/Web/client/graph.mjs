import {esc,kind,field,secondary} from './icons.mjs';
import {isPicture} from './artwork.mjs';
import {L,config} from './preferences.mjs';
import {glyph,shapeOf,geodesic,neutral,compose,rotate,globePose,globeAngles,globeCenter,tween,globeDrag,
    cameraBasis,discCamera,discLens,discProject,discGround,discThickness,viewVector,groundDelta,planeTransform,planeHeight,rollAngle} from './space.mjs';
import {addRelief} from './relief.mjs';
import {relationColor,scene,place,resetFrame,spacingScale,neighborhoodLimit,tidyDrop,fieldKey} from './layout.mjs';
import {nearPairs} from './branches.mjs';
import {regionsFor,batches,overview,fieldMotion,fieldPressure} from './field-view.mjs';
import {areaSelection} from './selection.mjs';
import {contextMenu} from './context.mjs';
import {motionLayer} from './motion.mjs';
import {observe,skyBlend,panorama,skySample,meterPath} from './disc.mjs';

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
function surfaceTrace(e,z,arrowsOn) {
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
        while (arrowsOn&&next<segments) {
            const d=start+(end-start)*next/segments;
            if (d>hi) break;
            arrows+=arrow(e,...at(d),dx,dy);
            next++;
        }
    }
    return [line,arrows];
}
function trace(e,z,endpoint,arrowsOn=config.arrows) {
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
            arrowsOn?arrow(e,...at(0,-34.5),c,s):''];
    }
    const dx=bx-ax,dy=by-ay,d=Math.sqrt(dx*dx+dy*dy)||1;
    let bend=e.bend*Math.sqrt(z);
    if (a.view&&b.view) {
        // A unit sphere chord with squared length q has sagitta
        // r*(1-sqrt(1-q/4)). Use the chord only below a third of a pixel.
        const u=a.view,v=b.view,q=(u[0]-v[0])**2+(u[1]-v[1])**2+(u[2]-v[2])**2;
        if(!a.compact||e.lane||arrowsOn||q*a.radius*z>2.4)return surfaceTrace(e,z,arrowsOn);
        bend=0;
    }
    if (d<a.r+b.r+5) return a.complete?['M'+ax+','+ay+'L'+bx+','+by,'']:['',''];
    if(!bend&&!e.lifted&&!arrowsOn){
        const start=(a.r+2)/d,end=(b.r+2)/d;
        return [`M${ax+dx*start} ${ay+dy*start}L${bx-dx*end} ${by-dy*end}`,''];
    }
    let x=(ax+bx)/2-dy/d*bend,y=(ay+by)/2+dx/d*bend;
    if (e.lifted) y-=Math.min(100,d*.23)*Math.sqrt(z);
    const f=(a.r+2)/(Math.hypot(x-ax,y-ay)||1),t=(b.r+2)/(Math.hypot(x-bx,y-by)||1);
    const x0=ax+(x-ax)*f,y0=ay+(y-ay)*f,x1=bx+(x-bx)*t,y1=by+(y-by)*t;
    const line=`M${x0},${y0} Q${x},${y} ${x1},${y1}`;
    const segments=a.compact&&!e.direct?2:Math.min(128,Math.max(2,Math.ceil(d*config.arrows/20500)));
    let arrows='';
    for (let i=1;arrowsOn&&i<segments;i++) {
        const u=i/segments,v=1-u;
        const px=v*v*x0+2*u*v*x+u*u*x1,py=v*v*y0+2*u*v*y+u*u*y1;
        const sx=v*(x-x0)+u*(x1-x),sy=v*(y-y0)+u*(y1-y);
        arrows+=arrow(e,px,py,sx,sy);
    }
    return [line,arrows];
}

function shade(layer,model,prefix,unit,dirty) {
    const visible=model.nodes.filter(n=>!n.rear&&!n.upper);
    // A halo reaches at most 1.65 * 120 units. Rebuild neighbours
    // of the old and new positions, using one extra ring for context.
    const moved=dirty&&dirty.size<=8&&unit===model.washUnit?[...dirty].filter(n=>!n.upper):[];
    const local=moved.length&&moved.every(n=>n.wash&&!n.rear);
    // A stable ordering can update in place. A globe crossing the
    // horizon adds and removes members, so rebuild only that case.
    const reuse=local||(!visible[0]?.view&&visible[0]?.wash&&model.washUnit!=null);
    if(reuse&&!visible[0].wash.el){
        const circles=layer.querySelectorAll('circle');
        const order=model.zones?[...model.zones.values()].flatMap(g=>g.nodes):visible;
        order.forEach((n,i)=>n.wash.el=circles[i]);
    }
    let nodes=visible,changed;
    if(local){
        const centers=moved.flatMap(n=>[n,n.wash]);
        const d2=(200*unit)**2;
        changed=new Set(moved);
        nodes=visible.filter(n=>{
            let nearest=Infinity;
            for(const c of centers)nearest=Math.min(nearest,(c.x-n.x)**2+(c.y-n.y)**2);
            if(nearest<=d2)changed.add(n);
            return nearest<=4*d2;
        });
    }
    model.washUnit=unit;
    // Limit each halo to the closest other field. A stray pin or a long
    // branch cannot stretch the background across unrelated territory.
    const colors=new Map();
    const row=nodes.map(n=>{
        const key=field(n);
        if(!reuse&&!colors.has(key))colors.set(key,{id:prefix+'-wash-'+colors.size,color:n.color});
        return {n,key,id:colors.get(key)?.id,x:n.x,y:n.y,near:120**2,foreign:Infinity,density:0};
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
    const glows=row.map(({n,x,y,id,near,foreign,density})=>{
        if(local&&!changed.has(n))return;
        const r=unit*Math.min(Math.sqrt(foreign),Math.max(96,1.65*Math.sqrt(near)));
        const alpha=1/(1+.23*density);
        if(reuse){
            const prev=n.wash,el=prev.el;
            if(x!==prev.x)el.setAttribute('cx',x);
            if(y!==prev.y)el.setAttribute('cy',y);
            if(r!==prev.r)el.setAttribute('r',r);
            if(alpha!==prev.alpha)el.setAttribute('opacity',alpha);
            Object.assign(prev,{x,y,r,alpha});
            return;
        }
        n.wash={x,y,r,alpha};
        return `<circle cx="${x}" cy="${y}" r="${r}" opacity="${alpha}" fill="url(#${id})"/>`;
    });
    if(!reuse)layer.innerHTML=gradients.join('')+batches(nodes,glows,n=>n.zone);
}
function globeGrid(basis,r,cx,cy) {
    let path='';
    function arc(sample) {
        let visible=false;
        for (let i=0;i<=60;i++) {
            const [x,y,z]=viewVector(basis,sample(Math.PI*i/30));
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
    return (x,y,width,insert,half=19.5)=>{
        const r=width/2+3,row=Math.floor(y/39);
        const first=Math.floor((x-r)/128),last=Math.floor((x+r)/128);
        if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||!Number.isSafeInteger(row))return false;
        for(let col=first;col<=last;col++){
            const key=row*65536+col;
            if(insert){
                if(!cells.has(key))cells.set(key,[]);
                cells.get(key).push({x,y,r,half});
            }else for(let j=-1;j<=1;j++){
                const nearby=cells.get(key+j*65536);
                if(nearby)for(const p of nearby)if(Math.abs(x-p.x)<p.r+r&&Math.abs(y-p.y)<p.half+half)return false;
            }
        }
        return true;
    };
}
export function network(root,actions) {
    const {visit,inspect,choose,connect,hide}=actions;
    let data,settings,model,names,tint,w,h,drag,cam,pins,pinKey,world,regions,mini,frame,lit,runner;
    let mode,tab,ratio,bw,bh,radius,bounds,basis,mousePointer,reliefOn,usedChord=false;
    let dense,density,painted,settle,cursor,geometry,detailZ,marginX,marginY,miniDirty;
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
    function setArrows(e,d){
        if(!e.arrows){
            if(!d)return;
            e.arrows=document.createElementNS(world.namespaceURI,'path');
            e.arrows.setAttribute('class','arrows');
            e.el.lastElementChild.before(e.arrows);
        }
        if(d||e.hasArrow)e.arrows.setAttribute('d',d);
        e.hasArrow=!!d;
    }
    function updateEdge(e,endpoint) {
        const distant=!!sky&&e.a.remote&&e.b.remote;
        if(e.distant!==distant){
            if(e.distant||distant)e.el.classList.toggle('distant',distant);
            e.distant=distant;
        }
        if(dense){
            const bridge=((e.a.x-e.b.x)**2+(e.a.y-e.b.y)**2)*cam.z**2>104**2;
            if(!!e.bridge!==bridge)e.el.classList.toggle('bridge',bridge);
            e.bridge=bridge;
        }
        // Ordinary overview arrows are invisible until a hover or keyboard
        // focus. Keep their stroke and independent hit path live at all times.
        e.deferred=dense&&config.arrows&&!e.direct&&!e.onPath&&(cam.z<.7||model.edges.length>350)&&
            (!e.bridge||model.channels||distant)&&(!lit||!e.el.classList.contains('near'));
        const [line,arrows]=trace(e,cam.z,endpoint,config.arrows&&!e.deferred);
        e.el.children[1].setAttribute('d',line);
        setArrows(e,arrows);
        e.el.lastElementChild.setAttribute('d',line);
    }
    let preview,sky,skyLayer,lens,bearing;
    function skyAmount(){
        return mode==='plane'&&config.elevation&&config.starfield&&!settings.route?skyBlend(cam.z,density):0;
    }
    function skyView(size){
        const blend=skyAmount();
        if(blend>0)return observe(model.nodes,cam,w,h,size,selected(),labelSpace(),blend);
    }
    function skyMarkup(view,reserve=view.reserve,suffix=''){
        model.stars??=skySample(model.nodes);
        return panorama(model.stars,cam,w,h,basis,view,root.id+suffix,
            document.documentElement.classList.contains('light-canvas'),config.regions,reserve,lens);
    }
    let wheel;
    function endPreview(){
        wheel=null;
        preview?.clear();
        preview=null;
    }
    function finishNavigation(){
        wheel=null;
        if(!preview)return;
        cancelAnimationFrame(frame);
        if(motion)finishField();
        else {projectScene();position(true);}
    }
    function navigating(){
        if(!dense||area?.tool)return false;
        preview??=motionLayer(root,model,w,h,mode==='plane');
        return !!preview;
    }
    function markerScale(){
        if(mode==='sphere')return clamp(density*cam.z,.085,.76);
        if(!dense)return 1;
        const scale=mode==='strata'?density*.85*Math.sqrt(Math.cos(cam.pitch)):density;
        return clamp(scale*cam.z,mode==='plane' ? .19 : .11,1);
    }
    function markerSize(n,size,view=sky){
        if(n.chosen||n.onPath)return n.baseSize;
        if(view)return n.baseSize*size*n.magnitude;
        if(!dense&&!n.view)return n.baseSize;
        if(n.upper)return n.baseSize*clamp(size*2,.72,1);
        // The projected area of a surface patch falls towards the limb.
        const depth=n.view?Math.sqrt(.10+.9*Math.abs(n.view[2]))*(n.view[2]<0 ? .48 : 1):1;
        return n.baseSize*size*depth;
    }
    function paintPreview(pose,guides){
        const size=markerScale();
        const view=!pose&&skyView(size);
        preview.paint(cam,n=>markerSize(n,size,view||null),pose,guides,view,view&&skyMarkup(view,undefined,'-orbit'));
    }
    function indicate(axis){
        if(!bearing)return;
        const heading=cam.yaw+cam.roll;
        const angle=axis==='pitch'?cam.pitch:axis==='roll'?cam.roll:heading;
        const degrees=Math.round(Math.atan2(Math.sin(angle),Math.cos(angle))*180/Math.PI);
        bearing.style.setProperty('--heading',heading+'rad');
        bearing.style.setProperty('--bank',cam.roll+'rad');
        bearing.style.setProperty('--rise',Math.sin(cam.pitch)*9+'px');
        bearing.dataset.axis=axis||'';
        const label=(axis==='pitch'?'↕ ':axis==='roll'?'⟳ ':'↔ ')+degrees+'°';
        if(bearing.lastElementChild.textContent!==label)bearing.lastElementChild.textContent=label;
    }
    function levelCamera(){
        if(drag||!world)return;
        finishField();finishNavigation();
        cancelAnimationFrame(frame);
        const anchor=selected()??sky?.focus;
        const x=anchor&&cam.x+anchor.x*cam.z,y=anchor&&cam.y+anchor.y*cam.z;
        const keep=anchor&&x>=0&&x<w&&y>=0&&y<h;
        // Use the same point on the working plane even on a panned map.
        const u=(w/2-cam.x)/cam.z-w/2,v=(h/2-cam.y)/cam.z-h/2;
        const ground=mode!=='sphere'&&!keep&&discGround(basis,lens,u,v,0);
        resetOrientation();
        if(mode==='sphere'&&keep)cam.q=globeCenter(anchor.unit);
        projectScene();
        const p=ground?discProject({},basis,lens,...ground,0,w/2,h/2):null;
        cam.x=(keep?x:w/2)-(keep?anchor.x:p?.x??w/2)*cam.z;
        cam.y=(keep?y:h/2)-(keep?anchor.y:p?.y??h/2)*cam.z;
        cam.centered=false;
        position(true);
    }
    function resetOrientation(){
        cam.roll=0;
        cam.disc=mode==='plane';
        cam.eye=undefined;
        cam.yaw=mode==='strata'?-.09:0;
        cam.pitch=mode==='sphere'?0:cam.disc?(config.elevation ? .12:0):cam.layers>1?1.19:1.03;
        cam.q=neutral;
    }
    // Coordinates for the map, the stacked decks and an eventual volume share
    // the same world basis. Only the view model has a display height.
    function prepareSpace(){
        const {nodes,relief}=model;
        bw=Math.min(w,h*ratio);bh=bw/ratio;
        if(mode==='sphere'){
            radius=Math.max(30,Math.max(Math.min(w,h)*.45,dense?16*Math.sqrt(nodes.length):0)*spacingScale());
            density=radius/(33*Math.sqrt(nodes.length));
        }else if(mode==='strata'){
            const levels=model.levels=[0,...(relief?.levels??[])];
            // The stacked view has several short horizontal decks. Use their
            // spare width to separate branches while keeping a common XY grid.
            bw*=levels.length>2?1.35:levels.length>1?1.17:.92;bh*=.92;
            const pitch=levels.length>2?1.19:1.03;
            // Reserve a projected deck plus breathing room for each pair.
            // Freeze the separation during orbit to avoid pumping the scene.
            const span=(bh+bw*Math.sin(.09))*spacingScale()*Math.cos(pitch)+Math.min(88,h*.13);
            model.step=Math.max(h*(levels.length>2?.57:.79),span/Math.sin(pitch))*config.altitude/100;
            model.heights=levels.map((_,i)=>(i-(levels.length-1)/2)*model.step);
            for(const n of nodes)n.height=model.heights[levels.indexOf(n.upper||0)];
        }else{
            const total=data.total||nodes.length;
            const count=model.macro?data.groups.length:settings.allNodes?total:Math.min(total,neighborhoodLimit);
            model.thickness=discThickness(bw,ratio,count)*Math.sqrt(spacingScale())*config.elevation/100;
            for(const n of nodes)n.height=(2*planeHeight(n.id)-1)*model.thickness;
        }
    }
    function projectNode(n){
        if(mode==='sphere'){
            n.view=viewVector(basis,n.unit,n.view);
            n.radius=radius;
            n.x=w/2+n.view[0]*radius;n.y=h/2+n.view[1]*radius;
        }else{
            const x=(n.u-.5)*bw,y=(n.v-.5)*bh;
            discProject(n,basis,lens,x,y,n.height,w/2,h/2);
        }
    }
    function decks(){
        const half=spacingScale()/2;
        model.corners=[];
        return model.levels.map((level,i)=>{
            const outline=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>{
                const [x,y]=viewVector(basis,[u*bw*half,v*bh*half,model.heights[i]]);
                return [w/2+x,h/2+y];
            });
            model.corners.push(...outline);
            const [x,y]=outline.reduce((a,b)=>a[0]>b[0]?a:b);
            return `<path class="deck ${i?'upper':''}" d="M${outline.join('L')}Z"/><text text-anchor="end" x="${x-12}" y="${y-9}">L${level}</text>`;
        }).join('');
    }
    function stem(n){
        return n.base.map(b=>`M${b.x} ${b.y}L${n.x} ${n.y}`).join('');
    }
    function projectScene(moving=false,dirty){
        const {nodes,edges,relief}=model;
        let guides='',stems='';
        basis=cameraBasis(mode,cam);
        lens=cam.disc?discLens(basis,bw,bh,model.thickness,cam.eye):undefined;
        const subset=moving?preview?.projected(basis):dirty?.nodes;
        for(const n of subset??nodes)projectNode(n);
        if(mode==='sphere'){
            if(!dirty)guides=globeGrid(basis,radius,w/2,h/2);
            const back=geometry.firstElementChild,front=geometry.lastElementChild;
            if(!moving)for(const n of dirty?.nodes??nodes){
                const rear=n.view[2]<0;
                if(n.rear===rear){
                    if(dirty)n.el.classList.toggle('rear',rear);
                    continue;
                }
                n.rear=rear;
                n.wash=null;
                n.el.classList.toggle('rear',rear);
                if(rear||n.el.parentNode!==front)(rear?back:front).append(n.el);
            }
            if(!moving)for(const e of dirty?.edges??edges){
                e.el.classList.toggle('rear',e.a.rear&&e.b.rear);
                e.el.classList.toggle('horizon',e.a.rear!==e.b.rear);
            }
        }else if(mode==='strata'){
            if(!dirty)guides=decks();
            if(!moving)for(const n of relief?.places??[]){
                if(dirty){
                    if(dirty.nodes.has(n))regions.querySelector('.stems').children[n.stemIndex].setAttribute('d',stem(n));
                }else stems+=`<path class="stem ${active(n)?'pinned':''}" d="${stem(n)}"/>`;
            }
        }
        if(moving)return guides;
        if(!dirty){
            regions.querySelector('.guides').innerHTML=guides;
            regions.querySelector('.stems').innerHTML=stems;
        }
        // A detail view has its own backdrop. Rebuild the overview washes
        // once on exit, even if that happens through a wheel zoom.
        if(config.regions){
            if(skyAmount()===1)model.washStale=true;
            else paintWashes(dirty);
        }
        let left=0,top=0,right=w,bottom=h;
        function include(x,y){
            left=Math.min(left,x-42);top=Math.min(top,y-32);
            right=Math.max(right,x+42);bottom=Math.max(bottom,y+44);
        }
        for(const n of nodes)include(n.x,n.y);
        if(mode==='sphere'){
            include(w/2-radius,h/2-radius);include(w/2+radius,h/2+radius);
        }
        for(const [x,y] of model.corners??[])include(x,y);
        bounds={left,top,right,bottom};
        miniDirty=true;
    }
    function paintWashes(dirty){
        shade(regions.querySelector('.tints'),model,root.id,
            dense?Math.min(density,markerScale()/cam.z):1,model.washStale?undefined:dirty?.nodes);
        model.washStale=false;
    }
    // On the navigator all points of the same colour share a stroke. Keep only
    // the selected marker separate, so the camera rectangle can move cheaply.
    function paintMini(){
        const dots=new Map();
        for(const n of model.nodes){
            const key=n.color;
            if(!dots.has(key))dots.set(key,[]);
            dots.get(key).push('M'+Math.round(n.x)+' '+Math.round(n.y)+'h.01');
        }
        mini.querySelector('g').innerHTML=[...dots].map(([color,row])=>
            `<path stroke="${color}" d="${row.join('')}"/>`).join('');
        miniSelection();
    }
    function miniSelection(){
        const ring=mini.querySelector('circle'),n=selected();
        ring.setAttribute('r',n?15:0);
        if(n){
            ring.setAttribute('cx',n.x);ring.setAttribute('cy',n.y);
            ring.setAttribute('fill',n.color);
        }
    }
    function positionNode(n) {
        const k=n.r/n.baseSize;
        n.el.setAttribute('transform',`translate(${n.x*cam.z} ${n.y*cam.z})`+(k===1?'':' scale('+k+')'));
        if(mode!=='plane'||!n.height)return;
        // Only detail views need feet. Their centres project the same (u,v)
        // at zero height, so the offset is parallax, not a fixed drop shadow.
        const d=n.height*cam.z/k;
        if(k<(sky ? .3 : .68)||Math.abs(d)<2||sky&&!sky.guides.includes(n)){
            if(n.foot){n.foot.remove();n.foot=null;}
            return;
        }
        if(!n.foot){
            const r=n.baseSize*1.42;
            n.el.insertAdjacentHTML('afterbegin',`<ellipse class="ground-shadow" rx="${r}" ry="${r*.76}" fill="url(#${root.id}-shadow)"/>`);
            n.foot=n.el.firstElementChild;
        }
        n.foot.setAttribute('transform',`translate(${n.dropX*cam.z/k} ${n.dropY*cam.z/k})`);
    }
    function summaryAt(size){
        return dense&&mode==='plane'&&model.current&&config.regions&&size<.62;
    }
    function currents(size){
        const summary=summaryAt(size);
        if(!summary&&!model.channels)return;
        const view=summary?overview(model,cam.z,root.id,selected()):null;
        model.channels=view?.links;
        const bands=world.querySelector('.currents'),titles=world.querySelector('.field-headings');
        bands.innerHTML=view?.bands??'';
        titles.innerHTML=view?.labels??'';
        // These elements are separate from the moving canvas. Fade the
        // overview while zooming, before the first group of local stars.
        const opacity=clamp((.62-size)/.22,0,1);
        bands.style.opacity=opacity;
        titles.style.opacity=opacity*(settings.selected ? .6 : 1);
        world.classList.toggle('summarized',!!view);
    }
    function position(reflow=false,dirty) {
        if (!world||!cam) return;
        if(reflow)endPreview();
        const board=world.ownerSVGElement;
        if(dense&&!reflow&&painted){
            const k=cam.z/painted.z;
            const x=cam.x-painted.x*k,y=cam.y-painted.y*k;
            // Rebase before an uncovered edge can reach the viewport. Even a
            // jump across several screens reveals the right nodes immediately.
            if(x>marginX*k||y+48>marginY*k||x+(w+marginX)*k<w||y+(h+marginY)*k<h+48)
                return position(k===1?'pan':'zoom');
            board.style.transform=`translate(${x}px,${y}px) scale(${k})`;
        } else {
            clearTimeout(settle);
            board.style.transform='';
            painted={x:cam.x,y:cam.y,z:cam.z};
            world.setAttribute('transform',`translate(${cam.x} ${cam.y})`);
        }
        if (reflow&&reflow!=='pan') {
            const z=cam.z;
            if(mode==='sphere'&&!drag?.moved)Object.assign(cam,globeAngles(basis));
            indicate(drag?.moved?(drag.chord?'roll':drag.axis):null);
            area?.scale(z);
            regions.setAttribute('transform','scale('+z+')');
            if(mode==='strata')regions.querySelector('.guides').style.setProperty('--deck-label',12/z+'px');
            const size=markerScale();
            const prior=sky;
            sky=skyView(size);
            if(model.washStale&&(!sky||sky.blend<1))paintWashes();
            if(sky||prior){
                if(!prior||!sky||prior.focus!==sky.focus)dirty=undefined;
                if(!sky)skyLayer.replaceChildren();
                raiseGuides(prior?.guides,sky?.guides);
                world.classList.toggle('stargazing',!!sky);
                const washes=regions.querySelector('.tints');
                // Zero group opacity alone can still allocate a huge offscreen
                // surface for the enlarged radial gradients in Chromium.
                washes.style.visibility=sky?.blend===1?'hidden':'';
                if(sky)washes.style.setProperty('--fade',1-sky.blend);
                else washes.style.removeProperty('--fade');
            }
            const summary=summaryAt(size);
            const k=z/detailZ;
            // In this zoom interval glyph radii and positions scale together. Reuse
            // the drawing, but lay out the headings and flow arrows in screen pixels.
            const reuse=reflow==='zoom'&&summary&&model.channels&&!settings.selected&&!area?.tool&&!lead&&
                density*z>=.19&&density*detailZ>=.19&&density*detailZ<.62&&k>=.8&&k<=1.25;
            currents(size);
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
            if(mini.hidden||!config.minimap)return;
            if(miniDirty){
                const {left,top,right,bottom}=bounds;
                mini.querySelector('svg').setAttribute('viewBox',[left,top,right-left,bottom-top].join(' '));
                paintMini();miniDirty=false;
            }
            const rect=mini.querySelector('rect');
            for (const [k,v] of Object.entries({x:-cam.x,y:-cam.y,width:w,height:h})) rect.setAttribute(k,v/cam.z);
        }
    }
    // Keep the real elements, including pointer targets, above the distant
    // stars. Return them to their field groups when leaving the close view.
    function raiseGuides(before=[],after=[]){
        if(before.length===after.length&&before.every((n,i)=>n===after[i]))return;
        const front=geometry.querySelector('.front-points');
        const move=(parent,node,ref=null)=>parent.moveBefore?parent.moveBefore(node,ref):parent.insertBefore(node,ref);
        for(const n of before)if(!after.includes(n)){
            move(n.slot.parentNode,n.el,n.slot);
            n.slot.remove();
            n.slot=null;
        }
        for(let i=after.length-1;i>=0;i--){
            const n=after[i];
            if(!n.slot){
                n.slot=document.createComment('');
                n.el.before(n.slot);
            }
            move(front,n.el);
        }
    }
    function placeMarks(z,size,summary,dirty){
        const fields=new Set(),reserve=sky?.reserve??labelSpace();
        const stacked=!!model.relief||!!sky;
        if(stacked){
            // With foreshortening, a caption can cover the next row's symbol.
            // Keep the two placements in screen pixels, including after roll.
            for(const n of model.nodes)if(sky?!n.remote:n.upper||size>=.62||n.chosen){
                const r=markerSize(n,size);
                reserve(n.x*z,n.y*z,2*r,true,Math.min(25,r+1));
            }
        }
        if(dense&&!dirty)world.style.setProperty('--caption-scale',1/size);
        const priority=n=>sky?n.rank:active(n)?4:n.onPath?3:n.upper?2:n.rear?0:1;
        const order=summary?(dirty?.nodes??model.nodes):model.nodes.slice().sort((a,b)=>priority(b)-priority(a)||(dense?b.neighbours.size-a.neighbours.size:0));
        for (const n of order) {
            const x=n.x*z,y=n.y*z;
            const guide=sky?.guides.includes(n);
            if(sky&&dirty&&(Math.abs(n.r-markerSize(n,size))>.01||n.guided!==guide)){
                dirty.nodes.add(n);
                for(const e of n.incident)dirty.edges.add(e);
            }
            if(!dirty||dirty.nodes.has(n)){
                n.r=markerSize(n,size);
                positionNode(n);
            }
            n.guided=guide;
            if(sky||n.inSky){
                n.el.classList.toggle('remote',!!sky&&n.remote);
                if(sky&&!n.remote)n.el.style.setProperty('--caption-scale',n.baseSize/n.r);
                else n.el.style.removeProperty('--caption-scale');
                n.inSky=!!sky;
            }
            const sparse=size<.62&&!n.upper;
            let hide=summary||n.rear||sky&&n.remote||sparse&&(fields.has(field(n))||n.neighbours.size<3);
            const k=n.upper?n.r/n.baseSize:1;
            const half=stacked?(n.font/2+2)*k:19.5;
            const offset=stacked?(n.baseSize+n.font/2+5)*k:0;
            let labelY=y+offset;
            if(guide){
                const side=sky.captions.get(n);
                hide=!side;
                if(side)labelY=y+side*offset;
            }else if(n.onPath||n.chosen&&!n.upper)hide=false;
            else if(!hide&&!reserve(x,labelY,n.labelWidth,false,half)){
                if(stacked&&reserve(x,y-offset,n.labelWidth,false,half))labelY=y-offset;
                else hide=true;
            }
            if(!hide&&n.lazyCaption){
                n.el.insertAdjacentHTML('beforeend',labelMarkup(n));
                n.lazyCaption=false;
            }
            if(!n.lazyCaption&&!!n.labelAbove!==(labelY<y)){
                n.labelAbove=labelY<y;
                n.el.querySelector('.caption').setAttribute('y',n.labelAbove?-n.baseSize-5:n.baseSize+n.font+5);
                if(n.chosen)n.el.querySelector('.label-bg').setAttribute('y',n.labelAbove?-n.baseSize-n.font-10:n.baseSize+2);
            }
            if(n.crowded!==!!hide){
                n.crowded=!!hide;
                n.el.classList.toggle('crowded',n.crowded);
            }
            if(n.view&&!hide)n.el.style.setProperty('--caption-scale',n.baseSize/n.r);
            if(!hide&&sparse)fields.add(field(n));
            if(!hide&&!guide)reserve(x,labelY,n.labelWidth,true,half);
        }
        if(sky){
            skyLayer.setAttribute('transform',`translate(${-cam.x} ${-cam.y})`);
            skyLayer.innerHTML=skyMarkup(sky,reserve);
            const meters=skyLayer.querySelectorAll('.altimeter');
            let i=0;
            for(const n of sky.meters.keys())sky.meters.set(n,meters[i++]);
        }
        for (const e of dirty?.edges??model.edges)updateEdge(e);
    }
    function center(animate=false,dirty) {
        cancelAnimationFrame(frame);
        clearTimeout(settle);
        const n=selected(),from={...cam};
        const faceNode=mode==='sphere'&&n;
        const next=faceNode?globeCenter(n.unit,cam.roll):cam.q;
        let z=cam.z;
        if (n&&model.relief&&!cam.manualZoom) {
            const units=model.relief.places.filter(p=>p.base.includes(n));
            const extent=k=>Math.max(1,...units.map(p=>Math.abs(p[k]-n[k])));
            z=clamp(Math.min((w/2-55)/extent('x'),(h/2-55)/extent('y')),.025,1);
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
            if (faceNode) {
                cam.q=tween(from.q,next,t);
                if(t<1&&navigating()){paintPreview(null,projectScene(true));return;}
                projectScene();
            }
            if(faceNode||z!==from.z&&(!dense||t===1))position(true);
            else if(t===0)position(true,dirty);
            else if(t===1)position(animating&&!sky?'pan':true,dirty);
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
            resetOrientation();
            cam.q=mode==='sphere'&&selected()?globeCenter(selected().unit):neutral;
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
    function zoom(factor,anchor=cursor,continuous=false) {
        if (!cam||!world||drag) return;
        const {x,y}=anchor?point(anchor):{x:w/2,y:h/2};
        finishField();
        if(!wheel)finishNavigation();
        highlight(null);
        menu?.close();
        cancelAnimationFrame(frame);
        clearTimeout(settle);
        cam.centered=false;
        cam.manualZoom=true;
        // Accumulate input against the requested destination. A fast touchpad
        // can deliver many events between two display frames.
        const prev=wheel||cam;
        const limit=cam.disc&&dense?clamp(3.6/density,6,24):6;
        const z=clamp(prev.z*factor,.025,limit);
        wheel={x:x-(x-prev.x)*z/prev.z,y:y-(y-prev.y)*z/prev.z,z};
        if(!continuous||matchMedia('(prefers-reduced-motion: reduce)').matches)Object.assign(cam,wheel);
        frame=requestAnimationFrame(advanceZoom);
    }
    function advanceZoom(){
        if(!wheel)return;
        const target=wheel,ratio=target.z/cam.z;
        const more=ratio>1.19||ratio<1/1.19;
        if(more){
            const k=(clamp(ratio,1/1.19,1.19)-1)/(ratio-1);
            for(const key of ['x','y','z'])cam[key]+=(target[key]-cam[key])*k;
        }else Object.assign(cam,target);
        // Keep foreground symbols legible mid-gesture without reprojecting XYZ.
        const close=mode==='plane'&&(settings.selected||markerScale()>=.43||preview);
        if(dense&&close&&navigating()){
            world.ownerSVGElement.style.transform='';
            world.setAttribute('transform',`translate(${cam.x} ${cam.y})`);
            currents(markerScale());
            paintPreview();
        }
        else if(!dense)position(true);
        else position();
        if(more){
            wheel=target;
            frame=requestAnimationFrame(advanceZoom);
        }else if(dense&&(preview||painted.z!==cam.z)){
            wheel=target;
            settle=setTimeout(()=>position('zoom'),110);
        }else wheel=null;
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
    function labelMarkup(n){
        return `<text class="caption" y="${n.baseSize+n.font+5}">${esc(n.label)}</text>`;
    }
    function ring(n){
        return glyph(n.picture?'circle':n.shape,n.baseSize+4,'ring');
    }
    function ensureRing(n){
        if(!n.lazyRing)return;
        n.el.querySelector('.target').insertAdjacentHTML('afterend',ring(n));
        n.lazyRing=false;
    }
    function nodeMarkup(n,i){
        n.foot=null;
        n.labelAbove=false;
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
        n.chosen=active(n);
        n.crowded=undefined;
        n.lazyCaption=n.lazyRing=dense&&!n.chosen&&!n.onPath&&!n.upper;
        n.lazyGrip=dense&&!n.chosen&&!n.group;
        const label=n.label=caption(n,n.group?8:w<480?7:10);
        n.clipped=label!==n.title;
        n.labelWidth=Math.max(28,Array.from(label).reduce((v,c)=>v+(c.charCodeAt(0)>255?1:.62)*n.font,0));
        return `<g role="button" tabindex="0" aria-label="${esc(n.title)}" data-shape="${picture?'icon':n.shape}" data-level="${n.upper||0}" class="point ${picture?'illustrated':''} ${n.upper?'raised':''} ${n.onPath?'on-route':''} ${active(n)?'chosen':''} ${n.level>1?'far':''}" data-node="${i}" data-key="${esc(n.id)}" style="--tone:${n.color};--label:${n.font}px">
          <title>${esc(n.title)}${n.group?' · '+n.group.members.length+L(' members',' 个成员'):extras.length?' · '+esc([n.facets.field[0],...extras].join(' · ')):''}</title>
          ${n.upper?`<ellipse class="depth-veil" rx="${r+30}" ry="${r+24}" cy="4" fill="url(#${root.id}-veil)"/>`:''}
          <circle r="${Math.max(19,r+6)}" class="target"/>
          ${dense&&!active(n)?'':glyph(picture?'circle':n.shape,r+10,'halo')}${n.lazyRing?'':ring(n)}${mark}
          ${n.onPath?`<text y="4" class="number step">${settings.route.ids.indexOf(n.id)}</text>`:
            n.group?`<text y="4" class="number">${n.group.members.length}</text>`:active(n)&&!picture?'<circle r="5" fill="#fff"/>':''}
          ${active(n)?`<rect class="label-bg" rx="7" width="${n.labelWidth+18}" height="${n.font+10}" x="${-n.labelWidth/2-9}" y="${r+2}"/>`:''}
          ${badge}${n.lazyCaption?'':labelMarkup(n)}
          ${n.group||n.lazyGrip?'':dense?`<use class="grip" href="#${root.id}-actions" x="${r+8}" y="${-r}" data-grip="actions"/>`:`<g class="grip" transform="translate(${r+8} ${-r})" data-grip="actions">
            <title>${L('Node actions','节点操作')}</title>
            <circle r="10"/><path d="M-4 0h.1 M0 0h.1 M4 0h.1" stroke-width="2.4"/>
          </g>`}</g>`;
    }
    // Keep the existing scene and hit targets across a focus change. A camera
    // rotation or a change of scale still updates all projected positions.
    function refocus(previous,reset) {
        cancelAnimationFrame(frame);
        clearTimeout(settle);
        menu?.close();
        highlight(null);
        world.classList.toggle('selected',!!settings.selected);
        const dirty={nodes:new Set(),edges:new Set()};
        for(const n of model.nodes)if(n.id===previous||n.chosen||active(n)){
            dirty.nodes.add(n);
            for(const e of n.incident)dirty.edges.add(e);
            const old=n.el,i=Number(old.dataset.node);
            old.insertAdjacentHTML('afterend',nodeMarkup(n,i));
            n.el=old.nextElementSibling;
            if(n.rear)n.el.classList.add('rear');
            old.remove();
        }
        if(model.relief)model.relief.places.forEach((p,i)=>{
            regions.querySelector('.stems').children[i].classList.toggle('pinned',active(p));
        });
        miniSelection();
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
        endPreview();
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
        root.classList.remove('chord','orbit');
        painted=cursor=detailZ=sky=null;
        world=geometry=regions=mini=lit=runner=drag=null;
        if (!nodes.length) {
            root.innerHTML='<div class="empty">'+L('No nodes in this view','当前视角没有可显示的节点')+'</div>';
            return;
        }
        if (cam&&w&&h) {cam.x*=root.clientWidth/w;cam.y*=root.clientHeight/h;}
        w=root.clientWidth; h=root.clientHeight;
        const fresh=changed||!cam;
        if(fresh)cam={x:0,y:0,z:1,centered:true};
        const base=mode==='strata';
        const layoutLens=base||!data.round&&!data.destinationRound?'whole':data.lens;
        pinKey='map-pos:'+settings.key+':'+layoutLens+':'+(base?0:data.round)+':'+(base?0:data.destinationRound)+':'+settings.mode+
            (settings.allNodes&&data.total>neighborhoodLimit?':all':'')+(mode==='sphere'?':sphere':'');
        pins=settings.manual?.key===pinKey?settings.manual.points:JSON.parse(localStorage.getItem(pinKey)||'{}');
        ratio=place(data,model,settings,names,tint,tab,pinKey,pins,w,h);
        if(dense&&mode==='plane'&&model.current)model.zones=regionsFor(nodes);
        if (base&&!settings.route) addRelief(model,data.companion||data,relationColor,names,tint);
        const count=model.relief?.levels.length||0;
        const newStack=base&&cam.layers!==count;
        if(fresh||newStack||mode==='plane'&&reliefOn!==!!config.elevation){
            cam.layers=count;
            resetOrientation();
        }
        reliefOn=!!config.elevation;
        prepareSpace();
        const pictures=new Map(),symbols=[];
        if(mode==='plane'&&config.elevation)symbols.push(`<radialGradient id="${root.id}-shadow">
            <stop stop-color="#070e23" stop-opacity=".59"/><stop offset=".55" stop-color="#070e23" stop-opacity=".33"/>
            <stop offset="1" stop-color="#070e23" stop-opacity="0"/></radialGradient>`);
        if(model.relief)symbols.push(`<radialGradient id="${root.id}-veil" style="stop-color:var(--canvas)">
            <stop offset="0" style="stop-color:var(--canvas)"/><stop offset=".45" style="stop-color:var(--canvas)" stop-opacity=".86"/>
            <stop offset="1" style="stop-color:var(--canvas)" stop-opacity="0"/></radialGradient>`);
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
            const color=e.ink=e.color||relationColor(e.predicate);
            const label=e.a.title+' → '+e.b.title+' · '+e.predicate+(e.inherited?L(' · Awaiting review',' · 继承待审'):e.verdict!=='met'?L(' · Unmet conditions',' · 条件未成立'):'');
            const width=e.flow?1.4+Math.min(3.5,Math.log2(e.flow.count)):e.direct?1.95:1.55;
            return `<g class="arc ${e.flow?'aggregate':''} ${e.flow?.distributed?'distributed':''} ${e.onPath?'on-route':''} ${e.direct?'direct':''} ${e.inherited?'pending':e.verdict!=='met'?'unknown':''}" data-edge="${i}" role="button" tabindex="0" aria-label="${esc(label)}" style="--edge:${color};--width:${width}px">
                <title>${esc(label)}</title><path class="stroke"/><path class="hit"/></g>`;
        });
        const paths=batches(edges,strokes,e=>e.a.zone===e.b.zone?e.a.zone:null);
        const points=batches(nodes,nodes.map(nodeMarkup),n=>n.zone);
        if(dense)symbols.push(`<g id="${root.id}-actions" data-grip="actions"><title>${L('Node actions','节点操作')}</title>
            <circle r="10"/><path d="M-4 0h.1 M0 0h.1 M4 0h.1" stroke-width="2.4"/></g>`);
        const axes=model.cross&&mode==='plane'?`<text x="${w/2-.28*Math.min(w,h*ratio)*spacingScale()}" y="18">${L('From','出发')} · L${data.round}</text><text x="${w/2+.28*Math.min(w,h*ratio)*spacingScale()}" y="18">${L('To','目标')} · L${data.destinationRound}</text>`:'';
        root.innerHTML=`<svg viewBox="0 0 ${w} ${h}" class="board ${mode} ${dense?'dense':''}" aria-label="${L('Knowledge graph','知识节点和有向关系')}">
           ${symbols.length?'<defs>'+symbols.join('')+'</defs>':''}<g class="world ${settings.route?'routing':settings.selected?'selected':''}"><g class="regions"><g class="guides"></g><g class="tints"></g><g class="axes">${axes}</g><g class="stems"></g></g><g class="currents"></g><g class="geometry"><g class="back-points"></g>${paths}<g class="front-points">${points}</g></g><g class="field-headings"></g></g></svg>
           ${visit?`<button type="button" class="bearing" title="${L('Reset orientation','恢复初始朝向')}" aria-label="${L('Reset orientation','恢复初始朝向')}">
               <svg viewBox="-21 -21 42 42" aria-hidden="true"><circle r="18"/><path class="level" d="M-11 0H11"/>
               <g><path d="M0 -17L-4 -8L0 -10L4 -8Z"/><path d="M0 16V11M-16 0H-12M16 0H12"/></g></svg><span></span></button>`:''}
           <button class="minimap" aria-label="${L('Map navigator','图谱导航')}" title="${L('Click to navigate','点击定位')}" hidden><svg viewBox="0 0 ${w} ${h}"><g stroke-linecap="round" stroke-width="16" fill="none"></g><circle r="0"/><rect/></svg></button>
           ${model.relief?.limited?'<small class="limited">'+L('Selected flows','部分聚合连线')+'</small>':truncated||data.local?'<small class="limited">'+(L('Nearby','附近')+' · '+nodes.length+' / '+(model.macro?data.groups.length:data.total??data.nodes.length))+'</small>':''}`;
        world=root.querySelector('.world');regions=root.querySelector('.regions');
        if(mode==='plane'){
            skyLayer=document.createElementNS(world.namespaceURI,'g');
            skyLayer.setAttribute('class','sky');
            skyLayer.setAttribute('aria-hidden','true');
            world.prepend(skyLayer);
        }else skyLayer=null;
        if(dense){
            // A bounded SVG viewport lets Chromium reuse tiles during camera
            // motion. Expand the viewBox too, so off-screen content is painted.
            marginX=Math.ceil(w*.6)+96; marginY=Math.ceil(h*.6)+96;
            const board=world.ownerSVGElement,wide=w+2*marginX,tall=h+2*marginY;
            board.setAttribute('viewBox',[-marginX,-marginY,wide,tall].join(' '));
            Object.assign(board.style,{left:-marginX+'px',top:-marginY+'px',width:wide+'px',height:tall+'px',
                transformOrigin:marginX+'px '+marginY+'px'});
        }
        geometry=world.querySelector('.geometry');
        world.querySelectorAll('.point').forEach(el=>nodes[el.dataset.node].el=el);
        world.querySelectorAll('.arc').forEach(el=>edges[el.dataset.edge].el=el);
        if(settings.selected)focusContrast();
        if (lead) hint(lead);
        bearing=root.querySelector('.bearing');
        if(bearing)bearing.onclick=levelCamera;
        mini=root.querySelector('.minimap');
        mini.onclick=e=>{
            if (!e.detail) return fit();
            finishNavigation();
            const {x,y}=point(e,mini.querySelector('svg'));
            cancelAnimationFrame(frame);
            cam.centered=false;
            cam.x=w/2-x*cam.z;cam.y=h/2-y*cam.z;
            if(sky)return position(true);
            position();
        };
        if (!settings.route&&(changed&&(settings.allNodes||data.total>neighborhoodLimit)||
            base&&(fresh||newStack)&&!settings.selected)){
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
        if(!visit&&(mode==='strata'||spacingScale()>1.35))return fit();
        projectScene();
        if (settings.pan&&focusChanged&&!changed&&!settings.route&&!reset) cam.centered=false;
        if (reset||changed||cam.centered) center(!changed&&focusChanged);
        else position(true);
    }
    const canvas=root.parentElement.id==='canvas'?root.parentElement:root;
    if(canvas!==root)canvas.addEventListener('pointerdown',e=>{
        if(e.target===canvas&&root.isConnected)root.onpointerdown(e);
    });
    canvas.addEventListener('wheel',e=>{
        if (!world||drag||e.target!==canvas&&!root.contains(e.target)) return;
        e.preventDefault();
        const unit=e.deltaMode===1?16:e.deltaMode===2?h:1;
        if(!e.deltaY)return;
        cursor={clientX:e.clientX,clientY:e.clientY};
        zoom(Math.exp(clamp(-e.deltaY*unit*.0016,-.45,.45)),cursor,true);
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
        if (!n||!n.clipped&&!n.lazyCaption&&!(sky&&n.crowded)&&!world.classList.contains('summarized')) return;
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
            if(dense&&target.hasAttribute('data-node'))ensureRing(model.nodes[target.dataset.node]);
            target.classList.add(style);
            touched.push([target,style]);
        }
        const current=el&&model.nodes[el.dataset.node];
        showTitle(current);
        if(!el)return;
        const hovered=model.edges[el.dataset.edge];
        const near=e=>{
            if(e.deferred){
                const [,arrows]=trace(e,detailZ);
                setArrows(e,arrows);
                e.deferred=false;
            }
            mark(e.el,'near');
            mark(e.a.el,'contact');mark(e.b.el,'contact');
        };
        if(hovered){
            mark(hovered.el,'hover-link');
            if(!model.relief)return near(hovered);
            near(hovered);
            // Only views that actually inspect a flow pay for this reverse index.
            if(!model.relief.indexed){
                const assertions=new Map();
                for(const e of model.edges)if(!e.lifted)assertions.set(e.id,e);
                for(const e of model.edges)if(e.lifted)for(const c of e.flow.contacts)for(const id of c.evidence){
                    const base=assertions.get(id);
                    if(!base)continue;
                    (base.related??=new Set()).add(e);
                    (e.related??=new Set()).add(base);
                }
                model.relief.indexed=true;
            }
            for(const e of hovered.related??[])near(e);
            return;
        }
        if(!current)return;
        mark(el,'resting');
        for(const e of current.incident)near(e);
        if(model.relief){
            const units=current.upper?[current]:current.above??[];
            const stems=regions.querySelector('.stems').children;
            for(const n of units)mark(stems[n.stemIndex],'hot');
            // Cross-scale links with L0 can have an ordinary point at one end.
            for(const n of current.base??units)for(const e of n.incident)
                if(e.lifted&&e.a!==current&&e.b!==current)near(e);
        }
        if(current.group?.near){
            const peers=new Set(current.group.near.map(row=>row.group));
            for(const n of model.nodes)if(n.group&&peers.has(n.id))mark(n.el,'peer');
        }
    }
    function focusContrast(dirty){
        const n=selected();
        if(!n&&!world.querySelector('.point.dim'))return;
        // Only a change from one visible selection to another keeps the rest dim.
        const affected=dirty?.nodes.size===2?new Set(dirty.nodes):null;
        if(affected)for(const e of dirty.edges){affected.add(e.a);affected.add(e.b);}
        for(const p of affected??model.nodes){
            p.dim=!!n&&!active(p)&&!n.neighbours.has(p.id)&&!p.base?.includes(n)&&!p.onPath;
            p.el.classList.toggle('dim',p.dim);
        }
    }
    root.onpointerleave=()=>highlight(null);
    // Referencing a symbol immediately creates a shadow tree for every <use>.
    // Instantiate the hidden handle only when it can actually be operated.
    function prepareGrip(e){
        if(!dense||drag)return;
        const n=model?.nodes[e.target.closest('.point')?.dataset.node];
        if(!n)return;
        ensureRing(n);
        if(!n.lazyGrip)return;
        n.el.insertAdjacentHTML('beforeend',`<use class="grip" href="#${root.id}-actions" x="${n.baseSize+8}" y="${-n.baseSize}" data-grip="actions"/>`);
        n.lazyGrip=false;
    }
    root.addEventListener('pointerover',prepareGrip);
    root.addEventListener('focusin',prepareGrip);
    root.addEventListener('focusin',e=>{if (e.target.matches(':is(.point,.arc):focus-visible')) highlight(e.target);});
    root.addEventListener('focusout',e=>{if (lit===e.target) highlight(null);});
    function openMenu(e,el,keyboard=false,toggle=false) {
        const node=model?.nodes[el?.dataset.node],edge=model?.edges[el?.dataset.edge];
        const rect=(el||root).getBoundingClientRect();
        const at=keyboard||toggle;
        menu?.open(at?rect.left+rect.width/2:e.clientX,at?rect.top+rect.height/2:e.clientY,
            node,edge,settings.selected,keyboard,toggle);
    }
    // Mouse menus open on release so a right drag never opens a menu, even
    // on platforms that dispatch contextmenu before pointerup.
    root.oncontextmenu=e=>{
        e.preventDefault();
        if(e.button!==2&&!usedChord&&!drag&&!area?.tool)openMenu(e,e.target.closest('[data-node],[data-edge]'));
    };
    if(menu&&canvas!==root)canvas.addEventListener('contextmenu',e=>{
        if(e.target===canvas)e.preventDefault();
    });
    function selectTool(tool=area.tool?'':'box') {
        if(!world)return;
        if(!drag)finishNavigation();
        cancel();menu?.close();highlight(null);
        if(tool&&geometry.hasAttribute('transform'))position(true);
        area.use(tool,cam);
    }
    function affected(nodes){
        const edges=new Set();
        for(const n of nodes)for(const e of n.incident)edges.add(e);
        return {nodes,edges};
    }
    function snapshot(list){
        const rows=list.map(n=>({n,x:n.x,y:n.y,u:n.u,v:n.v,unit:n.unit,pin:Object.hasOwn(pins,n.id)?pins[n.id]:null}));
        // The centroid of a group moves by the fraction of its members dragged.
        const counts=new Map();
        for(const n of list)for(const p of n.above??[])counts.set(p,(counts.get(p)||0)+1);
        rows.upper=[...counts].map(([n,count])=>({n,u:n.u,v:n.v,share:count/n.base.length}));
        rows.dirty=affected(new Set([...list,...counts.keys()]));
        return rows;
    }
    function restorePoints(rows){
        for(const {n,u,v,unit} of rows)Object.assign(n,{u,v,unit});
        for(const {n,u,v} of rows.upper)Object.assign(n,{u,v});
    }
    function repaintMoved(dirty){
        projectScene(false,dirty);
        position(true,dirty);
    }
    function lift({nodes,edges}){
        // Repaint the moving portion separately. Slots preserve SVG hit order after a drop or cancel.
        const overlay=world.ownerSVGElement.cloneNode(false),layer=world.cloneNode(false);
        overlay.setAttribute('viewBox',[0,0,w,h].join(' '));
        overlay.style.cssText='position:absolute;inset:0;pointer-events:none;overflow:visible';
        overlay.setAttribute('aria-hidden','true');
        layer.setAttribute('transform',`translate(${cam.x} ${cam.y})`);
        overlay.append(layer);
        const slots=new Map();
        for(const {el} of [...edges,...nodes]){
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
            const [du,dv]=groundDelta(basis,dx,dy);
            for(const {n,u,v,x,y} of rows){
                if(lens){
                    const [a,b]=discGround(basis,lens,x-w/2+dx,y-h/2+dy,n.height);
                    n.u=.5+a/bw;n.v=.5+b/bh;
                }else {n.u=u+du/bw;n.v=v+dv/bh;}
            }
            for(const {n,u,v,share} of rows.upper){n.u=u+du*share/bw;n.v=v+dv*share/bh;}
            if(shape)area.slide(shape,dx,dy);
        }
        const {nodes,edges}=rows.dirty;
        if(!drag)return repaintMoved(rows.dirty);
        // Reproject only moved anchors, dependent centroids and incident curves.
        if(dense&&!drag.lower)drag.lower=lift(rows.dirty);
        cancelAnimationFrame(frame);
        frame=requestAnimationFrame(()=>{
            for(const n of nodes){
                projectNode(n);
                if(mode==='sphere'){
                    n.r=markerSize(n,markerScale());
                    n.el.classList.toggle('rear',n.view[2]<0);
                }
                positionNode(n);
                const meter=sky?.meters.get(n);
                if(meter){
                    const [line,foot]=meterPath(n,cam.z,cam.roll);
                    meter.setAttribute('transform',`translate(${n.x*cam.z+cam.x} ${n.y*cam.z+cam.y})`);
                    meter.firstElementChild.setAttribute('d',line);
                    meter.lastElementChild.setAttribute('transform',foot);
                }
            }
            for(const e of edges)updateEdge(e);
            if(rows.upper.length){
                const stems=regions.querySelector('.stems').children;
                for(const {n} of rows.upper)stems[n.stemIndex].setAttribute('d',stem(n));
            }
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
    let motion,fieldUndo,fieldDirty;
    function finishField(repaint=true){
        if(!motion)return;
        motion.clear();motion=null;
        endPreview();
        root.classList.remove('carrying');
        if(repaint&&world)repaintMoved(fieldDirty);
        fieldDirty=null;
    }
    function placeField(group,offset){
        const key=fieldKey(group.name);
        const [u,v]=pins[key]??[0,0],[x,y]=offset??[0,0];
        for(const n of group.nodes){n.u+=x-u;n.v+=y-v;}
        if(offset)pins[key]=offset;
        else delete pins[key];
        cam.centered=false;
    }
    function saveFields(){
        if(settings.manual?.key!==pinKey)localStorage.setItem(pinKey,JSON.stringify(pins));
    }
    function moveField(group,offsets,repeat=false){
        if(!repeat||fieldUndo?.group!==group)fieldUndo={group,before:new Map()};
        for(const [g,{dx,dy}] of offsets){
            const before=pins[fieldKey(g.name)];
            if(!fieldUndo.before.has(g))fieldUndo.before.set(g,before);
            let [du,dv]=groundDelta(basis,dx/cam.z,dy/cam.z);
            if(lens){
                const u=g.x/cam.z-w/2,v=g.y/cam.z-h/2;
                const [a,b]=discGround(basis,lens,u,v,0);
                const [x,y]=discGround(basis,lens,u+dx/cam.z,v+dy/cam.z,0);
                du=x-a;dv=y-b;
            }
            placeField(g,[(before?.[0]??0)+du/bw,(before?.[1]??0)+dv/bh]);
        }
        fieldDirty=affected(new Set([...offsets.keys()].flatMap(g=>g.nodes)));
        saveFields();
    }
    function gripAt(el){
        const index=el?.closest('.field-grip')?.dataset.field;
        return index===undefined?null:[...model.zones.values()][Number(index)];
    }
    function paintField(group){
        repaintMoved(fieldDirty);fieldDirty=null;
        (world.querySelector('[data-field="'+group.index+'"]')??root).focus({preventScroll:true});
    }
    function undoMove(){
        if(fieldUndo&&!drag&&!area.tool){
            finishField(false);
            const {group,before}=fieldUndo;
            fieldUndo=null;
            for(const [g,offset] of before)placeField(g,offset);
            fieldDirty=affected(new Set([...before.keys()].flatMap(g=>g.nodes)));
            saveFields();paintField(group);
            return;
        }
        if(!area.undo||drag)return;
        const {rows,original}=area.undo;
        restorePoints(rows);
        area.restore(original);
        savePositions(rows,true);
        area.setUndo(null);
        repaintMoved(rows.dirty);
    }
    function begin(e,el,n,grip,target=e.target) {
        cancelAnimationFrame(frame);
        highlight(null);
        const orbit=e.button===2;
        drag={pt:point(e),clientX:e.clientX,clientY:e.clientY,el,n,grip:orbit?null:grip,old:{...cam},pointer:e.pointerId,orbit,
            pan:!orbit&&(settings.pan||e.shiftKey||e.button===1),start:basis,transform:world.ownerSVGElement.style.transform};
        if(area?.tool&&e.button===0&&!drag.pan&&grip!=='link'){
            fieldUndo=null;
            root.focus({preventScroll:true});
            const list=area.begin(drag,cam);
            if(list)drag.rows=snapshot(list);
        }else if(!orbit&&!drag.pan&&!grip){
            drag.zone=area&&model.channels&&(gripAt(target)||((e.ctrlKey||e.metaKey)&&n?.zone));
            if(drag.zone){
                e.preventDefault();
                root.focus({preventScroll:true});
                drag.rigid=e.altKey||matchMedia('(prefers-reduced-motion: reduce)').matches;
            }else if(n&&!n.upper)drag.rows=snapshot([n]);
        }
        if(orbit&&mode!=='sphere'&&!settings.route){
            const pivot=selected()??sky?.focus;
            if(pivot){
                const px=cam.x+pivot.x*cam.z,py=cam.y+pivot.y*cam.z;
                if(px>=0&&py>=0&&px<=w&&py<=h)drag.pivot={px,py,height:pivot.height,gx:pivot.gx,gy:pivot.gy};
            }
        }
        if(orbit&&cam.disc&&!drag.pivot){
            const [gx,gy]=discGround(basis,lens,(w/2-cam.x)/cam.z-w/2,(h/2-cam.y)/cam.z-h/2,0);
            drag.pivot={px:w/2,py:h/2,gx,gy,height:0};
        }
        root.setPointerCapture(e.pointerId);
    }
    function commitView(){
        if(geometry.hasAttribute('transform')||painted?.z!==cam.z)position(true);
        else if(world.ownerSVGElement.style.transform)position('pan');
    }
    function dragLink(e,n) {
        commitView();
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
        if (!world||drag?.chord||usedChord||mousePointer===undefined||e.target.closest('.minimap,.bearing')) return;
        usedChord=true;
        menu?.close();
        cancel(!!(drag?.rows||drag?.trace||drag?.zone));
        begin({clientX:e.clientX,clientY:e.clientY,pointerId:mousePointer},null,null,null);
        drag.chord=true;
        drag.angle=drag.lastX=0;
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
        if (![0,1,2].includes(e.button)||!world||drag||e.target.closest('.minimap,.bearing')) return;
        let target=e.target;
        if(preview||motion||wheel){
            finishField();finishNavigation();
            target=document.elementFromPoint(e.clientX,e.clientY)??target;
        }
        const el=target.closest('[data-node],[data-edge]');
        const fieldGrip=target.closest('.field-grip');
        if(painted?.z!==cam.z||e.button===0&&(el||fieldGrip||area?.tool))commitView();
        if (e.button===1) e.preventDefault();
        begin(e,el,model.nodes[el?.dataset.node],target.closest('[data-grip]')?.dataset.grip,target);
        drag.blank=!el&&!fieldGrip&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey;
    };
    // A rigid screen turn reuses the drawing. For a distant plane the depth
    // offsets are sub-pixel, so the same affine preview also covers tilting.
    function turnCamera(dx,dy){
        const {old,start}=drag;
        // Resolve intent once, in screen coordinates. A shaky hand, or a
        // rolled camera, must not introduce motion along the other axis.
        if(!drag.chord){
            if(!drag.axis){
                const x=Math.abs(dx),y=Math.abs(dy);
                if(Math.max(x,y)<12&&Math.abs(x-y)<3)return;
                drag.axis=x>=y?'yaw':'pitch';
            }
            if(drag.axis==='yaw')dy=0;
            else dx=0;
        }
        let matrix,px=w/2,py=h/2,height=0;
        if(drag.chord){
            drag.angle+=rollAngle(dx-drag.lastX,dy,h);
            drag.lastX=dx;
            const t=drag.angle,c=Math.cos(t),s=Math.sin(t);
            matrix=[c,s,-s,c];
            cam.roll=old.roll+t;
            if(mode==='sphere')cam.q=compose([Math.cos(t/2),0,0,Math.sin(t/2)],old.q);
        }else if(mode==='sphere'){
            const reach=Math.max(145,old.z*radius);
            cam.yaw=old.yaw+dx/reach;
            cam.pitch=clamp(old.pitch-dy/reach,-Math.PI/2,Math.PI/2);
            cam.q=globePose(cam.yaw,cam.pitch,old.roll);
        }else{
            const x=dx,y=dy;
            if(mode==='strata'){
                cam.yaw=old.yaw+x*3.4/w;
                cam.pitch=clamp(old.pitch-y*1.7/h,.24,1.36);
            }else{
                cam.yaw=old.yaw+x*5/w;
                cam.pitch=clamp(old.pitch-y*2.75/h,0,1.47);
                if(cam.pitch>.42||old.pitch>.42){
                    const {gx,gy,height,px,py}=drag.pivot;
                    cam.eye=old.eye&&old.pitch>.42?old.eye:[gx/bw+.5,gy/bh+.5];
                    const m=cameraBasis(mode,cam);
                    const p=discProject({},m,discLens(m,bw,bh,model.thickness,cam.eye),gx,gy,height,w/2,h/2);
                    cam.x=px-p.x*old.z;cam.y=py-p.y*old.z;
                    cam.centered=false;
                    indicate(drag.axis);
                    return reproject();
                }
            }
            matrix=planeTransform(start,cameraBasis(mode,cam));
            if(drag.pivot)({px,py,height}=drag.pivot);
        }
        cam.centered=false;
        indicate(drag.chord?'roll':drag.axis);
        if(matrix){
            const [a,b,c,d]=matrix;
            const tx=px-a*px-c*py,ty=py-b*px-d*py;
            const next=cameraBasis(mode,cam);
            const u=old.x+old.z*(w/2+start[2]*height),v=old.y+old.z*(h/2+start[5]*height);
            cam.x=a*u+c*v+tx-old.z*(w/2+next[2]*height);
            cam.y=b*u+d*v+ty-old.z*(h/2+next[5]*height);
            if(drag.chord||!preview&&!sky&&mode==='plane'&&dense&&markerScale()<.62&&cam.pitch<.55&&old.pitch<.55){
                world.ownerSVGElement.style.transform=`matrix(${a},${b},${c},${d},${tx},${ty}) ${drag.transform}`;
                return;
            }
        }
        reproject();
    }
    function reproject(){
        cancelAnimationFrame(frame);
        frame=requestAnimationFrame(()=>{
            if(drag?.orbit&&navigating())paintPreview(null,projectScene(true));
            else {projectScene();position(true);}
        });
    }
    root.onpointermove=e=>{
        if (e.pointerType==='mouse') {
            if(!drag&&!e.target.closest('.minimap,.bearing'))cursor={clientX:e.clientX,clientY:e.clientY};
            if ((e.buttons&3)===3) chord(e);
            else if (drag?.chord) cancel(false);
        }
        if (!drag&&!motion&&!preview&&!area?.tool&&e.pointerType==='mouse') hover(e.target.closest('.point,.arc'));
        if (!drag||e.pointerId!==drag.pointer) return;
        // Keep pointermove independent of layout reads, even on a dense SVG.
        const dx=e.clientX-drag.clientX,dy=e.clientY-drag.clientY;
        const x=drag.pt.x+dx,y=drag.pt.y+dy;
        if(drag.chord&&dx===drag.lastX)return;
        if(drag.orbit){
            if(dx===drag.dx&&dy===drag.dy)return;
            drag.dx=dx;drag.dy=dy;
        }
        if (!drag.moved&&Math.hypot(dx,dy)<5) return;
        if(!drag.moved&&(drag.orbit||drag.chord)){
            if(area?.tool){drag.original=area.state;area.slide([],0,0);}
            if(drag.orbit)root.classList.add('orbit');
        }
        drag.moved=true;
        if(drag.orbit||drag.chord)return turnCamera(dx,dy);
        if(drag.zone){
            if(!motion){
                root.classList.add('carrying');
                motion=fieldMotion(model,world,drag.zone,cam.z,updateEdge,drag.rigid,navigating()?paintPreview:null);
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
                if(hover)ensureRing(model.nodes[hover.dataset.node]);
                hover?.classList.add('drop');
                drag.target=hover;
            }
            return;
        }
        const a=dx/cam.z,b=dy/cam.z;
        if(drag.rows)shift(drag.rows,a,b,drag.n,drag.original?.shape);
        else {
            cam.centered=false;
            cam.x=old.x+dx;cam.y=old.y+dy;
            if(sky&&navigating()){
                cancelAnimationFrame(frame);
                frame=requestAnimationFrame(()=>paintPreview());
            }else position();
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
        if(gesture.orbit){
            if(!moved&&!area?.tool&&!usedChord)openMenu(e,el);
            return;
        }
        if(gesture.zone){
            if(moved){
                const dx=e.clientX-gesture.clientX,dy=e.clientY-gesture.clientY;
                motion.move(dx,dy);
                moveField(gesture.zone,motion.offsets());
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
        else if(!moved&&e.button===0&&!area?.tool){
            if(gesture.blank&&settings.selected&&actions.deselect){
                cam.centered=false;
                actions.deselect();
            }else activate(el,e);
        }
        if(moved&&rows){
            fieldUndo=null;
            if(batch)area.setUndo({rows,original:gesture.original});
            else if(mode==='plane'&&!e.altKey&&cam.pitch<.72){
                const width=bw*cam.z,height=bh*cam.z;
                const travel=Math.hypot((n.u-rows[0].u)*width,(n.v-rows[0].v)*height);
                const [dx,dy]=tidyDrop(model,n,width,height,travel);
                if(dx||dy){n.u+=dx/width;n.v+=dy/height;}
            }
            repaintMoved(rows.dirty);
            savePositions(rows);
        }
    };
    function cancel(restore=true) {
        if (!drag) return;
        drag.lower?.();
        if(drag.moved&&!drag.grip){
            cancelAnimationFrame(frame);
            if(restore){
                cam=drag.old;
                if(drag.zone)finishField(false);
                if(drag.rows)restorePoints(drag.rows);
                if(drag.original)area.restore(drag.original);
            }
            if(drag.orbit||drag.chord||restore)repaintMoved(drag.rows?.dirty);
            else if(sky&&!drag.rows&&!drag.zone&&!drag.trace)position(true,{nodes:new Set(),edges:new Set()});
        }
        root.classList.remove('chord','orbit');
        if(drag.orbit||drag.chord)indicate();
        drag.line?.remove();
        drag.target?.classList.remove('drop');
        drag=null;
        highlight(null);
    }
    root.onmouseup=e=>{if (drag?.chord&&(e.buttons&3)!==3) cancel(false);};
    root.onpointercancel=root.onlostpointercapture=()=>cancel();
    window.addEventListener('blur',()=>cancel());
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
                const solve=fieldPressure([...model.zones.values()],zone,cam.z);
                moveField(zone,solve(delta[0]*size,delta[1]*size),e.repeat);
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
    return {suspend(){
        cancel();finishField(false);endPreview();menu?.close();
        if(area?.tool)area.use('',cam);
        cancelAnimationFrame(frame);
        clearTimeout(hoverTimer);clearTimeout(settle);
        data=settings=model=names=tint=world=geometry=cam=regions=mini=fieldUndo=lit=hoverTarget=null;
        sky=skyLayer=lens=bearing=lead=runner=pins=cursor=tab=null;
        root.replaceChildren();
    },show(snapshot,prefs,lookup,color,reset=true) {
        finishField();
        const surface=prefs.surface||config.surface;
        const changed=settings?.allNodes!==prefs.allNodes||tab!==(prefs.tab||root)||surface!==mode||
            (surface!=='strata'&&(data?.round!==snapshot.round||data?.destinationRound!==snapshot.destinationRound));
        const focusChanged=settings?.selected!==prefs.selected;
        const previous=settings?.selected;
        const reuse=focusChanged&&dense&&!changed&&world&&data===snapshot&&!preview&&!drag&&
            settings.mode===prefs.mode&&settings.met===prefs.met&&!settings.omit.length&&!settings.tag&&!settings.origin&&!settings.kind&&
            !settings.category&&settings.hidden.join('\n')===prefs.hidden.join('\n')&&
            prefs.allNodes&&!model.macro&&!settings.route&&!prefs.route&&!prefs.tag&&!prefs.category&&!prefs.origin&&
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
        if (on&&cam) {finishNavigation();cancelAnimationFrame(frame);cam.centered=false;}
    },flows(){return model?.edges.filter(e=>e.flow).map(e=>e.flow)??[];},visible(){return model?.nodes.map(n=>n.id)??[];},
    checkpoint() {
        if (!world) throw Error(L('Empty canvas','当前画布为空'));
        return {manual:{key:pinKey,points:pins},camera:{...cam,x:cam.x/w,y:cam.y/h}};
    },
    restore(saved) {
        if (!world) return;
        cancelAnimationFrame(frame);
        resetOrientation();
        cam={...cam,...(mode==='plane'?discCamera(saved):saved),x:saved.x*w,y:saved.y*h};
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
