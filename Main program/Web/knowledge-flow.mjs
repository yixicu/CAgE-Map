// Pure query over a caller-authorized readKnowledgeFlowSnapshot or full readKnowledgeMap result.
// contactWeight sets direction before any grouping. No prose or layout input.
const limits=Object.freeze({nodes:12000,assertions:60000,fields:256,conditionTerms:240000,
    givenUnits:65536,conditionUnits:8_000_000,
    page:200,topNodes:8,responseBytes:196608});
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const ratio=(x,n)=>n?x/n:null;
const utf8=new TextEncoder();
const bytes=value=>utf8.encode(JSON.stringify(value)).length;
const keys=new Set(['view','fromField','toField','viaField','field','side','partner','includeReach','predicateFilter','given','limit','offset']);
const termKeys=new Set(['name','scope','unit','value','min','max','openMin','openMax']);
function label(s,max=120) {
    if (typeof s!=='string'||s.length>max||!s.trim()||s.includes('\0')) throw Error('Invalid flow label or ID');
    return s;
}
// Auto-generated link IDs are bounded in Unicode code points by library.mjs.
function identifier(s) {
    label(s,192);
    if (s.length>96 && Array.from(s).length>96) throw Error('Invalid flow ID');
    return s;
}
function conditionUnits(list) {
    let n=0;
    for (const c of list) for (const k of ['scope','name','unit']) {
        if (typeof c[k]==='string') n+=c[k].length;
    }
    return n;
}
function validateGiven(list) {
    if (!Array.isArray(list)||list.length>64||conditionUnits(list)>limits.givenUnits)
        throw Error('Invalid context size');
    for (const c of list) {
        label(c.name,limits.givenUnits);label(c.scope,limits.givenUnits);
        if ('unit' in c) label(c.unit,limits.givenUnits);
        if (Object.keys(c).some(k=>!termKeys.has(k))) throw Error('Unknown condition attribute');
    }
}
function query(args) {
    if (!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(k=>!keys.has(k)))
        throw Error('Invalid flow arguments');
    const {view='overview',limit=50,offset=0,given=[],predicateFilter,fromField,toField,viaField,field,side,partner,includeReach}=args;
    if (!Number.isSafeInteger(limit)||limit<1||limit>limits.page||
        !Number.isSafeInteger(offset)||offset<0||offset>1e9) throw Error('Invalid flow page');
    if (view==='pair'||view==='transfer') { label(fromField);label(toField); }
    else if ('fromField' in args||'toField' in args) throw Error('Unexpected field pair');
    if ('includeReach' in args && (view!=='pair'||typeof includeReach!=='boolean'||(includeReach&&fromField===toField)))
        throw Error('Expected a pair-only boolean includeReach, true requires distinct primary fields');
    if (view==='transfer') {
        if ('viaField' in args) label(viaField);
        if (fromField===toField||viaField===fromField||viaField===toField)
            throw Error('Transfer requires distinct primary fields');
    } else if ('viaField' in args) throw Error('Unexpected intermediary');
    if ('partner' in args) {
        if (view!=='reach') throw Error('Unexpected reach partner');
        label(partner);
        if (partner===field) throw Error('Reach requires distinct primary fields');
    }
    if (view==='bridges') {
        if ('field' in args) label(field);
        if ('side' in args) throw Error('Unexpected side');
    } else if (view==='field'||view==='peers'||view==='reach') {
        label(field);
        if ((view!=='field'||side!==undefined)&&side!=='upstream'&&side!=='downstream')
            throw Error('Expected upstream or downstream');
    } else if ((view!=='overview'&&view!=='pair'&&view!=='transfer')||'field' in args||'side' in args) throw Error('Invalid flow view');
    validateGiven(given);
    if (predicateFilter!==undefined) {
        if (!Array.isArray(predicateFilter)||predicateFilter.length>64) throw Error('Invalid predicate filter');
        for (const p of predicateFilter) label(p,64);
    }
    return {view,limit,offset,given,fromField,toField,viaField,field,side,partner,includeReach,
        filter:predicateFilter===undefined?null:new Set(predicateFilter)};
}

function current(row) {
    return row.visible!==false && row.current!==false &&
        (row.status===undefined||row.status==='verified') &&
        (row.review===undefined||row.review==='verified') &&
        (row.evidence===undefined||row.evidence==='current');
}
function primary(n) {
    const fields=n.facets?.field;
    if (fields===undefined||(Array.isArray(fields)&&!fields.length)) return 'Unfiled';
    if (!Array.isArray(fields)||fields.length!==1) throw Error('Invalid primary field');
    return label(fields[0]);
}

function partition(rows) {
    const fields=new Map(), nodes=[], index=new Map();
    for (const n of rows) {
        if (!current(n)||n.inherited) continue;
        const id=identifier(n.id), field=primary(n);
        if (index.has(id)) throw Error('Duplicate node ID');
        if (!fields.has(field)) {
            if (fields.size===limits.fields) return null;
            fields.set(field,{field,nodes:0,active:0,incoming:0,outgoing:0,internal:0});
        }
        const group=fields.get(field);
        group.nodes++;
        index.set(id,nodes.length);
        nodes.push({id,group,active:false});
    }
    return {fields,nodes,index};
}

