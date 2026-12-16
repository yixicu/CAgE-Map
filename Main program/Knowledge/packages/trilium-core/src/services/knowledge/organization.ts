import { discovery, type Inquiry } from "./latent.js";
import { buildAffinity, type Method, type Fact, type GroupAffinity } from "./affinity.js";
import { contacts, evaluate, hierarchy, predictor, rewired, workLimit,
    type Charge, type Contact, type Edge, type Lens, type LocalScore, type Partition } from "./coarsening.js";
import { byId, navigation, union, type Hop, type Member } from "./navigation.js";
import { alternatives, projection } from "./contact_field.js";
import { observation } from "./observation.js";
import { scaleSearch, type Resolution } from "./scales.js";

export interface StructureOptions {
    lens?: Lens;
    maxVisits?: number;
}

export interface Group extends GroupAffinity {
    id:string;
    members:string[];
    senders:string[];
    receivers:string[];
    // Includes members with no outgoing links in the whole-node lens.
    error:number;
    exception?:string;
}
export interface Flow {
    from:string;
    to:string;
    sourceRound:number;
    destinationRound:number;
    count:number;
    expected:number;
    share:number;
    lift:number;
    contributors:number;
    bestSingle:number;
    survivors:number;
    distributed:boolean;
    contacts:{subject:string; object:string; evidence:string[]; types:string[]}[];
}

function increase<K>(map:Map<K,number>,key:K) {
    map.set(key,(map.get(key) ?? 0)+1);
}

// Preserve the directed degrees in the selected view. Renaming or dropping
// predicates after filtering cannot change calibration.
function calibration(n:number, edges:Edge[], offset:number, charge:Charge) {
    const peaks:number[] = [];
    let minimumChanged = edges.length;
    for (const {changed,sample} of rewired(n,edges,charge)) {
        minimumChanged = Math.min(minimumChanged,changed);
        if (!changed) break;
        const levels = hierarchy(n,sample,offset,charge);
        const scores = evaluate(n,sample,offset,levels,charge);
        const stress = evaluate(n,sample,offset,levels,charge,5);
        peaks.push(scores.reduce((best,s,i)=>Math.max(best,s.bits,stress[i].bits),0));
    }
    return {peaks,minimumChanged,maximum:Math.max(0,...peaks),complete:peaks.length===24};
}

/** Only observed directed contacts drive the model. No outgoing macro edge
 * can be used as a premise of another edge, even after human review. */
export function organization(links:readonly Contact[], options:StructureOptions={}) {
    return buildOrganization(links,options).model;
}

// Exploratory lenses cannot call the validation/adoption API calibrated on raw contacts.
export function observeContacts(links:readonly Fact[], lens:Lens|Method) {
    const {model,affinity,frame}=lens==="whole" || lens==="roles"
        ? buildOrganization(links,{lens}) : buildOrganization(links,{},lens);
    function preview(round:number,destinationRound=round) {
        return {...model.preview(round,destinationRound),lens};
    }
    let search:ReturnType<typeof discovery>|undefined;
    function hypotheses(query:Inquiry,known:readonly Pick<Contact,"subject"|"object">[]=[]) {
        search??=discovery(frame,links);
        return search(query,known);
    }
    return {rounds:model.rounds,predict:model.predict,preview,hypotheses,visitPairs:affinity?.visitPairs,peers:affinity?.peers,summary:affinity?.summary};
}

