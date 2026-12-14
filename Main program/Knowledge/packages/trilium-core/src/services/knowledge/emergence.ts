import { hierarchy, randomSequence, workLimit, type Charge, type Contact, type Partition } from "./coarsening.js";
import { checkId } from "./inference.js";
import { byId } from "./navigation.js";

export interface Experiment {
    seed?:number;
    maxVisits?:number;
    reinforce?:boolean;
}
type Pair = {from:number;to:number};
type Trial = {a:number;b:number;c:number;d:number};
type Training = Pair & {id:string};
type Counts = {cells:Map<number,number>;out:Float64Array;into:Float64Array};

// Hash endpoint identities, not record IDs or ingestion order. Adding a contact
// cannot move any earlier pair into another split. Both directions stay together.
function fold(a:string,b:string,seed:number) {
    if (a>b) [a,b]=[b,a];
    let x=seed;
    for (const s of [a,b]) {
        x=Math.imul(x^s.length,16777619);
        for (let i=0;i<s.length;i++) x=Math.imul(x^s.charCodeAt(i),16777619);
    }
    x=Math.imul(x^(x>>>16),0x7feb352d);
    x=Math.imul(x^(x>>>15),0x846ca68b);
    return ((x^(x>>>16))>>>0)%5;
}

function split(links:readonly Contact[],seed:number) {
    const ids=new Set<string>(), endpoints=new Set<string>();
    for (const {id,subject,object} of links) {
        checkId(ids,id);
        if (!subject.trim() || !object.trim()) throw new Error("Invalid endpoint");
        if (subject===object) continue;
        endpoints.add(subject);
        endpoints.add(object);
    }
    const all=[...endpoints].sort(byId), width=all.length;
    const order=new Map(all.map((id,i)=>[id,i]));
    const unique=new Map<number,string>();
    for (const {id,subject,object} of links) {
        if (subject===object) continue;
        const k=order.get(subject)!*width+order.get(object)!;
        const old=unique.get(k);
        if (!old || id<old) unique.set(k,id);
    }
    const train:Training[]=[], validation:Pair[]=[], test:Pair[]=[];
    const active=new Uint8Array(width);
    for (const k of [...unique.keys()].sort((a,b)=>a-b)) {
        const from=Math.floor(k/width),to=k%width;
        const bin=fold(all[from],all[to],seed);
        if (bin<3) {
            active[from]=active[to]=1;
            train.push({from,to,id:unique.get(k)!});
        } else (bin===3 ? validation : test).push({from,to});
    }
    const names=all.filter((_,i)=>active[i]),index=new Map(names.map((id,i)=>[id,i]));
    const remap=all.map(id=>index.get(id) ?? -1);
    for (const batch of [train,validation,test]) for (const item of batch) {
        item.from=remap[item.from];
        item.to=remap[item.to];
    }
    return {train,validation,test,names,index,distinct:unique.size,endpoints:width};
}

function table(n:number,groups:number[],train:Training[],charge:Charge,previous?:Counts):Counts {
    const cells=new Map<number,number>(),out=new Float64Array(n),into=new Float64Array(n);
    function add(i:number,j:number,mass:number) {
        const a=groups[i],b=groups[j],key=a*n+b;
        cells.set(key,(cells.get(key) ?? 0)+mass);
        out[a]+=mass;
        into[b]+=mass;
    }
    if (previous) {
        charge(n+previous.cells.size);
        for (const [key,mass] of previous.cells) add(Math.floor(key/n),key%n,mass);
    } else {
        charge(n+train.length);
        for (const {from,to} of train) add(from,to,1);
    }
    return {cells,out,into};
}