// Pair keys use dense local node indices, never concatenated user strings.
// Bits 1 and 2 denote the two possible directions. Unknown votes set no bit.
// Keep full parallel details for the selected field pair only. Comparisons
// need one representative directed assertion per eligible external pair.
function project(rows,layout,q,{context,contactWeight}) {
    const {nodes,index}=layout, n=nodes.length;
    const evaluate=context(q.given), pairs=new Map(), ids=new Set(), details=[];
    const excluded={inherited:0,predicate:0,self:0,unmet:0,unknown:0,conflict:0,
        invalidWeight:0,invalidConfidence:0,contradiction:0};
    // Summary views need only the mask. For evidence views store the
    // representative beside the mask to avoid another map of node pairs.
    const summaryOnly=q.view==='overview'||q.view==='field'||(q.view==='reach'&&q.partner===undefined);
    const comparing=q.view==='pair'&&q.fromField!==q.toField;
    let assertions=0, eligible=0, work=0, units=0;
    for (const fact of rows) {
        if (!current(fact)) continue;
        const s=index.get(fact.subject), t=index.get(fact.object);
        if (s===undefined||t===undefined) continue;
        assertions++;
        if (fact.inherited) {excluded.inherited++;continue;}
        if (q.filter&&!q.filter.has(fact.predicate)) {excluded.predicate++;continue;}
        if (s===t) {excluded.self++;continue;}
        // context(given) above still validates the query even if no edge
        // has constraints. The store treats an empty requirement as met.
        const conditions=fact.conditions;
        if (conditions!==undefined) {
            if (!Array.isArray(conditions)) throw Error('Invalid conditions');
            if (conditions.length) {
                if ((work+=conditions.length)>limits.conditionTerms||
                    (units+=conditionUnits(conditions))>limits.conditionUnits) return null;
                const verdict=evaluate(conditions);
                if (verdict!=='met') {
                    if (!['unknown','unmet','conflict'].includes(verdict)) throw Error('Invalid condition verdict');
                    excluded[verdict]++;continue;
                }
            }
        }
        const {weight=1,confidence=1}=fact;
        if (!Number.isFinite(weight)||weight<=0) {excluded.invalidWeight++;continue;}
        if (!Number.isFinite(confidence)||confidence<=0||confidence>1) {excluded.invalidConfidence++;continue;}
        label(fact.predicate,64);
        // With valid positive weights and distinct endpoints the vocabulary
        // returns undefined only for an explicit contradiction predicate.
        const vote=contactWeight(fact);
        if (!vote) {excluded.contradiction++;continue;}
        if (![1,0,-1].includes(vote.direction)) throw Error('Invalid contact direction');
        const id=identifier(fact.id);
        if (ids.has(id)) throw Error('Duplicate assertion ID');
        ids.add(id);
        const lo=Math.min(s,t), hi=Math.max(s,t), k=lo*n+hi;
        const bit=!vote.direction?0:(vote.direction===1?t:s)===lo?1:2;
        eligible++;
        if (summaryOnly) {
            pairs.set(k,(pairs.get(k)??0)|bit);
            continue;
        }
        let pair=pairs.get(k);
        if (!pair) pairs.set(k,pair={mask:0,fact:null});
        pair.mask|=bit;
        const a=nodes[s].group.field, b=nodes[t].group.field;
        if (q.view==='pair' && selected(a,b,q)) details.push({fact,k,bit});
        const transit=q.view==='transfer' && (a===b ? a!==q.fromField&&a!==q.toField : boundary(a,b,q));
        const comparison=q.view==='peers'?a!==b||a!==q.field:
            comparing && (a===b?a!==q.fromField&&a!==q.toField:boundary(a,b,q));
        if (bit && (q.view==='bridges'||q.view==='reach'||transit||comparison)) {
            if (!pair.fact||id<pair.fact.id) pair.fact=fact;
        }
    }
    const scope={direction:'basis-to-use',partition:'primary',sampled:false,
        givenCount:q.given.length,predicateFilter:q.filter?[...q.filter].sort(cmp):null,
        nodes:n,assertions,eligible,excluded};
    return {scope,pairs,details,summaryOnly};
}
// Exactly one endpoint belongs to the two fields under comparison.
function boundary(a,b,q) {
    return (a===q.fromField||a===q.toField)!==(b===q.fromField||b===q.toField);
}
function selected(a,b,q) {
    return (a===q.fromField&&b===q.toField)||(a===q.toField&&b===q.fromField);
}
function status(mask) {
    return mask===0?'unknown':mask===3?'conflict':'directed';
}
function coverage() { return {total:0,directed:0,conflict:0,unknown:0}; }
function record(c,kind) { c.total++;c[kind]++; }

// One distinct oriented pair increments the source and target exactly once.
// On the diagonal both roles share a contribution counter per actual node.
function cell(from,to) {
    return {from,to,count:0,sources:0,targets:0,hits:new Map(),max:0};
}
function touch(c,node,role) {
    let hit=c.hits.get(node);
    if (!hit) {
        hit={count:0,sources:false,targets:false};
        c.hits.set(node,hit);
    }
    if (!hit[role]) { hit[role]=true; c[role]++; }
    c.max=Math.max(c.max,++hit.count);
}
function aggregate({nodes,fields},{pairs,scope,summaryOnly},q) {
    const profiles={upstream:new Map(),downstream:new Map()}, inner=[];
    const transit=q.view==='transfer'||q.view==='bridges'?transferIndex(fields,q):null;
    const reach=q.view==='reach'||q.includeReach?{points:new Map(),groups:new Map()}:null;
    const all=coverage(), local=coverage(), matrix=new Map(), cells=[];
    const totals={directed:0,within:0,cross:0};
    let active=0;
    for (const [key,pair] of pairs) {
        const mask=summaryOnly?pair:pair.mask;
        const lo=nodes[Math.floor(key/nodes.length)], hi=nodes[key%nodes.length];
        const kind=status(mask), match=q.view==='pair'&&selected(lo.group.field,hi.group.field,q);
        record(all,kind);
        if (match) record(local,kind);
        if (kind!=='directed') continue;
        const u=mask===1?lo:hi, v=mask===1?hi:lo;
        if (!u.active) { u.active=true; u.group.active++; active++; }
        if (!v.active) { v.active=true; v.group.active++; active++; }
        const a=u.group, b=v.group;
        a.outgoing++; b.incoming++;
        totals.directed++;
        if (a===b) { a.internal++; totals.within++; } else totals.cross++;
        const fact=summaryOnly?null:pair.fact;
        if (reach) {
            if (q.side==='upstream') addReach(reach,v,u,fact);
            else addReach(reach,u,v,q.includeReach?null:fact);
            if (q.view==='reach') continue;
        }
        if (transit) {
            if (fact) addTransfer(transit,q,u,v,fact);
            continue;
        }
        if (a===b && (q.view==='peers'||(q.view==='pair'&&!match))) {
            if (fact) inner.push({from:u,to:v,fact});
            continue;
        }
        if (q.view==='peers') {
            const up=q.side==='upstream';
            supply(profiles[q.side],up?v:u,up?u:v,fact);
            continue;
        }
        if (q.view==='pair'&&!match) {
            if (fact) {
                if (a.field===q.fromField||a.field===q.toField) supply(profiles.downstream,u,v,fact);
                else supply(profiles.upstream,v,u,fact);
            }
            continue;
        }
        if (q.view==='field' && (a===b||(a.field!==q.field&&b.field!==q.field))) continue;
        let row=matrix.get(a);
        if (!row) matrix.set(a,row=new Map());
        let c=row.get(b);
        if (!c) {
            c=q.view==='overview'?{from:a,to:b,count:0,ends:[]}:cell(a,b);
            row.set(b,c);
            cells.push(c);
        }
        c.count++;
        if (c.ends) c.ends.push(u,v);
        else { touch(c,u,'sources'); touch(c,v,'targets'); }
    }
    scope.active=active;
    scope.isolated=nodes.length-active;
    all.ratio=ratio(all.directed,all.total);
    local.ratio=ratio(local.directed,local.total);
    const lookup=(a,b)=>matrix.get(a)?.get(b);
    return {totals,coverage:all,pairCoverage:local,lookup,cells,profiles,inner,transit,reach,
        fields:[...fields.values()].sort((a,b)=>cmp(a.field,b.field))};
}

