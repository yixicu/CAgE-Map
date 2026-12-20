// Match co-occurring structural roles in a visible directed graph.
// Only visible regions and verified directed paths support these analogies.
const MAX_WORK = 4_000_000;
const cmp = (a,b)=>a<b?-1:a>b?1:0;
const key = JSON.stringify;
const sorted = xs=>[...xs].sort(cmp);
const unique = xs=>sorted(new Set(xs));
const byId = (a,b)=>cmp(a.id,b.id);
const step = (edge,left)=>left ? edge.x : edge.y;
const arcs = (node,left)=>left ? node.before : node.after;
function id(x) {
    if (typeof x!=='string' || !x) throw new TypeError('Bad ID');
    return x;
}

function index(nodes,edges,spend,abort) {
    const vertices=new Map(), areas=new Set(), seen=new Map(), direct=new Map();
    for (const row of nodes) {
        spend();
        if (vertices.has(id(row.id))) throw new TypeError('Duplicate node');
        areas.add(id(row.region));
        if (areas.size>128) abort('regions');
        vertices.set(row.id,{id:row.id,r:row.region,before:[],after:[],out:new Map()});
    }
    for (const e of edges) {
        spend();
        const x=vertices.get(e.from), y=vertices.get(e.to), old=seen.get(id(e.id));
        if (!x || !y) throw new TypeError('Unknown endpoint');
        if (old && (old.x!==x || old.y!==y)) throw new TypeError('Conflicting edge ID');
        seen.set(e.id,{x,y});
        if (x===y) continue;
        const other=x.out.get(y);
        if (!other || e.id<other.id) x.out.set(y,{x,y,id:e.id});
    }
    const ordered=[...vertices.values()].sort(byId);
    for (const v of ordered) for (const e of [...v.out.values()].sort(byId)) {
        spend();
        v.after.push(e);
        e.y.before.push(e);
        if (v.r!==e.y.r) {
            const k=key([v.r,e.y.r]);
            if (!direct.has(k)) direct.set(k,e.id);
        }
    }
    return {ordered,direct};
}

function components(vertices,spend) {
    const seen=new Set(), parts=[];
    for (const root of vertices) {
        if (seen.has(root)) continue;
        const part=new Set([root]);
        for (const v of part) {
            seen.add(v);
            for (const left of [true,false]) for (const e of arcs(v,left)) {
                spend();
                const u=step(e,left);
                if (u.r===v.r) part.add(u);
            }
        }
        parts.push([...part].sort(byId));
    }
    return parts;
}

// Distinct crossing vertices in one exterior area would make the port
// identity ambiguous. Keep all contacts of the same actual port.
function boundary(part,spend) {
    const inputs=new Map(), outputs=new Map(), degree=new Map();
    let ambiguous=false;
    for (const v of part) {
        degree.set(v,0);
        for (const left of [true,false]) for (const e of arcs(v,left)) {
            spend();
            const u=step(e,left);
            if (v.r===u.r) {
                if (left) degree.set(v,degree.get(v)+1);
                continue;
            }
            const side=left?inputs:outputs;
            if (side.has(u.r) && side.get(u.r)!==u) ambiguous=true;
            side.set(u.r,u);
        }
    }
    const size=inputs.size*outputs.size;
    if (ambiguous || size<2 || size>4 || inputs.size>3 || outputs.size>3 ||
        [...inputs.keys()].some(r=>outputs.has(r))) return null;
    // Reject cyclic components: the two paths through a common vertex
    // must concatenate to a simple path regardless of example selection.
    const queue=part.filter(v=>!degree.get(v));
    for (const v of queue) for (const e of v.after) if (v.r===e.y.r) {
        spend();
        degree.set(e.y,degree.get(e.y)-1);
        if (!degree.get(e.y)) queue.push(e.y);
    }
    if (queue.length!==part.length) return null;
    return {inputs:[...inputs.values()].sort(byId),outputs:[...outputs.values()].sort(byId)};
}

