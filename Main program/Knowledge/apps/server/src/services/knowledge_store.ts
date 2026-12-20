import { createHash } from "node:crypto";
import { becca, becca_loader as beccaLoader, getSql, note_service as notes } from "@triliumnext/core";
import { context, type Condition } from "@triliumnext/core/src/services/knowledge/conditions.js";
import { inputs, type Basis } from "@triliumnext/core/src/services/knowledge/inference.js";
import { balanceScales, type Balance } from "@triliumnext/core/src/services/knowledge/physical.js";
import type { PlacementOptions } from "@triliumnext/core/src/services/knowledge/placement.js";
import { profileIndex, type Profile } from "@triliumnext/core/src/services/knowledge/profiles.js";
import type { Assertion } from "@triliumnext/core/src/services/knowledge/relations.js";
import { currentNodes, storedNodes } from "./knowledge_queries.js";
import { locateKnowledge, requireScale, type ScaleRecipe, type View } from "./knowledge_discovery.js";
export { locateKnowledge, searchKnowledgeByScale, discoverKnowledgeScales, readScaleProposal, readAdoptedScale } from "./knowledge_discovery.js";
export { inspectKnowledgeParameters, readKnowledgeOrganization, searchOrganizedKnowledge, exploreKnowledgeMacro } from "./knowledge_discovery.js";
export { readKnowledgeGraph, readKnowledgeMap, readKnowledgeLogic, readKnowledgeNavigation, searchKnowledge } from "./knowledge_queries.js";

interface NodeInput {
    id: string;
    title: string;
    markdown: string;
    facets: Record<string, readonly string[]>;
    newTags?: readonly string[];
    statements?: readonly (Omit<Profile, "node"> & { id: string; anchor: string; balance?: Balance })[];
}

type LinkInput = Pick<Assertion, "id" | "subject" | "predicate" | "object" | "basis" | "conditions"> & {
    weight: number;
    confidence: number;
};

type RemovalType = "removeNode" | "removeLink";
interface ReviewItem {
    type: "node" | "assertion" | "edit" | RemovalType;
    impact?:string;
    id: string;
    batch: number;
    version: number;
}

type Command =
    | { action:"fields"; id:string; version:number; field:string; secondaryFields:string[] }
    | { action:"trash"|"restore"|"purge"; nodes:{id:string;version:number}[] }
    | { action:"term"; facet:"field"|"kind"|"tags"; previous:string; value:string }
    | { action: "add"; parentNoteId: string; nodes: readonly NodeInput[]; assertions: readonly LinkInput[];
        supports?: readonly (Basis & { basis: string })[]; publish?: boolean }
    | { action:"revise"; node:Omit<NodeInput,"statements">; version:number }
    | { action:"propose-removal"; type:RemovalType; id:string; version:number; reason:string }
    | { action:"decide-edit"; proposal:number; accept:boolean }
    | { action:"review-selected"; items: ReviewItem[]; accept:boolean }
    | { action:"review-tags"; items:{value:string;stamp:string}[]; accept:boolean }
    | { action:"propose-scale"; id:string; recipe:ScaleRecipe; fingerprint:string; reason:string }
    | { action: "review"; decisions: readonly {
        kind: "node" | "assertion" | "support" | "scale"; id: string; version: number; status: "verified" | "rejected" | "revoked"
    }[] };

/** Provided by a trusted caller, never deserialized from a command or a note. */
export interface Principal {
    actor: string;
    origin: "ai" | "human" | "imported";
    channel: string;
    canReview: boolean;
}