function summary(c,{lookup,totals}) {
    // Overview needs all counts for reverseCount but only the rendered
    // cells need per-node maps. Keep endpoint references until paging.
    if (c.ends) {
        const {from,to,count,ends}=c;
        c=cell(from,to);
        c.count=count;
        for (let i=0;i<ends.length;i+=2) {
            touch(c,ends[i],'sources');
            touch(c,ends[i+1],'targets');
        }
    }
    const {from,to,count,sources,targets,max}=c;
    const leaders=[];
    for (const [node,hit] of c.hits) if (hit.count===max) leaders.push(node.id);
    leaders.sort(cmp);
    return {fromField:from.field,toField:to.field,count,reverseCount:lookup(to,from)?.count??0,
        sources,targets,outShare:ratio(count,from.outgoing),inShare:ratio(count,to.incoming),
        expected:ratio(from.outgoing*to.incoming,totals.directed),maxContribution:max,remaining:count-max,
        topNodes:leaders.slice(0,limits.topNodes),topCount:leaders.length,topTruncated:leaders.length>limits.topNodes};
}

function evidence({fact,k,bit},{pairs},{nodes},lookup) {
    const {id,subject,predicate,object,weight=1,confidence=1}=fact;
    const kind=status(pairs.get(k).mask), contributes=kind==='directed'&&bit!==0;
    const lo=nodes[Math.floor(k/nodes.length)], hi=nodes[k%nodes.length];
    const from=bit===1?lo:bit===2?hi:null, to=bit===1?hi:bit===2?lo:null;
    const c=contributes?lookup(from.group,to.group):null;
    return {id,subject,predicate,object,weight,confidence,status:kind,contributes,
        from:from?.id??null,to:to?.id??null,fromField:from?.group.field??null,toField:to?.group.field??null,
        fromTop:contributes&&c.hits.get(from).count===c.max,
        toTop:contributes&&c.hits.get(to).count===c.max};
}

// Each distinct external node pair accounts for one contact. The partner
// is the third-party supplier (upstream) or user (downstream).
function supply(profiles,local,partner,fact) {
    let profile=profiles.get(local.group);
    if (!profile) {
        profile={total:0,fields:new Map(),nodes:new Map()};
        profiles.set(local.group,profile);
    }
    let group=profile.fields.get(partner.group);
    if (!group) {
        group={count:0,nodes:0,example:partner};
        profile.fields.set(partner.group,group);
    }
    let point=profile.nodes.get(partner);
    if (!point) {
        point={count:0,fact};
        group.nodes++;
        profile.nodes.set(partner,point);
        if (partner.id<group.example.id) group.example=partner;
    }
    profile.total++;
    group.count++;
    point.count++;
    if (fact.id<point.fact.id) point.fact=fact;
}

// Subtract the entire bucket for the opposite field in O(1). The profile
// already excludes internal traffic. No per-candidate copies or rescans.
function available(profile,group,opposite) {
    const skip=profile?.fields.get(opposite);
    return {field:group.field,total:(profile?.total??0)-(skip?.count??0),
        fields:(profile?.fields.size??0)-(skip?1:0),nodes:(profile?.nodes.size??0)-(skip?.nodes??0)};
}

function support(profile,partner,side) {
    const {count,fact:{id,subject,predicate,object}}=profile.nodes.get(partner);
    const local=subject===partner.id?object:subject;
    return {id,subject,predicate,object,count,
        from:side==='upstream'?partner.id:local,to:side==='upstream'?local:partner.id};
}

// Scan only B's sparse entries. Across a whole list these scans cost at
// most the number of observed external pairs at each resolution.
function compareRoles(profiles,a,b,side) {
    const x=profiles.get(a), y=profiles.get(b);
    const left=available(x,a,b), right=available(y,b,a);
    const item={peer:b.field,left,right,F:null,N:null,commonFields:0,commonNodes:0,
        maxFieldContribution:null,fieldRemaining:null,maxFieldTies:0,topField:null,
        maxContribution:null,remaining:null,maxTies:0,example:null,status:'undefined',reason:null};
    if (!left.total||!right.total) {
        item.reason=left.total?'noRight':right.total?'noLeft':'neither';
        return {item};
    }
    // Exact integers through accumulation and subtraction. With E<=60000
    // no sum exceeds E^2. Divide only once per reported value.
    const denominator=left.total*right.total;
    const mass=(l,r)=>Math.min(l.count*right.total,r.count*left.total);
    let F=0,N=0,max=0,bestPoint,bestField,bestFieldMass=0;
    for (const [group,r] of y.fields) {
        if (group===a) continue;
        const l=x.fields.get(group);
        if (!l) continue;
        const m=mass(l,r);
        F+=m;
        item.commonFields++;
        if (m>bestFieldMass) {
            bestField=group;bestFieldMass=m;item.maxFieldTies=1;
        } else if (m===bestFieldMass) {
            item.maxFieldTies++;
            if (group.field<bestField.field) bestField=group;
        }
    }
    for (const [point,r] of y.nodes) {
        if (point.group===a) continue;
        const l=x.nodes.get(point);
        if (!l) continue;
        const m=mass(l,r);
        N+=m;
        item.commonNodes++;
        if (m>max) { max=m;bestPoint=point;item.maxTies=1; }
        else if (m===max) {
            item.maxTies++;
            if (point.id<bestPoint.id) bestPoint=point;
        }
    }
    item.F=F/denominator;
    item.N=N/denominator;
    item.maxFieldContribution=bestFieldMass/denominator;
    item.fieldRemaining=(F-bestFieldMass)/denominator;
    item.maxContribution=max/denominator;
    item.remaining=(N-max)/denominator;
    item.status=N?'sharedNode':F?'fieldOnly':'disjoint';
    if (bestField) {
        const leftCount=x.fields.get(bestField).count, rightCount=y.fields.get(bestField).count;
        item.topField={field:bestField.field,leftCount,rightCount,
            leftShare:leftCount/left.total,rightShare:rightCount/right.total};
        item.example={field:(bestPoint?.group??bestField).field,
            left:support(x,bestPoint??x.fields.get(bestField).example,side),
            right:support(y,bestPoint??y.fields.get(bestField).example,side)};
    }
    return {item,F,N,denominator,b};
}

