// Pure projection shared with the graph service. One vote per directed contact.
// A member can appear on either side. Removing it loses all its votes at once.
export function flowDirections(flows,edges){
    const order=new Map();
    for(const e of edges)if(!e.inherited&&e.verdict==='met'&&e.order)order.set(e.id,e.order);
    const margins={};
    const net=flows.map((flow,i)=>{
        const members=flow.contacts.length>1&&flow.from!==flow.to?new Map():null;
        let balance=0;
        for(const c of flow.contacts){
            let positive=false,negative=false;
            for(const id of c.evidence){
                const vote=order.get(id);
                if(vote===1)positive=true;
                if(vote===-1)negative=true;
            }
            if(positive===negative)continue;
            const sign=positive?1:-1;
            balance+=sign;
            if(!members)continue;
            members.set(c.subject,(members.get(c.subject)||0)+sign);
            if(c.object!==c.subject)members.set(c.object,(members.get(c.object)||0)+sign);
        }
        if(members&&balance){
            let loss=0;
            for(const contribution of members.values()){
                loss=Math.max(loss,contribution*Math.sign(balance));
            }
            margins[i]=Math.abs(balance)-loss;
        }
        return balance;
    });
    return {net,margins};
}

// Use a consistent member as a label, never the current selection.
export function representatives(view,names) {
    const count=new Map();
    for (const f of view.flows) for (const c of f.contacts) for (const id of [c.subject,c.object]) {
        count.set(id,(count.get(id)||0)+1);
    }
    return group=>{
        const id=group.members.reduce((a,b)=>(count.get(b)||0)>(count.get(a)||0)?b:a);
        const n=names.get(id);
        return {n,title:n.title+(group.members.length>1?' +'+(group.members.length-1):'')};
    };
}

export function flowEdge(flow,i,color) {
    const types=[...new Set(flow.contacts.flatMap(c=>c.types))];
    return {subject:flow.from,object:flow.to,flow,id:'flow'+i,verdict:'met',predicate:types.join(' · '),
        color:types.length===1?color(types[0]):flow.distributed?'#89ebd3':'#b5b6ed'};
}

// Only attach an observed flow when the canvas actually contains a supporting contact.
// Keep full snapshot statistics for inspection and report how many contacts are visible.
export function addRelief(model,view,color,names,tint) {
    const {nodes,edges}=model,base=new Map(nodes.map(n=>[n.id,n]));
    const drawn=new Set(edges.filter(e=>e.verdict==='met'&&!e.inherited).map(e=>e.id));
    const levels=[...new Set([view.round,view.destinationRound].filter(Boolean))].sort((a,b)=>a-b);
    const candidates=view.flows.map(flow=>({flow,shown:flow.contacts.filter(c=>c.evidence.some(id=>drawn.has(id))).length}))
        .filter(x=>x.shown).sort((a,b)=>Number(b.flow.distributed)-Number(a.flow.distributed)||b.shown-a.shown||b.flow.contributors-a.flow.contributors);
    const label=representatives(view,names);
    const units=new Map(view.groups.map(g=>[g.id,g]));
    const anchors=new Map();
    const places=[];
    function attach(id,level) {
        if (anchors.has(id)) return anchors.get(id);
        const group=units.get(id);
        const members=group.members.map(key=>base.get(key)).filter(Boolean);
        if (!level) return members[0];
        const average=k=>members.reduce((s,n)=>s+n[k],0)/members.length;
        const {n,title}=label(group);
        const item={id,group,level:0,upper:level,title,base:members,color:tint(n),
            u:average('u'),v:average('v'),average,neighbours:new Set(),r:14};
        anchors.set(id,item);
        nodes.push(item);
        places.push(item);
        return item;
    }
    const maxUnits=24,maxFlows=72;
    let drawnFlows=0;
    for (const {flow,shown} of candidates) {
        if (drawnFlows>=maxFlows) break;
        const needed=Number(flow.sourceRound>0&&!anchors.has(flow.from))+
            Number(flow.destinationRound>0&&flow.from!==flow.to&&!anchors.has(flow.to));
        if (places.length+needed>maxUnits) continue;
        const a=attach(flow.from,flow.sourceRound),b=attach(flow.to,flow.destinationRound);
        if (a.upper) a.neighbours.add(b.id);
        if (b.upper) b.neighbours.add(a.id);
        edges.push({...flowEdge(flow,drawnFlows++,color),a,b,shown,lifted:true,bend:24});
    }
    if (!drawnFlows) return;
    // Separate coincident centroids on each plane without moving any source node.
    for (let k=0;k<32;k++) for (const [i,a] of places.entries()) for (const b of places.slice(i+1)) {
        if (a.upper!==b.upper) continue;
        const x=(a.u-b.u)||.002,y=(a.v-b.v)||.002,d=Math.hypot(x/.16,y/.24);
        if (d>=1) continue;
        const push=.35*(1-d)/d;
        a.u+=x*push; b.u-=x*push; a.v+=y*push; b.v-=y*push;
    }
    for(const [i,p] of places.entries()){
        p.stemIndex=i;
        for(const n of p.base)(n.above??=[]).push(p);
        p.offsetU=p.u-p.average('u');
        p.offsetV=p.v-p.average('v');
    }
    model.relief={levels,places,limited:drawnFlows<candidates.length};
}
