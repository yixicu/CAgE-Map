import { correspondence } from "./correspondence.js";
import { contactWeight, type Fact } from "./affinity.js";
import { type Contact, type Partition, workLimit } from "./coarsening.js";
import { byId, SearchBudgetExceeded } from "./navigation.js";

export type Signal="interfaces"|"context"|"analogy";
export interface Inquiry {
    id:string; round?:number; destinationRound?:number; viaRound?:number;
    method?:Signal; includeWeak?:boolean; limit?:number; maxVisits?:number;
}
interface Frame {
    names:string[]; index:Map<string,number>; offset:number; rounds:number;
    key:(level:Partition,port:number)=>string;
    requireLevel:(round:number)=>Partition;
}
interface Arc {
    a:number; b:number; from:number; to:number; sign:number; forward:boolean; type:string; q:number; id:string;
}
export interface Unit { id:string; round:number; members:number[]; arms:Arc[] }
interface Level { round:number; units:Unit[]; port:Unit[]; crossing:number; touches:Uint32Array }
export interface Entry { id:string; round:number; members:string[] }
export interface Hint {
    source:Entry; target:Entry; method:Signal; score:number; support:number;
    examples:{evidence:string[]; via?:Entry; gap?:boolean; kind?:string}[];
    viaRound?:number; gaps?:number; beyondSingle?:number; expected?:number;
    alignment?:ReturnType<typeof correspondence>;
    scales?:{round:number;destinationRound:number;viaRound?:number;support:number;gaps?:number;tentative?:boolean;repeated?:boolean}[];
    survive?:number; background?:number; competition?:number; tentative?:boolean; parents?:Entry[];
}
type Postings<T>=Map<T,Unit[]>;
type Reach={arc:Arc; contributors?:Set<number>; pivots?:Map<number,Arc>};
export type Channels={via:Level; degrees:Map<Unit,number>; posts:Postings<Unit>; slots:number; opportunities:number[]};
export type Profile=(u:Unit,table:Channels)=>Map<Unit,Reach>;
type Branch={first:Arc; last:Arc};
type Motifs={rows:Map<Unit,Map<string,Branch>>; posts:Postings<string>; skipped:number};
type Block=Pick<Contact,"subject"|"object">;

function post<K>(table:Postings<K>,key:K,unit:Unit) {
    // Callers emit each key once per unit.
    const bucket=table.get(key);
    if (bucket) bucket.push(unit);
    else table.set(key,[unit]);
}
// Repeated correspondences have independent support outside the two endpoints.
// Keep that distinction ordinal, separate from the similarity score.
function tier(item:Pick<Hint,"tentative"|"alignment">) {
    return item.tentative?0:item.alignment?.repeated?2:1;
}

// Given distinct labels on both ends, randomly permuting the second labels
// gives the fixed-point distribution. k matches have probability D(n-k)/k!,
// where D(m) is the fraction of derangements of m labels.
function coincidence(n:number,r:number) {
    let tail=0,inverse=1;
    const deranged=[1,0];
    for (let i=2;i<=n;i++) deranged.push(((i-1)*deranged[i-1]+deranged[i-2])/i);
    for (let k=1;k<=n;k++) {
        inverse/=k;
        if (k>=r) tail+=deranged[n-k]*inverse;
    }
    return tail;
}
function disjoint(a:Unit,b:Unit) {
    // Members are sorted by construction, even for overlapping sender/receiver roles.
    let i=0,j=0;
    while (i<a.members.length && j<b.members.length) {
        const x=a.members[i],y=b.members[j];
        if (x===y) return false;
        if (x<y) i++; else j++;
    }
    return true;
}

