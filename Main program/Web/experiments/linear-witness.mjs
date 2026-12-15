import {ExactBitBudget, exactDyadic} from './exact-dyadic.mjs';

// Compare one observable under two explicitly supplied linear rule sets.
// Common axes, units and operation roles must be aligned by the caller.
// Results are conditional model checks, not inferred or approved graph edges.
export function compareLinearClaim(config) {
    return compare(config);
}

// A missing row is unknown, not zero. The caller supplies a trusted snapshot
// of accepted source revisions and independently aligns axes/units/domains.
export function comparePartialLinearClaim(config) {
    validatePartialShape(config);
    return compare(config,config.approvedRevisions,undefined,numericOracle(config));
}

function numericOracle({arithmetic,maxExactBits=4096}) {
    if (arithmetic===undefined||arithmetic==='float64') return null;
    if (arithmetic!=='exact-dyadic'||!Number.isSafeInteger(maxExactBits)||
        maxExactBits<53||maxExactBits>4096) throw Error('Invalid arithmetic or exact bit budget');
    return exactDyadic(maxExactBits);
}

const boundedId=id=>typeof id==='string'&&id.length>0&&id.length<=128;
const approved=(revisions,source,revision)=>boundedId(source)&&boundedId(revision)&&
    revisions.get(source)===revision;

function validatePartialShape(config) {
    const {axes,steps,approvedRevisions,maxVisits=100_000}=config;
    if (!Array.isArray(axes)||axes.length>256||!axes.every(boundedId)||
        !Array.isArray(steps)||steps.length>256||!steps.every(boundedId)||
        !(approvedRevisions instanceof Map)||maxVisits>100_000)
        throw Error('Invalid partial comparison shape or budget');
}

// Frame IDs denote caller-registered coordinate and unit conventions.
// Explicit bridges are sparse operators, just like the law being tested.
export function compareFramedLinearClaim(config) {
    validatePartialShape(config);
    const {axes,steps,views,claim,from,to,frames,approvedRevisions}=config;
    if (!(frames instanceof Map)||!Array.isArray(views)||views.length!==2||
        !views.every(view=>view instanceof Map)) throw Error('Invalid framed comparison');
    const registered=new Set(axes),domains=new Map();
    function domain(frame) {
        if (!boundedId(frame)||!frames.has(frame)) return null;
        if (!domains.has(frame)) {
            const names=frames.get(frame);
            if (!Array.isArray(names)||!names.length||names.length>axes.length||
                names.some(axis=>!registered.has(axis))) throw Error('Invalid frame axes');
            const set=new Set(names);
            if (set.size!==names.length) throw Error('Duplicate frame axis');
            domains.set(frame,set);
        }
        return domains.get(frame);
    }
    const inputDomain=domain(from),outputDomain=domain(to);
    if (!inputDomain||!outputDomain||!outputDomain.has(claim?.output)||
        !(claim.inputs instanceof Map)||[...claim.inputs.keys()].some(axis=>!inputDomain.has(axis)))
        throw Error('Invalid claim frame');
    const typed=views.map(view=>{
        const rows=new Map(),inputs=new Map(),alignment=[];
        let cursor=from;
        const failure=(reason,index,step)=>({rows,inputs,alignment,blocker:{step,index,reason}});
        for (const [index,step] of steps.entries()) {
            if (!view.has(step)) return failure('operator-absent',index,step);
            const operator=view.get(step);
            if (operator?.from!==cursor) return failure('frame-mismatch',index,step);
            const next=domain(operator.to);
            if (!next) return failure('unknown-frame',index,step);
            const {source,revision}=operator;
            if (!approved(approvedRevisions,source,revision))
                return failure('alignment-source-not-approved',index,step);
            alignment.push({step,from:cursor,to:operator.to,source,revision});
            inputs.set(step,domain(cursor));
            rows.set(step,operator.rows);
            cursor=operator.to;
        }
        return cursor===to?{rows,inputs,alignment}:failure('output-frame-mismatch',steps.length,null);
    });
    return compare({...config,views:typed.map(side=>side.rows)},approvedRevisions,typed,numericOracle(config));
}

