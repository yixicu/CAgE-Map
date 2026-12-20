import {renderer} from './stellar.mjs';
import {soundtrack} from './soundtrack.mjs';
import {lens,skyExposure,starProfile,dockingDistance,globeRadius,planCourse,project,bounds,distance,sampleCourse,acquire,clamp} from './flight.mjs';
import {field,kind,icon} from './icons.mjs';

function prepare(model){
    const fields=new Map();
    for(const p of model.nodes){
        const name=field(p);
        if(!fields.has(name))fields.set(name,[]);
        fields.get(name).push(p);
        p.xyz=p.group?.xyz??p.xyz;
        starProfile(p,kind(p));
        p.rgb=[1,3,5].map(i=>parseInt(p.color.slice(i,i+2),16)/255);
    }
    const marks=[...fields].map(([title,rows])=>({
        ...bounds(rows),title,color:rows[0].color,fieldMark:true,count:rows.length
    })).sort((a,b)=>b.count-a.count);
    // Spread names across the sky once per scene. Search stays in size order.
    const rest=marks.slice(0,24),anchors=[];
    while(rest.length){
        const next=rest.shift();
        anchors.push(next);
        for(const p of rest)p.gap=Math.min(p.gap??Infinity,distance(next.xyz,p.xyz));
        rest.sort((a,b)=>b.gap*Math.sqrt(b.count)-a.gap*Math.sqrt(a.count));
    }
    return {marks,anchors,all:bounds(model.nodes),byId:new Map(model.nodes.map(p=>[p.id,p]))};
}


// A short virtual exposure, not a fixed number of frames. Use the same body,
// eye and lens as the displayed image, including sideways and receding motion.
function streaks(g,nodes,prior,speed){
    const point={};
    let count=0;
    g.save();g.lineWidth=1.35;g.strokeStyle='#bee8ff';
    g.globalAlpha=.68*speed;g.beginPath();
    for(const p of nodes){
        if(!p.visible||p.rawRadius>=globeRadius)continue;
        point.xyz=p.xyz;point.radius=p.radius;
        project(prior,point);
        if(point.d<=p.radius*1.6)continue;
        const dx=point.x-p.x,dy=point.y-p.y,length=Math.hypot(dx,dy);
        if(length<1.2)continue;
        const k=Math.min(1,58/length);
        g.moveTo(p.x,p.y);g.lineTo(p.x+k*dx,p.y+k*dy);
        if(++count>=900)break;
    }
    g.stroke();g.restore();
}

// A four-point sight has a constant angular footprint on the HUD. Label
// collision handling must never change the projected destination or its size.
function sight(g,p){
    const x=p.fieldMark?p.aimX:p.x,y=p.fieldMark?p.aimY:p.y;
    g.save();g.translate(x,y);
    g.strokeStyle='#001220dd';g.lineWidth=2;g.fillStyle='#a6f5ff';
    g.beginPath();
    for(let i=0;i<4;i++){
        g.moveTo(7,0);g.lineTo(17,-3);g.lineTo(26,0);g.lineTo(17,3);g.closePath();
        g.rotate(Math.PI/2);
    }
    g.stroke();g.fill();
    g.beginPath();g.arc(0,0,2,0,Math.PI*2);g.stroke();g.fill();
    g.restore();
}

