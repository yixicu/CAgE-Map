export function fixture(count,branch=3,fields=4) {
    const nodes=[],edges=[];
    for(let i=0;i<count;i++){
        const id=String(i),parent=Math.floor((i-1)/branch);
        const area=i<branch+1?'F'+i%fields:nodes[parent].facets.field[0];
        nodes.push({id,title:i?'F'+area.slice(1)+' · '+id:'Root',facets:{field:[area],kind:[i?(i*branch+1<count?'Theorem':'Application'):'Definition']}});
        if(i)edges.push({id:'e'+id,subject:String(parent),object:id,predicate:'Derives',order:1,verdict:'met'});
    }
    return {nodes,edges};
}
