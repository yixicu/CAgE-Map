import {field} from './icons.mjs';
import {fieldLayout} from './currents.mjs';

const tau=2*Math.PI;
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const byId=(a,b)=>a.node.id<b.node.id?-1:a.node.id>b.node.id?1:0;

// Longest prerequisite chain in the DAG of strongly connected components.
// A cycle has a shared rank. A cross-reference alone never establishes precedence.
function rank(points) {
    let index=0;
    const stack=[],components=[];
    function visit(p) {
        p.low=p.index=++index;
        stack.push(p);
        for (const q of p.next) {
            if (!q.index) {visit(q);p.low=Math.min(p.low,q.low);}
            else if (!q.component) p.low=Math.min(p.low,q.index);
        }
        if (p.low!==p.index) return;
        const c={members:[],rank:0};
        let q;
        do { q=stack.pop();q.component=c;c.members.push(q); } while(q!==p);
        components.push(c);
    }
    for(const p of points) if(!p.index) visit(p);
    for(const c of components.reverse()) for(const p of c.members) {
        p.rank=c.rank;
        for(const q of p.next) if(q.component!==c) q.component.rank=Math.max(c.rank+1,q.component.rank);
    }
    // The reverse pass reserves room for every later consequence, including joins.
    for (const c of components.reverse()) {
        c.tail=0;
        for(const p of c.members)for(const q of p.next)if(q.component!==c)c.tail=Math.max(c.tail,1+q.component.tail);
    }
    return Math.max(0,...points.map(p=>p.rank));
}

// Keep adjacent fields near one another. Field identity is independent of palette reuse.
function sectors(points) {
    const fields=new Map();
    for(const p of points) {
        if(!fields.has(p.field)) fields.set(p.field,{roots:[],links:new Map(),size:0});
        p.sector=fields.get(p.field);
        p.sector.size++;
    }
    for(const p of points) for(const q of p.near) if(p.sector!==q.sector) {
        const links=p.sector.links;
        links.set(q.sector,(links.get(q.sector)||0)+1);
    }
    const rest=[...fields.values()].sort((a,b)=>b.size-a.size);
    // The sectors wrap around. Save a neighbour of the first field for the
    // other side of the seam when two continuations have equal support.
    const order=[rest.shift()];
    while(rest.length) {
        const links=order.at(-1).links;
        const score=f=>(links.get(f)||0)-.5*(order[0].links.get(f)||0);
        let best=0;
        for(let i=1;i<rest.length;i++) if(score(rest[i])>score(rest[best]))best=i;
        order.push(rest.splice(best,1)[0]);
    }
    return order;
}

function columns(points,w,h,vertical) {
    const directed=points.some(p=>p.next.size);
    const layers=new Map();
    for(const p of points) {
        const k=directed?p.rank:p.node.level;
        if(!layers.has(k))layers.set(k,[]);
        layers.get(k).push(p);
    }
    const rows=[...layers].sort(([a],[b])=>a-b).map(([,row])=>row);
    const position=row=>row.forEach((p,i)=>p.at=(i+.5)/row.length);
    for(const row of rows)position(row);
    // Alternating barycentric sweeps reduce crossings without changing ranks.
    for(let step=0;step<4;step++)for(const row of rows.reverse()){
        for(const p of row) {
            const links=directed?(step%2?p.prev:p.next):p.near;
            p.order=[...links].reduce((total,q)=>total+q.at,p.at)/(links.size+1);
        }
        row.sort((a,b)=>a.order-b.order);
        position(row);
    }
    // Very wide ranks can extend beyond the viewport. Never squeeze a long
    // column down to a few pixels per entry.
    const cross=Math.max(vertical?h-85:w-124,(rows.length-1)*(vertical?h/13:w/12));
    rows.forEach((row,i)=>row.forEach(({node:n,at})=>{
        if(n.fixed)return;
        const offset=rows.length===1?0:cross*(i/(rows.length-1)-.5);
        const along=(at-.5)*Math.max(vertical?w-124:h-85,row.length*(vertical?w/12:h/13));
        n.x=w/2+(vertical?along:offset);
        n.y=h/2+(vertical?offset:along);
    }));
}

