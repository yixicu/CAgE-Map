// Synthetic records only. Use this tree's Knowledge overlay or the same sources copied flat.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {basename,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';

if (basename(import.meta.filename)==='payload.mjs') assert.equal(process.version,'v24.21.0');
const root=import.meta.dirname, slot=basename(import.meta.filename)==='payload.mjs';
const base=join(root,'..','Main program');
const flowFile=join(slot?root:join(base,'Web'),'knowledge-flow.mjs');
const tsDir=slot?root:join(base,'Knowledge/packages/trilium-core/src/services/knowledge');
const tsFiles=['affinity','conditions','coarsening','inference','navigation','relations'];
const url=file=>pathToFileURL(file).href;
const ts=name=>join(tsDir,name+'.ts');
const hooks=registerHooks({resolve(spec,ctx,next) {
    if (spec.startsWith('./') && spec.endsWith('.js') && tsFiles.includes(spec.slice(2,-3)))
        return {url:url(ts(spec.slice(2,-3))),shortCircuit:true};
    return next(spec,ctx);
}});
const {contactWeight}=await import(url(ts('affinity')));
const {context}=await import(url(ts('conditions')));
const {knowledgeFlow}=await import(url(flowFile));
hooks.deregister();
const core={context,contactWeight};
const fingerprint=Object.fromEntries([flowFile,...tsFiles.map(ts),import.meta.filename].map(file=>[
    file===import.meta.filename?'knowledge-flow.test.mjs':basename(file),
    createHash('sha256').update(readFileSync(file)).digest('hex')
]));
const checks=[];
function pass(label) {checks.push(label);console.log('OK',label);}
const query=(graph,args={})=>knowledgeFlow(graph,args,core);
const pair=(graph,fromField,toField,options={})=>query(graph,{view:'pair',fromField,toField,...options});
function node(id,field) {
    return {id,facets:field===undefined?{}:{field:[field],secondaryFields:['ignore']}};
}
function link(id,subject,object,predicate='derives',props={}) {
    return {id,subject,object,predicate,conditions:[],...props};
}
const on={scope:'system',name:'on',value:true},off={...on,value:false};
const raw={
    nodes:[...['a','b','c'].map(id=>node(id,'A')),...['x','y','z','w'].map(id=>node(id,'B')),
        node('i','C'),node('u'),{id:'u2',facets:{field:[]}}],
    assertions:[
        link('01','x','a',' 使用 '),link('02','a','x','DERIVES'),link('03','a','x','related'),
        link('04','a','y','implies'),link('05','b','x','导出'),link('06','b','y','requires'),
        link('07','a','b'),link('08','b','c'),link('09','c','a'),link('10','y','z'),
        link('11','c','z'),link('12','c','z','uses'),link('13','z','c','unknown'),
        link('14','w','c','similar'),link('15','a','z','矛盾'),link('16','a','a'),
        link('17','z','b','defines',{conditions:[on]}),link('18','x','b','derives',{weight:0}),
        link('19','x','b','derives',{confidence:0}),link('20','x','b','derives',{inherited:true}),
        link('21','x','b','derives',{status:'pending'}),link('22','x','b','derives',{review:'revoked'}),
        link('23','x','b','derives',{evidence:'stale'}),link('24','x','b','derives',{conditions:[on,off]})
    ]
};
const bytes=result=>Buffer.byteLength(JSON.stringify(result));
const sum=(rows,k)=>rows.reduce((s,r)=>s+r[k],0);
function conserved(r) {
    assert.equal(r.limited,false);
    const {coverage:c,fields,totals:t,scope:s}=r;
    assert.equal(c.total,c.unknown+c.conflict+c.directed);
    assert.equal(c.directed,t.directed);
    assert.equal(c.ratio,c.total?c.directed/c.total:null);
    assert.equal(t.directed,t.cross+t.within);
    assert.equal(sum(fields,'incoming'),t.directed);
    assert.equal(sum(fields,'outgoing'),t.directed);
    assert.equal(sum(fields,'internal'),t.within);
    assert.equal(sum(fields,'nodes'),s.nodes);
    assert.equal(sum(fields,'active'),s.active);
    assert.equal(s.assertions,s.eligible+Object.values(s.excluded).reduce((a,b)=>a+b,0));
    assert.ok(bytes(r)<=r.limits.responseBytes);
}
function collect(g,options) {
    const all=[];
    for (let offset=0;offset!==null;) {
        const r=query(g,{...options,offset});
        conserved(r);
        assert.equal(r.offset,all.length);
        all.push(...r.items);
        if (!r.truncated) assert.equal(all.length,r.total);
        else assert.ok(r.nextOffset>offset);
        offset=r.nextOffset;
    }
    return all;
}
const before=structuredClone(raw), overview=query(raw), ab=pair(raw,'A','B');
conserved(overview);conserved(ab);
assert.deepEqual(overview.coverage,{total:10,directed:8,unknown:1,conflict:1,ratio:0.8});
assert.deepEqual(overview.totals,{directed:8,cross:4,within:4});
assert.deepEqual(overview.fields,[
    {field:'A',nodes:3,active:3,incoming:4,outgoing:6,internal:3},
    {field:'B',nodes:4,active:3,incoming:4,outgoing:2,internal:1},
    {field:'C',nodes:1,active:0,incoming:0,outgoing:0,internal:0},
    {field:'Unfiled',nodes:2,active:0,incoming:0,outgoing:0,internal:0}
]);
assert.equal(overview.scope.eligible,14);
assert.deepEqual(overview.scope.excluded,{inherited:1,predicate:0,self:1,unmet:0,unknown:1,conflict:1,
    invalidWeight:1,invalidConfidence:1,contradiction:1});
assert.equal(overview.total,4);
assert.equal(sum(overview.items,'count'),8);
assert.deepEqual(ab.pairCoverage,{total:6,directed:4,unknown:1,conflict:1,ratio:4/6});
assert.deepEqual(ab.forward,{fromField:'A',toField:'B',count:3,reverseCount:1,sources:2,targets:2,
    outShare:1/2,inShare:3/4,expected:3,maxContribution:2,remaining:1,
    topNodes:['a','x'],topCount:2,topTruncated:false});
assert.equal(ab.reverse.outShare,1/2);
assert.equal(ab.reverse.inShare,1/4);
assert.equal(ab.reverse.count,1);
assert.equal(ab.reverse.reverseCount,3);
assert.deepEqual(pair(raw,'B','A').forward,ab.reverse);
assert.equal(ab.total,10);
const facts=new Map(ab.items.map(x=>[x.id,x]));
assert.equal(facts.get('01').subject,'x');assert.equal(facts.get('01').object,'a');
assert.equal(facts.get('01').predicate,' 使用 ');
for (const id of ['01','02']) {
    const row=facts.get(id);
    assert.ok(row.contributes&&row.fromTop&&row.toTop);
    assert.equal(row.from,'a');assert.equal(row.to,'x');
}
assert.equal(facts.get('03').from,null);assert.equal(facts.get('03').status,'directed');
assert.equal(facts.get('03').contributes,false);
assert.equal(facts.get('06').from,'y');assert.equal(facts.get('06').to,'b');
for (const id of ['11','12','13']) {
    assert.equal(facts.get(id).status,'conflict');assert.equal(facts.get(id).contributes,false);
}
assert.equal(facts.get('11').from,'c');assert.equal(facts.get('12').from,'z');
assert.equal(facts.get('14').status,'unknown');assert.equal(facts.get('14').to,null);
assert.ok(!facts.has('15'));
const aa=pair(raw,'A','A');
assert.equal(aa.total,3);assert.equal(aa.reverse,null);
assert.equal(aa.forward.reverseCount,3);
assert.equal(aa.forward.maxContribution,2);
assert.equal(aa.forward.remaining,1);
assert.deepEqual(aa.forward.topNodes,['a','b','c']);
assert.equal(aa.forward.sources,3);assert.equal(aa.forward.targets,3);
assert.deepEqual(overview.items,[aa.forward,ab.forward,ab.reverse,pair(raw,'B','B').forward]);
assert.deepEqual(raw,before);
pass('manual totals, orientation, parallel/unknown/conflicting votes, diagonal, shares and top ties');

assert.equal(query(raw,{given:[on]}).totals.directed,9);
assert.equal(query(raw,{given:[off]}).scope.excluded.unmet,1);
assert.throws(()=>query(raw,{given:[on,off]}),/Contradictory/);
assert.equal(query(raw,{predicateFilter:['uses']}).coverage.directed,1);
assert.deepEqual(query(raw,{predicateFilter:[]}).coverage,{directed:0,total:0,conflict:0,unknown:0,ratio:null});
const onlyUnknown=pair(raw,'B','A',{predicateFilter:['similar']});
assert.equal(onlyUnknown.pairCoverage.unknown,1);
assert.equal(onlyUnknown.forward.expected,null);assert.equal(onlyUnknown.pairCoverage.ratio,0);
const ac=pair(raw,'A','C');
assert.equal(ac.total,0);assert.equal(ac.forward.count,0);
assert.equal(ac.forward.outShare,0);assert.equal(ac.forward.inShare,null);
assert.equal(ac.reverse.outShare,null);assert.equal(ac.reverse.inShare,0);
assert.equal(ac.pairCoverage.ratio,null);
const empty=query({nodes:[],assertions:[]});
conserved(empty);
assert.deepEqual(empty.fields,[]);assert.equal(empty.coverage.ratio,null);
const narrowed={nodes:raw.nodes.filter(n=>n.id!=='x'),assertions:raw.assertions};
const restricted=pair(narrowed,'A','B');
assert.equal(restricted.forward.count,1);assert.equal(restricted.reverse.count,1);
assert.ok(restricted.items.every(x=>x.subject!=='x'&&x.object!=='x'));
const extra={nodes:[...narrowed.nodes,{...node('x','secret'),visible:false},
    {...node('x2','secret'),review:'pending'},{...node('x3','secret'),current:false}],
    assertions:[...raw.assertions,link('pending','x2','a'),link('old','x3','b'),link('private','b','a','uses',{visible:false})]};
assert.deepEqual(pair(extra,'A','B'),restricted);
assert.throws(()=>pair(extra,'A','secret'),/Unknown primary/);
function deny() {throw Error('Prose accessed');}
const guarded=structuredClone(raw);
for (const n of guarded.nodes) Object.defineProperty(n,'title',{get:deny});
for (const f of guarded.assertions) Object.defineProperty(f,'basis',{get:deny});
assert.deepEqual(pair(guarded,'A','B'),ab);
pass('condition context, filter, zero denominators, isolation and narrower authorization');

const shuffled={nodes:raw.nodes.toReversed(),assertions:raw.assertions.toReversed()};
assert.deepEqual(query(shuffled),overview);
assert.deepEqual(pair(shuffled,'A','B'),ab);
const ids=new Map(raw.nodes.map((x,i)=>[x.id,'ID,'+(100-i)]));
const names=new Map([['A','__proto__'],['B','constructor'],['C','toString']]);
const remapped={nodes:raw.nodes.map(n=>node(ids.get(n.id),names.get(n.facets.field?.[0]))),
    assertions:raw.assertions.map(f=>({...f,id:'new'+f.id,subject:ids.get(f.subject),object:ids.get(f.object)}))};
const changed=pair(remapped,'__proto__','constructor');
assert.deepEqual(changed.coverage,ab.coverage);
assert.deepEqual(changed.forward,{...ab.forward,fromField:'__proto__',toField:'constructor',
    topNodes:ab.forward.topNodes.map(id=>ids.get(id)).sort()});
const exotic={nodes:[node('__proto__','a,b'),node('constructor','c'),node('toString','a'),node('hasOwnProperty','b,c')],
    assertions:[link('1','__proto__','constructor'),link('2','toString','hasOwnProperty')]};
assert.equal(query(exotic).items.length,2);
assert.equal(pair(exotic,'a,b','c').items[0].to,'constructor');
assert.equal(pair(exotic,'a','b,c').items[0].from,'toString');
const reversed=pair({nodes:raw.nodes,assertions:raw.assertions.map(f=>({...f,subject:f.object,object:f.subject}))},'B','A');
assert.deepEqual(reversed.forward,{...ab.forward,fromField:'B',toField:'A',outShare:ab.forward.inShare,inShare:ab.forward.outShare});
for (const limit of [1,2,7,200]) {
    assert.deepEqual(collect(raw,{limit}),overview.items);
    assert.deepEqual(collect(raw,{view:'pair',fromField:'A',toField:'B',limit}),ab.items);
    const paged=pair(raw,'A','B',{offset:2,limit});
    assert.deepEqual(paged.forward,ab.forward);assert.deepEqual(paged.reverse,ab.reverse);
    assert.deepEqual(paged.pairCoverage,ab.pairCoverage);assert.deepEqual(paged.fields,ab.fields);
}
assert.equal(query(raw,{offset:999}).nextOffset,null);
assert.deepEqual(query(raw,{offset:999}).items,[]);
pass('permutation, node and field relabeling, reserved keys, direction reversal and stable pages');

function fan(n,star) {
    const nodes=[],assertions=[];
    for (let i=0;i<n;i++) {
        if (!star||i===0) nodes.push(node('a'+i,'source'));
        nodes.push(node('b'+i,'use'));
        assertions.push(link('e'+i,'a'+(star?0:i),'b'+i));
    }
    return {nodes,assertions};
}
const star=pair(fan(12,true),'source','use'), dispersed=pair(fan(12,false),'source','use');
assert.equal(star.forward.count,12);assert.equal(dispersed.forward.count,12);
assert.equal(star.forward.sources,1);assert.equal(dispersed.forward.sources,12);
assert.equal(star.forward.remaining,0);assert.equal(dispersed.forward.remaining,11);
assert.deepEqual(star.forward.topNodes,['a0']);
assert.equal(dispersed.forward.topCount,24);assert.equal(dispersed.forward.topNodes.length,8);
assert.ok(dispersed.forward.topTruncated);
const leaders=new Set();
for (const e of collect(fan(12,false),{view:'pair',fromField:'source',toField:'use',limit:3})) {
    if (e.fromTop) leaders.add(e.from);
    if (e.toTop) leaders.add(e.to);
}
assert.equal(leaders.size,24);
const parallel={nodes:raw.nodes,assertions:[...raw.assertions,link('alt','a','x','implies')]};
const extraVote=pair(parallel,'A','B');
assert.deepEqual(extraVote.forward,ab.forward);assert.equal(extraVote.total,ab.total+1);
assert.equal(extraVote.items.at(-1).id,'alt');
const noisy={nodes:raw.nodes,assertions:[...raw.assertions,link('reverse','x','a')]};
const disputed=pair(noisy,'A','B');
assert.equal(disputed.forward.count,ab.forward.count-1);
assert.equal(disputed.reverse.count,ab.reverse.count);
assert.equal(disputed.coverage.conflict,ab.coverage.conflict+1);
assert.equal(disputed.coverage.total,ab.coverage.total);
assert.ok(disputed.items.filter(e=>['01','02','03','reverse'].includes(e.id)).every(e=>!e.contributes));
pass('single hub versus distributed ties, full leader recovery, duplicate and reverse votes');

for (const args of [{id:1},{view:'pair'},{view:'other'},{fromField:'A'},{limit:0},{limit:201},
    {offset:0.2},{offset:-1},{given:[{...on,unexpected:true}]},{predicateFilter:'uses'}])
    assert.throws(()=>query(raw,args));
