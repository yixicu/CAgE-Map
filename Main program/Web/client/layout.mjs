import {field,kind} from './icons.mjs';
import {config} from './preferences.mjs';
import {onSphere} from './space.mjs';
import {flowEdge,representatives} from './relief.mjs';

const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const vertexCount=160;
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

// Only draw a bounded neighbourhood. Never merge parallel assertions in storage.
export function scene(data,settings,names,tint) {
    const {origin,category,met,route}=settings;
    const focus=route?.ids[0]||settings.focus;
    const depth=focus?settings.depth:0;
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
    for (const n of queue) {
        if (depth && n.level>=depth) continue;
        for (const id of n.neighbours) {
            const near=map.get(id);
            if (near.level!==Infinity) continue;
            near.level=n.level+1;
            near.parent=n;
            queue.push(near);
        }
    }
    if (!depth) for (const n of map.values()) if (n.level===Infinity) { n.level=3; queue.push(n); }
    // Hide after traversal so a hidden junction does not silently hide its neighbours.
    const shown=macro?queue:queue.filter(n=>n.onPath||!settings.omit.includes(n.id));
    nodes=shown.slice(0,vertexCount);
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

function layout({nodes,edges,center,cross},w,h,pins,mode) {
    if (!center) return;
    const sorted=nodes.filter(n=>n!==center).sort((a,b)=>a.color.localeCompare(b.color)||a.title.localeCompare(b.title));
    const inner=sorted.filter(n=>n.level<=1);
    const outer=sorted.filter(n=>n.level>1);
    const byField=[...new Set(sorted.map(n=>n.color))];
    center.x=w/2; center.y=h/2;
    function ring(items,r,phase) {
        items.forEach((n,i)=>{
            const angle=2*Math.PI*i/items.length+phase;
            n.angle=angle;
            n.x=w/2+Math.cos(angle)*(w/2-65)*r;
            n.y=h/2+Math.sin(angle)*(h/2-55)*r;
        });
    }
    ring(inner,outer.length?.65:.87,-1.85);
    outer.sort((a,b)=>(a.parent?.angle??0)-(b.parent?.angle??0));
    ring(outer,.99,-1.95);
    if (cross) {
        const sources=new Set(edges.map(e=>e.a));
        const columns=[nodes.filter(n=>sources.has(n)),nodes.filter(n=>!sources.has(n))];
        columns.forEach((column,side)=>column.forEach((n,i)=>{
            n.x=w*(side?.78:.22);
            n.y=45+(i+.5)*(h-90)/column.length;
        }));
    }
    for (const n of nodes) {
        n.r=n===center?18:Math.min(15,6+Math.sqrt(n.neighbours.size)*2+(n.group?Math.log2(n.group.members.length):0));
        if (pins[n.id]?.length===2) {
            n.x=pins[n.id][0]*w; n.y=pins[n.id][1]*h;
            n.fixed=true;
        }
        n.ax=n.x; n.ay=n.y;
        if (mode==='field' && n!==center) {
            const angle=2*Math.PI*byField.indexOf(n.color)/byField.length;
            n.ax=w*(.5+.32*Math.cos(angle)); n.ay=h*(.5+.32*Math.sin(angle));
        }
    }
    if (cross) return;
    if (mode==='layers') {
        // Signed shortest-hop columns keep cycles finite and preserve every edge.
        const out=new Map(nodes.map(n=>[n,new Set()]));
        for (const {a,b} of edges) out.get(a).add(b);
        const columns=new Map();
        center.side=0;
        for (const n of nodes) {
            if (n!==center) n.side=n.parent?.side||(out.get(n.parent)?.has(n)?1:-1);
            const col=Math.min(4,n.level)*n.side;
            if (!columns.has(col)) columns.set(col,[]);
            columns.get(col).push(n);
        }
        [...columns.keys()].sort((a,b)=>a-b).forEach((col,i)=>{
            const group=columns.get(col);
            group.forEach((n,j)=>{
                if (n.fixed) return;
                const across=columns.size===1?.5:i/(columns.size-1),along=(j+.5)/group.length;
                n.x=70+(w-140)*(config.axis==='vertical'?along:across);
                n.y=22+(h-56)*(config.axis==='vertical'?across:along);
            });
        });
        return;
    }
    // Soft radial anchors, attraction along actual edges and rectangular label clearance.
    for (let step=0;step<125;step++) {
        for (const n of nodes) {
            n.dx=(n.ax-n.x)*.075; n.dy=(n.ay-n.y)*.075;
        }
        for (const {a,b} of edges) {
            const pull=.00011*config.attraction*(a===center||b===center ? .55 : 1);
            const dx=(a.x-b.x)*pull,dy=(a.y-b.y)*pull;
            a.dx-=dx; b.dx+=dx; a.dy-=dy; b.dy+=dy;
        }
        for (let i=0;i<nodes.length;i++) for (let j=i+1;j<nodes.length;j++) {
            const a=nodes[i],b=nodes[j],dx=a.x-b.x||.1,dy=a.y-b.y||.1;
            const x=dx/123,y=dy/90,d=Math.max(.03,Math.hypot(x,y));
            const repel=(d<1.16?(1.16-d)*.38:.004/(d*d))*config.repulsion/100;
            const fx=dx*repel/d,fy=dy*repel/d;
            a.dx+=fx; b.dx-=fx; a.dy+=fy; b.dy-=fy;
        }
        for (const n of sorted) if (!n.fixed) {
            n.x=clamp(n.x+n.dx,63,w-63);
            n.y=clamp(n.y+n.dy,28,h-50);
        }
    }
    // Choose a shallow curve that clears nearby nodes and their labels.
    if (nodes.length>70 || edges.length>240) return;
    for (const e of edges) {
        const {a,b}=e;
        if (a===b||e.bend!==12) continue;
        const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||1;
        let best=Infinity;
        for (const bend of [12,-12,50,-50,95,-95,158,-158]) {
            let cost=Math.abs(bend)*.015;
            for (const n of nodes) {
                if (n===a||n===b) continue;
                const t=((n.x-a.x)*dx+(n.y-a.y)*dy)/(d*d);
                if (t<0||t>1) continue;
                const normal=((n.y-a.y)*dx-(n.x-a.x)*dy)/d;
                const gap=normal-2*t*(1-t)*bend;
                cost+=Math.max(0,26-Math.abs(gap))+.2*Math.max(0,32-Math.abs(gap+(n.r+16)*dx/d));
            }
            if (cost<best) { best=cost; e.bend=bend; }
        }
    }
}
// Each tab keeps a bounded set of world frames. BFS only controls visibility.
// A smaller window, a different focus and opening the reader must not rerun the solver.
const frames=new WeakMap();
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
    if (model.nodes.some(n=>!points.has(n.id))) {
        const full=scene(data,{...settings,route:null,focus:'',depth:0,omit:[],hidden:[],kind:'',category:'',tag:'',origin:'',met:false},names,tint);
        const known=new Set(full.nodes.map(n=>n.id));
        const seed=model.nodes.every(n=>known.has(n.id))?full:model;
        const count=seed.nodes.length;
        const area=Math.max(370000,count*17200,seed.cross?count**2*2900*ratio:0);
        const width=Math.max(560,Math.sqrt(area*ratio),480*ratio),height=width/ratio;
        const fixed=Object.create(null);
        for (const n of seed.nodes) {
            const p=points.get(n.id);
            if (p) fixed[n.id]=[p.u,p.v];
        }
        layout(seed,width,height,fixed,settings.mode);
        const fresh=[];
        for (const n of seed.nodes) {
            const k=seed.cross?1:config.spacing/100;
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
        if (points.size>640) {
            for (const id of points.keys()) if (!seed.nodes.some(n=>n.id===id)) points.delete(id);
            bends.clear();
        }
    }
    for (const n of model.nodes) {
        Object.assign(n,points.get(n.id));
        const p=pins[n.id];
        if (p?.length===2) [n.u,n.v]=p;
        if (p?.length===3) n.unit=p;
    }
    for (const e of model.edges) e.bend=bends.get(e.id)??e.bend;
    return ratio;
}