// Only one randomly oriented record per unordered pair is tested. Contrasts
// with another recorded pairing in the same batch are ambiguous, not failures.
function contrasts(batch:Pair[],adj:Set<number>[],names:string[],seed:number,charge:Charge,held:boolean) {
    const n=adj.length, random=randomSequence(seed^(held ? 9237 : 1827));
    const seen=new Set<number>(), pool:Pair[]=[], trials:Trial[]=[];
    const key=(i:number,j:number)=>Math.min(i,j)*n+Math.max(i,j);
    let cold=0,ambiguous=0,repeated=0;
    charge(batch.length);
    // Leave the other batch completely sealed, even for crossed alternatives.
    const reserved=(x:number,y:number)=>fold(names[x],names[y],seed)===(held ? 3 : 4);
    for (const e of batch) {
        const {from,to}=e;
        if (from<0 || to<0) { cold++; continue; }
        if (seen.has(key(from,to))) { repeated++; continue; }
        seen.add(key(from,to));
        pool.push({...e});
    }
    // The sorted input encounters the lexicographically first orientation
    // first. Randomize the choice when both directions are present.
    if (repeated) {
        const directed=new Set(batch.filter(e=>e.from>=0 && e.to>=0).map(e=>e.from*n+e.to));
        for (const e of pool) if (directed.has(e.to*n+e.from) && random()<.5) [e.from,e.to]=[e.to,e.from];
    }
    for (let i=pool.length-1;i>0;i--) {
        const j=Math.floor(random()*(i+1));
        [pool[i],pool[j]]=[pool[j],pool[i]];
    }
    for (let i=1;i<pool.length;i+=2) {
        const {from:a,to:b}=pool[i-1],{from:c,to:d}=pool[i];
        if (a===c || a===d || b===c || b===d || adj[a].has(d) || adj[c].has(b) ||
            seen.has(key(a,d)) || seen.has(key(c,b)) || reserved(a,d) || reserved(c,b)) { ambiguous++; continue; }
        trials.push({a,b,c,d});
    }
    return {trials,stats:{contacts:batch.length,cold,repeated,ambiguous,unpaired:pool.length%2,pairs:trials.length}};
}

type Directionality = "forward"|"pooled";
function groupOdds(n:number,total:number,t:Counts,mode:Directionality,
                   omit?:{child:Counts;parent:number[]}) {
    // Only four cells per trial. Memoizing the whole grid here can cost
    // more than recomputing the low-occupancy cells of fine partitions.
    return (a:number,b:number)=>{
        const i=omit ? omit.parent[a] : a,j=omit ? omit.parent[b] : b;
        let count=t.cells.get(i*n+j) ?? 0;
        let expected=t.out[i]*t.into[j]/total;
        if (mode==="pooled") {
            count+=t.cells.get(j*n+i) ?? 0;
            expected+=t.out[j]*t.into[i]/total;
        }
        if (omit) {
            const child=omit.child;
            count-=child.cells.get(a*n+b) ?? 0;
            expected-=child.out[a]*child.into[b]/total;
            if (mode==="pooled") {
                count-=child.cells.get(b*n+a) ?? 0;
                expected-=child.out[b]*child.into[a]/total;
            }
        }
        return Math.log((1+count+expected)/(1+2*expected));
    };
}

const delta=(q:Trial,s:(a:number,b:number)=>number)=>
    s(q.a,q.b)+s(q.c,q.d)-s(q.a,q.d)-s(q.c,q.b);
const gain=(logOdds:number)=>1-Math.log2(1+Math.exp(-logOdds));
function cross({a,b,c,d}:Trial,g:number[]) {
    const x=g[a],y=g[b],z=g[c],w=g[d];
    if (x===y || x===z || x===w || y===z || y===w || z===w) return null;
    return {a:x,b:y,c:z,d:w};
}

function assess(level:Partition,n:number,total:number,t:Counts,trials:Trial[],charge:Charge,
                mode:Directionality,common?:(a:number,b:number)=>number, seed=0,
                finer?:{level:Partition;counts:Counts},third?:(a:number,b:number)=>boolean) {
    const score=groupOdds(n,total,t,mode,finer && {child:finer.counts,parent:level.groups});
    const byGroup=new Float64Array(n);
    charge(trials.length*4+n);
    const flips=new Float64Array(common ? 31 : 0),random=randomSequence(seed);
    let distant=0,distantBits=0,distantWins=0;
    let used=0,bits=0,wins=0,ties=0,remote=0,farBits=0,farWins=0,local=0,mixed=0;
    for (const trial of trials) {
        const q=cross(trial,level.groups);
        if (!q) continue;
        const z=delta(finer ? cross(trial,finer.level.groups)! : q,score),value=gain(z);
        used++;
        bits+=value;
        if (Math.abs(z)<=1e-12) ties++;
        else if (z>0) wins++;
        for (const i of [q.a,q.b,q.c,q.d]) byGroup[i]+=value;
        if (common) {
            const reverse=gain(-z);
            charge(flips.length);
            for (let i=0;i<flips.length;i++) flips[i]+=random()<.5 ? reverse : value;
            let near=false;
            const micro=delta(trial,(a,b)=>{
                const shared=common(a,b);
                if (shared) near=true;
                return Math.log1p(shared);
            });
            local+=gain(micro);
            mixed+=gain(micro+z);
            if (!near) {
                remote++;
                farBits+=value;
                const correct=Math.abs(z)<=1e-12 ? .5 : Number(z>0);
                farWins+=correct;
                const {a,b,c,d}=trial;
                if (third && !third(a,b) && !third(c,d) && !third(a,d) && !third(c,b)) {
                    distant++;
                    distantBits+=value;
                    distantWins+=correct;
                }
            }
        }
    }
    let peak=0;
    for (const value of byGroup) peak=Math.max(peak,value);
    return {round:level.round,groups:level.count,mode,used,wins,ties,bits,
        perPair:bits/Math.max(1,trials.length),accuracy:used ? (wins+ties/2)/used : null,
        distant,distantBits,distantAccuracy:distant ? distantWins/distant : null,
        withoutBest:bits-peak,control:flips.length ? Math.max(...flips) : null,local,mixed,remote,farBits,farAccuracy:remote ? farWins/remote : null};
}

