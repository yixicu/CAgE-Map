// Run on synthetic data only. No real configuration, library, HTTP or Trilium
// startup. The checked-in CLI, JSON-lines MCP, maps dispatcher, library and
// knowledge_queries.ts execute unmodified with isolated transport/SQL adapters.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {join,dirname,basename} from 'node:path';
import {pathToFileURL} from 'node:url';

const slot=basename(import.meta.filename)==='payload.mjs';
const root=slot?join(import.meta.dirname,'isolated'):join(import.meta.dirname,'..');
const web=join(root,'Main program','Web'), tests=join(root,'Test Scripts');
const coreRoot=join(root,'Main program','Knowledge');
const coreDir=join(coreRoot,'packages/trilium-core/src/services/knowledge');
const query=join(coreRoot,'apps/server/src/services/knowledge_queries.ts');
const docs=join(root,'Documentation');
const files=[
    ...['catalog','library','role-analogies','cluster-roles','kg','maps','knowledge-flow','knowledge-flow-reader'].map(s=>join(web,s+'.mjs')),
    join(tests,'knowledge-flow-product.test.mjs'),
    ...['affinity','coarsening','navigation','inference','relations','conditions'].map(s=>join(coreDir,s+'.ts')),
    query,join(docs,'AGENT.md'),join(tests,'staged.mjs'),
    join(tests,'knowledge-flow.test.mjs')
];
if (slot) {
    assert.equal(process.version,'v24.21.0');
    for (const file of files) {
        mkdirSync(dirname(file),{recursive:true});
        copyFileSync(join(import.meta.dirname,basename(file)),file);
    }
}
const sha=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const fingerprint=Object.fromEntries(files.map(file=>[basename(file),sha(file)]));
fingerprint['role-analogies.test.mjs']=sha(import.meta.filename);
const checks=[];
function pass(name) { checks.push(name);console.log('OK',name); }
const url=file=>pathToFileURL(file).href;
const webFile=name=>url(join(web,name+'.mjs'));
const ts=name=>url(join(coreDir,name+'.ts'));
const {validate,tools}=await import(webFile('catalog'));
const agent=readFileSync(join(docs,'AGENT.md'),'utf8');
const signatures=new Map([...agent.matchAll(/^\|\x60(\w+)\x60\|([^|]+)\|/gm)].map(([,n,s])=>[n,s]));
const originalTools=tools.filter(t=>t.name!=='knowledgeFlow');
assert.equal(originalTools.length,18);
assert.equal(tools.length,19);
assert.equal(new Set(tools.map(t=>t.name)).size,19);
assert.deepEqual([...signatures.keys()].sort(),tools.map(t=>t.name).sort());
for (const {name,inputSchema:s} of tools) {
    const [req,opt]=(signatures.get(name).split('\x60')[1]??'').split('[');
    const names=x=>x?.match(/[A-Za-z]+/g)?.sort()??[];
    assert.deepEqual(names(req),s.required.slice().sort(),name);
    assert.deepEqual(names(opt),Object.keys(s.properties).filter(k=>!s.required.includes(k)).sort(),name);
}
const current=tools.find(t=>t.name==='roleAnalogies');
assert.deepEqual(Object.keys(current.inputSchema.properties).sort(),['given','limit','predicateFilter']);
assert.deepEqual(originalTools.filter(t=>t!==current).map(t=>t.name),[
    'workspace','vocabulary','search','read','neighbors','path','suggest','observe','reason','hypotheses',
    'locate','pending','create','createMany','link','revise','remove']);
assert.throws(()=>validate('clusterGaps',{}));
for (const args of [{id:'x'},{method:'joint'},{audit:true},{allNodes:true},{budget:5},{side:'upstream'},
    {limit:0},{limit:6},{limit:2.2},{partition:'field'},{round:0},{partition:'whole'},{variant:'separate'},
    {given:[{name:'x',scope:'s',value:true,other:1}]},{predicateFilter:Array(65).fill('uses')}]) {
    for (const human of [false,true]) assert.throws(()=>validate('roleAnalogies',args,human));
}
assert.ok(readFileSync(join(tests,'staged.mjs'),'utf8').includes('tagReview?17:removals?16:15'));
pass('original 17 tools plus roleAnalogies and knowledgeFlow, 19 signatures, closed schema and historical counts');

