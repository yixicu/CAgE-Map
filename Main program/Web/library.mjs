const { initializeServerCore } = await import('../Trilium/apps/server/src/core_init.ts');
const { becca, becca_loader, cls, getSql, sql_init } = await import('../Trilium/packages/trilium-core/src/index.ts');
const store = await import('../Trilium/apps/server/src/services/knowledge_store.ts');
const { currentNodes,storedNodes } = await import('../Trilium/apps/server/src/services/knowledge_queries.ts');
import { createHash } from 'node:crypto';
import { context } from '../Trilium/packages/trilium-core/src/services/knowledge/conditions.ts';
import { findPath, projectRelations } from '../Trilium/packages/trilium-core/src/services/knowledge/relations.ts';
import { contactWeight } from '../Trilium/packages/trilium-core/src/services/knowledge/affinity.ts';
import { observeContacts } from '../Trilium/packages/trilium-core/src/services/knowledge/organization.ts';
import { prove } from '../Trilium/packages/trilium-core/src/services/knowledge/inference.ts';
import { validate } from './catalog.mjs';
import { compareHypotheses } from './lens-comparison.mjs';
import { snapshot,planImport,databasePackage } from './exchange.mjs';
import { example } from './sample.mjs';

const human={actor:'local-editor',origin:'human',channel:'web',canReview:true};
const agent={actor:'local-agent',origin:'ai',channel:'local-tools',canReview:false};
const db=getSql;
const all=(query,args=[])=>db().getRows(query,args);
const one=(query,args=[])=>db().getRowOrNull(query,args);
const scope=()=>new Set(['root',...all('SELECT noteId FROM kg_nodes').map(n=>n.noteId)]);
const summary=`SELECT n.id,n.title,n.version,n.status,n.batch,b.origin,b.createdAt,n.revisionId,
    COALESCE((SELECT a.origin FROM kg_edits e JOIN kg_batches a ON a.batch=e.batch
        WHERE e.node=n.id AND e.revisionId=n.revisionId),b.origin) AS revisionOrigin,
    (SELECT json_group_array(json_array(facet,value)) FROM kg_facets WHERE node=n.id) AS facets
    FROM (`+currentNodes+`) n JOIN kg_batches b ON b.batch=n.batch `;
const active=`WHERE n.status='verified' `;
function unpack(row) {
    const facets=Object.create(null);
    for (const [key,value] of JSON.parse(row.facets)) (facets[key]??=[]).push(value);
    return {...row,facets};
}
function check(ok,message='Invalid arguments') {
    if (!ok) throw Error(message);
}
function text(value,max=120) {
    check(typeof value==='string' && value.trim() && value.length<=max && !value.includes('\0'),'Invalid text');
    return value.trim();
}
function identifier(value) {
    check(typeof value==='string' && /^[\p{L}\p{N}_.:-]{1,96}$/u.test(value),'Invalid ID');
    return value;
}
function count(x,min=1,max=100) {
    check(Number.isSafeInteger(x) && x>=min && x<=max,'Invalid range');
    return x;
}
function page(items,offset=0,limit=40) {
    count(offset,0,1e9);
    count(limit,1,500);
    const end=offset+limit;
    return {items:items.slice(offset,end),next:items.length>end?end:null};
}
function search({q='',field,fieldScope='any',kind,tags=[],offset=0,limit=40}) {
    const where=[],params=[];
    count(offset,0,1e9);
    count(limit,1,500);
    const term=q.trim().toLowerCase();
    if (term) {
        check(term.length<=256);
        where.push(`(instr(lower(n.title),?) OR instr(lower(n.id),?) OR
            EXISTS (SELECT 1 FROM kg_facets f WHERE f.node=n.id AND instr(lower(f.value),?)) OR
            EXISTS (SELECT 1 FROM blobs b WHERE b.blobId=n.blobId AND instr(lower(CAST(b.content AS TEXT)),?)))`);
        params.push(term,term,term,term);
    }
    if (field) {
        const slots=fieldScope==='primary'?['field']:fieldScope==='secondary'?['secondaryFields']:['field','secondaryFields'];
        where.push(`EXISTS (SELECT 1 FROM kg_facets f WHERE f.node=n.id AND f.facet IN (${slots.map(()=>'?')}) AND f.value=?)`);
        params.push(...slots,field);
    }
    for (const [key,x] of [['kind',kind],...tags.map(t=>['tags',t])]) if (x) {
        where.push('EXISTS (SELECT 1 FROM kg_facets f WHERE f.node=n.id AND f.facet=? AND f.value=?)');
        params.push(key,x);
    }
    const rows=all(summary+active+where.map(w=>' AND '+w).join('')+
        ' ORDER BY '+(term?'instr(lower(n.title),?)>0 DESC,':'')+'n.batch,n.id LIMIT ? OFFSET ?',
        [...params,...(term?[term]:[]),limit+1,offset]);
    return {items:rows.slice(0,limit).map(unpack),next:rows.length>limit?offset+limit:null};
}
function current(id,owner) {
    const node=one(summary+`WHERE n.id=? AND (n.status='verified' OR
        (n.status='pending' AND (b.actor=? OR ?=1)))`,[identifier(id),owner.actor,+owner.canReview]);
    check(node,'Node unavailable');
    return unpack(node);
}
function read({id,offset=0,limit=16000},owner) {
    const node=current(id,owner);
    const note=becca.getNote(one('SELECT noteId FROM kg_nodes WHERE id=?',[id]).noteId);
    check(note && !note.isProtected,'Node unavailable');
    const body=note.getContent();
    count(offset,0,body.length);
    count(limit,1,owner.canReview?4000000:64000);
    const statements=all('SELECT versionId,anchor FROM kg_statements WHERE node=?',[id]);
    return {...node,markdown:body.slice(offset,offset+limit),offset,length:body.length,
        next:offset+limit<body.length?offset+limit:null,statements};
}
// A text edit leaves an audit row for each invalidated edge. Only earlier
// verified edges qualify. A never-reviewed proposal can also have a version > 1.
const inheritedWhere=`a.status='pending' AND EXISTS (
    SELECT 1 FROM kg_reviews r JOIN kg_edits e ON e.decision=r.batch AND e.revisionId IS NOT NULL
    WHERE r.kind='assertion' AND r.id=a.id AND r.version=a.version AND r.status='pending'
      AND e.node IN (a.subject,a.object))
    AND EXISTS (SELECT 1 FROM kg_reviews p WHERE p.kind='assertion' AND p.id=a.id
        AND p.status='verified' AND p.version<a.version)`;