// A single chain has no hub. Keep a directed, single-field chain on an outward
// spiral. For a chain crossing fields, fold the path in rows in traversal order.
function chain(points,depth,w,h) {
    if(points.some(p=>p.near.size>2))return false;
    const start=points.find(p=>p.near.size===1);
    if(!start)return false;
    const path=[start];
    let direction=0;
    for(const p of path){
        const next=[...p.near].find(q=>q!==path.at(-2));
        if(!next)break;
        direction+=Number(p.next.has(next))-Number(next.next.has(p));
        path.push(next);
    }
    if(path.length!==points.length)return false;
    if(direction<0)path.reverse();
    const length=path.length;
    if(length>5&&depth===length-1&&points.every(p=>p.field===start.field)){
        for(const p of path){
            p.spiral=true;
            p.radius=Math.sqrt((p.rank+.6)/(depth+.6));
            p.angle=p.radius*Math.sqrt(length)*2.45;
        }
    }else{
        const rows=length<=6?1:Math.max(2,Math.round(Math.sqrt(length*h/w)));
        const cols=Math.ceil(length/rows);
        path.forEach((p,i)=>{
            const row=Math.floor(i/cols);
            p.row=true;
            p.ax=w/2+(row%2?-1:1)*(i%cols-(cols-1)/2)*Math.min(w*.38,(w-124)/(cols-1));
            p.ay=rows===1?h/2:52+row*(h-104)/(rows-1);
        });
    }
    return true;
}

