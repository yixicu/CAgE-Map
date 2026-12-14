import { createHash } from "node:crypto";
import { becca, getSql } from "@triliumnext/core";
import { context, type Condition } from "@triliumnext/core/src/services/knowledge/conditions.js";
import { navigation, union, type Member, type Policy } from "@triliumnext/core/src/services/knowledge/navigation.js";
import { navigateOutline, organization, type StructureOptions } from "@triliumnext/core/src/services/knowledge/organization.js";
import { exploreMacro, type Experiment } from "@triliumnext/core/src/services/knowledge/emergence.js";
import { balanceScales, conditionScales, type Balance } from "@triliumnext/core/src/services/knowledge/physical.js";
import { placementIndex, type Draft, type PlacementOptions } from "@triliumnext/core/src/services/knowledge/placement.js";
import { scaleSearch, type Resolution, type Unit } from "@triliumnext/core/src/services/knowledge/scales.js";
import { currentNodes, navigationSnapshot, readKnowledgeNavigation, structureSnapshot } from "./knowledge_queries.js";
import type { Principal } from "./knowledge_store.js";

type Scope = ReadonlySet<string>;
export interface View { given:readonly Condition[]; policy:Policy; facet?:string }

/** A preview never includes another author's pending clues or other pending endpoints. */
export function locateKnowledge(visible:Scope, principal:Principal, id:string, view:View, options:PlacementOptions) {
    const db = getSql();
    const { graph, draft } = db.transactional(() => {
        const row = db.getRowOrNull<{noteId:string; actor:string; status:string}>(`
            SELECT n.noteId,b.actor,n.status FROM (${currentNodes}) n JOIN kg_batches b ON b.batch=n.batch
            WHERE n.id=? AND n.status IN ('verified','pending')`,[id]);
        const review = principal.origin==="human" && principal.canReview;
        if (!row || !visible.has(row.noteId) || !becca.getNote(row.noteId) ||
            (row.status==="pending" && !review && row.actor!==principal.actor)) throw new Error("Unavailable placement");
        const snapshot = navigationSnapshot(visible,view.policy.moves.map(m=>m.predicate));
        const facet = view.facet ?? "tags";
        const values = new Map<string,string[]>(snapshot.nodes.map(n=>[n.id,[]]));
        values.set(id,[]);
        for (const f of db.getRows<{node:string; value:string}>(`
            SELECT node,value FROM kg_facets WHERE facet=? AND node IN (SELECT value FROM json_each(?))
            ORDER BY node,value`,[facet,JSON.stringify([...values.keys()])])) {
            values.get(f.node)!.push(f.value);
        }
        const facets = {[facet]:values.get(id)!};
        values.delete(id);
        const links:Draft["links"][number][] = [];
        type Hint = Omit<typeof links[number],"conditions"> & {conditions:string};
        for (const h of db.getRows<Hint>(`
            SELECT a.id,a.subject,a.object,a.predicate,a.conditions FROM kg_assertions a
            JOIN kg_batches b ON b.batch=a.batch WHERE (a.subject=? OR a.object=?) AND
            (a.status='verified' OR (a.status='pending' AND b.actor=?)) ORDER BY a.id`,
            [id,id,row.status==="pending" ? row.actor : principal.actor])) {
            if (values.has(h.subject===id ? h.object : h.subject)) links.push({...h,conditions:JSON.parse(h.conditions)});
        }
        const graph = {nodes:Array.from(values,([id,tags])=>({id,facets:{[facet]:tags}})),
            assertions:snapshot.assertions.filter(a=>a.subject!==id && a.object!==id)};
        return {graph,draft:{id,facets,links}};
    });
    return placementIndex(graph,view.given,view.policy,view.facet).place(draft,options);
}

export type OrganizationRecipe = StructureOptions & {
    kind:"organization"; given:readonly Condition[]; predicates?:readonly string[];
    anchor?: {source:string; target?:string};
};
export type ScaleRecipe =
    | OrganizationRecipe
    | { kind:"navigation"; sources:readonly Member[]; units:readonly Unit[]; policy:Policy;
        given:readonly Condition[]; options:Resolution };

// Legacy parameter analyses retain their old fingerprints. They cannot be
// submitted or approved as new organizational or navigational scales.
type ParameterRecipe =
    | { kind:"boundary"; predicates:readonly string[]; given:readonly Condition[] }
    | { kind:"balance"; versionId?:string; given:readonly Condition[]; tolerance?:number };

export function searchKnowledgeByScale(visible:Scope, recipe:Extract<ScaleRecipe,{kind:"navigation"}>) {
    const net = readKnowledgeNavigation(visible,recipe.given,recipe.policy);
    return scaleSearch(net,recipe.sources,recipe.units,recipe.options);
}

