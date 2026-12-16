import {predictInterior} from './region-interior.mjs';

// Euclidean projection onto the four-role probability simplex.
export function toSimplex(roles) {
    const ordered=[...roles].sort((a,b)=>b-a);
    let prefix=0,threshold=0;
    for(let i=0;i<ordered.length;i++) {
        prefix+=ordered[i];
        const t=(prefix-1)/(i+1);
        if(ordered[i]>t) threshold=t;
    }
    return roles.map(x=>Math.max(0,x-threshold));
}

export function calibrateInterior(external,calibration,{k=5}={}) {
    if(!external.length) throw Error('External training required');
    const kinds=['size','boundary'], bias=Object.fromEntries(kinds.map(kind=>
        [kind,{logLoad:0,roles:[0,0,0,0]}]));
    for(const ex of calibration){
        const p=predictInterior(ex.boundary,external,{k});
        for(const kind of kinds){
            const b=bias[kind], against=p[kind];
            b.logLoad+=(ex.interior.logLoad-against.logLoad)/calibration.length;
            for(let i=0;i<4;i++) b.roles[i]+=(ex.interior.roles[i]-against.roles[i])/calibration.length;
        }
    }
    const correct=(p,kind)=>{
        if(!calibration.length) return p;
        const b=bias[kind];
        return {logLoad:Math.max(0,p.logLoad+b.logLoad),
            roles:toSimplex(p.roles.map((x,i)=>x+b.roles[i]))};
    };
    return boundary=>{
        const source=predictInterior(boundary,external,{k});
        const target=predictInterior(boundary,calibration,{k});
        return {raw:source.boundary,corrected:correct(source.boundary,'boundary'),
            correctedSize:correct(source.size,'size'),local:target.boundary??null,localMean:target.global??null};
    };
}
