import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// Narrow adapter for the published MPTP2078 bushy export. It uses the
// dependency-selected premises, not the all-prior-knowledge chainy files.
export function parseBushyPremises(text,expected){
    const statements=[...text.matchAll(/^\s*fof\(([a-z0-9_]+),\s*(conjecture|axiom),/gm)];
    const conjectures=statements.filter(x=>x[2]==='conjecture').map(x=>x[1]);
    if(conjectures.length!==1||conjectures[0]!==expected) throw Error('Unexpected Mizar conjecture');
    return [...new Set(statements.filter(x=>x[2]==='axiom'&&x[1]!==expected&&/^t\d+_/.test(x[1]))
        .map(x=>x[1]))];
}
export function readMizar(directory){
    const nodes=new Map(), raw=[];
    for(const key of readFileSync(join(directory,'ProblemsInMMLOrder'),'utf8').trim().split(/\s+/)){
        const match=/^([a-z0-9_]+)__(t\d+_[a-z0-9_]+)$/.exec(key);
        // The export includes non-theorem obligations. Keep theorem nodes only.
        if(!match) continue;
        const [,region,node]=match;
        if(nodes.has(node)) throw Error('Duplicate Mizar theorem');
        nodes.set(node,region);
        for(const ref of parseBushyPremises(readFileSync(join(directory,'bushy',key+'.p'),'utf8'),node))
            raw.push([ref,node]);
    }
    return {nodes,edges:raw.filter(([from])=>nodes.has(from))};
}