// Reuse the actual reader, including its links, review actions, history and scroll state.
function floatReader(host,signal,offset){
    const panes=host.closest('#panes'),panel=panes?.querySelector('#inspect');
    if(!panel)return;
    panes.classList.add('in-space');
    let pos,drag;
    function place(){
        const w=panes.clientWidth,h=panes.clientHeight,a=panel.offsetWidth,b=panel.offsetHeight;
        if(getComputedStyle(panel).position!=='absolute'){offset(0);return;}
        if(!a||!b||!host.clientWidth){offset(0);return;}
        if(pos){
            pos.x=clamp(pos.x,6,Math.max(6,w-a-6));
            pos.y=clamp(pos.y,6,Math.max(6,h-b-6));
            panel.style.setProperty('--dock-x',pos.x+'px');
            panel.style.setProperty('--dock-y',pos.y+'px');
        }
        if(!drag){
            const sign=panel.offsetLeft+a/2>w/2?-1:1;
            offset(sign*Math.min(w*.205,a*.52));
        }
    }
    const sizes=new ResizeObserver(place);
    sizes.observe(panes);sizes.observe(panel);sizes.observe(host);
    function reset(){
        pos=null;
        for(const key of ['x','y','width','height'])panel.style.removeProperty('--dock-'+key);
    }
    const handle=e=>e.target.closest('.inspect-bar')&&!e.target.closest('button,a,input')&&
        getComputedStyle(panel).position==='absolute';
    panel.addEventListener('pointerdown',e=>{
        const edge=e.target.dataset.edge||'';
        if(e.button!==0||drag||!(edge||handle(e)))return;
        drag={x:e.clientX,y:e.clientY,left:panel.offsetLeft,top:panel.offsetTop,
            width:panel.offsetWidth,height:panel.offsetHeight,id:e.pointerId,edge};
        (edge?panel:e.target.closest('.inspect-bar')).setPointerCapture(e.pointerId);
        e.preventDefault();
    },{signal});
    panel.addEventListener('pointermove',e=>{
        if(e.pointerId!==drag?.id)return;
        const {left,top,width,height,edge}=drag;
        const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
        if(!edge)pos={x:left+dx,y:top+dy};
        else{
            const right=left+width,bottom=top+height;
            const x=edge.includes('w')?clamp(left+dx,6,Math.max(6,right-322)):left;
            const y=edge.includes('n')?clamp(top+dy,6,Math.max(6,bottom-210)):top;
            const r=edge.includes('e')?Math.min(panes.clientWidth-6,Math.max(left+322,right+dx)):right;
            const b=edge.includes('s')?Math.min(panes.clientHeight-6,Math.max(top+210,bottom+dy)):bottom;
            pos={x,y};
            panel.style.setProperty('--dock-width',r-x+'px');
            panel.style.setProperty('--dock-height',b-y+'px');
        }
        place();
    },{signal});
    panel.addEventListener('lostpointercapture',e=>{
        if(e.pointerId===drag?.id){drag=null;place();}
    },{signal});
    panel.addEventListener('dblclick',e=>{if(handle(e)){reset();place();}},{signal});
    signal.addEventListener('abort',()=>{
        sizes.disconnect();reset();panes.classList.remove('in-space');
    },{once:true});
}