/** Explicit opt-in for local, isolated libraries only. No changes on ordinary Trilium startup. */
export function initializeKnowledgeStore() {
    const db = getSql();
    db.transactional(() => db.executeScript(`
        CREATE TABLE IF NOT EXISTS kg_nodes (
            id TEXT PRIMARY KEY, noteId TEXT UNIQUE NOT NULL, revisionId TEXT NOT NULL, blobId TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending', version INTEGER NOT NULL DEFAULT 1, batch INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS kg_figures (
            digest TEXT PRIMARY KEY, mime TEXT NOT NULL, content BLOB NOT NULL
        ) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS kg_figure_refs (
            node TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(node,digest)
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS kg_figure_users ON kg_figure_refs(digest,node);
        CREATE TABLE IF NOT EXISTS kg_facets (
            node TEXT NOT NULL, facet TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(node,facet,value)
        );
        CREATE INDEX IF NOT EXISTS kg_by_facet ON kg_facets(facet,value,node);
        CREATE TABLE IF NOT EXISTS kg_terms (
            facet TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(facet,value)
        );
        CREATE TABLE IF NOT EXISTS kg_term_changes (
            batch INTEGER PRIMARY KEY, facet TEXT NOT NULL, previous TEXT NOT NULL, value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS kg_tag_requests (
            node TEXT NOT NULL, value TEXT NOT NULL, batch INTEGER NOT NULL, decision INTEGER, outcome TEXT,
            PRIMARY KEY(node,value)
        );
        CREATE INDEX IF NOT EXISTS kg_open_tags ON kg_tag_requests(value,node) WHERE decision IS NULL;
        INSERT OR IGNORE INTO kg_terms SELECT CASE f.facet WHEN 'secondaryFields' THEN 'field' ELSE f.facet END,f.value FROM kg_facets f
            JOIN kg_nodes n ON f.node=n.id WHERE n.status='verified' AND f.facet IN ('field','secondaryFields','kind','tags');
        INSERT OR IGNORE INTO kg_terms VALUES('field','Unfiled'),('kind','Note');
        CREATE TABLE IF NOT EXISTS kg_statements (
            versionId TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, node TEXT NOT NULL, anchor TEXT NOT NULL,
            facets TEXT NOT NULL, patterns TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS kg_by_node ON kg_statements(node);
        CREATE TABLE IF NOT EXISTS kg_balances (
            versionId TEXT PRIMARY KEY, model TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS kg_scales (
            id TEXT PRIMARY KEY, recipe TEXT NOT NULL, fingerprint TEXT NOT NULL, reason TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending', version INTEGER NOT NULL DEFAULT 1, batch INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS kg_supports (
            id TEXT PRIMARY KEY, kind TEXT NOT NULL, conclusion TEXT NOT NULL, ruleVersion TEXT,
            basis TEXT NOT NULL, conditions TEXT NOT NULL, arity INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending', version INTEGER NOT NULL DEFAULT 1, batch INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS kg_by_conclusion ON kg_supports(conclusion,status);
        CREATE TABLE IF NOT EXISTS kg_inputs (
            support TEXT NOT NULL, slot INTEGER NOT NULL, versionId TEXT NOT NULL, PRIMARY KEY(support,slot)
        );
        CREATE INDEX IF NOT EXISTS kg_by_input ON kg_inputs(versionId,support);
        CREATE TABLE IF NOT EXISTS kg_assertions (
            id TEXT PRIMARY KEY, subject TEXT NOT NULL, predicate TEXT NOT NULL, object TEXT NOT NULL,
            basis TEXT NOT NULL, conditions TEXT NOT NULL, weight REAL NOT NULL,
            confidence REAL NOT NULL CHECK(confidence BETWEEN 0 AND 1),
            status TEXT NOT NULL DEFAULT 'pending', version INTEGER NOT NULL DEFAULT 1, batch INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS kg_outgoing ON kg_assertions(subject,predicate);
        CREATE INDEX IF NOT EXISTS kg_incoming ON kg_assertions(object,predicate);
        CREATE INDEX IF NOT EXISTS kg_pending_nodes ON kg_nodes(batch,id) WHERE status='pending';
        CREATE INDEX IF NOT EXISTS kg_pending_links ON kg_assertions(batch,id) WHERE status='pending';
        CREATE TABLE IF NOT EXISTS kg_batches (
            batch INTEGER PRIMARY KEY, actor TEXT NOT NULL, origin TEXT NOT NULL, channel TEXT NOT NULL,
            createdAt TEXT NOT NULL, requestId TEXT NOT NULL, digest TEXT NOT NULL, UNIQUE(actor,requestId)
        );
        CREATE TABLE IF NOT EXISTS kg_reviews (
            batch INTEGER NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL,
            status TEXT NOT NULL, PRIMARY KEY(kind,id,version)
        );
        CREATE TABLE IF NOT EXISTS kg_removals (
            batch INTEGER PRIMARY KEY, type TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL,
            reason TEXT NOT NULL, decision INTEGER, outcome TEXT
        );
        CREATE UNIQUE INDEX IF NOT EXISTS kg_open_removal ON kg_removals(type,id) WHERE decision IS NULL;
        CREATE TABLE IF NOT EXISTS kg_edits (
            batch INTEGER PRIMARY KEY, node TEXT NOT NULL, version INTEGER NOT NULL, prior TEXT NOT NULL,
            priorFacets TEXT NOT NULL, proposal TEXT, decision INTEGER, revisionId TEXT
        );
        CREATE INDEX IF NOT EXISTS kg_edits_by_node ON kg_edits(node,version);
        CREATE INDEX IF NOT EXISTS kg_pending_edits ON kg_edits(batch,node) WHERE decision IS NULL;
        CREATE INDEX IF NOT EXISTS kg_edits_by_decision ON kg_edits(decision) WHERE revisionId IS NOT NULL;
    `));
}

// A note keeps every illustration needed by its surviving revision history.
export function figureIds(markdown:string) {
    const ids=new Set<string>();
    if(markdown.includes("cage-img:"))
        for(const match of markdown.matchAll(/!\[[^\]\r\n]{0,240}\]\(cage-img:([a-f0-9]{64})\)/g))ids.add(match[1]);
    return ids;
}
function rememberFigures(node:{id:string;markdown:string},save=true) {
    const db=getSql();
    for(const hash of figureIds(node.markdown)) {
        if(!db.getValue("SELECT 1 FROM kg_figures WHERE digest=?",[hash]))throw new Error("Missing illustration");
        if(save)db.execute("INSERT OR IGNORE INTO kg_figure_refs(node,digest) VALUES(?,?)",[node.id,hash]);
    }
}

function requireCurrent(id:string, visible?:ReadonlySet<string>) {
    const noteId = getSql().getValue<string>(`SELECT noteId FROM (${currentNodes}) WHERE id=?`, [id]);
    if (!noteId || (visible && !visible.has(noteId))) {
        throw new Error("Missing, protected or changed evidence");
    }
}

// One pass over links, between note edits in the same transaction. Sharing
// endpoints is common in batches. Never share this check between requests.
function checkEndpoints(visible?:ReadonlySet<string>) {
    const seen=new Set<string>();
    return (id:string)=>{
        if (seen.has(id)) return;
        requireCurrent(id,visible);
        seen.add(id);
    };
}

function requireStatement(versionId:string, visible?:ReadonlySet<string>) {
    const node = getSql().getValue<string>("SELECT node FROM kg_statements WHERE versionId=?", [versionId]);
    if (!node) throw new Error("Missing statement");
    requireCurrent(node,visible);
}

