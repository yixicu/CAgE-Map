// Experimental CTMC diagnostic. Rates must come from an explicit dynamics
// model; knowledge-graph evidence weights and similarity scores are not rates.
export function lumpability(partition, transitions, {tolerance=0}={}) {
    if (!Number.isFinite(tolerance)||tolerance<0) throw Error('Invalid tolerance');
    const blocks=new Map(), outgoing=new Map();
    for (const [state,block] of partition) {
        if (typeof state!=='string'||!state||typeof block!=='string'||!block)
            throw Error('Partition requires nonempty state and block IDs');
        let group=blocks.get(block);
        if (!group) blocks.set(block,group={members:[],targets:new Map()});
        group.members.push(state);
    }
    for (const {from,to,rate} of transitions) {
        if (!(partition.has(from)&&partition.has(to))) throw Error('Unknown transition state');
        if (!Number.isFinite(rate)||rate<0) throw Error('Invalid transition rate');
        const target=partition.get(to);
        if (!rate||partition.get(from)===target) continue;
        let row=outgoing.get(from);
        if (!row) outgoing.set(from,row=new Map());
        const sum=(row.get(target)??0)+rate;
        if (!Number.isFinite(sum)) throw Error('Transition rate overflow');
        row.set(target,sum);
    }
    for (const [state,row] of outgoing) {
        const {targets}=blocks.get(partition.get(state));
        for (const [target,rate] of row) {
            let x=targets.get(target);
            if (!x) targets.set(target,x={count:0,low:{state,rate},high:{state,rate}});
            x.count++;
            if (rate<x.low.rate||rate===x.low.rate&&state<x.low.state) x.low={state,rate};
            if (rate>x.high.rate||rate===x.high.rate&&state<x.high.state) x.high={state,rate};
        }
    }
    let maxSpread=0,best=null;
    const quotient=[];
    const earlier=(from,to,previous)=>from<previous.from||from===previous.from&&to<previous.to;
    for (const [from,group] of blocks) {
        for (const [to,x] of group.targets) {
            const missing=x.count<group.members.length;
            const spread=x.high.rate-(missing?0:x.low.rate);
            if (spread>maxSpread||spread>0&&spread===maxSpread&&earlier(from,to,best)) {
                maxSpread=spread;
                best={from,to,group,missing,low:x.low,high:x.high};
            }
            if (!spread) quotient.push({from,to,rate:x.high.rate});
        }
    }
    if (!best) {
        quotient.sort((a,b)=>a.from!==b.from?a.from<b.from?-1:1:a.to<b.to?-1:a.to>b.to?1:0);
        return {status:'exact',maxSpread,witness:null,quotient};
    }
    let {low,high,from,to}=best;
    if (best.missing) {
        let state;
        for (const id of best.group.members) if (!outgoing.get(id)?.has(to)&&(state===undefined||id<state)) state=id;
        low={state,rate:0};
    }
    return {status:maxSpread<=tolerance?'within-tolerance':'violated',maxSpread,witness:{from,to,low,high},quotient:null};
}
