// Read-only adapter. The caller supplies the current authorized readKnowledgeMap
// snapshot and the same knowledge-core functions as the library's other readers.
import {validate} from './catalog.mjs';
import {findRoleAnalogies} from './cluster-roles.mjs';

const limits=Object.freeze({nodes:12000,assertions:60000,regions:128,items:5,routeEdges:12,responseBytes:98304});
const pair=(u,v)=>JSON.stringify([u,v]);
const distinct=ids=>[...new Set(ids)].sort();
const notes=[
    '仅供对读已知主领域中相似的前提、中介和用途。天然留空、不同用途或平行联系也能形成这种结构。分数仅用于结构排序，不能据此判断存在缺失、推断新领域或定位未知节点。',
    'witnesses 中的两份示范各有真实的有向路径，属于其他端点。environment 只记录本组两侧各自的可见接续，不能拼接成通路。extension 在左侧向前追溯、右侧向后延伸，fork 两边并列。',
    'directCount 计同向直连的不同节点对。route 只查穿过一个其他区域的有向通路，未判断一般可达性。evidence 中 from 到 to 为依据到用途，subject 和 object 保留原断言。同分同名次。'
];

function refused(args,reason,scope={},partition={by:'field'}) {
    return {items:[],limited:true,reason,limit:args.limit??limits.items,limits,
        tied:false,tiedFirst:false,truncated:false,candidates:null,
        scope:{map:'current',sampled:false,...scope},partition,evidence:[],notes};
}
function oversized(size) {
    return size.nodes>limits.nodes || size.assertions>limits.assertions;
}

// Check before allocating the scope set or materializing a map. Include all
// stored rows in this conservative guard, without disclosing unpublished counts.
export function readRoleAnalogies(args,{one,store,scope,...core}) {
    validate('roleAnalogies',args);
    const size=one('SELECT (SELECT count(*) FROM kg_nodes) nodes, (SELECT count(*) FROM kg_assertions) assertions');
    if (oversized(size)) return refused(args,'inputLimit');
    return roleAnalogies(store.readKnowledgeMap(scope()),args,core);
}

function current(row) {
    return !row.inherited && (row.status===undefined||row.status==='verified') &&
        (row.review===undefined||row.review==='verified') && (row.evidence===undefined||row.evidence==='current');
}
function project(snapshot,args,{context,contactWeight}) {
    const evaluate=context(args.given??[]), filter=args.predicateFilter&&new Set(args.predicateFilter);
    const nodes=new Map(), votes=new Map(), ids=new Set();
    for (const n of snapshot.nodes) if (current(n)) {
        if (nodes.has(n.id)) throw Error('Duplicate node ID');
        nodes.set(n.id,n);
    }
    let reviewed=0,accepted=0,conflicts=0;
    for (const f of snapshot.assertions) {
        const {subject,object,id,predicate}=f;
        if (!current(f)||!nodes.has(subject)||!nodes.has(object)) continue;
        reviewed++;
        if (subject===object || (filter&&!filter.has(predicate)) || evaluate(f.conditions??[])!=='met') continue;
        const weight=contactWeight(f);
        if (!weight?.direction || !(weight.q>0)) continue;
        if (ids.has(id)) throw Error('Duplicate assertion ID');
        ids.add(id);
        const [from,to]=weight.direction===1?[object,subject]:[subject,object];
        const k=pair(from,to), old=votes.get(k);
        const row={id,from,to,subject,object,predicate,parallelCount:(old?.parallelCount??0)+1};
        // A representative is for lookup only. Opposing votes cancel even
        // when many more assertions point one way than the other.
        if (!old||old.id>id) votes.set(k,row);
        else old.parallelCount++;
    }
    const active=new Set(),edges=[],records=new Map();
    for (const row of votes.values()) {
        const {from,to,id}=row;
        if (votes.has(pair(to,from))) {if (from<to) conflicts++;continue;}
        active.add(from); active.add(to);
        edges.push({from,to,id});
        accepted+=row.parallelCount;
        records.set(id,row);
    }
    const scope={map:'current',sampled:false,permission:'verified-current-visible',condition:'met',
        givenCount:args.given?.length??0,predicateFilter:args.predicateFilter??null,
        nodes:nodes.size,assertions:reviewed,active:active.size,isolated:nodes.size-active.size,
        direction:'basis-to-use',opposingPairs:conflicts,acceptedAssertions:accepted,edges:edges.length};
    return {scope,nodes,active,edges,records};
}

