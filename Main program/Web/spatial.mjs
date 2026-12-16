import {contactWeight} from '../Trilium/packages/trilium-core/src/services/knowledge/affinity.ts';

// Positions belong to one authorized drawing. Never feed a length back into the contact graph.
function seed(id) {
    let h=2166136261;
    for(let i=0;i<id.length;i++)h=Math.imul(h^id.charCodeAt(i),16777619);
    h=Math.imul(h^(h>>>16),0x7feb352d);
    h=Math.imul(h^(h>>>15),0x846ca68b);
    return ((h^(h>>>16))>>>0)/4294967296;
}
const zero=()=>[0,0,0];
const index=(rows)=>new Map(rows.map(row=>[row.id,row]));
function particle(row){
    return {row,id:row.id,anchor:zero(),p:zero(),mass:0,links:[]};
}
function attract(a,b,q,flow){
    if(!a||!b||a===b||!(q>0))return;
    a.links.push({to:b,q,flow:-flow});
    b.links.push({to:a,q,flow});
    a.mass+=q;b.mass+=q;
}
// Anchored averaging with a bounded displacement even for hubs. All axes are solved together.
function relax(rows,gain,flowScale,passes){
    for(const a of rows)a.p=a.anchor;
    for(let i=0;i<passes;i++){
        for(const a of rows){
            const p=a.anchor.slice(),w=gain/(1+.28*a.mass);
            for(const {to,q,flow} of a.links){
                for(let k=0;k<3;k++)p[k]+=w*q*to.p[k];
                p[0]+=w*q*flow*flowScale;
            }
            for(let k=0;k<3;k++)p[k]/=1+w*a.mass;
            a.next=p;
        }
        for(const a of rows)a.p=a.next;
    }
}
// At most one occupied site per cube. Probe only immediate spatial neighbours.
// A bounded escape along z prevents quadratic work on collapsed or coincident groups.
function separate(rows){
    const grid=new Map(),size=2.6*unit;
    let ceiling=0;
    for(const a of rows){
        const [x,y,z]=a.p;
        for(let i=0;;i++){
            const r=size*Math.sqrt(i),t=2.4*i+seed(a.id)*6.28;
            const p=i===24?[x,y,ceiling+size*2]:[x+r*Math.cos(t),y+r*Math.sin(t),z+size*Math.sin(i*4)];
            const [u,v,w]=p.map(c=>Math.floor(c/size));
            let hit=false;
            for(let j=-1;j<=1&&!hit;j++)for(let k=-1;k<=1&&!hit;k++)for(let l=-1;l<=1;l++){
                const b=grid.get([u+j,v+k,w+l].join());
                if(b&&(!(j||k||l)||(b[0]-p[0])**2+(b[1]-p[1])**2+(b[2]-p[2])**2<size**2)){hit=true;break;}
            }
            if(hit)continue;
            ceiling=Math.max(ceiling,p[2]);
            grid.set([u,v,w].join(),p);
            a.row.xyz=p.map(v=>Math.round(v*1000)/1000);
            break;
        }
    }
}

// Scale every axis together. Do not change the statistical weights to make the sky sparser.
const unit=2;
export function positionSpace(nodes,facts,groups=[],flows=[],visitPairs,directions){
    const bodies=nodes.map(particle),byId=index(bodies),fields=new Map();
    for(const a of bodies){
        const id=a.row.facets?.field?.[0]??'Unfiled';
        if(!fields.has(id))fields.set(id,{...particle({id}),count:0});
        a.field=fields.get(id);
        a.field.count++;
    }
    // One undirected attraction per pair, regardless of parallel evidence or reciprocal
    // descriptions. Opposite prerequisite votes cancel, as in the field-flow display.
    const direct=new Map(),eligible=groups.length?new Set():null;
    for(const f of facts){
        if(f.inherited||f.verdict&&f.verdict!=='met')continue;
        const weight=contactWeight(f);
        if(!weight)continue;
        eligible?.add(f.id);
        const forward=f.subject<f.object,a=forward?f.subject:f.object,b=forward?f.object:f.subject;
        const row=direct.get(a)??new Map();
        direct.set(a,row);
        const link=row.get(b)??{q:0,plus:false,minus:false};
        link.q=Math.max(weight.q,link.q);
        const sign=forward?-weight.direction:weight.direction;
        if(sign>0)link.plus=true;
        if(sign<0)link.minus=true;
        row.set(b,link);
    }
    function connect(left,right,q){
        const a=byId.get(left),b=byId.get(right);
        if(!a||!b)return;
        const f=left<right?direct.get(left)?.get(right):direct.get(right)?.get(left);
        const sign=f?(Number(f.plus)-Number(f.minus))*(left<right?1:-1):0;
        if(a.field===b.field)attract(a,b,q,sign);
        else attract(a.field,b.field,q/Math.sqrt(Math.min(a.field.count,b.field.count)),sign);
    }
    if(visitPairs)visitPairs(connect);
    else for(const [a,row] of direct)for(const [b,link] of row)connect(a,b,link.q);
    const fieldsBySize=[...fields.values()].sort((a,b)=>b.count-a.count||seed(a.id)-seed(b.id));
    const radius=n=>8*unit*Math.cbrt(n+1);
    let max=0;
    for(const [i,a] of fieldsBySize.entries()){
        const r=radius(a.count);
        max=Math.max(max,r);
        const t=i*2.39996,s=i?max+2.15*Math.sqrt(i)*r+6*unit:0;
        a.anchor=[s*Math.cos(t),s*Math.sin(t)*.76,(seed(a.id)-.5)*(max+r)];
    }
    relax(fieldsBySize,.15,max,4);
    for(const a of bodies){
        const t=seed(a.id)*Math.PI*2,h=seed(a.id+'h')*2-1,r=Math.sqrt(1-h*h);
        const s=radius(a.field.count)*Math.cbrt(seed(a.id+'r'))/Math.sqrt(1+.12*a.mass);
        a.anchor=[s*r*Math.cos(t),s*r*Math.sin(t)*.85,s*h*.79];
        if(a.field.count===1)a.anchor=zero();
    }
    relax(bodies,.85,6*unit,6);
    for(const a of bodies)for(let k=0;k<3;k++)a.p[k]+=a.field.p[k];
    separate(bodies);
    if(!groups.length)return;
    const units=groups.map(particle),byGroup=index(units);
    for(const a of units){
        let n=0;
        for(const id of a.row.members){
            const p=byId.get(id)?.row.xyz;
            if(!p)continue;
            for(let k=0;k<3;k++)a.anchor[k]+=p[k];
            n++;
        }
        for(let k=0;k<3;k++)a.anchor[k]/=n||1;
        a.anchor[2]+=Math.log2(n||1)*2*unit;
    }
    // Contacts are already deduplicated by the observation model. A raw contradiction
    // remains inspectable, but cannot pull the two groups together.
    for(const [i,f] of flows.entries()){
        const count=f.contacts?.reduce((n,c)=>n+Number(c.evidence.some(id=>eligible.has(id))),0)??0;
        if(!count)continue;
        const flow=(directions?.net[i]??0)/count;
        attract(byGroup.get(f.from),byGroup.get(f.to),Math.log1p(count),flow);
    }
    // Same-partition affinity is independent of directed traffic. Deduplicate reciprocal offers.
    for(const a of units)for(const link of a.row.near??[]){
        const b=byGroup.get(link.group);
        if(!b||a.id>b.id&&b.row.near?.some(n=>n.group===a.id))continue;
        attract(a,b,link.score,0);
    }
    relax(units,.13,6*unit,3);
    separate(units);
}
