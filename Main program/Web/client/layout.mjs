import {field,kind} from './icons.mjs';
import {config} from './preferences.mjs';
import {arrange} from './branches.mjs';
import {onSphere} from './space.mjs';
import {flowEdge,flowDirections,representatives} from './relief.mjs';

const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
// Evaluate a bounded set of screen-space drop positions once. Other nodes, including pins, stay put.
export function tidyDrop({nodes,edges,current},n,width,height,travel) {
    const limit=Math.min(travel*.45,28,Math.max(12,n.r*2.65));
    const near=[];
    let overlap=false;
    for(const q of nodes) {
        if(n===q)continue;
        const a=(q.u-n.u)*width,b=(q.v-n.v)*height,gap=n.r+q.r;
        const clearance=gap+Math.min(5,.45*n.r);
        if(Math.abs(a)>limit+clearance||Math.abs(b)>limit+clearance)continue;
        if(Math.hypot(a,b)<gap)overlap=true;
        near.push({a,b,clearance});
    }
    if(!overlap||limit<1)return [0,0];
    const x=(n.u-.5)*width,y=(n.v-.5)*height,links=[];
    const along=(x,y)=>current?(current.vertical?y:x):Math.hypot(x,y);
    for(const e of edges){
        const q=e.a===n?e.b:e.b===n?e.a:null;
        if(!q||q===n)continue;
        const a=(q.u-.5)*width,b=(q.v-.5)*height;
        links.push({a,b,distance:along(a,b),weight:field(n)===field(q) ? .64 : .24,
            order:(e.order||0)*(e.a===n?1:-1)});
    }
    function loss(dx,dy){
        let cost=1.1*Math.hypot(dx,dy);
        for(const {a,b,clearance} of near)cost+=4*Math.max(0,clearance-Math.hypot(a-dx,b-dy))**2;
        const distance=along(x+dx,y+dy);
        for(const link of links){
            cost+=link.weight*Math.hypot(x+dx-link.a,y+dy-link.b)/links.length;
            const inward=(distance-link.distance)*link.order;
            if(inward>0)cost+=Math.min(inward+6,24)/Math.sqrt(links.length);
        }
        return cost;
    }
    let best=loss(0,0),shift=[0,0];
    for(let r=1;r<=4;r++)for(let i=0;i<16;i++){
        const theta=(i+.25*r)*Math.PI/8;
        const dx=limit*r/4*Math.cos(theta),dy=limit*r/4*Math.sin(theta);
        const cost=loss(dx,dy);
        if(cost<best){best=cost;shift=[dx,dy];}
    }
    return shift;
}
export const neighborhoodLimit=50;
// @ cannot start a node or a macro group ID. Individual pins stay relative to this offset.
export const fieldKey=name=>'@field/'+name;
const tones=new Map(Object.entries({
    使用:'#9fb7de',前提:'#e39aab',导出:'#80c7b8',定义依赖:'#c0a1dc',实例:'#e4b882',化为:'#aaca90',例证:'#db9b82',类比:'#87c1d2',
    Uses:'#9fb7de',Premise:'#e39aab',Implies:'#80c7b8',Defines:'#c0a1dc',Example:'#e4b882',Analogy:'#87c1d2',
    Requires:'#e39aab',Derives:'#74c5ac','Instance of':'#e4b882','Reduces to':'#aaca90',Contradicts:'#de7989',矛盾:'#de7989'
}));
export function relationColor(type) {
    if (tones.has(type)) return tones.get(type);
    let h=2166136261;
    for (const c of type) h=Math.imul(h^c.codePointAt(0),16777619);
    return `hsl(${(h>>>0)%360} 48% 71%)`;
}

// Rank one hop at a time. Each parent contributes at most once, even with parallel links.
function neighborhood(queue,map,center,depth,budget) {
    const primary=field(center),shared=new Set([primary,...(center.facets.secondaryFields??[])]);
    const affinity=n=>field(n)===primary?2:Number(shared.has(field(n))||!!n.facets.secondaryFields?.some(f=>shared.has(f)));
    for(let first=0;first<queue.length;){
        const next=[],end=queue.length;
        for(;first<end;first++){
            const n=queue[first];
            if(depth&&n.level>=depth)continue;
            for(const id of n.neighbours){
                const near=map.get(id);
                if(near.level===Infinity){
                    near.level=n.level+1;near.parent=n;
                    near.affinity=affinity(near);near.via=0;
                    next.push(near);
                }
                if(near.level===n.level+1)near.via++;
            }
        }
        next.sort((a,b)=>b.affinity-a.affinity||b.via-a.via||
            b.neighbours.size-a.neighbours.size||(a.id<b.id?-1:a.id>b.id?1:0));
        for(const n of next)queue.push(n);
        if(queue.length>budget)break;
    }
}