function buildOrganization(links:readonly Fact[], {lens="whole",maxVisits=64_000_000}:StructureOptions,method?:Method) {
    if (lens!=="whole" && lens!=="roles") throw new Error("Invalid organization lens");
    const work = workLimit(maxVisits);
    work.charge(links.length);
    const {names,index,edges} = contacts(links);
    const n=names.length, offset=lens==="whole" ? 0 : n;
    const affinity=method ? buildAffinity(names,index,links,method,work.charge) : undefined;
    const levels = affinity?.levels ?? hierarchy(n,edges,offset,work.charge);
    const local:LocalScore[] = [];
    function validation() {
        const scores = evaluate(n,edges,offset,levels,work.charge,undefined,local);
        const stress = evaluate(n,edges,offset,levels,work.charge,5);
        return scores.map((s,i)=>({...s,batchBits:stress[i].bits}));
    }
    let validated:ReturnType<typeof validation>|undefined;
    const measurements = ()=>validated ??= validation();
    const individual:Partition = {round:0,count:n,mergedTies:0,groups:Array.from({length:n+offset},(_,i)=>i)};
    function requireLevel(round:number) {
        if (round===0) return individual;
        const result = levels[round-1];
        if (!Number.isSafeInteger(round) || !result) throw new Error("Unknown observation round");
        return result;
    }
    function requireNode(id:string) {
        const result = index.get(id);
        if (result===undefined) throw new Error("Outside organization snapshot");
        return result;
    }
    function key(level:Partition,port:number) {
        return [method ?? lens,level.round,level.groups[port]].join("/");
    }
    function collect(flows:Map<string,Flow>,edge:Edge,from:string,to:string,round:number,destinationRound:number) {
        const pair=from+" "+to;
        const flow:Flow = flows.get(pair) ?? {from,to,sourceRound:round,destinationRound,
            count:0,expected:0,share:0,lift:0,contributors:0,
            bestSingle:0,survivors:0,distributed:false,contacts:[]};
        flow.contacts.push({subject:names[edge.from],object:names[edge.to],evidence:edge.evidence,types:edge.types});
        flow.count++;
        flows.set(pair,flow);
    }
    function summarize(flows:Map<string,Flow>,sent:(id:string)=>number,received:(id:string)=>number) {
        for (const flow of flows.values()) {
            flow.share = flow.count/sent(flow.from);
            flow.expected = sent(flow.from)*received(flow.to)/edges.length;
            flow.lift = flow.count/flow.expected;
            const bySource = new Map<string,number>(), byTarget = new Map<string,number>();
            const exclusive = new Map<string,number>();
            for (const e of flow.contacts) {
                increase(bySource,e.subject);
                increase(byTarget,e.object);
            }
            for (const e of flow.contacts) if (bySource.get(e.subject)===1) increase(exclusive,e.object);
            for (const count of byTarget.values()) flow.bestSingle = Math.max(flow.bestSingle,count);
            flow.contributors = bySource.size;
            flow.survivors = flow.contributors;
            for (const count of exclusive.values()) flow.survivors = Math.min(flow.survivors,flow.contributors-count);
            flow.distributed = flow.contributors>flow.bestSingle && flow.count>flow.expected+1e-10;
        }
    }
    const outgoing:Edge[][]=Array.from({length:n},()=>[]), incoming:Edge[][]=Array.from({length:n},()=>[]);
    for (const edge of edges) {
        outgoing[edge.from].push(edge);
        incoming[edge.to].push(edge);
    }

    const view=observation(names,edges,lens,offset,requireLevel,levels.length,maxVisits);
    function materialize(...args:Parameters<typeof view.adaptive>) {
        const {assignment,...cut}=view.adaptive(...args);
        const fixed=requireLevel(cut.fixedRound), sending=cut.side==="source";
        const flows=new Map<string,Flow>(), sent=new Map<string,number>(), received=new Map<string,number>();
        for (const edge of edges) {
            const unit=assignment.get(sending ? edge.from : edge.to)!;
            const from=sending ? unit.id : key(fixed,edge.from);
            const to=sending ? key(fixed,edge.to+offset) : unit.id;
            increase(sent,from);
            increase(received,to);
            collect(flows,edge,from,to,sending ? unit.round : fixed.round,sending ? fixed.round : unit.round);
        }
        summarize(flows,id=>sent.get(id)!,id=>received.get(id)!);
        return {lens,...cut,flows:[...flows.values()]};
    }

    type Cut=ReturnType<typeof materialize> & {refine:(nextLimit:number)=>Cut};
    function adaptive(side:"source"|"destination",fixedRound:number,limit:number,coarsest=levels.length) {
        function expand(size:number,pins?:ReadonlySet<string>):Cut {
            const cut=materialize(side,fixedRound,size,coarsest,pins);
            const keep=new Set(cut.units.map(u=>u.id));
            return {...cut,refine:next=>expand(next,keep)};
        }
        return expand(limit);
    }

    function preview(round:number, destinationRound=round) {
        const level = requireLevel(round), destination = requireLevel(destinationRound);
        const groups = new Map<string,Group>(), flows = new Map<string,Flow>();
        const outgoing = new Map<string,number>(), incoming = new Map<string,number>();
        const individual = new Map<string,Map<string,number>>();
        const ensure = (id:string)=>{
            if (!groups.has(id)) groups.set(id,{id,members:[],senders:[],receivers:[],error:0});
        };
        for (const edge of edges) {
            const {from:a,to:b}=edge;
            const from = key(level,a), to = key(destination,b+offset);
            const subject = names[a];
            ensure(from);
            ensure(to);
            increase(outgoing,from);
            increase(incoming,to);
            const row = individual.get(subject) ?? new Map<string,number>();
            increase(row,to);
            individual.set(subject,row);
            collect(flows,edge,from,to,round,destinationRound);
        }
        summarize(flows,id=>outgoing.get(id)!,id=>incoming.get(id)!);
        const received = new Set(edges.map(e=>e.to));
        for (const [i,id] of names.entries()) {
            const a = groups.get(key(level,i)), b = groups.get(key(destination,i+offset));
            if (a) a.members.push(id);
            if (b && b!==a) b.members.push(id);
            if (b && received.has(i)) b.receivers.push(id);
            if (!a || !outgoing.has(a.id)) continue;
            const row = individual.get(id);
            // Total variation from the aggregate outgoing distribution, counting
            // a dead end as a distinct outcome. Keep the worst counterexample.
            let overlap = 0;
            if (row) {
                a.senders.push(id);
                const total = [...row.values()].reduce((s,x)=>s+x,0);
                for (const [to,count] of row) overlap += Math.min(count/total,flows.get(a.id+" "+to)!.share);
            }
            if (1-overlap>a.error+1e-12) { a.error = 1-overlap; a.exception = id; }
        }
        if (affinity) for (const partition of new Set([level,destination])) {
            if (!partition.round) continue;
            const details=affinity.describe(partition.groups,root=>groups.get(key(partition,root))?.id);
            for (const [root,row] of details) Object.assign(groups.get(key(partition,root))!,row);
        }
        return {lens,round,measure:null as ReturnType<typeof validation>[number]|null,destinationRound,
            groups:[...groups.values()],flows:[...flows.values()]};
    }

    function describe(round:number, destinationRound=round) {
        const view=preview(round,destinationRound);
        if (round) view.measure=measurements()[round-1];
        return view;
    }
    let cache:{level:Partition;target:Partition;model:ReturnType<typeof predictor>}|undefined;
    function predict(round:number,source:string,destinationRound=round) {
        const level = requireLevel(round), target=requireLevel(destinationRound), from = requireNode(source);
        const query = workLimit(maxVisits);
        if (cache?.level!==level || cache.target!==target)
            cache={level,target,model:predictor(n,edges,offset,level,query.charge,target)};
        const score = cache.model.row(from,query.charge);
        function contact(target:string) { return score(requireNode(target)); }
        function shortlist(limit:number) {
            const data=score.shortlist(limit);
            return {...data,rows:data.rows.map(({to,...item})=>({id:names[to],group:key(target,to+offset),...item}))};
        }
        function forecast() {
            const field=alternatives(from,names,outgoing,incoming,query.charge);
            const weight=field.size ? .75 : 1;
            function estimate(to:number) {
                const macro=score(to), support=field.get(to);
                const probability=weight*macro.probability+(1-weight)*(support?.mass ?? 0);
                return {probability,baseline:macro.baseline,bits:Math.log2(probability/macro.baseline),
                    macro:macro.probability,local:support?.mass ?? 0,example:support?.example};
            }
            function suggestions(limit:number) {
                const pool=new Set(score.shortlist(limit,weight).rows.map(r=>r.to));
                for (const to of field.keys()) pool.add(to);
                const rows=Array.from(pool,to=>({id:names[to],group:key(target,to+offset),...estimate(to)}))
                    .filter(r=>r.bits>1e-10).sort((a,b)=>b.probability-a.probability || byId(a.id,b.id));
                const cutoff=rows[limit-1]?.probability ?? 0;
                return rows.filter(r=>r.probability+1e-12>=cutoff);
            }
            return {weight,localTargets:field.size,contact:(target:string)=>estimate(requireNode(target)),suggestions};
        }
        return {contact,shortlist,suggestions:(limit:number)=>shortlist(limit).rows,forecast};
    }

    function transition(source:readonly [number,number],target:readonly [number,number]=source) {
        const [a,b]=source,[c,d]=target;
        const window=view.transition(source,target);
        function track(id:string) {
            const from=requireNode(id), work=workLimit(maxVisits);
            // Mixing four top-K lists could miss a winner halfway through a zoom.
            // A positive mixture must beat the common baseline in at least one
            // corner. Keep that entire sparse union, not just the four winners.
            const cache=new Map<string,ReturnType<ReturnType<typeof predictor>["row"]>>();
            const pool=new Set<number>();
            const scores=[[a,c],[b,c],[a,d],[b,d]].map(([s,t])=>{
                const pair=s+"/"+t;
                if (!cache.has(pair)) {
                    const row=predictor(n,edges,offset,requireLevel(s),work.charge,requireLevel(t)).row(from);
                    cache.set(pair,row);
                    for (const r of row.shortlist(n).rows) pool.add(r.to);
                }
                return cache.get(pair)!;
            });
            work.charge(pool.size*4);
            const field=[...pool].map(to=>{
                const rows=scores.map(score=>score(to));
                return {id:names[to],baseline:rows[0].baseline,values:rows.map(r=>r.probability),
                    fineGroup:key(requireLevel(c),to+offset),coarseGroup:key(requireLevel(d),to+offset)};
            });
            function suggestions(limit:number,x:number,y=x) {
                if (!Number.isSafeInteger(limit) || limit<1) throw new Error("Invalid suggestion limit");
                const weights=window.weights(x,y);
                const ranked=field.map(({values,...row})=>{
                    const probability=values.reduce((p,v,i)=>p+v*weights[i],0);
                    return {...row,probability,bits:Math.log2(probability/row.baseline)};
                }).filter(r=>r.bits>1e-10).sort((p,q)=>q.probability-p.probability || byId(p.id,q.id));
                const cutoff=ranked[limit-1]?.probability ?? 0;
                return ranked.filter(r=>r.probability+1e-12>=cutoff);
            }
            return {size:field.length,visits:work.used(),suggestions};
        }
        return Object.assign(window,{track});
    }

    // Exact two-leg check, including the handoff between receiving and sending roles.
    function continuations(destinationRound:number,source:string,via:string) {
        const level = requireLevel(destinationRound), from = requireNode(source);
        const reached = new Set(outgoing[from].filter(e=>key(level,e.to+offset)===via).map(e=>e.to));
        if (!reached.size) throw new Error("No such contact");
        return edges.filter(e=>key(level,e.from+offset)===via).map(e=>({
            via:names[e.from],target:names[e.to],nextGroup:key(level,e.from),
            continuous:reached.has(e.from),evidence:e.evidence
        }));
    }

    function membership(level:Partition) {
        const senders=new Map<string,string[]>(), receivers=offset ? new Map<string,string[]>() : senders;
        const both=offset ? new Map<string,string[]>() : senders, received=new Map<string,number>();
        function append(table:Map<string,string[]>, id:string, name:string) {
            const list=table.get(id) ?? [];
            list.push(name);
            table.set(id,list);
        }
        for (let i=0;i<n;i++) {
            const source=key(level,i), target=key(level,i+offset);
            append(senders,source,names[i]);
            if (offset) {
                append(receivers,target,names[i]);
                append(both,source,names[i]);
                if (target!==source) append(both,target,names[i]);
            }
            received.set(target,(received.get(target) ?? 0)+incoming[i].length);
        }
        return {senders,receivers,both,received};
    }
    const memberships = new Map<number,ReturnType<typeof membership>>();
    function groupsAt(level:Partition,charge:Charge) {
        if (!memberships.has(level.round)) {
            charge(n);
            memberships.set(level.round,membership(level));
        }
        return memberships.get(level.round)!;
    }

    // Resolve the two endpoints independently. An aggregate link belongs to
    // two groups at two specific resolutions, never to the anchor pair.
    function linksAt(source:string, target:string|undefined, round:number, destinationRound:number, budget=workLimit(maxVisits)) {
        const level=requireLevel(round), destination=requireLevel(destinationRound);
        const from=key(level,requireNode(source));
        const to=target===undefined ? undefined : key(destination,requireNode(target)+offset);
        const origins=groupsAt(level,budget.charge);
        const sourceMembers=(level===destination ? origins.both : origins.senders).get(from)!.slice();
        const right=groupsAt(destination,budget.charge);
        const left=new Set(sourceMembers), flows=new Map<string,Flow>();
        let total=0;
        for (const id of origins.senders.get(from)!) {
            const row=outgoing[index.get(id)!];
            budget.charge(1+row.length);
            total+=row.length;
            for (const edge of row) {
                const destinationKey=key(destination,edge.to+offset);
                if (!to || to===destinationKey) collect(flows,edge,from,destinationKey,round,destinationRound);
            }
        }
        summarize(flows,()=>total,id=>right.received.get(id)!);
        return [...flows.values()].map(flow=>{
            const targetMembers=(level===destination ? right.both : right.receivers).get(flow.to)!;
            budget.charge(targetMembers.length);
            const overlap = targetMembers.filter(id=>left.has(id));
            const fromAnchor = flow.contacts.some(e=>e.subject===source);
            const toAnchor = target===undefined || flow.contacts.some(e=>e.object===target);
            const direct = target===undefined ? undefined :
                flow.contacts.some(e=>e.subject===source && e.object===target);
            return {lens,flow,sourceMembers,targetMembers:targetMembers.slice(),overlap,fromAnchor,toAnchor,direct,
                pattern:round>0 && destinationRound>0 && !overlap.length && fromAnchor && toAnchor && flow.distributed};
        });
    }

    function scan(source:string, target?:string, rounds=[0,...levels.map(l=>l.round)]) {
        const budget = workLimit(maxVisits);
        const selected = [...new Set(rounds)];
        return selected.flatMap(round=>selected.flatMap(destinationRound=>{
            return linksAt(source,target,round,destinationRound,budget).map(link=>{
                const {flow,overlap,fromAnchor,toAnchor,direct,pattern} = link;
                const {contacts,...metrics} = flow;
                return {lens,...metrics,overlap:overlap.length,fromAnchor,toAnchor,direct,pattern};
            });
        }));
    }

    function candidates(source:string, target:string|undefined, choices:readonly number[]) {
        const budget = workLimit(maxVisits);
        return choices.flatMap(round=>choices.flatMap(destinationRound=>{
            return linksAt(source,target,round,destinationRound,budget).filter(item=>item.pattern);
        }));
    }

    function inspect() {
        const measures=measurements();
        const candidate = measures.some(s=>s.admissible && s.batchBits>0);
        const controls = candidate ? calibration(n,edges,offset,work.charge) : null;
        const choices:number[] = [];
        let best = controls?.maximum ?? 0;
        for (const s of [...measures].reverse()) {
            if (controls?.complete && s.admissible && s.batchBits>controls.maximum+1e-10 && s.bits>best+1e-10) {
                choices.unshift(s.round);
                best=s.bits;
            }
        }
        return {controls,choices,visits:work.used()};
    }
    let checked:ReturnType<typeof inspect>|undefined;
    const audit = ()=>checked ??= inspect();
    function atNode(id:string) {
        const i = requireNode(id);
        const sentCount = outgoing[i].length, receivedCount = incoming[i].length;
        const {choices} = audit();
        const rows = levels.map((level,j)=>{
            const sent = sentCount ? local[j].from[i]/sentCount : null;
            const received = receivedCount ? local[j].to[i]/receivedCount : null;
            const supported = choices.includes(level.round);
            return {round:level.round,groups:level.count,supported,
                outgoing:sentCount ? {unit:key(level,i),bits:sent} : null,
                incoming:receivedCount ? {unit:key(level,i+offset),bits:received} : null};
        });
        // Do not let one link choose a local scale. Report both directions
        // separately, since use as an input may differ from use as an outcome.
        function recommend(direction:"outgoing"|"incoming", count:number) {
            if (count<2) return [];
            const valid = rows.filter(r=>r.supported && (r[direction]?.bits ?? 0)>1e-10);
            const best = valid.reduce((x,r)=>Math.max(x,r[direction]!.bits!),0);
            return valid.filter(r=>r[direction]!.bits!>=best-1e-10).map(r=>r.round);
        }
        return {id,lens,rows,sent:sentCount,received:receivedCount,
            outgoing:recommend("outgoing",sentCount),incoming:recommend("incoming",receivedCount)};
    }
    const project=projection(names,index,outgoing,incoming,offset,[individual,...levels],key);
    return {affinity,frame:{names,index,offset,key,requireLevel,rounds:levels.length},model:{lens,project,adaptive,history:view.history,transition,get measures(){return measurements();},preview,describe,predict,continuations,linksAt,scan,candidates,atNode,audit,
        rounds:levels.map(l=>l.round),get visits(){return work.used();}}};
}

