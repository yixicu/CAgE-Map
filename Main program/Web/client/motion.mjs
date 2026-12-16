import {config} from './preferences.mjs';
import {outline,planeTransform} from './space.mjs';

// A single viewport-sized layer while navigating. Coordinates and links come
// from the live projection. SVG remains the source for picking and export.
export function motionLayer(root,model,width,height,plane){
    const layer=document.createElement('canvas');
    const screen=layer.getContext('2d');
    if(!screen)return null;
    const pad=48,ratio=Math.min(devicePixelRatio,1.5,Math.sqrt(4000000/(width*(height+2*pad))));
    layer.className='motion-layer';
    layer.setAttribute('aria-hidden','true');
    layer.width=Math.ceil(width*ratio);layer.height=Math.ceil((height+2*pad)*ratio);
    const board=root.querySelector('.board');
    const {nodes,edges,relief}=model;
    // Soft washes contain no sharp detail. Rasterize them on a small grid,
    // independent of device pixel ratio, before drawing sharp lines and marks.
    const field=document.createElement('canvas');
    const step=6;
    field.width=Math.ceil(width/step);field.height=Math.ceil((height+2*pad)/step);
    const mist=field.getContext('2d'),washes=new Map(),shapes=new Map();
    function glow(color){
        if(washes.has(color))return washes.get(color);
        const fill=mist.createRadialGradient(0,0,0,0,0,1);
        fill.addColorStop(0,color);fill.addColorStop(1,'transparent');
        washes.set(color,fill);
        return fill;
    }
    const labels=nodes.filter(n=>n.upper||n.onPath||n.chosen||!n.crowded);
    // Points arriving from the rear have no SVG wash. Reuse the measured
    // front hemisphere until the precise neighbourhood is rebuilt on release.
    let defaultWash={r:45,alpha:.26};
    if(nodes[0]?.view&&config.regions){
        let count=0,r=0,alpha=0;
        for(const n of nodes)if(n.wash){
            r+=n.wash.r;alpha+=n.wash.alpha;count++;
        }
        if(count)defaultWash={r:r/count,alpha:alpha/count};
    }
    const paper=relief&&getComputedStyle(root).getPropertyValue('--canvas').trim();
    const shadow=glow('#070e23');
    // Every point of a dragged field gets the same affine transform. Render
    // each body once. Only cross-field curves need new endpoints per frame.
    // Wide outliers and maps with many tiny fields use the direct pass.
    let cache;
    function cacheFields(z,size){
        if(model.zones.size>48||labels.length)return null;
        const tiles=[],bridges=[],ends=new Set();
        let pixels=0;
        for(const g of model.zones.values()){
            let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
            for(const n of g.nodes){
                const r=Math.max(18,(n.wash?.r??0)*z);
                left=Math.min(left,n.x*z-r);top=Math.min(top,n.y*z-r);
                right=Math.max(right,n.x*z+r);bottom=Math.max(bottom,n.y*z+r);
            }
            const w=Math.ceil((right-left)*ratio),h=Math.ceil((bottom-top)*ratio);
            pixels+=w*h;
            if(pixels>Math.min(5000000,3*layer.width*layer.height)||w>layer.width||h>layer.height)return null;
            tiles.push({g,left,top,w,h,links:[]});
        }
        for(const e of edges){
            if(e.a.zone===e.b.zone)tiles[e.a.zone.index].links.push(e);
            else {bridges.push(e);ends.add(e.a);ends.add(e.b);}
        }
        for(const t of tiles){
            const tile=t.tile=document.createElement('canvas');
            tile.width=t.w;tile.height=t.h;
            const ctx=tile.getContext('2d');
            if(!ctx)return null;
            render(ctx,t.g.nodes,t.links,[],{x:-t.left,y:-t.top-pad,z},size);
        }
        return {tiles,bridges,ends};
    }
    // A stem is a membership guide, never a recorded relation. Bound their
    // visual density during orbit, keeping selected members in every frame.
    const stems=relief?.places.map(p=>{
        const step=Math.ceil(p.base.length/16);
        return [p,p.base.filter((b,i)=>b.chosen||i%step===0)];
    });
    // At a distance the entire base deck is a single affine surface. Keep
    // labels, stems, upper groups and all inter-level curves independent.
    let plate,grid,axes;
    function cacheDeck(cam,size){
        const {z}=cam,base=[];
        let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
        for(const n of nodes)if(!n.upper){
            if(n.chosen||n.onPath||size(n)>5)return;
            base.push(n);
            const r=Math.max(20,(n.wash?.r??0)*z);
            left=Math.min(left,n.x*z-r);top=Math.min(top,n.y*z-r);
            right=Math.max(right,n.x*z+r);bottom=Math.max(bottom,n.y*z+r);
        }
        const w=Math.ceil((right-left)*ratio),h=Math.ceil((bottom-top)*ratio);
        if(!base.length||w>layer.width||h>layer.height)return;
        const image=document.createElement('canvas');
        image.width=w;image.height=h;
        const ctx=image.getContext('2d');
        if(!ctx)return;
        const active=new Set(labels),links=[],flows=[];
        for(const [p,list] of stems)for(const b of list)active.add(b);
        for(const e of edges){
            if(e.lifted){flows.push(e);active.add(e.a);active.add(e.b);}
            else links.push(e);
        }
        render(ctx,base,links,[],{x:-left,y:-top-pad,z},size);
        const depth=base[0].height;
        return {image,active,flows,axes,depth,
            x:left-z*(width/2+axes[2]*depth),y:top-z*(height/2+axes[5]*depth)};
    }
    function projected(next){
        axes=next;
        if(!plate)return;
        const [a,b,c,d]=plate.matrix=planeTransform(plate.axes,next);
        // Refresh after a large change of foreshortening to keep dots round.
        const det=a*d-b*c;
        if(det<.65||det>1.5||a*a+b*b+c*c+d*d>3*det){
            plate.image.width=0;plate=null;
        }
        return plate?.active;
    }
    let sky;
    function paint(cam,size,pose,guides,view,backdrop){
        sky=view;
        if(!layer.isConnected){
            root.insertBefore(layer,plane?board:board.nextSibling);
            board.classList.add('navigating');
            if(pose)cache=cacheFields(cam.z,size);
        }
        // A continuous wheel gesture can enter and leave the close-up without
        // replacing its preview canvas or waiting for the final SVG redraw.
        if(!grid&&(!plane||sky)){
            grid=document.createElementNS(board.namespaceURI,'svg');
            grid.setAttribute('class',sky?'motion-grid':'motion-grid guides');
            grid.setAttribute('aria-hidden','true');
            if(stems)grid.style.setProperty('--deck-label',12/cam.z+'px');
            layer.before(grid);
        }
        if(grid)grid.innerHTML=backdrop||(guides?`<g transform="translate(${cam.x} ${cam.y}) scale(${cam.z})">${guides}</g>`:'');
        if(stems&&!plate&&nodes.length>500)plate=cacheDeck(cam,size);
        if(plate)return render(screen,plate.active,plate.flows,labels,cam,size);
        if(!cache)return render(screen,nodes,edges,labels,cam,size,pose);
        render(screen,cache.ends,cache.bridges,[],cam,size,pose,true);
        screen.globalAlpha=1;
        for(const {g,tile,left,top,w,h} of cache.tiles){
            const p=pose.get(g);
            screen.save();
            if(p)screen.transform(p.a,p.b,p.b,p.c,p.tx,p.ty);
            screen.drawImage(tile,left,top,w/ratio,h/ratio);
            screen.restore();
        }
    }
    function render(ctx,nodes,edges,labels,cam,size,pose,linksOnly=false){
        const {x,y,z}=cam,scale=Math.sqrt(z),left=-x,top=-y-pad;
        const right=left+ctx.canvas.width/ratio,bottom=top+ctx.canvas.height/ratio;
        ctx.resetTransform();
        ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
        mist.resetTransform();mist.clearRect(0,0,field.width,field.height);
        for(const n of nodes){
            const p=pose?.get(n.zone),u=n.x*z,v=n.y*z;
            const px=n.px=p?p.a*u+p.b*v+p.tx:u,py=n.py=p?p.b*u+p.c*v+p.ty:v;
            n.back=n.view?.[2]<0;
            if(linksOnly)continue;
            n.screenSize=size(n);
            const wash=n.wash??defaultWash,r=wash.r*z;
            if(sky?.blend===1||plate||n.back||n.upper||!config.regions||px+r<left||px-r>right||py+r<top||py-r>bottom)continue;
            mist.globalAlpha=(1-(sky?.blend??0))*wash.alpha*(config.canvasTheme==='light' ? .12 : .19);
            mist.setTransform(r/step,0,0,r/step,(px-left)/step,(py-top)/step);
            mist.fillStyle=glow(n.color);
            mist.fillRect(-1,-1,2,2);
        }
        ctx.globalAlpha=1;
        if(!plate&&!linksOnly&&config.regions)ctx.drawImage(field,0,0,field.width*ratio*step,field.height*ratio*step);
        ctx.setTransform(ratio,0,0,ratio,x*ratio,(y+pad)*ratio);
        if(plate){
            const {image,matrix,depth}=plate;
            ctx.save();
            ctx.translate(z*(width/2+axes[2]*depth),z*(height/2+axes[5]*depth));
            if(matrix)ctx.transform(...matrix,0,0);
            ctx.drawImage(image,plate.x,plate.y,image.width/ratio,image.height/ratio);
            ctx.restore();
        }
        if(stems&&ctx===screen){
            ctx.strokeStyle='#c2d7ff';ctx.globalAlpha=.07;ctx.lineWidth=1;
            ctx.beginPath();
            for(const [p,list] of stems)for(const b of list){
                ctx.moveTo(b.px,b.py);ctx.lineTo(p.px,p.py);
            }
            ctx.stroke();
        }
        const alpha=config.edgeOpacity/100;
        ctx.lineJoin='round';
        for(const e of edges){
            const {a,b}=e,ax=a.px,ay=a.py,bx=b.px,by=b.py;
            // At overview scale, ordinary links on the hidden hemisphere
            // contribute very little. Preserve selected links and paths.
            if(a.back&&b.back&&!e.direct&&!e.onPath&&!e.flow&&a.screenSize<4&&b.screenSize<4)continue;
            let cx=(ax+bx)*.5,cy=(ay+by)*.5;
            if(a===b){cy-=34;}
            else if(a.view){
                // A quadratic through the projected great-circle midpoint.
                const u=a.view[0]+b.view[0],v=a.view[1]+b.view[1],w=a.view[2]+b.view[2];
                const k=Math.sqrt(u*u+v*v+w*w);
                if(k>.001){
                    const f=a.radius*z*(2/k-1);
                    cx+=f*u;cy+=f*v;
                }
            }else if(e.bend||e.lifted){
                const dx=bx-ax,dy=by-ay,d=Math.sqrt(dx*dx+dy*dy)||1;
                cx-=dy/d*e.bend*scale;cy+=dx/d*e.bend*scale;
                if(e.lifted)cy-=Math.min(100,d*.23)*scale;
            }
            // The entire curve lies in its control hull, including when both
            // endpoints are off screen but the link crosses the viewport.
            if(Math.max(ax,bx,cx)<left||Math.min(ax,bx,cx)>right||
                Math.max(ay,by,cy)<top||Math.min(ay,by,cy)>bottom)continue;
            ctx.globalAlpha=e.direct||e.onPath ? .9 : sky&&a.remote&&b.remote ? .032 : e.flow ? Math.min(1,alpha+.25) :
                a.back&&b.back ? .05 : a.back||b.back ? .13 : alpha*(relief ? .5 : .6);
            ctx.strokeStyle=e.onPath?'#ffe097':e.ink;
            ctx.lineWidth=e.flow?2.7:e.direct||e.onPath?2:1;
            if(e.inherited||e.verdict!=='met')ctx.setLineDash(e.inherited?[10,6]:[2,5]);
            ctx.beginPath();ctx.moveTo(ax,ay);
            if(a===b)ctx.bezierCurveTo(cx-32,cy-14,cx+32,cy-14,bx,by);
            else if(Math.abs(2*cx-ax-bx)+Math.abs(2*cy-ay-by)<2)ctx.lineTo(bx,by);
            else ctx.quadraticCurveTo(cx,cy,bx,by);
            if((e.direct||e.flow||e.onPath)&&config.arrows){
                const d=Math.hypot(bx-ax,by-ay);
                if(d>20){
                    const px=(ax+2*cx+bx)/4,py=(ay+2*cy+by)/4;
                    const u=4*(bx-ax)/d,v=4*(by-ay)/d;
                    ctx.moveTo(px-u-v,py-v+u);ctx.lineTo(px+u,py+v);ctx.lineTo(px-u+v,py-v-u);
                }
            }
            ctx.stroke();
            if(e.inherited||e.verdict!=='met')ctx.setLineDash([]);
        }
        if(linksOnly)return;
        for(const rear of [true,false])for(const n of nodes){
            if(n.back!==rear||plate&&!n.upper)continue;
            const x=n.px,y=n.py,r=n.screenSize;
            if(x+r<left||x-r>right||y+r<top||y-r>bottom)continue;
            // At globe overview a full path and border can cost more than
            // transforming the point. Keep the exact silhouette at rest.
            if(n.view&&r<(rear?4:1.8)&&!n.chosen&&!n.onPath){
                ctx.globalAlpha=rear ? .12 : n.dim ? .52 : 1;
                ctx.fillStyle=n.color;
                ctx.fillRect(x-r,y-r,r*2,r*2);
                continue;
            }
            const k=r/n.baseSize;
            if(plane&&(!sky||sky.guides.includes(n))&&axes&&k>=(sky ? .3 : .68)&&Math.abs(n.height)*z>=2*k){
                ctx.save();
                ctx.translate(x+n.dropX*z,y+n.dropY*z);
                ctx.scale(1.42*r,1.08*r);ctx.fillStyle=shadow;ctx.globalAlpha=.52;
                ctx.fillRect(-1,-1,2,2);
                ctx.restore();
            }else if(paper&&n.upper){
                ctx.save();
                ctx.translate(x,y+4*k);
                ctx.scale(r+30*k,r+24*k);ctx.fillStyle=glow(paper);ctx.globalAlpha=.8;
                ctx.fillRect(-1,-1,2,2);
                ctx.restore();
            }
            ctx.globalAlpha=rear ? .12 : sky&&n.remote ? .52 : n.dim ? .52 : 1;
            ctx.fillStyle=n.color;
            ctx.strokeStyle=n.chosen?'#ffefab':'#ffffffed';
            ctx.lineWidth=n.chosen?2.5:Math.max(.45,1.8*r/n.baseSize);
            if(n.shape==='circle'||r<1.7){
                ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill();ctx.stroke();
            }else{
                if(!shapes.has(n.shape))shapes.set(n.shape,new Path2D(outline(n.shape,1)));
                ctx.save();ctx.translate(x,y);ctx.scale(r,r);ctx.lineWidth/=r;
                ctx.fill(shapes.get(n.shape));ctx.stroke(shapes.get(n.shape));ctx.restore();
            }
        }
        ctx.globalAlpha=1;ctx.textAlign='center';ctx.lineWidth=3;
        ctx.strokeStyle=config.canvasTheme==='light'?'#fff':'#202b42';
        ctx.fillStyle=config.canvasTheme==='light'?'#202b42':'#fff';
        for(const n of sky?sky.guides:labels){
            if(!sky&&model.channels&&!n.chosen&&!n.onPath)continue;
            if(n.back||sky&&!sky.captions.has(n)||n.py<top-36||n.py>bottom||n.px+n.labelWidth<left||n.px-n.labelWidth>right)continue;
            ctx.font='600 '+n.font+'px system-ui';
            const above=sky?sky.captions.get(n)<0:n.labelAbove;
            const y=n.py+(above?-n.screenSize-5:n.screenSize+n.font+5);
            ctx.strokeText(n.label,n.px,y);ctx.fillText(n.label,n.px,y);
        }
    }
    function clear(){
        grid?.remove();
        layer.remove();
        board.classList.remove('navigating');
        for(const {tile} of cache?.tiles??[])tile.width=tile.height=0;
        cache=null;
        if(plate)plate.image.width=0;
        plate=null;
        layer.width=layer.height=0;
    }
    return {paint,clear,projected};
}