function compare({axes,steps,views,claim,maxVisits=100_000},approvedRevisions,typed,exact) {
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

    function evaluate(view,index) {
        const side=typed?.[index];
        let visits=0;
        const evidence=[];
        const provenance=()=>side?{evidence,alignment:side.alignment}:approvedRevisions?{evidence}:{};
        const incomplete=(status,extra)=>({status,value:null,steps:[...steps],visits,...provenance(),...extra});
        if (side?.blocker) return incomplete('unmapped',{blocker:side.blocker});
        const spend=()=>visits<maxVisits&&(++visits,true);
        const compiled=new Map();
        function readPartialRow(step,axis) {
            let rows=compiled.get(step);
            if (!rows) compiled.set(step,rows=new Map());
            if (rows.has(axis)) return {row:rows.get(axis)};
            const operator=view.get(step);
            if (!view.has(step)) return {reason:'operator-absent'};
            if (!(operator instanceof Map)) throw Error('Invalid partial operator');
            if (!operator.has(axis)) return {reason:'row-absent'};
            const {terms,source,revision}=operator.get(axis)??{};
            if (!approved(approvedRevisions,source,revision)) return {reason:'source-not-approved'};
            if (!Array.isArray(terms)||terms.length>axes.length) throw Error('Invalid partial row');
            if (evidence.length>=1024) return {limited:true,limit:'evidence'};
            const row=new Map();
            for (const term of terms) {
                if (!spend()) return {limited:true,limit:'visits'};
                if (!Array.isArray(term)||term.length!==2) throw Error('Invalid partial coefficient');
                const [from,k]=term;
                if (!(side?.inputs.get(step)??axisSet).has(from)||!Number.isFinite(k)||row.has(from))
                    throw Error('Invalid or duplicate partial coefficient');
                row.set(from,exact?exact.read(k):k);
            }
            rows.set(axis,row);
            evidence.push({step,axis,source,revision});
            return {row};
        }
        if (!approvedRevisions) for (const id of steps) {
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
        try {
            // Pull the requested row through operations in reverse order, without
            // computing or storing the entire composite matrix.
            let active=new Map([[output,exact?exact.one:1]]);
            for (let i=steps.length-1;i>=0;i--) {
                const next=new Map(),step=steps[i],operator=compiled.get(step);
                for (const [to,weight] of active) {
                    let row;
                    if (approvedRevisions) {
                        if (!spend()) return incomplete('limited',{limit:'visits'});
                        const found=readPartialRow(step,to);
                        if (found.limited) return incomplete('limited',{limit:found.limit});
                        if (found.reason) return incomplete('unmapped',{
                            unmappedStep:step,blocker:{step,index:i,axis:to,reason:found.reason}
                        });
                        row=found.row;
                    } else row=operator.get(to);
                    for (const [from,coefficient] of row??[]) {
                        if (!spend()) return incomplete('limited',{limit:'visits'});
                        const total=exact?exact.add(next.get(from)??exact.zero,exact.multiply(weight,coefficient)):
                            (next.get(from)??0)+weight*coefficient;
                        if (!exact&&!Number.isFinite(total)) throw Error('Observable coefficient overflow');
                        if (exact?exact.isZero(total):total===0) next.delete(from);
                        else next.set(from,total);
                    }
                }
                active=next;
            }
            const terms=axes.filter(axis=>active.has(axis)).map(axis=>[axis,active.get(axis)]);
            const missing=terms.filter(([axis])=>!inputs.has(axis)).map(([axis])=>axis);
            if (exact) {
                const shown=terms.map(([axis,k])=>[axis,exact.show(k)]);
                if (missing.length) return incomplete('unknown',{terms:shown,missing});
                let value=exact.zero;
                for (const [axis,k] of terms) value=exact.add(value,exact.multiply(k,exact.read(inputs.get(axis))));
                const residual=exact.add(value,exact.negate(exact.read(expected)));
                return {status:exact.within(residual,exact.read(tolerance))?'supported':'contradicted',
                    value:exact.show(value),residual:exact.show(residual),
                    steps:[...steps],visits,terms:shown,missing,...provenance()};
            }
            if (missing.length) return incomplete('unknown',{terms,missing});
            const value=terms.reduce((sum,[axis,k])=>sum+k*inputs.get(axis),0);
            const residual=value-expected;
            if (!Number.isFinite(residual)) throw Error('Observable result overflow');
            return {status:Math.abs(residual)<=tolerance?'supported':'contradicted',value,residual,
                steps:[...steps],visits,terms,missing,...provenance()};
        } catch (error) {
            if (error instanceof ExactBitBudget) return incomplete('limited',{limit:'exact-bit-budget'});
            throw error;
        }
    }
    const [left,right]=views.map(evaluate);
    const complete=result=>result.status==='supported'||result.status==='contradicted';
    const zero=exact?exact.show(exact.zero):0;
    let ruleDelta=null;
    if (left.terms&&right.terms) {
        const a=new Map(left.terms),b=new Map(right.terms);
        ruleDelta=axes.flatMap(axis=>{
            const first=a.get(axis)??zero,second=b.get(axis)??zero;
            const equals=exact?first.mantissa===second.mantissa&&first.exponent===second.exponent:first===second;
            return equals?[]:[{axis,left:first,right:second}];
        });
    }
    return {...(exact?{arithmetic:'exact-dyadic'}:{}),claim:{output,expected,tolerance},left,right,ruleDelta,change:!(complete(left)&&complete(right))?'incomplete':
        left.status===right.status?'same-verdict':'verdict-changed'};
}
