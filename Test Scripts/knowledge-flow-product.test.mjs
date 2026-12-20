// Invoked by role-analogies.test.mjs in its memory-only library and MCP
// fixture. Never starts a server or opens an existing map.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {knowledgeFlow} from '../Main program/Web/knowledge-flow.mjs';
import {readKnowledgeFlow} from '../Main program/Web/knowledge-flow-reader.mjs';
import {tools,validate} from '../Main program/Web/catalog.mjs';

const tool='knowledgeFlow';
const json=value=>JSON.parse(JSON.stringify(value));
const knownField='基础🌊';
const pair={view:'pair',fromField:knownField,toField:'应用'};
const changes=db=>db.prepare('SELECT total_changes() AS n').get().n;
function scope(db) {
    return new Set(['root',...db.prepare('SELECT noteId FROM kg_nodes').all().map(n=>n.noteId)]);
}

// Copy only the fixture schema. Build and seal each new database before
// exposing it to the read-only production queries.
async function fixture(sql,withFixture,seed,test) {
    const db=new DatabaseSync(':memory:');
    try {
        for (const row of sql.prepare("SELECT sql FROM sqlite_schema WHERE type='table'").all()) db.exec(row.sql);
        db.exec(`CREATE INDEX facet_node ON kg_facets(node,facet,value);
            CREATE INDEX note_id ON notes(noteId);
            CREATE INDEX rev_id ON revisions(revisionId);
            CREATE INDEX blob_id ON blobs(blobId);
            CREATE INDEX link_subject ON kg_assertions(subject);
            BEGIN;
            INSERT INTO kg_batches VALUES(1,'human','fixture');`);
        const node=db.prepare("INSERT INTO kg_nodes VALUES(?,?,?,?,'verified',1,1)");
        const notes=db.prepare("INSERT INTO notes VALUES(?,'TITLE_SENTINEL',?,0,0,'text','text/plain')");
        const revision=db.prepare("INSERT INTO revisions VALUES(?,?,?,0,'text','text/plain')");
        const blob=db.prepare("INSERT INTO blobs VALUES(?,'BODY_SENTINEL')");
        const facet=db.prepare("INSERT INTO kg_facets VALUES(?,'field',?)");
        const edge=db.prepare("INSERT INTO kg_assertions VALUES(?,?,?,?,1,1,?,'verified',1,1,'BASIS_SENTINEL')");
        seed((id,field)=>{
            const n='n'+id,r='r'+id,b='b'+id;
            node.run(id,n,r,b);notes.run(n,b);revision.run(r,n,b);blob.run(b);
            if (field) facet.run(id,field);
        },(id,s,t,p='derives',terms=[])=>edge.run(id,s,t,p,JSON.stringify(terms)),db);
        db.exec('COMMIT; PRAGMA query_only=ON');
        const before=changes(db);
        const result=await withFixture(db,()=>test(db));
        assert.equal(changes(db),before);
        return result;
    } finally {db.close();}
}