// Exact layers, not a diffusion score. Each hop scans eligible internal
// edges once. Keep one predecessor per node at this depth, then compare
// winners across depths. Seeds also count, so either arm may be empty.
function twoSteps(edges,seeds,backward,compare) {
    let layer=new Map();
    for (const start of seeds) layer.set(start,{start,steps:0});
    const best=new Map(layer);
    for (let steps=1;steps<=2&&layer.size;steps++) {
        const nextLayer=new Map();
        for (const edge of edges) {
            const prev=layer.get(backward?edge.to:edge.from);
            if (!prev) continue;
            const end=backward?edge.from:edge.to;
            const route={start:prev.start,steps,edge,next:prev};
            const old=nextLayer.get(end);
            if (!old||compare(route,old)<0) nextLayer.set(end,route);
        }
        for (const [end,route] of nextLayer) {
            const old=best.get(end);
            if (!old||compare(route,old)<0) best.set(end,route);
        }
        layer=nextLayer;
    }
    return best;
}

function shortEvidence(rows,profiles,focus,side,inner) {
    if (!inner.length) return;
    const candidates=rows.filter(r=>r.item.status==='fieldOnly');
    if (!candidates.length) return;
    const x=profiles.get(focus), common=new Set();
    for (const {b} of candidates) for (const group of profiles.get(b).fields.keys())
        if (x.fields.has(group)) common.add(group);
    const edges=inner.filter(e=>common.has(e.from.group));
    if (!edges.length) return;
    const up=side==='upstream';
    // Every internal hop stays inside one third field. The left seed x
    // and the peer's boundary point y must differ because N is zero.
    const seeds=[];
    for (const node of x.nodes.keys()) if (common.has(node.group)) seeds.push(node);
    const tie=(p,q)=>cmp(p.start.id,q.start.id)||cmp(p.edge?.fact.id,q.edge?.fact.id);
    const left=twoSteps(edges,seeds,up,(p,q)=>p.steps-q.steps||tie(p,q));
    // z is the second pass's seed. At a fixed depth only the shortest
    // left arm to this node can help any further extension of the right.
    const prefer=(p,q)=>{
        const l=left.get(p.start).steps,r=left.get(q.start).steps;
        return (l+p.steps)-(r+q.steps)||Math.max(l,p.steps)-Math.max(r,q.steps)||l-r||tie(p,q);
    };
    const right=twoSteps(edges,left.keys(),!up,prefer);
    const path=(route,reverse)=>{
        const result=[];
        for (let r=route;r.steps;r=r.next) result.push(transferEdge(r.edge));
        return reverse?result.reverse():result;
    };
    for (const {b,item} of candidates) {
        const y=profiles.get(b);
        let best,endpoint;
        for (const node of y.nodes.keys()) {
            const route=right.get(node);
            if (!route) continue;
            if (!best||(prefer(route,best)||cmp(node.id,endpoint.id))<0) {
                best=route;endpoint=node;
            }
        }
        if (!best) continue;
        const z=best.start, first=left.get(z);
        item.status='shortPath';
        item.example={field:z.group.field,commonNode:z.id,
            left:support(x,first.start,side),right:support(y,endpoint,side),
            leftInternal:path(first,!up),rightInternal:path(best,up)};
    }
}

// The secondary order affects display only. Assign ranks before paging.
function rank(rows,compare,display,rankKey='rank',sizeKey='tierSize') {
    rows.sort((x,y)=>compare(x,y)||display(x,y));
    for (let i=0;i<rows.length;) {
        let j=i+1;
        while (j<rows.length&&!compare(rows[i],rows[j])) j++;
        for (let k=i;k<j;k++) {
            rows[k].item[rankKey]=i+1;
            rows[k].item[sizeKey]=j-i;
        }
        i=j;
    }
}
// Removing one endpoint removes ALL of its incident pairs in the
// requested scope, including those in the opposite direction. Count the
// same endpoint once across partner cells. The unchanged graph is allowed.
function balance(cells,focus,direction) {
    const contributions=new Map();
    let net=0;
    for (const c of cells) {
        const sign=c.from===focus?1:-1;
        net+=sign*c.count;
        for (const [node,hit] of c.hits)
            contributions.set(node,(contributions.get(node)??0)+sign*hit.count);
    }
    let lower=net,upper=net,lowerNode=null,upperNode=null,lowerTies=0,upperTies=0;
    for (const [{id},amount] of contributions) {
        const after=net-amount;
        if (after<lower) {
            lower=after;lowerNode=id;lowerTies=1;
        } else if (after===lower&&after<net) {
            lowerTies++;
            if (id<lowerNode) lowerNode=id;
        }
        if (after>upper) {
            upper=after;upperNode=id;upperTies=1;
        } else if (after===upper&&after>net) {
            upperTies++;
            if (id<upperNode) upperNode=id;
        }
    }
    const status=!cells.length?'empty':net===0?'balanced':
        lower>0||upper<0?'stable':lower===0||upper===0?'canTie':'canReverse';
    return {direction,net,lower,upper,lowerNode,lowerTies,upperNode,upperTies,status};
}

