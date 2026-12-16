import {field} from './icons.mjs';

// A field is a region in the drawing. It never becomes a fact or a proof step.
// The directed differences use distinct neighbours, not parallel assertions.
function collect(points) {
    const fields=new Map(),pairs=[],sources=new Set(),targets=new Set();
    for(const p of points){
        if(!fields.has(p.field))fields.set(p.field,{name:p.field,points:[],links:new Map(),level:0,sum:0});
        p.region=fields.get(p.field);
        p.region.points.push(p);
    }
    for(const p of points)for(const q of p.near){
        if(!p.next.has(q))continue;
        const a=p.region,b=q.region;
        if(a===b)continue;
        sources.add(p);targets.add(q);
        if(!a.links.has(b)){
            const link={a,b,count:0,net:0,left:new Map(),right:new Map()};
            pairs.push(link);
            a.links.set(b,link);b.links.set(a,link);
        }
        const link=a.links.get(b),forward=a===link.a;
        const left=forward?p:q,right=forward?q:p,sign=forward?1:-1;
        link.left.set(left,(link.left.get(left)||0)+sign);
        link.right.set(right,(link.right.get(right)||0)+sign);
        link.net+=sign;
        link.count++;
    }
    // A single hub fanning out to many fields still reads better as a branch.
    if(sources.size<2||targets.size<2)return;
    const groups=[...fields.values()];
    for(const e of pairs){
        e.support=Math.min(e.left.size,e.right.size);
        e.weight=Math.sqrt(e.count*e.support);
        e.direction=e.net/e.count;
        e.a.sum+=e.weight;e.b.sum+=e.weight;
    }
    // Fit level[b]-level[a] to the signed balance. Reciprocal traffic shortens
    // the desired step. A cycle need not flatten every field that touches it.
    for(let step=0;step<56;step++){
        for(const g of groups)g.next=0;
        for(const {a,b,direction,weight} of pairs){
            a.next+=weight*(b.level-direction);
            b.next+=weight*(a.level+direction);
        }
        for(const g of groups)g.level=.3*g.level+.7*g.next/(g.sum||1);
    }
    const lo=Math.min(...groups.map(g=>g.level)),hi=Math.max(...groups.map(g=>g.level));
    if(hi-lo<.25)return;
    for(const g of groups){
        g.level=(g.level-(hi+lo)/2)/(hi-lo);
        g.radius=Math.sqrt(g.points.length/Math.PI);
    }
    return {groups,pairs};
}

function separate(a,b){
    const dx=b.x-a.x,dy=b.y-a.y,d=Math.sqrt(dx*dx+dy*dy);
    const span=a.radius+b.radius+1.44;
    if(d>=span)return;
    const push=(span-d)*.5/(d||1);
    const x=d?dx*push:0,y=d?dy*push:push;
    a.x-=x;a.y-=y;b.x+=x;b.y+=y;
}

// Settle regions first. Score alternate starts on the field graph only.
function pack(groups,pairs,area,ratio,nearPairs,reference) {
    const w=Math.sqrt(area*ratio),h=w/ratio;
    const gap=2*Math.max(...groups.map(g=>g.radius))+1.44;
    const trials=reference?1:Math.min(6,Math.max(1,Math.floor(240/groups.length)));
    let best=Infinity;
    for(let seed=1;seed<=trials;seed++){
        for(const [i,g] of groups.entries()){
            g.target=g.x=g.level*w*1.16;
            g.y=h*.55*Math.sin((i+1)*seed*2.4);
            const ref=reference?.get(g.name);
            if(ref){
                // Provide some room for the gutters before repulsion. Otherwise
                // a coarser field can push its neighbours across the whole map.
                g.x=(ref.u-.5)*w*1.75;
                g.start=g.y=(ref.v-.5)*h*1.75;
                g.target=.95*g.x+.05*g.target;
            }
        }
        for(let step=0;step<78;step++){
            const k=Math.max(0,1-step/72);
            for(const g of groups){
                g.dx=(g.target-g.x)*(reference ? .29 : .11)*k;
                g.dy=g.start===undefined?-g.y*.012*k:(g.start-g.y)*.29*k;
            }
            for(const {a,b,weight,direction} of pairs){
                const dx=b.x-a.x,dy=b.y-a.y;
                const pull=weight*k*(reference ? .12 : .34);
                const target=(a.radius+b.radius+1.44)*direction;
                const fx=(dx-target)*((dx-target*.6)*direction<0?2:.38)*pull;
                const fy=dy*pull;
                a.dx+=fx/a.sum;b.dx-=fx/b.sum;
                a.dy+=fy/a.sum;b.dy-=fy/b.sum;
            }
            for(const g of groups){g.x+=g.dx;g.y+=g.dy;}
            nearPairs(groups,gap,gap,separate);
        }
        let cost=0;
        for(const {a,b,weight,direction} of pairs){
            const dx=b.x-a.x,dy=b.y-a.y;
            const reversed=Math.max(0,.33*(a.radius+b.radius)*Math.abs(direction)-dx*Math.sign(direction));
            cost+=weight*(Math.hypot(dx,dy)+3*Math.abs(direction)*reversed);
        }
        if(cost<best){
            best=cost;
            for(const g of groups){g.bx=g.x;g.by=g.y;}
        }
    }
    for(const g of groups){g.x=g.bx;g.y=g.by;}
    for(const key of ['x','y']){
        const low=Math.min(...groups.map(g=>g[key]-g.radius)),high=Math.max(...groups.map(g=>g[key]+g.radius));
        const size=(key==='x'?w:h)/(high-low+1.44);
        for(const g of groups){
            g[key]=(g[key]-low+.72)*size;
            g[key==='x'?'rx':'ry']=g.radius*size;
        }
    }
    return new Map(groups.map(g=>[g.name,{u:g.x/w,v:g.y/h}]));
}