assert.throws(()=>query({...raw,nodes:[...raw.nodes,raw.nodes[0]]}),/Duplicate node/);
assert.throws(()=>query({...raw,assertions:[...raw.assertions,raw.assertions[0]]}),/Duplicate assertion/);
assert.throws(()=>query({nodes:[{id:'bad',facets:{field:['x','y']}}],assertions:[]}),/primary field/);
assert.throws(()=>query({nodes:raw.nodes,assertions:[{...raw.assertions[0],conditions:null}]}),/Invalid conditions/);
const badWeights={nodes:raw.nodes,assertions:[link('i','x','a','requires',{weight:Infinity}),
    link('j','x','a','requires',{weight:-1}),link('k','x','a','requires',{confidence:2}),
    link('l','x','a','requires',{confidence:NaN})]};
assert.equal(query(badWeights).coverage.total,0);
for (const [g,reason] of [
    [{nodes:Array(12001),assertions:[]},'inputLimit'],
    [{nodes:[],assertions:Array(60001)},'inputLimit'],
    [{nodes:Array.from({length:257},(_,i)=>node('n'+i,'f'+i)),assertions:[]},'fieldLimit'],
    [{nodes:raw.nodes,assertions:[{...raw.assertions[0],conditions:Array(240001).fill(on)}]},'conditionLimit']
]) {
    const r=query(g);
    assert.equal(r.reason,reason);assert.equal(r.limited,true);assert.deepEqual(r.items,[]);
    assert.ok(!('coverage' in r));assert.ok(!('fields' in r));
}
const wide={nodes:[],assertions:[]};
for (let i=0;i<200;i++) {
    const id='甲'.repeat(90)+i;
    wide.nodes.push(node(id,'界'.repeat(115)+i));
    wide.assertions.push(link(String(i),id,'甲'.repeat(90)+((i+1)%200)));
}
const widePage=query(wide,{limit:200});
assert.ok(widePage.byteLimited&&widePage.truncated);
assert.equal(collect(wide,{limit:200}).length,200);
pass('schema, malformed identities, explicit input/condition budgets and UTF-8 page cap');

// Each layer of the ring adds a new forward displacement. For these sizes
// every displacement is positive and less than n/2, so no two votes oppose.
function ring(n,m,count,mixed=false) {
    let seed=109;
    const nodes=Array.from({length:n},(_,i)=>{
        seed=(Math.imul(1664525,seed)+1013904223)>>>0;
        return node('n'+i,'f'+Math.floor(count*(mixed?seed/2**32:i/n)));
    });
    const assertions=Array.from({length:m},(_,i)=>{
        const a=i%n, b=(a+1+Math.floor(i/n)*13)%n;
        return i%2?link('e'+i,'n'+a,'n'+b,'导出'):link('e'+i,'n'+b,'n'+a,'uses');
    });
    return {nodes,assertions};
}
function bench(label,g) {
    const first=query(g);
    conserved(first);
    assert.equal(first.totals.directed,g.assertions.length);
    const {fromField,toField}=first.items[0], both={view:'pair',fromField,toField};
    const other=query(g,both);
    conserved(other);
    assert.deepEqual(other.forward,first.items[0]);
    function time(options) {
        const elapsed=[];
        for (let i=0;i<5;i++) {
            const start=performance.now();
            const r=query(g,options);
            elapsed.push(+(performance.now()-start).toFixed(3));
            assert.equal(r.totals.directed,g.assertions.length);
        }
        return {ms:elapsed,medianMs:[...elapsed].sort((a,b)=>a-b)[2]};
    }
    return {label,nodes:g.nodes.length,assertions:g.assertions.length,fields:first.fields.length,
        cells:first.total,totals:first.totals,coverage:first.coverage,
        overview:{...time({}),bytes:bytes(first),items:first.items.length},
        pair:{...time(both),bytes:bytes(other),items:other.items.length,total:other.total,
            fromField,toField,count:other.forward.count,remaining:other.forward.remaining}};
}
function checkRoles() {
// Second step. Reuse the same real TS helpers, graph builders and checks.
const peers=(g,field,side,options={})=>query(g,{view:'peers',field,side,...options});
const fieldView=(g,field,options={})=>query(g,{view:'field',field,...options});
const sides=['upstream','downstream'];
function withoutRank({rank,tierSize,fieldRank,fieldTierSize,...rest}) {return rest;}
function fixture() {
    const groups={A:['a1','a2'],B:['b1','b2'],C:['c'],D:['d'],I:['i'],S:['s','s2'],
        X:['x'],Y:['y'],Z:['z'],U:['u']};
    const nodes=Object.entries(groups).flatMap(([f,ids])=>ids.map(id=>node(id,f)));
    // The directed list serves as a hand reference before serializing
    // alternating forward and backward predicates.
    const arcs=[['s','a1'],['s','a2'],['x','a1'],['s','b1'],['s2','b1'],['y','b2'],
        ['s2','c'],['z','d'],['a2','u'],['b2','u'],['d','u'],
        ['a1','b1'],['b2','a2'],['a1','a2']];
    const assertions=arcs.map(([from,to],i)=>i%2?link('k'+i,to,from,'uses'):link('k'+i,from,to));
    assertions.push(link('p','a1','s','requires'),link('q','a1','s','unknown'),
        link('hidden','s2','a1','defines',{status:'pending'}),
        link('conditional','s2','a1','defines',{conditions:[on]}),
        link('contra1','z','a1'),link('contra2','a1','z'));
    return {graph:{nodes,assertions},arcs};
}
const {graph:small,arcs}=fixture();
const aView=fieldView(small,'A');
conserved(aView);
assert.equal(aView.internal,1);assert.equal(aView.upstream,4);assert.equal(aView.downstream,2);
assert.equal(aView.total,5);
assert.deepEqual(aView.items.map(x=>x.rank),[1,2,2,2,2]);
assert.deepEqual(aView.items.map(x=>x.tierSize),[1,4,4,4,4]);
assert.deepEqual(aView.items[0].topNodes,['s']);assert.equal(aView.items[0].remaining,0);
assert.equal(aView.items[0].sources,1);assert.equal(aView.items[0].targets,2);
assert.equal(aView.items[0].inShare,2/5);
assert.deepEqual(aView.items,collect(small,{view:'field',field:'A',limit:1}));
for (const side of sides) {
    const part=fieldView(small,'A',{side});
    assert.equal(sum(part.items,'count'),aView[side]);
    assert.deepEqual([part.upstreamFields,part.downstreamFields,part.mutualFields],[3,2,1]);
    for (const {side:direction,partner,rank,tierSize,...row} of part.items) {
        assert.equal(direction,side);
        assert.equal(partner,side==='upstream'?row.fromField:row.toField);
        assert.deepEqual(row,pair(small,row.fromField,row.toField).forward);
    }
}
assert.deepEqual(fieldView(small,'I').items,[]);
assert.equal(fieldView(small,'I').upstreamFields,0);
assert.equal(fieldView(small,'I').downstreamFields,0);
assert.equal(fieldView(small,'I').mutualFields,0);
assert.equal(fieldView(raw,'Unfiled').total,0);
assert.equal(aa.comparison,null);
for (const args of [{view:'field'},{view:'peers',field:'A'},{view:'peers',field:'A',side:'both'},
    {view:'field',field:'no'},{view:'pair',fromField:'A',toField:'B',side:'downstream'},
    {view:'overview',field:'A'},{view:'field',field:'A',fromField:'A'}])
    assert.throws(()=>query(small,args));
pass('external field flows, two directions, internal accounting, ties across pages and schema');

const basePair=pair(small,'A','B');
const {upstream:up,downstream:down}=basePair.comparison;
assert.deepEqual(up.left,{field:'A',total:3,fields:2,nodes:2});
assert.deepEqual(up.right,{field:'B',total:3,fields:2,nodes:3});
assert.equal(up.F,2/3);assert.equal(up.N,1/3);assert.equal(up.commonFields,1);
assert.equal(up.commonNodes,1);assert.equal(up.maxContribution,1/3);assert.equal(up.remaining,0);
assert.equal(up.example.left.from,'s');assert.equal(up.example.right.from,'s');
assert.equal(up.example.left.count,2);assert.equal(up.example.right.count,1);
assert.equal(down.N,1);assert.equal(down.F,1);assert.equal(down.remaining,0);
assert.equal(down.example.left.to,'u');assert.equal(down.example.right.to,'u');
const different=pair(small,'A','C').comparison.upstream;
assert.equal(different.status,'fieldOnly');assert.equal(different.F,0.5);assert.equal(different.N,0);
assert.equal(different.example.field,'S');
assert.equal(different.example.left.from,'s');assert.equal(different.example.right.from,'s2');
const other=pair(small,'A','D').comparison;
assert.equal(other.upstream.status,'disjoint');assert.equal(other.upstream.F,0);
assert.equal(other.downstream.N,0.5);
assert.equal(pair(small,'A','I').comparison.upstream.reason,'noRight');
assert.equal(pair(small,'I','A').comparison.upstream.reason,'noLeft');
assert.equal(pair(small,'I','X').comparison.upstream.reason,'neither');
const noDirect={nodes:small.nodes,assertions:small.assertions.filter(e=>!['k11','k12','k13'].includes(e.id))};
const detached=pair(noDirect,'A','B');
assert.equal(detached.total,0);assert.deepEqual(detached.comparison,basePair.comparison);
assert.equal(pair(small,'A','B',{given:[on]}).comparison.upstream.N,7/12);
assert.equal(pair(small,'A','B',{predicateFilter:[]}).comparison.downstream.F,null);
const loss=pair({...small,nodes:small.nodes.filter(x=>x.id!=='s')},'A','B');
assert.equal(loss.comparison.upstream.N,0);
assert.equal(loss.comparison.upstream.example,null);
assert.deepEqual(pair(small,'A','B',{limit:1,offset:1}).comparison,basePair.comparison);
pass('shared input versus output, same field with different nodes, direct and internal exclusion, scope changes');

const fieldByNode=new Map(small.nodes.map(n=>[n.id,n.facets.field[0]]));
const reverseSmall={nodes:small.nodes.toReversed(),assertions:small.assertions.toReversed().map(e=>({...e,subject:e.object,object:e.subject}))};
function reference(a,b,side) {
    const counts=field=>{
        const ns=new Map(),fs=new Map();
        let total=0;
        for (const [src,dst] of arcs) {
            const [local,z]=side==='upstream'?[dst,src]:[src,dst], group=fieldByNode.get(z);
            if (fieldByNode.get(local)!==field||group===a||group===b) continue;
            ns.set(z,(ns.get(z)??0)+1);fs.set(group,(fs.get(group)??0)+1);total++;
        }
        return {ns,fs,total};
    };
    const l=counts(a),r=counts(b);
    const overlaps=k=>[...l[k]].filter(([id])=>r[k].has(id)).map(([id,n])=>Math.min(n/l.total,r[k].get(id)/r.total));
    return {l,r,ns:overlaps('ns'),fs:overlaps('fs')};
}
function auditRoles() {
    let comparisons=0;
    const approx=(n,x)=>assert.ok(Math.abs(n-x)<1e-12);
    for (const {field:a} of aView.fields) for (const side of sides) {
        const list=peers(small,a,side);
        assert.equal(list.total,aView.fields.length-1);
        assert.deepEqual(collect(small,{view:'peers',field:a,side,limit:2}),list.items);
        const inverse=peers(reverseSmall,a,side==='upstream'?'downstream':'upstream');
        for (const [i,item] of list.items.entries()) {
            const b=item.peer,{l,r,fs,ns}=reference(a,b,side);
            const single=pair(small,a,b).comparison[side];
            assert.deepEqual(single,withoutRank(item));
            const symmetric=pair(small,b,a).comparison[side];
            assert.deepEqual(symmetric.left,item.right);assert.deepEqual(symmetric.right,item.left);
            assert.equal(item.left.total,l.total);assert.equal(item.right.total,r.total);
            assert.equal(item.left.nodes,l.ns.size);assert.equal(item.right.nodes,r.ns.size);
            assert.equal(item.left.fields,l.fs.size);assert.equal(item.right.fields,r.fs.size);
            assert.equal(item.commonNodes,ns.length);assert.equal(item.commonFields,fs.length);
            assert.equal(inverse.items[i].peer,b);
            for (const k of ['N','F','maxContribution','remaining','commonNodes','commonFields','status']) {
                assert.equal(symmetric[k],item[k]);assert.equal(inverse.items[i][k],item[k]);
            }
            comparisons++;
            for (const k of ['maxFieldContribution','fieldRemaining','maxFieldTies']) {
                assert.equal(item[k],inverse.items[i][k]);assert.equal(item[k],symmetric[k]);
            }
            if (!l.total||!r.total) {
                assert.equal(item.maxFieldContribution,null);assert.equal(item.fieldRemaining,null);
                assert.equal(item.topField,null);assert.equal(item.maxFieldTies,0);
                assert.equal(item.status,'undefined');assert.ok(item.reason);
                for (const k of ['F','N','maxContribution','remaining','rank','fieldRank','example']) assert.equal(item[k],null);
                continue;
            }
            assert.ok(item.N>=0&&item.N<=item.F&&item.F<=1);
            approx(item.F,fs.reduce((s,x)=>s+x,0));approx(item.N,ns.reduce((s,x)=>s+x,0));
            approx(item.maxContribution,Math.max(0,...ns));
            approx(item.remaining,item.N-item.maxContribution);
            const peak=Math.max(0,...fs);
            approx(item.maxFieldContribution,peak);
            approx(item.fieldRemaining,item.F-peak);
            assert.equal(item.maxFieldTies,fs.filter(v=>v===peak).length);
            if (!fs.length) assert.equal(item.topField,null);
            else {
                const field=[...l.fs.keys()].filter(f=>r.fs.has(f)&&
                    Math.min(l.fs.get(f)/l.total,r.fs.get(f)/r.total)===peak).sort()[0];
                const leftCount=l.fs.get(field),rightCount=r.fs.get(field);
                assert.deepEqual(item.topField,{field,leftCount,rightCount,
                    leftShare:leftCount/l.total,rightShare:rightCount/r.total});
            }
            for (const [k,rk,sz] of [['N','rank','tierSize'],['F','fieldRank','fieldTierSize']]) {
                assert.equal(item[rk],1+list.items.filter(x=>x[k]>item[k]).length);
                assert.equal(item[sz],list.items.filter(x=>x[k]===item[k]).length);
            }
            if (item.F===0) { assert.equal(item.example,null); continue; }
            for (const [proof,local] of [[item.example.left,a],[item.example.right,b]]) {
                const fact=small.assertions.find(e=>e.id===proof.id);
                assert.ok(fact.id.startsWith('k')||fact.id==='p');
                assert.equal(proof.subject,fact.subject);assert.equal(proof.object,fact.object);
                assert.equal(proof.predicate,fact.predicate);
                assert.deepEqual([proof.from,proof.to],contactWeight(fact).direction===1?
                    [fact.object,fact.subject]:[fact.subject,fact.object]);
                const [near,z]=side==='upstream'?[proof.to,proof.from]:[proof.from,proof.to];
                assert.equal(fieldByNode.get(near),local);
                assert.equal(fieldByNode.get(z),item.example.field);
                assert.equal(proof.count,(local===a?l:r).ns.get(z));
                assert.ok(![a,b].includes(item.example.field));
            }
        }
    }
    return comparisons;
}
const comparisons=auditRoles();
pass('all '+comparisons+' ordered small comparisons vs hand arcs, pair vs peers, reversal, symmetry, ranks, proofs');


// Compliant generated IDs may exceed 96 UTF-16 units. Stored condition
// names are not field labels, and the query has a separate aggregate budget.
const unicode=String.fromCodePoint(0x10400).repeat(48);
const long={scope:'x'.repeat(180),name:'y'.repeat(200),unit:'z'.repeat(240),min:1};
const saved={nodes:[node(unicode,'X'),node('v','Y')],
    assertions:[link('from-'+unicode,unicode,'v','defines',{conditions:[long]})]};
assert.equal(query(saved).scope.excluded.unknown,1);
assert.equal(pair(saved,'X','Y',{given:[long]}).items[0].id,'from-'+unicode);
assert.equal(query(saved,{given:[{...long,unit:'z'}]}).coverage.total,0);
assert.throws(()=>query(saved,{given:[{...on,name:'y'.repeat(65536)}]}),/context size/);
const invalidId={...saved,assertions:[{...saved.assertions[0],id:'x'.repeat(97)}]};
assert.equal(query(invalidId).scope.excluded.unknown,1);
assert.throws(()=>query(invalidId,{given:[long]}),/flow ID/);
assert.throws(()=>query({...saved,nodes:[node(unicode.repeat(2)+'q','A')]}),/flow/);
assert.equal(query({...saved,assertions:[{...saved.assertions[0],
    conditions:Array(9000).fill({...on,name:'x'.repeat(1000)})}]}).reason,'conditionLimit');
pass('stored long conditions, distinct request and stored budgets, generated Unicode IDs');

const ties={nodes:[],assertions:[]};
for (let i=0;i<10;i++) {
    ties.nodes.push(node('s'+i,'g'+i));
    for (const [field,scale] of [['A',1],['B',2],['C',3]]) {
        for (let j=0;j<scale*(i===0?9:1);j++) {
            const t=field+i+'_'+j;
            ties.nodes.push(node(t,field));
            ties.assertions.push(link('edge'+t,'s'+i,t));
        }
    }
}
const permute=new Map(ties.nodes.map((x,i)=>[x.id,'n'+(999-i)]));
const rename=new Map([['A','__proto__'],['B','toString'],['C','constructor'],
    ...Array.from({length:10},(_,i)=>['g'+i,'d'+(9-i)])]);
const relabeled={nodes:ties.nodes.map(n=>node(permute.get(n.id),rename.get(n.facets.field[0]))).toReversed(),
    assertions:ties.assertions.toReversed().map((e,i)=>link('r'+i,permute.get(e.subject),permute.get(e.object)))};
const tied=peers(ties,'A','upstream');
assert.equal(tied.comparable,2);
assert.deepEqual(peers({nodes:ties.nodes.toReversed(),assertions:ties.assertions.toReversed()},'A','upstream'),tied);
const changedTies=collect(relabeled,{view:'peers',side:'upstream',field:'__proto__',limit:1});
for (const row of tied.items.slice(0,2)) {
    const changed=changedTies.find(x=>x.peer===rename.get(row.peer));
    for (const k of ['N','F','maxContribution','remaining','maxTies','rank','fieldRank','tierSize','fieldTierSize'])
        assert.equal(changed[k],row[k]);
    assert.equal(row.F,1);assert.equal(row.N,1);assert.equal(row.remaining,0.5);
    assert.equal(row.maxFieldContribution,0.5);assert.equal(row.fieldRemaining,0.5);
    assert.equal(row.maxFieldTies,1);assert.equal(row.topField.field,'g0');
    assert.equal(changed.topField.field,rename.get('g0'));
    assert.equal(row.rank,1);assert.equal(row.fieldRank,1);
    assert.equal(row.tierSize,2);assert.equal(row.fieldTierSize,2);
}
assert.equal(collect(wide,{view:'peers',field:wide.nodes[0].facets.field[0],side:'upstream',limit:200}).length,199);
pass('proportional profiles with unequal denominators, reverse accumulation, ID changes, stable tied pages');

// All cases have the same node roster, field sizes and 72 distinct pairs.
// Remove two contacts on A and one on B, without changing A-B traffic.
function controlled(mode) {
    const nodes=[],assertions=[];
    for (let i=0;i<36;i++) {
        for (const f of ['A','B','S','T']) nodes.push(node(f+i,f));
        const a=mode==='wide'?i:mode==='twoHubs'?i%2:0;
        const b=mode==='fieldOnly'?1:a;
        assertions.push(link('left'+i,'S'+a,'A'+i),link('right'+i,(mode==='disjoint'?'T':'S')+b,'B'+i));
    }
    const sample=edges=>{
        const row=pair({nodes,assertions:edges},'A','B').comparison.upstream;
        assert.equal(row.fieldRemaining,0);
        assert.equal(row.maxFieldContribution,row.F);
        const {F,N,commonNodes,maxContribution,maxTies,remaining}=row;
        return {left:row.left.total,right:row.right.total,F,N,commonNodes,maxContribution,maxTies,remaining};
    };
    const intact=sample(assertions), perturbed=sample(assertions.filter(e=>!['left0','left1','right2'].includes(e.id)));
    assert.equal(intact.N,['fieldOnly','disjoint'].includes(mode)?0:1);
    assert.equal(intact.F,mode==='disjoint'?0:1);
    assert.equal(intact.remaining,mode==='wide'?35/36:mode==='twoHubs'?0.5:0);
    assert.equal(perturbed.left,34);assert.equal(perturbed.right,35);
    if (mode==='wide') {
        assert.equal(perturbed.N,33/35);assert.equal(perturbed.remaining,32/35);
        assert.equal(perturbed.maxTies,33);
    }
    if (mode==='hub') assert.equal(perturbed.remaining,0);
    return {mode,intact,perturbed};
}
const controls=['wide','twoHubs','hub','fieldOnly','disjoint'].map(controlled);
const balanced={nodes:['Z','X','Y','A','B'].map(id=>node(id,id)),assertions:[
    link('za','Z','A'),link('xa','X','A'),link('ya','Y','A'),
    link('zb','Z','B'),link('xb','X','B'),link('yb','Y','B')]};
const triple=pair(balanced,'A','B').comparison.upstream;
assert.deepEqual([triple.F,triple.maxFieldContribution,triple.fieldRemaining,triple.maxFieldTies],[1,1/3,2/3,3]);
assert.deepEqual(triple.topField,{field:'X',leftCount:1,rightCount:1,leftShare:1/3,rightShare:1/3});
assert.deepEqual(pair({...balanced,assertions:balanced.assertions.toReversed()},'A','B').comparison.upstream,triple);
assert.deepEqual(different.topField,{field:'S',leftCount:2,rightCount:1,leftShare:1/2,rightShare:1});
pass('field concentration with original shares, unequal denominators, ties and a single field spanning 36 points');
pass('matched rosters, distributed versus concentrated support, three-edge perturbation');

function profileCost(label,g,field,peer) {
    function measure(args) {
        let calls=0;
        const result=knowledgeFlow(g,args,{context,contactWeight:f=>{calls++;return contactWeight(f);}});
        conserved(result);
        assert.equal(calls,g.assertions.length);
        const ms=[];
        for (let i=0;i<5;i++) {
            const start=performance.now();
            const again=query(g,args);
            ms.push(+(performance.now()-start).toFixed(3));
            assert.equal(again.total,result.total);
        }
        return {result,cost:{calls,ms,medianMs:ms.toSorted((a,b)=>a-b)[2],bytes:bytes(result),
            total:result.total,items:result.items.length}};
    }
    const fromField=field,toField=peer;
    const selected=measure({view:'pair',fromField,toField});
    const cost={label,nodes:g.nodes.length,assertions:g.assertions.length,field,peer,
        pair:selected.cost,diagonal:measure({view:'pair',fromField,toField:field}).cost,
        fieldView:measure({view:'field',field}).cost};
    for (const side of sides) {
        const {cost:timing,result}=measure({view:'peers',field,side});
        cost[side]=timing;
        const match=result.items.find(x=>x.peer===peer)??collect(g,{view:'peers',field,side,limit:200}).find(x=>x.peer===peer);
        assert.deepEqual(withoutRank(match),selected.result.comparison[side]);
        if (label==='fanout'&&side==='upstream') {
            assert.equal(result.comparable,199);assert.equal(match.tierSize,199);
            assert.equal(match.N,1);assert.equal(match.remaining,0);
        }
    }
    console.log(JSON.stringify(cost));
    return cost;
}
const fanout=fan(9000,true);
for (const n of fanout.nodes) if (n.id!=='a0') n.facets.field=['f'+(Number(n.id.slice(1))%200)];
const performanceRuns=[profileCost('mixed-80',ring(6000,48000,80,true),'f0','f1'),
    profileCost('mixed-28',ring(1500,1700,28,true),'f0','f1'),
    profileCost('fanout',fanout,'f0','f1')];
pass('bounded profiles, one vote pass per query, mixed and high-fanout pair versus peers');
return {comparisons,up,down,different,other,controls,performanceRuns};
}
const roleReport=checkRoles();