export type Organization = ReturnType<typeof organization>;
export type Outline = ReturnType<Organization["describe"]>;

/** Route over the observed micro-contacts only. Discover the destinations
 * from the outline and give every distinct outgoing endpoint equal weight.
 * A step in this view denotes recorded adjacency, never implication. */
export function navigateOutline(outline:Outline, sources:readonly Member[], options:Resolution) {
    if (outline.round!==outline.destinationRound) throw new Error("Select one organization to navigate");
    const nodes = new Set<string>();
    const actual = new Map<string,Flow["contacts"][number]>();
    const assertions = outline.flows.flatMap(flow=>flow.contacts.flatMap(e=>{
        nodes.add(e.subject);
        nodes.add(e.object);
        for (const id of e.evidence) actual.set(id,e);
        return e.evidence.map(id=>({id,subject:e.subject,object:e.object,predicate:"contact",basis:"recorded contact",
            conditions:[],review:"verified" as const,evidence:"current" as const}));
    }));
    const net = navigation({nodes:[...nodes].map(id=>({id})),assertions},[],
        {version:"contacts/1",moves:[{predicate:"contact",strength:1}]});
    const destinations = outline.groups.filter(g=>g.receivers.length).map(g=>({
        id:g.id,members:outline.lens==="roles" ? g.receivers : g.members
    }));
    const query = scaleSearch(net,sources,destinations,options);
    // Never expose the temporary navigation adapter as a stored assertion.
    const trace = (path:Hop[])=>path.map(step=>actual.get(step.fact.supports[0].id)!);
    function witness(id:string,depth:number) {
        const result = query.witness(id,depth);
        return result && {...result,path:trace(result.path)};
    }
    function overview(depth:number,limit=options.limit) {
        if (!Number.isSafeInteger(limit) || limit<1) throw new Error("Invalid overview limit");
        const wanted = query.ranking(depth).rows;
        const origins = union(sources);
        const requested = workLimit(options.maxVisits ?? 2_000_000);
        const choices = new Map<string,Map<string,{weight:number;max:number;path:Hop[]}>>();
        // The first step must actually leave a selected source. A global
        // representative for the same destination can be unreachable here.
        for (const {id} of wanted) {
            const unit = destinations.find(g=>g.id===id)!;
            const field = net.toward(unit.members,depth,options.maxVisits);
            requested.charge(field.visits);
            const {external} = field.from(origins);
            if (!external) continue;
            for (const source of origins) {
                const steps = field.guide(source.id,nodes.size).steps;
                for (const step of steps) {
                    requested.charge(step.path.length);
                    const row = choices.get(step.next) ?? new Map<string,{weight:number;max:number;path:Hop[]}>();
                    const old = row.get(id), weight = source.weight*step.contribution/external;
                    const best = old && old.max>=weight ? old : {max:weight,path:step.path};
                    row.set(id,{weight:(old?.weight ?? 0)+weight,max:best.max,path:best.path});
                    choices.set(step.next,row);
                }
            }
        }
        const entries:{id:string; gain:number; directions:{group:string;path:ReturnType<typeof trace>}[]}[] = [];
        const represented = new Set<string>();
        while (entries.length<limit) {
            let winner="",gain=0;
            for (const [id,row] of choices) {
                requested.charge(row.size);
                let total=0;
                for (const [group,item] of row) if (!represented.has(group)) total+=item.weight;
                if (total>gain || (total>0 && total===gain && byId(id,winner)<0)) {
                    winner=id;
                    gain=total;
                }
            }
            if (!gain) break;
            const directions = Array.from(choices.get(winner)!,([group,item])=>({group,path:trace(item.path)}));
            directions.forEach(d=>represented.add(d.group));
            entries.push({id:winner,gain,directions});
            choices.delete(winner);
        }
        return {entries,unrepresented:wanted.map(r=>r.id).filter(id=>!represented.has(id))};
    }
    return {...query,witness,overview};
}

/** Relate arbitrary resolutions or lenses by the same micro-endpoints. This
 * preserves splits and overlaps even when the two organizations are not nested. */
export function crosswalk(a:Outline,b:Outline) {
    function memberships(groups:Group[]) {
        const map = new Map<string,string[]>();
        for (const g of groups) for (const id of g.members) {
            const rows = map.get(id) ?? [];
            rows.push(g.id);
            map.set(id,rows);
        }
        return map;
    }
    const before=memberships(a.groups), after=memberships(b.groups);
    const result = new Map<string,{from:string;to:string;members:string[]}>();
    for (const [id,left] of before) for (const from of left) for (const to of after.get(id) ?? []) {
        const key = from+" "+to;
        const item = result.get(key) ?? {from,to,members:[] as string[]};
        item.members.push(id);
        result.set(key,item);
    }
    return [...result.values()];
}