function fieldPage(meta,data,focus,q) {
    const rows=[];
    let upstreamFields=0,downstreamFields=0,mutualFields=0;
    for (const c of data.cells) {
        const up=c.to===focus, side=up?'upstream':'downstream';
        if (up) {
            upstreamFields++;
            if (data.lookup(focus,c.from)) mutualFields++;
        } else downstreamFields++;
        if (q.side&&q.side!==side) continue;
        rows.push({c,item:{side,partner:(up?c.from:c.to).field}});
    }
    rank(rows,(x,y)=>y.c.count-x.c.count,
        (x,y)=>cmp(x.item.partner,y.item.partner)||cmp(x.item.side,y.item.side));
    return page({...meta,field:q.field,side:q.side??'both',internal:focus.internal,
        upstreamFields,downstreamFields,mutualFields,
        balance:balance(data.cells,focus,'outgoing-minus-incoming'),
        upstream:focus.incoming-focus.internal,downstream:focus.outgoing-focus.internal,
        order:'count-desc'},rows,({c,item})=>({...item,...summary(c,data)}),q);
}
function peerPage(meta,{profiles:both,inner},focus,q) {
    const profiles=both[q.side];
    const rows=[],missing=[];
    for (const other of meta.fields) if (other!==focus) {
        const row=compareRoles(profiles,focus,other,q.side);
        if (row.denominator) rows.push(row);
        else {
            Object.assign(row.item,{rank:null,tierSize:null,fieldRank:null,fieldTierSize:null});
            missing.push(row);
        }
    }
    // Products of two denominators may exceed Number's exact integer range.
    const by=k=>(x,y)=>cmp(BigInt(y[k])*BigInt(x.denominator),BigInt(x[k])*BigInt(y.denominator));
    const display=(x,y)=>cmp(x.item.peer,y.item.peer);
    rank(rows,by('F'),display,'fieldRank','fieldTierSize');
    shortEvidence(rows,profiles,focus,q.side,inner);
    // Only the presentation order inside the N=0 tier changes. fieldRank
    // already compares exact fractions. Neither rank treats a path as mass.
    rank(rows,by('N'),(x,y)=>{
        if (x.N) return display(x,y);
        return Number(y.item.status==='shortPath')-Number(x.item.status==='shortPath')||
            x.item.fieldRank-y.item.fieldRank||display(x,y);
    });
    return page({...meta,field:q.field,side:q.side,order:'N-desc-zero-shortPath-first-F-desc-undefined-last',
        comparable:rows.length},rows.concat(missing),row=>row.item,q);
}

// A transfer has exactly two boundary edges and zero or more edges
// INTERNAL to a single third field. Never add inter-field shortcuts.
const pathLimit=12;
function transferIndex(fields,q) {
    if (q.view==='bridges') return {cross:[],forward:new Map(),backward:new Map()};
    const groups=new Map();
    for (const field of fields.keys()) if (field!==q.fromField&&field!==q.toField)
        groups.set(field,{viaField:field,entries:new Map(),exits:new Map()});
    return {groups,forward:new Map(),backward:new Map()};
}
function port(ports,role,node,edge) {
    let p=ports.get(node);
    if (!p) {
        p={role,node,count:0,edge};
        ports.set(node,p);
    }
    p.count++;
    if (edge.fact.id<p.edge.fact.id) p.edge=edge;
}
function addTransfer(index,q,from,to,fact) {
    const a=from.group.field,b=to.group.field;
    const edge={from,to,fact};
    if (a===b) {
        if (!index.forward.has(from)) index.forward.set(from,[]);
        if (!index.backward.has(to)) index.backward.set(to,[]);
        index.forward.get(from).push(edge);
        index.backward.get(to).push(edge);
    } else if (index.cross) index.cross.push(edge);
    else if (a===q.fromField) port(index.groups.get(b).entries,'entry',to,edge);
    else if (b===q.toField) port(index.groups.get(a).exits,'exit',from,edge);
}

// All middle fields are disjoint in these adjacency lists. One queue per
// direction suffices. Each node retains a pointer, never a copied path.
// Equal-hop choices settle before the next distance layer is processed.
function nearest(index,reverse) {
    const found=new Map(), queue=[];
    const adjacency=reverse?index.backward:index.forward;
    for (const g of index.groups.values()) {
        if (!g.entries.size||!g.exits.size) continue;
        for (const root of (reverse?g.exits:g.entries).values()) {
            const route={node:root.node,root,steps:0};
            found.set(root.node,route);
            queue.push(route);
        }
    }
    for (let i=0;i<queue.length;i++) {
        const next=queue[i];
        for (const edge of adjacency.get(next.node)??[]) {
            const node=reverse?edge.from:edge.to, old=found.get(node);
            const steps=next.steps+1;
            if (!old) {
                const route={node,root:next.root,steps,edge,next};
                found.set(node,route);
                queue.push(route);
            } else if (old.steps===steps && edge.fact.id<old.edge.fact.id) {
                old.edge=edge;
                old.next=next;
                old.root=next.root;
            }
        }
    }
    return found;
}
function transferCounts() {
    const points=()=>({total:0,direct:0,internal:0,unconnected:0,connected:0,ratio:null});
    const edges=()=>({total:0,connected:0,ratio:null});
    return {entries:points(),exits:points(),fromEdges:edges(),toEdges:edges()};
}
function countPorts(ports,routes,points,edges) {
    let best;
    for (const p of ports.values()) {
        const route=routes.get(p.node);
        const steps=route?.steps??Infinity;
        points.total++;
        edges.total+=p.count;
        if (route) {
            if (steps===0) points.direct++;
            else points.internal++;
            points.connected++;
            edges.connected+=p.count;
        } else points.unconnected++;
        if (!best||steps<best.steps||(steps===best.steps&&p.node.id<best.port.node.id))
            best={port:p,steps};
    }
    return best?.port;
}
function shares(counts) {
    for (const bucket of [counts.entries,counts.exits,counts.fromEdges,counts.toEdges])
        bucket.ratio=ratio(bucket.connected,bucket.total);
}
function transferEdge({from,to,fact:{id,subject,predicate,object}}) {
    return {id,subject,predicate,object,from:from.id,to:to.id};
}
function witness(p,toExit,fromEntry) {
    if (!p) return null;
    const entry=p.role==='entry', route=(entry?toExit:fromEntry).get(p.node);
    const first=entry?p.edge:route?.root.edge, last=entry?route?.root.edge:p.edge;
    return {role:p.role,node:p.node.id,count:p.count,
        status:!route?'unconnected':route.steps===0?'direct':'internal',
        ...routeEvidence(first,last,route,entry)};
}
function routeEvidence(first,last,route,entry) {
    const steps=route?.steps??null, internal=[];
    if (route && steps<=pathLimit) {
        for (let r=route;r.steps;r=r.next) internal.push(transferEdge(r.edge));
        if (!entry) internal.reverse();
    }
    return {steps,
        first:first?transferEdge(first):null,internal,last:last?transferEdge(last):null,
        omitted:steps>pathLimit?steps:0};
}
function transferPage(meta,index,q) {
    const {fromField,toField,viaField}=q;
    const toExit=nearest(index,true), fromEntry=nearest(index,false);
    const show=p=>witness(p,toExit,fromEntry);
    const transfer={...transferCounts(),bothFields:0,connectedFields:0,
        both:transferCounts(),onlyFromFields:0,onlyToFields:0};
    const rows=[];
    let selected=null;
    for (const g of index.groups.values()) {
        const counts=transferCounts();
        const entry=countPorts(g.entries,toExit,counts.entries,counts.fromEdges);
        const exit=countPorts(g.exits,fromEntry,counts.exits,counts.toEdges);
        const both=Boolean(entry&&exit), connected=counts.entries.connected>0;
        // Count both scopes before filtering by selected field or page.
        for (const [key,bucket] of Object.entries(counts)) {
            for (const k of Object.keys(bucket)) if (k!=='ratio') {
                transfer[key][k]+=bucket[k];
                if (both) transfer.both[key][k]+=bucket[k];
            }
        }
        shares(counts);
        if (both) transfer.bothFields++;
        else if (entry) transfer.onlyFromFields++;
        else if (exit) transfer.onlyToFields++;
        if (connected) transfer.connectedFields++;
        if (viaField===undefined?!both:viaField!==g.viaField) continue;
        const summary={viaField:g.viaField,both,connected,...counts,
            example:show(entry??exit),otherExample:both&&!connected?show(exit):null};
        if (viaField===undefined) rows.push(summary);
        else {
            selected=summary;
            for (const ports of [g.entries,g.exits])
                rows.push(...[...ports.values()].sort((a,b)=>cmp(a.node.id,b.node.id)));
        }
    }
    shares(transfer);
    shares(transfer.both);
    if (viaField===undefined) rows.sort((a,b)=>cmp(a.viaField,b.viaField));
    return page({...meta,fromField,toField,viaField:viaField??null,transfer,selected,
        order:selected?'entry-then-exit-by-id':'viaField',pathLimit},rows,selected?show:x=>x,q);
}

