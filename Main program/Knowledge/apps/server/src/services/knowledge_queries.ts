import { becca, getSql } from "@triliumnext/core";
import { context, type Condition } from "@triliumnext/core/src/services/knowledge/conditions.js";
import type { Support } from "@triliumnext/core/src/services/knowledge/inference.js";
import type { Feature, Profile } from "@triliumnext/core/src/services/knowledge/profiles.js";
import { navigation, type Policy } from "@triliumnext/core/src/services/knowledge/navigation.js";
import type { Assertion } from "@triliumnext/core/src/services/knowledge/relations.js";

// A pruned revision or a missing blob invalidates the observation. Do not read the body.
export const storedNodes = `SELECT k.*, n.title FROM kg_nodes k
    JOIN notes n ON n.noteId=k.noteId AND n.blobId=k.blobId
    JOIN blobs content ON content.blobId=n.blobId AND typeof(content.content)<>'null'
    JOIN revisions r ON r.revisionId=k.revisionId AND r.noteId=n.noteId AND r.blobId=n.blobId
    WHERE n.isDeleted=0 AND n.isProtected=0 AND r.isProtected=0 AND n.type=r.type AND n.mime=r.mime`;
export const currentNodes = storedNodes + " AND k.status NOT IN ('trashed','deleted')";

interface Summary {
    id: string; noteId: string; title: string; revisionId: string; origin: string; version: number;
}

const fields = "n.id,n.noteId,n.title,n.revisionId,n.version,b.origin";

function hydrate(rows: Summary[]) {
    const nodes = new Map(rows.map(row => [row.id, { ...row, facets: Object.create(null) as Record<string, string[]> }]));
    if (nodes.size) {
        const facets = getSql().getRows<{ node: string; facet: string; value: string }>(`
            SELECT f.node,f.facet,f.value FROM json_each(?) selected CROSS JOIN kg_facets f
            WHERE f.node=selected.value ORDER BY f.node,f.facet,f.value`, [JSON.stringify([...nodes.keys()])]);
        for (const { node, facet, value } of facets) (nodes.get(node)!.facets[facet] ??= []).push(value);
    }
    return nodes;
}

interface Search {
    filters: readonly Feature[];
    after?: string;
    limit: number;
}

/** Keyset pagination. Keep scanning past invisible rows until a visible lookahead exists. */
export function searchKnowledge(visible: ReadonlySet<string>, { filters, after = "", limit }: Search) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500 || typeof after !== "string") throw new Error("Invalid page");
    if (filters.length > 32 || filters.some(f => !f.facet.trim() || !f.value.trim())) throw new Error("Invalid filters");
    const [first, ...rest] = filters;
    const source = first ? "kg_facets seed CROSS JOIN" : "";
    const key = first ? "seed.node" : "n.id";
    const query = `SELECT ${fields} FROM ${source} (${currentNodes}) n JOIN kg_batches b ON b.batch=n.batch
        WHERE n.status='verified' ${first ? "AND seed.facet=? AND seed.value=? AND seed.node=n.id" : ""}
        ${rest.map(() => "AND EXISTS(SELECT 1 FROM kg_facets f WHERE f.node=n.id AND f.facet=? AND f.value=?)").join(" ")}
        AND ${key}>? ORDER BY ${key} LIMIT ?`;
    const bindings = filters.flatMap(f => [f.facet, f.value]);
    const db = getSql();
    return db.transactional(() => {
        const rows: Summary[] = [];
        const chunk = Math.max(limit+1, 32);
        while (visible.size && rows.length <= limit) {
            const batch = db.getRows<Summary>(query, [...bindings, after, chunk]);
            for (const row of batch) {
                if (visible.has(row.noteId) && becca.getNote(row.noteId)) rows.push(row);
                if (rows.length > limit) break;
            }
            if (batch.length < chunk) break;
            after = batch[batch.length-1].id;
        }
        const next = rows.length > limit ? rows[limit-1].id : null;
        return { nodes: [...hydrate(rows.slice(0,limit)).values()], next };
    });
}

type Link = Assertion & { origin: string; weight: number; confidence: number; version: number };

