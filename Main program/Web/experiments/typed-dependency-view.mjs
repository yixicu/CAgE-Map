// Structural orientation after the authorization, review and condition checks.
// Only pass eligible facts from the snapshot/projectRelations, not raw assertions.
const incomingKinds=new Set(['Requires','Uses','Premise']);
const outgoingKinds=new Set(['Derives','Implies']);

function orientation(fact) {
    if(!Array.isArray(fact.supports)) throw TypeError('Expected eligible fact supports');
    if(!fact.supports.length) return {reason:'noEligibleSupport'};
    if(incomingKinds.has(fact.predicate)) return {from:fact.object,to:fact.subject};
    if(outgoingKinds.has(fact.predicate)) return {from:fact.subject,to:fact.object};
    return {reason:'unsupportedKind'};
}

export function projectDependencies(facts) {
    const byPair=new Map(),excluded=[];
    for(const fact of facts) {
        const {from,to,reason}=orientation(fact);
        if(reason) {excluded.push({fact,reason});continue;}
        const key=JSON.stringify([from,to]);
        if(!byPair.has(key)) byPair.set(key,{from,to,evidence:[]});
        byPair.get(key).evidence.push(fact);
    }
    return {arcs:[...byPair.values()],excluded};
}

// Hide all eligible facts (and therefore all their supports) mapping to this directed arc.
// Use an independently filtered snapshot for each context; do not reintroduce removed facts.
export function maskDependencyArc(facts,from,to) {
    return facts.filter(f=>{
        const o=orientation(f);
        return o.reason || o.from!==from || o.to!==to;
    });
}
