// Evaluator only: truth maps encoded pairs to whether an exact witness survives.
export function shortlistAudit(rows,n,truth,budgets){
    const p=new Set(),s=new Set();
    for(const id of truth.keys()){p.add(Math.floor(id/n));s.add(id%n);}
    const result={};
    for(const budget of budgets){
        const chosen=rows.slice(0,budget),foundP=new Set(),foundS=new Set();
        const seen=new Set();
        let hit=0,supported=0;
        for(const {a,b} of chosen){
            const id=a*n+b;
            if(seen.has(id))throw Error('Duplicate shortlist pair');
            seen.add(id);
            if(!truth.has(id))continue;
            hit++;
            if(truth.get(id)){supported++;foundP.add(a);foundS.add(b);}
        }
        result[budget]={recall:truth.size?hit/truth.size:0,precision:chosen.length?hit/chosen.length:0,
            supportedRecall:truth.size?supported/truth.size:0,
            hasBothRoleSets:truth.size>0&&foundP.size===p.size&&foundS.size===s.size,
            returned:chosen.length};
    }
    return result;
}