function reach(center,left,spend) {
    const queue=new Map([[center,[]]]), ports=new Map();
    for (const [v,path] of queue) for (const e of arcs(v,left)) {
        spend();
        const u=step(e,left), dest=u.r===center.r?queue:ports;
        if (!dest.has(u)) dest.set(u,left?[e.id,...path]:[...path,e.id]);
    }
    return ports;
}

function inspect(part,spend) {
    if (part.length<3 || part.length>16) return null;
    const ports=boundary(part,spend);
    if (!ports) return null;
    const {inputs,outputs}=ports;
    let best;
    for (const center of part) {
        const lhs=reach(center,true,spend), rhs=reach(center,false,spend);
        if (!inputs.every(v=>lhs.has(v)) || !outputs.every(v=>rhs.has(v))) continue;
        const paths=[];
        for (const a of inputs) for (const b of outputs) {
            paths.push({upstream:a.r,downstream:b.r,from:a.id,to:b.id,path:[...lhs.get(a),...rhs.get(b)]});
        }
        const span=Math.max(...paths.map(p=>p.path.length-2));
        if (!best || span<best.span) best={center:center.id,paths,span};
    }
    if (!best) return null;
    return {...ports,...best,middle:part[0].r,component:part.map(v=>v.id),
        kind:best.span===0?'point':best.span===1?'edge':'chain',
        areas:new Set([part[0].r,...inputs.map(v=>v.r),...outputs.map(v=>v.r)])};
}

// Starting at a concrete port, walk back toward its premises or forward
// toward its uses. A second outer step must join the very same vertex.
// Block all eligible middle regions, including the demonstration itself.
function environments(vertices,blocked,internal,left,spend,abort) {
    const at=new Map(), byRole=new Map();
    let count=0;
    for (const port of vertices) {
        if (blocked.has(port.r)) continue;
        const roles=new Map(), queue=new Map([[port,[]]]);
        at.set(port,roles);
        function save(type,anchor,local,bridge,more=[]) {
            const token=key([type,anchor,local.length>0]);
            if (roles.has(token)) return;
            if (++count>60_000) abort('roles');
            const path=left?[bridge.id,...local]:[...local,bridge.id];
            const proof={region:port.r,port:port.id,role:token,type,anchor,path,
                extension:more.map(e=>e.id),localSteps:local.length};
            roles.set(token,proof);
            if (!byRole.has(token)) byRole.set(token,new Map());
            const pool=byRole.get(token);
            if (!pool.has(port.r)) pool.set(port.r,proof);
        }
        for (const [v,local] of queue) for (const e of arcs(v,left)) {
            spend();
            const a=step(e,left);
            if (a.r===port.r) {
                if (local.length<2 && !queue.has(a)) queue.set(a,left?[e.id,...local]:[...local,e.id]);
                continue;
            }
            if (internal.has(a.r)) continue;
            save('anchor',a.r,local,e);
            const branches=new Map();
            for (const extra of arcs(a,left)) {
                spend();
                const h=step(extra,left);
                if (h.r===a.r || h.r===port.r || internal.has(h.r)) continue;
                save('outer',h.r,local,e,[extra]);
                if (!branches.has(h.r)) branches.set(h.r,extra);
            }
            if (branches.size>=2) save('fork',null,local,e,[...branches.values()].slice(0,2));
        }
    }
    return {at,byRole};
}

const strength={anchor:3,outer:2,fork:1};

// Each position needs an actual role proof at the vertex touching the
// middle. Different positions may point to different exterior regions.
function signatures(ports,env,spend) {
    const sets=new Map();
    for (const type of Object.keys(strength)) {
        const lists=ports.map(v=>[...(env.at.get(v)?.values()??[])].filter(p=>p.type===type));
        if (lists.some(a=>!a.length)) continue;
        lists.sort((a,b)=>a.length-b.length);
        function expand(i,proofs) {
            spend();
            if (i===lists.length) {
                const tokens=sorted(proofs.map(p=>p.role)), id=key(tokens);
                if (!sets.has(id)) sets.set(id,{tokens,type,proofs});
                return;
            }
            for (const p of lists[i]) expand(i+1,[...proofs,p]);
        }
        expand(0,[]);
    }
    return [...sets.values()];
}