function checkTransfer() {
    const base={view:'transfer',fromField:'A',toField:'C'};
    const via=(g,viaField,options={})=>query(g,{...base,viaField,...options});
    const map={A:['a','a2'],B:['p','i','j','m','n','x','y','t','z'],C:['c','c2'],
        D:['r','s'],E:['e'],F:['f'],W:['w'],G:['o']};
    const nodes=Object.entries(map).flatMap(([field,ids])=>ids.map(id=>node(id,field)));
    // Entry p is also an exit. i splits, j has only the longer route.
    // t and r are stranded even though both can reach an exit via W.
    const arcs=[
        ['a','p'],['a2','p'],['p','c'],['p','x'],
        ['a','i'],['a2','i'],['a','j'],['a','t'],
        ['i','m'],['j','m'],['m','x'],['m','n'],['n','i'],['i','y'],['i','x'],
        ['x','c'],['y','c'],['y','c2'],['z','c'],['z','t'],['t','w'],['w','z'],
        ['a','r'],['s','c'],['s','r'],['r','w'],['w','s'],
        ['a','e'],['f','c'],['e','f'],['e','w'],['w','f'],
        ['a','a2'],['c','c2'],['a','c'],['c2','a2'],['x','a'],['c2','p']
    ];
    const assertions=arcs.map(([u,v],k)=>k%2?link('id'+k,v,u,'uses'):link('id'+k,u,v));
    assertions.push(link('copy','p','a','requires'),link('weak','j','t','similar'),
        link('dispute','x','t'),link('dispute2','t','x'),
        link('if','t','y','defines',{conditions:[on]}),link('pending','r','s','defines',{review:'pending'}),
        link('invisible','e','c','defines',{visible:false}),link('zero','t','p','defines',{weight:0}),
        link('inherited','a','f','defines',{inherited:true}),link('unknown','t','y','unclassified'),
        link('self','p','p'));
    const g={nodes,assertions}, all=query(g,base), detail=via(g,'B');
    const groups=new Map(nodes.map(n=>[n.id,n.facets.field[0]]));
    const originals=new Map(assertions.map(f=>[f.id,f]));
    const points=(total,direct,internal,unconnected)=>({total,direct,internal,unconnected,
        connected:direct+internal,ratio:total?(direct+internal)/total:null});
    const edges=(total,connected)=>({total,connected,ratio:total?connected/total:null});
    for (const r of [all,detail]) {
        conserved(r);
        assert.deepEqual(r.coverage,query(g).coverage);
        assert.deepEqual(r.fields,query(g).fields);
        assert.deepEqual(r.transfer,{entries:points(6,1,2,3),exits:points(6,1,2,3),
            fromEdges:edges(8,5),toEdges:edges(7,4),bothFields:2,connectedFields:1,
            onlyFromFields:1,onlyToFields:1,both:{entries:points(5,1,2,2),exits:points(5,1,2,2),
                fromEdges:edges(7,5),toEdges:edges(6,4)}});
    }
    assert.deepEqual(all.items.map(x=>x.viaField),['B','D']);
    assert.deepEqual(collect(g,{...base,limit:1}),all.items);
    assert.deepEqual(detail.selected,all.items[0]);
    assert.deepEqual(detail.selected.entries,points(4,1,2,1));
    assert.deepEqual(detail.selected.exits,points(4,1,2,1));
    assert.deepEqual(detail.selected.fromEdges,edges(6,5));
    assert.deepEqual(detail.selected.toEdges,edges(5,4));
    assert.equal(detail.selected.example.node,'p');
    assert.equal(detail.selected.example.status,'direct');
    assert.deepEqual(detail.items,collect(g,{...base,viaField:'B',limit:2}));
    assert.deepEqual(detail.items.map(p=>[p.role,p.node,p.count,p.steps]),[
        ['entry','i',2,1],['entry','j',1,2],['entry','p',2,0],['entry','t',1,null],
        ['exit','p',1,0],['exit','x',1,1],['exit','y',2,1],['exit','z',1,null]
    ]);
    function checkPath(row,field) {
        const {first,last,internal,role,node,status,steps,omitted}=row;
        assert.equal(omitted,0);
        assert.equal(role==='entry'?first.to:last.from,node);
        if (steps===null) {
            assert.equal(status,'unconnected');
            assert.equal(role==='entry'?last:first,null);
            assert.equal(internal.length,0);
        } else {
            assert.equal(steps,internal.length);
            assert.equal(status,steps===0?'direct':'internal');
        }
        if (first) {assert.equal(groups.get(first.from),'A');assert.equal(groups.get(first.to),field);}
        if (last) {assert.equal(groups.get(last.to),'C');assert.equal(groups.get(last.from),field);}
        for (const e of internal) {
            assert.equal(groups.get(e.from),field);assert.equal(groups.get(e.to),field);
        }
        let prev;
        for (const e of [first,...internal,last].filter(Boolean)) {
            const f=originals.get(e.id);
            assert.ok(f.id.startsWith('id')||f.id==='copy');
            assert.deepEqual([e.subject,e.predicate,e.object],[f.subject,f.predicate,f.object]);
            assert.deepEqual([e.from,e.to],contactWeight(f).direction===1?[f.object,f.subject]:[f.subject,f.object]);
            if (prev) assert.equal(prev,e.from);
            prev=e.to;
        }
    }
    for (const field of ['B','D','E','F','W','G']) {
        const r=via(g,field);
        assert.deepEqual(r.transfer,all.transfer);
        for (const row of [...r.items,r.selected.example,r.selected.otherExample].filter(Boolean)) checkPath(row,field);
        assert.equal(r.total,r.selected.entries.total+r.selected.exits.total);
    }
    const broken=via(g,'D');
    assert.deepEqual(broken.selected,all.items[1]);
    assert.ok(broken.selected.both&&!broken.selected.connected);
    assert.equal(broken.selected.example.node,'r');assert.equal(broken.selected.otherExample.node,'s');
    assert.equal(via(g,'E').selected.toEdges.ratio,null);
    assert.equal(via(g,'F').selected.fromEdges.ratio,null);
    assert.equal(via(g,'G').selected.example,null);
    assert.equal(via(g,'G').total,0);
    assert.equal(via(g,'B',{given:[on]}).selected.entries.connected,4);
    assert.equal(via(g,'B',{given:[on]}).items.find(x=>x.node==='t').internal[0].id,'if');
    assert.equal(via({...g,nodes:nodes.filter(n=>n.id!=='m')},'B').selected.entries.connected,2);
    const blank=via(g,'B',{predicateFilter:[]});
    assert.deepEqual(blank.transfer,{entries:points(0,0,0,0),exits:points(0,0,0,0),
        fromEdges:edges(0,0),toEdges:edges(0,0),bothFields:0,connectedFields:0,
        onlyFromFields:0,onlyToFields:0,both:{entries:points(0,0,0,0),exits:points(0,0,0,0),
            fromEdges:edges(0,0),toEdges:edges(0,0)}});
    function sumBoth(graph,args) {
        const first=query(graph,{...args,limit:1});
        const rows=collect(graph,{...args,limit:1});
        assert.equal(rows.length,first.transfer.bothFields);
        assert.equal(rows.filter(r=>r.connected).length,first.transfer.connectedFields);
        for (const [name,tally] of Object.entries(first.transfer.both)) {
            const parts=rows.map(r=>r[name]);
            for (const k of Object.keys(tally)) if (k!=='ratio') assert.equal(sum(parts,k),tally[k]);
            assert.equal(tally.ratio,tally.total?tally.connected/tally.total:null);
        }
        assert.deepEqual(query(graph,{...args,offset:99}).transfer,first.transfer);
        return first.transfer;
    }
    sumBoth(g,base);
    sumBoth(g,{...base,given:[on]});
    const solo={nodes,assertions:[link('a-e','a','e'),link('a-r','a','r'),link('f-c','f','c')]};
    const half=sumBoth(solo,base);
    assert.deepEqual(half.both,blank.transfer.both);
    assert.deepEqual([half.onlyFromFields,half.onlyToFields],[2,1]);
    assert.deepEqual(half.entries,points(2,0,0,2));
    assert.deepEqual(half.exits,points(1,0,0,1));
    assert.deepEqual(via(solo,'E').transfer,half);
    const oneWay=sumBoth({...solo,assertions:solo.assertions.slice(0,2)},base);
    assert.equal(oneWay.entries.ratio,0);assert.equal(oneWay.exits.ratio,null);
    const reverseHalf=sumBoth({nodes,assertions:solo.assertions.map(f=>({...f,subject:f.object,object:f.subject}))},
        {...base,fromField:'C',toField:'A'});
    assert.deepEqual([reverseHalf.onlyFromFields,reverseHalf.onlyToFields],[1,2]);
    pass('both-leg subtotals across pages, isolated and single-leg fields, asymmetric reversal');
    pass('transfer boundaries, two-sided points and pairs, disconnected legs, detours, conditions, original proofs');

    const flip={nodes:nodes.toReversed(),assertions:assertions.map(f=>({...f,subject:f.object,object:f.subject}))};
    const back=via(flip,'B',{fromField:'C',toField:'A'});
    for (const [k,v] of [['entries','exits'],['exits','entries'],['fromEdges','toEdges'],['toEdges','fromEdges']]) {
        assert.deepEqual(back.selected[k],detail.selected[v]);
        assert.deepEqual(back.transfer[k],all.transfer[v]);
        assert.deepEqual(back.transfer.both[k],all.transfer.both[v]);
    }
    for (const row of detail.items) {
        const match=back.items.find(x=>x.node===row.node&&x.role!==row.role);
        assert.equal(match.steps,row.steps);assert.equal(match.count,row.count);
        assert.equal(match.first?.id,row.last?.id);assert.equal(match.last?.id,row.first?.id);
        assert.deepEqual(match.internal.map(e=>e.id),row.internal.map(e=>e.id).reverse());
    }
    const shuffled={nodes:nodes.toReversed(),assertions:assertions.toReversed()};
    assert.deepEqual(query(shuffled,base),all);assert.deepEqual(via(shuffled,'B'),detail);
    const rename=new Map(nodes.map((n,i)=>[n.id,'n'+(100-i)]));
    const renamed={nodes:nodes.map(n=>node(rename.get(n.id),groups.get(n.id)==='B'?'__proto__':groups.get(n.id))),
        assertions:assertions.map((e,i)=>({...e,id:'e'+(100-i),subject:rename.get(e.subject),object:rename.get(e.object)}))};
    const relabeled=via(renamed,'__proto__');
    assert.deepEqual(relabeled.transfer,all.transfer);
    for (const row of detail.items) {
        const r=relabeled.items.find(x=>x.node===rename.get(row.node)&&x.role===row.role);
        assert.equal(row.steps,r.steps);assert.equal(row.count,r.count);
    }
    for (const args of [{view:'transfer'},{...base,fromField:'C'},{...base,viaField:'A'},
        {...base,viaField:'C'},{...base,viaField:'hidden'},{...base,side:'upstream'},
        {...base,view:'pair',viaField:'B'},{viaField:'B'},{...base,field:'B'}])
        assert.throws(()=>query(g,args));
    const tooBig=query({nodes:Array(12001),assertions:[]},base);
    assert.ok(tooBig.limited);assert.equal(tooBig.reason,'inputLimit');assert.ok(!('transfer' in tooBig));
    pass('transfer reversal, stable shortest evidence, permutations, renamed IDs, refusal and schema');

    // Test-only independent per-port search on the original generator's arcs.
    const sample=ring(96,384,4,true);
    const byNode=new Map(sample.nodes.map(n=>[n.id,n.facets.field[0]]));
    const labels=[...new Set(byNode.values())];
    assert.equal(labels.length,4);
    const original=sample.assertions.map((f,k)=>k%2?[f.subject,f.object]:[f.object,f.subject]);
    let triples=0,ports=0;
    for (const a of labels) for (const c of labels) if (a!==c) {
        const summary=query(sample,{...base,fromField:a,toField:c});
        const totals={fromEdges:0,toEdges:0,enter:0,leave:0};
        for (const b of labels) if (a!==b&&b!==c) {
            triples++;
            const matches=(u,v)=>original.filter(([x,y])=>byNode.get(x)===u&&byNode.get(y)===v);
            const start=matches(a,b).map(e=>e[1]), end=matches(b,c).map(e=>e[0]);
            const inner=matches(b,b);
            const single=via(sample,b,{fromField:a,toField:c,limit:200});
            const exists=summary.items.find(x=>x.viaField===b);
            if (start.length&&end.length) assert.deepEqual(single.selected,exists);
            else assert.equal(exists,undefined);
            assert.equal(single.total,new Set(start).size+new Set(end).size);
            for (const entry of [true,false]) {
                const starts=entry?start:end, stops=new Set(entry?end:start);
                let same=0,more=0,unlinked=0,through=0;
                for (const id of new Set(starts)) {
                    const seen=new Set([id]), queue=[[id,0]];
                    let distance=null;
                    for (const [u,d] of queue) {
                        if (stops.has(u)) {distance=d;break;}
                        for (const [left,right] of inner) {
                            const x=entry?left:right, y=entry?right:left;
                            if (x===u&&!seen.has(y)) {seen.add(y);queue.push([y,d+1]);}
                        }
                    }
                    const row=single.items.find(r=>r.role===(entry?'entry':'exit')&&r.node===id);
                    const count=starts.filter(x=>x===id).length;
                    assert.equal(row.steps,distance);
                    assert.equal(row.count,count);
                    if (distance===null) unlinked++;
                    else {through+=count;if (distance===0) same++;else more++;}
                    ports++;
                }
                assert.deepEqual(entry?single.selected.entries:single.selected.exits,
                    points(new Set(starts).size,same,more,unlinked));
                assert.deepEqual(entry?single.selected.fromEdges:single.selected.toEdges,edges(starts.length,through));
                totals[entry?'fromEdges':'toEdges']+=starts.length;
                totals[entry?'enter':'leave']+=through;
            }
        }
        assert.deepEqual(summary.transfer.fromEdges,edges(totals.fromEdges,totals.enter));
        assert.deepEqual(summary.transfer.toEdges,edges(totals.toEdges,totals.leave));
    }
    assert.equal(triples,24);
    pass('independent directed searches for '+ports+' ports across '+triples+' ordered triples');

    function funnel(feeders,steps) {
        const nodes=[node('start','A'),node('end','C')],assertions=[];
        for (let i=0;i<feeders;i++) {
            nodes.push(node('e'+i,'B'));
            assertions.push(link('in'+i,'start','e'+i),link('use'+i,'v0','e'+i,'uses'));
        }
        for (let j=0;j<steps;j++) {
            nodes.push(node('v'+j,'B'));
            if (j) assertions.push(link('inner'+j,'v'+(j-1),'v'+j));
        }
        assertions.push(link('cycle','v'+(steps-1),'v0'),link('out','v'+(steps-1),'end'));
        return {nodes,assertions};
    }
    const densePage=funnel(200,12), cut=via(densePage,'B',{limit:200});
    assert.ok(cut.truncated&&cut.byteLimited);
    const complete=collect(densePage,{...base,viaField:'B',limit:200});
    assert.equal(complete.length,201);
    for (const row of complete) {
        assert.equal(row.steps,12);assert.equal(row.internal.length,12);assert.equal(row.omitted,0);
        assert.equal(row.first.to,row.internal[0].from);
        assert.equal(row.last.from,row.internal.at(-1).to);
        for (let i=1;i<12;i++) assert.equal(row.internal[i-1].to,row.internal[i].from);
    }
    const long=funnel(1200,4798);
    for (const [graph,distance] of [[funnel(2,13),13],[long,4798]]) {
        const chunk=via(graph,'B'),last=via(graph,'B',{offset:chunk.total-1});
        assert.equal(chunk.selected.exits.connected,1);
        assert.equal(chunk.selected.entries.connected,chunk.total-1);
        assert.equal(chunk.selected.entries.internal,chunk.total-1);
        assert.equal(last.items[0].role,'exit');
        assert.deepEqual(last.transfer,chunk.transfer);
        for (const r of [chunk.selected.example,...chunk.items,...last.items]) {
            assert.equal(r.steps,distance);assert.equal(r.omitted,distance);assert.deepEqual(r.internal,[]);
            assert.ok(r.first&&r.last);assert.notEqual(r.first.to,r.last.from);
        }
    }
    pass('12-step complete proofs, explicit omission above 12, byte paging, 1200 inputs to one exit on a cycle');

    function timed(label,graph,fromField,toField) {
        const args={view:'transfer',fromField,toField};
        function measure(options) {
            let calls=0;
            const result=knowledgeFlow(graph,options,{context,contactWeight:f=>{calls++;return contactWeight(f);}});
            conserved(result);
            assert.equal(calls,graph.assertions.length);
            const ms=[];
            for (let i=0;i<5;i++) {
                const start=performance.now(), next=query(graph,options);
                ms.push(+(performance.now()-start).toFixed(3));
                assert.deepEqual(next,result);
            }
            const cost={ms,medianMs:ms.toSorted((a,b)=>a-b)[2],calls,bytes:bytes(result),items:result.items.length,total:result.total};
            return {cost,result};
        }
        const overview=measure(args);
        const target=overview.result.items[0]?.viaField;
        assert.ok(target);
        const detail=measure({...args,viaField:target});
        assert.deepEqual(overview.result.items[0],detail.result.selected);
        const out={label,nodes:graph.nodes.length,assertions:graph.assertions.length,fields:overview.result.fields.length,
            fromField,toField,viaField:target,overview:overview.cost,detail:detail.cost,transfer:overview.result.transfer};
        console.log(JSON.stringify(out));
        return out;
    }
    const costs=[timed('transfer-28',ring(1500,1700,28,true),'f0','f1'),
        timed('transfer-80',ring(6000,48000,80,true),'f0','f1'),timed('transfer-funnel',long,'A','C')];
    pass('transfer resource checks, one contact pass and stable summaries at three scales');
    return {triples,ports,summary:all.transfer,items:all.items,paths:detail.items,
        proofPage:{items:cut.items.length,total:cut.total,bytes:bytes(cut)},costs};
}
const transferReport=checkTransfer();