function validateRequests(core) {
    const spec=tools.find(t=>t.name===tool).inputSchema;
    assert.equal(spec.additionalProperties,false);
    assert.deepEqual(spec.properties.view.enum,['overview','pair','field','peers','transfer','bridges','reach']);
    assert.equal(spec.properties.limit.maximum,200);
    assert.equal(spec.properties.limit.default,50);
    assert.equal(spec.properties.includeReach.type,'boolean');
    const empty={nodes:[],assertions:[]};
    const term={scope:'a',name:'b',value:true};
    const invalid=[null,[],{view:'__proto__'},{view:'hidden'},{id:'x'},{round:1},{allNodes:true},
        {view:'pair',fromField:'x'},{...pair,field:'x'},{...pair,partner:'x'},{...pair,side:'upstream'},
        {...pair,viaField:'x'},{...pair,fromField:' '},{...pair,toField:'水'.repeat(121)},
        {...pair,includeReach:0},{...pair,includeReach:'false'},{...pair,includeReach:null},
        {...pair,includeReach:true,toField:knownField},{includeReach:false},{view:'bridges',includeReach:true},
        {...pair,view:'transfer',includeReach:false},{view:'field',field:'x',includeReach:true},
        ...['reach','peers'].map(view=>({view,field:'x',side:'upstream',includeReach:false})),
        {view:'field'},{view:'field',field:'a',side:'both'},{view:'field',field:'a',partner:'b'},
        {view:'bridges',field:'x',side:'upstream'},{view:'bridges',fromField:'x'},
        {view:'peers',field:'a'},{view:'peers',field:'a',side:'upstream',partner:'b'},
        {view:'reach',field:'x',side:'downstream',partner:'x'},{view:'reach',side:'downstream'},
        {...pair,view:'transfer',toField:knownField},{...pair,view:'transfer',viaField:'应用'},
        {field:'x'},{partner:'x'},{offset:1e9+1},{offset:-1},{limit:0},{limit:201},{limit:1.2},
        {predicateFilter:['']},{predicateFilter:['a'.repeat(65)]},{predicateFilter:Array(65).fill('uses')},
        {given:[{...term,audit:true}]},{given:[{...term,unit:'K'}]},{given:Array(65).fill(term)},
        {given:[{scope:'a',name:'b',unit:'K',min:3,max:3,openMin:true}]},
        {given:[{...term,name:'n'.repeat(65536)}]}];
    let consulted=0;
    const deny=()=>{consulted++;throw Error('Access before validation');};
    const deps={one:deny,readKnowledgeFlowSnapshot:deny,scope:deny,...core};
    for (const args of invalid) {
        for (const human of [false,true]) assert.throws(()=>validate(tool,args,human));
        assert.throws(()=>knowledgeFlow(empty,args,core));
        assert.throws(()=>readKnowledgeFlow(args,deps));
    }
    assert.throws(()=>readKnowledgeFlow({given:[term,{...term,value:false}]},deps),/Contradictory/);
    for (const size of [{nodes:12001,assertions:1},{nodes:0,assertions:60001}]) {
        assert.deepEqual(readKnowledgeFlow(pair,{...deps,one:()=>size}),{
            view:'pair',limited:true,reason:'inputLimit',items:[],truncated:false,nextOffset:null,
            limits:{nodes:12000,assertions:60000}});
    }
    assert.equal(consulted,0);
    const broken={one:()=>({nodes:2,assertions:1}),scope:()=>new Set(),...core,
        store:{readKnowledgeMap:deny},readKnowledgeFlowSnapshot:()=>{throw Error('Read refused');}};
    assert.throws(()=>readKnowledgeFlow({},broken),/Read refused/);
    assert.equal(consulted,0);
    const allowed={one:()=>({nodes:12000,assertions:60000}),scope:()=>new Set(),
        readKnowledgeFlowSnapshot:()=>empty,...core};
    const args={limit:200,offset:1e9,given:[{scope:'水'.repeat(121),name:'x',unit:'K',max:2,openMin:false}]};
    assert.deepEqual(readKnowledgeFlow(args,allowed),knowledgeFlow(empty,args,core));
    return invalid.length;
}

async function timing(db,queries,core,dispatch,n,m) {
    const args={view:'pair',fromField:'f0',toField:'f1'};
    const read=()=>queries.readKnowledgeFlowSnapshot(scope(db));
    const snapshot=read();
    assert.equal(snapshot.nodes.length,n);
    assert.equal(snapshot.assertions.length,m);
    const compute=()=>knowledgeFlow(snapshot,args,core);
    const expected=JSON.stringify(compute());
    assert.equal(JSON.parse(expected).totals.directed,m);
    const endToEnd=async()=>(await dispatch(false,tool,args,'bound')).json;
    assert.equal(await endToEnd(),expected);
    const results={nodes:n,assertions:m,bytes:Buffer.byteLength(expected)};
    for (const [label,fn] of Object.entries({read,compute,endToEnd})) {
        const elapsed=[],cpu=[];
        for (let i=0;i<5;i++) {
            const u=process.cpuUsage(), start=performance.now();
            const value=await fn();
            elapsed.push(performance.now()-start);
            const usage=process.cpuUsage(u);
            cpu.push((usage.user+usage.system)/1000);
            if (label==='read') {
                assert.equal(value.nodes.length,n);assert.equal(value.assertions.length,m);
            } else assert.equal(label==='compute'?JSON.stringify(value):value,expected);
        }
        const ms=x=>+x.toFixed(3);
        results[label]={ms:elapsed.map(ms),medianMs:ms(elapsed.toSorted((a,b)=>a-b)[2]),
            cpuMs:cpu,medianCpuMs:cpu.toSorted((a,b)=>a-b)[2]};
    }
    return results;
}

