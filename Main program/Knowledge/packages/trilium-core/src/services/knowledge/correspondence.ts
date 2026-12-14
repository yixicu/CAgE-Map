import type { Charge } from "./coarsening.js";
import type { Unit, Channels, Entry, Profile } from "./latent.js";

// Test whether two disjoint populations regularly line up on *which* coarse
// interfaces they touch. Withhold both endpoints and all arms touching them.
export function correspondence(source:Unit,target:Unit,left:Channels,right:Channels,r:number,
                               eligible:(a:Unit,b:Unit)=>boolean,charge:Charge,entry:(u:Unit)=>Entry,profile:Profile) {
    const excluded=new Set([...source.members,...target.members]);
    const occupied=new Set<number>(),keys=new Map<Unit,number>();
    const band=(degree:number)=>Math.floor(Math.log2(degree));
    function population(unit:Unit,table:Channels) {
        const reference=profile(unit,table);
        const size=band(reference.size);
        const role=(signs:Iterable<{arc:{sign:number}}>)=>{
            let sum=0;
            for (const cell of signs) sum+=cell.arc.sign;
            return Math.sign(sum);
        };
        const direction=role(reference.values()),rows:{u:Unit;slots:number[]}[]=[];
        for (const [u,degree] of table.degrees) {
            charge(1);
            if ((u.members.length===1)!==(unit.members.length===1) || degree<r) continue;
            if (u.members.some(i=>excluded.has(i)||occupied.has(i))) continue;
            const kept:{z:Unit;arc:{sign:number}}[]=[];
            for (const [z,cell] of profile(u,table)) {
                charge(1+z.members.length);
                if (!z.members.some(i=>excluded.has(i))) kept.push({z,arc:cell.arc});
            }
            if (kept.length<r||band(kept.length)!==size||role(kept)!==direction) continue;
            const slots=kept.map(({z})=>{
                if (!keys.has(z)) keys.set(z,keys.size);
                return keys.get(z)!;
            });
            for (const i of u.members) occupied.add(i);
            rows.push({u,slots});
        }
        return rows;
    }
    const a=population(source,left),b=population(target,right);
    if (Math.min(a.length,b.length)<6||keys.size<8) return;
    const order=Array.from(keys.values());
    const postings=order.map(()=>[] as number[]);
    for (const [i,row] of b.entries()) for (const slot of row.slots) postings[slot].push(i);
    // Shuffle whole columns within frequency bands. Preserve row sizes, column
    // counts as a multiset, and every within-population co-occurrence.
    const bands=new Map<number,number[]>();
    for (const k of order) {
        const key=band(1+postings[k].length);
        const list=bands.get(key)??[];
        list.push(k);bands.set(key,list);
    }
    if (![...bands.values()].some(list=>list.length>=4)) return;
    const controls=23;
    let seed=32771;
    const permutation=order.slice();
    const matches=new Uint32Array(b.length);
    const examples:{source:Entry;target:Entry}[]=[];
    function coverage(record=false) {
        const choices:{u:Unit;options:number[]}[]=[];
        for (const row of a) {
            const touched:number[]=[];
            for (const slot of row.slots) {
                const list=postings[permutation[slot]];
                charge(list.length+1);
                for (const j of list) if (!matches[j]++) touched.push(j);
            }
            const options:number[]=[];
            for (const j of touched) {
                if (matches[j]>=r&&eligible(row.u,b[j].u)) options.push(j);
                matches[j]=0;
            }
            if (options.length) choices.push({u:row.u,options});
        }
        // A deterministic lower bound on disjoint matches. Never count a
        // target twice, even when several rows point to the same hub.
        const taken=new Set<number>();
        for (const row of choices.sort((x,y)=>x.options.length-y.options.length)) {
            const next=row.options.find(j=>!taken.has(j));
            if (next===undefined) continue;
            taken.add(next);
            if (record&&examples.length<3) examples.push({source:entry(row.u),target:entry(b[next].u)});
        }
        return taken.size;
    }
    const observed=coverage(true);
    if (observed<5) return;
    let total=0,peak=0;
    for (let k=0;k<controls;k++) {
        for (const list of bands.values()) for (let i=list.length-1;i>0;i--) {
            seed=(Math.imul(seed,1664525)+1013904223)>>>0;
            const x=list[i],y=list[Math.floor((i+1)*seed/2**32)];
            [permutation[x],permutation[y]]=[permutation[y],permutation[x]];
        }
        const value=coverage();
        peak=Math.max(peak,value);total+=value;
    }
    const mean=total/controls;
    return {observed,mean,peak,controls,sources:a.length,targets:b.length,examples,
        repeated:observed>peak&&observed>=1.6*mean&&3*observed>=2*Math.min(a.length,b.length)};
}