function checkBridges() {
    const opts={view:'bridges'};
    const fetch=(g,field,args={})=>query(g,field===undefined?{...opts,...args}:{...opts,field,...args});
    const sides=['incoming','outgoing'];
    const statuses=['direct','internal','returnOnly','noContinuation'];
    const fields={A:['a','a2','a3'],B:['p','i','m','n','r','t','u'],C:['c','c2','c3'],D:['d','d2'],I:['iso']};
    const nodes=Object.entries(fields).flatMap(([f,list])=>list.map(x=>node(x,f)));
    // p has three input and three output fields. A->i immediately returns
    // to A but also reaches C via m. r can return only. t and u are split.
    const arcs=[['a','p'],['a2','p'],['c','p'],['d','p'],
        ['p','a3'],['p','c2'],['p','d2'],['p','c3'],
        ['a','i'],['i','a2'],['i','m'],['m','n'],['n','i'],['m','c'],
        ['c2','r'],['r','c3'],['a3','t'],['u','d']];
    const assertions=arcs.map(([x,y],k)=>k%2?link('k'+k,y,x,'uses'):link('k'+k,x,y));
    assertions.push(link('alternate','p','a','requires'),link('x','t','u'),link('y','u','t'),
        link('gate','r','d2','defines',{conditions:[on]}),link('unknown','t','m','similar'),
        link('pending','t','p','defines',{status:'pending'}),link('private','t','c','defines',{visible:false}),
        link('zero','t','c','defines',{confidence:0}),link('derived','u','p','defines',{inherited:true}));
    const small={nodes,assertions};
    const all=fetch(small), middle=fetch(small,'B');
    assert.deepEqual(middle.selected.incoming,{total:7,direct:4,internal:1,returnOnly:1,noContinuation:1,
        connected:5,ratio:5/7,partnerFields:3,connectedFields:3,boundaryNodes:4,connectedNodes:2});
    assert.deepEqual(middle.selected.outgoing,{total:8,direct:4,internal:1,returnOnly:2,noContinuation:1,
        connected:5,ratio:5/8,partnerFields:3,connectedFields:3,boundaryNodes:5,connectedNodes:2});
    assert.equal(middle.items.find(x=>x.first?.id==='k8'&&x.side==='incoming').status,'internal');
    assert.equal(middle.items.find(x=>x.last?.id==='k9'&&x.side==='outgoing').status,'returnOnly');
    assert.equal(fetch(small,'B',{given:[on]}).selected.incoming.returnOnly,0);
    assert.equal(fetch(small,'B',{predicateFilter:[]}).selected.incoming.ratio,null);
    assert.equal(fetch({...small,nodes:nodes.filter(n=>n.id!=='m')},'B').selected.incoming.internal,0);
    assert.equal(fetch(small,'I').selected.outgoing.ratio,null);
    assert.equal(fetch(small,'I').total,0);
    assert.deepEqual(collect(small,{...opts,limit:1}),all.items);
    assert.deepEqual(collect(small,{...opts,field:'B',limit:2}),middle.items);
    assert.deepEqual(fetch({nodes:[],assertions:[]}).items,[]);
    assert.equal(fetch({nodes:[],assertions:[]}).bridges.incoming.ratio,null);
    for (const extra of [{field:'A',side:'upstream'},{viaField:'B'},{fromField:'A',toField:'D'},
        {field:'missing'},{field:''},{field:null},{limit:201}])
        assert.throws(()=>query(small,{...opts,...extra}));
    const refused=fetch({nodes:[],assertions:Array(60001)});
    assert.ok(refused.limited&&!('bridges' in refused));
    pass('bridges: exclusion, original plus third, two branches, return only, split, scope and limits');

    function balanced(result) {
        conserved(result);
        for (const side of sides) {
            const b=result.bridges[side];
            assert.equal(b.total,result.totals.cross);
            assert.equal(b.direct+b.internal,b.connected);
            assert.equal(b.connected+b.returnOnly+b.noContinuation,b.total);
            assert.equal(b.ratio,b.total?b.connected/b.total:null);
        }
    }
    // Slow, test-only enumeration per physical boundary contact. Explore
    // every reachable local node and every reachable external field. Also
    // check against all distinct transfer triples, including negative cases.
    function audit(g,directed) {
        const byId=new Map(g.nodes.map(n=>[n.id,n.facets.field[0]]));
        const facts=new Map(g.assertions.map(e=>[e.id,e]));
        const fields=[...new Set(byId.values())];
        const overview=fetch(g);
        balanced(overview);
        assert.deepEqual(overview.items.map(x=>x.field),fields.toSorted());
        const cross=directed.filter(([x,y])=>byId.get(x)!==byId.get(y));
        assert.equal(overview.totals.cross,cross.length);
        let checked=0,triples=0;
        for (const row of overview.items) {
            const b=row.field, detail=fetch(g,b);
            balanced(detail);
            assert.deepEqual(detail.bridges,overview.bridges);
            assert.deepEqual(detail.selected,row);
            const actual=collect(g,{...opts,field:b,limit:200});
            const via=new Map();
            for (const a of fields) for (const c of fields) if (a!==b&&c!==b&&a!==c) {
                const list=collect(g,{view:'transfer',fromField:a,viaField:b,toField:c,limit:200});
                via.set(JSON.stringify([a,c]),list);
                triples++;
            }
            if (row.incoming.connected) {
                assert.ok(row.example&&row.example.side==='incoming');
                assert.ok(actual.some(x=>x.first?.id===row.example.first.id&&x.side==='incoming'));
                assert.deepEqual(actual.find(x=>x.first?.id===row.example.first.id&&x.side==='incoming'),row.example);
            } else assert.equal(row.example,null);
            const expectedTotal=cross.filter(([x,y])=>byId.get(x)===b||byId.get(y)===b).length;
            assert.equal(actual.length,expectedTotal);
            for (const side of sides) {
                const incoming=side==='incoming', partners=new Set(), linked=new Set();
                const localNodes=new Set(),connectedNodes=new Set();
                const oriented=directed.map(([x,y])=>incoming?[x,y]:[y,x]);
                const stats={direct:0,internal:0,returnOnly:0,noContinuation:0,total:0,connected:0};
                for (const [outer,local] of oriented) {
                    const partner=byId.get(outer);
                    if (byId.get(local)!==b||partner===b) continue;
                    const m=actual.find(x=>x.side===side&&(incoming?
                        x.first.from===outer&&x.first.to===local:x.last.from===local&&x.last.to===outer));
                    assert.ok(m);assert.equal(m.partner,partner);assert.equal(m.viaField,b);
                    partners.add(partner);localNodes.add(local);
                    const queue=[[local,0]], visited=new Set([local]), reached=new Map();
                    for (const [here,depth] of queue) for (const [u,v] of oriented) {
                        if (u!==here) continue;
                        const f=byId.get(v);
                        if (f!==b) {
                            if (!reached.has(f)) reached.set(f,depth);
                        } else if (!visited.has(v)) {visited.add(v);queue.push([v,depth+1]);}
                    }
                    let shortest=Infinity;
                    for (const f of fields) if (f!==b&&f!==partner) {
                        const key=JSON.stringify(incoming?[partner,f]:[f,partner]);
                        const port=via.get(key).find(x=>x.role===(incoming?'entry':'exit')&&x.node===local);
                        assert.equal(port.steps,reached.get(f)??null);
                        shortest=Math.min(shortest,reached.get(f)??Infinity);
                    }
                    const connected=shortest!==Infinity;
                    const status=connected?(shortest?'internal':'direct'):reached.size?'returnOnly':'noContinuation';
                    assert.equal(m.status,status);
                    assert.equal(m.steps,connected?shortest:reached.get(partner)??null);
                    assert.equal(m.fromField,m.first?byId.get(m.first.from):null);
                    assert.equal(m.toField,m.last?byId.get(m.last.to):null);
                    assert.equal(incoming?m.fromField:m.toField,partner);
                    if (connected) {
                        assert.notEqual(m.fromField,m.toField);
                        const viaRow=via.get(JSON.stringify([m.fromField,m.toField])).find(x=>
                            x.role===(incoming?'entry':'exit')&&x.node===local);
                        assert.equal(viaRow.steps,m.steps);
                        linked.add(partner);connectedNodes.add(local);stats.connected++;
                    } else if (status==='returnOnly') assert.equal(m.fromField,m.toField);
                    else assert.equal(incoming?m.last:m.first,null);
                    const path=[m.first,...m.internal,m.last].filter(Boolean);
                    assert.equal(m.omitted,0);
                    assert.equal(m.internal.length,m.steps??0);
                    for (let i=0;i<path.length;i++) {
                        const e=path[i],f=facts.get(e.id);
                        assert.deepEqual([e.subject,e.predicate,e.object],[f.subject,f.predicate,f.object]);
                        assert.deepEqual([e.from,e.to],contactWeight(f).direction===1?[f.object,f.subject]:[f.subject,f.object]);
                        assert.ok(directed.some(([x,y])=>x===e.from&&y===e.to));
                        if (i) {assert.equal(path[i-1].to,e.from);assert.equal(byId.get(e.from),b);}
                    }
                    stats[status]++;stats.total++;checked++;
                }
                assert.deepEqual(row[side],{...stats,ratio:stats.total?stats.connected/stats.total:null,
                    partnerFields:partners.size,connectedFields:linked.size,
                    boundaryNodes:localNodes.size,connectedNodes:connectedNodes.size});
            }
        }
        for (const side of sides) for (const k of [...statuses,'total','connected'])
            assert.equal(sum(overview.items.map(x=>x[side]),k),overview.bridges[side][k]);
        assert.equal(checked,2*cross.length);
        return {checked,triples};
    }
    const manual=audit(small,arcs);
    const mixed=ring(96,384,4,true);
    const random=audit(mixed,mixed.assertions.map((f,i)=>i%2?[f.subject,f.object]:[f.object,f.subject]));
    pass('bridges: slow per-edge enumeration vs all via queries and continuous evidence, '+(manual.checked+random.checked)+' checks');

    const flip={nodes:nodes.toReversed(),assertions:assertions.toReversed().map(f=>({...f,subject:f.object,object:f.subject}))};
    const shuffled={nodes:nodes.toReversed(),assertions:assertions.toReversed()};
    const ids=new Map(nodes.map((n,i)=>[n.id,'n'+(100-i)]));
    const labels=new Map([['A','toString'],['B','__proto__'],['C','q,c'],['D','constructor'],['I','i']]);
    const renamed={nodes:nodes.map(n=>node(ids.get(n.id),labels.get(n.facets.field[0]))).toReversed(),
        assertions:assertions.map((e,i)=>({...e,id:'w'+(100-i),subject:ids.get(e.subject),object:ids.get(e.object)})).toReversed()};
    assert.deepEqual(fetch(shuffled),all);
    assert.deepEqual(fetch(shuffled,'B'),middle);
    assert.deepEqual(fetch(renamed).bridges,all.bridges);
    assert.deepEqual(fetch(flip).bridges.incoming,all.bridges.outgoing);
    assert.deepEqual(fetch(flip).bridges.outgoing,all.bridges.incoming);
    for (const row of all.items) {
        const back=fetch(flip,row.field),other=fetch(renamed,labels.get(row.field));
        assert.deepEqual(back.selected.incoming,row.outgoing);
        assert.deepEqual(back.selected.outgoing,row.incoming);
        for (const side of sides) assert.deepEqual(other.selected[side],row[side]);
        for (const e of fetch(small,row.field).items) {
            const incoming=e.side==='incoming', edge=incoming?e.first:e.last;
            const reverse=back.items.find(x=>x.side!==e.side&&(incoming?x.last:x.first).id===edge.id);
            const alias=other.items.find(x=>{
                if (x.side!==e.side) return false;
                const otherEdge=incoming?x.first:x.last;
                return otherEdge.from===ids.get(edge.from)&&otherEdge.to===ids.get(edge.to);
            });
            for (const r of [reverse,alias]) {
                assert.equal(r.steps,e.steps);assert.equal(r.status,e.status);
            }
        }
    }
    pass('bridges: reversal swaps edge perspectives, permutation and relabeling preserve classifications');

    function large(kind) {
        const nodes=[],assertions=[];
        const add=(x,y)=>assertions.push(link('e'+assertions.length,x,y));
        if (kind==='hub') {
            nodes.push(node('hub','B'));
            for (let i=0;i<3000;i++) {
                const f='f'+i%200;
                nodes.push(node('in'+i,f),node('out'+i,f));
                add('in'+i,'hub');add('hub','out'+i);
            }
        } else if (kind==='split') {
            for (const part of ['left','right']) for (let i=0;i<2500;i++) {
                nodes.push(node(part+i,'B'));
                add(part+i,part+((i+1)%2500));
            }
            for (let i=0;i<500;i++) {
                nodes.push(node('a'+i,'A'),node('c'+i,'C'));
                add('a'+i,'left'+i);add('right'+i,'c'+i);
            }
        } else {
            nodes.push(node('a','A'),node('c','C'));
            for (let i=0;i<1200;i++) {
                nodes.push(node('e'+i,'B'));
                add('a','e'+i);add('e'+i,'v0');
            }
            for (let i=0;i<4798;i++) {
                nodes.push(node('v'+i,'B'));
                add('v'+i,'v'+((i+1)%4798));
            }
            add('v4797','c');
        }
        return {nodes,assertions};
    }
    const chain=large('chain'), hub=large('hub'), split=large('split');
    const long=fetch(chain,'B');
    assert.equal(long.selected.incoming.internal,1200);assert.equal(long.selected.outgoing.internal,1);
    assert.equal(long.total,1201);
    for (const r of [long.selected.example,...long.items,...fetch(chain,'B',{offset:1200}).items]) {
        assert.equal(r.steps,4798);assert.equal(r.omitted,4798);assert.deepEqual(r.internal,[]);
        assert.equal(r.first.from,'a');assert.equal(r.last.to,'c');
    }
    const fan=fetch(hub,'B');
    for (const side of sides) {
        assert.equal(fan.selected[side].direct,3000);
        assert.equal(fan.selected[side].boundaryNodes,1);
        assert.equal(fan.selected[side].connectedNodes,1);
        assert.equal(long.selected[side].connectedNodes,side==='incoming'?1200:1);
        assert.equal(fan.selected[side].partnerFields,200);assert.equal(fan.selected[side].connectedFields,200);
        assert.equal(fetch(split,'B').selected[side].noContinuation,500);
    }
    assert.equal(fan.total,6000);assert.equal(fan.nextOffset,50);
    assert.equal(fetch(hub,'B',{offset:5999}).items[0].side,'outgoing');
    const chainPage=large('chain');
    // Connect 200 extra inputs 12 steps before the only exit to force
    // byte-limited pages of complete proofs (large enough even with short IDs).
    for (let i=0;i<200;i++) {
        const id='zz'+String(i).padStart(3,'0');
        chainPage.nodes.push(node(id,'A'));
        chainPage.assertions.push(link('00'+id,id,'v4785'));
    }
    const cut=fetch(chainPage,'B',{limit:200});
    assert.ok(cut.byteLimited&&cut.truncated);balanced(cut);
    for (const row of cut.items) {
        assert.equal(row.internal.length,12);assert.equal(row.omitted,0);
    }
    const next=fetch(chainPage,'B',{offset:cut.nextOffset});
    assert.equal(next.items[0].first.id,'00zz'+String(cut.items.length).padStart(3,'0'));
    assert.deepEqual(next.selected,cut.selected);
    pass('bridges: high fan, long shared cycle, separated cycles and whole-proof byte limit');

    function timing(label,g,field) {
        function measure(args) {
            let calls=0;
            const result=knowledgeFlow(g,args,{context,contactWeight:f=>{calls++;return contactWeight(f);}});
            balanced(result);
            assert.equal(calls,g.assertions.length);
            const ms=[];
            for (let i=0;i<5;i++) {
                const start=performance.now(), next=query(g,args);
                ms.push(+(performance.now()-start).toFixed(3));
                assert.deepEqual(next,result);
            }
            return {result,cost:{calls,ms,medianMs:ms.toSorted((a,b)=>a-b)[2],bytes:bytes(result),
                items:result.items.length,total:result.total}};
        }
        const overview=measure(opts), detail=measure({...opts,field});
        assert.deepEqual(overview.result.bridges,detail.result.bridges);
        assert.deepEqual(overview.result.items.find(x=>x.field===field),detail.result.selected);
        const out={label,nodes:g.nodes.length,assertions:g.assertions.length,fields:overview.result.fields.length,
            field,bridges:overview.result.bridges,overview:overview.cost,detail:detail.cost};
        console.log(JSON.stringify(out));
        return out;
    }
    const costs=[timing('bridges-mixed',ring(6000,48000,80,true),'f0'),
        timing('bridges-hub',hub,'B'),timing('bridges-chain',chain,'B'),timing('bridges-split',split,'B')];
    pass('bridges: bounded benchmark, per-query contact counts, selected field agrees with global page');
    return {manual,random,global:all.bridges,selected:middle.selected,items:middle.items,
        proofPage:{items:cut.items.length,bytes:bytes(cut),total:cut.total},costs};
}
const bridgesReport=checkBridges();

