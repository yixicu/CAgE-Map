// Compare one observable under two explicitly supplied linear rule sets.
// Common axes, units and operation roles must be aligned by the caller.
// Results are conditional model checks, not inferred or approved graph edges.
export function compareLinearClaim({axes,steps,views,claim,maxVisits=100_000}) {
    const validId=id=>typeof id==='string'&&id.length>0;
    const axisSet=new Set(axes);
    if (!Array.isArray(axes)||!axes.length||axisSet.size!==axes.length||!axes.every(validId)||
        !Array.isArray(steps)||!steps.every(validId)||!Array.isArray(views)||views.length!==2||
        !views.every(view=>view instanceof Map)||!Number.isSafeInteger(maxVisits)||maxVisits<1)
        throw Error('Invalid linear comparison');
    const {output,inputs,expected,tolerance=0}=claim;
    if (!axisSet.has(output)||!(inputs instanceof Map)||!Number.isFinite(expected)||
        !Number.isFinite(tolerance)||tolerance<0) throw Error('Invalid observable claim');
    for (const [axis,value] of inputs) if (!axisSet.has(axis)||!Number.isFinite(value))
        throw Error('Invalid observable input');

    function evaluate(view) {
        let visits=0;
        const incomplete=(status,extra)=>({status,value:null,steps:[...steps],visits,...extra});
        const compiled=new Map();
        for (const id of steps) {
            if (compiled.has(id)) continue;
            if (!view.has(id)) return incomplete('unmapped',{unmappedStep:id});
            const entries=view.get(id);
            if (!Array.isArray(entries)) throw Error('Invalid operator');
            const rows=new Map();
            for (const entry of entries) {
                if (++visits>maxVisits) return incomplete('limited');
                if (!Array.isArray(entry)||entry.length!==3) throw Error('Invalid operator entry');
                const [to,from,coefficient]=entry;
                if (!axisSet.has(to)||!axisSet.has(from)||!Number.isFinite(coefficient))
                    throw Error('Invalid operator entry');
                let row=rows.get(to);
                if (!row) rows.set(to,row=new Map());
                if (row.has(from)) throw Error('Duplicate operator entry');
                row.set(from,coefficient);
            }
            compiled.set(id,rows);
        }
        // Pull the requested row through operations in reverse order, without
        // computing or storing the entire composite matrix.
        let active=new Map([[output,1]]);
        for (let i=steps.length-1;i>=0;i--) {
            const next=new Map(),operator=compiled.get(steps[i]);
            for (const [to,weight] of active) for (const [from,coefficient] of operator.get(to)??[]) {
                if (++visits>maxVisits) return incomplete('limited');
                const total=(next.get(from)??0)+weight*coefficient;
                if (!Number.isFinite(total)) throw Error('Observable coefficient overflow');
                if (total===0) next.delete(from);
                else next.set(from,total);
            }
            active=next;
        }
        const terms=axes.filter(axis=>active.has(axis)).map(axis=>[axis,active.get(axis)]);
        const missing=terms.filter(([axis])=>!inputs.has(axis)).map(([axis])=>axis);
        if (missing.length) return incomplete('unknown',{terms,missing});
        const value=terms.reduce((sum,[axis,k])=>sum+k*inputs.get(axis),0);
        const residual=value-expected;
        if (!Number.isFinite(residual)) throw Error('Observable result overflow');
        return {status:Math.abs(residual)<=tolerance?'supported':'contradicted',value,residual,
            steps:[...steps],visits,terms,missing};
    }
    const [left,right]=views.map(evaluate);
    const complete=result=>result.status==='supported'||result.status==='contradicted';
    let ruleDelta=null;
    if (left.terms&&right.terms) {
        const a=new Map(left.terms),b=new Map(right.terms);
        ruleDelta=axes.flatMap(axis=>{
            const first=a.get(axis)??0,second=b.get(axis)??0;
            return first===second?[]:[{axis,left:first,right:second}];
        });
    }
    return {claim:{output,expected,tolerance},left,right,ruleDelta,change:!(complete(left)&&complete(right))?'incomplete':
        left.status===right.status?'same-verdict':'verdict-changed'};
}