// A projection and all auxiliary indexes live only as long as their authorized snapshot.
// Both cached and cold calls pay the same logical work, so budgets do not change rankings.
export function discovery({names,index,offset,key,requireLevel,rounds}:Frame,facts:readonly Fact[]) {
    const n=names.length,adj=names.map(()=>[] as Arc[]),blocked=names.map(()=>new Set<number>());
    function block(table:Set<number>[],x:Block) {
        const a=index.get(x.subject),b=index.get(x.object);
        if (a===undefined || b===undefined) return;
        table[a].add(b);table[b].add(a);
    }
    const labels=new Set<string>();
    const distinct=new Map<number,Arc>();
    for (const fact of facts) {
        block(blocked,fact);
        const value=contactWeight(fact);
        if (!value?.q) continue;
        const a=index.get(fact.subject)!,b=index.get(fact.object)!;
        // An inverse spelling of the same consumer/input pair is one vote.
        const k=value.direction<0?b*n+a:a*n+b,old=distinct.get(k);
        const arc={a,b,from:a,to:b+offset,sign:value.direction,forward:true,type:value.type,q:value.q,id:fact.id};
        if (!old || Number(!!arc.sign)-Number(!!old.sign)>0 ||
            !!arc.sign===!!old.sign && (arc.q>old.q || arc.q===old.q&&byId(arc.id,old.id)<0)) distinct.set(k,arc);
    }
    for (const e of distinct.values()) {
        labels.add(e.type);
        adj[e.a].push(e);
        adj[e.b].push({...e,a:e.b,b:e.a,from:e.to,to:e.from,sign:-e.sign,forward:false});
    }
    for (const row of adj) row.sort((a,b)=>b.q-a.q||byId(a.id,b.id));

    // Profiles refer to their own Level objects. Cache them and their units together.
    const layers=new Map<number,Level>();
    const caches=new Map<string,{value:Channels|Motifs;work:number}>();
    function level(r:number) {
        const previous=layers.get(r);
        if (previous) return previous;
        const partition=requireLevel(r);
        const byRoot=new Map<number,Unit>(), port:Unit[]=[];
        for (let i=0;i<n;i++) {
            for (const p of offset?[i,i+offset]:[i]) {
                const root=r?partition.groups[p]:i;
                let unit=byRoot.get(root);
                if (!unit) {
                    unit={id:r?key(partition,p):names[i],round:r,members:[],arms:[]};
                    byRoot.set(root,unit);
                }
                if (unit.members.at(-1)!==i) unit.members.push(i);
                port[p]=unit;
            }
        }
        const touches=new Uint32Array(n);
        let crossing=0;
        for (const row of adj) for (const e of row) {
            const u=port[e.from];
            if (port[e.to]===u || offset&&(port[e.b]===u||port[e.b+offset]===u)) continue;
            u.arms.push(e);
            if (e.sign) touches[e.a]++;
            if (e.sign>0) crossing++;
        }
        const data={round:r,units:[...byRoot.values()],port,crossing,touches};
        layers.set(r,data);
        return data;
    }
    function entry(u:Unit):Entry {
        return {id:u.id,round:u.round,members:u.members.map(i=>names[i])};
    }
    // Probe early merging, small groups and a broader scale rather than the
    // last near-global mass, where virtually any two units become adjacent.
    const sample=[0];
    if (rounds) {
        sample.push(1);
        for (const target of [n/3,Math.sqrt(n)]) {
            let best=1;
            for (let r=2;r<=rounds;r++)
                if (Math.abs(requireLevel(r).count-target)<Math.abs(requireLevel(best).count-target)) best=r;
            if (!sample.includes(best)) sample.push(best);
        }
    }
    // A gap may exist for only one parent before the parents merge together.
    // Inspect levels where the number of units roughly halves, even if neither
    // end of that contact occurs on a sampled display level.
    const outer=[...sample];
    for (let r=1,previous=n+offset;r<=rounds&&outer.length<8;r++) {
        const size=requireLevel(r).count;
        if (size<=previous*.6) {
            previous=size;
            if (!outer.includes(r)) outer.push(r);
        }
    }
    return function query(request:Inquiry,known:readonly Block[]) {
        const {id,round,destinationRound,viaRound,method,limit=8,maxVisits=3_000_000}=request;
        if (!Number.isSafeInteger(limit)||limit<1||limit>40) throw new Error("Invalid hypothesis limit");
        if (method!==undefined&&!["interfaces","context","analogy"].includes(method)) throw new Error("Invalid hypothesis method");
        for (const r of [round,destinationRound,viaRound]) if (r!==undefined) requireLevel(r);
        if (layers.size>16) {layers.clear();caches.clear();}
        const work=workLimit(maxVisits),charge=work.charge;
        const found=new Map<string,Hint>();
        let limited=false,hubs=0;
        const tried=new Set<string>();
        // Re-check all known pairs, including filtered-out facts. Never cache this mask with the profiles.
        const extra=known.length?names.map(()=>new Set<number>()):undefined;
        if (extra) for (const x of known) block(extra,x);
        const masks=new Map<Unit,Set<number>>();
        function eligible(a:Unit,b:Unit) {
            let mask=masks.get(a);
            if (!mask) {
                mask=new Set(a.members);
                for (const i of a.members) {
                    charge(1+blocked[i].size+(extra?.[i].size??0));
                    for (const j of blocked[i]) mask.add(j);
                    if (extra) for (const j of extra[i]) mask.add(j);
                }
                masks.set(a,mask);
            }
            charge(b.members.length);
            return !b.members.some(i=>mask.has(i));
        }
        function offer(a:Unit,b:Unit,signal:Signal,score:number,metrics:Omit<Hint,"source"|"target"|"method"|"score">) {
            if (!(score>0)) return;
            charge(1+a.members.length+b.members.length);
            const id=signal+"/"+a.members.join(",")+"/"+b.members.join(",");
            const previous=found.get(id);
            // Same participants on several levels are dependent observations.
            // Keep the scale trace, never add their scores or count them as extra votes.
            const {support,viaRound,gaps,tentative,alignment}=metrics;
            const scales=previous?.scales??[];
            scales.push({round:a.round,destinationRound:b.round,viaRound,support,gaps,tentative,repeated:alignment?.repeated});
            if (previous && (tier(previous)===tier(metrics) ? previous.score>=score-1e-12 : tier(previous)>tier(metrics))) return;
            found.set(id,{source:entry(a),target:entry(b),method:signal,score,scales,...metrics});
        }
        const billed=new Set<string>();
        function cached<T extends Channels|Motifs>(id:string,build:()=>T) {
            const record=caches.get(id);
            // Count the cost of a distinct index once per search, warm or cold.
            const paid=billed.has(id);
            billed.add(id);
            if (record) {
                if (!paid) charge(record.work);
                return record.value as T;
            }
            const start=work.used(),value=build();
            if (caches.size>=18) caches.delete(caches.keys().next().value!);
            caches.set(id,{value,work:work.used()-start});
            return value;
        }
        function channels(side:Level,via:Level) {
            return cached<Channels>("i"+side.round+"/"+via.round,()=>{
                const degrees=new Map<Unit,number>(),posts:Postings<Unit>=new Map();
                let slots=0;
                // A column stores only the identities reaching it. Materialize full
                // witness sets for a nominated pair or a control cohort on demand.
                const touched=new Set<Unit>();
                for (const u of side.units) {
                    charge(u.arms.length+1);
                    touched.clear();
                    for (const arc of u.arms) {
                        if (!arc.sign) continue;
                        const z=via.port[arc.to];
                        if (touched.has(z)||!disjoint(u,z)) continue;
                        touched.add(z);
                        post(posts,z,u);slots++;
                    }
                    if (touched.size) degrees.set(u,touched.size);
                }
                // Sum (degree)_k / (slots)_k over targets. This corrects for the
                // number of opportunities, including unequal target degrees.
                const opportunities=new Array(9).fill(0);
                for (const degree of degrees.values()) {
                    let p=1;
                    for (let j=0;j<Math.min(8,degree);j++) {
                        p*=(degree-j)/(slots-j);
                        opportunities[j+1]+=p;
                    }
                }
                return {via,degrees,posts,slots,opportunities};
            });
        }
        function profile(u:Unit,{via}:Pick<Channels,"via">) {
            charge(1+u.arms.length);
            const row=new Map<Unit,Reach>();
            for (const arc of u.arms) {
                if (!arc.sign) continue;
                const z=via.port[arc.to],cell=row.get(z);
                if (!cell) {
                    if (disjoint(u,z)) row.set(z,{arc});
                    continue;
                }
                if (cell.arc.a!==arc.a) (cell.contributors??=new Set([cell.arc.a])).add(arc.a);
                if (cell.arc.b!==arc.b||cell.pivots) {
                    const pivots=cell.pivots??=new Map([[cell.arc.b,cell.arc]]);
                    if (arc.q>(pivots.get(arc.b)?.q??0)) pivots.set(arc.b,arc);
                }
                if (arc.q>cell.arc.q) cell.arc=arc;
            }
            return row;
        }
        function expand<K>(keys:Iterable<K>,posts:Postings<K>,size:number,minimum:number) {
            const counts=new Map<Unit,number>();
            const cap=Math.max(48,Math.ceil(4*Math.sqrt(size)));
            for (const z of keys) {
                const posting=posts.get(z);
                if (!posting) continue;
                if (posting.length>cap) {hubs++;continue;}
                charge(posting.length);
                for (const v of posting) counts.set(v,(counts.get(v)??0)+1);
            }
            return [...counts].filter(([,n])=>n>=minimum).map(([v])=>v);
        }

        function unique(a:Unit,b:Unit,x:Map<Unit,Reach>,table:Channels,support:number) {
            const before=hubs;
            for (const u of expand(x.keys(),table.posts,table.degrees.size,support)) {
                if (u!==b && eligible(a,u) && (u.members.length===1)===(b.members.length===1)) return false;
            }
            return hubs===before;
        }
        let controls=0;
        // Compare distinct external interfaces, including contacts with different members
        // of the same intermediate unit. A gap never becomes a traversable path.
        function interfaces(a:Unit,left:Level,right:Level,via:Level) {
            if (a.arms.length<2) return;
            const x=profile(a,{via});
            if (x.size<2) return;
            const destination=channels(right,via),{posts,slots,degrees,opportunities}=destination;
            // Union bound for r shared interfaces after reallocating the target slots
            // at fixed degrees. This is a reference conditional on the partitions.
            const coefficients=[1,...Array(8).fill(0)];
            for (const z of x.keys()) {
                const degree=posts.get(z)?.length??0;
                for (let k=8;k>0;k--) coefficients[k]+=coefficients[k-1]*degree;
            }
            for (const b of expand(x.keys(),posts,degrees.size,2)) {
                if (!eligible(a,b)) continue;
                const y=profile(b,destination);
                const matches:{z:Unit;l:Arc;r:Arc;kind:string;gap:boolean;weight:number}[]=[];
                const counts=[new Map<number,number>(),new Map<number,number>()];
                let sum=0,gaps=0;
                const smaller=x.size<=y.size?x:y;
                charge(smaller.size);
                for (const z of smaller.keys()) {
                    const l=x.get(z),r=y.get(z);
                    if (!l||!r) continue;
                    let u=l.arc,v=r.arc;
                    // A shared physical pivot takes priority over a stronger but broken pair.
                    if (u.b!==v.b) {
                        let best=0;
                        const candidates=l.pivots?l.pivots.values():[u];
                        charge(l.pivots?.size??1);
                        for (const e of candidates) {
                            const other=r.pivots?.get(e.b)??(e.b===r.arc.b?r.arc:undefined);
                            if (other&&e.q*other.q>best) {best=e.q*other.q;u=e;v=other;}
                        }
                    }
                    const gap=u.b!==v.b;
                    const kind=u.sign!==v.sign?"relay":u.sign===1?"inputs":"uses";
                    const weight=Math.sqrt(u.q*v.q)/(1+(posts.get(z)!.length-1)/8)*(gap?.85:1);
                    matches.push({z,l:u,r:v,kind,gap,weight});
                    sum+=weight;
                    if (gap) gaps++;
                    for (const [i,f] of [l,r].entries()) for (const member of f.contributors??[f.arc.a])
                        counts[i].set(member,1+(counts[i].get(member)??0));
                }
                if (a.members.length>1&&counts[0].size<2 || b.members.length>1&&counts[1].size<2) continue;
                const support=matches.length,order=Math.min(8,support);
                let background=coefficients[order];
                for (let j=0;j<order;j++) background*=(y.size-j)/(slots-j);
                if (background>.12) continue;
                const beyondSingle=Math.min(...counts.map((row,i)=>[a,b][i].members.length===1?support:support-Math.max(...row.values())));
                const competition=coefficients[order]*opportunities[order];
                let alignment;
                if (support>=3&&gaps===support&&via.round&&beyondSingle>0&&
                    (a.members.length>1)!==(b.members.length>1)&&unique(a,b,x,destination,support)) {
                    const source=channels(left,via);
                    if (unique(b,a,y,source,support)) {
                        if (controls++<4) alignment=correspondence(a,b,source,destination,support,eligible,charge,entry,profile);
                        else limited=true;
                    }
                }
                const tentative=beyondSingle===0||(support<3||competition>.01)&&!alignment?.repeated;
                const score=sum/Math.sqrt(x.size*y.size)/(1+competition);
                const examples=matches.sort((u,v)=>v.weight-u.weight).slice(0,3)
                    .map(m=>({via:entry(m.z),kind:m.kind,gap:m.gap,evidence:[m.l.id,m.r.id]}));
                offer(a,b,"interfaces",score,{support,viaRound:via.round,gaps,background,competition,tentative,alignment,
                    beyondSingle:a.members.length+b.members.length>2?beyondSingle:undefined,examples});
            }
        }

        // Test the missing corner A x B of a coarser P x Q block. The two margins
        // nominate it. The reference cell removes every member of both endpoints.
        function context(a:Unit,right:Level,parents:Level) {
            if (parents.round<=Math.max(a.round,right.round)||a.arms.length<2) return;
            const inside=new Set(a.members);
            const seen=new Set<Unit>();
            for (const first of a.arms) {
                const p=parents.port[first.from];
                if (seen.has(p)) continue;
                seen.add(p);
                if (p.members.length<=inside.size||!a.members.every(x=>parents.port[x]===p||parents.port[x+offset]===p)) continue;
                for (const sign of [1,-1]) {
                    const cuts=new Map<Unit,Arc[]>();
                    let out=0;
                    charge(p.arms.length);
                    for (const e of p.arms) if (e.sign===sign) {
                        const q=parents.port[e.to],row=cuts.get(q)??[];
                        row.push(e);cuts.set(q,row);
                        if (!inside.has(e.a)) out++;
                    }
                    for (const [q,cut] of cuts) {
                        if (cut.length<4||!disjoint(p,q)) continue;
                        const margin=cut.filter(e=>inside.has(e.a));
                        if (new Set(margin.map(e=>e.b)).size<2) continue;
                        const targets=new Map<Unit,Arc[]>();
                        for (const e of cut) {
                            const destinations=offset?new Set([right.port[e.b],right.port[e.b+offset]]):[right.port[e.to]];
                            for (const target of destinations) {
                                const list=targets.get(target)??[];
                                list.push(e);targets.set(target,list);
                            }
                        }
                        if (a.members.length>1&&new Set(margin.map(e=>e.a)).size<2) continue;
                        // Reuse the row and column totals after removing A. Removing B
                        // is now a sparse subtraction, not a rescan of P × Q per target.
                        charge(q.arms.length+cut.length);
                        const incoming=new Map<number,number>(),freq=new Map<number,number>();
                        let total=0;
                        for (const e of q.arms) if (e.sign===-sign) {
                            incoming.set(e.a,1+(incoming.get(e.a)??0));total++;
                        }
                        const rest=cut.filter(e=>!inside.has(e.a));
                        for (const e of rest) for (const v of [e.a,e.b]) freq.set(v,1+(freq.get(v)??0));
                        const peaks=[...freq].sort((x,y)=>y[1]-x[1]);
                        const external=parents.crossing-a.members.reduce((s,i)=>s+parents.touches[i],0);
                        for (const [b,other] of targets) {
                            if (other.length<2||!b.arms.length||b.members.length>=q.members.length||!eligible(a,b)) continue;
                            if (offset&&other.some(e=>right.port[e.to]!==b)) continue;
                            charge(other.length+b.members.length);
                            const removed=new Map<number,number>();
                            for (const e of other) removed.set(e.a,1+(removed.get(e.a)??0));
                            if (removed.size<2||b.members.length>1&&new Set(other.map(e=>e.b)).size<2) continue;
                            if (!b.members.every(x=>parents.port[x]===q||parents.port[x+offset]===q)) continue;
                            const target=new Set(b.members);
                            const count=rest.length-other.length;
                            if (count<2) continue;
                            let peak=0;
                            for (const [v,value] of peaks) {
                                charge(1);
                                if (value<=peak) break;
                                if (!target.has(v)) peak=Math.max(peak,value-(removed.get(v)??0));
                            }
                            const survive=count-peak;
                            if (survive<1) continue;
                            const receive=total-b.members.reduce((s,i)=>s+(incoming.get(i)??0),0);
                            const population=external-b.members.reduce((s,i)=>s+parents.touches[i],0);
                            if (population<count) continue;
                            const m=out-other.length,k=receive-margin.length;
                            const expected=m*k/population;
                            if (count<=expected) continue;
                            let background=1;
                            for (let j=0;j<Math.min(12,count);j++)
                                background*=(m-j)/(j+1)*(k-j)/(population-j);
                            background=Math.min(1,background);
                            const competition=background*cuts.size;
                            const tentative=survive<2||competition>.05;
                            const fraction=Math.sqrt(margin.length*other.length/(a.arms.length*b.arms.length));
                            const score=Math.min(1,fraction)*(count-expected)/(count+2)*Math.sqrt(survive/count);
                            const witness=rest.find(e=>!target.has(e.b))!;
                            const second=rest.find(e=>!target.has(e.b)&&e.a!==witness.a&&e.b!==witness.b)
                                ??rest.find(e=>!target.has(e.b)&&e!==witness)!;
                            offer(a,b,"context",score,{support:count,viaRound:parents.round,survive,expected,background,competition,tentative,
                                parents:[entry(p),entry(q)],examples:[{kind:"margins",evidence:[margin[0].id,other[0].id]},
                                    {kind:"outside",evidence:[witness.id,second.id]}]});
                        }
                    }
                }
            }
        }

        // Pair the *two* typed directions on a branch. An ordinary star or
        // repeated chain has no discriminating combinations.
        function motifs(side:Level) {
            return cached<Motifs>("m"+side.round,()=>{
                let skipped=0;
                const rows=new Map<Unit,Map<string,Branch>>(),posts:Postings<string>=new Map();
                for (const u of side.units) {
                    if (u.arms.length<3) continue;
                    if (u.arms.length>96) {skipped++;continue;}
                    if (new Set(u.arms.map(e=>Number(e.forward)+e.type)).size<3) continue;
                    const row=new Map<string,Branch>(),inside=new Set(u.members);
                    const firstTypes=new Set<string>(),secondTypes=new Set<string>();
                    for (const first of u.arms) {
                        if (adj[first.b].length>48) {skipped++;continue;}
                        charge(adj[first.b].length+1);
                        for (const last of adj[first.b]) {
                            if (inside.has(last.b)||last.b===first.b) continue;
                            const firstType=(first.forward?"+":"-")+first.type;
                            const lastType=(last.forward?"+":"-")+last.type;
                            const signature=JSON.stringify([firstType,lastType]);
                            if (!row.has(signature)) row.set(signature,{first,last});
                            firstTypes.add(firstType);secondTypes.add(lastType);
                        }
                    }
                    if (firstTypes.size<3||secondTypes.size<3) continue;
                    rows.set(u,row);
                    for (const signature of row.keys()) post(posts,signature,u);
                }
                return {rows,posts,skipped};
            });
        }
        function analogy(a:Unit,left:Level,right:Level) {
            if (labels.size<2||a.arms.length<3) return;
            const source=motifs(left);
            if (source.skipped) hubs++;
            const x=source.rows.get(a);
            if (!x) return;
            const {posts,rows,skipped}=motifs(right);
            if (skipped) hubs++;
            for (const b of expand(x.keys(),posts,rows.size,3)) {
                if (!eligible(a,b)) continue;
                const y=rows.get(b)!;
                charge(x.size+y.size);
                const used=new Set([...a.members,...b.members]),examples:Hint["examples"]=[];
                const origins=new Set<number>(),destinations=new Set<number>();
                let support=0,score=0;
                for (const [signature,l] of x) {
                    const r=y.get(signature);
                    if (!r) continue;
                    const degree=posts.get(signature)!.length;
                    if (degree>Math.max(2,rows.size/2)) continue;
                    const nodes=[l.first.b,l.last.b,r.first.b,r.last.b];
                    if (new Set(nodes).size<4||nodes.some(i=>used.has(i))) continue;
                    for (const i of nodes) used.add(i);
                    support++;
                    origins.add(l.first.a);destinations.add(r.first.a);
                    score+=Math.pow(l.first.q*l.last.q*r.first.q*r.last.q,.25)*(1-degree/(rows.size+1));
                    if (examples.length<3) examples.push({evidence:[l.first.id,l.last.id,r.first.id,r.last.id]});
                }
                const size=Math.max(x.size,y.size);
                if (a.members.length>1&&origins.size<2||b.members.length>1&&destinations.size<2) continue;
                if (support<3||support/size<2/3) continue;
                const distinct=[x,y].every(row=>row.size===size&&(["first","last"] as const).every(step=>
                    new Set(Array.from(row.values(),m=>Number(m[step].forward)+m[step].type)).size===size));
                const background=distinct?coincidence(size,support):undefined;
                const competition=background===undefined?undefined:background*(rows.size-Number(rows.has(a)));
                offer(a,b,"analogy",score/size,{support,examples,background,competition,
                    tentative:support<4||competition===undefined||competition>.05});
            }
        }
        const i=index.get(id);
        const lefts=round===undefined?sample:[round],rights=destinationRound===undefined?sample:[destinationRound];
        const sweep=round===undefined&&destinationRound===undefined;
        const pairs=lefts.flatMap(s=>rights.map(t=>[s,t]))
            .filter(([s,t])=>!sweep||!s||!t||Math.abs(sample.indexOf(s)-sample.indexOf(t))<=1)
            .sort(([s,t],[u,v])=>Math.max(s,t)-Math.max(u,v)||t-v);
        // On a large snapshot reserve early turns for each direction and a
        // coarse pair, before spending the entire budget near the point level.
        if (sweep&&pairs.length*(n+2*facts.length)>maxVisits/2) {
            const last=sample[sample.length-1];
            const priority=["0/0","0/"+last,"1/0",last+"/"+last,last+"/0","0/1"];
            const rank=([s,t]:number[])=>{
                const p=priority.indexOf(s+"/"+t);
                return p<0?priority.length:p;
            };
            pairs.sort((x,y)=>rank(x)-rank(y));
        }
        let interrupted:string|undefined;
        try {
            if (i!==undefined) for (const [s,t] of pairs) {
                interrupted=s+"/"+t;
                charge(n+adj[i].length);
                const left=level(s),right=level(t);
                const sources=new Set(adj[i].map(e=>left.port[e.from]));
                for (const a of sources) {
                    tried.add(interrupted);
                    if (!method||method==="interfaces") {
                        const via=viaRound!==undefined?[viaRound]:sweep?
                            (!s&&!t?sample:s===t?[0,s]:[Math.max(s,t)]):new Set([0,Math.max(s,t),...(!s&&!t?sample.slice(1):[])]);
                        for (const r of via) interfaces(a,left,right,level(r));
                    }
                    if (!method||method==="context") {
                        const start=Math.max(s,t);
                        const via=viaRound===undefined?new Set([start+1,...outer.filter(r=>r>start)]):[viaRound];
                        for (const r of via) if (r<=rounds) context(a,right,level(r));
                    }
                    if (!method||method==="analogy") analogy(a,left,right);
                }
                interrupted=undefined;
            }
        } catch (error) {
            if (!(error instanceof SearchBudgetExceeded)) throw error;
            limited=true;
        }
        const weakCount=[...found.values()].filter(row=>row.tentative).length;
        const ranked=[...found.values()].filter(row=>request.includeWeak||!row.tentative)
            .sort((x,y)=>tier(y)-tier(x)||y.score-x.score||y.support-x.support||
            byId(x.target.id,y.target.id)||byId(x.source.id,y.source.id));
        // Scores have different interpretations. Interleave methods instead of treating them as probabilities.
        const items:Hint[]=[];
        for (const tentative of [false,true]) {
            const queues=new Map<Signal,Hint[]>();
            for (const item of ranked) if (item.tentative===tentative) {
                const list=queues.get(item.method)??[];
                list.push(item);queues.set(item.method,list);
            }
            for (let j=0;j<limit&&items.length<limit;j++) {
                for (const list of queues.values()) if (list[j]&&items.length<limit) items.push(list[j]);
            }
        }
        const tied=items.some(x=>ranked.some(y=>!items.includes(y)&&x.method===y.method&&tier(x)===tier(y)&&Math.abs(x.score-y.score)<1e-12));
        return {items,weakCount,interrupted,limited:limited||hubs>0,exhausted:work.used()>maxVisits,hubs,tied,truncated:ranked.length>limit,searched:[...tried],visits:work.used()};
    };
}