let repeatedFixture;
function checkShortEvidence() {
    const list=(g,field,side='upstream',other={})=>query(g,{view:'peers',field,side,...other});
    const reversed=g=>({nodes:g.nodes.toReversed(),assertions:g.assertions.toReversed().map(f=>({...f,subject:f.object,object:f.subject}))});
    const strip=({rank,tierSize,fieldRank,fieldTierSize,...rest})=>rest;
    function graph(groups,arcs) {
        return {nodes:Object.entries(groups).flatMap(([f,ids])=>ids.map(id=>node(id,f))),
            assertions:arcs.map(([u,v],i)=>i%2?link('a'+i,v,u,'requires'):link('a'+i,u,v))};
    }
    function fork(l,r) {
        const groups={L:['a'],R:['b'],C:['z']}, arcs=[];
        for (const [prefix,n,terminal] of [['l',l,'a'],['r',r,'b']]) {
            let prior='z';
            for (let i=0;i<n;i++) {
                const id=prefix+i;
                groups.C.push(id);arcs.push([prior,id]);prior=id;
            }
            arcs.push([prior,terminal]);
        }
        return graph(groups,arcs);
    }
    const lengths=row=>[row.example.leftInternal.length,row.example.rightInternal.length];
    function checkProof(g,row,side) {
        assert.equal(row.status,'shortPath');
        assert.ok(row.F>0);assert.equal(row.N,0);assert.equal(row.maxContribution,0);
        assert.equal(row.commonNodes,0);assert.equal(row.maxTies,0);assert.equal(row.remaining,0);
        const ex=row.example, fields=new Map(g.nodes.map(n=>[n.id,n.facets.field[0]]));
        const facts=new Map(g.assertions.map(e=>[e.id,e]));
        const up=side==='upstream';
        assert.equal(fields.get(ex.commonNode),ex.field);
        assert.ok(![row.left.field,row.right.field].includes(ex.field));
        for (const arm of ['left','right']) {
            const inner=ex[arm+'Internal'];
            assert.ok(inner.length<=2);
            for (const e of inner) {
                assert.equal(fields.get(e.from),ex.field);
                assert.equal(fields.get(e.to),ex.field);
            }
            const path=up?[...inner,ex[arm]]:[ex[arm],...inner];
            assert.equal(up?path[0].from:path.at(-1).to,ex.commonNode);
            assert.equal(fields.get(up?path.at(-1).to:path[0].from),row[arm].field);
            for (const [i,e] of path.entries()) {
                const f=facts.get(e.id);
                assert.deepEqual([e.subject,e.predicate,e.object],[f.subject,f.predicate,f.object]);
                assert.deepEqual([e.from,e.to],contactWeight(f).direction===1?[f.object,f.subject]:[f.subject,f.object]);
                if (i) assert.equal(path[i-1].to,e.from);
            }
        }
    }
    for (let l=0;l<=3;l++) for (let r=0;r<=3;r++) {
        const g=fork(l,r);
        const status=l+r===0?'sharedNode':Math.max(l,r)<=2?'shortPath':'fieldOnly';
        for (const side of ['upstream','downstream']) {
            const sample=side==='upstream'?g:reversed(g);
            const row=pair(sample,'L','R').comparison[side];
            assert.equal(row.status,status);assert.equal(row.F,1);
            assert.equal(row.N,status==='sharedNode'?1:0);
            assert.deepEqual(strip(list(sample,'L',side).items.find(x=>x.peer==='R')),row);
            if (status==='shortPath') {
                checkProof(sample,row,side);
                assert.deepEqual(lengths(row),[l,r]);
                assert.equal(row.example.commonNode,'z');
                assert.deepEqual(lengths(pair(sample,'R','L').comparison[side]),[r,l]);
            }
        }
    }
    const g=fork(2,2);
    const before=pair(g,'L','R').comparison.upstream;
    const up=(graph,opts)=>pair(graph,'L','R',opts).comparison.upstream;
    const extra=(...facts)=>({...g,assertions:[...g.assertions,...facts]});
    assert.equal(up(extra(link('reverse','l0','z'))).status,'fieldOnly');
    assert.equal(up(extra(link('direct','l1','b'))).status,'sharedNode');
    assert.deepEqual(up(extra(link('cycle','l1','z'),link('mutual','a','b'))),before);
    assert.deepEqual(up(extra(link('duplicate','l0','z','uses'))),before);
    assert.equal(up({...g,nodes:g.nodes.filter(n=>n.id!=='z')}).status,'fieldOnly');
    assert.equal(up({...g,nodes:g.nodes.map(n=>n.id==='z'?node('z','Outside'):n)}).status,'fieldOnly');
    assert.equal(up({...g,assertions:g.assertions.map((f,i)=>i?f:link(f.id,'l0','z'))}).status,'fieldOnly');
    for (const attrs of [{inherited:true},{visible:false},{status:'pending'},{confidence:0},{weight:0},{predicate:'similar'}])
        assert.equal(up({...g,assertions:g.assertions.map((f,i)=>i?f:{...f,...attrs})}).status,'fieldOnly');
    const conditioned={...g,assertions:g.assertions.map((f,i)=>i?f:{...f,conditions:[on]})};
    assert.equal(up(conditioned).status,'fieldOnly');assert.deepEqual(up(conditioned,{given:[on]}),before);
    assert.equal(up({...g,assertions:g.assertions.map((f,i)=>i?f:{...f,predicate:'defines'})},
        {predicateFilter:['derives','requires']}).status,'fieldOnly');
    // Equal total length: prefer 1+1 to 0+2. One extra edge yields a strict 0+1.
    const choices=extra(link('u','l1','r0'),link('v','l0','r1'));
    assert.deepEqual(lengths(up(choices)),[1,1]);
    assert.deepEqual(lengths(up({...choices,assertions:[...choices.assertions,link('w','l1','r1')]})),[0,1]);
    pass('short evidence: 0..3 arm bounds, fork and merge, priority, orientation, conditions, gates, cycle and conflicts');

    const ranked=graph({M:['m'],C:['x','y','u','z'],S:['s'],Z:['z1'],A:['a'],B:['b'],D:['d'],E:['e'],I:['i']},
        [['x','m'],['x','s'],['z','x'],['z','y'],['y','z1'],['e','z1'],
            ['u','a'],['u','b'],['e','b'],['e','d']]);
    const ranking=list(ranked,'M');
    assert.deepEqual(ranking.items.map(r=>r.peer),['S','Z','A','B','D','C','E','I']);
    assert.deepEqual(ranking.items.map(r=>r.status),['sharedNode','shortPath','fieldOnly','fieldOnly','disjoint',
        'undefined','undefined','undefined']);
    assert.deepEqual(ranking.items.map(r=>r.rank),[1,2,2,2,2,null,null,null]);
    assert.deepEqual(ranking.items.map(r=>r.fieldRank),[1,3,1,3,5,null,null,null]);
    assert.equal(ranking.items[1].tierSize,4);
    assert.deepEqual(collect(ranked,{view:'peers',field:'M',side:'upstream',limit:1}),ranking.items);
    assert.deepEqual(list({nodes:ranked.nodes.toReversed(),assertions:ranked.assertions.toReversed()},'M'),ranking);
    pass('short evidence: zero-N display groups, separate original ranks and pagination');

    // Independent check on small generated graphs: enumerate each arm
    // from every external port. No merged states across ports or peers.
    function oracle(sample) {
        const fields=new Map(sample.nodes.map(n=>[n.id,n.facets.field[0]]));
        const labels=[...new Set(fields.values())];
        const arcs=sample.assertions.map(f=>contactWeight(f).direction===1?[f.object,f.subject]:[f.subject,f.object]);
        const ids=new Map(sample.nodes.map((n,i)=>[n.id,'id'+(999-i)]));
        const names=new Map(labels.map((f,i)=>[f,'rev'+(99-i)]));
        const changed={nodes:sample.nodes.toReversed().map(n=>node(ids.get(n.id),names.get(fields.get(n.id)))),
            assertions:sample.assertions.toReversed().map((f,i)=>({...f,id:'other'+i,
                subject:ids.get(f.subject),object:ids.get(f.object)}))};
        const counts={sharedNode:0,shortPath:0,fieldOnly:0,disjoint:0,undefined:0};
        for (const a of labels) {
            const external=(x,y)=>fields.get(x)===a&&fields.get(y)!==a;
            const suppliers=new Set(arcs.filter(([x,y])=>external(y,x)).map(([x])=>fields.get(x)));
            const users=new Set(arcs.filter(([x,y])=>external(x,y)).map(([,y])=>fields.get(y)));
            const summary=query(sample,{view:'field',field:a,limit:1});
            assert.deepEqual([summary.upstreamFields,summary.downstreamFields,summary.mutualFields],
                [suppliers.size,users.size,[...suppliers].filter(x=>users.has(x)).length]);
            for (const side of ['upstream','downstream']) {
                const up=side==='upstream', oriented=up?arcs:arcs.map(([x,y])=>[y,x]);
                const rows=list(sample,a,side), renamed=list(changed,names.get(a),side);
                const flip=list(reversed(sample),a,up?'downstream':'upstream');
                for (const [idx,row] of rows.items.entries()) {
                    const b=row.peer;
                    const ports=local=>oriented.filter(([x,y])=>fields.get(y)===local&&![a,b].includes(fields.get(x))).map(([x])=>x);
                    const left=ports(a),right=ports(b);
                    const paths=end=>{
                        const steps=new Map([[end,0]]);
                        for (const [x,d] of steps) if (d<2)
                            for (const [z,y] of oriented)
                                if (y===x&&fields.get(z)===fields.get(x)&&!steps.has(z)) steps.set(z,d+1);
                        return steps;
                    };
                    let common=false,best=Infinity;
                    for (const x of left) for (const y of right) {
                        if (fields.get(x)!==fields.get(y)) continue;
                        common=true;
                        const rhs=paths(y);
                        for (const [z,l] of paths(x)) if (rhs.has(z)) {
                            const r=rhs.get(z);
                            best=Math.min(best,100*(l+r)+10*Math.max(l,r)+l);
                        }
                    }
                    const expected=!left.length||!right.length?'undefined':best===0?'sharedNode':
                        best!==Infinity?'shortPath':common?'fieldOnly':'disjoint';
                    counts[expected]++;
                    assert.equal(row.status,expected);
                    assert.deepEqual(pair(sample,a,b).comparison[side],strip(row));
                    const alias=renamed.items.find(x=>x.peer===names.get(b));
                    assert.equal(flip.items[idx].peer,b);
                    for (const r of [alias,flip.items[idx]]) {
                        for (const k of ['status','F','N','remaining','maxContribution','rank','tierSize','fieldRank','fieldTierSize'])
                            assert.equal(r[k],row[k]);
                        if (expected==='shortPath') assert.deepEqual(lengths(r),lengths(row));
                    }
                    if (expected==='shortPath') {
                        checkProof(sample,row,side);
                        const [l,r]=lengths(row);
                        assert.equal(100*(l+r)+10*Math.max(l,r)+l,best);
                    }
                }
            }
        }
        return counts;
    }
    const checks=[oracle(ranked),oracle(choices),oracle(ring(120,480,10,true))];
    pass('independent port searches, pair and peers, both orientations, rename, reversal, field breadth');

    // 800 distinct left ports, 160 repeated right ports; each arm has
    // 40 equivalent alternatives and all routes pass through the same z.
    const nodes=[node('z','C')],assertions=[];
    function add(x,y) {assertions.push(link('t'+assertions.length,x,y));}
    for (const prefix of ['L','R']) for (let j=0;j<40;j++) {
        nodes.push(node(prefix+j,'C'));add('z',prefix+j);
    }
    for (let i=0;i<960;i++) {
        const left=i<800;
        const x='port'+i+'p'.repeat(72);
        nodes.push(node(x,'C'));
        for (let j=0;j<40;j++) add((left?'L':'R')+j,x);
        for (let j=0;j<(left?1:20);j++) {
            const member='u'+i+'_'+j;
            nodes.push(node(member,left?'A':'B'+i));
            add(x,member);add(x,member);
        }
    }
    const stress={nodes,assertions};
    repeatedFixture=stress;
    function timed(args) {
        let calls=0;
        const first=knowledgeFlow(stress,args,{context,contactWeight:f=>{calls++;return contactWeight(f);}});
        conserved(first);assert.equal(calls,assertions.length);
        const ms=[];
        for (let i=0;i<5;i++) {
            const start=performance.now(), next=query(stress,args);
            ms.push(+(performance.now()-start).toFixed(3));
            assert.deepEqual(next,first);
        }
        return {calls,ms,medianMs:ms.toSorted((a,b)=>a-b)[2],bytes:bytes(first),items:first.items.length,total:first.total};
    }
    const args={view:'peers',field:'A',side:'upstream'};
    const first=list(stress,'A','upstream',{limit:200});
    assert.ok(first.byteLimited&&first.truncated);
    const full=collect(stress,{...args,limit:200});
    assert.equal(full.length,161);
    for (const row of full.slice(0,160)) {
        assert.equal(row.status,'shortPath');
        assert.equal(row.tierSize,160);assert.equal(row.fieldTierSize,160);
        assert.equal(row.left.total,800);assert.equal(row.right.total,20);
        assert.equal(row.example.commonNode,'z');assert.deepEqual(lengths(row),[2,2]);
    }
    assert.equal(full.at(-1).status,'undefined');
    assert.deepEqual(strip(full[0]),pair(stress,'A',full[0].peer).comparison.upstream);
    const cost={nodes:nodes.length,assertions:assertions.length,directed:first.totals.directed,
        peers:timed(args),pair:timed({view:'pair',fromField:'A',toField:full[0].peer}),
        maxPage:{items:first.items.length,bytes:bytes(first)}};
    console.log(JSON.stringify(cost));
    pass('short evidence: 40 alternatives on each arm, duplicate contacts, 160 tied peers, whole proofs across pages');
    return {checks,example:before,ranking:ranking.items.map(({peer,rank,fieldRank,F,N,status})=>({peer,rank,fieldRank,F,N,status})),cost};
}
const shortReport=checkShortEvidence();