export function universe(host,actions,menu,scene,mode,L,config,save){
    const abort=new AbortController(),{signal}=abort,reduced=matchMedia('(prefers-reduced-motion: reduce)');
    const eco=mode==='eco',ratio=Math.min(devicePixelRatio,eco?1:1.5);
    const button=(key,symbol,label,caption='')=>'<button type="button" data-nav="'+key+'" aria-label="'+label+'">'+icon(symbol,17)+caption+'</button>';
    host.replaceChildren();
    host.innerHTML='<div class="bearings"></div><canvas class="flight" tabindex="0" aria-label="'+L('Space map','星图')+'"></canvas>'+
        '<div class="flight-deck">'+
        button('aim','focus',L('Navigation · aim and lock','导航 · 瞄准锁定'),L('Navigate','导航'))+
        button('find','search',L('Find destination','查找目的地'))+
        '<span class="destination" role="status"></span>'+
        button('fly','arrow',L('Fly to target · Shift for an arc','飞向目标 · 按住 Shift 抬高跨越'),L('Fly','直航'))+
        button('path','route',L('Trace path from selection','从选中节点查找路径'),L('Route','路径'))+
        button('step','arrow',L('Jump · Shift for an arc','跳跃一步 · 按住 Shift 抬高跨越'),L('Jump','跳跃'))+
        button('play','route',L('Follow · Shift for arcs','沿路径连续跳跃 · 按住 Shift 抬高跨越'),L('Follow','连续'))+
        button('read','book',L('Open this step','打开此步节点'))+
        button('stop','close',L('Stop flight (Esc)','停止航行 (Esc)'))+
        '<div class="targets" hidden><input type="search" autocomplete="off"><div></div></div></div>'+
        button('north','rotate',L('Reset orientation','恢复朝向'))+'<small class="drive"></small>';
    const $=s=>host.querySelector(s),hud=$('.flight'),ctx=hud.getContext('2d');
    const buttons=Object.fromEntries([...host.querySelectorAll('button')].map(b=>[b.dataset.nav,b]));
    const targets=$('.targets'),input=$('.targets input'),label=$('.destination'),beacons=$('.bearings');
    buttons.north.hidden=true;
    input.placeholder=L('Node or field','节点或领域');input.setAttribute('aria-label',input.placeholder);
    let cam,view,fitDistance,prefs,model,all,marks=[],anchors=[],byId,selection,lock,hover,cursor,drag,journey;
    let nav=false,dirty=true,raf=0,last=0,paused=false,hops=[],step=0,stamp,previous,lead=[];
    let shift=0,offset=0,boost=0;
    floatReader(host,signal,x=>{offset=x;invalidate();});
    let lastNames;
    let sunrise=-Infinity;
    const near=[],rendererChanged=loaded=>{
        if(loaded) sunrise=performance.now();
        $('.drive').textContent=host.dataset.engine+(eco?' · ECO':'');
        invalidate();
    };
    const engine=renderer(host,mode,rendererChanged);
    const music=soundtrack(host,signal,L,save);
    rendererChanged();
    function canRun(){return !paused&&!document.hidden&&host.clientWidth&&host.clientHeight;}
    function invalidate(change=true){
        dirty||=change;
        if(!raf&&!signal.aborted&&canRun())raf=requestAnimationFrame(frame);
    }
    function pause(on){
        paused=on;
        music(!!canRun());
        if(raf)cancelAnimationFrame(raf);
        raf=last=0;
        if(journey)journey.time=0;
        if(!on)invalidate();
    }
    window.addEventListener('blur',()=>{drag=null;pause(true);},{signal});
    window.addEventListener('focus',()=>pause(false),{signal});
    document.addEventListener('visibilitychange',()=>pause(document.hidden),{signal});
    const observer=new ResizeObserver(()=>{
        if(!canRun()){pause(paused);return;}
        music(true);
        if(cam&&all){fitDistance=fitSize();if(cam.fit)cam.d=fitDistance;}
        invalidate();
    });
    observer.observe(host);
    function frame(time){
        raf=0;
        if(!cam||!canRun())return;
        if(eco&&time-last<31){invalidate(false);return;}
        if(shift!==offset){
            const dt=last?Math.min(50,time-last):16;
            shift+= (offset-shift)*(1-Math.exp(-dt/56));
            if(reduced.matches||Math.abs(offset-shift)<.45)shift=offset;
            dirty=true;
        }
        last=time;
        if(journey)advance(time);
        const fade=reduced.matches?1:clamp((time-sunrise)/420,0,1);
        if(dirty){
            const w=host.clientWidth,h=host.clientHeight;
            if(hud.width!==Math.round(w*ratio)||hud.height!==Math.round(h*ratio)){
                hud.width=Math.round(w*ratio);hud.height=Math.round(h*ratio);
                ctx.setTransform(ratio,0,0,ratio,0,0);
            }
            view=lens(cam,w,h,shift,boost);
            view.lines=.17+.83*clamp(cam.d/Math.max(16,fitDistance*.27),0,1);
            buttons.north.hidden=!(cam.yaw||cam.pitch||cam.roll);
            if(!buttons.north.hidden){
                const deg=a=>Math.round(Math.atan2(Math.sin(a),Math.cos(a))*180/Math.PI);
                buttons.north.style.setProperty('--heading',(cam.yaw+cam.roll)+'rad');
                buttons.north.dataset.angles=deg(cam.yaw)+'°  /  '+deg(cam.pitch)+'°  /  '+deg(cam.roll)+'°';
            }
            near.length=0;
            for(const p of model.nodes){
                project(view,p);
                if(p.d<p.radius*1.6)p.visible=false;
                if(p.visible&&p.rawRadius>=globeRadius)near.push(p);
            }
            view.galaxy=clamp(config.galaxy,0,150)*.01*skyExposure(view,fitDistance,all.xyz);
            view.fade=fade*fade*(3-2*fade);
            engine.paint(view,model.nodes,model.edges,near,ratio);
            if(journey&&lock?.fieldMark)projectMark(lock);
            const zoom=document.getElementById('zoom');
            if(zoom)zoom.textContent=Math.round(fitDistance/cam.d*100)+'%';
            dirty=false;
        }
        overlay();
        if(fade<1||journey||shift!==offset)invalidate();
    }
    function distanceFor(p){
        const w=host.clientWidth||800,h=host.clientHeight||600;
        return Math.max(6,p.radius*(1+2.4*Math.min(h*.97,w*1.12)/Math.min(w,h)));
    }
    function fitSize(){
        const w=host.clientWidth||800,h=host.clientHeight||600;
        const f=Math.min(h*.97,w*1.12);
        let d=6;
        for(const p of model.nodes){
            const x=Math.abs(p.xyz[0]-all.xyz[0])+p.radius;
            const y=Math.abs(p.xyz[1]-all.xyz[1])+p.radius;
            d=Math.max(d,p.xyz[2]-all.xyz[2]+p.radius+f*Math.max(x/(w*.4),y/(h*.36)));
        }
        return d;
    }
    function fit(){
        stop();fitDistance=fitSize();
        cam={at:all.xyz,d:fitDistance,yaw:0,pitch:0,roll:0,fit:true};
        lock=hover=null;update();invalidate();
    }
    const arrival=p=>({at:p.xyz,d:p.fieldMark?distanceFor(p):dockingDistance(p),fit:false});
    function stop(){
        if(!journey)return;
        journey=null;boost=0;host.removeAttribute('data-flying');update();invalidate();
    }
    function go(p,via=false,play=false,raised=false){
        if(!p)return;
        lock=p;hover=cursor=null;menu.close();targets.hidden=true;
        const plan=planCourse(cam,arrival(p),raised,via);
        journey={plan,target:p,via,play,time:0,elapsed:0};
        host.dataset.flying=raised?'arc':via?'jump':'direct';
        update();invalidate();
    }
    function advance(now){
        const j=journey,{plan}=j;
        if(j.time)j.elapsed+=Math.min(75,now-j.time);
        j.time=now;
        if(reduced.matches)j.elapsed=plan.duration;
        const sample=sampleCourse(plan,j.elapsed);
        cam=sample.camera;boost=eco||sample.boost<.003?0:sample.boost;
        dirty=true;
        if(j.elapsed<plan.duration)return;
        if(j.via)step++;
        stop();
        if(j.play&&step<hops.length-1)go(hops[step+1],true,true,plan.raised);
        else if(!j.via&&!j.target.fieldMark&&!j.target.group&&!prefs.route&&j.target!==selection)
            actions.focus(j.target.id);
    }
    function update(){
        const route=!!prefs?.route;
        host.classList.toggle('aiming',nav);
        host.classList.toggle('routing',route);
        buttons.aim.setAttribute('aria-pressed',String(nav));
        buttons.fly.hidden=!lock||!!journey||route;
        buttons.path.hidden=!lock||!!journey||route||!selection||!!selection.group||selection===lock||!!lock.fieldMark;
        buttons.stop.hidden=!journey;
        buttons.read.hidden=!route||!!journey||!hops[step];
        buttons.step.hidden=buttons.play.hidden=!!journey||!route||step>=hops.length-1;
        buttons.find.hidden=!!journey||route;
        buttons.aim.hidden=route||!!journey;
        const dest=journey?.target??(route?hops[step]:lock);
        label.textContent=(route?(step+(journey?2:1))+' / '+hops.length+'  ·  ':'')+
            (dest?(dest.fieldMark?'◇  ':'')+dest.title:!model?.nodes.length?L('No visible nodes','无可见节点'):
                nav?L('Aim at a star or field','瞄准星球或领域'):'');
        label.hidden=!label.textContent;
    }
    function projectMark(p){
        project(view,p);
        p.aimX=p.x;p.aimY=p.y;
        p.off=p.d<=.12||p.x<0||p.y<0||p.x>=view.w||p.y>=view.h;
    }
    // Names belong to the sky. Never dock an off-camera field to a screen edge.
    function bearings(used){
        const {w,h}=view,placed=[];
        const detail=clamp(1-cam.d/(fitDistance*.64),0,1);
        const size=Math.round((w<640?14:16)+detail*6);
        const budget=Math.max(2,Math.min(16,Math.floor(w*h/(54000+detail*104000))));
        beacons.style.fontSize=size+'px';
        beacons.style.setProperty('--light',(.58-.30*detail).toFixed(2));
        if(lock?.fieldMark&&!lock.el)projectMark(lock);
        for(const p of anchors){
            projectMark(p);
            p.el.classList.toggle('locked',p===lock);
            p.shown=false;
            const half=p.half=Math.min(165,p.em*size/2);
            if(!p.off&&(placed.length<budget||p===lock)){
                const x=p.x,gap=clamp(p.r*.55+14,24,74);
                const edge=Math.min(x-half,w-x-half);
                if(edge>5)for(const y of [p.y-gap,p.y+gap]){
                    if(y<60||y>h-78)continue;
                    if(near.some(a=>Math.abs(a.x-x)<a.r+half+12&&Math.abs(a.y-y)<a.r+19))continue;
                    if(used.some(a=>Math.abs(a.x-x)<a.half+half+9&&Math.abs(a.y-y)<size+9))continue;
                    if(placed.some(a=>Math.abs(a.x-x)<a.half+half+22&&Math.abs(a.y-y)<size*2.6))continue;
                    p.shown=true;p.y=y;placed.push(p);
                    p.el.style.setProperty('--edge-fade',clamp(Math.min(edge-5,y-60,h-78-y)/36,.12,1).toFixed(2));
                    p.el.style.width=2*half+'px';
                    p.el.style.transform='translate('+Math.round(x-half)+'px,'+Math.round(y-size*.75)+'px)';
                    break;
                }
            }
            p.el.hidden=!p.shown;
        }
    }
    function ring(x,y,r,color,cross=false){
        ctx.strokeStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
        if(cross)for(let i=0;i<4;i++){
            const a=Math.cos(i*Math.PI/2),b=Math.sin(i*Math.PI/2);
            ctx.moveTo(x+a*(r-6),y+b*(r-6));ctx.lineTo(x+a*(r+9),y+b*(r+9));
        }
        ctx.stroke();
    }
    function overlay(){
        const {w,h}=view;
        ctx.clearRect(0,0,w,h);
        if(boost>.025&&journey){
            const {plan,elapsed}=journey;
            const prior=sampleCourse(plan,Math.max(plan.turn,elapsed-38));
            streaks(ctx,model.nodes,lens(prior.camera,w,h,shift,prior.boost),boost);
        }
        ctx.lineWidth=1.2;
        ctx.globalAlpha=Math.max(0,1-boost*4);
        for(const p of near)if(ctx.globalAlpha&&p.r>14&&p.r<w){
            const luminous=p.material===2,outer=p.r*(luminous?2.45:1.38);
            const hue=luminous?['#ff6428','#ffbd50','#75baff'][p.subtype]:p.color;
            const glow=ctx.createRadialGradient(p.x,p.y,p.r,p.x,p.y,outer);
            glow.addColorStop(0,hue+(luminous?'c0':'44'));
            if(luminous){glow.addColorStop(.12,hue+'55');glow.addColorStop(.47,hue+'18');}
            glow.addColorStop(1,hue+'00');
            ctx.fillStyle=glow;ctx.beginPath();ctx.arc(p.x,p.y,outer,0,Math.PI*2);ctx.fill();
        }
        ctx.globalAlpha=1;
        const active=hover&&!hover.fieldMark?hover:lock&&!lock.fieldMark?lock:selection;
        if(!journey&&(active?.visible||hops.length)){
            ctx.beginPath();ctx.strokeStyle='#9cf7ff80';
            for(const e of model.edges)if((hops.length?e.onPath:e.a===active||e.b===active)&&e.a.d>.1&&e.b.d>.1){
                const dx=e.b.x-e.a.x,dy=e.b.y-e.a.y,d=Math.hypot(dx,dy);
                if(d<=e.a.r+e.b.r)continue;
                ctx.moveTo(e.a.x+dx*e.a.r/d,e.a.y+dy*e.a.r/d);
                ctx.lineTo(e.b.x-dx*e.b.r/d,e.b.y-dy*e.b.r/d);
            }
            ctx.globalCompositeOperation='destination-over';ctx.stroke();ctx.globalCompositeOperation='source-over';
        }
        if(journey){
            if(lock&&(lock.fieldMark?!lock.off:lock.visible))sight(ctx,lock);
            return;
        }
        const used=[];
        function caption(p,primary){
            if(!p?.visible||p.fieldMark||used.length>18)return;
            const title=(p.onPath?(hops.indexOf(p)+1)+' · ':'')+(p.title.length>31?p.title.slice(0,30)+'…':p.title);
            const half=ctx.measureText(title).width/2+6;
            const x=clamp(p.x,half,w-half),y=p.y+Math.max(12,p.r+8)+(primary?20:8);
            if(!primary&&near.some(a=>a.r>28&&a!==p&&Math.abs(a.x-x)<a.r+half&&Math.abs(a.y-y)<a.r+11))return;
            if(y>h-66||y<68||used.some(a=>Math.abs(x-a.x)<half+a.half&&Math.abs(y-a.y)<22))return;
            used.push({x,y,half});
            ctx.lineWidth=4;ctx.strokeStyle='#070d1ce6';ctx.strokeText(title,x,y);
            ctx.fillStyle=primary?'#f1fbff':'#c4d7e9';ctx.fillText(title,x,y);
        }
        ctx.font='500 13px "Segoe UI",sans-serif';ctx.textAlign='center';
        caption(lock,true);caption(hover,true);caption(selection,true);
        for(const p of hops)caption(p,true);
        for(const p of near)if(p!==selection&&p!==lock&&p!==hover&&!p.onPath)caption(p,false);
        if(!journey)for(const p of model.nodes)if(!p.onPath&&p.r<globeRadius&&
            (p.r>6.5||active?.neighbours.has(p.id))&&p!==hover&&p!==selection&&p!==lock)caption(p,false);
        if(view!==lastNames){bearings(used);lastNames=view;}
        ctx.lineWidth=1.25;
        for(const p of lead)if(p.visible)ring(p.x,p.y,clamp(p.r+5,8,104),'#ffc889');
        if(selection?.visible&&selection!==lock)ring(selection.x,selection.y,Math.min(selection.r+6,112),'#d9e9ffa1');
        if(nav&&cursor&&(!lock||hover!==lock)){
            const stick=hover?.fieldMark?.9:hover?.visible?.72:0;
            const x=cursor.x*(1-stick)+(hover?.x||0)*stick,y=cursor.y*(1-stick)+(hover?.y||0)*stick;
            ring(x,y,hover?13:8,hover?'#cffaff':'#c4e7fcbf',true);
        }else if(hover?.visible&&!hover.fieldMark&&hover!==lock)ring(hover.x,hover.y,Math.min(112,hover.r+5),'#c5eaff');
        if(lock&&(lock.fieldMark?!lock.off:lock.visible))sight(ctx,lock);
    }
    function aim(p){
        if(!p){lock=null;}
        else if(lock===p)go(p);
        else {lock=p;nav=true;}
        for(const mark of marks)mark.el?.classList.toggle('locked',mark===lock);
        lastNames=null;
        targets.hidden=true;update();invalidate(false);
    }
    function search(){
        const q=input.value.toLowerCase().trim(),list=targets.querySelector('div');
        list.replaceChildren();
        const add=p=>{
            if(list.children.length>=9||!p.title.toLowerCase().includes(q))return;
            const row=document.createElement('button');
            row.type='button';row.textContent=(p.fieldMark?'◇  ':'')+p.title;
            row.style.borderLeftColor=p.color;
            row.onclick=()=>{aim(p);hud.focus();};
            list.append(row);
        };
        for(const p of marks)add(p);
        for(const p of model.nodes){if(list.children.length>=9)break;add(p);}
    }
    input.oninput=search;
    input.onkeydown=e=>{if(e.key==='Enter')targets.querySelector('button')?.click();};
    buttons.find.onclick=()=>{
        targets.hidden=!targets.hidden;
        if(!targets.hidden){input.value='';search();input.focus();}
    };
    buttons.aim.onclick=()=>{
        nav=!nav;lock=hover=cursor=null;targets.hidden=true;update();invalidate();hud.focus();
    };
    buttons.fly.onclick=e=>go(lock,false,false,e.shiftKey);
    buttons.stop.onclick=stop;
    buttons.read.onclick=()=>actions.visit(hops[step].id);
    buttons.north.onclick=()=>{
        stop();cam.yaw=cam.pitch=cam.roll=0;hover=cursor=null;invalidate();
    };
    buttons.path.onclick=()=>{if(selection&&lock)actions.trace(selection.id,lock.id);};
    buttons.step.onclick=e=>go(hops[step+1],true,false,e.shiftKey);
    buttons.play.onclick=e=>go(hops[step+1],true,true,e.shiftKey);
    document.addEventListener('keydown',e=>{
        if(e.defaultPrevented||!canRun()||document.querySelector('dialog[open]')||e.key!=='Escape')return;
        if(!targets.hidden)targets.hidden=true;
        else if(journey)stop();
        else if(nav||lock&&!prefs.route){nav=false;aim(null);hover=cursor=null;}
        else return;
        e.preventDefault();
    },{capture:true,signal});
    function point(e){
        const r=hud.getBoundingClientRect();
        return {x:e.clientX-r.left,y:e.clientY-r.top};
    }
    function hit(e){
        cursor=point(e);
        return acquire(model.nodes,marks,cursor.x,cursor.y,hover,nav);
    }
    function edgeAt({x,y}){
        let best,gap=4;
        for(const e of model.edges){
            const {a,b}=e;
            if(a.d<=0||b.d<=0)continue;
            const dx=b.x-a.x,dy=b.y-a.y;
            const t=clamp(((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
            const d=Math.hypot(x-a.x-dx*t,y-a.y-dy*t);
            if(d<gap){gap=d;best=e;}
        }
        return best;
    }
    function pan(dx,dy,scale){
        cam.at=cam.at.map((c,k)=>c+scale*(view.up[k]*dy-view.right[k]*dx));
    }
    function zoom(factor,at){
        if(!cam||!view)return;
        stop();
        const old=cam.d;
        cam.d=clamp(old/factor,1.05,fitDistance*4);
        if(at)pan(at.x-view.cx,at.y-view.h/2,(cam.d-old)/view.f);
        cam.fit=false;hover=cursor=null;invalidate();
    }
    hud.onwheel=e=>{
        e.preventDefault();
        zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode?16:1),-240,240)*.0018),point(e));
    };
    hud.oncontextmenu=e=>e.preventDefault();
    hud.onpointerdown=e=>{
        if(!view||drag)return;
        targets.hidden=true;hud.focus();hud.setPointerCapture(e.pointerId);
        drag={...point(e),button:e.button,cancelled:!!journey};
        stop();
    };
    hud.onpointermove=e=>{
        if(!view||journey)return;
        if(!drag){hover=hit(e);invalidate(false);return;}
        const {x,y}=point(e),dx=x-drag.x,dy=y-drag.y;
        if((e.buttons&3)===3)drag.chord=true;
        if(!drag.moved&&Math.hypot(dx,dy)<4)return;
        if(!drag.moved)drag.axis=Math.abs(dx)>=Math.abs(dy)?'yaw':'pitch';
        drag.moved=true;drag.x=x;drag.y=y;
        if(drag.chord)cam.roll+=dx*.005;
        else if(drag.button===2){
            if(drag.axis==='yaw')cam.yaw-=dx*.005;
            else cam.pitch=clamp(cam.pitch+dy*.005,-1.48,1.48);
        }else pan(dx,dy,cam.d/view.f);
        cam.fit=false;hover=cursor=null;invalidate();
    };
    hud.onpointerleave=()=>{cursor=hover=null;invalidate(false);};
    hud.onpointercancel=()=>{drag=null;};
    hud.onpointerup=e=>{
        const start=drag;drag=null;
        if(!start||start.moved||start.chord||start.cancelled)return;
        const p=hit(e);
        if(start.button===2){
            const n=p?.fieldMark?null:p;
            menu.open(e.clientX,e.clientY,n,n?null:edgeAt(cursor),prefs.selected);
        }else if(nav)aim(p);
        else if(p?.group)actions.choose(p.group);
        else if(p)actions.visit(p.id);
        else {
            const field=!prefs.route&&anchors.find(m=>m.shown&&Math.abs(m.x-cursor.x)<m.half&&Math.abs(m.y-cursor.y)<12);
            if(field)aim(field);else actions.deselect();
        }
    }
    function show(data,settings,names,tint,reset){
        music(!!canRun(),config.musicVolume,config.musicAuto);
        const switched=settings.tab!==prefs?.tab;
        const newPath=settings.route!==prefs?.route;
        const filtered=settings.tag||settings.kind||settings.category||settings.origin||settings.omit.length;
        const key=JSON.stringify([settings.tag,settings.kind,settings.category,settings.origin,settings.hidden,
            settings.omit,settings.met,filtered&&settings.focus,settings.mode]);
        const rebuild=previous!==data||switched||key!==stamp;
        const arrived=journey==null&&lock&&lock.id===settings.selected&&distance(cam.at,lock.xyz)<.0001;
        stop();menu.close();drag=null;lead=[];
        if(switched||newPath){nav=false;lock=cursor=hover=null;step=0;targets.hidden=true;}
        prefs=settings;
        if(rebuild){
            const next=scene(data,settings,names,tint);
            if(next.nodes.some(p=>!(p.group?.xyz??p.xyz)))throw Error(L('Missing space coordinates','缺少三维坐标'));
            model=next;
            ({marks,anchors,all,byId}=prepare(model));
            engine.upload(model.nodes,model.edges);
            beacons.replaceChildren();
            ctx.save();ctx.font='500 18px "Segoe UI",sans-serif';
            for(const p of anchors){
                const el=p.el=document.createElement('button');
                el.type='button';el.textContent=p.title;
                el.style.setProperty('--field',p.color);
                el.onclick=()=>aim(p);el.disabled=!!settings.route;
                p.em=ctx.measureText(p.title).width/18+.12*p.title.length+.65;
                beacons.append(el);
            }
            ctx.restore();
            hover=cursor=null;
            if(lock)lock=lock.fieldMark?marks.find(p=>p.title===lock.title):byId.get(lock.id);
            targets.hidden=true;
            previous=data;stamp=key;
        }
        selection=byId.get(prefs.selected)??model.nodes.find(n=>n.group?.members.includes(prefs.selected));
        hops=prefs.route?.ids.map(id=>byId.get(id))??[];
        if(hops.some(p=>!p))throw Error(L('Incomplete route','路径节点未完全加载'));
        if(!cam||switched||reset&&!selection&&!hops.length)fit();
        else if(rebuild)fitDistance=fitSize();
        if(hops.length&&newPath){
            step=0;lock=hops[0];cam={...cam,...arrival(lock)};
        }else if(reset&&selection&&!hops.length&&!arrived){
            lock=null;
            cam={...cam,...arrival(selection)};
        }
        update();invalidate();
    }
    return {mode,show,fit,zoom,reset:fit,
        flows:()=>model.edges.filter(e=>e.flow).map(e=>e.flow),visible:()=>model.nodes.map(p=>p.id),
        checkpoint:()=>({manual:prefs.manual,camera:{...cam,universe:true,spaceVersion:2}}),
        restore(saved){
            stop();cam={...saved};
            if(saved.spaceVersion!==2){
                if(selection&&distance(saved.at.map(x=>2*x),selection.xyz)<.1)Object.assign(cam,arrival(selection));
                else {cam.at=saved.at.map(x=>x*2);cam.d*=2;}
            }
            invalidate();
        },
        hint(item){
            lead=[];
            const counts=[];
            if(item&&model)for(const unit of [item.source,item.target]){
                const members=new Set(unit.members);
                const hits=model.nodes.filter(p=>p.group?p.id===unit.id:members.has(p.id));
                lead.push(...hits);counts.push(hits[0]?.group?members.size:hits.length);
            }
            invalidate(false);return counts;
        },
        dispose(){
            abort.abort();observer.disconnect();cancelAnimationFrame(raf);menu.close();
            engine.dispose();host.replaceChildren();
        }
    };
}