// Only the view is sampled. Retain every assertion between the selected endpoints.
export function scene(data,settings,names,tint) {
    const {origin,category,met,route}=settings;
    const focus=route?.ids[0]||settings.focus;
    const depth=focus&&!settings.allNodes?settings.depth:0;
    const macro=settings.surface!=='strata'&&!route&&(data.round!==0||data.destinationRound!==0);
    const onPath=new Set(route?.ids);
    const pathEdges=new Set(route?.edgeIds);
    let nodes=data.nodes.filter(n=>n.id===focus||onPath.has(n.id)||((!origin||origin===n.origin)&&
        (!category||field(n)===category||n.facets.secondaryFields?.includes(category))&&(!settings.kind||kind(n)===settings.kind)&&
        (!settings.tag||n.facets.tags?.includes(settings.tag))));
    let edges=data.edges.filter(e=>pathEdges.has(e.id)||((!met||e.verdict==='met')&&!settings.hidden.includes(e.predicate)));
    if (macro) {
        const label=representatives(data,names);
        nodes=data.groups.map(group=>{
            const {n,title}=label(group);
            return {...n,id:group.id,group,title};
        });
        edges=data.flows.map((f,i)=>flowEdge(f,i,relationColor));
        // The drawn arrow follows the assertion. Placement follows prerequisites.
        if(data.round===data.destinationRound){
            const {net,margins}=data.directions??flowDirections(data.flows,data.edges);
            for(const [i,edge] of edges.entries()){
                if(settings.mode==='network')edge.order=Math.sign(net[i]);
                if(margins[i]!=null)edge.trend={net:net[i],margin:margins[i]};
            }
        }
    }
    const map=new Map(nodes.map(n=>[n.id,{...n,neighbours:new Set(),color:tint(n),level:Infinity}]));
    edges=edges.filter(e=>map.has(e.subject)&&map.has(e.object));
    for (const e of edges) {
        map.get(e.subject).neighbours.add(e.object);
        map.get(e.object).neighbours.add(e.subject);
    }
    const center=[...map.values()].find(n=>macro?n.group.members.includes(focus):n.id===focus)??
        (!depth&&[...map.values()].filter(n=>!settings.omit.includes(n.id)).sort((a,b)=>b.neighbours.size-a.neighbours.size)[0]);
    if (!center) return {nodes:[],edges:[]};
    const cross=macro&&data.round!==data.destinationRound;
    const queue=macro?[...map.values()].filter(n=>n.group.members.includes(focus)):[center];
    if (!queue.length) queue.push(center);
    if (route) for (const id of route.ids.slice(1)) if (map.has(id)) queue.push(map.get(id));
    for (const n of queue) n.onPath=onPath.has(n.id);
    queue.forEach((n,i)=>n.level=route&&i>0?1:0);
    const limited=(settings.allNodes===false||route)&&nodes.length>neighborhoodLimit;
    if(limited)neighborhood(queue,map,center,depth,neighborhoodLimit+settings.omit.length);
    else for (const n of queue) {
        if (depth && n.level>=depth) continue;
        for (const id of n.neighbours) {
            const near=map.get(id);
            if (near.level!==Infinity) continue;
            near.level=n.level+1;
            near.parent=n;
            queue.push(near);
        }
    }
    if (!depth&&(!limited||!focus&&queue.length<=neighborhoodLimit)) for (const n of map.values()) if (n.level===Infinity) { n.level=3; queue.push(n); }
    // Hide after traversal so a hidden junction does not silently hide its neighbours.
    const shown=macro?queue:queue.filter(n=>n.onPath||!settings.omit.includes(n.id));
    nodes=limited?shown.slice(0,Math.max(neighborhoodLimit,onPath.size)):shown;
    const ids=new Set(nodes.map(n=>n.id));
    edges=edges.filter(e=>ids.has(e.subject)&&ids.has(e.object)).map(e=>({...e}));
    const same=new Map();
    for (const e of edges) {
        e.onPath=pathEdges.has(e.id);
        e.a=map.get(e.subject);
        e.b=map.get(e.object);
        const key=[e.a.id,e.b.id].sort().join('\n');
        if (!same.has(key)) same.set(key,[]);
        same.get(key).push(e);
    }
    for (const row of same.values()) row.forEach((e,i)=>{
        e.lane=(i-(row.length-1)/2)*18;
        e.bend=row.length===1?12:(e.a.id>e.b.id?-1:1)*(i-(row.length-1)/2)*39;
    });
    return {nodes,edges,center,macro,cross,truncated:shown.length>nodes.length};
}

