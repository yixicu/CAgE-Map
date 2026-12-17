// Only for explicitly recorded step bundles. This does not check mathematics.
export function replayRecordedSteps(steps,seeds,{mode='all',maxVisits=2_000_000}={}) {
    if(!['all','any'].includes(mode)) throw Error('Unknown activation rule');
    if(!Number.isSafeInteger(maxVisits)||maxVisits<0) throw RangeError('Invalid visit limit');
    const remaining=[], index=new Map(), ready=[], available=new Set(), queue=[], witness=new Map();
    let visits=0;
    const visit=()=>visits<maxVisits && ++visits;
    const limited=()=>({status:'limited',visits});
    for(const [i,{inputs}] of steps.entries()){
        if(!visit()) return limited();
        const distinct=new Set();
        for(const input of inputs){
            if(!visit()) return limited();
            if(distinct.has(input)) continue;
            distinct.add(input);
            if(!index.has(input)) index.set(input,[]);
            index.get(input).push(i);
        }
        remaining.push(mode==='all'?distinct.size:Number(distinct.size>0));
        if(!remaining[i]) ready.push(i);
    }
    const add=(key,producer)=>{
        if(available.has(key)) return;
        available.add(key);
        queue.push(key);
        if(producer!==undefined) witness.set(key,producer);
    };
    for(const seed of seeds) {
        if(!visit()) return limited();
        add(seed);
    }
    let consumed=0,fired=0;
    while(consumed<queue.length || fired<ready.length){
        while(fired<ready.length){
            const i=ready[fired++];
            for(const output of steps[i].outputs){
                if(!visit()) return limited();
                add(output,i);
            }
        }
        if(consumed<queue.length) for(const i of index.get(queue[consumed++])??[]){
            if(!visit()) return limited();
            if(remaining[i] && --remaining[i]===0) ready.push(i);
        }
    }
    return {status:'evaluated',available,witness,visits};
}