// For any one boundary edge we exclude just ONE external field. A third
// label cannot win: either of two nearer distinct labels already suffices
// for every predecessor, and at least one survives that exclusion.
// Seed all zero-step contacts before propagating, so same-node links win.
function bridgeRoutes(index,incoming) {
    const found=new Map(), queue=[];
    const adjacency=incoming?index.backward:index.forward;
    function offer(node,field,edge,next) {
        const steps=next?next.steps+1:0;
        let labels=found.get(node);
        if (!labels) found.set(node,labels=[]);
        let slot=labels.find(r=>r.field===field);
        if (slot) {
            if (slot.steps<steps || slot.edge.fact.id<=edge.fact.id) return;
        } else if (labels.length===2) {
            slot=labels[1];
            if (slot.steps<steps || slot.field<=field) return;
        } else {
            slot={node,steps};
            labels.push(slot);
            queue.push(slot);
        }
        // FIFO settles the entire previous layer before this slot expands.
        // A replacement always has the same depth, with no live children.
        slot.field=field;
        slot.edge=edge;
        slot.next=next;
        slot.boundary=next?next.boundary:edge;
        if (labels.length===2 && labels[0].steps===labels[1].steps && labels[0].field>labels[1].field)
            labels.reverse();
    }
    for (const edge of index.cross) {
        if (incoming) offer(edge.from,edge.to.group.field,edge,null);
        else offer(edge.to,edge.from.group.field,edge,null);
    }
    for (let i=0;i<queue.length;i++) {
        const next=queue[i];
        for (const edge of adjacency.get(next.node)??[])
            offer(incoming?edge.from:edge.to,next.field,edge,next);
    }
    return found;
}

function bridgeCounts() {
    return {total:0,direct:0,internal:0,returnOnly:0,noContinuation:0,connected:0,ratio:null};
}
function bridgeSide() {
    return {...bridgeCounts(),partnerFields:new Set(),connectedFields:new Set(),
        boundaryNodes:new Set(),connectedNodes:new Set()};
}
function bridgeEvidence({side,partner,status,edge,route}) {
    const incoming=side==='incoming';
    const first=incoming?edge:route?.boundary, last=incoming?route?.boundary:edge;
    return {side,partner,status,fromField:first?.from.group.field??null,
        viaField:(incoming?edge.to:edge.from).group.field,toField:last?.to.group.field??null,
        ...routeEvidence(first,last,route,incoming)};
}

function classifyBridges(index,side,groups,overall,field,rows) {
    const incoming=side==='incoming', routes=bridgeRoutes(index,incoming);
    for (const edge of index.cross) {
        const local=incoming?edge.to:edge.from, partner=(incoming?edge.from:edge.to).group.field;
        const group=groups.get(local.group.field), bucket=group[side];
        const labels=routes.get(local);
        const other=labels?.find(r=>r.field!==partner);
        const status=other?(other.steps?'internal':'direct'):labels?'returnOnly':'noContinuation';
        overall.total++;
        overall[status]++;
        bucket.total++;
        bucket[status]++;
        bucket.partnerFields.add(partner);
        bucket.boundaryNodes.add(local);
        if (other) {
            overall.connected++;
            bucket.connected++;
            bucket.connectedFields.add(partner);
            bucket.connectedNodes.add(local);
            // A connected bridge always has an incoming witness. Keep only
            // one for the field summary, independent of the requested page.
            const best=group.example;
            if (incoming && (!best||other.steps<best.route.steps||
                (other.steps===best.route.steps&&edge.fact.id<best.edge.fact.id)))
                group.example={side,partner,status,edge,route:other};
        }
        if (field===group.field) rows.push({side,partner,status,edge,route:other??labels?.[0]});
    }
    overall.ratio=ratio(overall.connected,overall.total);
}

