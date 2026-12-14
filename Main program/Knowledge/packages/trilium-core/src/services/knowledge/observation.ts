import { rewired, workLimit, type Charge, type Edge, type Lens, type Partition } from "./coarsening.js";

type Cell = {a:number; b:number; count:number; example:Edge};
type Range = readonly [fine:number,coarse:number];
type Side = "source"|"destination";
type Selection = {id:string;round:number;bits:number;lostBits:number};
type Plan = {bits:number; tied:boolean; item?:Selection; left?:Plan; right?:Plan};
type Frontier = Map<number,Plan>;

// Exact tree cut with a fixed opposite axis. A zero-gain step can hide an
// informative grandchild, so greedy splitting is insufficient.
function combine(children:Frontier[],limit:number,charge:Charge) {
    let plans:Frontier=new Map([[0,{bits:0,tied:false}]]);
    if (children.length>limit) return new Map<number,Plan>();
    for (const child of children) {
        const next:Frontier=new Map();
        for (const [i,left] of plans) for (const [j,right] of child) {
            charge(1);
            if (i+j>limit) continue;
            const bits=left.bits+right.bits, old=next.get(i+j);
            if (!old || bits>old.bits+1e-12) next.set(i+j,{bits,tied:left.tied || right.tied,left,right});
            else if (Math.abs(bits-old.bits)<=1e-12) old.tied=true;
        }
        plans=next;
    }
    return plans;
}

/** Distributions of the two endpoints of one uniformly sampled recorded contact.
 * Neither information nor the resolution weights are truth/confidence scores. */
