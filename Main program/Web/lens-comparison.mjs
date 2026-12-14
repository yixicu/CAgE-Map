// Compare what two bounded searches returned, not what is true in the graph.
// Lens-local IDs and raw scores have no shared scale.
export function compareHypotheses(left,right) {
    const matches=new Map();
    for (const [side,result] of [['left',left],['right',right]]) {
        for (const [i,item] of result.items.entries()) {
            const source=[...item.source.members].sort(),target=[...item.target.members].sort();
            const method=item.method,key=JSON.stringify([source,target,method]);
            let entry=matches.get(key);
            if (!entry) {
                entry={source,target,method,leftRanks:[],rightRanks:[]};
                matches.set(key,entry);
            }
            entry[side+'Ranks'].push(i+1);
        }
    }
    return {comparison:'returned-ranks-only',left,right,matches:[...matches.values()]};
}
