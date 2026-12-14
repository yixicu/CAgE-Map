import { context, type Condition } from "./conditions.js";
import { checkId } from "./inference.js";
import { byId, navigation, SearchBudgetExceeded, type Arc, type Hop, type Move, type Policy } from "./navigation.js";
import type { Assertion } from "./relations.js";
import { organization, type Organization } from "./organization.js";
import type { Lens } from "./coarsening.js";
import { roleUnits, scaleSearch, type Resolution, type Unit } from "./scales.js";

type Facets = Readonly<Record<string,readonly string[]>>;
type Node = { id:string; facets:Facets };
type Hint = Pick<Assertion, "id"|"subject"|"predicate"|"object"|"conditions">;
export type Draft = Node & { links: readonly Hint[] };
export type PlacementOptions = Resolution & { units?: readonly Unit[]; depth?:number; lens?:Lens|false };
type Trail = { step: Hop; prior?: Trail };
type Seed = { id:string; links:Hint[]; reverse:boolean };
type Observation = { seed:Seed; depth:number; mass:number; aligned:number; route:Trail;
    peer?: { via:string; predicate:string } };
type Row = { id:string; score:number; support:Observation[]; label?:string };

function path(t: Trail) {
    const result: Hop[] = [];
    for (let p: Trail|undefined=t; p; p=p.prior) result.push(p.step);
    return result.reverse();
}