function readLinks(nodes: ReadonlyMap<string,{ revisionId: string }>, center?: string, predicates?: readonly string[]) {
    const assertions: Link[] = [];
    if (!nodes.size) return assertions;
    const local = center !== undefined;
    const sql = `SELECT a.id,a.subject,a.predicate,a.object,a.basis,a.conditions,a.weight,a.confidence,a.version,b.origin
        FROM kg_assertions a JOIN kg_batches b ON b.batch=a.batch
        WHERE a.status='verified' AND ${local ? "(a.subject=? OR a.object=?)" :
            "a.subject IN (SELECT value FROM json_each(?))"}
        ${predicates ? "AND a.predicate IN (SELECT value FROM json_each(?))" : ""} ORDER BY a.id`;
    const params = local ? [center,center] : [JSON.stringify([...nodes.keys()])];
    if (predicates) params.push(JSON.stringify(predicates));
    for (const row of getSql().getRows<Omit<Link,"conditions"|"review"|"evidence"> & { conditions: string }>(sql,params)) {
        const subject = nodes.get(row.subject);
        if (!subject || !nodes.has(row.object)) continue;
        const conditions: Condition[] = JSON.parse(row.conditions);
        assertions.push({ ...row, conditions, review: "verified", evidence: "current", evidenceId: subject.revisionId });
    }
    return assertions;
}

function currentProjection(visible:ReadonlySet<string>) {
    return getSql().getRows<{ id: string; noteId: string; revisionId: string }>(`
            SELECT id,noteId,revisionId FROM (${currentNodes}) WHERE status='verified'
            AND noteId IN (SELECT value FROM json_each(?)) ORDER BY id`, [JSON.stringify([...visible])])
            .filter(row => visible.has(row.noteId) && becca.getNote(row.noteId));
}

/** Never load evidence prose, tags, statement templates or proof programs. */
export function structureSnapshot(visible:ReadonlySet<string>, given:readonly Condition[], predicates?:readonly string[]) {
    const db = getSql();
    const evaluate = context(given);
    return db.transactional(()=>{
        const nodes = currentProjection(visible);
        const allowed = new Set(nodes.map(n=>n.id));
        const rows = db.getRows<{id:string; subject:string; predicate:string; object:string; version:number; conditions:string}>(`
            SELECT id,subject,predicate,object,version,conditions FROM kg_assertions
            WHERE status='verified' AND subject<>object AND subject IN (SELECT value FROM json_each(?))
            ${predicates ? "AND predicate IN (SELECT value FROM json_each(?))" : ""} ORDER BY id`,
            [JSON.stringify([...allowed]),...(predicates ? [JSON.stringify(predicates)] : [])]);
        const links = rows.filter(a=>allowed.has(a.object) && evaluate(JSON.parse(a.conditions))==="met");
        const active = new Set(links.flatMap(a=>[a.subject,a.object]));
        return {nodes:nodes.filter(n=>active.has(n.id)),links};
    });
}

/** One consistent snapshot without bodies, facets, or predicates outside this policy. */
export function navigationSnapshot(visible: ReadonlySet<string>, predicates: readonly string[]) {
    return getSql().transactional(() => {
        const nodes = currentProjection(visible);
        const byId = new Map(nodes.map(row => [row.id,row]));
        return { nodes, assertions: readLinks(byId,undefined,predicates) };
    });
}

export function readKnowledgeNavigation(visible: ReadonlySet<string>, given: readonly Condition[], policy: Policy) {
    return navigation(navigationSnapshot(visible,policy.moves.map(m=>m.predicate)),given,policy);
}

// Keep both map projections on the same current revision, batch and review policy.
const verifiedMapNodes = `FROM (${currentNodes}) n JOIN kg_batches b ON n.batch=b.batch
        WHERE n.status='verified' AND`;
const visibleNotes = "n.noteId IN (SELECT value FROM json_each(?))";
const verifiedMapLinks = `FROM kg_assertions a JOIN kg_batches b ON b.batch=a.batch
                WHERE a.status='verified' AND a.subject IN (SELECT value FROM json_each(?)) ORDER BY a.id`;

