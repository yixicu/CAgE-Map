import {workLimit, type Charge, type Edge, type Partition} from "./coarsening.js";
import {byId} from "./navigation.js";

type Anchor = {id:string;reverse:boolean};
type Candidate = {id:string;score:number; aligned?:boolean};
type Witness = {anchor:string;peer:string;evidence:string[]};
type Support = {mass:number;example:Witness & {other:string[]}};

/** Local completion for an existing source. Spend one vote per anchor, then
 * divide it among other senders and their still eligible references. */
export function alternatives(from:number,names:string[],outgoing:Edge[][],incoming:Edge[][],charge:Charge) {
    const seen=new Set([from,...outgoing[from].map(e=>e.to)]);
    const field=new Map<number,Support>();
    let total=0;
    for (const {to} of outgoing[from]) {
        const peers=incoming[to];
        charge(peers.length);
        for (const peer of peers) {
            if (peer.from===from) continue;
            const row=outgoing[peer.from];
            charge(row.length);
            const others=row.filter(e=>!seen.has(e.to));
            for (const other of others) {
                const mass=1/(peers.length-1)/others.length;
                const support=field.get(other.to) ?? {mass:0,example:{
                    anchor:names[to],peer:names[peer.from],evidence:peer.evidence,other:other.evidence}};
                support.mass+=mass;
                total+=mass;
                field.set(other.to,support);
            }
        }
    }
    for (const item of field.values()) item.mass/=total;
    return field;
}

/** Freeze the old partition. Outgoing clues vote for senders, incoming clues
 * for receivers. Each old peer is counted once per distinct directional clue. */
export function projection(names:string[],index:Map<string,number>,outgoing:Edge[][],incoming:Edge[][],
                           offset:number,levels:Partition[],key:(level:Partition,port:number)=>string) {
    return function project(clues:readonly Anchor[], candidates:readonly Candidate[],limit:number,maxVisits:number) {
        const work=workLimit(maxVisits);
        if (!Number.isSafeInteger(limit) || limit<1) throw new Error("Invalid projection limit");
        function direction(reverse:boolean) {
            const anchors=[...new Set(clues.filter(c=>c.reverse===reverse).map(c=>c.id))].sort(byId);
            if (!anchors.length) return null;
            const votes:(Witness & {share:number})[]=[], unresolved:string[]=[];
            const links=anchors.map(anchor=>{
                const i=index.get(anchor);
                const row=i===undefined ? [] : (reverse ? outgoing : incoming)[i];
                work.charge(1+row.length);
                if (!row.length) unresolved.push(anchor);
                for (const e of row) votes.push({anchor,peer:names[reverse ? e.to : e.from],
                    share:1/anchors.length/row.length,evidence:e.evidence});
                return {anchor,i,active:row.length>0};
            });
            const rows=levels.map(level=>{
                work.charge(votes.length+anchors.length);
                const groups=new Map<string,{id:string;share:number;anchors:Set<string>}>();
                for (const {peer,anchor,share} of votes) {
                    const id=key(level,index.get(peer)!+(reverse ? offset : 0));
                    const unit=groups.get(id) ?? {id,share:0,anchors:new Set<string>()};
                    unit.share+=share;
                    unit.anchors.add(anchor);
                    groups.set(id,unit);
                }
                const sorted=[...groups.values()].sort((a,b)=>b.share-a.share || byId(a.id,b.id));
                const known=links.map(({anchor,i,active})=>({anchor,group:i===undefined || (!active && offset) ?
                    null : key(level,i+(reverse ? 0 : offset))}));
                return {round:level.round,known,count:sorted.length,
                    tiedOutside:sorted.length>limit && sorted[limit-1].share-sorted[limit].share<=1e-12,
                    units:sorted.slice(0,limit).map(g=>({...g,anchors:[...g.anchors]})),
                    omitted:sorted.slice(limit).reduce((s,g)=>s+g.share,0)};
            });
            return {votes,unresolved,unassigned:unresolved.length/anchors.length,rows};
        }
        // Only one clue: no corroborating anchor yet. Keep the prior inside the
        // reachable candidate set and retain its contribution separately.
        function forecastFor(reverse:boolean,usePrior:boolean) {
            work.charge(candidates.length);
            const rows=candidates.flatMap(({id,score,aligned})=>{
                const i=index.get(id);
                const incident=i===undefined ? [] : (reverse ? outgoing : incoming)[i];
                if (!incident.length || !(score>0)) return [];
                const example=incident[0];
                return [{id,score,degree:incident.length,aligned:!!aligned,
                    roleExample:{subject:names[example.from],object:names[example.to],evidence:example.evidence}}];
            });
            if (!rows.length) return null;
            const sum=rows.reduce((s,c)=>s+c.score,0), degrees=rows.reduce((s,c)=>s+c.degree,0);
            const ranked=rows.map(({id,degree,score,aligned,roleExample})=>{
                const local=score/sum, prior=usePrior ? degree/degrees : 0;
                return {id,local,prior,aligned,roleExample,score:usePrior ? (local+prior)/2 : local};
            }).sort((a,b)=>b.score-a.score || byId(a.id,b.id));
            const top=ranked.slice(0,limit);
            const layers=levels.map(level=>{
                work.charge(ranked.length);
                const masses=new Map<string,number>();
                for (const {id,score} of ranked) {
                    const group=key(level,index.get(id)!+(reverse ? 0 : offset));
                    masses.set(group,(masses.get(group) ?? 0)+score);
                }
                const sorted=Array.from(masses,([id,share])=>({id,share})).sort((a,b)=>b.share-a.share || byId(a.id,b.id));
                return {round:level.round,units:sorted.slice(0,limit),
                    omitted:sorted.slice(limit).reduce((s,x)=>s+x.share,0)};
            });
            return {reverse,usePrior,top,layers,tiedOutside:ranked.length>limit && ranked[limit-1].score-ranked[limit].score<=1e-12};
        }
        const outgoingView=direction(false),incomingView=direction(true);
        const side=outgoingView ?? incomingView;
        const forecast=side && !(outgoingView && incomingView) && candidates.length ?
            forecastFor(!!incomingView,side.rows[0].known.length===1) : null;
        return {outgoing:outgoingView,incoming:incomingView,forecast,visits:work.used()};
    };
}