function matchTemplates(templates,left,right,spend,abort) {
    const bins=new Map();
    let counted=0;
    for (const t of templates) {
        const a=signatures(t.inputs,left,spend), b=signatures(t.outputs,right,spend);
        for (const l of a) for (const r of b) {
            spend();
            if (++counted>24_000) abort('signatures');
            const k=key([t.kind,l.tokens,r.tokens]);
            if (!bins.has(k)) bins.set(k,{l,r,rows:[]});
            bins.get(k).rows.push({t,l,r});
        }
    }
    return bins;
}

function independent(rows,spend) {
    let pair;
    for (let i=0;i<rows.length;i++) for (let j=0;j<i;j++) {
        spend();
        const a=rows[j], b=rows[i];
        if (![...a.t.areas].some(x=>b.t.areas.has(x))) pair??=[a,b];
    }
    return pair;
}

// The union must have the observed size and admit a one-to-one assignment.
// An ambiguous choice of different regions is never resolved with an ID.
function residual(tokens,env,occupied,spend) {
    const pool=new Set();
    for (const token of tokens) for (const region of env.byRole.get(token).keys()) {
        spend();
        if (!occupied.has(region)) pool.add(region);
    }
    if (pool.size!==tokens.length) return null;
    let solution;
    function assign(i,used) {
        spend();
        if (i===tokens.length) { solution??=used; return; }
        const choices=env.byRole.get(tokens[i]);
        for (const r of pool) if (choices.has(r) && !used.some(x=>x.region===r)) {
            assign(i+1,[...used,choices.get(r)]);
        }
    }
    assign(0,[]);
    return solution??null;
}

// Known bypasses need not be examples of the same multi-end role. Scan
// even cyclic, oversized and disconnected areas for actual directed paths.
function alternatives(ordered,spend,abort) {
    const contacts=new Map(), via=new Map();
    for (const v of ordered) for (const e of v.after) {
        spend();
        if (v.r===e.y.r) continue;
        if (!contacts.has(v.r)) contacts.set(v.r,[]);
        contacts.get(v.r).push(e);
    }
    for (const [a,edges] of contacts) {
        const queue=new Map();
        for (const e of edges) if (!queue.has(e.y)) queue.set(e.y,{id:e.id,depth:0});
        for (const [v,path] of queue) for (const e of v.after) {
            spend();
            const b=e.y.r;
            if (b===v.r) {
                if (queue.has(e.y)) continue;
                if (path.depth>=128) abort('radius');
                queue.set(e.y,{id:e.id,prev:path,depth:path.depth+1});
            } else if (b!==a) {
                const k=key([a,b]);
                if (via.has(k)) continue;
                const ids=[e.id];
                for (let t=path;t;t=t.prev) ids.push(t.id);
                via.set(k,{middle:v.r,path:ids.reverse()});
            }
        }
    }
    return via;
}

function proofEdges(proofs) {
    return proofs.flatMap(p=>[...p.path,...p.extension]);
}

function witness({t,l,r}) {
    const {middle,component,center,paths,kind}=t;
    return {middle,component,center,paths,kind,left:l.proofs,right:r.proofs,
        evidence:unique([...paths.flatMap(p=>p.path),...proofEdges(l.proofs),...proofEdges(r.proofs)])};
}