function insertFacets(input: Pick<NodeInput,"id"|"facets">) {
    for (const [facet, values] of Object.entries(input.facets)) {
        if (!Array.isArray(values) || !facet.trim()) throw new Error("Invalid facet");
        for (const value of new Set(values)) {
            if (!value.trim()) throw new Error("Invalid facet");
            getSql().execute("INSERT INTO kg_facets VALUES(?,?,?)", [input.id, facet, value]);
        }
    }
}

function addBatch(command: Extract<Command, { action: "add" }>, batch: number, visible?:ReadonlySet<string>) {
    const db = getSql();
    const scope = visible && new Set(visible);
    if (scope && command.nodes.length && !scope.has(command.parentNoteId)) throw new Error("Unavailable parent");
    for (const input of command.nodes) {
        if (!input.id.trim() || !input.title.trim() || !input.markdown.trim()) throw new Error("Incomplete knowledge");
        const { note } = notes.createNewNote({
            parentNoteId: command.parentNoteId, title: input.title, type: "code", mime: "text/markdown", content: input.markdown
        });
        if (note.isProtected || !note.isMarkdown() || note.getContent() !== input.markdown) throw new Error("Content changed during creation");
        const revision = note.saveRevision({ description: "Knowledge evidence" });
        if (!revision.revisionId || !note.blobId || revision.blobId !== note.blobId) throw new Error("Evidence snapshot failed");
        db.execute("INSERT INTO kg_nodes(id,noteId,revisionId,blobId,batch) VALUES(?,?,?,?,?)",
            [input.id, note.noteId, revision.revisionId, note.blobId, batch]);
        scope?.add(note.noteId);
        rememberFigures(input);
        insertFacets(input);
        // A proposed tag must never reach registerTerms through approval of its node.
        for(const value of input.newTags??[]){
            if(!value||value!==value.trim()||value.length>64||/[\u0000-\u001f]/.test(value)||input.facets.tags?.includes(value))
                throw new Error("Invalid term");
            db.execute("INSERT INTO kg_tag_requests(node,value,batch) VALUES(?,?,?)",[input.id,value,batch]);
        }
        for (const s of input.statements ?? []) {
            if (!s.id.trim() || !s.anchor.trim() || !input.markdown.includes(s.anchor)
                || input.markdown.indexOf(s.anchor) !== input.markdown.lastIndexOf(s.anchor)) throw new Error("Invalid statement anchor");
            profileIndex([{ ...s, node: input.id }]);
            db.execute("INSERT INTO kg_statements(versionId,id,node,anchor,facets,patterns) VALUES(?,?,?,?,?,?)",
                [s.versionId, s.id, input.id, s.anchor, JSON.stringify(s.facets), JSON.stringify(s.patterns ?? {})]);
            if (s.balance) {
                balanceScales(s.balance);
                db.execute("INSERT INTO kg_balances VALUES(?,?)",[s.versionId,JSON.stringify(s.balance)]);
            }
        }
    }
    const evaluate = context([]);
    for (const support of command.supports ?? []) {
        const premises = inputs(support);
        if (!support.id.trim() || !support.basis.trim() || evaluate(support.conditions) === "conflict") throw new Error("Invalid support");
        requireStatement(support.conclusion,scope);
        db.execute(`INSERT INTO kg_supports(id,kind,conclusion,ruleVersion,basis,conditions,arity,batch)
                    VALUES(?,?,?,?,?,?,?,?)`,
            [support.id, support.kind, support.conclusion, support.kind === "step" ? support.ruleVersion : null,
                support.basis, JSON.stringify(support.conditions), premises.length, batch]);
        premises.forEach((versionId, slot) => {
            requireStatement(versionId,scope);
            db.execute("INSERT INTO kg_inputs VALUES(?,?,?)", [support.id, slot, versionId]);
        });
    }
    const check=checkEndpoints(scope);
    for (const a of command.assertions) {
        if (!a.id || !a.predicate || !a.basis.trim() || !Number.isFinite(a.weight) || a.weight < 0
            || !Number.isFinite(a.confidence) || a.confidence < 0 || a.confidence > 1
            || evaluate(a.conditions) === "conflict") throw new Error("Invalid assertion");
        check(a.subject);
        check(a.object);
        db.execute(`INSERT INTO kg_assertions(id,subject,predicate,object,basis,conditions,weight,confidence,batch)
                    VALUES(?,?,?,?,?,?,?,?,?)`,
            [a.id, a.subject, a.predicate, a.object, a.basis, JSON.stringify(a.conditions), a.weight, a.confidence, batch]);
    }
    if (command.publish) {
        const decisions = [
            ...command.nodes.map(({id})=>({id,kind:"node" as const})),
            ...command.assertions.map(({id})=>({id,kind:"assertion" as const}))
        ].map(item=>({...item,version:1,status:"verified" as const}));
        reviewBatch({action:"review",decisions},batch,scope);
    }
}

function registerTerms(node:string) {
    getSql().execute(`INSERT OR IGNORE INTO kg_terms SELECT CASE facet WHEN 'secondaryFields' THEN 'field' ELSE facet END,value
        FROM kg_facets WHERE node=? AND facet IN ('field','secondaryFields','kind','tags')`,[node]);
}

export const openTags=`FROM kg_tag_requests t JOIN (${currentNodes}) n ON n.id=t.node
    JOIN kg_batches b ON b.batch=t.batch
    WHERE t.decision IS NULL AND n.status IN ('pending','verified')`;