function inherited(id) {
    return all(`SELECT a.*,b.origin,b.actor,b.createdAt,s.title subjectTitle,t.title objectTitle
        FROM kg_assertions a JOIN kg_batches b ON b.batch=a.batch
        JOIN (`+currentNodes+`) s ON s.id=a.subject AND s.status='verified'
        JOIN (`+currentNodes+`) t ON t.id=a.object AND t.status='verified'
        WHERE (a.subject=? OR a.object=?) AND `+inheritedWhere+' ORDER BY a.id',[id,id])
        .map(r=>({...r,review:'pending',inherited:true,conditions:JSON.parse(r.conditions)}));
}

function approveInherited({id,version,requestId,expected}) {
    identifier(id);
    identifier(requestId);
    check(Array.isArray(expected)&&expected.length>0,'Review conflict');
    const decisions=expected.map(([key,v])=>({kind:'assertion',id:key,version:v,status:'verified'}));
    // Synchronous local writer. On retries the store checks the digest and
    // returns the already committed batch without applying a second approval.
    if (!one('SELECT 1 FROM kg_batches WHERE actor=? AND requestId=?',[human.actor,requestId])) {
        const live=inherited(id);
        check(current(id,humanVerified).version===version && live.length===expected.length &&
            live.every((e,i)=>e.id===decisions[i].id&&e.version===decisions[i].version),'Review conflict');
    }
    return store.changeKnowledge(human,requestId,{action:'review',decisions},scope());
}

function nearby(id,given=[],predicates,web=false) {
    const graph=store.readKnowledgeGraph(scope(),identifier(id));
    check(graph.nodes.length,'Node unavailable');
    const evaluate=context(given);
    const byId=new Map(graph.nodes.map(n=>[n.id,n.title]));
    const links=graph.assertions.filter(e=>!predicates || predicates.includes(e.predicate));
    const authors=new Map(all(`SELECT a.id,b.actor,b.createdAt FROM kg_assertions a JOIN kg_batches b ON a.batch=b.batch
        WHERE a.id IN (SELECT value FROM json_each(?))`,[JSON.stringify(links.map(e=>e.id))]).map(r=>[r.id,r]));
    const result=links.map(e=>({...e,...authors.get(e.id),verdict:evaluate(e.conditions),
        subjectTitle:byId.get(e.subject),objectTitle:byId.get(e.object)}));
    if (!web) return result;
    const retained=inherited(id);
    // The review list and bulk approval must cover the same rows even when
    // a graph filter is active. Pending edges never enter agent results.
    return {result:retained.map(e=>({...e,verdict:evaluate(e.conditions)})).concat(result),
        retained:retained.map(e=>[e.id,e.version])};
}
function proofs({id,given=[]}) {
    current(id,humanVerified);
    const versions=all('SELECT versionId FROM kg_statements WHERE node=?',[id]).map(r=>r.versionId);
    if (!versions.length) return {status:'unregistered',proofs:[]};
    const logic=store.readKnowledgeLogic(scope(),versions);
    return {status:'registered',statements:logic.statements.map(({node,versionId,anchor})=>({node,versionId,anchor})),
        supports:logic.supports,proofs:versions.map(v=>prove({...logic,assumptions:[],context:given},v))};
}
const humanVerified={actor:'',canReview:false};