// Opening a saved macro view directly must give the same anchors as visiting L0 first.
// Only reconstruct the field graph. There is no need to lay out individual members.
function referenceFrame(data,ratio,nearPairs){
    const points=data.nodes.map(n=>({field:field(n),id:n.id,next:new Set()}));
    const compare=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
    const byId=new Map(points.map(p=>[p.id,p]));
    for(const e of data.edges)if(e.order&&!e.inherited&&e.verdict==='met'){
        const a=byId.get(e.subject),b=byId.get(e.object);
        if(a&&b&&a.field!==b.field)(e.order>0?a:b).next.add(e.order>0?b:a);
    }
    for(const p of points)p.near=[...p.next].sort(compare);
    const raw=collect(points.sort(compare));
    return raw&&pack(raw.groups,raw.pairs,points.length,ratio,nearPairs);
}

// Diffuse orientation inside a field. Contacts on its boundary pull towards the
// other region. The transverse coordinate keeps adjacent branches together.
function seed(g,vertical) {
    const nodes=g.points;
    for(const [i,p] of nodes.entries()){
        p.x=0;p.y=Math.sin((i+1)*2.4);
    }
    for(let step=0;step<40;step++){
        for(const p of nodes){
            let x=.8*p.x,y=.8*p.y,count=.8;
            for(const q of p.near){
                if(q.region===g){
                    x+=q.x+Number(p.prev.has(q))-Number(p.next.has(q));
                    y+=q.y;count++;
                }else{
                    const dx=q.region.x-g.x,dy=q.region.y-g.y;
                    const d=Math.hypot(dx,dy)||1;
                    x+=1.65*dx/d;y+=.36*dy/d;count+=.55;
                }
            }
            p.dx=x/count;p.dy=y/count;
        }
        for(const p of nodes){p.x=p.dx;p.y=p.dy;}
    }
    // Match the two orderings to evenly spaced slots by alternating spatial medians.
    const slots=nodes.map((p,i)=>{
        const angle=i*2.399963,r=Math.sqrt((i+.5)/nodes.length);
        return {x:g.x+g.rx*r*Math.cos(angle),y:g.y+g.ry*r*Math.sin(angle)};
    });
    if(nodes.length===1)slots[0]=g;
    function split(ps,places,key){
        if(ps.length===1){
            const p=ps[0],s=places[0];
            p.ax=vertical?s.y:s.x;p.ay=vertical?s.x:s.y;
            p.row=true;
            return;
        }
        ps.sort((a,b)=>a[key]-b[key]);
        places.sort((a,b)=>a[key]-b[key]);
        const half=ps.length>>1,next=key==='x'?'y':'x';
        split(ps.slice(0,half),places.slice(0,half),next);
        split(ps.slice(half),places.slice(half),next);
    }
    split(nodes,slots,'y');
}

// Only exchange nearby slots. A full crossing count for each move would be quadratic.
function refine(points,unit,vertical,nearPairs){
    function cost(p,q){
        let total=0;
        for(const n of p.near){
            const other=n===q?p:n;
            const x=(other.ax-q.ax)/unit,y=(other.ay-q.ay)/unit;
            const d=Math.sqrt(x*x+y*y);
            if(n.region!==p.region)total+=d*.45;
            else{
                const advance=(vertical?y:x)*(Number(p.next.has(n))-Number(p.prev.has(n)));
                total+=d+1.35*Math.max(0,.6-advance);
            }
        }
        return total;
    }
    for(const gap of [2.7*unit,1.6*unit]){
        for(const p of points){p.x=p.ax;p.y=p.ay;}
        nearPairs(points,gap,gap,(p,q)=>{
            if(p.region!==q.region||Math.abs(p.x-q.x)>gap||Math.abs(p.y-q.y)>gap)return;
            if(cost(p,q)+cost(q,p)+.04<cost(p,p)+cost(q,q)){
                [p.ax,q.ax]=[q.ax,p.ax];[p.ay,q.ay]=[q.ay,p.ay];
            }
        });
    }
}

export function fieldLayout(points,w,h,vertical,nearPairs,base){
    const graph=collect(points);
    if(!graph)return;
    const {groups,pairs}=graph;
    const ratio=vertical?h/w:w/h;
    const reference=base&&(base.frame??referenceFrame(base.data,ratio,nearPairs));
    const frame=pack(groups,pairs,points.length,ratio,nearPairs,reference);
    for(const g of groups)seed(g,vertical);
    const scale=Math.sqrt(w*h/points.length);
    for(const p of points){p.ax*=scale;p.ay*=scale;}
    refine(points,scale,vertical,nearPairs);
    // The leading direction must survive removing any single endpoint.
    function distributed(e){
        if(e.support<2||Math.abs(e.net)<2||Math.abs(e.direction)<.5)return false;
        for(const side of [e.left,e.right])for(const vote of side.values()){
            if((e.net-vote)*e.net<=0)return false;
        }
        return true;
    }
    return {vertical,frame:base?reference:frame,channels:pairs.filter(distributed)
        .sort((a,b)=>Math.abs(b.net)-Math.abs(a.net)).slice(0,12)
        .map(({a,b,net})=>({from:net>0?a.name:b.name,to:net>0?b.name:a.name,count:Math.abs(net)}))};
}
