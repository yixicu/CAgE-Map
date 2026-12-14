import { context, type Condition } from "./conditions.js";
import { byId } from "./navigation.js";
import type { Assertion } from "./relations.js";

type Axis = { scope:string; name:string; unit:string };
type Change = { id:string; subject:string; predicate:string; object:string;
    below:boolean; at:boolean; above:boolean };
type Boundary = { axis:Axis; value:number; changes:Change[] };

function identity(c:Condition | Axis) {
    return JSON.stringify([c.scope,c.name]);
}

/** Vary one free quantity. Intersect repeated constraints before looking for switches.
 * Left and right are one-sided limits, so no rounding step or unit conversion is needed. */
export function conditionScales(assertions: readonly Assertion[], given: readonly Condition[]) {
    const fixed = new Set(given.map(identity));
    const evaluate = context(given);
    const cuts = new Map<string,Boundary>();
    for (const {id,subject,predicate,object,conditions,review,evidence} of assertions) {
        if (review!=="verified" || evidence!=="current" || evaluate(conditions)==="conflict") continue;
        const variable = conditions.filter(c=>!fixed.has(identity(c)));
        const first = variable[0];
        if (!first || "value" in first || variable.some(c=>identity(c)!==identity(first)) ||
            evaluate(conditions.filter(c=>fixed.has(identity(c))))!=="met") continue;
        const {scope,name,unit} = first;
        const axis = {scope,name,unit};
        let low = -Infinity, high = Infinity;
        for (const c of variable) if ("unit" in c) {
            low = Math.max(low,c.min ?? -Infinity);
            high = Math.min(high,c.max ?? Infinity);
        }
        for (const value of new Set([low,high])) {
            if (!Number.isFinite(value)) continue;
            const key = JSON.stringify([scope,name,unit,value]);
            const cut:Boundary = cuts.get(key) ?? {axis,value,changes:[]};
            const at = context([{...axis,min:value,max:value}])(variable)==="met";
            cut.changes.push({id,subject,predicate,object,below:low<value,at,above:high>value});
            cuts.set(key,cut);
        }
    }
    return [...cuts.values()].sort((a,b)=>byId(JSON.stringify(a.axis),JSON.stringify(b.axis)) || a.value-b.value);
}

// Norms of two terms in the SAME observable for x>0, in one declared amplitude unit.
// Orthogonality is a reviewed premise, never inferred from the exponents.
type Term = { id:string; amplitude:number; power:number };
export interface Balance {
    axis:Axis;
    observable:string;
    reference:number;
    amplitudeUnit:string;
    terms:readonly [Term,Term];
    orthogonal:boolean;
    conditions:readonly Condition[];
}

export function balanceScales(model:Balance, tolerance?:number) {
    const {axis,reference,terms,observable,amplitudeUnit,orthogonal,conditions} = model;
    const [a,b] = terms;
    const positive = (x:number)=>Number.isFinite(x) && x>0;
    if (!positive(reference) || terms.length!==2 || a.id===b.id || typeof orthogonal!=="boolean" ||
        terms.some(t=>!t.id.trim() || !positive(t.amplitude) || !Number.isFinite(t.power)) ||
        !observable.trim() || !amplitudeUnit.trim() || (tolerance!==undefined &&
            (!orthogonal || !positive(tolerance) || tolerance>=1))) throw new Error("Invalid balance or error model");
    const quantity = {scope:axis.scope,name:axis.name,unit:axis.unit};
    context([{...quantity,min:0,openMin:true},...conditions]);
    if (conditions.some(c=>identity(c)===identity(axis))) throw new Error("Expected a free positive axis");
    const exponent = b.power-a.power;
    if (!Number.isFinite(exponent)) throw new Error("Invalid exponent");
    const relative = (a.amplitude-b.amplitude)/b.amplitude;
    const ratio = Math.abs(relative)<.5 ? Math.log1p(relative) : Math.log(a.amplitude)-Math.log(b.amplitude);
    const sensitivity = exponent ? 1/Math.abs(exponent) : null;
    if (sensitivity!==null && !Number.isFinite(sensitivity)) throw new Error("Unresolvable exponent difference");
    const threshold = (logRatio:number) => {
        const x = Math.exp(Math.log(reference)+(logRatio+ratio)/exponent);
        if (!positive(x)) throw new Error("Unrepresentable physical scale");
        return x;
    };
    const results: {kind:"balance"|"approximation"; value:number|null; sensitivity:number|null;
        retain?:string; range:Condition; tolerance?:number}[] = [];
    const domain = {...quantity,min:0,openMin:true};
    if (exponent) {
        const value = threshold(0);
        results.push({kind:"balance",value,sensitivity,range:{...quantity,min:value,max:value}});
    } else if (a.amplitude===b.amplitude) {
        results.push({kind:"balance",value:null,sensitivity,range:domain});
    }
    if (tolerance!==undefined) {
        const logRatio = Math.log(tolerance)-0.5*Math.log1p(-tolerance*tolerance);
        for (const term of terms) {
            if (!exponent) {
                if ((term===a ? -ratio : ratio)<=logRatio) results.push({kind:"approximation",retain:term.id,
                    value:null,sensitivity,range:domain,tolerance});
                continue;
            }
            const value = threshold(term===a ? logRatio : -logRatio);
            const below = (term===a)===(exponent>0);
            const range = below ? {...quantity,min:0,openMin:true,max:value} : {...quantity,min:value};
            results.push({kind:"approximation",retain:term.id,value,sensitivity,range,tolerance});
        }
    }
    return results;
}
