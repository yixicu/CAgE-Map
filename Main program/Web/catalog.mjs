// One vocabulary for terminal help, MCP tools and the local service.
const str={type:'string',minLength:1}, num={type:'number'}, bool={type:'boolean'};
const int=(minimum,maximum)=>({type:'integer',minimum,maximum});
const list={type:'array',items:str};
const id={...str,maxLength:96,description:'1–96 characters: letters, digits, _ . : -'};
const quantity={type:'object',additionalProperties:false,required:['scope','name'],
    properties:{scope:str,name:str,value:bool,unit:str,min:num,max:num,openMin:bool,openMax:bool},
    oneOf:[{required:['value'],not:{anyOf:['unit','min','max','openMin','openMax'].map(k=>({required:[k]}))}},
        {required:['unit'],not:{required:['value']},anyOf:[{required:['min']},{required:['max']}]}]};
const terms={type:'array',items:quantity,description:'AND. e.g. [{"scope":"medium","name":"uniform","value":true}]'};
const fields={
    id,requestId:{...id,description:'Stable retry ID. Reuse only with identical input.'},subject:id,object:id,target:id,
    anchor:{...id,description:'Reviewed or your own pending node ID. Also supply relation and basis.'},
    title:{...str,maxLength:200},field:{...str,maxLength:120},kind:{...str,maxLength:120},
    secondaryFields:{...list,items:{...str,maxLength:120},uniqueItems:true,description:'Additional fields, excluding the primary field. Omit to preserve on revision. [] clears.'},
    fieldScope:{type:'string',enum:['any','primary','secondary'],description:'Match field in either role (default), primary only or secondary only.'},
    tags:{...list,maxItems:40,items:{...str,maxLength:64}},markdown:{...str,maxLength:4000000},
    targetType:{type:'string',enum:['node','link'],description:'Use read for a node or neighbors for a specific link ID and version.'},
    reason:{...str,maxLength:1000,description:'Explain why the reviewed node or link should be removed.'},
    version:int(1,1e9),q:{type:'string',maxLength:256},offset:int(0,1e9),limit:int(1,100),
    basis:{...str,maxLength:8000},predicate:{...str,maxLength:64},relation:{...str,maxLength:64},predicateFilter:list,
    confidence:{...num,minimum:0,maximum:1},weight:{...num,minimum:0},given:terms,conditions:terms,
    depth:int(1,24),scale:{...num,minimum:0,maximum:12},round:int(0,1e9),destinationRound:int(0,1e9),
    viaRound:int(0,1e9),radius:int(1,12),
    method:{type:'string',enum:['interfaces','context','analogy']},
    includeWeak:{type:'boolean',description:'Include tentative leads. Candidates never constitute proof.'},
    lens:{type:'string',enum:['whole','roles']},dryRun:bool,direction:{type:'string',enum:['forward','both','reverse']}
};

fields.links={type:'array',minItems:1,maxItems:64,description:'Outgoing links to reviewed nodes, your pending nodes, or other IDs in the same createMany batch.',
    items:{type:'object',additionalProperties:false,required:['object','predicate','basis'],
        properties:Object.fromEntries(['object','predicate','basis','conditions','weight','confidence'].map(k=>[k,fields[k]]))}};
fields.tags.description='Approved names from vocabulary().tags. Use newTags on creation to request new names separately.';
fields.newTags={...fields.tags,description:'Tags proposed for this node. Each name needs separate human review. Repeat a name on every applicable node.'};
fields.nodes={type:'array',minItems:1,maxItems:100,description:'New nodes. links may also target IDs anywhere in this batch.',
    items:{type:'object',additionalProperties:false,required:['id','title','markdown'],
        properties:Object.fromEntries(['id','title','markdown','field','secondaryFields','kind','tags','newTags','links'].map(k=>[k,fields[k]]))}};