function visibleNote(visible: ReadonlySet<string>, noteId: string) {
    return visible.has(noteId) && becca.getNote(noteId);
}

function graphNodes(visible: ReadonlySet<string>, center?: string) {
    const db = getSql();
    const local = center !== undefined;
    const rows = db.getRows<Summary>(`
        SELECT ${fields} ${verifiedMapNodes} ${local ? `n.id IN (SELECT ?
            UNION SELECT object FROM kg_assertions WHERE subject=? AND status='verified'
            UNION SELECT subject FROM kg_assertions WHERE object=? AND status='verified')`
            : visibleNotes} ORDER BY n.id`,
        local ? [center,center,center] : [JSON.stringify([...visible])])
        .filter(row => visibleNote(visible, row.noteId));
    return hydrate(local && !rows.some(row=>row.id===center) ? [] : rows);
}

/** A center restricts the result to its incoming and outgoing assertions. Conditions are evaluated by projectRelations. */
export function readKnowledgeGraph(visible: ReadonlySet<string>, center?: string) {
    return getSql().transactional(() => {
        const nodes = graphNodes(visible,center);
        return { nodes: [...nodes.values()], assertions: readLinks(nodes,center) };
    });
}

/** Drawing and structural analysis need weights and conditions, never the prose of each proof. */
export function readKnowledgeMap(visible: ReadonlySet<string>) {
    type Edge = Pick<Link,"id"|"subject"|"predicate"|"object"|"weight"|"confidence"|"origin">;
    return getSql().transactional(() => {
        const nodes = graphNodes(visible);
        const assertions: (Edge & {conditions: Condition[]})[] = [];
        if (nodes.size) {
            const rows = getSql().getRows<Edge & {conditions: string}>(`
                SELECT a.id,a.subject,a.predicate,a.object,a.weight,a.confidence,b.origin,a.conditions
                ${verifiedMapLinks}`,
                [JSON.stringify([...nodes.keys()])]);
            for (const row of rows) if (nodes.has(row.object)) {
                assertions.push({...row,conditions:JSON.parse(row.conditions)});
            }
        }
        return { nodes: [...nodes.values()], assertions };
    });
}

/** Same authorized graph as readKnowledgeMap, with only the columns consumed by knowledgeFlow. */
export function readKnowledgeFlowSnapshot(visible: ReadonlySet<string>) {
    type FlowNode = { id: string; facets: { field?: string[] } };
    type FlowEdge = Pick<Link, "id" | "subject" | "predicate" | "object" | "weight" | "confidence" | "conditions">;
    type EdgeRow = [id: string, subject: string, predicate: string, object: string,
        weight: number, confidence: number, conditions: string];

    const db = getSql();
    return db.transactional(() => {
        const rows = db.getRawRows<[string, string]>(`
            SELECT n.id,n.noteId ${verifiedMapNodes} ${visibleNotes} ORDER BY n.id`, [JSON.stringify([...visible])]);
        const nodes = new Map<string, FlowNode>();
        const assertions: FlowEdge[] = [];
        for (const [id, noteId] of rows) {
            if (visibleNote(visible, noteId)) nodes.set(id, { id, facets: {} });
        }
        if (!nodes.size) return { nodes: [], assertions };

        // Retain isolated nodes, missing fields and all primary values. The
        // caller handles legacy Unfiled and rejects ambiguous assignments.
        const ids = JSON.stringify([...nodes.keys()]);
        const primary = db.getRawRows<[string, string]>(`
            SELECT f.node,f.value FROM json_each(?) selected CROSS JOIN kg_facets f
            WHERE f.node=selected.value AND f.facet='field' ORDER BY f.node,f.value`, [ids]);
        for (const [id, value] of primary) (nodes.get(id)!.facets.field ??= []).push(value);

        const links = db.getRawRows<EdgeRow>(`
            SELECT a.id,a.subject,a.predicate,a.object,a.weight,a.confidence,a.conditions
            ${verifiedMapLinks}`, [ids]);
        for (const [id, subject, predicate, object, weight, confidence, terms] of links) {
            if (!nodes.has(object)) continue;
            const conditions: Condition[] = terms === "[]" ? [] : JSON.parse(terms);
            assertions.push({ id, subject, predicate, object, weight, confidence, conditions });
        }
        return { nodes: [...nodes.values()], assertions };
    });
}