// A reviewer signs off on the exact set of recipients, including their versions.
// Adding another draft with the same tag invalidates an older confirmation.
export function pendingTags(actor?:string,visible?:ReadonlySet<string>) {
    type Target={id:string;title:string;version:number;batch:number};
    const rows=getSql().getRows<Target & {value:string;noteId:string}>(
        `SELECT t.value,t.batch,n.id,n.title,n.version,n.noteId ${openTags}
         ${actor===undefined?"":"AND b.actor=?"} ORDER BY t.value,t.node`,actor===undefined?[]:[actor]);
    const groups=new Map<string,Target[]>();
    for(const {value,noteId,...target} of rows){
        if(visible&&!visible.has(noteId))continue;
        if(!groups.has(value))groups.set(value,[]);
        groups.get(value)!.push(target);
    }
    return [...groups].map(([value,targets])=>({type:"tag" as const,origin:"ai",value,targets,
        stamp:createHash("sha256").update(JSON.stringify([value,targets])).digest("hex")}));
}

function decideTags(command:Extract<Command,{action:"review-tags"}>,batch:number,visible?:ReadonlySet<string>) {
    const db=getSql(),{items,accept}=command;
    const queue=new Map(pendingTags(undefined,visible).map(r=>[r.value,r]));
    if(!items.length||typeof accept!=="boolean")throw new Error("Invalid selection");
    const pairs=JSON.stringify(items.flatMap(({value,stamp})=>{
        const row=queue.get(value);
        if(!row||row.stamp!==stamp)throw new Error("Review conflict");
        queue.delete(value);
        return row.targets.map(({id})=>[id,value]);
    }));
    const chosen="SELECT value->>0 AS node,value->>1 AS tag FROM json_each(?)";
    if(accept){
        db.execute("INSERT OR IGNORE INTO kg_terms SELECT 'tags',tag FROM ("+chosen+")",[pairs]);
        // One metadata revision per published node. A draft can still be approved at its original version.
        db.execute(`UPDATE kg_nodes SET version=version+1 WHERE status='verified' AND id IN
            (SELECT c.node FROM (${chosen}) c WHERE NOT EXISTS
             (SELECT 1 FROM kg_facets f WHERE f.node=c.node AND f.facet='tags' AND f.value=c.tag))`,[pairs]);
        db.execute("INSERT OR IGNORE INTO kg_facets SELECT node,'tags',tag FROM ("+chosen+")",[pairs]);
        if(db.getRowOrNull(`SELECT 1 FROM kg_facets WHERE facet='tags' AND node IN
            (SELECT node FROM (${chosen})) GROUP BY node HAVING count(*)>40 LIMIT 1`,[pairs]))
            throw new Error("Too many tags");
    }
    db.execute(`UPDATE kg_tag_requests SET decision=?,outcome=? WHERE decision IS NULL
        AND (node,value) IN (${chosen})`,[batch,accept?"approved":"rejected",pairs]);
}

// Term edits affect active metadata only. Text evidence and assertion reviews stay intact.
function updateTerm(command:Extract<Command,{action:"term"}>,batch:number,visible?:ReadonlySet<string>) {
    const {facet,previous,value}=command;
    const db=getSql();
    if (!["field","kind","tags"].includes(facet) || previous===value || value!==value.trim()
        || value.length>(facet==="tags"?64:120) || /[\u0000-\u001f]/.test(value)) throw new Error("Invalid term");
    if (value) {
        if (db.getRowOrNull("SELECT 1 FROM kg_terms WHERE facet=? AND value=?",[facet,value])) throw new Error("Term already exists");
        db.execute("INSERT INTO kg_terms VALUES(?,?)",[facet,value]);
    }
    if (previous) {
        if ((facet==="field"&&previous==="Unfiled")||(facet==="kind"&&previous==="Note")) throw new Error("Default term");
        if (facet==="tags" && db.getRowOrNull(`SELECT 1 ${openTags} AND t.value=? LIMIT 1`,[previous]))
            throw new Error("Resolve pending proposals first");
        const other=facet==="field"?"secondaryFields":facet;
        const subjects=db.getRows<{id:string;noteId:string;status:string}>(`SELECT n.id,n.noteId,n.status FROM kg_nodes n
            JOIN kg_facets f ON n.id=f.node WHERE f.facet IN (?,?) AND f.value=? AND n.status IN ('verified','pending','trashed')`,[facet,other,previous]);
        if (!value&&subjects.length) throw new Error("Term in use");
        if (subjects.some(n=>n.status==="pending"||(visible&&!visible.has(n.noteId))) ||
            db.getRowOrNull(`SELECT 1 FROM kg_edits e LEFT JOIN kg_facets f ON f.node=e.node AND f.facet IN (?,?) AND f.value=?
                WHERE e.decision IS NULL AND (f.node IS NOT NULL OR EXISTS
                    (SELECT 1 FROM json_each(e.proposal,?) WHERE value=?) OR EXISTS
                    (SELECT 1 FROM json_each(e.proposal,?) WHERE value=?)) LIMIT 1`,[facet,other,previous,"$.facets."+facet,previous,"$.facets."+other,previous]))
            throw new Error("Resolve pending proposals first");
        if (subjects.length) {
            const ids=JSON.stringify(subjects.map(n=>n.id));
            const allowed=db.getRow<{n:number}>(`SELECT count(*) n FROM (${storedNodes}) WHERE id IN (SELECT value FROM json_each(?))`,[ids]);
            if (allowed.n!==subjects.length) throw new Error("Node unavailable");
            db.execute("UPDATE kg_nodes SET version=version+1 WHERE id IN (SELECT value FROM json_each(?))",[ids]);
            db.execute("UPDATE kg_facets SET value=? WHERE facet IN (?,?) AND value=? AND node IN (SELECT value FROM json_each(?))",[value,facet,other,previous,ids]);
        }
        if (!db.execute("DELETE FROM kg_terms WHERE facet=? AND value=?",[facet,previous]).changes) throw new Error("Revision conflict");
    }
    db.execute("INSERT INTO kg_term_changes VALUES(?,?,?,?)",[batch,facet,previous,value]);
}