// Map and ranking use training evidence only, even after the final check.
function landscape(names:string[],index:Map<string,number>,train:Training[],level:Partition,t:Counts,mode:Directionality,
                   charge:Charge,finer?:Partition) {
    const n=names.length, m=train.length, g=level.groups;
    const members=new Map<number,number[]>(), active:number[]=[];
    for (let i=0;i<n;i++) {
        if (!members.has(g[i])) { members.set(g[i],[]); active.push(g[i]); }
        members.get(g[i])!.push(i);
    }
    const key=(a:number)=>"macro/"+level.round+"/"+a;
    const representatives=new Map(active.map(a=>[key(a),a]));
    const odds=groupOdds(n,m,t,mode);
    const groups=active.map(a=>({id:key(a),size:members.get(a)!.length,sent:t.out[a],received:t.into[a]}));
    const label=(i:number)=>key(g[i]);
    function node(id:string) {
        const i=index.get(id);
        if (i===undefined) throw new Error("Outside training view");
        return i;
    }
    function group(id:string) {
        const i=representatives.get(id);
        if (i===undefined) throw new Error("Outside macro groups");
        return i;
    }
    // Signed correlation of source/target group indicators on a random contact.
    function describe(a:number,b:number) {
        const count=t.cells.get(a*n+b) ?? 0,out=t.out[a],into=t.into[b],expected=out*into/m;
        const denom=Math.sqrt(out*into*(m-out)*(m-into));
        return {source:key(a),target:key(b),count,expected,share:out ? count/out : 0,
            priority:t.into[b]*Math.exp(odds(a,b)),
            lift:expected ? count/expected : null,affinity:denom ? (m*count-out*into)/denom : 0};
    }
    const outside=new Map<number,Training[]>();
    charge(train.length+n);
    for (const e of train) {
        const a=g[e.from],b=g[e.to];
        if (a===b) continue;
        const key=a*n+b,row=outside.get(key) ?? [];
        row.push(e);
        outside.set(key,row);
    }
    function support(a:number,b:number) {
        const row=outside.get(a*n+b) ?? [];
        const send=new Map<number,number>(),receive=new Map<number,number>();
        let peak=0,topBranch=0;
        const pairs=new Map<number,number>();
        for (const {from,to} of row) {
            if (finer) {
                const cell=finer.groups[from]*n+finer.groups[to];
                const count=1+(pairs.get(cell) ?? 0);
                pairs.set(cell,count);
                topBranch=Math.max(topBranch,count);
            }
            send.set(from,(send.get(from) ?? 0)+1);
            receive.set(to,(receive.get(to) ?? 0)+1);
            peak=Math.max(peak,send.get(from)!,receive.get(to)!);
        }
        const first=row[0],survive=row.length-peak;
        return {...describe(a,b),senders:send.size,receivers:receive.size,
            sourceCoverage:send.size/members.get(a)!.length,targetCoverage:receive.size/members.get(b)!.length,
            survive,branches:finer ? {pairs:pairs.size,survive:row.length-topBranch} : null,
            example:first ? {subject:names[first.from],object:names[first.to],id:first.id} : null};
    }
    type Link=ReturnType<typeof support>;
    const ranked=new Map<number,Link[]>();
    for (const [key,row] of outside) {
        const a=Math.floor(key/n),b=key%n;
        if (row.length<3 || row.length<=t.out[a]*t.into[b]/m) continue;
        const item=support(a,b);
        if (!item.survive) continue;
        const list=ranked.get(a) ?? [];
        list.push(item);
        ranked.set(a,list);
    }
    for (const list of ranked.values()) list.sort((x,y)=>y.priority-x.priority || byId(x.target,y.target));
    function neighbors(id:string,limit=3) {
        if (!Number.isSafeInteger(limit) || limit<1) throw new Error("Invalid neighbor limit");
        const rows=ranked.get(group(id)) ?? [];
        const threshold=rows[limit-1]?.priority ?? 0;
        return rows.filter(r=>r.priority+1e-12>=threshold).map(r=>({...r,example:r.example && {...r.example}}));
    }
    function between(source:string,target:string) {
        const a=group(source),b=group(target);
        if (a===b) throw new Error("Expected different groups");
        return {forward:support(a,b),reverse:support(b,a)};
    }
    function handoff(source:string,via:string,target:string,firstId?:string) {
        const a=group(source),b=group(via),c=group(target);
        if (a===b || b===c) throw new Error("Expected inter-group contacts");
        const reached=new Map<number,Training>();
        for (const e of outside.get(a*n+b) ?? []) {
            if (firstId===undefined || firstId===e.id) reached.set(e.to,e);
        }
        const paths=new Map<number,{subject:string;via:string;object:string;first:string;second:string}>();
        for (const e of outside.get(b*n+c) ?? []) {
            const first=reached.get(e.from);
            if (first) paths.set(e.from,{subject:names[first.from],via:names[e.from],object:names[e.to],first:first.id,second:e.id});
        }
        return {arrivals:reached.size,continuous:paths.size,examples:[...paths.values()]};
    }
    function page(id:string,limit=3) {
        const rows=neighbors(id,limit);
        const tied=rows.length>limit ? rows.filter(r=>r.priority<=rows[limit-1].priority+1e-12) : [];
        return {mode,strict:rows.slice(0,rows.length-tied.length),tied};
    }
    return {mode,groups,page,groupOf:(id:string)=>label(node(id)),members:(id:string)=>members.get(group(id))!.map(i=>names[i]),
        neighbors,between,handoff,occupied:outside.size,recommended:[...ranked.values()].reduce((s,v)=>s+v.length,0)};
}