const sql=new DatabaseSync(':memory:');
let activeSql=sql;
async function withFixture(db,fn) {
    activeSql=db;
    try { return await fn(); } finally { activeSql=sql; }
}
let writes=0,reads=0,rawReads=0;
let expectedSwitch;
function deny() {writes++;throw Error('Unexpected side effect');}
const database={
    transactional(fn) {
        const db=activeSql;
        db.exec('BEGIN');
        try {
            const value=fn();
            db.exec('COMMIT');
            return value;
        } catch (error) {db.exec('ROLLBACK');throw error;}
    },
    getRawRows(statement,params=[]) {
        assert.match(statement,/^\s*SELECT\b/i);
        reads++;rawReads++;
        const stmt=activeSql.prepare(statement);
        stmt.setReturnArrays(true);
        return stmt.all(...params);
    },
    getRows:(statement,params=[])=>{
        assert.match(statement,/^\s*SELECT\b/i);
        reads++;
        return activeSql.prepare(statement).all(...params);
    },
    getRowOrNull:(s,p)=>database.getRows(s,p)[0]??null,execute:deny
};
const registry={database,deny,saveCatalog:index=>{
    if (!expectedSwitch||index.active!==expectedSwitch) deny();
    expectedSwitch=undefined;
},becca:{getNote:id=>id==='note-invisible'?null:{getContent:deny}}};
globalThis.__roleFixture=registry;
class MemoryWorker extends EventEmitter {
    stdout={pipe(){}};
    constructor(url,{workerData}) {
        super();
        this.other=workerData.dir==='other';
        queueMicrotask(()=>this.emit('message',{ready:true}));
    }
    terminate() {}
    postMessage({seq,web,name,args}) {
        const prior=activeSql;
        try {
            if (this.other) activeSql=sql;
            const json=JSON.stringify(registry.dispatch(web,name,args));
            this.emit('message',{seq,result:{json}});
        } catch (e) {this.emit('message',{seq,error:e.message,field:e.field,expected:e.expected});}
        finally {activeSql=prior;}
    }
}
registry.Worker=MemoryWorker;
const aliases=new Map([
    ['@triliumnext/core',`export const {becca}=globalThis.__roleFixture;
        export const getSql=()=>globalThis.__roleFixture.database, becca_loader={beccaLoaded:Promise.resolve()},
            cls={init:fn=>fn()},sql_init={isDbInitialized:()=>true};`],
    ['core_init.ts','export const initializeServerCore=async()=>{}'],
    ['knowledge_store.ts',`export {readKnowledgeMap,readKnowledgeGraph} from '${url(query)}';
        export const initializeKnowledgeStore=()=>{},changeKnowledge=globalThis.__roleFixture.deny`],
    ['organization.ts','export const observeContacts=globalThis.__roleFixture.deny'],
    ['spatial.mjs','export const positionSpace=globalThis.__roleFixture.deny'],
    ['relief.mjs','export const flowDirections=globalThis.__roleFixture.deny'],
    ['sample.mjs','export const example=globalThis.__roleFixture.deny'],
    ['exchange.mjs','const f=globalThis.__roleFixture.deny;export {f as snapshot,f as planImport,f as databasePackage}'],
    ['runtime.mjs',`export const dir='fixture',library='test-fixture',
        config=()=>({url:'http://127.0.0.1:1',key:'test-only'});`],
    ['map-storage.mjs',`const f=globalThis.__roleFixture.deny;
        export const loadCatalog=()=>({active:'bound',maps:[{id:'bound',name:'Test'},{id:'other',name:'Other'}]}),base='test',
            location=m=>m.id,available=()=>true,saveCatalog=globalThis.__roleFixture.saveCatalog,
            parentFor=f,inventory=f,createFolder=f,copyMap=f,cleanFiles=f,legacy=f;`],
    ['node:worker_threads','export const {Worker}=globalThis.__roleFixture']
]);
const hooks=registerHooks({
    resolve(spec,ctx,next) {
        const result=url=>({url,shortCircuit:true});
        if (spec.endsWith('/src/index.ts')) spec='@triliumnext/core';
        const stub=aliases.get(spec)??aliases.get(spec.split('/').at(-1));
        if (stub) return result('data:text/javascript,'+encodeURIComponent(stub));
        if (spec.endsWith('knowledge_queries.ts')) return result(url(query));
        if ((spec.includes('/services/knowledge/')||spec.startsWith('./')) && /\.(js|ts)$/.test(spec)) {
            return result(ts(spec.split('/').at(-1).replace(/\.(js|ts)$/,'')));
        }
        return next(spec,ctx);
    }
});
const {context}=await import(ts('conditions'));
const {contactWeight}=await import(ts('affinity'));
const core={context,contactWeight};
const {findRoleAnalogies}=await import(webFile('cluster-roles'));
const {roleAnalogies,readRoleAnalogies}=await import(webFile('role-analogies'));
const run=(g,args={})=>roleAnalogies(g,args,core);
function fixture(prefix='',blank=true) {
    const nodes=[],assertions=[];
    function node(area) {
        const id=prefix+'n'+nodes.length;
        nodes.push({id,facets:{field:[prefix+area],secondaryFields:['ignored']}});
        return id;
    }
    const link=(a,b)=>assertions.push({id:prefix+'e'+assertions.length,subject:a,object:b,predicate:'derives',conditions:[]});
    const p=node('P'),q=node('Q'),r=node('R');
    for (let i=0;i<3;i++) {
        const a=node('A'+i),b=node('B'+i),c=node('C'+i);
        link(p,a);link(b,q);link(c,r);
        if (blank&&i===2) continue;
        const x=node('M'+i),y=node('M'+i),z=node('M'+i);
        link(a,x);link(x,y);link(y,z);link(z,b);link(z,c);
    }
    return {nodes,assertions};
}
const raw=fixture(), known={scope:'s',name:'on',value:true};
function checkEvidence(result,g) {
    const ids=new Map(result.evidence.map(e=>[e.id,e]));
    const facts=new Map(g.assertions.map(e=>[e.id,e]));
    const refs=new Set();
    for (const e of ids.values()) {
        const f=facts.get(e.id);
        assert.equal(e.subject,f.subject);assert.equal(e.object,f.object);
        const order=contactWeight(f).direction;
        assert.deepEqual([e.from,e.to],order===1?[f.object,f.subject]:[f.subject,f.object]);
    }
    function path(list) {
        assert.ok(list.length);
        const ns=[ids.get(list[0]).from];
        for (const id of list) {
            const e=ids.get(id);
            assert.equal(e.from,ns.at(-1));ns.push(e.to);
        }
        return ns;
    }
    for (const x of result.items) {
        assert.equal(x.witnesses.length,2);
        assert.notEqual(x.witnesses[0].middle,x.witnesses[1].middle);
        const areas=new Set();
        for (const w of x.witnesses) {
            for (const region of [w.middle,...w.left.map(p=>p.region),...w.right.map(p=>p.region)]) {
                assert.ok(!areas.has(region));areas.add(region);
            }
            for (const side of ['left','right']) assert.deepEqual(
                w[side].map(p=>p.role).sort(),x.environment[side].map(p=>p.role).sort());
            assert.equal(w.paths.length,x.pairs.length);
            for (const p of w.paths) {
                const ns=path(p.path);
                assert.equal(ns[0],p.from);assert.equal(ns.at(-1),p.to);
                assert.ok(ns.includes(w.center));
                assert.ok(ns.slice(1,-1).every(n=>w.component.includes(n)));
                assert.equal(w.left.find(e=>e.region===p.upstream).port,p.from);
                assert.equal(w.right.find(e=>e.region===p.downstream).port,p.to);
            }
            w.evidence.forEach(id=>assert.ok(ids.has(id)));
        }
        for (const part of [x.environment,...x.witnesses]) {
            for (const side of ['left','right']) for (const p of part[side]) {
                const ns=path(p.path);
                assert.equal(side==='left'?ns.at(-1):ns[0],p.port);
                for (const id of p.extension) assert.ok(ids.has(id));
            }
        }
        for (const p of x.pairs) {
            p.evidence.forEach(id=>assert.ok(ids.has(id)));
            if (p.direct) assert.ok(ids.has(p.directEdge));
            if (p.route&&!p.route.omitted) path(p.route.path);
        }
        x.evidence.forEach(id=>refs.add(id));
    }
    assert.deepEqual(new Set(ids.keys()),refs);
    assert.ok(Buffer.byteLength(JSON.stringify(result))<=result.limits.responseBytes);
}