function changeFields(command:Extract<Command,{action:"fields"}>,visible?:ReadonlySet<string>) {
    const {id,version,field,secondaryFields}=command;
    const db=getSql();
    requireCurrent(id,visible);
    const values=[field,...secondaryFields];
    if (new Set(values).size!==values.length||values.some(v=>!v.trim()||v!==v.trim()||v.length>120)) throw new Error("Invalid fields");
    if (!db.execute("UPDATE kg_nodes SET version=version+1 WHERE id=? AND version=? AND status='verified'",[id,version]).changes)
        throw new Error("Revision conflict");
    db.execute("DELETE FROM kg_facets WHERE node=? AND facet IN ('field','secondaryFields')",[id]);
    insertFacets({id,facets:{field:[field],secondaryFields}});
    registerTerms(id);
}

function changeTrash(command:Extract<Command,{action:"trash"|"restore"|"purge"}>,batch:number,visible?:ReadonlySet<string>) {
    const db=getSql();
    const {action,nodes}=command;
    const from=action==="trash"?"verified":"trashed";
    const to=action==="trash"?"trashed":action==="restore"?"verified":"deleted";
    if (!nodes.length) throw new Error("Empty selection");
    for (const {id,version} of nodes) {
        const row=db.getRowOrNull<{noteId:string}>(`SELECT noteId FROM (${storedNodes}) WHERE id=? AND version=? AND status=?`,[id,version,from]);
        if (!row||!visible?.has(row.noteId)) throw new Error("Revision conflict");
        db.execute("UPDATE kg_nodes SET status=?,version=version+1 WHERE id=?",[to,id]);
        db.execute("INSERT INTO kg_reviews VALUES(?,?,?,?,?)",[batch,"node",id,version+1,to]);
        if (action!=="purge") {
            // A trip through trash leaves the underlying draft and revision unchanged.
            db.execute("UPDATE kg_edits SET version=version+1 WHERE node=? AND version=? AND decision IS NULL",[id,version]);
            continue;
        }
        const note=becca.getNote(row.noteId);
        if (!note||note.isProtected||note.getChildNotes().length) throw new Error("Unavailable note");
        // Reserve the ID so old links, review receipts and retries cannot attach to a different note.
        const claims="SELECT versionId FROM kg_statements WHERE node=?";
        const supports=db.getRows<{support:string}>(`SELECT id AS support FROM kg_supports WHERE conclusion IN (${claims})
            UNION SELECT support FROM kg_inputs WHERE versionId IN (${claims})`,[id,id]);
        for (const {support} of supports) {
            db.execute("DELETE FROM kg_inputs WHERE support=?",[support]);
            db.execute("DELETE FROM kg_supports WHERE id=?",[support]);
        }
        db.execute(`DELETE FROM kg_balances WHERE versionId IN (${claims})`,[id]);
        db.execute("DELETE FROM kg_statements WHERE node=?",[id]);
        db.execute(`DELETE FROM kg_removals WHERE (type='removeNode' AND id=?)
            OR (type='removeLink' AND id IN (SELECT id FROM kg_assertions WHERE subject=? OR object=?))`,[id,id,id]);
        db.execute("DELETE FROM kg_assertions WHERE subject=? OR object=?",[id,id]);
        db.execute("DELETE FROM kg_facets WHERE node=?",[id]);
        db.execute("DELETE FROM kg_tag_requests WHERE node=?",[id]);
        db.execute("DELETE FROM kg_edits WHERE node=?",[id]);
        const figures=db.getRows<{digest:string}>("SELECT digest FROM kg_figure_refs WHERE node=?",[id]);
        db.execute("DELETE FROM kg_figure_refs WHERE node=?",[id]);
        for(const {digest} of figures)db.execute(
            "DELETE FROM kg_figures WHERE digest=? AND NOT EXISTS (SELECT 1 FROM kg_figure_refs WHERE digest=?)",[digest,digest]);
        note.deleteNote();
    }
}