interface Statement extends Profile {
    id: string; anchor: string; revisionId: string; noteId: string;
}

interface StoredSupport {
    id: string; kind: string; conclusion: string; ruleVersion: string | null; basis: string;
    origin: string; conditions: string; arity: number; arguments: string;
}

// UNION visits each version once, even in a cycle. Follow every alternative, but
// do not expose a sibling premise through a step with an inaccessible input.
const dependencies = `, needed(versionId) AS (
    SELECT versionId FROM allowed WHERE versionId IN (SELECT value FROM json_each(?))
    UNION
    SELECT i.versionId FROM needed d
    JOIN kg_supports s ON s.conclusion=d.versionId AND s.status='verified' AND s.kind='step'
    JOIN kg_inputs i ON i.support=s.id
    WHERE s.arity=(SELECT count(*) FROM kg_inputs x WHERE x.support=s.id)
      AND NOT EXISTS (SELECT 1 FROM kg_inputs x WHERE x.support=s.id
          AND NOT EXISTS (SELECT 1 FROM allowed a WHERE a.versionId=x.versionId))
)`;

/** For a scoped proof include the target, assumptions and any declared conflict members as seeds. */
export function readKnowledgeLogic(visible: ReadonlySet<string>, seeds?: readonly string[]) {
    const db = getSql();
    return db.transactional(() => {
        const statements: Statement[] = [];
        const revisions = new Map<string,string>();
        const access = JSON.stringify([...visible].filter(id => becca.getNote(id)));
        const query = `WITH RECURSIVE allowed AS NOT MATERIALIZED (
                SELECT s.versionId,n.revisionId,n.noteId FROM (${currentNodes}) n JOIN kg_statements s ON s.node=n.id
                WHERE n.status='verified' AND n.noteId IN (SELECT value FROM json_each(?))
            ) ${seeds ? dependencies : ""}
            SELECT s.*,a.revisionId,a.noteId FROM allowed a JOIN kg_statements s ON s.versionId=a.versionId
            ${seeds ? "WHERE s.versionId IN (SELECT versionId FROM needed)" : ""} ORDER BY s.versionId`;
        for (const row of db.getRows<Omit<Statement,"facets"|"patterns"> & { facets: string; patterns: string }>(
            query, seeds ? [access, JSON.stringify(seeds)] : [access])) {
            statements.push({ ...row, facets: JSON.parse(row.facets), patterns: JSON.parse(row.patterns) });
            revisions.set(row.versionId,row.revisionId);
        }
        const supports: (Support & { basis: string; origin: string })[] = [];
        if (statements.length) {
            const rows = db.getRows<StoredSupport>(`
                SELECT s.id,s.kind,s.conclusion,s.ruleVersion,s.basis,s.conditions,s.arity,b.origin,
                    (SELECT json_group_array(i.versionId ORDER BY i.slot) FROM kg_inputs i WHERE i.support=s.id) AS arguments
                FROM kg_supports s JOIN kg_batches b ON b.batch=s.batch
                WHERE s.status='verified' AND s.conclusion IN (SELECT value FROM json_each(?)) ORDER BY s.id`,
                [JSON.stringify([...revisions.keys()])]);
            for (const row of rows) {
                const premises: string[] = JSON.parse(row.arguments);
                if (premises.length !== row.arity || !premises.every(p => revisions.has(p))) continue;
                const { id, conclusion, basis, origin } = row;
                const common = { id, conclusion, basis, origin, review: "verified", evidence: "current",
                    evidenceId: revisions.get(conclusion), conditions: JSON.parse(row.conditions) as Condition[] } as const;
                if (row.kind === "foundation" && !row.arity && row.ruleVersion === null) supports.push({ ...common, kind: "foundation" });
                if (row.kind === "step" && row.arity && row.ruleVersion) {
                    supports.push({ ...common, kind: "step", ruleVersion: row.ruleVersion, premises });
                }
            }
        }
        return { statements, supports };
    });
}