const before=JSON.stringify(raw), sample=run(raw);
assert.equal(JSON.stringify(raw),before);
assert.equal(sample.items.length,1);
assert.deepEqual(sample.items[0].upstream,['A2']);
assert.deepEqual(sample.items[0].downstream,['B2','C2']);
assert.equal(sample.items[0].score,7);
assert.equal(sample.partition.by,'field');
assert.equal(sample.partition.regions,14);
assert.deepEqual(Object.keys(sample).sort(),['candidates','evidence','items','limit','limited','limits',
    'notes','partition','reason','scope','tied','tiedFirst','truncated']);
assert.deepEqual(sample.items[0].support.shape,[1,2]);
assert.ok(sample.items[0].pairs.every(p=>p.route===null && !p.direct));
// Natural gaps in the example need no deletion. Erasing the final middle
// from a second history yields exactly the same visible rows and answer.
const full=fixture('',false);
const visible=new Set(raw.nodes.map(n=>n.id));
const erased={nodes:full.nodes.filter(n=>visible.has(n.id)),
    assertions:full.assertions.filter(e=>visible.has(e.subject)&&visible.has(e.object))};
assert.deepEqual(erased,raw);
assert.deepEqual(run(erased),sample);
assert.ok(sample.notes.some(n=>n.includes('天然留空')));
checkEvidence(sample,raw);
assert.equal(run(fixture('',false)).items.length,0);
const doubled=fixture('x');
const two={nodes:[...doubled.nodes,...raw.nodes],assertions:[...raw.assertions,...doubled.assertions]};
const ties=run(two,{limit:1});
assert.ok(ties.tied && ties.truncated && !ties.items.length);
assert.equal(ties.reason,'tie');assert.equal(ties.tiedFirst,true);assert.deepEqual(ties.evidence,[]);
assert.deepEqual(run(two).items.map(i=>i.rank),[1,1]);
const long=Array.from({length:5},(_,i)=>fixture('跨'.repeat(72)+i));
const crowded={nodes:long.flatMap(x=>x.nodes),assertions:long.flatMap(x=>x.assertions)};
const capped=run(crowded);
assert.equal(capped.reason,'responseLimit');
assert.ok(capped.limited && capped.tied && !capped.items.length);
checkEvidence(capped,crowded);
const ambiguous=structuredClone(raw);
ambiguous.nodes.push({id:'extra',facets:{field:['extra']}});
ambiguous.assertions.push({...raw.assertions[0],id:'extra-link',object:'extra'});
assert.equal(run(ambiguous).reason,'unmatchedOrAmbiguous');
const lookup=(g,area)=>g.nodes.find(n=>n.facets.field[0]===area).id;
function arc(g,subject,object,predicate='derives',other={}) {
    g.assertions.push({subject,object,predicate,conditions:[],id:'edge'+g.assertions.length,...other});
}
for (const length of [1,14]) {
    const g=fixture(), a=lookup(g,'A2'), b=lookup(g,'B2');
    arc(g,a,b);arc(g,b,a,'uses');
    let x=a;
    for (let i=0;i<length;i++) {
        const id='pass'+i;
        g.nodes.push({id,facets:{field:['pass']}});
        arc(g,x,id);x=id;
    }
    arc(g,x,b);
    const result=run(g), p=result.items[0].pairs.find(p=>p.downstream==='B2');
    assert.equal(p.directCount,1);assert.equal(p.directAssertions,2);
    assert.equal(p.route.length,length+1);assert.equal(p.route.omitted,length>12);
    if (length>12) assert.equal(p.route.path,undefined);
    checkEvidence(result,g);
}
pass('joint evidence, natural blank, ties, ambiguity and short/omitted bypasses');