function hash(data:unknown) {
    return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

function bind<T>(recipe:ScaleRecipe|ParameterRecipe, evidence:unknown, proposals:T[]) {
    const algorithm = recipe.kind==="organization" ? "contact-organization/1" : "knowledge-scales/1";
    const key = hash([algorithm,recipe,evidence]);
    return proposals.map(proposal=>({fingerprint:hash([key,proposal]),proposal}));
}

export function inspectKnowledgeParameters(visible:Scope, recipe:ParameterRecipe) {
    const evaluate = context(recipe.given);
    if (recipe.kind==="balance") {
        const rows = getSql().getRows<{versionId:string; model:string; noteId:string; revisionId:string; anchor:string}>(`
            SELECT b.versionId,b.model,n.revisionId,n.noteId,s.anchor FROM kg_balances b
            JOIN kg_statements s ON s.versionId=b.versionId JOIN (${currentNodes}) n ON n.id=s.node
            WHERE n.status='verified' AND n.noteId IN (SELECT value FROM json_each(?))
            ${recipe.versionId===undefined ? "" : "AND b.versionId=?"} ORDER BY b.versionId`,
            [JSON.stringify([...visible]),...(recipe.versionId===undefined ? [] : [recipe.versionId])]);
        return rows.flatMap(row=>{
            if (!visible.has(row.noteId) || !becca.getNote(row.noteId)) return [];
            const model:Balance = JSON.parse(row.model);
            if (evaluate(model.conditions)!=="met" || recipe.given.some(c=>c.scope===model.axis.scope &&
                c.name===model.axis.name)) return [];
            const scales = balanceScales(model,model.orthogonal ? recipe.tolerance : undefined);
            return bind(recipe,row,scales.map(scale=>({kind:"physical" as const,
                scale,model,anchor:row.anchor,versionId:row.versionId,revisionId:row.revisionId})));
        });
    }
    if (recipe.kind!=="boundary") throw new Error("Invalid parameter recipe");
    const graph = navigationSnapshot(visible,recipe.predicates);
    const links = new Map(graph.assertions.map(a=>[a.id,a]));
    const versions = new Map(graph.nodes.map(n=>[n.id,n.revisionId]));
    return conditionScales(graph.assertions,recipe.given).flatMap(cut=>bind(recipe,
        cut.changes.map(a=>[links.get(a.id),versions.get(a.subject),versions.get(a.object)]),
        [{kind:"boundary" as const,...cut}]));
}

export function readKnowledgeOrganization(visible:Scope, recipe:OrganizationRecipe) {
    return organization(structureSnapshot(visible,recipe.given,recipe.predicates).links,recipe);
}

/** A training-only overview. Never reuse its group IDs as adopted scale IDs. */
export function exploreKnowledgeMacro(visible:Scope, recipe:Experiment & {
    given:readonly Condition[]; predicates?:readonly string[];
}) {
    return exploreMacro(structureSnapshot(visible,recipe.given,recipe.predicates).links,recipe);
}

// One calculation cache. It contains no note IDs, graph, user text or permissions.
// Every call still re-reads the visible graph and regenerates the displayed groups.
let calibration: {key:string; result:ReturnType<ReturnType<typeof organization>["audit"]>;
    measures:ReturnType<typeof organization>["measures"]}|undefined;

/** Recompute from the reader's authorized snapshot, including at approval and use. */
export function discoverKnowledgeScales(visible:Scope, recipe:ScaleRecipe) {
    if (recipe.kind==="organization") {
        const graph = structureSnapshot(visible,recipe.given,recipe.predicates);
        const {anchor} = recipe;
        if (anchor && (!graph.nodes.some(n=>n.id===anchor.source) ||
            (anchor.target!==undefined && !graph.nodes.some(n=>n.id===anchor.target)))) return [];
        const model = organization(graph.links,recipe);
        const key = hash(["contact-organization/1",recipe.lens,recipe.maxVisits,graph]);
        if (calibration?.key!==key) calibration = {key,result:model.audit(),measures:model.measures};
        const {measures}=calibration;
        const {controls,choices} = calibration.result;
        if (anchor) {
            const patterns = model.candidates(anchor.source,anchor.target,choices);
            return bind(recipe,graph,patterns.map(link=>({kind:"macro-link" as const,link,controlMaximum:controls!.maximum,
                source:{...measures[link.flow.sourceRound-1]},destination:{...measures[link.flow.destinationRound-1]}})));
        }
        return bind(recipe,graph,choices.map(round=>({kind:"organization" as const,
            outline:{...model.preview(round),measure:{...measures[round-1]}},controlMaximum:controls!.maximum,controls:controls!.peaks.length})));
    }
    if (recipe.kind!=="navigation") throw new Error("Invalid scale recipe");
    const graph = navigationSnapshot(visible,recipe.policy.moves.map(m=>m.predicate));
    const net = navigation(graph,recipe.given,recipe.policy);
    const endpoints = new Set<string>();
    const origins = union(recipe.sources,recipe.options.background ?? []);
    for (const m of union(origins,...recipe.units.map(unit=>unit.members))) {
        if (!net.contains(m.id)) return [];
        endpoints.add(m.id);
    }
    const result = scaleSearch(net,recipe.sources,recipe.units,recipe.options);
    // A reachable side branch changes the normalization even when it misses every goal.
    const reachable = new Set(origins.map(s=>s.id));
    const used = new Set<string>();
    for (const id of reachable) for (const arc of net.exits(id)) {
        endpoints.add(arc.to);
        if (arc.onward) reachable.add(arc.to);
        for (const move of arc.moves) for (const link of move.fact.supports) used.add(link.id);
    }
    return bind(recipe,[graph.nodes.filter(n=>endpoints.has(n.id)),graph.assertions.filter(a=>used.has(a.id))],
        result.proposals.map(scale=>({kind:"navigation" as const,...scale})));
}

export function requireScale(visible:Scope | undefined, recipe:ScaleRecipe, fingerprint:string) {
    const match = visible && discoverKnowledgeScales(visible,recipe).find(item=>item.fingerprint===fingerprint);
    if (!match || (match.proposal.kind==="navigation" && !match.proposal.exact)) {
        throw new Error("Unavailable or unresolved scale");
    }
    return match.proposal;
}

/** Reopen an exact, still reproducible pending proposal before deciding. */
export function readScaleProposal(visible:Scope, principal:Principal, id:string) {
    if (principal.origin!=="human" || !principal.canReview) throw new Error("Review denied");
    const db = getSql();
    return db.transactional(()=>{
        const row = db.getRowOrNull<{actor:string; recipe:string; fingerprint:string; version:number; reason:string}>(`
            SELECT b.actor,s.recipe,s.fingerprint,s.version,s.reason FROM kg_scales s JOIN kg_batches b ON b.batch=s.batch
            WHERE s.id=? AND s.status='pending'`,[id]);
        if (!row) return null;
        const recipe:ScaleRecipe = JSON.parse(row.recipe);
        const proposal = requireScale(visible,recipe,row.fingerprint);
        return {...row,id,recipe,proposal};
    });
}

export function readAdoptedScale(visible:Scope, id:string, observation:readonly Condition[] = []) {
    const db = getSql();
    return db.transactional(()=>{
        const row = db.getRowOrNull<{recipe:string; reason:string; fingerprint:string}>(`
            SELECT recipe,reason,fingerprint FROM kg_scales WHERE status='verified' AND id=?`,[id]);
        if (!row) return null;
        const recipe:ScaleRecipe|ParameterRecipe = JSON.parse(row.recipe);
        const choices = recipe.kind==="balance" || recipe.kind==="boundary"
            ? inspectKnowledgeParameters(visible,recipe) : discoverKnowledgeScales(visible,recipe);
        const current = choices.find(s=>s.fingerprint===row.fingerprint);
        if (!current) return null;
        const entry = {id,recipe,reason:row.reason,...current};
        const p = current.proposal;
        if (p.kind==="macro-link") return {...entry,kind:p.kind,link:p.link};
        if (p.kind==="organization") return {...entry,kind:p.kind,outline:p.outline};
        if (p.kind==="navigation") return {...entry,kind:p.kind,depth:p.depth,rows:p.rows};
        const evaluate = context(observation);
        if (p.kind==="physical") return {...entry,kind:p.kind,applicable:evaluate([...recipe.given,p.scale.range])};
        const {axis,value} = p;
        const sides = {
            below:evaluate([...recipe.given,{...axis,max:value,openMax:true}]),
            at:evaluate([...recipe.given,{...axis,min:value,max:value}]),
            above:evaluate([...recipe.given,{...axis,min:value,openMin:true}])
        };
        return {...entry,kind:p.kind,sides};
    });
}

export function searchOrganizedKnowledge(visible:Scope,id:string,sources:readonly Member[],options:Resolution) {
    const entry = readAdoptedScale(visible,id);
    return entry?.kind==="organization" ? navigateOutline(entry.outline,sources,options) : null;
}