export async function checkFlow({sql,withFixture,ask,core,queries,cli,dispatch,pass,known,readCount,rawCount,switchFixture}) {
    const invalid=validateRequests(core);
    pass('knowledgeFlow request parity, empty input, closed view arguments and private preflight limits');
    const snap=queries.readKnowledgeMap(scope(sql));
    const rawBefore=rawCount();
    const result=ask(tool,{given:[known]});
    assert.equal(rawCount(),rawBefore+3);
    assert.deepEqual(result,knowledgeFlow(snap,{given:[known]},core));
    assert.equal(result.scope.nodes,18);
    assert.equal(result.totals.directed,19);
    assert.equal(ask(tool,{}).totals.directed,18);
    assert.equal(ask(tool,{given:[{...known,value:false}]}).totals.directed,18);
    assert.equal(ask(tool,{predicateFilter:[]}).total,0);
    assert.doesNotMatch(JSON.stringify(result),/SENTINEL|private|invisible|revisionId|pending/);
    assert.throws(()=>ask(tool,{view:'field',field:'private'}),/Unknown primary field/);
    const allowed=new Set(['note-n0','note-n3']);
    const narrow=readKnowledgeFlow({given:[known]},{one:s=>sql.prepare(s).get(),readKnowledgeFlowSnapshot:queries.readKnowledgeFlowSnapshot,scope:()=>allowed,...core});
    assert.equal(narrow.scope.nodes,2);assert.equal(narrow.totals.directed,1);
    allowed.delete('note-n3');
    assert.equal(readKnowledgeFlow({given:[known]},{one:s=>sql.prepare(s).get(),readKnowledgeFlowSnapshot:queries.readKnowledgeFlowSnapshot,
        scope:()=>allowed,...core}).totals.directed,0);
    pass('knowledgeFlow actual current revision, protected/deleted/unavailable notes, reviews, conditions and tightened scope');

    const argsList=[{},pair,{...pair,limit:1,offset:1},{...pair,view:'transfer',viaField:'中介'},
        {view:'field',field:'中介',side:'upstream'},{view:'peers',field:'应用',side:'upstream'},
        {view:'bridges'},{view:'bridges',field:'中介'},{view:'reach',field:'应用',partner:knownField,side:'upstream'},
        {...pair,predicateFilter:['uses'],given:[known]},{...pair,fromField:'应用'},
        {view:'reach',field:knownField,side:'downstream',partner:'应用',given:[known]},
        {view:'reach',field:'应用',side:'downstream',partner:knownField},
        {view:'reach',field:knownField,side:'downstream'},
        {...pair,includeReach:true},{...pair,includeReach:false},{...pair,includeReach:false,toField:knownField},
        {...pair,includeReach:true,given:[known],limit:1,offset:1}];
    const bound=['--map','bound'];
    await fixture(sql,withFixture,(node,edge)=>{
        node('a',knownField);node('a2',knownField);node('m','中介');node('b','应用');node('b2','应用');node('idle');
        edge('1','a','m');edge('2','b','m','uses');
        edge('3','a','b');edge('4','b','a','uses');edge('5','a2','b');edge('6','b','a2');
        edge('7','a2','b2','related');edge('8','a','b2','contradicts');edge('9','b2','a','uses',[known]);
    },async db=>{
        const snapshot=queries.readKnowledgeMap(scope(db));
        const direct=argsList.map(args=>knowledgeFlow(snapshot,args,core));
        assert.deepEqual(direct[1].pairCoverage,{total:3,directed:1,conflict:1,unknown:1,ratio:1/3});
        assert.equal(direct[1].forward.count,1);
        assert.deepEqual(direct[1].items.filter(x=>x.contributes).map(x=>[x.id,x.from,x.to]),
            [['3','a','b'],['4','a','b']]);
        assert.equal(direct[1].scope.excluded.contradiction,1);
        assert.equal(direct[3].transfer.entries.connected,1);
        assert.equal(direct[9].forward.count,2);
        assert.equal(direct[10].balance,null);
        assert.deepEqual(direct[8].mandatory,{total:2,source:1,target:1,intermediate:0});
        assert.deepEqual(direct[11].mandatory,{total:1,source:1,target:0,intermediate:0});
        assert.deepEqual(direct[11].items.map(e=>[e.fromMandatory,e.toMandatory]),[[true,false]]);
        assert.equal(direct[12].mandatory,null);
        assert.ok(!('mandatory' in direct[13]));
        assert.ok(direct[0].fields.some(x=>x.field==='Unfiled'));
        assert.equal(direct[0].limit,50);
        const viaCli=await cli([...bound,tool,'--view','pair','--fromField',knownField,'--toField','应用']);
        assert.equal(viaCli.code,0);assert.deepEqual(viaCli.output[0],json(direct[1]));
        const flags=await cli([...bound,tool,'--view','pair','--fromField',knownField,'--toField','应用',
            '--includeReach','true']);
        assert.equal(flags.code,0);assert.deepEqual(flags.output[0],json(direct[14]));
        assert.deepEqual(direct[15],direct[1]);
        assert.deepEqual(direct[14].routes.forward,direct[13].items.find(x=>x.partner==='应用'));
        assert.equal(direct[14].routes.reverse.totalNodes,2);
        assert.equal(direct[14].routes.reverse.reachableNodes,0);
        assert.equal(direct[17].routes.forward.reachableNodes,2);
        const rpc=await cli([...bound,'mcp'],argsList.map(args=>({method:'tools/call',params:{name:tool,arguments:args}})));
        assert.equal(rpc.output.length,argsList.length);
        for (const [i,args] of argsList.entries()) {
            assert.deepEqual(ask(tool,args),direct[i]);
            const cliResult=await cli([...bound,tool,JSON.stringify(args)]);
            assert.equal(cliResult.code,0);assert.deepEqual(cliResult.output[0],json(direct[i]));
            assert.equal(rpc.output[i].result.isError,undefined);
            assert.deepEqual(JSON.parse(rpc.output[i].result.content[0].text),cliResult.output[0]);
        }
        const prior=readCount();
        assert.equal((await cli([...bound,tool,JSON.stringify({...pair,includeReach:1})])).code,1);
        const denied=await cli([...bound,'mcp'],[{method:'tools/call',params:{name:tool,arguments:{includeReach:false}}}]);
        assert.equal(denied.output[0].result.isError,true);
        assert.equal((await cli(['--map','other',tool])).output[0].error,'Active map changed');
        assert.equal((await cli([...bound,tool,'--view','reach','--field','应用'])).code,1);
        const bad=await cli([...bound,'mcp'],[{method:'tools/call',params:{name:tool,arguments:{...pair,field:'x'}}}]);
        assert.equal(bad.output[0].result.isError,true);
        assert.equal(readCount(),prior);

        // Real maps dispatcher, two synthetic SQLite connections. A stale
        // binding must fail before reading either map, even after switching back.
        await switchFixture('bound','other');
        const switched=readCount();
        assert.equal((await cli([...bound,tool])).output[0].error,'Active map changed');
        assert.equal(readCount(),switched);
        const second=await cli(['--map','other',tool,'--given',JSON.stringify([known])]);
        assert.equal(second.code,0);
        assert.deepEqual(second.output[0],json(result));
        await switchFixture('other','bound');
        const restored=readCount();
        assert.equal((await cli(['--map','other',tool])).output[0].error,'Active map changed');
        assert.equal(readCount(),restored);
        assert.deepEqual((await cli([...bound,tool])).output[0],json(direct[0]));
    });
    pass('knowledgeFlow all views match direct calls, bound CLI, JSON-lines MCP, Unicode, opposite votes and parallels');
    // The manual's indirect example also checks that the two downstream
    // counts are for different targets, and that paging follows the arrows.
    await fixture(sql,withFixture,(node,edge)=>{
        node('a','基础'); node('x','中介'); node('b','应用'); node('idle','应用');
        edge('supply','a','x'); edge('use','b','x','uses',[known]);
    },async()=>{
        const args={view:'pair',fromField:'基础',toField:'应用',includeReach:true};
        assert.equal(ask(tool,args).routes.forward.status,'unreachable');
        const selected={...args,given:[known]};
        const result=await cli([...bound,tool,JSON.stringify(selected)]);
        assert.equal(result.code,0);
        const [r]=result.output;
        assert.deepEqual([r.forward.count,r.reverse.count,r.total],[0,0,0]);
        assert.deepEqual(r.routes.forward,{partner:'应用',fieldHops:2,crossings:2,steps:2,
            reachableNodes:1,totalNodes:2,status:'equal',rank:2,tierSize:1});
        assert.deepEqual(r.routes.reverse,{partner:'基础',fieldHops:null,crossings:null,steps:null,
            reachableNodes:0,totalNodes:1,status:'unreachable',rank:null,tierSize:null});
        const path={view:'reach',field:'应用',partner:'基础',side:'upstream',given:[known],limit:1};
        const rpc=await cli([...bound,'mcp'],[selected,path,{...path,offset:1}]
            .map(args=>({method:'tools/call',params:{name:tool,arguments:args}})));
        const [both,first,last]=rpc.output.map(msg=>JSON.parse(msg.result.content[0].text));
        assert.deepEqual(both,r);
        assert.deepEqual(first.mandatory,{total:3,source:1,target:1,intermediate:1});
        assert.deepEqual(first.mandatory,last.mandatory);
        assert.deepEqual([first.nextOffset,last.nextOffset],[1,null]);
        assert.deepEqual([...first.items,...last.items].map(e=>[e.id,e.from,e.to]),
            [['supply','a','x'],['use','x','b']]);
        assert.equal(ask(tool,args).routes.forward.status,'unreachable');
    });
    pass('indirect pair without direct votes, conditional asymmetry, CLI and upstream MCP evidence pages');
    // Pending rows alone can exceed the conservative preflight threshold.
    await fixture(sql,withFixture,(_node,_edge,db)=>{
        db.exec(`WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<12001)
            INSERT INTO kg_nodes(id,noteId,status) SELECT 'private'||i,'hidden'||i,'pending' FROM ids`);
    },async()=>{
        const before=readCount();
        const response=await cli([...bound,tool,'--view','pair','--fromField','private','--toField','hidden']);
        assert.equal(response.code,0);
        assert.deepEqual(response.output[0],{view:'pair',limited:true,reason:'inputLimit',items:[],
            truncated:false,nextOffset:null,limits:{nodes:12000,assertions:60000}});
        assert.equal(readCount(),before+1);
    });
    pass('dedicated raw projection, map switch and restore, stale binding and count-only refusal');
    const samples=[],routes=[];
    for (const [n,m,count] of [[1500,1700,28],[4500,18000,60]]) {
        const sample=await fixture(sql,withFixture,(node,edge)=>{
            for (let i=0;i<n;i++) node('p'+i,'f'+(i%count));
            for (let i=0;i<m;i++) edge('e'+i,'p'+(i%n),'p'+((i+1+Math.floor(i/n))%n));
        },async db=>{
            // Verify all four requests via the actual map dispatcher. Only
            // the worker transport and library fixture are in process.
            const pairArgs={view:'pair',fromField:'f0',toField:'f1'};
            const list=field=>({view:'reach',field,side:'downstream',limit:count});
            async function requests(args) {
                const before=rawCount(), reads=readCount(), values=[];
                for (const a of args) values.push((await dispatch(false,tool,a,'bound')).json);
                assert.equal(rawCount()-before,3*args.length);
                return {rows:values.map(v=>JSON.parse(v)),metrics:{reads:readCount()-reads,
                    rawReads:rawCount()-before,bytes:values.map(v=>Buffer.byteLength(v))}};
            }
            const split=await requests([pairArgs,list('f0'),list('f1')]);
            const one=await requests([{...pairArgs,includeReach:true}]);
            const [plain,a,b]=split.rows, {routes:summary,...base}=one.rows[0];
            assert.deepEqual(base,plain);
            assert.deepEqual(summary,{forward:a.items.find(r=>r.partner==='f1'),reverse:b.items.find(r=>r.partner==='f0')});
            routes.push({n,m,split:split.metrics,one:one.metrics});
            return timing(db,queries,core,dispatch,n,m);
        });
        samples.push(sample);
        console.log('FLOW',JSON.stringify(sample));
    }
    pass('knowledgeFlow two query-only SQLite sizes, process CPU, projection, computation and map dispatch with JSON');
    pass('pair includeReach: one authorized projection vs three, both downstream lists, CLI flags, MCP and limits');
    return {invalid,requests:argsList.length,samples,routes};
}