const topology={
    nodes:raw.nodes.map(n=>({id:n.id,region:n.facets.field[0]})),
    edges:raw.assertions.map(({id,subject:from,object:to})=>({id,from,to}))
};
const original=findRoleAnalogies(topology);
assert.equal(original.items.length,1);
assert.equal(findRoleAnalogies(topology,{budget:original.visits-1}).reason,'work');
assert.deepEqual(findRoleAnalogies(topology,{budget:original.visits}),original);
assert.throws(()=>findRoleAnalogies(topology,{variant:'separate'}));
assert.throws(()=>findRoleAnalogies(topology,{limit:6}));
assert.equal(findRoleAnalogies({nodes:Array(50001),edges:[]}).reason,'input');
assert.throws(()=>findRoleAnalogies({...topology,nodes:[...topology.nodes,topology.nodes[0]]}));
const inverse=e=>({...e,from:e.to,to:e.from});
const reverse=findRoleAnalogies({...topology,edges:topology.edges.map(inverse)}).items[0];
assert.deepEqual(reverse.upstream,['B2','C2']);assert.deepEqual(reverse.downstream,['A2']);
assert.equal(reverse.score,7);
const mid=topology.edges.find(e=>e.id==='e4');
for (const edges of [
    topology.edges.filter(e=>e!==mid),
    topology.edges.map(e=>e===mid?inverse(e):e),
    [...topology.edges,{...inverse(mid),id:'back'}]
]) assert.deepEqual(findRoleAnalogies({...topology,edges}).items,[]);
for (const [from,to] of [['M0','M1'],['A0','A1']]) {
    const nodes=topology.nodes.map(n=>n.region===from?{...n,region:to}:n);
    assert.deepEqual(findRoleAnalogies({nodes,edges:topology.edges}).items,[]);
}
const shuffled={nodes:topology.nodes.toReversed(),edges:topology.edges.toReversed()};
assert.deepEqual(findRoleAnalogies(shuffled),original);
const duplicate=[...topology.edges,{...mid,id:'z'},{...mid,id:'loop',to:mid.from}];
assert.deepEqual(findRoleAnalogies({...topology,edges:duplicate}).items,original.items);
const rename=new Map(topology.nodes.map((n,i)=>[n.id,'rev'+(100-i)]));
const relabeled=findRoleAnalogies({
    nodes:shuffled.nodes.map(n=>({id:rename.get(n.id),region:'r.'+n.region})),
    edges:shuffled.edges.map((e,i)=>({id:'z'+i,from:rename.get(e.from),to:rename.get(e.to)}))
});
assert.equal(relabeled.items[0].score,7);
assert.deepEqual(relabeled.items[0].downstream,['r.B2','r.C2']);
// Enter the upstream field at a different node. Only a real local edge
// to the port can preserve the role on both demonstrations.
const local=fixture();
for (const i of [0,1,2]) {
    const field='A'+i, port=lookup(local,field), entry='entry'+i;
    local.nodes.push({id:entry,facets:{field:[field]}});
    local.assertions.find(f=>f.object===port).object=entry;
    arc(local,entry,port);
}
const linked=run(local);
assert.equal(linked.items[0].environment.left[0].localSteps,1);
checkEvidence(linked,local);
local.assertions.pop();
assert.equal(run(local).items.length,0);
const served=fixture();
for (const end of ['B2','C2']) {
    const id='via'+end;
    served.nodes.push({id,facets:{field:[id]}});
    arc(served,lookup(served,'A2'),id);arc(served,id,lookup(served,end));
}
assert.equal(run(served).reason,'alreadyServed');
pass('disjoint templates, reachable direction, cycles, reorder, relabel, bypass veto and work cap');