function policy(predicates) {
    const types=predicates??all("SELECT DISTINCT predicate FROM kg_assertions WHERE status='verified'").map(r=>r.predicate);
    return {version:'map-1',moves:[...new Set(types)].flatMap(predicate=>[false,true].map(reverse=>
        ({predicate,reverse,strength:1,terminal:['例证','实例','类比','矛盾','相互矛盾','instance of','example','example of','analogy','contradicts'].includes(predicate.toLowerCase())})))};
}
function view(args) {
    const {given=[],predicateFilter,lens='whole'}=args;
    return {given,policy:policy(predicateFilter),lens};
}
// Ordinary browsing should not materialize the whole library. Above the
// interactive budget, disclose the local sampling frame in both clients.
function windowFor(id,web=false,radius=3) {
    const cap=1200;
    const total=one("SELECT count(*) total FROM ("+currentNodes+") WHERE status='verified'").total;
    if (total<=cap) return {total,local:false,visible:scope()};
    const seed=one("SELECT id,noteId FROM ("+currentNodes+") WHERE status='verified' AND id=?",[id??''])
        ??one("SELECT id,noteId FROM ("+currentNodes+") WHERE status='verified' ORDER BY id LIMIT 1");
    const visible=new Set([seed.noteId]);
    let front=[seed.id];
    const usable=web?"(a.status='verified' OR ("+inheritedWhere+"))":"a.status='verified'";
    for (let i=0;i<radius&&front.length&&visible.size<cap;i++) {
        const rows=all(`SELECT n.id,n.noteId FROM (
            SELECT a.object id FROM json_each(?) f JOIN kg_assertions a ON a.subject=f.value WHERE `+usable+`
            UNION SELECT a.subject FROM json_each(?) f JOIN kg_assertions a ON a.object=f.value WHERE `+usable+`) hops
            JOIN (`+currentNodes+`) n ON n.id=hops.id WHERE n.status='verified'
            AND n.noteId NOT IN (SELECT value FROM json_each(?)) ORDER BY n.id LIMIT ?`,
            [JSON.stringify(front),JSON.stringify(front),JSON.stringify([...visible]),cap-visible.size]);
        front=rows.map(n=>n.id);
        rows.forEach(n=>visible.add(n.noteId));
    }
    return {total,local:true,visible};
}
// A display choice only. Prefer external contacts supported by several contributors,
// then discount crowded projections. Never feed this choice back into inference.
// Reauthorize and evaluate conditions on every request. Keep just one exact structural snapshot.
let cached;
function structure(lens,facts) {
    const key=createHash('sha256').update(JSON.stringify([lens,facts])).digest('hex');
    if (cached?.key!==key) {
        const model=observeContacts(facts,lens);
        cached={key,model};
    }
    return cached;
}
function companion(model) {
    if (model.summary) {
        const level=model.summary.recommended;
        return level?model.preview(level):null;
    }
    let best,score=0;
    const stride=Math.ceil(model.rounds.length/12);
    for (const round of model.rounds) {
        if ((round-1)%stride && round!==model.rounds.at(-1)) continue;
        const view=model.preview(round);
        if (view.groups.length<2||!view.groups.some(g=>g.members.length>1)) continue;
        let support=0;
        for (const f of view.flows) if (f.from!==f.to) {
            support+=Math.log2(f.count+1)*(f.distributed?2:1)*(1+f.survivors)/(1+f.contributors);
        }
        const value=support/Math.max(12,view.groups.length+view.flows.length*.5);
        if (value>score) {score=value;best=view;}
    }
    return best;
}
function graph(args,web=false,discover=false,compare=false) {
    const {given=[],predicateFilter,lens='whole',id,limit=6,radius=3,relief=false}=args;
    count(limit);
    const {total,local,visible}=windowFor(id,web,count(radius,1,12));
    const data=store.readKnowledgeGraph(visible);
    const evaluate=context(given);
    const nodes=data.nodes.map(({id,title,facets,origin,version})=>({id,title,facets,origin,version}));
    const graphic=[...data.assertions];
    if (web) {
        const ids=JSON.stringify(nodes.map(n=>n.id));
        const restored=all(`SELECT a.id,a.subject,a.object,a.conditions,a.predicate,b.origin
            FROM kg_assertions a JOIN kg_batches b ON a.batch=b.batch
            WHERE a.subject IN (SELECT value FROM json_each(?))
              AND a.object IN (SELECT value FROM json_each(?)) AND `+inheritedWhere,[ids,ids]);
        for (const row of restored) graphic.push({...row,conditions:JSON.parse(row.conditions),inherited:true});
    }
    const edges=graphic.filter(e=>!predicateFilter || predicateFilter.includes(e.predicate))
        .map(fact=>{
            const {id,subject,object,predicate,origin,conditions,inherited}=fact;
            const verdict=evaluate(conditions);
            // The layout follows prerequisites towards applications. Never reverse the stored arrow.
            const order=web&&!inherited&&verdict==='met'?-(contactWeight(fact)?.direction||0):0;
            return {id,subject,object,predicate,origin,inherited,verdict,...(order?{order}:{})};
        });
    const predicates=[...new Set(graphic.map(e=>e.predicate))];
    const facts=[];
    for (const {id,subject,object,predicate,weight,confidence,conditions} of data.assertions) {
        if (subject!==object && (!predicateFilter||predicateFilter.includes(predicate)) && evaluate(conditions)==='met')
            facts.push({id,subject,object,predicate,weight,confidence});
    }
    if (discover) {
        check(nodes.some(n=>n.id===id),'Node unavailable');
        const exclusion=graphic.map(e=>[e.subject,e.object]);
        function report(view,query) {
            const snapshot=structure(view,facts);
            const {model}=snapshot;
            // Fresh authorization and the full two-way exclusion mask are required
            // independently of any previously cached structural result.
            const key=createHash('sha256').update(JSON.stringify([query,exclusion])).digest('hex');
            if (snapshot.last?.key!==key) snapshot.last={key,result:model.hypotheses(query,graphic)};
            const {result}=snapshot.last;
            const proofIds=new Set(result.items.flatMap(row=>row.examples.flatMap(w=>w.evidence)));
            const evidence=facts.filter(f=>proofIds.has(f.id));
            return {id,lens:view,total,local,observed:nodes.length,rounds:[0,...model.rounds],...result,evidence};
        }
        if (!compare) return report(lens,args);
        const {leftLens,rightLens,...rest}=args;
        const query={...rest,round:0,destinationRound:0};
        const left=report(leftLens,query);
        return compareHypotheses(left,leftLens===rightLens?left:report(rightLens,query));
    }
    const snapshot=structure(lens,facts);
    const {model}=snapshot;
    const auto=model.summary?.recommended??0;
    let {round=web?0:auto,destinationRound=round}=args;
    if (web&&args.autoScale) round=destinationRound=relief?0:auto;
    const extras=model.summary?{analysis:model.summary,peers:model.peers(id,limit)}:{};
    const rounds=[0,...model.rounds];
    if (web && (!rounds.includes(round)||!rounds.includes(destinationRound))) round=destinationRound=0;
    const outline=web&&!round&&!destinationRound&&!id ? {groups:[],flows:[]} : model.preview(round,destinationRound);
    const focal=outline.groups.filter(g=>g.members.includes(id));
    let suggestions=[];
    if (focal.length) {
        const predicted=model.predict(round,id,destinationRound).forecast().suggestions(limit);
        suggestions=predicted.slice(0,limit).map(row=>({...row,tied:predicted.length>limit &&
            Math.abs(row.probability-predicted[limit].probability)<1e-12}));
    }
    if (web) return {nodes,edges,predicates,rounds,round,destinationRound,lens,suggestions,total,local,...extras,
        companion:relief===true&&!round&&!destinationRound?(snapshot.upper??=companion(model)??null):undefined,
        groups:round||destinationRound?outline.groups:[],flows:round||destinationRound?outline.flows:[]};
    check(nodes.some(n=>n.id===id),'Node unavailable');
    const keys=new Set(focal.map(g=>g.id));
    const links=outline.flows.filter(f=>keys.has(f.from)||keys.has(f.to)).sort((a,b)=>b.count-a.count);
    const flows=links.slice(0,limit);
    const related=new Set([...keys,...flows.flatMap(f=>[f.from,f.to]),...focal.flatMap(g=>g.near?.map(r=>r.group)??[])]);
    return {rounds,round,destinationRound,lens,total,local,...extras,observed:nodes.length,groups:outline.groups.filter(g=>related.has(g.id)),
        flows,truncated:flows.length<links.length,suggestions};
}
const pendingLinks=`FROM kg_assertions a
    JOIN (${currentNodes}) s ON a.subject=s.id JOIN (${currentNodes}) t ON a.object=t.id
    JOIN kg_batches b ON b.batch=a.batch
    WHERE a.status='pending' AND s.status IN ('verified','pending') AND t.status IN ('verified','pending')`;