// Fixed reading budget. If the third place is shared across the cutoff,
// none of those tied destinations counts as a strict hit.
function retrieval(map:ReturnType<typeof landscape>,names:string[],g:number[],test:Pair[],
                   common:(a:number,b:number)=>number,charge:Charge) {
    const popular=[...map.groups].sort((a,b)=>b.received-a.received);
    const shortlist=new Map<string,{model:Set<string>;baseline:Set<string>;count:number;hits:number;base:number}>();
    function strict(items:{id:string;score:number}[]) {
        return new Set(items.slice(0,3).filter(item=>!items[3] || item.score>items[3].score+1e-12).map(item=>item.id));
    }
    for (const {id} of map.groups) {
        const model=new Set(map.page(id,3).strict.map(r=>r.target));
        const baseline=strict(popular.slice(0,5).filter(r=>r.id!==id).map(r=>({id:r.id,score:r.received})));
        shortlist.set(id,{model,baseline,count:0,hits:0,base:0});
    }
    let count=0,hits=0,base=0,remote=0,farHits=0,farBase=0,abstain=0,cold=0,internal=0;
    charge(test.length);
    for (const {from,to} of test) {
        if (from<0 || to<0) { cold++; continue; }
        if (g[from]===g[to]) { internal++; continue; }
        const row=shortlist.get(map.groupOf(names[from]))!, target=map.groupOf(names[to]);
        const good=Number(row.model.has(target)),prior=Number(row.baseline.has(target));
        count++;
        hits+=good;
        base+=prior;
        row.count++;
        row.hits+=good;
        row.base+=prior;
        if (!row.model.size) abstain++;
        if (!common(from,to)) { remote++; farHits+=good; farBase+=prior; }
    }
    const active=[...shortlist.values()].filter(r=>r.count);
    const mean=(key:"hits"|"base")=>active.length ? active.reduce((s,r)=>s+r[key]/r.count,0)/active.length : null;
    return {total:test.length,cold,internal,overall:hits/Math.max(1,test.length),count,hits,base,remote,farHits,farBase,abstain,sources:active.length,macro:mean("hits"),macroBase:mean("base")};
}

/** Independent coarse exploration, never an approval or a fact. Whole nodes,
 * disjoint groups, no raw labels, conditions or permissions beyond the input. */
