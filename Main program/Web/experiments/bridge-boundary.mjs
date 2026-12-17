// Experimental shortlist; boundary counts are features, not logical evidence.
export function boundaryWeights(groups,edges){
    const lists=groups.map(()=>new Set()),inDegree=groups.map(()=>1),out=groups.map(()=>1);
    const crossIn=groups.map(()=>1),crossOut=groups.map(()=>1);
    for(const [a,b] of edges){
        if(!lists[a]||!lists[b])throw Error('Unknown endpoint');
        if(a===b||lists[a].has(b))continue;
        lists[a].add(b);out[a]++;inDegree[b]++;
        if(groups[a]!==groups[b]){crossOut[a]++;crossIn[b]++;}
    }
    return {in:inDegree,out,crossIn,crossOut};
}

const mix=(i,salt)=>{
    let x=Math.imul(i^salt,0x45d9f3b);
    x=Math.imul(x^(x>>>16),0x45d9f3b);
    return (x^(x>>>16))>>>0;
};

// For each bucket the matrix of nonnegative pair scores descends along both
// axes. Seed its first entry. Open a new row only upon popping the current
// row's first entry, then walk each open row in descending order.
export function topBoundaryPairs(groups,size,priors,left,right,k,salt=0){
    if(!Number.isSafeInteger(k)||k<0||!Number.isSafeInteger(size*size)||size<0||
       left.length!==groups.length||right.length!==groups.length||
       [...left,...right].some(x=>!Number.isFinite(x)||x<0))throw RangeError('Invalid ranking inputs');
    const rows=[],heap=[],aa=Array.from({length:size},()=>[]),bb=aa.map(()=>[]);
    let pushes=0,peakHeap=0;
    groups.forEach((g,i)=>{if(!aa[g])throw Error('Unknown region');aa[g].push(i);bb[g].push(i);});
    const id=groups.map((_,i)=>mix(i,salt));
    for(const g of aa)g.sort((a,b)=>left[b]-left[a]||id[a]-id[b]||a-b);
    for(const g of bb)g.sort((a,b)=>right[b]-right[a]||id[a]-id[b]||a-b);
    const better=(a,b)=>a.score>b.score||a.score===b.score&&a.tie<b.tie;
    const push=(g,h,p,i,j)=>{
        if(i>=aa[g].length||j>=bb[h].length)return;
        const a=aa[g][i],b=bb[h][j],score=p*left[a]*right[b];
        if(!Number.isFinite(score))throw RangeError('Nonfinite pair score');
        const row={a,b,g,h,p,i,j,score,tie:mix(id[a]^id[b],salt)};
        let q=heap.length;heap.push(row);
        while(q){const parent=(q-1)>>1;if(!better(row,heap[parent]))break;heap[q]=heap[parent];q=parent;}
        heap[q]=row;pushes++;peakHeap=Math.max(peakHeap,heap.length);
    };
    const pop=()=>{
        const root=heap[0],last=heap.pop();
        if(heap.length){
            let i=0;
            while(2*i+1<heap.length){
                let c=2*i+1;
                if(c+1<heap.length&&better(heap[c+1],heap[c]))c++;
                if(!better(heap[c],last))break;
                heap[i]=heap[c];i=c;
            }
            heap[i]=last;
        }
        return root;
    };
    if(k===0)return {rows,pushes,peakHeap};
    for(const [key,p] of priors){
        const g=Math.floor(key/size),h=key%size;
        if(!aa[g]||!bb[h]||g===h||!Number.isFinite(p)||p<=0)throw Error('Invalid cross-region bucket');
        push(g,h,p,0,0);
    }
    while(heap.length&&rows.length<k){
        const {a,b,g,h,p,i,j,score}=pop();rows.push({a,b,score});
        if(j===0)push(g,h,p,i+1,0);
        push(g,h,p,i,j+1);
    }
    return {rows,pushes,peakHeap};
}