const pendingRemovals=`FROM kg_removals r JOIN kg_batches b ON b.batch=r.batch
    LEFT JOIN kg_assertions a ON r.type='removeLink' AND a.id=r.id AND a.status='verified' AND a.version=r.version
    JOIN (${currentNodes}) s ON s.id=CASE WHEN r.type='removeNode' THEN r.id ELSE a.subject END AND s.status='verified'
    LEFT JOIN (${currentNodes}) t ON t.id=a.object AND t.status='verified'
    WHERE r.decision IS NULL AND ((r.type='removeNode' AND s.version=r.version) OR (r.type='removeLink' AND t.id IS NOT NULL))`;
function proposals(owner,{offset,limit},compact=false) {
    const who=[owner.actor,+owner.canReview];
    const nodes=compact?`SELECT n.id,n.title,n.version,n.batch,b.origin FROM (${currentNodes}) n
        JOIN kg_batches b ON n.batch=b.batch `:summary;
    const items=all(nodes+`WHERE n.status='pending' AND (b.actor=? OR ?=1) ORDER BY n.batch,n.id`,who)
        .map(r=>({...(compact?r:unpack(r)),type:'node'}));
    const columns=compact?'a.id,a.subject,a.object,a.predicate,a.version,a.batch':'a.*';
    for (const r of all(`SELECT ${columns},b.origin,b.actor, CASE WHEN `+inheritedWhere+` THEN 1 ELSE 0 END inherited,
        s.title subjectTitle,t.title objectTitle ${pendingLinks} AND (b.actor=? OR ?=1)
        ORDER BY a.batch,a.id`,who)) {
        if(!compact)r.conditions=JSON.parse(r.conditions);
        items.push({...r,type:'assertion'});
    }
    for (const r of all(`SELECT e.batch,e.node id,n.title,e.version,n.version currentVersion,b.origin,b.actor FROM kg_edits e
        JOIN kg_batches b ON b.batch=e.batch JOIN (`+currentNodes+`) n ON e.node=n.id
        WHERE e.decision IS NULL AND (b.actor=? OR ?=1) ORDER BY e.batch`,who)) {
        items.push({...r,type:'edit'});
    }
    for(const r of all(`SELECT r.batch,r.id,r.version,r.type,r.reason,b.origin,b.actor,
        s.title,a.subject,a.object,a.predicate,s.title subjectTitle,t.title objectTitle
        ${pendingRemovals} AND (b.actor=? OR ?=1) ORDER BY r.batch`,who)){
        if(compact&&r.type==='removeNode')Object.assign(r,store.removalImpact(r.id));
        items.push(r);
    }
    if(compact)return items;
    return {...page(items,offset,limit),total:items.length};
}
function vocabulary() {
    const list={field:[],kind:[],tags:[]};
    const rows=all(`SELECT t.facet,t.value,count(n.id) count,
            count(n.id) FILTER (WHERE f.facet='field') primaryCount FROM kg_terms t
        LEFT JOIN kg_facets f ON f.facet IN (t.facet,CASE WHEN t.facet='field' THEN 'secondaryFields' END) AND f.value=t.value
        LEFT JOIN (`+currentNodes+`) n ON n.id=f.node AND n.status='verified'
        GROUP BY t.facet,t.value ORDER BY count DESC,t.value COLLATE NOCASE`);
    for (const {facet,value,count,primaryCount} of rows) list[facet].push(facet==='field'?{value,count,primaryCount}:{value,count});
    list.predicates=all(`SELECT a.predicate value,count(*) count FROM kg_assertions a
        JOIN (`+currentNodes+`) s ON s.id=a.subject AND s.status='verified'
        JOIN (`+currentNodes+`) t ON t.id=a.object AND t.status='verified'
        WHERE a.status='verified' GROUP BY a.predicate ORDER BY count DESC,a.predicate`);
    // Vocabulary defaults are virtual. Opening an empty library never creates facts or notes.
    const presets={
        kind:['Note','Definition','Theorem','Lemma','Proof','Application','Equation','Assumption','Method','Model','Example','Corollary','Conjecture'],
        predicates:['Uses','Requires','Derives','Defines','Instance of','Contradicts','Implies','Reduces to','Analogy','Premise','Example']
    };
    for (const [key,values] of Object.entries(presets)) for (const value of values) {
        if (!list[key].some(t=>t.value===value)) list[key].push({value,count:0,preset:true});
    }
    return list;
}