const tiny=()=>({nodes:['a','b','c'].map(id=>({id,facets:{field:[id]}})),assertions:[]});
const g=tiny();
arc(g,'b','a','uses');arc(g,'a','b','implies');
arc(g,'a','c','uses');arc(g,'a','c','defines');
arc(g,'b','c','unknown');arc(g,'b','b');
for (const extra of [{confidence:0},{weight:0},{inherited:true},{status:'pending'},{evidence:'stale'},
    {review:'rejected'},{conditions:[known]}]) arc(g,'b','c','derives',extra);
arc(g,'b','c','contradicts');
const filtered=run(g);
assert.equal(filtered.scope.edges,1);assert.equal(filtered.scope.opposingPairs,1);
assert.deepEqual(filtered.evidence,[]);
assert.equal(filtered.reason,'noTemplate');
const oriented=fixture(), e=oriented.assertions[0];
[e.subject,e.object]=[e.object,e.subject];
e.predicate='uses';
arc(oriented,e.object,e.subject,'implies');
const orientedAnswer=run(oriented);
checkEvidence(orientedAnswer,oriented);
const direction=orientedAnswer.evidence.find(x=>x.id===e.id);
assert.equal(direction.parallelCount,2);
assert.equal(direction.subject,e.subject);assert.equal(direction.from,e.object);
assert.equal(direction.to,e.subject);
assert.equal(run(g,{given:[known]}).scope.edges,2);
assert.equal(run(g,{given:[{...known,value:false}]}).scope.edges,1);
assert.equal(run(g,{predicateFilter:['defines']}).scope.edges,1);
assert.equal(run(g,{predicateFilter:[]}).scope.active,0);
assert.throws(()=>run(g,{given:[known,{...known,value:false}]}),/Contradictory/);
for (const n of g.nodes) Object.defineProperty(n,'title',{get:deny});
for (const e of g.assertions) Object.defineProperty(e,'basis',{get:deny});
assert.deepEqual(run(g),filtered);
for (const field of [undefined,[],['Unfiled']]) {
    const t=fixture();
    t.nodes.find(n=>n.facets.field[0]==='A2').facets=field===undefined?{}:{field};
    assert.deepEqual(run(t).items[0].upstream,['Unfiled']);
}
for (const field of [null,'x',['x','y'],[''],[1]]) {
    const t=tiny();arc(t,'a','b');t.nodes[0].facets={field};
    assert.throws(()=>run(t),/primary field/);
}
for (const t of [{nodes:[],assertions:[]},tiny()]) {
    const result=run(t);
    assert.equal(result.scope.active,0);
    assert.equal(result.reason,'noTemplate');
    assert.deepEqual(result.items,[]);assert.deepEqual(result.evidence,[]);
}
const big={nodes:Array.from({length:1201},(_,i)=>({id:'t'+i,facets:{field:['g'+i]}})),assertions:[]};
for (let i=1;i<big.nodes.length;i++) arc(big,'t0','t'+i);
assert.equal(run(big).reason,'regionLimit');
for (const n of big.nodes) n.facets.field=['one'];
assert.equal(run(big).scope.active,1201);
assert.equal(readRoleAnalogies({},{one:()=>({nodes:12001,assertions:0}),scope:deny}).reason,'inputLimit');
assert.equal(run({nodes:[],assertions:new Array(60001)}).reason,'inputLimit');
pass('authorization projection, predicate and conditions, conflicts, legacy fields, empty input and guards');