/** Isolate the new node. None of its proposed relationships enter the reference network. */
export function placementIndex(graph: { nodes: readonly Node[]; assertions: readonly Assertion[] },
                               given: readonly Condition[], policy: Policy, facet = "tags") {
    const net = navigation(graph,given,policy);
    const evaluate = context(given);
    const labels = new Map<string,Set<string>>();
    for (const node of graph.nodes) {
        for (const value of node.facets[facet] ?? []) {
            const ids = labels.get(value) ?? new Set<string>();
            ids.add(node.id);
            labels.set(value,ids);
        }
    }

    let frozen:Organization|undefined;
    function place(draft: Draft, options: PlacementOptions) {
        const { limit, maxVisits=2_000_000, depth=Infinity } = options;
        if (net.contains(draft.id) || !draft.id.trim() || !Number.isSafeInteger(limit) || limit<1 ||
            !Number.isSafeInteger(maxVisits) || maxVisits<1 || !(depth>=0) ||
            (options.depth!==undefined && !Number.isSafeInteger(depth)) ||
            !(options.tolerance>=0 && options.tolerance<1)) throw new Error("Invalid placement");
        const seen = new Set<string>(), seeds = new Map<string,Seed>();
        const directions = new Map<string,number>();
        const blocked: {id:string; reason:string}[] = [];
        for (const link of draft.links) {
            checkId(seen,link.id);
            const reverse = link.object===draft.id;
            if (reverse===(link.subject===draft.id)) throw new Error("Expected exactly one new endpoint");
            const id = reverse ? link.subject : link.object;
            if (!net.contains(id)) throw new Error("Outside placement snapshot");
            const reason = net.allows(link.predicate) ? evaluate(link.conditions) : "outside-view";
            if (reason!=="met") { blocked.push({id:link.id,reason}); continue; }
            const key = JSON.stringify([id,reverse]);
            const seed = seeds.get(key) ?? {id,reverse,links:[] as Hint[]};
            if (!seed.links.length) directions.set(id,(directions.get(id) ?? 0)+1);
            seed.links.push(link);
            seeds.set(key,seed);
        }
        // Only the most selective observed facet values can break a structural tie.
        const areas = [...new Set(draft.facets[facet] ?? [])].map(value=>({value,size:labels.get(value)?.size ?? 0}))
            .filter(a=>a.size>0).sort((a,b)=>a.size-b.size || byId(a.value,b.value));
        const specific = areas.filter(a=>a.size===areas[0]?.size);
        let visits=0;
        function visit() {
            if (++visits>maxVisits) throw new Error("Placement work budget exceeded");
        }
        const events = new Map<number,Observation[]>();
        function emit(o: Observation) {
            if (directions.has(o.route.step.to) || o.depth>depth) return;
            const list = events.get(o.depth) ?? [];
            list.push(o);
            events.set(o.depth,list);
        }

        for (const seed of seeds.values()) {
            // One contribution per distinct anchor and destination. All shortest paths
            // contribute, but only one strongest shortest witness is retained.
            type Flow = { mass:number; aligned:number; best:number; route?:Trail };
            let wave = new Map<string,Flow>([[seed.id,{mass:1,aligned:0,best:1}]]);
            const reached = new Set([seed.id]), expanded = new Set([seed.id]);
            for (let d=1; wave.size && d<=depth; d++) {
                const hits = new Map<string,Flow>(), next = new Map<string,Flow>();
                for (const [id,prior] of wave) for (const arc of net.exits(id)) {
                    visit();
                    const add = (map:Map<string,Flow>, move:typeof arc.moves[number]) => {
                        const chance = move.strength/arc.divisor, mass = prior.mass*chance;
                        if (!mass) return;
                        const flow:Flow = map.get(arc.to) ?? {mass:0,aligned:0,best:0};
                        flow.mass += mass;
                        if (move.reverse===seed.reverse) flow.aligned += mass;
                        const prefer = map===hits && flow.route && move.reverse!==flow.route.step.reverse;
                        if (!flow.route || (prefer ? move.reverse===seed.reverse : prior.best*chance > flow.best)) {
                            flow.best = prior.best*chance;
                            flow.route = {prior:prior.route,step:{from:id,to:arc.to,chance,...move}};
                        }
                        map.set(arc.to,flow);
                    };
                    if (!reached.has(arc.to)) add(hits,arc.moves[0]);
                    if (arc.onward && !expanded.has(arc.to)) add(next,arc.onward);
                }
                for (const [id,flow] of hits) {
                    reached.add(id);
                    emit({seed,depth:d,mass:flow.mass,aligned:flow.aligned,route:flow.route!});
                }
                for (const id of next.keys()) expanded.add(id);
                wave = next;
            }

            // Another author used this anchor in the same role. Their other references
            // are candidates for review, not a new direct assertion or a proof.
            if (depth<2) continue;
            const peers: {arc:Arc; move:Move}[] = [];
            for (const arc of net.exits(seed.id)) {
                visit();
                const move = arc.moves.find(m=>!m.terminal && m.reverse!==seed.reverse &&
                    seed.links.some(link=>link.predicate===m.fact.predicate));
                if (move) peers.push({arc,move});
            }
            for (const {arc,move} of peers) {
                const others: {other:Arc; exit:Move}[] = [];
                for (const other of net.exits(arc.to)) {
                    visit();
                    const exit = other.moves.find(m=>m.reverse===seed.reverse && !m.terminal);
                    if (exit && other.to!==seed.id) others.push({other,exit});
                }
                for (const {other,exit} of others) {
                    const prior = {step:{from:seed.id,to:arc.to,...move,chance:move.strength/peers.length}};
                    const route = {prior,step:{from:arc.to,to:other.to,...exit,chance:exit.strength/others.length}};
                    emit({ seed, depth:2, mass:0, aligned:move.strength*exit.strength/peers.length/others.length,
                        route, peer:{via:arc.to,predicate:exit.fact.predicate} });
                }
            }
        }
        const rows = new Map<string,Row>();
        let ranked:Row[] = [];
        function page(explain:boolean) {
            const top = ranked.slice(0,limit).map(row=>{
                const support = explain ? row.support.map(o=>({anchor:o.seed.id,links:o.seed.links,depth:o.depth,
                    kind:o.peer?"co-reference":o.aligned?"along-direction":"shared-context",
                    mass:o.mass,aligned:o.aligned,peer:o.peer,path:path(o.route),
                    suggestion:o.peer && { subject:o.seed.reverse ? row.id : draft.id, predicate:o.peer.predicate,
                        object:o.seed.reverse ? draft.id : row.id }
                })) : [];
                return {id:row.id,score:row.score,label:row.label,support,
                    anchors:new Set(row.support.map(o=>o.seed.id)).size};
            });
            return { top, count:rows.size, tiedOutside:ranked.length>limit &&
                ranked[limit-1].score-ranked[limit].score<=1e-12 };
        }
        const layers: (ReturnType<typeof page> & {depth:number})[] = [];
        for (const [d,layer] of [...events].sort(([a],[b])=>a-b)) {
            for (const o of layer) {
                const id = o.route.step.to;
                const row:Row = rows.get(id) ?? {id,score:0,support:[],
                    label:specific.find(tag=>labels.get(tag.value)?.has(id))?.value};
                row.support.push(o);
                row.score += (o.mass+o.aligned)*(row.label || !specific.length ? 1 : 0.5)
                    /(3*directions.size*directions.get(o.seed.id)!);
                rows.set(id,row);
            }
            const prev = layers[layers.length-1];
            // Scores only increase. A previously excluded row cannot enter the
            // first K+1 unless this layer has supplied it with new evidence.
            const changed = new Set(ranked);
            for (const o of layer) changed.add(rows.get(o.route.step.to)!);
            ranked = [...changed].sort((a,b)=>b.score-a.score ||
                a.support[0].depth-b.support[0].depth || byId(a.id,b.id)).slice(0,limit+1);
            const current = page(false);
            if (prev && prev.tiedOutside===current.tiedOutside &&
                current.top.every((r,i)=>prev.top[i]?.id===r.id && prev.top[i].score===r.score)) continue;
            layers.push({depth:d,...current});
        }
        const anchors = [...seeds.values()];
        const candidates = page(true);
        const sources = [...directions.keys()].sort(byId);
        let units:ReturnType<typeof scaleSearch>|undefined;
        let unitsTruncated = false, unitsUnresolved = false;
        try {
            const automatic = options.units===undefined && sources.length ?
                roleUnits(net,sources,candidates.top.map(n=>n.id),limit,maxVisits-visits) : undefined;
            unitsTruncated = automatic?.truncated ?? false;
            visits += automatic?.visits ?? 0;
            const targets = options.units ?? automatic?.units;
            if (targets?.length && sources.length) {
                units = scaleSearch(net,sources,targets,{...options,maxVisits:maxVisits-visits});
            }
        } catch (error) {
            if (!(error instanceof SearchBudgetExceeded) || options.units!==undefined) throw error;
            unitsUnresolved = true;
            visits = maxVisits;
        }
        const {lens="whole"}=options;
        const navigationVisits=visits+(units?.visits ?? 0);
        function position() {
            if (!lens || !anchors.length) return null;
            const remaining=maxVisits-navigationVisits;
            const exhausted={status:"budget" as const,lens};
            if (remaining<=0) return exhausted;
            try {
                if (frozen?.lens!==lens) {
                    if (net.contactCount>remaining) return exhausted;
                    frozen=organization(net.contacts(),{lens,maxVisits:remaining});
                }
                if (frozen.visits+rows.size>=remaining) return exhausted;
                const prospects=Array.from(rows.values(),row=>({id:row.id,score:row.score,
                    aligned:row.support.some(o=>o.aligned>0)}));
                const result=frozen.project(anchors,prospects,limit,remaining-frozen.visits);
                return {...result,status:"preview" as const,lens,visits:frozen.visits+result.visits};
            } catch (error) {
                if (error instanceof SearchBudgetExceeded) return exhausted;
                throw error;
            }
        }
        const projection=position();
        const totalVisits=projection?.status==="budget" ? maxVisits : navigationVisits+(projection?.visits ?? 0);
        return { id:draft.id, version:net.version, anchors, blocked, areas, layers, units,position:projection,totalVisits,
            unitsTruncated, unitsUnresolved,
            status: !anchors.length ? (areas.length?"labels-only":"unplaced") :
                directions.size===1 ? "one-anchor" : "multiple-anchors",
            candidates, visits:navigationVisits };
    }
    return { place, network:net };
}