// An empty requirement is still satisfied even with nonempty given.
// No constraints need to be built per empty edge. Invalid given still fails.
let builds=0,evaluations=0;
const counter={contactWeight,context:given=>{
    builds++;
    const evaluate=context(given);
    return terms=>{evaluations++;return evaluate(terms);};
}};
assert.deepEqual(knowledgeFlow(raw,{given:[on]},counter),query(raw,{given:[on]}));
assert.deepEqual([builds,evaluations],[1,2]);
const unconditional=fan(50,true);
delete unconditional.assertions[0].conditions;
assert.equal(knowledgeFlow(unconditional,{},counter).totals.directed,50);
assert.deepEqual([builds,evaluations],[2,2]);
assert.throws(()=>query(unconditional,{given:[on,off]}),/Contradictory context/);
pass('once-per-query context, empty and absent conditions, invalid given still refused');

const benchmarks=[
    bench('ring-28',ring(1500,1700,28)),
    bench('mixed-80',ring(6000,48000,80,true)),
    bench('star',fan(4999,true))
];
for (const b of benchmarks) console.log(JSON.stringify(b));
pass('bounded ring and hub fixtures, counts and first cell against pair');
function checkReach() {
    const down={view:'reach',field:'A',side:'downstream'};
    const labels=g=>new Map(g.nodes.map(n=>[n.id,n.facets.field[0]]));
    const flip=g=>({nodes:g.nodes.toReversed(),assertions:g.assertions.toReversed()
        .map(e=>({...e,subject:e.object,object:e.subject}))});
    function proof(g,args,expected,limit=2) {
        const summary=query(g,args);
        assert.deepEqual(summary.selected,expected);
        assert.equal(summary.total,expected.steps??0);
        const path=collect(g,{...args,limit});
        if (expected.steps===null) {assert.deepEqual(path,[]);return path;}
        const fields=labels(g), facts=new Map(g.assertions.map(e=>[e.id,e]));
        const up=args.side==='upstream';
        assert.equal(path.length,expected.steps);
        assert.equal(path[0].fromField,up?args.partner:args.field);
        assert.equal(path.at(-1).toField,up?args.field:args.partner);
        let crossings=0;
        for (const [i,e] of path.entries()) {
            const f=facts.get(e.id);
            assert.equal(e.step,i+1);
            assert.deepEqual([e.subject,e.predicate,e.object],[f.subject,f.predicate,f.object]);
            const dir=contactWeight(f).direction;
            assert.ok(dir);
            assert.deepEqual([e.from,e.to],dir===1?[e.object,e.subject]:[e.subject,e.object]);
            assert.deepEqual([e.fromField,e.toField],[fields.get(e.from),fields.get(e.to)]);
            if (i) assert.equal(e.from,path[i-1].to);
            if (e.fromField!==e.toField) crossings++;
        }
        assert.equal(crossings,expected.crossings);
        return path;
    }

    // Independent oracle for small generated graphs: remove each real point,
    // then start again at every surviving source. Use the generator's arcs,
    // never the query's witness, compressed graph or chosen predecessors.
    function deleted(name,arcs,from,to) {
        const adj=new Map();
        for (const [a,b] of arcs) {
            if (!adj.has(a)) adj.set(a,[]);
            adj.get(a).push(b);
        }
        function connected(skip) {
            const seen=new Set();
            for (const [id,field] of name) if (id!==skip&&field===from) seen.add(id);
            for (const id of seen) {
                if (name.get(id)===to) return true;
                for (const next of adj.get(id)??[]) if (next!==skip) seen.add(next);
            }
            return false;
        }
        if (!connected()) return null;
        return new Set([...name.keys()].filter(id=>!connected(id)));
    }
    function verifyRequired(name,args,summary,edges,required) {
        if (!required) {
            assert.equal(summary.mandatory,null);
            assert.equal(summary.selected.steps,null);
            assert.deepEqual(edges,[]);
            return;
        }
        const up=args.side==='upstream', from=up?args.partner:args.field, to=up?args.field:args.partner;
        const counts={total:required.size,source:0,target:0,intermediate:0}, marked=new Set();
        for (const id of required) {
            const field=name.get(id);
            if (field===from) counts.source++;
            else if (field===to) counts.target++;
            else counts.intermediate++;
        }
        assert.deepEqual(summary.mandatory,counts);
        for (const e of edges) {
            assert.equal(e.fromMandatory,required.has(e.from));
            assert.equal(e.toMandatory,required.has(e.to));
            if (e.fromMandatory) marked.add(e.from);
            if (e.toMandatory) marked.add(e.to);
        }
        assert.deepEqual(marked,required);
    }
    const distribution=Array.from({length:3},()=>({reachable:0,any:0,source:0,target:0,intermediate:0}));
    function account({selected,mandatory}) {
        if (!mandatory) return;
        const group=distribution[Math.min(3,selected.crossings)-1];
        group.reachable++;
        if (mandatory.total) group.any++;
        for (const k of ['source','target','intermediate']) if (mandatory[k]) group[k]++;
    }

    // b2 can feed E but cannot be reached from A. C needs a real B-D-B
    // detour, K prefers a longer route within J over the three-edge route.
    const groups={A:['a','a2'],B:['b','b1','b2','b3','b4','spare'],C:['c'],D:['d'],
        E:['e'],F:['f'],J:['j0','j1','j2','j3','j4'],K:['k']};
    const graph={nodes:Object.entries(groups).flatMap(([f,ids])=>ids.map(id=>node(id,f))),
        assertions:[
            link('second','a','b'),link('first','b','a2','uses'),link('twin','a2','b'),
            link('b1','b','b1'),link('b4','b1','b4'),link('cycle','b4','b'),
            link('wrong','b2','b'),link('out','b2','e'),link('bd','b','d'),
            link('db','b3','d','uses'),link('bc','b3','c'),
            link('aj','a','j0'),link('j1','j0','j1'),link('j2','j1','j2'),
            link('j3','j2','j3'),link('j4','j3','j4'),link('jk','j4','k'),link('dk','d','k'),
            link('conditional','b1','b2','defines',{conditions:[on]}),
            link('x','a','e'),link('y','e','a'),link('p','a','c','derives',{visible:false}),
            link('q','a','f','related'),link('r','a','c','defines',{review:'pending'})]};
    // A pair with both distances is still a page of assertions. Compare
    // each summary with an independent downstream list, including its ties.
    function joined(g,a,b,filter={}) {
        const page={limit:1,offset:1,...filter};
        const plain=pair(g,a,b,page);
        assert.deepEqual(pair(g,a,b,{...page,includeReach:false}),plain);
        const {routes,...base}=pair(g,a,b,{...page,includeReach:true});
        assert.deepEqual(base,plain);
        const find=(field,dest)=>collect(g,{...down,field,limit:2,...filter}).find(r=>r.partner===dest);
        assert.deepEqual(routes,{forward:find(a,b),reverse:find(b,a)});
        assert.deepEqual(pair(g,b,a,{...filter,includeReach:true}).routes,
            {forward:routes.reverse,reverse:routes.forward});
        return routes;
    }
    const list=query(graph,down), rows=list.items;
    conserved(list);
    assert.deepEqual(list.reach,{equal:4,longer:1,compressedOnly:1,unreachable:1});
    assert.equal(list.selected,null);
    assert.deepEqual(rows,collect(graph,{...down,limit:1}));
    assert.deepEqual(rows.map(r=>[r.partner,r.fieldHops,r.crossings,r.steps,r.reachableNodes,r.totalNodes,
        r.status,r.rank,r.tierSize]),[
        ['B',1,1,1,4,6,'equal',1,2],['J',1,1,1,5,5,'equal',1,2],
        ['D',2,2,2,1,1,'equal',3,1],['K',2,2,6,1,1,'equal',4,1],
        ['C',2,4,4,1,1,'longer',5,1],['E',2,null,null,0,1,'compressedOnly',null,null],
        ['F',null,null,null,0,1,'unreachable',null,null]
    ]);
    const paths={};
    const shuffled={nodes:graph.nodes.toReversed(),assertions:graph.assertions.toReversed()};
    for (const row of rows) {
        const args={...down,partner:row.partner};
        const path=proof(graph,args,row,1);
        assert.deepEqual(query(shuffled,args),query(graph,args));
        assert.deepEqual(query(graph,args).reach,list.reach);
        paths[row.partner]=path.map(e=>e.id);
    }
    assert.deepEqual(paths.C,['first','bd','db','bc']);
    assert.deepEqual(paths.K,['aj','j1','j2','j3','j4','jk']);
    const up={view:'reach',side:'upstream',field:'C',partner:'A'};
    const reverse=query(graph,up);
    assert.deepEqual([reverse.selected.crossings,reverse.selected.steps],[4,4]);
    proof(graph,up,reverse.selected,1);
    assert.deepEqual(query(flip(graph),{...down,side:'upstream'}).items,rows);
    const opened={...down,partner:'E',given:[on]};
    assert.deepEqual(query(graph,opened).items.map(e=>e.id),['first','b1','conditional','out']);
    assert.equal(query(graph,{...opened,predicateFilter:['derives','uses']}).total,0);
    assert.equal(query({...graph,nodes:graph.nodes.filter(n=>n.id!=='b3')},{...down,partner:'C'}).selected.status,'unreachable');
    assert.equal(query(graph,{...down,predicateFilter:[]}).reach.unreachable,7);
    pass('reach: disconnected projection, B-D-B revisit, long cheaper path, tied witnesses, gate and scope');

    // D reaches b1 at cost two first. The internal hop from b improves it
    // within the current bucket. A second D exit ties at both costs.
    const competing={nodes:['a','b','b1','d','d1','e'].map(id=>node(id,id[0].toUpperCase())),
        assertions:[link('ad','a','d'),link('ab','a','b'),link('db','d','b1'),
            link('bb','b','b1'),link('be','b1','e'),link('extra','a','d1')]};
    assert.deepEqual(query(competing,{...down,partner:'E'}).items.map(e=>e.id),['ab','bb','be']);
    assert.equal(query(competing,{...down,partner:'D'}).items[0].to,'d');
    const shorter={...graph,assertions:[...graph.assertions,link('mid','j0','j3')]};
    assert.deepEqual(query(shorter,{...down,partner:'K'}).items.map(e=>e.id),['aj','mid','j4','jk']);
    const renamed=new Map(graph.nodes.map((n,i)=>[n.id,'n'+(100-i)]));
    const aliases=new Map(Object.keys(groups).map((k,i)=>[k,'g'+(100-i)]));
    const changed={nodes:graph.nodes.map(n=>node(renamed.get(n.id),aliases.get(n.facets.field[0]))),
        assertions:graph.assertions.map((f,i)=>({...f,id:'edge'+(100-i),
            subject:renamed.get(f.subject),object:renamed.get(f.object)}))};
    const relabeled=query(changed,{...down,field:aliases.get('A')});
    for (const item of rows) {
        const partner=aliases.get(item.partner);
        assert.deepEqual(relabeled.items.find(x=>x.partner===partner),{...item,partner});
    }
    for (const row of rows) {
        const b=row.partner, routes=joined(graph,'A',b);
        assert.deepEqual(routes.forward,row);
        assert.deepEqual(joined(shuffled,'A',b),routes);
        const mapped=joined(changed,aliases.get('A'),aliases.get(b));
        for (const dir of ['forward','reverse'])
            assert.deepEqual(mapped[dir],{...routes[dir],partner:aliases.get(routes[dir].partner)});
    }
    assert.equal(joined(flip(graph),'C','A').forward.crossings,4);
    assert.equal(joined(graph,'A','E',{given:[on]}).forward.steps,4);
    assert.equal(joined(graph,'A','E',{given:[on],predicateFilter:['uses','derives']}).forward.status,'compressedOnly');
    assert.equal(joined(graph,'A','B',{predicateFilter:[]}).forward.status,'unreachable');
    const diagonal={view:'pair',fromField:'A',toField:'A'};
    assert.deepEqual(query(graph,{...diagonal,includeReach:false}),query(graph,diagonal));
    for (const invalid of [undefined,0,null,'true',{},[]])
        assert.throws(()=>pair(graph,'A','B',{includeReach:invalid}),/includeReach/);
    assert.throws(()=>query(graph,{...diagonal,includeReach:true}),/includeReach/);
    for (const options of [{},down,{view:'field',field:'A'},{...down,view:'peers'},
        {view:'bridges'},{view:'transfer',fromField:'A',toField:'B'}])
        for (const includeReach of [false,true])
            assert.throws(()=>query(graph,{...options,includeReach}),/includeReach/);
    function work(includeReach) {
        const counts={context:0,evaluations:0,votes:0};
        knowledgeFlow(graph,{view:'pair',fromField:'A',toField:'E',given:[on],includeReach},{
            context(terms) {
                counts.context++;
                const evaluate=context(terms);
                return conditions=>{counts.evaluations++;return evaluate(conditions);};
            },
            contactWeight(fact) {counts.votes++;return contactWeight(fact);}
        });
        return counts;
    }
    const once=work(true);
    assert.ok(once.context===1&&once.evaluations===1&&once.votes>0);
    assert.deepEqual(once,work(false));
    pass('pair routes: one projection, downstream targets, ranks, re-entry, gates, relabeling and closed arguments');
    assert.ok(!('mandatory' in list));
    const detailC={...down,partner:'C'};
    function expect(g,ids,args=detailC) {
        const r=query(g,args);
        verifyRequired(labels(g),args,r,collect(g,{...args,limit:1}),ids===null?null:new Set(ids));
    }
    expect(graph,['b','d','b3','c']);
    expect(graph,['b','d','b3','c'],up);
    expect(graph,['b','d','b3','c'],{...detailC,given:[on]});
    expect(graph,null,{...down,partner:'E'});
    expect(graph,null,{...down,partner:'F'});
    expect(graph,['b','b1','b2','e'],opened);
    expect(changed,['b','d','b3','c'].map(k=>renamed.get(k)),{
        ...detailC,field:aliases.get('A'),partner:aliases.get('C')});
    // The representative uses the sole direct edge. A longer alternative
    // can change BOTH endpoints. An opposing vote closes only that detour.
    const fork={nodes:[node('a','A'),node('a2','A'),node('c','C'),node('c2','C'),node('x','X')],
        assertions:[link('ac','a','c'),link('parallel','c','a','uses'),
            link('ax','a2','x'),link('xc','x','c2','defines',{conditions:[on]})]};
    const active={...detailC,given:[on]};
    expect(fork,['a','c']);
    expect(fork,[],active);
    expect(fork,[],{...up,given:[on]});
    expect(fork,['a','c'],{...active,predicateFilter:['derives','uses']});
    expect({...fork,assertions:[...fork.assertions,link('oppose','x','a2')]},['a','c'],active);
    expect({...fork,nodes:fork.nodes.filter(n=>n.id!=='a2')},['a','c'],active);
    const shared={...fork,assertions:[link('a','a','x'),link('a2','a2','x'),
        link('c','x','c'),link('c2','x','c2')]};
    expect(shared,['x']);expect(shared,['x'],up);
    expect({...shared,assertions:shared.assertions.slice(1)},['a2','x']);
    expect({...shared,assertions:shared.assertions.slice(0,3)},['x','c']);
    // Overlapping bypasses and a cycle. Landing on a point does not bypass
    // that point. Remove one bypass to expose the common joining point.
    const routes=[['a','u'],['u','v'],['v','w'],['w','z'],['z','c'],['a','l'],['l','r'],
        ['r','w'],['u','p'],['p','q'],['q','z'],['q','u'],['v','l']];
    const weave={nodes:['a','u','v','w','z','c','l','r','p','q'].map(id=>
        node(id,id==='a'?'A':id==='c'?'C':'B')),assertions:routes.map(([a,b],i)=>link('w'+i,a,b))};
    expect(weave,['a','z','c']);
    expect(weave,['a','z','c'],up);
    expect({...weave,assertions:weave.assertions.filter(e=>e.id!=='w10')},['a','w','z','c']);
    expect(flip(weave),['a','z','c'],{...down,field:'C',partner:'A'});
    pass('mandatory: longer bypass, alternative endpoints, shared middle, overlapping detours, cycle, filters, conflict, relabel');

    const singleton=query({nodes:[node('a','A')],assertions:[]},down);
    assert.equal(singleton.total,0);
    assert.deepEqual(singleton.reach,{equal:0,longer:0,compressedOnly:0,unreachable:0});
    for (const args of [{view:'reach'},{view:'reach',field:'A'},{...down,side:'both'},
        {...down,field:'X'},{...down,partner:'A'},{...down,partner:''},{...down,partner:'X'},
        {...down,partner:null},{...down,fromField:'B'},{...down,viaField:'B'},
        {partner:'C'},{...down,view:'peers',partner:'C'},{...down,limit:201}])
        assert.throws(()=>query(graph,args));
    for (const sample of [{nodes:Array(12001),assertions:[]},{nodes:graph.nodes,assertions:Array(60001)},
        {nodes:graph.nodes,assertions:[link('cap','a','b','uses',{conditions:Array(240001).fill(on)})]}]) {
        const result=query(sample,{...down,partner:'C'});
        assert.ok(result.limited&&result.reason);
        assert.ok(!('reach' in result)&&!('selected' in result)&&!('mandatory' in result));
    }
    pass('reach: stale bucket, equal endpoints, singleton, invalid partner and explicit refusal');

    // Independent relaxation over the generator's raw arcs. A crossing
    // outweighs any simple path length, so one integer orders both costs.
    function verifyGraph(seed) {
        let state=seed;
        function draw() {
            state=(Math.imul(state,1664525)+1013904223)>>>0;
            return state/2**32;
        }
        const fields=['__proto__','Z','Y','X','toString'];
        const nodes=Array.from({length:20},(_,i)=>node('p'+i,fields[i%5]));
        const graph={nodes,assertions:[]}, arcs=[], name=labels(graph);
        for (let i=0;i<nodes.length;i++) for (let j=i+1;j<nodes.length;j++) {
            if (draw()>0.14) continue;
            const [a,b]=draw()<0.5?[i,j]:[j,i], x=nodes[a].id,y=nodes[b].id;
            arcs.push([x,y]);
            graph.assertions.push(draw()<0.5?link('e'+arcs.length,x,y):link('e'+arcs.length,y,x,'uses'));
        }
        const visible=query(graph,{limit:200}).items;
        const unit=nodes.length+1;
        let partners=0, probes=0;
        for (const field of fields) for (const side of ['upstream','downstream']) {
            const args={view:'reach',field,side}, up=side==='upstream';
            const oriented=up?arcs.map(([a,b])=>[b,a]):arcs;
            const distance=new Map(nodes.map(({id})=>[id,name.get(id)===field?0:Infinity]));
            const folded=new Map(fields.map(f=>[f,f===field?0:Infinity]));
            for (let i=1;i<nodes.length;i++) for (const [a,b] of oriented) {
                const u=name.get(a),v=name.get(b);
                distance.set(b,Math.min(distance.get(b),distance.get(a)+(u===v?1:unit+1)));
                folded.set(v,Math.min(folded.get(v),folded.get(u)+1));
            }
            const overview=query(graph,args);
            assert.equal(overview.total,fields.length-1);
            const summary={equal:0,longer:0,compressedOnly:0,unreachable:0};
            for (const row of overview.items) {
                partners++;
                const {partner}=row, costs=nodes.filter(n=>name.get(n.id)===partner).map(n=>distance.get(n.id));
                const min=Math.min(...costs), reachable=Number.isFinite(min);
                const expected=reachable?Math.floor(min/unit):null;
                const bound=Number.isFinite(folded.get(partner))?folded.get(partner):null;
                const status=reachable?(bound===expected?'equal':'longer'):bound===null?'unreachable':'compressedOnly';
                summary[status]++;
                assert.deepEqual([row.fieldHops,row.crossings,row.steps,row.status,row.totalNodes,row.reachableNodes],
                    [bound,expected,reachable?min%unit:null,status,costs.length,costs.filter(Number.isFinite).length]);
                const fromField=up?partner:field, toField=up?field:partner;
                if (!up) assert.deepEqual(pair(graph,field,partner,{includeReach:true}).routes.forward,row);
                const direct=visible.some(x=>x.fromField===fromField&&x.toField===toField);
                assert.equal(row.crossings===1,direct);
                if (!direct) {
                    const transit=query(graph,{view:'transfer',fromField,toField});
                    assert.equal(row.crossings===2,transit.transfer.connectedFields>0);
                }
                const reverseArgs={...args,side:up?'downstream':'upstream',field:partner,partner:field};
                const opposite=query(graph,reverseArgs), back=opposite.selected;
                assert.deepEqual([back.fieldHops,back.crossings,back.steps],[row.fieldHops,row.crossings,row.steps]);
                const detailArgs={...args,partner}, result=query(graph,detailArgs);
                const witness=proof(graph,detailArgs,row,3);
                const required=deleted(name,arcs,fromField,toField);
                verifyRequired(name,detailArgs,result,witness,required);
                verifyRequired(name,reverseArgs,opposite,opposite.items,required);
                if (!up) account(result);
            }
            assert.deepEqual(overview.reach,summary);

            // One fresh terminal field per node; it can only be entered
            // from that node (also when the query reverses all edges).
            const sinks=nodes.map(({id})=>node('sink'+id,'probe'+id));
            const leaves=nodes.map(({id},i)=>up?link('to'+id,sinks[i].id,id):link('to'+id,id,sinks[i].id));
            const observation=query({nodes:[...nodes,...sinks],assertions:[...graph.assertions,...leaves]},args);
            for (const [id,d] of distance) {
                const r=observation.items.find(row=>row.partner==='probe'+id);
                assert.deepEqual([r.crossings,r.steps],d===Infinity?[null,null]:[Math.floor(d/unit)+1,d%unit+1]);
                probes++;
            }
        }
        return {seed,arcs:arcs.length,partners,probes};
    }
    const random=[27,513,1829,7133,83115].map(verifyGraph);
    console.log('DELETION by crossings 1, 2, 3+',JSON.stringify(distribution));
    pass('mandatory: delete each node, all ordered pairs and both directions, compare summary and every marker');
    pass('reach: independent relaxation, '+sum(random,'probes')+' node probes and '+sum(random,'partners')+
        ' ordered partners vs overview, transfer and reverse queries');

    const longName='界'.repeat(118), longId=i=>'甲'.repeat(89)+i;
    const long={nodes:[node('a','A'),...Array.from({length:260},(_,i)=>node(longId(i),longName)),node('c','C')],
        assertions:[]};
    for (let i=1;i<long.nodes.length;i++) {
        const x=long.nodes[i-1].id,y=long.nodes[i].id,id='端'.repeat(89)+i;
        long.assertions.push(i%2?link(id,x,y):link(id,y,x,'uses'));
    }
    const bulk={nodes:[node(longId(1),'A'),node(longId(2),longName)],
        assertions:long.assertions.map(({id})=>link(id,longId(1),longId(2)))};
    const both={view:'pair',fromField:'A',toField:longName,limit:200,includeReach:true};
    const start=query(bulk,both);
    assert.ok(start.byteLimited&&start.truncated);
    assert.equal(start.nextOffset,start.items.length);
    assert.equal(start.routes.forward.steps,1);
    assert.equal(start.routes.reverse.steps,null);
    assert.deepEqual(query(bulk,{...both,offset:start.nextOffset}).routes,start.routes);
    assert.deepEqual(collect(bulk,both),collect(bulk,{...both,includeReach:false,limit:31}));
    pass('pair routes: all ordered random pairs vs reach and complete UTF-8 assertion pages');
    const detail={...down,partner:'C',limit:200}, first=query(long,detail);
    assert.ok(first.byteLimited&&first.truncated);
    assert.equal(first.selected.steps,261);
    assert.equal(first.selected.crossings,2);
    const sequence=proof(long,detail,first.selected,200);
    const reversePath=proof(long,up,query(long,up).selected,37);
    assert.deepEqual(sequence,reversePath);
    assert.deepEqual(sequence.map(e=>e.id),long.assertions.map(e=>e.id));
    const after=query(long,{...detail,offset:300});
    assert.deepEqual(after.selected,first.selected);
    assert.deepEqual(first.mandatory,{total:262,source:1,target:1,intermediate:260});
    assert.deepEqual(after.mandatory,first.mandatory);
    assert.ok(sequence.every(e=>e.fromMandatory&&e.toMandatory));
    assert.deepEqual(after.items,[]);assert.equal(after.nextOffset,null);
    pass('reach: 261-edge continuous witness in both directions, UTF-8 byte cut and full paging');

    function time(label,sample,field,partner,side) {
        function measure(args) {
            let calls=0;
            const first=knowledgeFlow(sample,args,{context,contactWeight:f=>{calls++;return contactWeight(f);}});
            conserved(first);
            assert.equal(calls,sample.assertions.length);
            const ms=[];
            for (let i=0;i<5;i++) {
                const start=performance.now(), r=query(sample,args);
                ms.push(+(performance.now()-start).toFixed(3));
                assert.deepEqual(first,r);
            }
            return {first,cost:{calls,ms,medianMs:ms.toSorted((x,y)=>x-y)[2],
                bytes:bytes(first),items:first.items.length,total:first.total}};
        }
        const options={view:'reach',field,side};
        const overview=measure(options), detail=measure({...options,partner});
        assert.deepEqual(overview.first.reach,detail.first.reach);
        const rows=overview.first.truncated?collect(sample,{...options,limit:200}):overview.first.items;
        assert.deepEqual(rows.find(r=>r.partner===partner),detail.first.selected);
        return {label,nodes:sample.nodes.length,assertions:sample.assertions.length,field,side,
            reach:overview.first.reach,selected:detail.first.selected,overview:overview.cost,detail:detail.cost};
    }
    const chain={nodes:Array.from({length:6000},(_,i)=>node('p'+i,i===0?'A':i===5999?'C':'B')),
        assertions:Array.from({length:5999},(_,i)=>link('e'+i,'p'+i,'p'+(i+1)))};
    const costs=[time('mixed-28',ring(1500,1700,28,true),'f0','f1','downstream'),
        time('mixed-80',ring(6000,48000,80,true),'f0','f1','upstream'),
        time('chain',chain,'C','A','upstream')];
    assert.equal(costs[2].selected.crossings,2);assert.equal(costs[2].detail.total,5999);
    const last=query(chain,{...up,offset:5997});
    assert.deepEqual(last.items.map(e=>[e.step,e.id]),[[5998,'e5997'],[5999,'e5998']]);
    assert.deepEqual(last.selected,costs[2].selected);
    assert.deepEqual(last.mandatory,{total:6000,source:1,target:1,intermediate:5998});
    pass('reach: single projection per call, mixed sparse and dense graphs, 5999-edge chain last page');
    return {reach:list.reach,rows,paths,random,distribution,long:{steps:first.total,firstPage:first.items.length,
        bytes:bytes(first)},costs};
}
const reachReport=checkReach();