function spread(points,depth,fieldMode) {
    // Peel the periphery so a high-degree tree branch does not displace a dense core.
    const remaining=new Set(points);
    let shell=0;
    for(const p of points)p.degree=p.near.size;
    while(remaining.size) {
        let min;
        for(const p of remaining)if(!min||p.degree<min.degree)min=p;
        min.shell=shell=Math.max(shell,min.degree);
        remaining.delete(min);
        for(const q of min.near)q.degree--;
    }
    for(const p of points) {
        p.score=Math.log2(1+p.near.size)+p.shell+Number(!p.prev.size&&p.next.size>1);
        p.distance=Infinity;
    }
    // A popular downstream result cannot serve as the origin of its own prerequisites.
    const hub=points.filter(p=>!p.rank).reduce((a,b)=>a.score>=b.score?a:b);
    const queue=[hub];
    hub.distance=0;
    for(const p of queue)for(const q of p.near)if(q.distance===Infinity) {
        q.distance=p.distance+1;queue.push(q);
    }
    const fields=sectors(points),maxHop=Math.min(6,Math.max(1,queue.at(-1).distance));
    if(hub.near.size>1)hub.center=true;
    for(const p of points){
        p.leaf=p.near.size<=1&&!p.next.size;
        if(p.center)p.radius=0;
        else if(p.rank||p.component.tail){
            // A one-edge source can feed a late join. It belongs just upstream of
            // that join, while a one-edge consequence can use most of the slack.
            const slack=depth-p.rank-p.component.tail;
            const t=(p.rank+slack*(p.component.tail ? .52 : .88))/depth;
            p.radius=.11+.86*t;
        }else{
            const hop=Math.min(1,p.distance/maxHop),central=p.score/Math.max(hub.score,1);
            p.radius=p.leaf ? .94 : .18+.32*hop+.15*(1-central);
        }
        if(fieldMode&&!p.center)p.radius=.18+.78*p.radius;
    }
    // Each node gets one angular parent, chosen among closer neighbours in the same
    // field. Other contacts are retained as springs and remain visible on the canvas.
    for(const p of points) {
        const inner=[...p.near].filter(q=>q.sector===p.sector&&q.radius<p.radius&&!q.center);
        const priority=q=>Number(p.prev.has(q))*2+q.radius;
        const parent=inner.sort((a,b)=>priority(b)-priority(a)||byId(a,b))[0];
        if(!p.center)(parent?parent.children:p.sector.roots).push(p);
    }
    const weigh=p=>p.mass=1+p.children.reduce((sum,q)=>sum+weigh(q),0);
    const full=fields.reduce((sum,f)=>{
        f.mass=f.roots.reduce((v,p)=>v+weigh(p),0);
        return sum+f.mass;
    },0);
    let start=-Math.PI/2;
    for(const f of fields){
        f.span=tau*f.mass/(full||1);
        f.angle=start+f.span/2;
        start+=f.span;
    }
    function fan(nodes,angle,span,mass) {
        let start=angle-span/2;
        for(const p of nodes) {
            p.side=0;
            for(const q of p.near)if(q.sector!==p.sector)p.side+=Math.sin(q.sector.angle-angle);
        }
        nodes.sort((a,b)=>a.side-b.side||b.mass-a.mass||byId(a,b));
        for(const p of nodes) {
            const width=span*p.mass/mass;
            p.angle=start+width/2;
            if(p.children.length)fan(p.children,p.angle,width,p.mass-1);
            start+=width;
        }
    }
    // Redistribute the available angles by neighbour averages. Secondary
    // parents now influence the order without pulling a branch across a field.
    for(const f of fields){
        f.half=f.span*(fields.length===1 ? .5 : fieldMode ? .36 : .415);
        fan(f.roots,f.angle,2*f.half,f.mass);
        const row=points.filter(p=>!p.center&&p.sector===f);
        if(row.length<2)continue;
        for(let step=0;step<9;step++){
            const angles=row.map(p=>p.angle).sort((a,b)=>a-b);
            for(const p of row) {
                let sum=p.angle,count=1;
                for(const q of p.near)if(!q.center&&q.sector===f){sum+=q.angle;count++;}
                p.order=sum/count;
            }
            row.sort((a,b)=>a.order-b.order||byId(a,b));
            row.forEach((p,i)=>p.angle=.3*angles[i]+.7*p.order);
        }
    }
    // Wide fans need multiple radial lanes. Offset neighbouring spokes rather than
    // forcing hundreds of leaves onto the same circumference.
    const leaves=points.filter(p=>p.leaf).sort((a,b)=>a.angle-b.angle);
    const band=hub.near.size?Math.min(.6,leaves.length/180):1;
    leaves.forEach((p,i)=>{
        const parent=p.prev.values().next().value;
        const limit=parent&&!parent.leaf?Math.min(.9,parent.radius+.06):0;
        p.floor=hub.near.size?Math.max(.63,limit):0;
        p.radius=Math.max(p.floor,Math.sqrt(1-band*((i*.61803399+.5)%1)));
    });
}