sql.exec(`
CREATE TABLE kg_nodes(id TEXT PRIMARY KEY,noteId TEXT,revisionId TEXT,blobId TEXT,status TEXT,version INTEGER,batch INTEGER);
CREATE TABLE notes(noteId TEXT,title TEXT,blobId TEXT,isDeleted INTEGER,isProtected INTEGER,type TEXT,mime TEXT);
CREATE TABLE blobs(blobId TEXT,content BLOB);
CREATE TABLE revisions(revisionId TEXT,noteId TEXT,blobId TEXT,isProtected INTEGER,type TEXT,mime TEXT);
CREATE TABLE kg_batches(batch INTEGER,origin TEXT,createdAt TEXT);
CREATE TABLE kg_edits(node TEXT,revisionId TEXT,batch INTEGER);
CREATE TABLE kg_facets(node TEXT,facet TEXT,value TEXT);
CREATE TABLE kg_assertions(id TEXT,subject TEXT,object TEXT,predicate TEXT,weight REAL,confidence REAL,conditions TEXT,
    status TEXT,batch INTEGER,version INTEGER,basis TEXT);
INSERT INTO kg_batches VALUES(1,'human','test');
`);
const live=fixture();
live.assertions[0].conditions=[known];
const bad=['pending','trash','stale','hidden','deleted','protected','invisible','noBlob'];
for (const id of bad) {
    live.nodes.push({id,facets:{field:['private']}});
    arc(live,id,live.nodes[0].id);arc(live,live.nodes[0].id,id);
}
arc(live,live.nodes[0].id,live.nodes[1].id,'derives',{status:'pending'});
arc(live,live.nodes[0].id,live.nodes[1].id,'derives',{status:'revoked'});
for (const {id,facets} of live.nodes) {
    const note='note-'+id, rev='r-'+id, blob='b-'+id;
    const state=id==='pending'?'pending':id==='trash'?'trashed':'verified';
    sql.prepare('INSERT INTO kg_nodes VALUES(?,?,?,?,?,1,1)').run(id,note,rev,blob,state);
    sql.prepare("INSERT INTO notes VALUES(?,'TITLE_SENTINEL',?,?,?,'text','text/plain')")
        .run(note,blob,+(id==='deleted'),+(id==='hidden'));
    if (id!=='noBlob') sql.prepare("INSERT INTO blobs VALUES(?,'BODY_SENTINEL')").run(blob);
    sql.prepare("INSERT INTO revisions VALUES(?,?,?,?,'text','text/plain')")
        .run(rev,note,id==='stale'?'wrong':blob,+(id==='protected'));
    sql.prepare("INSERT INTO kg_facets VALUES(?,'field',?)").run(id,facets.field[0]);
}
for (const e of live.assertions) sql.prepare("INSERT INTO kg_assertions VALUES(?,?,?,?,1,1,?,?,1,1,'BASIS_SENTINEL')")
    .run(e.id,e.subject,e.object,e.predicate,JSON.stringify(e.conditions),e.status??'verified');