export function observation(names:string[], edges:Edge[], lens:Lens, offset:number,
                            level:(round:number)=>Partition, last:number, maxVisits:number) {
    const width=names.length+offset, total=edges.length;
    const label=(r:number,i:number)=>[lens,r,i].join("/");
    function raw(charge:Charge) {
        charge(total);
        return edges.map(example=>({a:example.from,b:example.to+offset,count:1,example}));
    }
    // A parent is represented by the minimum original port of its children.
    // Rebin the old cells, including diagonal ones, never a Cartesian product.
    function pool(cells:Cell[],source:Partition,target:Partition,charge:Charge) {
        charge(cells.length);
        const merged=new Map<number,Cell>();
        for (const cell of cells) {
            const a=source.groups[cell.a], b=target.groups[cell.b], key=a*width+b;
            const old=merged.get(key);
            if (old) old.count+=cell.count;
            else merged.set(key,{a,b,count:cell.count,example:cell.example});
        }
        return [...merged.values()];
    }
    function measure(cells:Cell[], mass=total) {
        const out=new Map<number,number>(), into=new Map<number,number>();
        for (const {a,b,count} of cells) {
            out.set(a,(out.get(a) ?? 0)+count);
            into.set(b,(into.get(b) ?? 0)+count);
        }
        const expected=(c:Cell)=>out.get(c.a)!*into.get(c.b)!/mass;
        const contribution=(c:Cell)=>c.count/mass*Math.log2(c.count/expected(c));
        const bits=cells.reduce((sum,c)=>sum+contribution(c),0);
        return {cells,bits,expected,contribution};
    }
    function grid(fine:Cell[],s:Partition,t:Partition,charge:Charge) {
        const ff=measure(fine), cf=measure(pool(fine,s,level(0),charge));
        const fc=measure(pool(fine,level(0),t,charge));
        const cc=measure(pool(cf.cells,level(0),t,charge));
        const gains={source:fc.bits-cc.bits,destination:cf.bits-cc.bits,
            joint:ff.bits-fc.bits-cf.bits+cc.bits};
        return {ff,cf,fc,cc,gains};
    }
    function history() {
        const work=workLimit(maxVisits);
        let cells=raw(work.charge);
        const rows:{round:number;groups:number;occupied:number;bits:number;loss:number;
            gains:ReturnType<typeof grid>["gains"]}[]=[];
        for (let r=1;r<=last;r++) {
            const {ff,cc,gains}=grid(cells,level(r),level(r),work.charge);
            rows.push({round:r,groups:level(r).count,occupied:cc.cells.length,
                bits:cc.bits,loss:ff.bits-cc.bits,gains});
            cells=cc.cells;
        }
        return {lens,total,rows,visits:work.used()};
    }

    function transition(source:Range,target:Range=source) {
        const [a,b]=source,[c,d]=target;
        if (a>b || c>d) throw new Error("Expected fine to coarse rounds");
        const work=workLimit(maxVisits);
        const fine=pool(raw(work.charge),level(a),level(c),work.charge);
        const {ff,cf,fc,cc,gains}=grid(fine,level(b),level(d),work.charge);
        function weights(x:number,y=x) {
            if (!(Number.isFinite(x) && x>=0 && x<=1 && Number.isFinite(y) && y>=0 && y<=1))
                throw new Error("Invalid scale fraction");
            if (a===b) x=0;
            if (c===d) y=0;
            return [(1-x)*(1-y),x*(1-y),(1-x)*y,x*y];
        }
        const corners=[{s:a,t:c,table:ff},{s:b,t:c,table:cf},{s:a,t:d,table:fc},{s:b,t:d,table:cc}];
        function at(x:number,y=x) {
            const amounts=weights(x,y);
            const views=corners.map((v,i)=>({...v,w:amounts[i]})).filter(v=>v.w>0);
            const render=workLimit(maxVisits);
            for (const v of views) render.charge(v.table.cells.length);
            const flows=views.flatMap(({s,t,table,w})=>table.cells.map(cell=>{
                const {from,to}=cell.example;
                return {from:label(s,cell.a),to:label(t,cell.b),sourceRound:s,destinationRound:t,
                    count:cell.count,mass:w*cell.count,expectedMass:w*table.expected(cell),
                    example:{subject:names[from],object:names[to]}};
            }));
            return {lens,total,bits:views.reduce((sum,v)=>sum+v.w*v.table.bits,0),flows,visits:render.used()};
        }
        // Conditional dependence left inside each coarse block. Its two
        // marginals are exactly the two one-sided views of that same block.
        function breakdown() {
            work.charge(ff.cells.length+cf.cells.length+fc.cells.length+cc.cells.length);
            const table=(cells:Cell[])=>new Map(cells.map(item=>[item.a*width+item.b,item.count]));
            const left=table(fc.cells),right=table(cf.cells);
            const blocks=new Map(cc.cells.map(cell=>[cell.a*width+cell.b,{
                from:label(b,cell.a),to:label(d,cell.b),count:cell.count,bits:0,
                example:{subject:names[cell.example.from],object:names[cell.example.to]}
            }]));
            const sources=level(b).groups,targets=level(d).groups;
            for (const cell of ff.cells) {
                const i=sources[cell.a],j=targets[cell.b],block=blocks.get(i*width+j)!;
                const product=left.get(cell.a*width+j)!*right.get(i*width+cell.b)!;
                block.bits+=cell.count/total*Math.log2(cell.count*block.count/product);
            }
            return [...blocks.values()].sort((p,q)=>q.bits-p.bits);
        }
        let parts:ReturnType<typeof breakdown>|undefined;
        function details() {
            return (parts ??= breakdown()).map(row=>({...row,example:{...row.example}}));
        }
        // A coarse cell may look perfectly ordered simply because loops are
        // forbidden or a hub has exhausted all its options. Keep both margins
        // and the chosen partitions fixed. This is a diagnostic, not a p-value.
        function control(example:{subject:string;object:string}) {
            const budget=workLimit(maxVisits);
            budget.charge(names.length*2+edges.length);
            const from=names.indexOf(example.subject),to=names.indexOf(example.object);
            const source=level(b).groups,target=level(d).groups;
            const block=edges.filter(e=>source[e.from]===source[from] && target[e.to+offset]===target[to+offset]);
            if (from<0 || to<0 || !block.some(e=>e.from===from && e.to===to))
                throw new Error("Expected recorded contact");
            function bits(sample:Edge[]) {
                const cells=sample.map(e=>({a:e.from,b:e.to+offset,count:1,example:e}));
                return measure(pool(cells,level(a),level(c),budget.charge),sample.length).bits;
            }
            const observed=bits(block), scores:number[]=[];
            let minimumChanged=block.length;
            for (const {changed,sample} of rewired(names.length,block,budget.charge)) {
                minimumChanged=Math.min(minimumChanged,changed);
                if (!changed) break;
                scores.push(bits(sample));
            }
            const maximum=scores.length===24 ? Math.max(...scores) : null;
            return {count:block.length,observed,contribution:observed*block.length/total,minimumChanged,
                controls:scores.length,maximum,above:maximum===null ? null : observed>maximum+1e-10,visits:budget.used()};
        }
        return {at,weights,details,control,gains,fineBits:ff.bits,coarseBits:cc.bits,get visits(){return work.used();}};
    }

    function adaptive(side:Side,fixedRound:number,limit:number,coarsest=last,pins?:ReadonlySet<string>) {
        if (!["source","destination"].includes(side) || !Number.isSafeInteger(limit) || limit<1)
            throw new Error("Invalid adaptive cut");
        const work=workLimit(maxVisits), fixed=level(fixedRound), sending=side==="source";
        level(coarsest);
        const ids=(c:Cell)=>sending ? c.a : c.b;
        let cells=raw(work.charge), plans=new Map<number,Frontier>(), full=new Map<number,number>();
        let coarseBits=0, fullBits=0;
        let retained=new Set<number>();
        for (let r=0;r<=coarsest;r++) {
            const current=level(r);
            cells=pool(cells,sending ? current : fixed,sending ? fixed : current,work.charge);
            const data=measure(cells);
            if (!r) fullBits=data.bits;
            coarseBits=data.bits;
            const values=new Map<number,number>(), children=new Map<number,Frontier[]>();
            const totals=new Map<number,number>();
            for (const cell of cells) {
                const i=ids(cell);
                values.set(i,(values.get(i) ?? 0)+data.contribution(cell));
            }
            for (const [id,frontier] of plans) {
                const parent=current.groups[id], list=children.get(parent) ?? [];
                list.push(frontier);
                children.set(parent,list);
                totals.set(parent,(totals.get(parent) ?? 0)+full.get(id)!);
            }
            if (!r) for (const [id,bits] of values) totals.set(id,bits);
            const next=new Map<number,Frontier>();
            retained=new Set([...retained].map(id=>current.groups[id]));
            for (const [id,bits] of values) {
                const parts=children.get(id);
                const frontier=parts && parts.length>1 ? combine(parts,limit,work.charge) :
                    parts?.[0] ?? new Map<number,Plan>();
                // A retained descendant forbids collapsing its parent. Unary
                // levels keep the already visible label until a real split.
                if (!retained.has(id)) frontier.set(1,{bits,tied:false,item:{id:label(r,id),round:r,bits,
                    lostBits:Math.max(0,totals.get(id)!-bits)}});
                if (pins?.has(label(r,id))) retained.add(id);
                next.set(id,frontier);
            }
            full=totals;
            plans=next;
        }
        if (plans.size>limit) throw new Error("Budget below number of active roots: "+plans.size);
        const choices=combine([...plans.values()],limit,work.charge);
        if (!choices.size) throw new Error("Budget below retained groups");
        const curve=Array.from(choices,([groups,p])=>({groups,bits:p.bits})).sort((a,b)=>a.groups-b.groups);
        const best=curve.reduce((a,b)=>b.bits>a.bits+1e-12 ? b : a);
        const winner=choices.get(best.groups)!;
        const selected=new Map<string,Selection & {members:string[]}>();
        const stack=[winner];
        while (stack.length) {
            const p=stack.pop()!;
            if (p.item) selected.set(p.item.id,{...p.item,members:[]});
            if (p.left) stack.push(p.left);
            if (p.right) stack.push(p.right);
        }
        work.charge(edges.length*2); // membership and materializing the mixed-resolution flows
        const active=new Set(edges.map(e=>sending ? e.from : e.to));
        const assignment=new Map<number,Selection>();
        for (const i of active) {
            for (let r=coarsest;r>=0;r--) {
                work.charge(1);
                const unit=selected.get(label(r,level(r).groups[sending ? i : i+offset]));
                if (!unit) continue;
                unit.members.push(names[i]);
                assignment.set(i,unit);
                break;
            }
        }
        return {side,fixedRound,coarsest,limit,fullBits,coarseBits,bits:winner.bits,tied:winner.tied,
            curve,units:[...selected.values()],assignment,visits:work.used()};
    }
    return {history,transition,adaptive};
}