function layout({nodes,edges,center,cross},w,h,pins,mode,unit,base) {
    if (!center) return;
    for (const n of nodes) {
        n.r=n===center?18:Math.min(15,6+Math.sqrt(n.neighbours.size)*2+(n.group?Math.log2(n.group.members.length):0));
        if (pins[n.id]?.length===2) {
            n.x=pins[n.id][0]*w; n.y=pins[n.id][1]*h;
            n.fixed=true;
        }
    }
    if (cross) {
        const sources=new Set(edges.map(e=>e.a));
        const columns=[nodes.filter(n=>sources.has(n)),nodes.filter(n=>!sources.has(n))];
        columns.forEach((column,side)=>column.forEach((n,i)=>{
            if(n.fixed)return;
            n.x=w*(side?.78:.22);
            n.y=45+(i+.5)*(h-90)/column.length;
        }));
        return;
    }
    const current=arrange(nodes,edges,w,h,mode,config,base);
    if(mode==='layers'||edges.length>240)return current;
    // Test just the nearby obstacles once per edge. A curve can clear a sibling
    // even when the straight chord of a wide branch passes through it.
    // Keep a clear span straight. A mandatory bend makes adjacent spokes cross again.
    const candidates=[0,12,-12,27,-27,65,-65,95,-95,130,-130,165,-165];
    const cost=new Float64Array(candidates.length);
    for(const e of edges){
        const {a,b}=e;
        if(a===b||e.bend!==12)continue;
        const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||1;
        const length=d*unit;
        let count=3;
        while(count<candidates.length&&candidates[count]<length*.62+12)count+=2;
        for(let i=0;i<count;i++)cost[i]=Math.abs(candidates[i])*.22;
        for(const n of nodes) {
            if(n===a||n===b)continue;
            const t=((n.x-a.x)*dx+(n.y-a.y)*dy)/(d*d);
            if(t<=0||t>=1)continue;
            const normal=((n.y-a.y)*dx-(n.x-a.x)*dy)*unit/d;
            if(Math.abs(normal)>125)continue;
            const glyph=n.r+7;
            const label=(n.r+15)*dx/d;
            for(let i=0;i<count;i++){
                const gap=normal-2*t*(1-t)*candidates[i];
                cost[i]+=6*Math.max(0,glyph-Math.abs(gap))+.4*Math.max(0,24-Math.abs(gap+label));
            }
        }
        let best=0;
        for(let i=1;i<count;i++)if(cost[i]<cost[best])best=i;
        e.bend=candidates[best];
    }
    return current;
}
// Each tab keeps a bounded set of world frames. BFS only controls visibility.
// A smaller window, a different focus and opening the reader must not rerun the solver.
const frames=new WeakMap();
export const spacingScale=()=>config.spacing/100*(.76+.24*Math.sqrt(config.repulsion/100));
export const resetFrame=tab=>frames.delete(tab);
export function place(data,model,settings,names,tint,tab,pinKey,pins,w,h) {
    let cache=frames.get(tab);
    if (!cache) frames.set(tab,cache=new Map());
    const key=[pinKey,config.axis,config.repulsion,config.attraction,config.spacing].join('|');
    let space=cache.get(key);
    if (!space) {
        if (cache.size>=6) cache.delete(cache.keys().next().value);
        space={ratio:clamp(w/h,.7,2.1),points:new Map(),bends:new Map()};
        cache.set(key,space);
    }
    const {ratio,points,bends}=space;
    // Changing the actual graph can turn an old leaf into a hub. Rebuild the
    // automatic frame, but never mistake navigation or a local page for an edit.
    let source;
    if(!settings.route) {
        source=data.local?data.total:JSON.stringify([
            data.nodes.map(n=>[n.id,field(n)]),
            data.edges.map(e=>[e.subject,e.object,e.order,!e.inherited&&e.verdict==='met'])
        ]);
        const topology=model.macro?source+'|'+JSON.stringify(data.groups.map(g=>[g.id,g.members])):source;
        if(space.topology!==undefined&&space.topology!==topology){points.clear();bends.clear();}
        space.topology=topology;
    }
    if (model.nodes.some(n=>!points.has(n.id))) {
        const clipped=settings.route||settings.allNodes===false&&data.nodes.length>neighborhoodLimit;
        // Solve on a copy. Do not mutate the displayed model or drop the current local focus.
        const seed=scene(data,clipped?settings:{...settings,focus:'',depth:0,omit:[],hidden:[],kind:'',category:'',tag:'',origin:'',met:false},names,tint);
        const count=seed.nodes.length;
        const area=Math.max(370000,count*17200,seed.cross?count**2*2900*ratio:0);
        const width=Math.max(560,Math.sqrt(area*ratio),480*ratio),height=width/ratio;
        const fixed=Object.create(null);
        const k=spacingScale();
        for (const n of seed.nodes) {
            const p=points.get(n.id);
            const pin=pins[n.id];
            if (p&&pin?.length===2) fixed[n.id]=pin.map(v=>.5+(v-.5)/k);
            else if (p) fixed[n.id]=[.5+(p.u-.5)/k,.5+(p.v-.5)/k];
        }
        const full=!clipped&&!data.local&&settings.mode==='network';
        const reuse=cache.base?.source===source&&cache.base?.axis===config.axis&&cache.base?.ratio===ratio;
        const base=full&&seed.macro?{data,frame:reuse?cache.base.frame:null}:null;
        space.current=layout(seed,width,height,fixed,settings.mode,k*Math.min(w,h*ratio)/width,base);
        if(full&&space.current?.frame)cache.base={source,axis:config.axis,ratio,frame:space.current.frame};
        space.complete=seed.nodes.length;
        space.links=seed.edges.length;
        const fresh=[];
        for (const n of seed.nodes) {
            const p=points.get(n.id)??{u:.5+(n.x/width-.5)*k,v:.5+(n.y/height-.5)*k};
            fresh.push(p);
        }
        if (pinKey.endsWith(':sphere')&&!points.size) onSphere(fresh);
        else if (pinKey.endsWith(':sphere')) {
            // Fill the largest remaining angular gaps without shifting existing anchors.
            const slots=Array.from({length:384},(_,i)=>({u:i/384,v:(i*37%384)/384}));
            onSphere(slots);
            const occupied=seed.nodes.map(n=>points.get(n.id)?.unit).filter(Boolean);
            const nearest=slots.map(()=>-1);
            const add=v=>slots.forEach(({unit:[a,b,c]},i)=>nearest[i]=Math.max(nearest[i],a*v[0]+b*v[1]+c*v[2]));
            occupied.forEach(add);
            for (const p of fresh) if (!p.unit) {
                p.unit=slots[nearest.indexOf(Math.min(...nearest))].unit;
                add(p.unit);
            }
        }
        seed.nodes.forEach((n,i)=>points.set(n.id,fresh[i]));
        for (const e of seed.edges) bends.set(e.id,e.bend);
        if (points.size>640&&points.size>seed.nodes.length) {
            const known=new Set(seed.nodes.map(n=>n.id));
            for (const id of points.keys()) if (!known.has(id)) points.delete(id);
            bends.clear();
        }
    }
    if(space.current&&model.nodes.length===space.complete&&model.edges.length===space.links&&!settings.route){
        model.current=space.current;
    }
    for (const n of model.nodes) {
        Object.assign(n,points.get(n.id));
        const p=pins[n.id];
        if (p?.length===2) [n.u,n.v]=p;
        if (p?.length===3) n.unit=p;
        const offset=pins[fieldKey(field(n))];
        if(offset?.length===2){n.u+=offset[0];n.v+=offset[1];}
    }
    for (const e of model.edges) e.bend=bends.get(e.id)??e.bend;
    return ratio;
}