function bridgePage(meta,index,q) {
    const groups=new Map(), rows=[];
    const bridges={incoming:bridgeCounts(),outgoing:bridgeCounts()};
    for (const {field} of meta.fields)
        groups.set(field,{field,incoming:bridgeSide(),outgoing:bridgeSide(),example:null});
    for (const side of ['incoming','outgoing'])
        classifyBridges(index,side,groups,bridges[side],q.field,rows);
    const describe=group=>{
        const describeSide=s=>({...s,partnerFields:s.partnerFields.size,
            boundaryNodes:s.boundaryNodes.size,connectedNodes:s.connectedNodes.size,
            connectedFields:s.connectedFields.size,ratio:ratio(s.connected,s.total)});
        return {field:group.field,incoming:describeSide(group.incoming),outgoing:describeSide(group.outgoing),
            example:group.example?bridgeEvidence(group.example):null};
    };
    const selected=q.field===undefined?null:describe(groups.get(q.field));
    if (selected) rows.sort((a,b)=>cmp(a.side,b.side)||cmp(a.edge.fact.id,b.edge.fact.id));
    else rows.push(...groups.values());
    return page({...meta,field:q.field??null,bridges,selected,pathLimit,
        order:selected?'incoming-then-outgoing-by-id':'field',
        note:'noContinuation 仅表示在当前可见条件和所查方向上未找到跨域接续。'},
        rows,selected?bridgeEvidence:describe,q);
}

// Search in the requested direction. The field graph is only a lower
// bound: its edges never authorize a transition between different points.
function addReach(index,from,to,fact) {
    let edges=index.points.get(from);
    if (!edges) index.points.set(from,edges=[]);
    edges.push({to,fact});
    if (from.group===to.group) return;
    let partners=index.groups.get(from.group);
    if (!partners) index.groups.set(from.group,partners=new Set());
    partners.add(to.group);
}

function fieldDistances(groups,focus) {
    const distance=new Map([[focus,0]]), queue=[focus];
    for (const u of queue) for (const v of groups.get(u)??[]) {
        if (distance.has(v)) continue;
        distance.set(v,distance.get(u)+1);
        queue.push(v);
    }
    return distance;
}

// A zero-cost edge extends the active bucket; a crossing goes to the
// next one. A later zero-cost improvement leaves one stale entry there.
// Strict improvements only, so cycles never requeue a settled node.
function crossingDistances(points,roots) {
    const distance=new Map();
    for (const node of roots) distance.set(node,0);
    let layer=roots.slice();
    for (let d=0;layer.length;d++) {
        const next=[];
        for (const u of layer) {
            if (distance.get(u)!==d) continue;
            for (const {to:v} of points.get(u)??[]) {
                const same=u.group===v.group, cost=same?d:d+1;
                if ((distance.get(v)??Infinity)<=cost) continue;
                distance.set(v,cost);
                (same?layer:next).push(v);
            }
        }
        layer=next;
    }
    return distance;
}

// The search connects a virtual source to all roots and every target to
// a virtual sink. Number the real points of one witness 0..length-1.
// A bypass of i must leave this route before i and rejoin after i.
// Stop each branch on re-entry. The earliest departure visiting an
// off-route point covers every later detour through it, even in cycles.
function mandatoryPoints(points,roots,parent,end) {
    const route=[];
    for (let n=end;n;n=parent.get(n)?.previous) route.push(n);
    route.reverse();
    const index=new Map();
    route.forEach((n,i)=>index.set(n,i));
    const required=new Set(), seen=new Set(), queue=[];
    let farthest=-1;
    function visit(n) {
        const j=index.get(n);
        if (j!==undefined) farthest=Math.max(farthest,j);
        else if (n.group===end.group) farthest=route.length; // virtual sink
        else if (!seen.has(n)) {
            seen.add(n);
            queue.push(n);
        }
    }
    function expand(n) {
        for (const {to} of points.get(n)??[]) visit(to);
    }
    for (const root of roots) visit(root); // virtual source, before index 0
    for (let i=0;i<route.length;i++) {
        while (queue.length) expand(queue.pop());
        if (farthest===route.length) break;
        // Only departures strictly before i count. Landing at i still uses it.
        if (farthest<=i) required.add(route[i]);
        if (i+1<route.length) expand(route[i]);
    }
    return required;
}

// Every prefix of a minimum-crossing path must itself minimize crossings.
// Ordinary BFS over just these tight edges minimizes steps as a second
// criterion. Predecessors decrease steps strictly, even on internal cycles.
function reachRows(fields,{points,groups},nodes,focus,partner) {
    const roots=nodes.filter(n=>n.group===focus);
    const compressed=fieldDistances(groups,focus);
    const distance=crossingDistances(points,roots);
    const steps=new Map(), parent=partner===undefined?null:new Map();
    for (const node of roots) steps.set(node,0);
    const queue=roots.slice();
    for (const u of queue) {
        const cost=distance.get(u), length=steps.get(u)+1;
        for (const {to:v,fact} of points.get(u)??[]) {
            if (distance.get(v)!==cost+Number(u.group!==v.group)) continue;
            const seen=steps.get(v);
            if (seen===undefined) {
                steps.set(v,length);
                queue.push(v);
            } else if (seen!==length) continue;
            // A witness is needed only for a specific partner. Resolve
            // equally short incoming edges independently of queue order.
            if (parent&&(seen===undefined||fact.id<parent.get(v).fact.id))
                parent.set(v,{previous:u,fact});
        }
    }
    const reach={equal:0,longer:0,compressedOnly:0,unreachable:0};
    const targets=new Map(), ranked=[], missing=[];
    for (const group of fields) {
        if (group===focus) continue;
        const item={partner:group.field,fieldHops:compressed.get(group)??null,
            crossings:null,steps:null,reachableNodes:0,totalNodes:group.nodes,
            status:null,rank:null,tierSize:null};
        targets.set(group,{item,end:null});
    }
    const order=(a,b)=>a.item.crossings-b.item.crossings||a.item.steps-b.item.steps;
    const byName=(a,b)=>cmp(a.item.partner,b.item.partner);
    for (const [node,length] of steps) {
        if (node.group===focus) continue;
        const row=targets.get(node.group), {item,end}=row;
        item.reachableNodes++;
        const cost=distance.get(node);
        if (!end||cost<item.crossings||(cost===item.crossings&&
            (length<item.steps||(length===item.steps&&node.id<end.id)))) {
            row.end=node;
            item.crossings=cost;
            item.steps=length;
        }
    }
    let selected=null;
    for (const row of targets.values()) {
        const {item}=row;
        if (row.end) {
            item.status=item.crossings===item.fieldHops?'equal':'longer';
            ranked.push(row);
        } else {
            item.status=item.fieldHops===null?'unreachable':'compressedOnly';
            missing.push(row);
        }
        reach[item.status]++;
        if (item.partner===partner) selected=row;
    }
    rank(ranked,order,byName);
    return {targets,reach,ranked,missing,byName,selected,parent,steps,roots};
}

