import { hierarchy, type Charge, type Contact } from "./coarsening.js";

export type Method = "strength" | "foundations" | "applications";
export interface Fact extends Contact { weight?:number; confidence?:number }
export interface Example {
    left:string; right:string; score:number; evidence:string[]; via?:string; distance?:number;
}
export interface GroupAffinity {
    example?:Example;
    near?:{group:string; score:number; count:number; example:Example}[];
}
interface Cell { q:number; id:string }
interface Pair { from:number; to:number; score:number; anchor?:number }

// Direction is a convention of the vocabulary, never inferred from prose.
const needs = new Set(["uses","uses-definition","requires","premise","defined by","reduces to","instance of","example of","使用","前提","定义依赖","化为","实例"]);
const supplies = new Set(["derives","defines","implies","导出","推出"]);
const conflict = new Set(["contradicts","矛盾","相互矛盾","与之矛盾"]);
const pairBudget = 160_000;

// Keep the predicate bound to its own evidence ID before collapsing parallel assertions.
export function contactWeight(fact:Fact) {
    const type=fact.predicate?.trim().toLowerCase() ?? "";
    if (fact.subject===fact.object || conflict.has(type)) return;
    const w=fact.weight ?? 1, c=fact.confidence ?? 1;
    if (!Number.isFinite(w) || !Number.isFinite(c) || w<=0 || c<=0 || c>1) return;
    return {type,q:c*(w/(1+w)),direction:needs.has(type)?1:supplies.has(type)?-1:0};
}