// Only search where chords cross. Try nearby angles and feasible distances,
// keeping each candidate in its field and between prerequisites and successors.
function untangle(points,w,h) {
    if(points.reduce((n,p)=>n+p.near.size,0)>480)return;
    const links=[];
    for(const p of points) {
        p.r=Math.hypot(2*p.x/w-1,2*p.y/h-1);
        for(const q of p.near)if(byId(p,q)<0)links.push({p,q});
    }
    const side=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
    const crosses=(a,b,c,d)=>side(a,b,c)*side(a,b,d)<0&&side(c,d,a)*side(c,d,b)<0;
    const margin=Math.min(84,.06*Math.sqrt(w*h));
    const distance=p=>Math.hypot(p.x-w/2,p.y-h/2);
    let budget=1_000_000;
    function loss(p) {
        let total=0;
        for(const n of points)if(n!==p){
            const r=((n.x-p.x)**2+(n.y-p.y)**2)/(margin*margin);
            if(r<1)total+=.5*(1-r)**2;
        }
        for(const {p:a,q:b} of links)if(p!==a&&p!==b){
            // Crossing counts alone reward passing directly through a junction.
            const dx=b.x-a.x,dy=b.y-a.y,span=dx*dx+dy*dy;
            const t=(p.x-a.x)*dx+(p.y-a.y)*dy;
            if(t>0&&t<span&&side(a,b,p)**2<21**2*span)total+=1;
        }
        for(const q of p.near){
            total+=(p.sector===q.sector?8:.16)*(((p.x-q.x)/w)**2+((p.y-q.y)/h)**2);
            for(const link of links)if(crosses(p,q,link.p,link.q))total++;
        }
        budget-=p.near.size*links.length;
        return total;
    }
    for(let step=0;step<5;step++){
        const busy=new Set();
        for(let i=0;i<links.length;i++)for(let j=0;j<i;j++){
            const a=links[i],b=links[j];
            if(crosses(a.p,a.q,b.p,b.q)) {
                busy.add(a.p);busy.add(a.q);busy.add(b.p);busy.add(b.q);
            }
        }
        let changed=false;
        for(const p of busy)if(p.free){
            let best=loss(p),px=p.x,py=p.y,pr=p.r;
            const a=Math.atan2((py-h/2)/h,(px-w/2)/w);
            let low=p.leaf ? .62 : .1,high=.91,inside=0,outside=Infinity;
            if(!p.rank&&!p.component.tail){
                low=Math.max(low,p.r-.08);high=Math.min(high,p.r+.08);
            }
            for(const q of p.prev)if(q.component!==p.component){
                low=Math.max(low,q.r+.03);inside=Math.max(inside,distance(q)+8);
            }
            for(const q of p.next)if(q.component!==p.component){
                high=Math.min(high,q.r-.03);outside=Math.min(outside,distance(q)-8);
            }
            for(let i=-7;i<=7&&budget>0;i++){
                const angle=a+i*.14;
                if(Math.abs(wrap(angle-p.sector.angle))>p.sector.half)continue;
                const dx=w/2*Math.cos(angle),dy=h/2*Math.sin(angle),k=Math.hypot(dx,dy);
                const lo=Math.max(low,inside/k),hi=Math.min(high,outside/k);
                if(lo>hi)continue;
                for(const r of [p.r,lo,hi,(lo+hi)/2]){
                    if(r<lo||r>hi||budget<=0)continue;
                    p.x=w/2+dx*r;p.y=h/2+dy*r;
                    const cost=loss(p);
                    if(cost<best-.03){best=cost;px=p.x;py=p.y;pr=r;changed=true;}
                }
            }
            p.x=px;p.y=py;p.r=pr;
            if(budget<=0)return;
        }
        if(!changed)break;
    }
}

// Each pair appears once. Rebuild cells after every pass as points move.
export function nearPairs(points,width,height,visit) {
    if(points.length<=200){
        for(let i=0;i<points.length;i++)for(let j=0;j<i;j++)visit(points[i],points[j]);
        return;
    }
    const cells=new Map();
    for(const p of points){
        const key=Math.floor(p.x/width)+65536*Math.floor(p.y/height);
        for(let y=-65536;y<=65536;y+=65536)for(let x=-1;x<=1;x++){
            const list=cells.get(key+y+x);
            if(list)for(const q of list)visit(p,q);
        }
        const list=cells.get(key);
        if(list)list.push(p);
        else cells.set(key,[p]);
    }
}