// Replacement drafts never change the active Trilium note. Recheck its version
// at acceptance and require fresh review of every assertion using that text.
function editNode(command: Extract<Command,{action:"revise"|"decide-edit"}>, batch:number,
                  publish:boolean, visible?:ReadonlySet<string>) {
    const db=getSql();
    let node:Omit<NodeInput,"statements">, version:number, edit=batch;
    if (command.action==="decide-edit") {
        edit=command.proposal;
        const row=db.getRowOrNull<{node:string;proposal:string;version:number}>(
            "SELECT node,proposal,version FROM kg_edits WHERE batch=? AND decision IS NULL",[edit]);
        if (!row) throw new Error("Review conflict");
        requireCurrent(row.node,visible);
        db.execute("UPDATE kg_edits SET decision=? WHERE batch=?",[batch,edit]);
        if (!command.accept) return;
        node=JSON.parse(row.proposal);
        version=row.version;
    } else ({node,version}=command);
    if (!node.title.trim() || !node.markdown.trim() || !Number.isSafeInteger(version)) throw new Error("Incomplete revision");
    requireCurrent(node.id,visible);
    const active=db.getRowOrNull<{noteId:string;revisionId:string}>(
        "SELECT noteId,revisionId FROM kg_nodes WHERE id=? AND version=? AND status='verified'",[node.id,version]);
    if (!active) throw new Error("Revision conflict");
    if (db.getRowOrNull("SELECT 1 FROM kg_statements WHERE node=?",[node.id])) throw new Error("Statement version pinned");
    if (node.facets.secondaryFields===undefined) {
        const kept=db.getRows<{value:string}>("SELECT value FROM kg_facets WHERE node=? AND facet='secondaryFields' AND value<>?",[node.id,node.facets.field?.[0]??""]);
        if (kept.length) node={...node,facets:{...node.facets,secondaryFields:kept.map(r=>r.value)}};
    }
    rememberFigures(node,command.action==="decide-edit"||publish);
    if (command.action==="revise") {
        const prior=db.getRows("SELECT facet,value FROM kg_facets WHERE node=?",[node.id]);
        db.execute("INSERT INTO kg_edits VALUES(?,?,?,?,?,?,?,NULL)",
            [batch,node.id,version,active.revisionId,JSON.stringify(prior),publish?null:JSON.stringify(node),publish?batch:null]);
        if (!publish) return;
    }
    const note=becca.getNote(active.noteId);
    if (!note || note.isProtected || !note.isMarkdown()) throw new Error("Unavailable note");
    if (note.title===node.title && note.getContent()===node.markdown) {
        db.execute("UPDATE kg_nodes SET version=version+1 WHERE id=?",[node.id]);
        db.execute("UPDATE kg_edits SET proposal=NULL WHERE batch=?",[edit]);
        db.execute("DELETE FROM kg_facets WHERE node=?",[node.id]);
        insertFacets(node);
        registerTerms(node.id);
        return;
    }
    note.title=node.title;
    note.save();
    note.setContent(node.markdown);
    const revision=note.saveRevision({description:"Knowledge revision"});
    if (!revision.revisionId || !note.blobId || revision.blobId!==note.blobId || note.getContent()!==node.markdown) {
        throw new Error("Evidence snapshot failed");
    }
    db.execute("UPDATE kg_nodes SET version=version+1,revisionId=?,blobId=? WHERE id=?",[revision.revisionId,note.blobId,node.id]);
    db.execute("UPDATE kg_edits SET revisionId=?,proposal=NULL WHERE batch=?",[revision.revisionId,edit]);
    db.execute("DELETE FROM kg_facets WHERE node=?",[node.id]);
    insertFacets(node);
    registerTerms(node.id);
    const links=db.getRows<{id:string;version:number}>(`SELECT id,version FROM kg_assertions
        WHERE (subject=? OR object=?) AND status IN ('pending','verified')`,[node.id,node.id]);
    for (const link of links) {
        db.execute("UPDATE kg_assertions SET status='pending',version=version+1 WHERE id=?",[link.id]);
        db.execute("INSERT INTO kg_reviews VALUES(?,?,?,?,?)",[batch,"assertion",link.id,link.version+1,"pending"]);
    }
}

function reviewBatch(command: Extract<Command, { action: "review" }>, batch: number, visible?:ReadonlySet<string>) {
    const db = getSql();
    const check=checkEndpoints(visible);
    // Validate any adoption against the final evidence in this same transaction.
    const decisions = [...command.decisions].sort((a,b)=>Number(a.kind==="scale")-Number(b.kind==="scale"));
    for (const decision of decisions) {
        const { kind, id, version, status } = decision;
        if (!Number.isSafeInteger(version) || version < 1 || !Number.isSafeInteger(version + 1)
            || !["verified", "rejected", "revoked"].includes(status) || !["node", "assertion", "support", "scale"].includes(kind)) {
            throw new Error("Invalid decision");
        }
        if (status === "verified") {
            if (kind === "node") requireCurrent(id,visible);
            else if (kind === "scale") {
                const row = db.getRow<{recipe:string;fingerprint:string}>("SELECT recipe,fingerprint FROM kg_scales WHERE id=?",[id]);
                requireScale(visible,JSON.parse(row.recipe),row.fingerprint);
            }
            else if (kind === "support") {
                const support = db.getRow<{ conclusion: string; arity: number }>("SELECT conclusion,arity FROM kg_supports WHERE id=?", [id]);
                requireStatement(support.conclusion,visible);
                const deps = db.getRows<{ versionId: string }>("SELECT versionId FROM kg_inputs WHERE support=?", [id]);
                if (deps.length !== support.arity) throw new Error("Incomplete derivation");
                for (const dep of deps) requireStatement(dep.versionId,visible);
            } else {
                const edge = db.getRow<{ subject: string; object: string }>("SELECT subject,object FROM kg_assertions WHERE id=?", [id]);
                check(edge.subject);
                check(edge.object);
            }
        }
        const table = {node:"kg_nodes",support:"kg_supports",assertion:"kg_assertions",scale:"kg_scales"}[kind];
        const from = status === "revoked" ? "verified" : "pending";
        const updated = db.execute(`UPDATE ${table} SET status=?, version=version+1 WHERE id=? AND version=? AND status=?`,
            [status, id, version, from]);
        if (updated.changes !== 1) throw new Error("Review conflict");
        if (kind==="node" && status==="verified") registerTerms(id);
        if (kind==="node" && status!=="verified")
            db.execute("UPDATE kg_tag_requests SET decision=?,outcome='superseded' WHERE node=? AND decision IS NULL",[batch,id]);
        db.execute("INSERT INTO kg_reviews VALUES(?,?,?,?,?)", [batch, kind, id, version + 1, status]);
    }
}