// Independent counterfactual: remove each visible endpoint and count
// surviving arcs from scratch. The generator supplies directed pairs,
// not the cell contribution maps used by the implementation.
function checkBalance(run) {
    const ask=(graph,args)=>run(graph,args,core);
    const between=(g,fromField,toField)=>ask(g,{view:'pair',fromField,toField}).balance;
    const external=(g,field)=>ask(g,{view:'field',field}).balance;
    const make=arcs=>({nodes:[...new Set(arcs.flat())].map(id=>node(id,id[0])),
        assertions:arcs.map(([u,v],i)=>i%2?link('e'+i,v,u,'uses'):link('e'+i,u,v))});
    function manual(nodes,arcs,a,b) {
        const names=new Map(nodes.map(n=>[n.id,n.facets.field?.[0]]));
        const matches=(u,v)=>names.get(u)===a&&(b===undefined?names.get(v)!==a:names.get(v)===b);
        const forward=arcs.filter(([u,v])=>matches(u,v)),back=arcs.filter(([u,v])=>matches(v,u));
        const net=forward.length-back.length;
        const remaining=(edges,id)=>edges.filter(([u,v])=>id!==u&&id!==v).length;
        const cuts=nodes.map(({id})=>({id,value:remaining(forward,id)-remaining(back,id)}));
        const values=[net,...cuts.map(r=>r.value)], lower=Math.min(...values),upper=Math.max(...values);
        const critical=x=>x===net?[]:cuts.filter(r=>r.value===x).map(r=>r.id).sort();
        const small=critical(lower),large=critical(upper);
        const status=!forward.length&&!back.length?'empty':!net?'balanced':
            values.some(x=>x*net<0)?'canReverse':values.includes(0)?'canTie':'stable';
        return {direction:b===undefined?'outgoing-minus-incoming':'forward-minus-reverse',
            net,lower,upper,lowerNode:small[0]??null,lowerTies:small.length,
            upperNode:large[0]??null,upperTies:large.length,status};
    }
    const examples={};
    function checkCase(name,arcs,expected) {
        const g=make(arcs), actual=between(g,'A','B');
        assert.deepEqual(actual,manual(g.nodes,arcs,'A','B'));
        assert.deepEqual([actual.net,actual.lower,actual.upper,actual.status],expected);
        const inverse=between(g,'B','A');
        assert.deepEqual(inverse,manual(g.nodes,arcs,'B','A'));
        assert.deepEqual([inverse.net,inverse.lower,inverse.upper,inverse.lowerNode,inverse.upperNode,
            inverse.lowerTies,inverse.upperTies,inverse.status],
            [0-actual.net,0-actual.upper,0-actual.lower,actual.upperNode,actual.lowerNode,
                actual.upperTies,actual.lowerTies,actual.status]);
        assert.deepEqual(between(make(arcs.map(([u,v])=>[v,u])),'A','B'),inverse);
        assert.deepEqual(between({nodes:g.nodes.toReversed(),assertions:g.assertions.toReversed()},'A','B'),actual);
        assert.equal(between(g,'A','A'),null);
        assert.ok(!('balance' in ask(g,{})));
        const field=manual(g.nodes,arcs,'A');
        for (const side of ['upstream','downstream']) {
            const view=ask(g,{view:'field',field:'A',side,limit:1,offset:1});
            assert.deepEqual(view.balance,field);
            assert.equal(view.downstream-view.upstream,field.net);
        }
        assert.deepEqual(external(g,'A'),field);
        examples[name]=actual;
    }
    checkCase('one',[['A0','B0']],[1,0,1,'canTie']);
    checkCase('star',[['A0','B0'],['A0','B1'],['A0','B2']],[3,0,3,'canTie']);
    checkCase('spread',[['A0','B0'],['A1','B1'],['A2','B2']],[3,2,3,'stable']);
    assert.equal(examples.spread.lowerTies,6);
    checkCase('turn',[['A0','B0'],['A0','B1'],['A0','B2'],['B0','A1'],['B3','A1']],
        [1,-2,3,'canReverse']);
    checkCase('cancel',[['A0','B0'],['A0','B1'],['B2','A0'],['A1','B3'],['B0','A1']],
        [1,0,2,'canTie']);
    assert.equal(examples.cancel.lowerTies,3);
    checkCase('equal',[['A0','B0'],['B1','A1']],[0,-1,1,'balanced']);
    checkCase('cycle',[['A0','B0'],['B0','A1'],['A1','B1'],['B1','A0']],[0,0,0,'balanced']);
    checkCase('internal',[['A0','A1'],['B0','B1']],[0,0,0,'empty']);
    const multi=[['A0','B0'],['A0','B1'],['C0','A0'],['D0','A1'],['A2','C1'],
        ['A1','A0'],['D0','B0']];
    checkCase('external',multi,[2,0,2,'canTie']);
    examples.field=external(make(multi),'A');
    assert.deepEqual([examples.field.net,examples.field.lower,examples.field.upper],[1,0,2]);
    assert.equal(between(raw,'A','C').status,'empty');
    assert.deepEqual(between(raw,'A','B'),manual(raw.nodes,[['a','x'],['a','y'],['b','x'],['y','b']],'A','B'));
    assert.equal(ask(raw,{view:'pair',fromField:'A',toField:'B',predicateFilter:['similar']}).balance.status,'empty');

    let comparisons=0;
    const graph=ring(84,252,7,true);
    const arcs=graph.assertions.map((f,k)=>k%2?[f.subject,f.object]:[f.object,f.subject]);
    const fields=[...new Set(graph.nodes.map(n=>n.facets.field[0]))];
    const ids=new Map(graph.nodes.map((n,i)=>[n.id,'id'+(100-i)]));
    const names=new Map(fields.map((f,i)=>[f,i?'g'+(10-i):'__proto__']));
    const changed={nodes:graph.nodes.map(n=>node(ids.get(n.id),names.get(n.facets.field[0]))).toReversed(),
        assertions:graph.assertions.toReversed().map((e,i)=>({...e,id:'changed'+i,
            subject:ids.get(e.subject),object:ids.get(e.object)}))};
    const renamedArcs=arcs.map(([u,v])=>[ids.get(u),ids.get(v)]);
    for (const a of fields) for (const b of [undefined,...fields]) if (a!==b) {
        const q=(g,a,b)=>b===undefined?external(g,a):between(g,a,b);
        const original=q(graph,a,b), alias=q(changed,names.get(a),names.get(b));
        assert.deepEqual(original,manual(graph.nodes,arcs,a,b));
        assert.deepEqual(alias,manual(changed.nodes,renamedArcs,names.get(a),names.get(b)));
        for (const key of ['status','net','lower','upper','lowerTies','upperTies'])
            assert.equal(original[key],alias[key]);
        comparisons++;
    }
    return {examples,comparisons};
}
const balanceReport=checkBalance(knowledgeFlow);
pass('one-node balance: star, ties, cancellation, reversal, diagonal, field-wide scope, relabeling and explicit recounts');