function propose(bin,examples,left,right,g,via,spend,stats) {
    const occupied=new Set(bin.rows.flatMap(x=>[...x.t.areas]));
    const a=residual(bin.l.tokens,left,occupied,spend);
    const b=residual(bin.r.tokens,right,occupied,spend);
    if (!a || !b) { stats.unmatched++; return; }
    const support={kind:examples[0].t.kind,left:bin.l.type,right:bin.r.type,
        shape:[a.length,b.length],distinctMiddles:new Set(bin.rows.map(x=>x.t.middle)).size};
    const upstream=sorted(a.map(x=>x.region)), downstream=sorted(b.map(x=>x.region));
    if (upstream.some(u=>downstream.includes(u))) { stats.overlap++; return; }
    const pairs=[];
    for (const u of upstream) for (const v of downstream) {
        const k=key([u,v]), directEdge=g.direct.get(k)??null, route=via.get(k)??null;
        const evidence=unique([...proofEdges([a.find(x=>x.region===u),b.find(x=>x.region===v)]),
            ...(directEdge?[directEdge]:[]),...(route?.path??[])]);
        pairs.push({upstream:u,downstream:v,direct:!!directEdge,directEdge,route,evidence});
    }
    if (pairs.every(p=>p.route)) { stats.alreadyServed++; return; }
    const witnesses=examples.map(witness);
    const evidence=unique([...witnesses.flatMap(w=>w.evidence),...pairs.flatMap(p=>p.evidence)]);
    // Count independent support conservatively: two certified templates.
    // Stronger role matches precede generic forks. Prefer fewer known paths.
    const score=strength[support.left]+strength[support.right]+pairs.filter(p=>!p.route).length/pairs.length;
    return {upstream,downstream,pairs,score,evidence,support,witnesses,environment:{left:a,right:b}};
}

/** Compare known regions using two disjoint examples of the same joint roles. */
export function findRoleAnalogies({nodes,edges},options={}) {
    const {limit=5,budget=MAX_WORK}=options;
    if (!Array.isArray(nodes) || !Array.isArray(edges) || !Number.isSafeInteger(limit) || limit<1 || limit>5 ||
        !Number.isSafeInteger(budget) || budget<0 || budget>MAX_WORK ||
        Object.keys(options).some(k=>k!=='budget' && k!=='limit')) throw new TypeError('Invalid options or graph');
    let visits=0;
    const tag=Symbol();
    function abort(reason) { throw {tag,reason}; }
    function spend() { if (visits===budget) abort('work'); visits++; }
    const stats={templates:0,repeated:0,unmatched:0,overlap:0,alreadyServed:0};
    const groups=new Map();
    try {
        if (nodes.length>50_000 || edges.length>200_000) abort('input');
        const g=index(nodes,edges,spend,abort);
        const templates=components(g.ordered,spend).map(part=>inspect(part,spend)).filter(Boolean);
        stats.templates=templates.length;
        if (templates.length>1024) abort('templates');
        if (templates.length>=2) {
            const blocked=new Set(templates.map(t=>t.middle));
            const internal=new Set(templates.flatMap(t=>[...t.areas]));
            const left=environments(g.ordered,blocked,internal,true,spend,abort);
            const right=environments(g.ordered,blocked,internal,false,spend,abort);
            const via=alternatives(g.ordered,spend,abort);
            function collect(item) {
                if (!item) return;
                const k=key([item.upstream,item.downstream]), old=groups.get(k);
                if (!old || item.score>old.score || (old.score===item.score && key(item)<key(old))) groups.set(k,item);
                if (groups.size>1024) abort('groups');
            }
            const bins=matchTemplates(templates,left,right,spend,abort);
            for (const bin of bins.values()) {
                const examples=independent(bin.rows,spend);
                if (!examples) continue;
                stats.repeated++;
                collect(propose(bin,examples,left,right,g,via,spend,stats));
            }
        }
        const rows=[...groups.entries()].sort(([a,x],[b,y])=>y.score-x.score || cmp(a,b));
        let n=Math.min(limit,rows.length);
        const tied=n<rows.length && rows[n-1][1].score===rows[n][1].score;
        if (tied) while (n && rows[n-1][1].score===rows[n][1].score) n--;
        const reason=!rows.length ? (stats.repeated?'noUnambiguousGroup':'noRepeatedRole') : !n?'tie':null;
        return {items:rows.slice(0,n).map(([,item])=>item),limited:false,visits,stats,reason,
            candidates:rows.length,truncated:n<rows.length,tied,
            tiedFirst:rows.length>1 && rows[0][1].score===rows[1][1].score};
    } catch (error) {
        if (error?.tag!==tag) throw error;
        return {items:[],limited:true,reason:error.reason,visits};
    }
}