function prepare(name,args,owner) {
    const {id,requestId,title,markdown,field='Unfiled',kind='Note',tags=[],version,anchor,relation,basis}=args;
    identifier(requestId);
    identifier(id);
    const add={action:'add',parentNoteId:'root',nodes:[],assertions:[],publish:owner.canReview};
    if (name!=='link') {
        text(markdown,4000000);
        check(tags.length<=40);
        const node={id,title:text(title,200),markdown,facets:{field:[text(field)],kind:[text(kind)],tags:[...new Set(tags.map(t=>text(t,64)))]}};
        if (args.secondaryFields) node.facets.secondaryFields=args.secondaryFields.map(x=>text(x));
        if (name==='revise') return {action:'revise',node,version:count(version,1,1e9)};
        add.nodes.push(node);
    }
    const links=name==='link'?[args]:anchor?[{object:anchor,predicate:relation,basis}]:(args.links??[]);
    links.forEach(({object,predicate,basis,weight=1,confidence=1,conditions=[]},i)=>{
        context(conditions);
        const key=name==='link'?id:anchor?'from-'+id:'from-'+(i+1)+'-'+id;
        const edgeId=Array.from(key).length<=96?key:'from-'+createHash('sha256').update(key).digest('hex');
        add.assertions.push({id:edgeId,subject:name==='link'?args.subject:id,object:identifier(object),
            predicate:text(predicate,64),basis:text(basis,8000),weight,confidence,conditions});
    });
    return add;
}
function remove({requestId,targetType,id,version,reason,dryRun},owner) {
    const type=targetType==='node'?'removeNode':'removeLink';
    const target={id,targetType,version};
    if(dryRun){
        store.checkRemoval(type,id,version,scope());
        check(!one('SELECT 1 FROM kg_removals WHERE type=? AND id=? AND decision IS NULL',[type,id]),'Removal already pending');
        return {...target,status:'valid',persisted:false};
    }
    const prior=one('SELECT batch FROM kg_batches WHERE actor=? AND requestId=?',[owner.actor,requestId]);
    const batch=store.changeKnowledge(owner,requestId,{action:'propose-removal',type,id,version,reason},scope());
    const row=one('SELECT outcome FROM kg_removals WHERE batch=?',[batch]);
    return {...target,batch,status:row?(row.outcome??'pending'):'unavailable',replayed:!!prior};
}
function write(name,args,owner,newTags=[]) {
    const command=prepare(name,args,owner);
    const id=args.id;
    const prior=one('SELECT batch FROM kg_batches WHERE actor=? AND requestId=?',[owner.actor,args.requestId]);
    if (!prior||args.dryRun) {
        const facets=name==='revise'?command.node.facets:command.nodes[0]?.facets;
        if (facets) for (const [i,tag] of facets.tags.entries()) {
            if (!newTags.includes(tag)&&!one("SELECT 1 FROM kg_terms WHERE facet='tags' AND value=?",[tag]))
                throw Object.assign(Error('Unknown tag'),{field:'tags['+i+']'});
        }
        if (name==='revise') {
            check(current(id,humanVerified).version===args.version,'Revision conflict');
            check(!one('SELECT 1 FROM kg_statements WHERE node=?',[id]),'Statement version pinned');
        }
        if (name==='create') check(!one('SELECT 1 FROM kg_nodes WHERE id=?',[id]),'ID already exists');
        // Human writes publish immediately. Only a proposal can reference another draft by the same actor.
        function endpoint(id,field) {
            try { current(id,owner.canReview?humanVerified:owner); }
            catch(e) {
                if(e.message!=='Node unavailable')throw e;
                throw Object.assign(e,{field,expected:owner.canReview?'Reviewed node ID':
                    'Reviewed ID from search or your pending node ID from pending. Submit the node first.'});
            }
        }
        for (const [i,e] of (command.assertions??[]).entries()) {
            check(!one('SELECT 1 FROM kg_assertions WHERE id=?',[e.id]),'ID already exists');
            if (name==='link')endpoint(e.subject,'subject');
            endpoint(e.object,name==='link'?'object':args.anchor?'anchor':'links['+i+'].object');
        }
    }
    if (args.dryRun) return {id,status:'valid',persisted:false};
    const batch=store.changeKnowledge(owner,args.requestId,command,scope());
    return {id,batch,...(args.links?{linkIds:command.assertions.map(a=>a.id)}:{}),status:owner.canReview?'verified':'pending',replayed:!!prior};
}
function review({type,id,version,batch,accept,requestId,revoke=false}) {
    check(['node','assertion','edit'].includes(type) && typeof accept==='boolean');
    identifier(requestId);
    if (type==='edit') return store.changeKnowledge(human,requestId,{action:'decide-edit',proposal:count(batch,1,1e9),accept},scope());
    if (type==='assertion' && accept) {
        const edge=one('SELECT subject,object FROM kg_assertions WHERE id=?',[id]);
        check(edge,'Unavailable assertion');
        current(edge.subject,humanVerified);
        current(edge.object,humanVerified);
    }
    return store.changeKnowledge(human,requestId,{action:'review',decisions:[{kind:type,id:identifier(id),
        version:count(version,1,1e9),status:revoke?'revoked':accept?'verified':'rejected'}]},scope());
}
function history({id,revisionId}) {
    const node=current(id,humanVerified);
    const rows=all(`SELECT r.revisionId,r.title,r.utcDateCreated,b.origin,b.actor,e.priorFacets
        FROM kg_nodes n JOIN revisions r ON r.noteId=n.noteId JOIN blobs bl ON bl.blobId=r.blobId
        LEFT JOIN kg_edits e ON e.node=n.id AND e.prior=r.revisionId AND e.revisionId IS NOT NULL
        LEFT JOIN kg_edits edit ON edit.node=n.id AND edit.revisionId=r.revisionId
        JOIN kg_batches b ON b.batch=coalesce(edit.batch,n.batch)
        WHERE n.id=? AND r.isProtected=0 AND (n.revisionId=r.revisionId OR e.batch IS NOT NULL)
        ORDER BY r.utcDateCreated DESC,e.version DESC`,[id]);
    if (!revisionId) return rows.map(({priorFacets,...r})=>r);
    const row=rows.find(r=>r.revisionId===revisionId);
    check(row,'Revision unavailable');
    const facets=Object.create(null);
    for (const {facet,value} of JSON.parse(row.priorFacets??'[]')) (facets[facet]??=[]).push(value);
    const {markdown}=one('SELECT CAST(b.content AS TEXT) markdown FROM revisions r JOIN blobs b ON r.blobId=b.blobId WHERE revisionId=?',[revisionId]);
    return {...row,markdown,facets:row.priorFacets?facets:node.facets,id,version:node.version};
}