// Only reviewed, visible objects can be proposed for removal. Recheck inside
// the decision transaction, including any revisions approved in that batch.
export function checkRemoval(type:RemovalType,id:string,version:number,visible?:ReadonlySet<string>) {
    const db=getSql();
    const query=type==="removeNode"
        ? `SELECT version,noteId FROM (${currentNodes}) WHERE id=? AND status='verified'`
        : `SELECT a.version,s.noteId,t.noteId other FROM kg_assertions a
            JOIN (${currentNodes}) s ON s.id=a.subject AND s.status='verified'
            JOIN (${currentNodes}) t ON t.id=a.object AND t.status='verified'
            WHERE a.id=? AND a.status='verified'`;
    const target=db.getRowOrNull<{version:number;noteId:string;other?:string}>(query,[id]);
    if(!target||(visible&&(!visible.has(target.noteId)||(target.other&&!visible.has(target.other)))))
        throw new Error("Removal target unavailable");
    if(target.version!==version)throw new Error("Removal version changed");
}

// The node version alone does not change when a new link is added.
export function removalImpact(id:string) {
    const rows=getSql().getRows<{id:string;version:number}>(`SELECT a.id,a.version FROM kg_assertions a
        JOIN (${currentNodes}) s ON s.id=a.subject JOIN (${currentNodes}) t ON t.id=a.object
        WHERE (a.subject=? OR a.object=?) AND a.status IN ('verified','pending')
        AND s.status IN ('verified','pending') AND t.status IN ('verified','pending') ORDER BY a.id`,[id,id]);
    return {affected:rows.length,impact:createHash("sha256").update(JSON.stringify(rows)).digest("hex")};
}

function decideRemovals(items:ReviewItem[],accept:boolean,batch:number,visible?:ReadonlySet<string>) {
    const db=getSql();
    const nodes:{id:string;version:number}[]=[],links:{id:string;version:number}[]=[];
    for(const {type,id,version,batch:source,impact} of items) {
        if(type!=="removeNode"&&type!=="removeLink")continue;
        const result=accept?(type==="removeNode"?"trashed":"revoked"):"rejected";
        const changed=db.execute(`UPDATE kg_removals SET decision=?,outcome=?
            WHERE batch=? AND type=? AND id=? AND version=? AND decision IS NULL`,[batch,result,source,type,id,version]);
        if(changed.changes!==1)throw new Error("Review conflict");
        if(!accept)continue;
        checkRemoval(type,id,version,visible);
        if(type==="removeNode"&&impact!==removalImpact(id).impact)throw new Error("Review conflict");
        (type==="removeNode"?nodes:links).push({id,version});
    }
    // An independently revoked link must not return when its node is restored.
    if(links.length)reviewBatch({action:"review",decisions:links.map(r=>({...r,kind:"assertion",status:"revoked"}))},batch,visible);
    if(nodes.length)changeTrash({action:"trash",nodes},batch,visible);
}

// Resolve exactly the selection the reviewer saw, including dependencies across pages.
function reviewSelected(command: Extract<Command,{action:"review-selected"}>, batch:number, visible?:ReadonlySet<string>) {
    const db=getSql();
    const {items,accept}=command;
    const nodes=new Set<string>(),links=new Set<string>(),edits=new Set<number>(),revised=new Set<string>();
    const conflict=()=>{throw new Error("Review conflict");};
    for(const {type,id,version,batch:source} of items) {
        if(type==="removeNode"||type==="removeLink")continue;
        if(type==="edit") {
            if(edits.has(source)||!db.getRowOrNull(
                "SELECT 1 FROM kg_edits WHERE batch=? AND node=? AND version=? AND decision IS NULL",[source,id,version])) conflict();
            if(accept&&revised.has(id)) throw new Error("Competing revisions");
            edits.add(source);
            revised.add(id);
        } else {
            const ids=type==="node"?nodes:links;
            const table=type==="node"?"kg_nodes":"kg_assertions";
            if(ids.has(id)||!db.getRowOrNull(`SELECT 1 FROM ${table} WHERE id=? AND version=? AND batch=? AND status='pending'`,
                [id,version,source])) conflict();
            ids.add(id);
        }
    }
    if(!accept) {
        // A draft may have acquired more links since the queue opened. Never silently discard them.
        for(const id of nodes) {
            const rows=db.getRows<{id:string}>(`SELECT a.id FROM kg_assertions a
                JOIN (${currentNodes}) s ON s.id=a.subject JOIN (${currentNodes}) t ON t.id=a.object
                WHERE a.status='pending' AND (a.subject=? OR a.object=?)
                AND s.status IN ('verified','pending') AND t.status IN ('verified','pending')`,[id,id]);
            if(rows.some(r=>!links.has(r.id))) conflict();
        }
    }
    const status=accept?"verified" as const:"rejected" as const;
    const decisions=(kind:"node"|"assertion")=>items.filter(r=>r.type===kind).map(r=>({kind,id:r.id,version:r.version,status}));
    reviewBatch({action:"review",decisions:decisions("node")},batch,visible);
    for(const proposal of edits) editNode({action:"decide-edit",proposal,accept},batch,true,visible);
    const assertions=decisions("assertion").filter(({id})=>{
        if(!accept) return true;
        // Text revisions just invalidated these links. Never approve their unseen versions.
        if(edits.size&&db.getRowOrNull("SELECT 1 FROM kg_reviews WHERE batch=? AND kind='assertion' AND id=? AND status='pending'",[batch,id])) return false;
        if(!db.getRowOrNull(`SELECT 1 FROM kg_assertions a
            JOIN kg_nodes s ON s.id=a.subject AND s.status='verified'
            JOIN kg_nodes t ON t.id=a.object AND t.status='verified' WHERE a.id=?`,[id])) throw new Error("Pending endpoints");
        return true;
    });
    reviewBatch({action:"review",decisions:assertions},batch,visible);
    decideRemovals(items,accept,batch,visible);
}

