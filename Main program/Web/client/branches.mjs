import {field} from './icons.mjs';

const tau=2*Math.PI;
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
    const order=[rest.shift()];
    while(rest.length) {
        const links=order.at(-1).links;
        let best=0;
        for(let i=1;i<rest.length;i++) if((links.get(rest[i])||0)>(links.get(rest[best])||0))best=i;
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
    const hub=points.reduce((a,b)=>a.score>=b.score?a:b);
    const queue=[hub];
    hub.distance=0;
    for(const p of queue)for(const q of p.near)if(q.distance===Infinity) {
        q.distance=p.distance+1;queue.push(q);
    }
    const fields=sectors(points),maxHop=Math.min(6,Math.max(1,queue.at(-1).distance));
    if(hub.near.size>1)hub.center=true;
    for(const p of points){
        const level=p.rank/Math.max(1,depth),hop=Math.min(1,p.distance/maxHop);
        const central=p.score/Math.max(hub.score,1);
        p.leaf=p.near.size<=1;
        p.radius=p.center?0:p.leaf?.94:.18+.32*hop+.26*level+.15*(1-central);
        if(fieldMode&&!p.center)p.radius=.28+.68*p.radius;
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
    for(const f of fields)fan(f.roots,f.angle,f.span*(fields.length===1?1:fieldMode?.73:.88),f.mass);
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

// Try local exchanges within a field and a radial tier. The point set stays fixed,
// so an exchange cannot reduce clearance. Bound the work on dense many-to-many maps.
function untangle(points,w,h) {
    if(points[0].spiral||points[0].row||points.reduce((n,p)=>n+p.near.size,0)>480)return;
    const links=[];
    for(const p of points) {
        p.r=Math.hypot(p.x/w-.5,p.y/h-.5);
        p.lines=[];
    }
    for(const p of points)for(const q of p.near)if(byId(p,q)<0){
        const edge={p,q};
        p.lines.push(edge);q.lines.push(edge);links.push(edge);
    }
    const side=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
    const crosses=(a,b,c,d)=>side(a,b,c)*side(a,b,d)<0&&side(c,d,a)*side(c,d,b)<0;
    let budget=140000;
    function cost(lines) {
        let total=0,inward=0;
        for(const {p,q} of lines){
            total+=.4*(((p.x-q.x)/w)**2+((p.y-q.y)/h)**2);
            if(p.component!==q.component&&(p.next.has(q)&&p.r>q.r+.004||q.next.has(p)&&q.r>p.r+.004))inward++;
            for(const link of links)if(crosses(p,q,link.p,link.q))total++;
        }
        return {total,inward};
    }
    function swap(p,q) {
        [p.x,q.x]=[q.x,p.x];[p.y,q.y]=[q.y,p.y];[p.r,q.r]=[q.r,p.r];
    }
    for(let step=0;step<3;step++){
        const busy=new Set();
        for(let i=0;i<links.length;i++)for(let j=0;j<i;j++){
            const a=links[i],b=links[j];
            if(crosses(a.p,a.q,b.p,b.q)) {
                busy.add(a.p);busy.add(a.q);busy.add(b.p);busy.add(b.q);
            }
        }
        let changed=false;
        for(const p of busy)if(p.free)for(const q of points){
            if(p===q||!q.free||p.field!==q.field||p.leaf!==q.leaf||Math.abs(p.r-q.r)>.125)continue;
            const lines=p.lines.concat(q.lines);
            budget-=2*lines.length*links.length;
            if(budget<0)return;
            const previous=cost(lines);
            swap(p,q);
            const next=cost(lines);
            if(next.inward<=previous.inward&&next.total+.1<previous.total)changed=true;
            else swap(p,q);
        }
        if(!changed)break;
    }
}

export function arrange(nodes,edges,w,h,mode,config) {
    if(nodes.length<2){
        const n=nodes[0];
        if(n&&!n.fixed){n.x=w/2;n.y=h/2;}
        return;
    }
    const points=nodes.map(node=>({node,field:field(node),near:new Set(),prev:new Set(),next:new Set(),children:[]})).sort(byId);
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
    const depth=rank(points);
    if(mode==='layers')return columns(points,w,h,config.axis==='vertical');
    if(!chain(points,depth,w,h))spread(points,depth,mode==='field');
    const rx=points[0].spiral?w*.435:w/2-56,ry=points[0].spiral?h*.435:h/2-48;
    const repel=Math.sqrt(config.repulsion/100);
    const incremental=points.some(p=>p.node.fixed);
    for(const p of points) {
        if(!p.row){
            const angle=p.angle??0;
            p.ax=w/2+rx*p.radius*Math.cos(angle);
            p.ay=h/2+ry*p.radius*Math.sin(angle);
        }
        p.x=p.node.fixed?p.node.x:p.ax;
        p.y=p.node.fixed?p.node.y:p.ay;
        p.free=!p.node.fixed&&(!p.center||incremental);
    }
    // Anchors retain branch direction. Cap the pull of busy hubs, and resolve
    // nearby collisions in an ellipse wider than tall to leave space for labels.
    const gapX=119*(.6+.4*repel),gapY=86*(.6+.4*repel);
    const pull=.022*config.attraction/100;
    for(let step=0;step<58;step++) {
        for(const p of points) {
            const {x,y}=p;
            p.dx=(p.ax-x)*.095;p.dy=(p.ay-y)*.095;
            if(!p.free)continue;
            for(const q of p.near){
                const force=pull*(q.field===p.field?1:mode==='field'?.09:.36)/Math.sqrt(p.near.size);
                p.dx+=(q.x-x)*force;p.dy+=(q.y-y)*force;
            }
        }
        for(let i=0;i<points.length;i++){
            const p=points[i];
            for(let j=0;j<i;j++) {
                const q=points[j];
                const dx=p.x-q.x,dy=p.y-q.y;
                if(Math.abs(dx)>gapX||Math.abs(dy)>gapY)continue;
                const r=Math.sqrt((dx/gapX)**2+(dy/gapY)**2);
                if(r>=1)continue;
                const f=(1-r)*.42/Math.max(.005,r);
                const fx=(dx||.06)*f,fy=(dy||.06)*f;
                p.dx+=fx;p.dy+=fy;q.dx-=fx;q.dy-=fy;
            }
        }
        for(const p of points)if(p.free){
            const x=(p.x+p.dx-w/2)/rx,y=(p.y+p.dy-h/2)/ry;
            const d=Math.hypot(x,y);
            const radius=p.spiral?p.radius:Math.min(1,Math.max(p.floor||0,d));
            const k=p.row?1:radius/(d||1);
            p.x=w/2+x*k*rx;p.y=h/2+y*k*ry;
        }
    }
    // Resolve residual overlaps without moving pins or squeezing the rim back in.
    const gap=72+Math.min(18,repel*9);
    for(let step=0;step<12;step++){
        let done=true;
        for(let i=0;i<points.length;i++)for(let j=0;j<i;j++){
            const p=points[i],q=points[j];
            const dx=p.x-q.x,dy=p.y-q.y;
            if(Math.abs(dx)>=gap||Math.abs(dy)>=gap||!(p.free||q.free))continue;
            const d=Math.sqrt(dx*dx+dy*dy);
            if(d>=gap-.1)continue;
            const push=(gap-d)/(p.free&&q.free?2:1);
            const x=d?dx*push/d:push,y=d?dy*push/d:0;
            if(p.free){p.x+=x;p.y+=y;}
            if(q.free){q.x-=x;q.y-=y;}
            done=false;
        }
        if(done)break;
    }
    untangle(points,w,h);
    for(const p of points){p.node.x=p.x;p.node.y=p.y;}
}
