const statements=new Set(['$a','$p','$f','$e']);
const unlabeled=new Set(['$v','$c','$d']);

// Extract syntactic direct assertion references from a monolithic verified .mm file.
// Scope determines the implicit hypothesis block in compressed proofs.
// This does not prove assertions or validate the execution stack.
export function extractProofDependencies(source, {trace = false} = {}) {
    const tokens=source.matchAll(/\$\([\s\S]*?\$\)|\S+/g);
    const read=()=>{
        for(;;){
            const result=tokens.next();
            if(result.done) return undefined;
            if(!result.value[0].startsWith('$(')) return result.value[0];
        }
    };
    function until(end){
        const data=[];
        for(let t;(t=read())!==end;){
            if(t===undefined) throw Error('Unterminated Metamath statement');
            data.push(t);
        }
        return data;
    }
    const theorems=new Map(), axioms=new Set(), floats=new Set(), essentials=[], scopes=[];
    const traces = trace ? new Map() : null, provable = trace ? new Set() : null;
    let incomplete=0;
    for(let label;(label=read())!==undefined;){
        if(label==='${'){scopes.push({floats:[],essentials:essentials.length});continue;}
        if(label==='$}'){
            const scope=scopes.pop();
            if(!scope) throw Error('Unbalanced Metamath scope');
            for(const v of scope.floats) floats.delete(v);
            essentials.length=scope.essentials;
            continue;
        }
        if(unlabeled.has(label)){until('$.');continue;}
        if(label==='$[') throw Error('Use a monolithic Metamath file without includes');
        const kind=read();
        if(!statements.has(kind)) throw Error('Unexpected statement: '+label);
        const body=until(kind==='$p'?'$=':'$.');
        if ((kind === '$a' || kind === '$p') && body[0] === '|-') provable?.add(label);
        if(kind==='$a'){axioms.add(label);continue;}
        if(kind==='$f'){
            const v=body[1];
            if(!v||floats.has(v)) throw Error('Invalid floating hypothesis '+label);
            floats.add(v);
            scopes.at(-1)?.floats.push(v);
            continue;
        }
        if(kind==='$e'){essentials.push(body);continue;}
        const proof=until('$.'),used=new Set();
        if(proof.some(t=>t.includes('?'))){incomplete++;continue;}
        const ordered = trace ? [] : null;
        const add=ref=>{
            if(axioms.has(ref)||theorems.has(ref)) {
                used.add(ref);
                ordered?.push(ref);
            }
        };
        if(proof[0]==='('){
            const end=proof.indexOf(')');
            if(end<1) throw Error('Invalid compressed proof '+label);
            const vars=new Set();
            for(const expression of [body,...essentials]) for(const word of expression)
                if(floats.has(word)) vars.add(word);
            const offset=vars.size+essentials.length;
            let number=0, saved=0;
            for(let i=end+1;i<proof.length;i++) for(const ch of proof[i]){
                const code=ch.charCodeAt(0);
                if(code>=85&&code<=89) number=number*5+code-84;
                else if(code>=65&&code<=84) {
                    const index=number*20+code-64-offset;
                    if(index>0&&index<end) add(proof[index]);
                    else if(index>=end+saved) throw Error('Unknown saved proof step '+label);
                    number=0;
                } else if(ch==='Z'&&!number) saved++;
                else throw Error('Invalid compressed proof code '+label);
                if(!Number.isSafeInteger(number)) throw Error('Compressed proof index overflow');
            }
            if(number) throw Error('Unterminated compressed proof code '+label);
        } else for(const token of proof) add(token);
        theorems.set(label,[...used]);
        traces?.set(label,ordered);
    }
    if(scopes.length) throw Error('Unterminated Metamath scope');
    return {theorems,axioms,incomplete,...(trace ? {traces,provable} : {})};
}

export function maskBridge(graph,hidden){
    const visible={nodes:graph.nodes.filter(id=>id!==hidden),edges:[]};
    const answer={incoming:[],outgoing:[]};
    for(const [from,to] of graph.edges) {
        if(to===hidden) answer.incoming.push(from);
        else if(from===hidden) answer.outgoing.push(to);
        else visible.edges.push([from,to]);
    }
    return {visible,answer};
}

// Query provides the downstream anchor, but neither the hidden node nor its ports.
// Compare out-degree popularity with two-hop paths still present around the anchor.
export function predictSupport(visible,anchor,{maxVisits=100_000}={}){
    const incoming=new Map(visible.nodes.map(id=>[id,[]])),degree=new Map(),paths=new Map();
    if(!incoming.has(anchor)) throw Error('Anchor is not visible');
    let visits=0;
    const limited=()=>({status:'limited',visits,degree:new Map(),paths:new Map()});
    for(const [from,to] of visible.edges){
        if(visits===maxVisits) return limited();
        visits++;
        incoming.get(to).push(from);
        if(from!==anchor) degree.set(from,(degree.get(from)??0)+1);
    }
    for(const mid of incoming.get(anchor)) for(const start of incoming.get(mid)){
        if(visits===maxVisits) return limited();
        visits++;
        if(start!==anchor) paths.set(start,(paths.get(start)??0)+1);
    }
    return {status:'evaluated',visits,degree,paths};
}