/** The affinity graph is transient. Never use its edges to count flows or prove claims. */
export function buildAffinity(names:string[],index:Map<string,number>,facts:readonly Fact[],method:Method,
                              charge:Charge,power:0|0.5|1=0.5) {
    const direct=method==="strength", n=names.length;
    if (!direct && method!=="foundations" && method!=="applications") throw new Error("Invalid organization lens");
    const rows=names.map(()=>new Map<number,Cell>());
    for (const fact of facts) {
        const value=contactWeight(fact);
        if (!value) continue;
        const {direction,q}=value;
        let a=index.get(fact.subject)!, b=index.get(fact.object)!;
        if (direct) {
            if (a>b) [a,b]=[b,a];
        } else {
            if (!direction) continue;
            if ((direction<0)!==(method==="applications")) [a,b]=[b,a];
        }
        const old=rows[a].get(b);
        if (!old || q>old.q || q===old.q && fact.id<old.id) rows[a].set(b,{q,id:fact.id});
    }

    const pairs:Pair[]=[];
    let skipped=0, candidates=0, work=0, trimmed=0;
    if (direct) {
        for (const [from,row] of rows.entries()) for (const [to,{q}] of row) pairs.push({from,to,score:q});
        candidates=pairs.length;
    } else {
        // Prefer rare witnesses. Refuse a whole frequency tier instead of truncating it by node ID.
        const postings=names.map(()=>[] as number[]);
        for (const [i,row] of rows.entries()) for (const z of row.keys()) postings[z].push(i);
        const fanout=Math.max(64,Math.ceil(2*Math.sqrt(n)));
        const buckets=Array.from({length:fanout+1},()=>[] as number[]);
        for (const [z,list] of postings.entries()) {
            if (list.length>fanout) skipped++;
            else if (list.length>=2) buckets[list.length].push(z);
        }
        const eligible=new Set<number>();
        let remaining=Math.min(2_000_000,Math.max(pairBudget,200*n)), emissions=0;
        for (const [size,bucket] of buckets.entries()) {
            const cost=bucket.length*size*(size-1)/2;
            remaining-=cost;
            if (remaining<0) {skipped+=bucket.length;continue;}
            charge(2*cost);
            emissions+=cost;
            for (const z of bucket) eligible.add(z);
        }
        // Remaining probability belongs to a private coordinate for each row.
        // Thus the overlap of distinct rows is exactly 1 - squared Hellinger distance.
        for (const row of rows) {
            let mass=.5;
            for (const {q} of row.values()) mass+=q;
            for (const [z,cell] of row) {
                const specificity=Math.log((n+1)/(1+postings[z].length))/Math.log((n+1)/2);
                cell.q=Math.sqrt(cell.q/mass*specificity);
            }
        }
        // Stream one row at a time. On oversized views retain the union of local shortlists.
        const cap=emissions>pairBudget ? Math.max(1,Math.floor(pairBudget/n)) : Infinity;
        const seen=new Set<number>();
        for (const [from,row] of rows.entries()) {
            const pool=new Set<number>();
            for (const z of row.keys()) if (eligible.has(z)) {
                for (const to of postings[z]) if (to>from || cap!==Infinity && to<from) pool.add(to);
            }
            const shortlist:Pair[]=[];
            for (const to of pool) {
                if (to>from) candidates++;
                const a=rows[Math.min(from,to)], b=rows[Math.max(from,to)];
                const small=a.size<=b.size ? a : b, large=small===a ? b : a;
                charge(small.size);
                work+=small.size;
                let score=0, max=0, anchor=-1;
                for (const [z,cell] of small) {
                    const share=cell.q*(large.get(z)?.q ?? 0);
                    score+=share;
                    if (share>max || share===max && z<anchor) {max=share;anchor=z;}
                }
                if (score<.05) continue;
                const pair={from:Math.min(from,to),to:Math.max(from,to),score,anchor};
                if (cap===Infinity) pairs.push(pair);
                else shortlist.push(pair);
            }
            if (shortlist.length>cap) {
                shortlist.sort((a,b)=>b.score-a.score);
                // Keep a complete first tier when feasible. Never split ties by lexical order.
                let end=cap;
                while (end && shortlist[end-1].score===shortlist[cap].score) end--;
                if (!end) {
                    while (end<shortlist.length && shortlist[end].score===shortlist[0].score) end++;
                    if (end>4*cap) end=0;
                }
                trimmed+=shortlist.length-end;
                shortlist.length=end;
            }
            for (const pair of shortlist) {
                const key=pair.from*n+pair.to;
                if (!seen.has(key)) pairs.push(pair);
                seen.add(key);
            }
        }
    }

    pairs.sort((a,b)=>b.score-a.score || a.from-b.from || a.to-b.to);
    const levels=hierarchy(n,pairs,0,charge,(_a,_b,pair)=>pair.score,undefined,power,true);
    function explain({from,to,score,anchor}:Pair):Example {
        const common=anchor===undefined ? {} : {via:names[anchor],distance:Math.sqrt(Math.max(0,1-score))};
        const evidence=anchor===undefined ? [rows[from].get(to)!.id] : [rows[from].get(anchor)!.id,rows[to].get(anchor)!.id];
        return {left:names[from],right:names[to],score,...common,evidence};
    }
    function peers(id:string,limit:number) {
        const i=index.get(id);
        const result:(Example&{id:string})[]=[];
        if (i!==undefined) for (const pair of pairs) {
            if (pair.from!==i && pair.to!==i) continue;
            result.push({...explain(pair),id:names[pair.from===i ? pair.to : pair.from]});
            if (result.length>=limit) break;
        }
        return result;
    }
    // Aggregate affinity separately from directed contact flows. Only compare
    // coexisting groups in the same partition and retain one witness per boundary.
    function describe(partition:number[],visible:(root:number)=>string|undefined) {
        const ids=new Map<number,string>(), details=new Map<number,GroupAffinity>();
        const mass=new Float64Array(n);
        for (const [i,root] of partition.entries()) {
            mass[root]+=degree[i];
            if (i===root) {
                const id=visible(root);
                if (id) {ids.set(root,id);details.set(root,{});}
            }
        }
        const cuts=new Map<number,{pair:Pair;weight:number;count:number}>();
        for (const pair of pairs) {
            const a=partition[pair.from], b=partition[pair.to];
            if (!ids.has(a)||!ids.has(b)) continue;
            if (a===b) {details.get(a)!.example??=explain(pair);continue;}
            const key=Math.min(a,b)*n+Math.max(a,b);
            const cut=cuts.get(key)??{pair,weight:0,count:0};
            cut.weight+=pair.score;
            cut.count++;
            cuts.set(key,cut);
        }
        function offer(a:number,b:number,score:number,count:number,pair:Pair) {
            const near=details.get(a)!.near??=[];
            if (near.length===3 && near[2].score>=score) return;
            near.push({group:ids.get(b)!,count,score,example:explain(pair)});
            near.sort((x,y)=>y.score-x.score);
            if (near.length>3) near.pop();
        }
        for (const {pair,weight,count} of cuts.values()) {
            const a=partition[pair.from], b=partition[pair.to];
            const score=weight/Math.sqrt(mass[a]*mass[b]);
            offer(a,b,score,count,pair);
            offer(b,a,score,count,pair);
        }
        return details;
    }
    // Increase the null penalty gently as the effective number of endpoints grows.
    // A dominant hub should not make a small local view look like a large library.
    let total=0,squared=0;
    const degree=new Float64Array(n);
    for (const {from,to,score} of pairs) {degree[from]+=score;degree[to]+=score;}
    for (const mass of degree) {total+=mass;squared+=mass*mass;}
    const resolution=squared ? Math.min(3,Math.max(1,total/(4*Math.sqrt(squared)))) : 1;
    const quality=(level:typeof levels[number])=>level.modularity!-(resolution-1)*level.expected!;
    const best=levels.reduce((a,b)=>quality(b)>quality(a)+1e-12 ? b : a,levels[0]);
    const summary={method,recommended:best?.round,resolution,modularity:best?.modularity,candidates,
        pairs:pairs.length,skippedAnchors:skipped,trimmed,limited:skipped>0||trimmed>0,comparisons:work};
    // Stream exactly the retained affinities, including cutoffs and ties. No second pair search.
    function visitPairs(visit:(a:string,b:string,score:number)=>void) {
        for (const {from,to,score} of pairs) visit(names[from],names[to],score);
    }
    return {levels,summary,peers,describe,visitPairs};
}