// Both ends of the allowed one-based row range, including parallel votes,
// unknown predicates and opposing directions. Hidden padding cannot vote.
const edgeRows={nodes:[node('a','A'),node('b','B'),node('c','C')],
    assertions:[link('z','a','b'),link('p','b','c'),link('0','a','b','related'),
        ...Array(59996).fill({visible:false}),link('a','b','a','uses')]};
const findRoute={view:'reach',field:'A',side:'downstream',partner:'C'};
assert.deepEqual(query(edgeRows,findRoute).items.map(e=>e.id),['a','p']);
assert.deepEqual(query({...edgeRows,assertions:edgeRows.assertions.toReversed()},findRoute),query(edgeRows,findRoute));
assert.deepEqual(pair(edgeRows,'A','B').items.map(e=>[e.id,e.contributes]),[['0',false],['a',true],['z',true]]);
const conflictRows={...edgeRows,assertions:edgeRows.assertions.with(-1,link('a','b','a'))};
assert.equal(query(conflictRows,findRoute).selected.status,'unreachable');
assert.equal(pair(conflictRows,'A','B').balance.status,'empty');
assert.equal(pair(conflictRows,'A','B').pairCoverage.conflict,1);
pass('first and last eligible row, directed minimum ID, non-votes, conflicting pair and route evidence');

export const report={node:process.version,fingerprint,checks,balance:balanceReport,reach:reachReport,overview,ab,diagonal:aa.forward,roles:roleReport,transfer:transferReport,bridges:bridgesReport,shortEvidence:shortReport,
    pageCap:{bytes:bytes(widePage),items:widePage.items.length,total:widePage.total},
    benchmarks,processPeakKiB:process.resourceUsage().maxRSS};
if (slot) writeFileSync('artifacts/flow.json',JSON.stringify(report,null,2));
console.log('Verified',checks.length,'groups. Process peak KiB',report.processPeakKiB);