function importGraph({data,requestId},commit) {
    const {fresh,counts,conflicts,conflictCount}=planImport(data,all,currentNodes);
    if (!commit) return {counts,conflicts,conflictCount};
    check(!conflictCount,'Graph ID conflict');
    identifier(requestId);
    const {nodes,assertions,supports,terms}=fresh;
    const decisions=[['node',nodes],['assertion',assertions],['support',supports]]
        .flatMap(([kind,rows])=>rows.map(({id})=>({kind,id,version:1,status:'verified'})));
    // Nested changeKnowledge calls use SQLite savepoints. Publication and vocabulary commit together.
    try {
        db().transactional(()=>{
            if (decisions.length) {
                store.changeKnowledge({actor:'graph-transfer',origin:'imported',channel:'web',canReview:false},requestId,
                    {action:'add',parentNoteId:'root',nodes,assertions,supports},scope());
                store.changeKnowledge(human,requestId,{action:'review',decisions},scope());
            }
            for (const [i,{facet,value}] of terms.entries()) {
                if (!one('SELECT 1 FROM kg_terms WHERE facet=? AND value=?',[facet,value]))
                    store.changeKnowledge(human,requestId+'-term-'+i,{action:'term',facet,previous:'',value});
            }
        });
    } catch (e) {
        if (nodes.length) becca_loader.recoverFromRollback({isReloadForced:true});
        throw e;
    }
    return counts;
}
function run(name,args,owner) {
    if (owner.canReview) {
        if ((name==='create'||name==='revise')&&args.newTags) {
            const {newTags,...note}=args;
            validate(name,note,true);
            check(Array.isArray(newTags)&&newTags.every(tag=>note.tags?.includes(tag)&&!/[\u0000-\u001f]/.test(tag)),'Invalid term');
            return write(name,note,owner,newTags);
        }
        if (name==='databasePackage') return databasePackage(args,currentNodes);
        if (name==='summary') return current(args.id,humanVerified);
        if (name==='trashList') return all(`SELECT id,title,version FROM (${storedNodes}) WHERE status='trashed' ORDER BY title,id`);
        if (name==='fields') {
            const {id,version,field,secondaryFields,requestId}=args;
            validate('create',{id,field,secondaryFields,title:'Move',markdown:'Move',requestId});
            check(Array.isArray(secondaryFields),'Invalid fields');
            return store.changeKnowledge(owner,requestId,{action:'fields',id,version:count(version,1,1e9),
                field:text(field),secondaryFields:secondaryFields.map(v=>text(v))},scope());
        }
        if (['trash','restore','purge'].includes(name)) {
            check(Array.isArray(args.nodes)&&args.nodes.length>0);
            const nodes=args.nodes.map(({id,version})=>({id:identifier(id),version:count(version,1,1e9)}));
            return store.changeKnowledge(owner,identifier(args.requestId),{action:name,nodes},scope());
        }
        if (name==='exportGraph') return snapshot(all,currentNodes);
        if (name==='inspectGraph'||name==='importGraph') return importGraph(args,name==='importGraph');
        if (name==='graph') return graph(args,true);
        if (name==='term') {
            const {facet,previous='',value='',requestId}=args;
            check(['field','kind','tags'].includes(facet) && typeof previous==='string' && typeof value==='string');
            store.changeKnowledge(owner,identifier(requestId),{action:'term',facet,previous,value:value.trim()},scope());
            return vocabulary();
        }
        // The sidebar polls a count. Fetch the compact index only when the reviewer opens it.
        if (name==='pendingCount') return one(`SELECT
            (SELECT COUNT(*) FROM (${currentNodes}) WHERE status='pending') +
            (SELECT COUNT(*) ${pendingLinks}) +
            (SELECT COUNT(*) FROM kg_edits e JOIN (${currentNodes}) n ON e.node=n.id WHERE e.decision IS NULL) +
            (SELECT COUNT(*) ${pendingRemovals}) total`);
        if (name==='reviewQueue') return proposals(owner,{},true);
        if (name==='pendingLink') {
            const r=one(`SELECT a.basis,a.conditions,a.weight,a.confidence FROM kg_assertions a
                WHERE a.id=? AND a.version=? AND a.batch=? AND a.status='pending'`,[identifier(args.id),args.version,args.batch]);
            check(r,'Review conflict');
            return {...r,conditions:JSON.parse(r.conditions)};
        }
        if (name==='reviewMany') {
            const {requestId,accept}=args;
            check(typeof accept==='boolean'&&Array.isArray(args.items)&&args.items.length>0);
            const items=args.items.map(({type,id,batch,version,impact})=>{
                check(['node','assertion','edit','removeNode','removeLink'].includes(type));
                return {type,id:identifier(id),batch:count(batch,1,1e9),version:count(version,1,1e9),
                    ...(type==='removeNode'&&accept?{impact}: {})};
            });
            return store.changeKnowledge(human,identifier(requestId),{action:'review-selected',accept,items},scope());
        }
        if (name==='review') return review(args);
        if (name==='approveInherited') return approveInherited(args);
        if (name==='assertion') {
            const row=one('SELECT subject FROM kg_assertions WHERE id=?',[args.id]);
            const edge=row && nearby(row.subject,args.given,undefined,true).result.find(e=>e.id===args.id);
            check(edge,'Unavailable assertion');
            return edge;
        }
        if (name==='connections') {
            const {result,retained}=nearby(args.id,args.given,args.predicateFilter,true);
            return {...page(result,args.offset,100),total:result.length,retained};
        }
        if (name==='history') return history(args);
        if (name==='affected') {
            const {id,offset=0}=args;
            identifier(id);count(offset,0,1e9);
            const items=all(`SELECT a.id,a.subject,a.object,a.predicate,a.basis,a.status,a.conditions,
                s.title subjectTitle,t.title objectTitle,count(*) OVER() total
                FROM kg_assertions a JOIN (`+currentNodes+`) s ON s.id=a.subject JOIN (`+currentNodes+`) t ON t.id=a.object
                WHERE (a.subject=? OR a.object=?) AND a.status IN ('verified','pending')
                    AND s.status IN ('verified','pending') AND t.status IN ('verified','pending')
                ORDER BY a.status,a.id LIMIT 60 OFFSET ?`,[id,id,offset]);
            const total=items[0]?.total||0;
            return {items:items.map(r=>({...r,conditions:JSON.parse(r.conditions)})),total,next:total>offset+60?offset+60:null};
        }
        if (name==='proposal') {
            const r=one('SELECT proposal,node FROM kg_edits WHERE batch=? AND decision IS NULL',[args.batch]);
            check(r,'Review conflict');
            return {prior:read({id:r.node,limit:4000000},owner),draft:JSON.parse(r.proposal)};
        }
        if (name==='references') return all(`SELECT n.id,n.title FROM (`+currentNodes+`) n JOIN blobs b ON b.blobId=n.blobId
            WHERE n.status='verified' AND (instr(CAST(b.content AS TEXT),?) OR instr(CAST(b.content AS TEXT),?) OR
            instr(CAST(b.content AS TEXT),?)) LIMIT 100`,['[['+identifier(args.id)+']]','[['+args.id+'|','[['+args.id+'#']);
    }
    validate(name,args,owner.canReview);
    const {id,limit,offset,scale=2,given=[],predicateFilter,target,direction='both',depth=6}=args;
    switch (name) {
        case 'vocabulary': return vocabulary();
        case 'search': return search(args);
        case 'read': return read(args,owner);
        case 'neighbors': return page(nearby(id,given,predicateFilter),offset,limit);
        case 'path': {
            const data=store.readKnowledgeGraph(scope());
            const ids=data.nodes.map(n=>n.id);
            check(ids.includes(id)&&ids.includes(target),'Node unavailable');
            const facts=projectRelations(ids,data.assertions,predicateFilter??data.assertions.map(e=>e.predicate),given);
            const result=findPath(facts,id,target,direction,count(depth,1,24));
            if (!owner.canReview) return result;
            const pathIds=new Set([id,...result.path.map(h=>h.to)]);
            return {...result,nodes:data.nodes.filter(n=>pathIds.has(n.id)).map(({id,title,facets,origin})=>({id,title,facets,origin}))};
        }
        case 'suggest': {
            check(scale>=0 && scale<=12);
            return store.readKnowledgeNavigation(scope(),given,policy(predicateFilter)).discover([id],scale,count(limit??6));
        }
        case 'locate': return store.locateKnowledge(scope(),owner,id,view(args),{limit:count(limit??5),tolerance:.001,lens:args.lens});
        case 'observe': return graph(args);
        case 'hypotheses': return graph(args,owner.canReview,true);
        case 'compareHypotheses': return graph(args,false,true,true);
        case 'reason': return proofs(args);
        case 'pending': return proposals(owner,args);
        case 'remove': return remove(args,owner);
        case 'create': case 'link': case 'revise': return write(name,args,owner);
        default: throw Error('Unknown tool');
    }
}
export async function openLibrary(sample,fresh) {
    await initializeServerCore();
    if (fresh) await cls.init(()=>sql_init.createInitialDatabase(true,'en'));
    else if (!sql_init.isDbInitialized()) throw Error('Map database is incomplete');
    await becca_loader.beccaLoaded;
    store.initializeKnowledgeStore();
    if (sample && !one('SELECT 1 FROM kg_batches LIMIT 1')) cls.init(()=>{
        const add=example();
        const author={actor:'examples',origin:'imported',channel:'sample',canReview:false};
        store.changeKnowledge(author,'examples',add,scope());
        const decisions=[['node',add.nodes],['assertion',add.assertions],['support',add.supports]]
            .flatMap(([kind,items])=>items.map(({id})=>({id,kind,version:1,status:'verified'})));
        store.changeKnowledge({...human,actor:'sample-curator',channel:'sample'},'example-review',{action:'review',decisions},scope());
    });
    return (web,name,args)=>{
        let result;
        cls.init(()=>{ result=run(name,args,web?human:agent); });
        return result;
    };
}