function primaryField(node) {
    const fields=node.facets?.field;
    if (fields===undefined || (Array.isArray(fields)&&!fields.length)) return 'Unfiled';
    if (!Array.isArray(fields)||fields.length!==1||typeof fields[0]!=='string'||
        !fields[0].trim()||fields[0].length>120) throw Error('Invalid primary field');
    return fields[0];
}

function describe(rows,regions,records) {
    const counts=new Map();
    for (const {from,to,parallelCount} of records.values()) {
        const k=pair(regions.get(from),regions.get(to));
        const count=counts.get(k)??{directCount:0,directAssertions:0};
        count.directCount++;count.directAssertions+=parallelCount;
        counts.set(k,count);
    }
    let rank=0;
    return rows.map((item,index)=>{
        const {upstream,downstream,score,support,witnesses,environment}=item;
        if (!index||score!==rows[index-1].score) rank=index+1;
        const pairs=item.pairs.map(p=>{
            const k=pair(p.upstream,p.downstream), length=p.route?.path.length;
            const route=p.route?{middle:p.route.middle,length,omitted:length>limits.routeEdges,
                ...(length<=limits.routeEdges?{path:p.route.path}:{})}:null;
            // Build the reference set from what is actually displayed. An
            // omitted route must not hide a shared environment/direct ID.
            const ends=[environment.left.find(x=>x.region===p.upstream),environment.right.find(x=>x.region===p.downstream)];
            const evidence=distinct([...ends.flatMap(x=>[...x.path,...x.extension]),
                ...(p.directEdge?[p.directEdge]:[]),...(route?.path??[])]);
            return {upstream:p.upstream,downstream:p.downstream,direct:p.direct,directEdge:p.directEdge,
                ...(counts.get(k)??{directCount:0,directAssertions:0}),route,evidence};
        });
        const evidence=distinct([...pairs.flatMap(p=>p.evidence),...witnesses.flatMap(w=>w.evidence)]);
        return {rank,tierSize:rows.filter(x=>x.score===score).length,score,upstream,downstream,
            pairs,support,witnesses,environment,evidence};
    });
}

function explanation(result) {
    if (result.items.length||result.tied) return result.reason;
    const {templates,repeated,unmatched,overlap,alreadyServed}=result.stats;
    return !templates?'noTemplate':!repeated?'noRepeatedRole':overlap?'overlappingSides':
        unmatched?'unmatchedOrAmbiguous':alreadyServed?'alreadyServed':result.reason;
}

/** The caller authorizes the snapshot and supplies context and contactWeight. */
export function roleAnalogies(snapshot,args={},core) {
    validate('roleAnalogies',args);
    if (oversized({nodes:snapshot.nodes.length,assertions:snapshot.assertions.length})) return refused(args,'inputLimit');
    const {scope,nodes,active,edges,records}=project(snapshot,args,core);
    const regions=new Map([...active].map(id=>[id,primaryField(nodes.get(id))]));
    const partition={by:'field',basis:'active-primary-field',regions:new Set(regions.values()).size};
    if (partition.regions>limits.regions) return refused(args,'regionLimit',scope,partition);
    const graph={nodes:[...regions].map(([id,region])=>({id,region})),edges};
    const limit=args.limit??limits.items;
    const result=findRoleAnalogies(graph,{limit});
    if (result.limited) return refused(args,result.reason,scope,partition);
    const {candidates,tiedFirst}=result;
    let {truncated,tied}=result;
    let items=describe(result.items,regions,records), reason=explanation(result), limited=false;
    for (;;) {
        const evidence=distinct(items.flatMap(item=>item.evidence)).map(id=>{
            const row=records.get(id);
            return {...row,fromRegion:regions.get(row.from),toRegion:regions.get(row.to)};
        });
        const response={items,limit,limited,truncated,tied,tiedFirst,reason,candidates,
            scope,partition,evidence,limits,notes};
        if (Buffer.byteLength(JSON.stringify(response))<=limits.responseBytes) return response;
        if (!items.length) return refused(args,'responseLimit',scope,partition);
        const last=items.at(-1);
        items=items.filter(x=>x.rank!==last.rank);
        truncated=true;
        limited=true;
        reason='responseLimit';
        tied=tied||last.tierSize>1;
    }
}