export function arrange(nodes,edges,w,h,mode,config,base) {
    if(nodes.length<2){
        const n=nodes[0];
        if(n&&!n.fixed){n.x=w/2;n.y=h/2;}
        return;
    }
    // Keep solver state off the render model and give all hot coordinates the same shape.
    const points=nodes.map(node=>({
        node,field:field(node),near:new Set(),prev:new Set(),next:new Set(),children:[],
        x:0,y:0,ax:0,ay:0,dx:0,dy:0,vx:0,vy:0,r:0,cap:0,scale:0,length:0,
        radius:0,angle:0,free:false,center:false,leaf:false,sector:null,
        index:0,low:0,component:null,rank:0,shell:0,score:0,degree:0,distance:0,
        side:0,order:0,mass:0,floor:0,spiral:false,row:false
    })).sort(byId);
    const find=new Map(points.map(p=>[p.node,p]));
    for(const e of edges) {
        const a=find.get(e.a),b=find.get(e.b);
        if(a===b||e.inherited||e.verdict!=='met')continue;
        a.near.add(b);b.near.add(a);
        if(!e.order)continue;
        const [from,to]=e.order>0?[a,b]:[b,a];
        from.next.add(to);to.prev.add(from);
    }
    // Stable neighbour order also keeps the floating point sums reproducible.
    for(const p of points)p.near=new Set([...p.near].sort(byId));
    const current=mode==='network'&&points.some(p=>p.near.size>2)&&fieldLayout(points,w,h,config.axis==='vertical',nearPairs,base);
    const depth=current?0:rank(points);
    if(mode==='layers')return columns(points,w,h,config.axis==='vertical');
    if(!current&&!chain(points,depth,w,h))spread(points,depth,mode==='field');
    // Reserve space along deep branches before repulsion can fold a long
    // run into a zigzag. Translate the frame, never scale manual positions.
    const branched=!!points[0].sector;
    const zoom=branched?Math.max(1,(depth-3)*115/Math.min(w,h)):1;
    const left=w*(zoom-1)/2,top=h*(zoom-1)/2;
    w*=zoom;h*=zoom;
    const rx=points[0].spiral?w*.435:w/2-56,ry=points[0].spiral?h*.435:h/2-48;
    const repel=Math.sqrt(config.repulsion/100);
    const incremental=points.some(p=>p.node.fixed);
    for(const p of points) {
        if(!p.row){
            const angle=p.angle;
            p.ax=w/2+rx*p.radius*Math.cos(angle);
            p.ay=h/2+ry*p.radius*Math.sin(angle);
        }
        p.x=p.node.fixed?p.node.x+left:p.ax;
        p.y=p.node.fixed?p.node.y+top:p.ay;
        p.free=!p.node.fixed&&(!p.center||incremental);
    }
    // A wide viewport stretches horizontal spokes. Reserve radial clearance
    // backwards from the tips, then advance from sources in both the normalized
    // frame and screen space. Cycles have no internal precedence.
    const ordered=branched?points.slice().sort((a,b)=>a.rank-b.rank):[];
    const stepSize=.42/Math.max(6,depth),pixel=stepSize*Math.min(w,h)*.4;
    function constrain() {
        for(let i=ordered.length-1;i>=0;i--) {
            const p=ordered[i];
            const x=2*p.x/w-1,y=2*p.y/h-1;
            p.length=Math.hypot(x,y);
            const f=p.sector;
            const delta=wrap(Math.atan2(y,x)-f.angle);
            const angle=f.angle+(p.free?Math.max(-f.half,Math.min(f.half,delta)):delta);
            p.vx=w*Math.cos(angle);p.vy=h*Math.sin(angle);
            p.scale=Math.hypot(p.vx,p.vy);
            if(!p.free){p.cap=p.length;continue;}
            p.cap=.92;
            for(const q of p.next)if(p.component!==q.component)
                p.cap=Math.min(p.cap,q.cap-stepSize,(q.cap*q.scale-pixel)/p.scale);
            // Keep a single oblique bridge from collapsing the whole fan.
            p.cap=Math.max((.92-p.component.tail*stepSize)*.8,p.cap);
        }
        for(const p of ordered)if(p.free){
            let min=0;
            for(const q of p.prev)if(p.component!==q.component)
                min=Math.max(min,q.length+stepSize,(q.length*q.scale+pixel)/p.scale);
            p.length=Math.min(p.cap,Math.max(min,p.length));
            p.x=w/2+p.length*p.vx/2;
            p.y=h/2+p.length*p.vy/2;
        }
    }
    // Repel in an ellipse wider than tall to leave room for captions.
    const gapX=119*(.6+.4*repel),gapY=86*(.6+.4*repel);
    const pull=.022*config.attraction/100;
    // Dense sector anchors already supply the broad layout. Spend the final passes on clearance.
    const large=points.length>320,steps=large?12:58;
    for(let step=0;step<steps;step++) {
        for(const p of points) {
            const {x,y}=p;
            p.dx=(p.ax-x)*.095;p.dy=(p.ay-y)*.095;
            if(!p.free)continue;
            for(const q of p.near){
                const force=pull*(q.field===p.field?1:mode==='field' ? .02 : .055)/Math.sqrt(p.near.size);
                p.dx+=(q.x-x)*force;p.dy+=(q.y-y)*force;
            }
        }
        nearPairs(points,gapX,gapY,(p,q)=>{
            const dx=p.x-q.x,dy=p.y-q.y;
            if(Math.abs(dx)>gapX||Math.abs(dy)>gapY)return;
            const r=Math.sqrt((dx/gapX)**2+(dy/gapY)**2);
            if(r>=1)return;
            const f=(1-r)*.42/Math.max(.005,r);
            const fx=(dx||.06)*f,fy=(dy||.06)*f;
            p.dx+=fx;p.dy+=fy;q.dx-=fx;q.dy-=fy;
        });
        for(const p of points)if(p.free){
            const x=(p.x+p.dx-w/2)/rx,y=(p.y+p.dy-h/2)/ry;
            const d=Math.hypot(x,y);
            const radius=p.spiral?p.radius:Math.min(1,Math.max(p.floor,d));
            const k=p.row?1:radius/(d||1);
            p.x=w/2+x*k*rx;p.y=h/2+y*k*ry;
        }
        if(branched)constrain();
    }
    if(branched)untangle(points,w,h);
    // Allow a little slack at the end. Pins and legible spacing take precedence
    // when a narrow sector cannot fit every glyph.
    const size=72+Math.min(18,repel*9);
    const constrained=large?6:12;
    for(let step=0;step<constrained+6;step++){
        const gap=step<constrained?size:size*.78;
        let done=true;
        nearPairs(points,gap,gap,(p,q)=>{
            const dx=p.x-q.x,dy=p.y-q.y;
            if(Math.abs(dx)>=gap||Math.abs(dy)>=gap||!(p.free||q.free))return;
            const d=Math.sqrt(dx*dx+dy*dy);
            if(d>=gap-.1)return;
            const push=(gap-d)/(p.free&&q.free?2:1);
            const x=d?dx*push/d:push,y=d?dy*push/d:0;
            if(p.free){p.x+=x;p.y+=y;}
            if(q.free){q.x-=x;q.y-=y;}
            done=false;
        });
        if(done)break;
        if(branched&&step<constrained)constrain();
    }

    // A rectangular field can grow past the frame during clearance. Reserve
    // room for glyphs and captions without moving any pinned coordinates.
    if(current&&!incremental){
        // Preserve the flow between centres. Leave a small gutter around each
        // dense region after the local repulsion pass has settled.
        if(points.length>200)for(const region of new Set(points.map(p=>p.region))){
            const row=region.points;
            const x=row.reduce((s,p)=>s+p.x,0)/row.length;
            const y=row.reduce((s,p)=>s+p.y,0)/row.length;
            for(const p of row){
                p.x+=.14*(x-p.x);p.y+=.14*(y-p.y);
            }
        }
        const sx=Math.max(...points.map(p=>Math.abs(p.x-w/2)));
        const sy=Math.max(...points.map(p=>Math.abs(p.y-h/2)));
        const fit=Math.min(1,rx/sx,ry/sy);
        if(fit<1)for(const p of points){
            p.x=w/2+(p.x-w/2)*fit;p.y=h/2+(p.y-h/2)*fit;
        }
    }
    for(const p of points)if(!p.node.fixed){p.node.x=p.x-left;p.node.y=p.y-top;}
    return current;
}