function reachPage(meta,index,nodes,focus,q) {
    const {field,side,partner}=q;
    const {reach,ranked,missing,byName,selected,parent,steps,roots}=reachRows(meta.fields,index,nodes,focus,partner);
    const header={...meta,field,side,reach,selected:selected?.item??null,
        note:'仅限当前可见范围。领域压缩步数为下界，实际距离取对端任一点的最优值，不能代表全域。'};
    if (!selected) {
        missing.sort((a,b)=>cmp(a.item.fieldHops??Infinity,b.item.fieldHops??Infinity)||byName(a,b));
        return page({...header,order:'crossings-then-steps-unreached-last'},ranked.concat(missing),r=>r.item,q);
    }

    // Follow one chain of references. Convert only this page's edges to
    // statement records. Upstream search walks against the stored arrows.
    const path=[], up=side==='upstream';
    for (let n=selected.end;n&&n.group!==focus;) {
        const {previous,fact}=parent.get(n);
        path.push({from:up?n:previous,to:up?previous:n,fact,
            step:up?path.length+1:steps.get(n)});
        n=previous;
    }
    if (!up) path.reverse();
    // Only a requested, reachable pair needs the extra traversal. Count
    // by the actual direction of supply even when the search ran upstream.
    const required=selected.end?mandatoryPoints(index.points,roots,parent,selected.end):null;
    let mandatory=null;
    if (required) {
        mandatory={total:required.size,source:0,target:0,intermediate:0};
        for (const n of required) {
            if (n.group===path[0].from.group) mandatory.source++;
            else if (n.group===path.at(-1).to.group) mandatory.target++;
            else mandatory.intermediate++;
        }
    }
    return page({...header,order:'basis-to-use',mandatory},path,e=>({
        step:e.step,...transferEdge(e),fromField:e.from.group.field,toField:e.to.group.field,
        fromMandatory:required.has(e.from),toMandatory:required.has(e.to)
    }),q);
}

function refused(view,reason) {
    return {view,limited:true,reason,items:[],truncated:false,nextOffset:null,limits};
}
// Cut a page only between complete records. A full field summary and all
// denominators are mandatory. Reserve space for changed pagination markers.
function page(meta,rows,render,q) {
    const {view,offset,limit}=q, total=rows.length;
    const result={...meta,view,offset,limit,total,items:[],limits,limited:false,reason:null,
        truncated:false,nextOffset:null,byteLimited:false};
    let size=bytes(result)+32;
    if (size>limits.responseBytes) return refused(view,'responseLimit');
    for (let i=offset;i<Math.min(offset+limit,total);i++) {
        const item=render(rows[i]);
        size+=bytes(item)+1;
        if (size>limits.responseBytes) {
            if (!result.items.length) return refused(view,'responseLimit');
            result.byteLimited=true;
            break;
        }
        result.items.push(item);
    }
    const end=offset+result.items.length;
    if (end<total) {result.nextOffset=end;result.truncated=true;}
    return result;
}

/** Synchronous, uncached. The caller owns visibility and version checks.
 * overview pages nonempty cells. pair pages eligible original assertions
 * from both fields; conflict and unknown votes never add directed counts.
 */
export function knowledgeFlow(snapshot,args={},core) {
    const q=query(args);
    if (!Array.isArray(snapshot?.nodes)||!Array.isArray(snapshot.assertions)) throw Error('Invalid snapshot');
    if (snapshot.nodes.length>limits.nodes||snapshot.assertions.length>limits.assertions)
        return refused(q.view,'inputLimit');
    const layout=partition(snapshot.nodes);
    if (!layout) return refused(q.view,'fieldLimit');
    if ((q.view==='pair'||q.view==='transfer') && (!layout.fields.has(q.fromField)||
        !layout.fields.has(q.toField)||(q.viaField!==undefined&&!layout.fields.has(q.viaField))))
        throw Error('Unknown primary field in current snapshot');
    if ((q.field!==undefined&&!layout.fields.has(q.field))||
        (q.partner!==undefined&&!layout.fields.has(q.partner))) throw Error('Unknown primary field in current snapshot');
    const projection=project(snapshot.assertions,layout,q,core);
    if (!projection) return refused(q.view,'conditionLimit');
    const data=aggregate(layout,projection,q);
    const {fields,coverage,totals,cells,lookup,pairCoverage}=data;
    const meta={scope:projection.scope,fields,coverage,totals};
    if (q.view==='overview') {
        cells.sort((a,b)=>cmp(a.from.field,b.from.field)||cmp(a.to.field,b.to.field));
        return page(meta,cells,c=>summary(c,data),q);
    }
    if (q.view==='reach') return reachPage(meta,data.reach,layout.nodes,layout.fields.get(q.field),q);
    if (q.view==='bridges') return bridgePage(meta,data.transit,q);
    if (q.view==='transfer') return transferPage(meta,data.transit,q);
    if (q.view==='field') return fieldPage(meta,data,layout.fields.get(q.field),q);
    if (q.view==='peers') return peerPage(meta,data,layout.fields.get(q.field),q);
    const a=layout.fields.get(q.fromField), b=layout.fields.get(q.toField);
    const describe=(s,t)=>summary(lookup(s,t)??cell(s,t),data);
    const forward=describe(a,b), reverse=a===b?null:describe(b,a);
    projection.details.sort((a,b)=>cmp(a.fact.id,b.fact.id));
    function compare(side) {
        const profiles=data.profiles[side];
        const row=compareRoles(profiles,a,b,side);
        shortEvidence([row],profiles,a,side,data.inner);
        return row.item;
    }
    const comparison=a===b?null:{upstream:compare('upstream'),downstream:compare('downstream')};
    const header={...meta,forward,reverse,pairCoverage,comparison,
        balance:a===b?null:balance(cells,a,'forward-minus-reverse')};
    if (q.includeReach) {
        // Both rows are downstream, ranked against the full list from their
        // own source. Share one index, without paths or predecessor tables.
        const route=(s,t)=>reachRows(fields,data.reach,layout.nodes,s).targets.get(t).item;
        header.routes={forward:route(a,b),reverse:route(b,a)};
    }
    return page(header,projection.details,
        row=>evidence(row,projection,layout,lookup),q);
}