// Keep CLI validation self-contained. Presence constraints are also
// enforced here when tools are called without an MCP schema validator.
const flowViews={
    overview:[[],[]],
    pair:[['fromField','toField'],['includeReach']],
    field:[['field'],['side']],
    peers:[['field','side'],[]],
    transfer:[['fromField','toField'],['viaField']],
    bridges:[[],['field']],
    reach:[['field','side'],['partner']]
};
const flowTerms={...quantity};
function validateFlow(args) {
    const view=args.view??'overview';
    const [required,optional]=flowViews[view];
    for (const key of required) if (!Object.hasOwn(args,key))
        bad('Missing '+key,key,'Required for '+view);
    for (const key of ['field','side','partner','fromField','toField','viaField','includeReach'])
        if (Object.hasOwn(args,key)&&!required.includes(key)&&!optional.includes(key))
            bad('Unexpected parameter',key,'Not used for '+view);
    if (view==='pair'&&args.includeReach&&args.fromField===args.toField)
        bad('Same endpoints','toField','A different primary field when includeReach is true');
    if (view==='transfer') {
        if (args.fromField===args.toField) bad('Same endpoints','toField','A different primary field');
        if (args.viaField===args.fromField||args.viaField===args.toField)
            bad('Same intermediary','viaField','A third primary field');
    }
    if (view==='reach'&&args.field===args.partner) bad('Same partner','partner','A different primary field');
    let units=0;
    for (const term of args.given??[]) units+=term.name.length+term.scope.length+(term.unit?.length??0);
    if (units>65536) bad('Invalid context size','given','At most 65536 UTF-16 units across scope, name and unit');
}
function tool(name,purpose,required,optional,result) {
    const names = s => s ? s.split(' ') : [];
    const args = [...names(required),...names(optional)];
    const properties=Object.fromEntries(args.map(key=>[key,fields[key]]));
    if (name==='observe'||name==='hypotheses') properties.lens={type:'string',enum:['whole','roles','strength','foundations','applications'],
        description:'Contacts, directional roles, weighted links, shared inputs or shared downstream uses. Analytical lenses return peers with evidence. Omitting round uses their suggested scale.'};
    if (name==='hypotheses') {
        properties.limit=int(1,40);
        properties.lens={...properties.lens,description:'The organizational lens. Leave rounds unspecified to sample scales, or pin either endpoint.'};
        properties.viaRound={...fields.viaRound,description:'Intermediate level for interfaces, or outer level for context. Not used by analogy.'};
    }
    if (name==='knowledgeFlow') {
        properties.view={type:'string',enum:Object.keys(flowViews),default:'overview',
            description:'overview 按主领域汇总。field 必填 field，可选 side。peers 与 reach 必填 field、side，reach 可选不同的 partner。bridges 可选 field。pair 与 transfer 必填 fromField、toField，transfer 可选 viaField，三域互异。'};
        properties.side={type:'string',enum:['upstream','downstream']};
        properties.includeReach={type:'boolean',description:'仅 pair 可用。不同主领域时设为 true，附上两域各自查下游时对方的距离与覆盖摘要。'};
        for (const key of ['fromField','toField','viaField','partner']) properties[key]=fields.field;
        properties.limit={...int(1,200),default:50};
        properties.given={...terms,maxItems:64,items:flowTerms};
        properties.predicateFilter={...list,maxItems:64,items:{...str,maxLength:64}};
    }
    if (name==='roleAnalogies') {
        properties.limit=int(1,5);
        properties.predicateFilter={...list,maxItems:64,items:{...str,maxLength:64}};
        const label={...str,maxLength:120};
        properties.given={...terms,maxItems:64,items:{...quantity,properties:{...quantity.properties,scope:label,name:label,unit:label}}};
    }
    if (name==='read') properties.limit=int(1,64000);
    if (['search','neighbors','pending'].includes(name)) properties.limit=int(1,500);
    return {name,description:purpose+' → '+result,inputSchema:{type:'object',properties,
        required:names(required),additionalProperties:false}};
}
const note='requestId id title markdown', facets='field secondaryFields kind tags dryRun';
export const tools = [
    tool('workspace','Check the active map and client binding before work','','','library, id, name, bound and matched'),
    tool('vocabulary','List approved fields, types, tags and relation names','','','Names and usage counts'),
    tool('search','查找已审核知识','', 'q field fieldScope kind tags offset limit','节点摘要及下一页偏移'),
    tool('read','分段读取正文','id','offset limit','Markdown、属性、版本及语句'),
    tool('neighbors','查看双向显式断言','id','given predicateFilter offset limit','关系 ID、版本、方向、条件、证据及来源'),
    tool('path','查找条件成立的路径','id target','given predicateFilter depth direction','路径和逐步依据，不能作证明'),
    tool('suggest','按可达程度寻找候选','id','scale given predicateFilter limit','候选分数、路径与并列标记'),
    tool('observe','观察节点所在的组织与跨层流','id','round destinationRound lens given predicateFilter limit','层次、成员、流、预测和可追溯的相似候选'),
    tool('roleAnalogies','只读对比已知主领域中的前提、中介与用途组合，无需指定节点','','given predicateFilter limit','两份真实有向示范和两侧环境支持的结构类比，仅供核查，不能判断缺失'),
    tool('knowledgeFlow','只读核查主领域之间从依据到用途的联系及可达方向','','view field side partner fromField toField viaField includeReach given predicateFilter limit offset','当前可见范围、汇总、分页和可复核的断言，不做预测'),
    tool('reason','解释已登记的联合前提','id','given','语句和可追溯的证明状态'),
    tool('hypotheses','Find unlinked nodes or groups for review only','id','lens round destinationRound viaRound method includeWeak given predicateFilter limit radius','Ranked leads by method, levels, controls and verified evidence IDs. No inference or write.'),
    tool('locate','预估新节点的位置','id','given limit lens','锚点、跨层位置和建议'),
    tool('pending','列出本通道待审提案','','offset limit','待审对象和版本，标签按名称合并'),
    tool('create','提交新节点，可附带最多 64 条关系。新标签单独审核',note,facets+' newTags anchor relation basis links','待审批次与节点 ID'),
    tool('createMany','Submit 1–100 nodes atomically. Each node may include links and newTags for separate review.','requestId nodes','dryRun','batch, ids, linkIds, proposedTags and status'),
    tool('link','提交有向断言，两端可为正式节点或本通道待审节点','requestId id subject predicate object basis','weight confidence conditions dryRun','待审批次与断言 ID'),
    tool('revise','提交完整替换稿，保留现行版本',note+' version',facets,'待审修订批次'),
    tool('remove','Propose moving a reviewed node to Trash or revoking one reviewed link. Requires human approval.','requestId targetType id version reason','dryRun','Target, version and pending batch. dryRun validates without writing.')
];
export function expected(f) {
    if (f.enum) return f.enum.join(' | ');
    if (f===id||f===fields.anchor||f===fields.requestId) return id.description;
    if (f.type==='array') return 'array of '+expected(f.items)+(f.maxItems?' (max '+f.maxItems+')':'');
    if (f===fields.links.items) return '{object, predicate, basis, conditions?, weight?, confidence?}';
    if (f===fields.nodes.items) return '{id, title, markdown, field?, secondaryFields?, kind?, tags?, newTags?, links?}';
    if (f.type==='object') return '{scope, name, value:boolean} or {scope, name, unit, min and/or max}';
    if (f.type==='string') return (f.minLength?'non-empty ':'')+'string'+(f.maxLength?' (max '+f.maxLength+')':'');
    return f.type+(f.minimum!==undefined?' >= '+f.minimum:'')+(f.maximum!==undefined?' <= '+f.maximum:'');
}
function bad(message,field,format) {
    throw Object.assign(Error(message),{field,expected:format});
}
function verify(x,f,key) {
    const fail=()=>bad('Invalid '+key,key,expected(f));
    if (f.type==='array') {
        if (!Array.isArray(x)||x.length>f.maxItems||x.length<f.minItems) fail();
        x.forEach((v,i)=>verify(v,f.items,key+'['+i+']'));
    } else if (f.type==='object') {
        if (!x||typeof x!=='object'||Array.isArray(x)) fail();
        for (const [k,v] of Object.entries(x)) {
            if (!Object.hasOwn(f.properties,k)) bad('Unexpected parameter',key+'.'+k,Object.keys(f.properties).join(', '));
            verify(v,f.properties[k],key+'.'+k);
        }
        const interval=x.min!==undefined||x.max!==undefined;
        for (const required of f.required) if (!Object.hasOwn(x,required)) {
            const field=key+'.'+required;
            bad('Missing '+field,field,expected(f.properties[required]));
        }
        if (f===fields.links.items||f===fields.nodes.items) return;
        if (x.value!==undefined?
            Object.keys(x).some(k=>!['name','scope','value'].includes(k)):
            !x.unit||!interval||x.min>x.max||x.min===x.max&&(x.openMin||x.openMax)||
            (f===flowTerms?x.openMin:x.openMin!==undefined)&&x.min===undefined||
            (f===flowTerms?x.openMax:x.openMax!==undefined)&&x.max===undefined) fail();
    } else if (f.type==='string') {
        if (typeof x!=='string'||(f.minLength&&!x.trim())||x.includes('\0')||x.length>f.maxLength||f.enum&&!f.enum.includes(x)) fail();
        if (f===id||f===fields.anchor||f===fields.requestId) {
            if (!/^[\p{L}\p{N}_.:-]{1,96}$/u.test(x)) bad('Invalid '+key,key,id.description);
        }
    } else if (f.type==='boolean') {
        if (typeof x!=='boolean') fail();
    } else if (!Number.isFinite(x)||x<f.minimum||x>f.maximum||f.type==='integer'&&!Number.isSafeInteger(x)) fail();
}
export function validate(name,args,web=false) {
    const spec=tools.find(t=>t.name===name)?.inputSchema;
    if (!spec) bad('Invalid request','name',tools.map(t=>t.name).join(' | '));
    if (!args||typeof args!=='object'||Array.isArray(args)) bad('Invalid request','arguments','JSON object');
    const required=spec.required.slice();
    if (name==='create' && 'links' in args && ('anchor' in args||'basis' in args||'relation' in args))
        bad('Mixed link formats','links','Use links alone, or provide anchor with relation and basis');
    if (name==='create' && ('anchor' in args||'basis' in args||'relation' in args)) required.push('anchor','relation','basis');
    for (const key of required) if (!Object.hasOwn(args,key)) bad('Missing '+key,key,expected(spec.properties[key]));
    for (const [key,x] of Object.entries(args)) {
        if(web&&name==='hypotheses'&&key==='allNodes'){
            verify(x,{type:'boolean'},key);
            continue;
        }
        if (!Object.hasOwn(spec.properties,key)) bad('Unexpected parameter',key,Object.keys(spec.properties).join(', '));
        const f=web&&name==='read'&&key==='limit'?int(1,4000000):spec.properties[key];
        verify(x,f,key);
    }
    if (name==='knowledgeFlow') validateFlow(args);
    if (args.fieldScope&&!args.field) bad('Missing field','field','A field name when using fieldScope');
    if(name==='createMany'){
        const ids=new Set();
        for(const [i,node] of args.nodes.entries()){
            const prefix='nodes['+i+'].';
            if(ids.has(node.id))bad('Duplicate node',prefix+'id','A distinct ID for each new node');
            ids.add(node.id);
            validateNode(node,prefix);
        }
    }else if(name==='create'||name==='revise')validateNode(args,'');
    if (name==='link'&&args.subject===args.object) bad('Invalid object','object','Reviewed or own pending node ID different from subject');
    if (name==='create'&&args.anchor===args.id) bad('Invalid anchor','anchor','Reviewed or own pending node ID different from new id');
}
function validateNode(args,prefix){
    if(args.newTags){
        const all=new Set((args.tags||[]).map(t=>t.trim()));
        args.newTags.forEach((s,i)=>{
            if(/[\u0000-\u001f]/.test(s))bad('Invalid tag',prefix+'newTags['+i+']','Single-line tag, 1–64 characters');
            all.add(s.trim());
        });
        if(all.size>40)bad('Too many tags',prefix+'newTags','Up to 40 distinct tags and newTags combined');
    }
    if (args.secondaryFields) {
        const seen=new Set([args.field?.trim()??'Unfiled']);
        args.secondaryFields.forEach((raw,i)=>{
            const value=raw.trim();
            if (seen.has(value)) bad('Duplicate field',prefix+'secondaryFields['+i+']','A distinct field other than the primary field');
            seen.add(value);
        });
    }
    if (args.links) {
        const seen=new Set();
        args.links.forEach((item,i)=>{
            if (item.object===args.id) bad('Invalid target',prefix+'links['+i+'].object','A target ID different from the new ID');
            const key=JSON.stringify([item.object,item.predicate.trim(),item.basis.trim(),item.conditions||[],item.weight??1,item.confidence??1]);
            if (seen.has(key)) bad('Duplicate relationship',prefix+'links['+i+']','Remove duplicate or provide different evidence');
            seen.add(key);
        });
    }
}
export function failure(e) {
    const error=e.code==='ENOENT'||e.message==='fetch failed'?'Start CAgE Map first':e.message;
    if (e instanceof SyntaxError) return {error:'Invalid JSON',expected:'One JSON object, e.g. {"id":"fourier"}'};
    return {error,field:e.field,expected:e.expected??({
        'Active map changed':'Check workspace. Reconnect with --map ID or CAGE_MAP_ID only for the intended map.',
        'Switching maps':'Wait for the switch to finish and verify workspace before retrying',
        'Unknown tag':'Choose vocabulary().tags[].value. In create or createMany, put proposed names in newTags on each relevant node.',
        'Unknown observation round':'Choose a value from observe(id).rounds',
        'Removal version changed':'Refresh id and version using read for a node or neighbors for a link. Review the current target before resubmitting.',
        'Removal target unavailable':'Choose a reviewed node ID from read or a reviewed link ID from neighbors. Pending drafts can be rejected in Review.',
        'Removal already pending':'Check pending for the existing request or ask the reviewer to decide it.',
        'Revision conflict':'Read the current version and rebase your proposal before retrying',
        'Request conflict':'Use identical parameters for a retry or choose a new requestId',
        'Node unavailable':'Use an existing, reviewed ID returned by search',
        'Statement version pinned':'This node has a formal statement. Create a separate draft or ask for human review',
        'ID already exists':'Choose an unused node or link ID. Use revise with the current version for an existing node',
        'Contradictory context':'Provide compatible conditions for each scope and name'
    })[error]};
}
export function help(filter='') {
    return tools.filter(t=>JSON.stringify(t).includes(filter)).map(({name,description,inputSchema:s})=>{
        const args=Object.keys(s.properties).map(k=>s.required.includes(k)?k:'['+k+']');
        return name+' '+args.join(' ')+'  '+description;
    });
}