sql.exec('PRAGMA query_only=ON');
const changes=()=>sql.prepare('SELECT total_changes() n').get().n;
const startChanges=changes();
const {openLibrary}=await import(webFile('library'));
registry.dispatch=await openLibrary(false,false);
const ask=(name,args)=>registry.dispatch(false,name,args);
const previous=ask('search',{field:'A2'});
assert.equal(previous.items.length,1);
const actual=ask('roleAnalogies',{given:[known]});
assert.equal(actual.scope.nodes,raw.nodes.length);
assert.equal(actual.scope.assertions,raw.assertions.length);
assert.equal(actual.scope.edges,raw.assertions.length);
assert.equal(ask('roleAnalogies',{}).scope.edges,raw.assertions.length-1);
assert.equal(ask('roleAnalogies',{given:[known],predicateFilter:['uses']}).scope.edges,0);
assert.equal(actual.items.length,1);
assert.doesNotMatch(JSON.stringify(actual),/SENTINEL|private|invisible|revisionId/);
assert.deepEqual(ask('search',{field:'A2'}),previous);
assert.deepEqual(registry.dispatch(true,'roleAnalogies',{given:[known]}),actual);
checkEvidence(actual,live);
const queries=await import(url(query));
const subset=queries.readKnowledgeMap(new Set(['note-n0','note-n3']));
assert.equal(subset.nodes.length,2);
const localScope=new Set(['note-n0','note-n3']);
const wholeGraph=queries.readKnowledgeGraph(localScope);
assert.deepEqual(wholeGraph.nodes,subset.nodes);
assert.deepEqual(wholeGraph.assertions.map(e=>e.id),subset.assertions.map(e=>e.id));
const localGraph=queries.readKnowledgeGraph(localScope,'n0');
assert.deepEqual(localGraph.nodes,subset.nodes);
assert.deepEqual(localGraph.assertions.map(e=>e.id),subset.assertions.map(e=>e.id));
localScope.delete('note-n0');
assert.deepEqual(queries.readKnowledgeGraph(localScope,'n0'),{nodes:[],assertions:[]});
assert.equal(run(subset,{given:[known]}).scope.edges,1);
pass('real SQLite current/visible query and library dispatch, scope subset and unchanged search');