export function exploreMacro(links:readonly Contact[],{seed=8216,reinforce=true,maxVisits=64_000_000}:Experiment={}) {
    if (!Number.isSafeInteger(seed) || seed<0 || seed>0xffffffff || typeof reinforce!=="boolean")
        throw new Error("Invalid macro experiment");
    const work=workLimit(maxVisits),charge=work.charge;
    charge(links.length*3);
    const {train,validation,test,names,index,distinct,endpoints}=split(links,seed);
    const n=names.length, adj=Array.from({length:n},()=>new Set<number>());
    for (const e of train) { adj[e.from].add(e.to); adj[e.to].add(e.from); }
    function common(a:number,b:number) {
        if (adj[a].size>adj[b].size) [a,b]=[b,a];
        charge(adj[a].size);
        let count=0;
        for (const j of adj[a]) if (adj[b].has(j)) count++;
        return count;
    }
    function third(a:number,b:number) {
        if (adj[a].size>adj[b].size) [a,b]=[b,a];
        for (const j of adj[a]) if (common(j,b)) return true;
        return false;
    }
    const selection=contrasts(validation,adj,names,seed,charge,false);
    let rounds=0;
    const levels=hierarchy(n,train,0,charge,reinforce ? (a,b)=>1+common(a,b) : undefined,level=>{
        rounds=level.round;
        // Four distinct groups are necessary for a swap. No preferred count.
        return level.count>=4;
    });
    const curve:ReturnType<typeof assess>[]=[];
    let best:Partition|undefined,bestScore=0,t:Counts|undefined;
    let direction:Directionality="forward";
    for (const level of levels) {
        t=table(n,level.groups,train,charge,t);
        for (const mode of ["forward","pooled"] as const) {
            const score=assess(level,n,train.length,t,selection.trials,charge,mode);
            curve.push(score);
            if (score.used>=64 && score.withoutBest>0 && score.bits>bestScore) {
                best=level;
                direction=mode;
                bestScore=score.bits;
            }
        }
    }
    const base={seed,reinforce,endpoints,distinct,active:n,training:train.length,
        selection:selection.stats,held:test.length,rounds,curve};
    if (!best) return {...base,status:"inconclusive" as const,visits:work.used(),map:null,test:null,compact:null};
    // No feedback from the final sample into the partition or ranking.
    // Also freeze the coarsest layer retaining half the selection gain.
    const candidate=curve.filter(r=>r.round>best!.round && r.mode===direction && r.used>=64 &&
        r.withoutBest>0 && r.bits>=bestScore/2).at(-1);
    const hold=contrasts(test,adj,names,seed,charge,true);
    const locked=table(n,best.groups,train,charge);
    function check(level:Partition,counts:Counts,finer?:Partition) {
        const score=assess(level,n,train.length,counts,hold.trials,charge,direction,common,seed^719,undefined,third);
        const signal=score.used>=64 && score.withoutBest>0 && score.bits>Math.max(5,score.control!);
        const view=landscape(names,index,train,level,counts,direction,charge,finer);
        const search=retrieval(view,names,level.groups,test,common,charge);
        const beyondLocal=signal && score.remote>=64 && score.farBits>0 && score.mixed>score.local;
        const navigation=signal && search.hits>search.base && (search.macro ?? 0)>(search.macroBase ?? 0);
        return {map:signal ? view : null,test:{...hold.stats,...score,search,beyondLocal,navigation}};
    }
    const main=check(best,locked);
    function compress(finer:Partition,level:Partition) {
        const pooled=table(n,level.groups,train,charge,locked);
        const g=finer.groups;
        const absent=(a:number,b:number)=>!locked.cells.has(g[a]*n+g[b]) && !locked.cells.has(g[b]*n+g[a]);
        const unseen=hold.trials.filter(({a,b,c,d})=>absent(a,b) && absent(c,d) && absent(a,d) && absent(c,b));
        const transfer=assess(level,n,train.length,pooled,unseen,charge,direction);
        // Same fixed partitions. Suppress each alternative's own child cell
        // and exposure, so only other child pairs can support that alternative.
        const siblings=assess(level,n,train.length,pooled,hold.trials,charge,direction,undefined,0,
            {level:finer,counts:locked});
        return {...check(level,pooled,finer),transfer,siblings};
    }
    const compact=main.map && candidate ? compress(best,levels.find(l=>l.round===candidate.round)!) : null;
    return {...base,status:main.map ? "signal" as const : "inconclusive" as const,visits:work.used(),...main,compact};
}