/** Internal command for a single local library. Invoke under Trilium's execution context. */
export function changeKnowledge(principal: Principal, requestId: string, command: Command, visible?:ReadonlySet<string>) {
    if (!principal.actor || !requestId || !principal.channel) throw new Error("Missing request identity");
    const review = principal.canReview && principal.origin==="human";
    if (!review && (["fields","trash","restore","purge","review-tags"].includes(command.action) || command.action==="term" || command.action==="review" || command.action==="review-selected" || command.action==="decide-edit" || (command.action==="add" && command.publish))) {
        throw new Error("Review denied");
    }
    const digest = createHash("sha256").update(JSON.stringify([principal.origin, principal.channel, command])).digest("hex");
    const db = getSql();
    let writesNotes = false;
    function commit() {
        const prior = db.getRowOrNull<{ batch: number; digest: string }>(
            "SELECT batch,digest FROM kg_batches WHERE actor=? AND requestId=?", [principal.actor, requestId]);
        if (prior) {
            if (prior.digest !== digest) throw new Error("Request conflict");
            return prior.batch;
        }
        const result = db.execute(`INSERT INTO kg_batches(actor,origin,channel,createdAt,requestId,digest) VALUES(?,?,?,?,?,?)`,
            [principal.actor, principal.origin, principal.channel, new Date().toISOString(), requestId, digest]);
        if (result.changes !== 1) throw new Error("Cannot write knowledge");
        const batch = result.lastInsertRowid;
        if (command.action === "add") {
            writesNotes = command.nodes.length > 0;
            addBatch(command, batch, visible);
        } else if (command.action==="revise" || command.action==="decide-edit") {
            writesNotes=review;
            editNode(command,batch,review,visible);
        } else if(command.action==="propose-removal") {
            const {type,id,version,reason}=command;
            if((type!=="removeNode"&&type!=="removeLink")||!reason.trim()||reason.length>1000)
                throw new Error("Invalid removal");
            checkRemoval(type,id,version,visible);
            if(db.getRowOrNull("SELECT 1 FROM kg_removals WHERE type=? AND id=? AND decision IS NULL",[type,id]))
                throw new Error("Removal already pending");
            db.execute("INSERT INTO kg_removals(batch,type,id,version,reason) VALUES(?,?,?,?,?)",[batch,type,id,version,reason]);
        } else if(command.action==="review-tags"){
            decideTags(command,batch,visible);
        } else if (command.action==="review-selected") {
            writesNotes=command.accept&&command.items.some(r=>r.type==="edit");
            reviewSelected(command,batch,visible);
        } else if (command.action==="fields") {
            changeFields(command,visible);
        } else if (command.action==="trash"||command.action==="restore"||command.action==="purge") {
            writesNotes=command.action==="purge";
            changeTrash(command,batch,visible);
        } else if (command.action==="term") {
            updateTerm(command,batch,visible);
        } else if (command.action === "propose-scale") {
            const {id,recipe,fingerprint,reason} = command;
            if (!id.trim() || !reason.trim()) throw new Error("Missing scale rationale");
            requireScale(visible,recipe,fingerprint);
            db.execute("INSERT INTO kg_scales(id,recipe,fingerprint,reason,batch) VALUES(?,?,?,?,?)",
                [id,JSON.stringify(recipe),fingerprint,reason,batch]);
        } else if (command.action === "review") reviewBatch(command, batch, visible);
        else throw new Error("Invalid command");
        // Obsolete proposals cannot silently reactivate after a restore or a fresh link review.
        if(command.action!=="add"&&command.action!=="propose-removal") {
            db.execute(`UPDATE kg_removals AS r SET decision=?,outcome='superseded' WHERE decision IS NULL AND (
                (type='removeNode' AND NOT EXISTS (SELECT 1 FROM kg_nodes n
                    WHERE n.id=r.id AND n.status='verified' AND n.version=r.version))
                OR (type='removeLink' AND NOT EXISTS (SELECT 1 FROM kg_assertions a
                    JOIN kg_nodes s ON s.id=a.subject AND s.status='verified'
                    JOIN kg_nodes t ON t.id=a.object AND t.status='verified'
                    WHERE a.id=r.id AND a.status='verified' AND a.version=r.version)))`,[batch]);
        }
        return batch;
    }
    try {
        return db.transactional(commit);
    } catch (error) {
        // The server's rollback callback loads the recovery code asynchronously.
        // Synchronous readers in this turn must not see a rolled-back note.
        if (writesNotes) beccaLoader.recoverFromRollback({ isReloadForced: true });
        throw error;
    }
}

/** Commit the note first. The trusted caller refreshes access after creation.
 * A failed preview must never cause a second write or roll back the author's work. */
export function addAndLocate(principal:Principal, requestId:string, command:Extract<Command,{action:"add"}>,
                             visible:()=>ReadonlySet<string>, view:View, options:PlacementOptions) {
    if (command.action!=="add" || command.nodes.length!==1) throw new Error("Expected one new note");
    const batch = changeKnowledge(principal,requestId,command,visible());
    try {
        return {batch,placement:locateKnowledge(visible(),principal,command.nodes[0].id,view,options)};
    } catch (error) {
        return {batch,placement:null,issue:error instanceof Error ? error.message : "Preview unavailable"};
    }
}