// Real map binding and real kg.mjs command/stdio parsing. Replace the
// transport, worker and configuration in this process only. No listeners.
const {openMaps}=await import(webFile('maps'));
const dispatch=await openMaps('unused');
const originalFetch=globalThis.fetch;
let calls=0, seq=0;
globalThis.fetch=async (url,init)=>{
    calls++;
    assert.equal(url,'http://127.0.0.1:1/tools');
    assert.equal(init.headers.authorization,'Bearer test-only');
    const {mapId,name,args}=JSON.parse(init.body);
    try {
        const value=await dispatch(false,name,args,mapId);
        return {ok:true,json:async()=>({result:value.json===undefined?value:JSON.parse(value.json)})};
    } catch (e) {return {ok:false,json:async()=>({error:e.message,field:e.field,expected:e.expected})};}
};
async function cli(argv,lines=[]) {
    const old=process.argv, write=process.stdout.write, stdin=Object.getOwnPropertyDescriptor(process,'stdin');
    const code=process.exitCode;
    let stdout='';
    try {
        const input=lines.map((x,i)=>JSON.stringify({jsonrpc:'2.0',id:i,...x})).join('\n')+'\n';
        Object.defineProperty(process,'stdin',{configurable:true,value:Readable.from([Buffer.from(input)])});
        process.stdout.write=chunk=>{stdout+=chunk;return true;};
        process.argv=[process.execPath,'kg.mjs',...argv];
        process.exitCode=0;
        await import(webFile('kg')+'?test='+(++seq));
        return {code:process.exitCode,output:stdout.trim().split('\n').map(s=>JSON.parse(s))};
    } finally {
        process.argv=old;
        process.exitCode=code;
        process.stdout.write=write;
        Object.defineProperty(process,'stdin',stdin);
    }
}
const bound=['--map','bound'];
const active=await cli([...bound,'workspace']);
assert.equal(active.output[0].matched,true);
const mismatch=await cli(['--map','wrong','roleAnalogies']);
assert.equal(mismatch.code,1);assert.equal(mismatch.output[0].error,'Active map changed');
const command=await cli([...bound,'roleAnalogies','--given',JSON.stringify([known])]);
assert.equal(command.code,0);
assert.deepEqual(command.output[0],JSON.parse(JSON.stringify(actual)));
const argsBefore=calls;
assert.equal((await cli([...bound,'roleAnalogies','--audit','true'])).code,1);
assert.equal((await cli([...bound,'clusterGaps'])).code,1);
assert.equal((await cli([...bound,'roleAnalogies','--partition','whole'])).code,1);
assert.equal((await cli([...bound,'roleAnalogies','--round','0'])).code,1);
assert.equal(calls,argsBefore);
const rpc=await cli([...bound,'mcp'],[
    {method:'initialize',params:{protocolVersion:'2025-06-18'}},{method:'tools/list'},
    {method:'tools/call',params:{name:'workspace'}},
    {method:'tools/call',params:{name:'roleAnalogies',arguments:{given:[known]}}},
    {method:'tools/call',params:{name:'roleAnalogies',arguments:{limit:9}}},
    {method:'tools/call',params:{name:'roleAnalogies',arguments:{partition:'whole'}}},
    {method:'tools/call',params:{name:'roleAnalogies',arguments:{round:0}}},
    {method:'tools/call',params:{name:'clusterGaps',arguments:{}}},
    {method:'tools/call',params:{name:'search',arguments:{field:'A2'}}}
]);
assert.equal(rpc.code,0);
const [hello,list,binding,analogy,error,partition,round,removed,oldSearch]=rpc.output.map(m=>m.result);
const content=x=>JSON.parse(x.content[0].text);
assert.equal(hello.protocolVersion,'2025-06-18');
assert.deepEqual(list.tools,JSON.parse(JSON.stringify(tools)));
assert.equal(content(binding).matched,true);
assert.deepEqual(content(analogy),command.output[0]);
assert.equal(error.isError,true);
for (const invalid of [partition,round,removed]) assert.equal(invalid.isError,true);
assert.deepEqual(content(oldSearch),JSON.parse(JSON.stringify(previous)));
const {checkFlow}=await import(url(join(tests,'knowledge-flow-product.test.mjs')));
assert.equal(rawReads,0);
async function switchFixture(from,id) {
    expectedSwitch=id;
    const status=await dispatch(true,'switchMap',{id},from);
    assert.equal(status.active,id);
    assert.equal(expectedSwitch,undefined);
}
const flow=await checkFlow({sql,withFixture,ask,core,queries,cli,dispatch,pass,known,
    readCount:()=>reads,rawCount:()=>rawReads,switchFixture});
const beforeLegacy=rawReads;
assert.deepEqual(ask('search',{field:'A2'}),previous);
assert.deepEqual(ask('roleAnalogies',{given:[known]}),actual);
assert.equal(rawReads,beforeLegacy);
assert.equal(changes(),startChanges);
assert.equal(writes,0);
globalThis.fetch=originalFetch;
hooks.deregister();
delete globalThis.__roleFixture;
sql.close();
pass('CLI and MCP text round trips, actual map-ID guard, unchanged SQL and zero write calls');
const {report:regression}=await import(url(join(tests,'knowledge-flow.test.mjs')));
pass('regular seven-view regressions using the local Knowledge overlay');
const report={node:process.version,tree:'release',fingerprint,checks,flow,regressions:regression.checks,
    peakKiB:process.resourceUsage().maxRSS,
    tools:tools.map(t=>t.name),calls,reads,rawReads,writes,items:actual.items.length,
    responseBytes:Buffer.byteLength(JSON.stringify(actual)),
    sample:actual,
    adaptation:'In-process transport and worker, synthetic configuration, query-only SQLite memory DB. No running application or real library.'};
if (slot) writeFileSync('artifacts/product.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({checks:checks.length,tree:report.tree,tools:tools.length,calls,reads,writes,
    items:report.items,bytes:report.responseBytes}));
