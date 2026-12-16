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

export function flowFixture(count=16){
    const nodes=[],edges=[];
    function edge(a,b,props={}){
        const reverse=edges.length%2;
        edges.push({id:'e'+edges.length,subject:reverse?b:a,object:reverse?a:b,order:reverse?-1:1,
            predicate:reverse?'Requires':'Defines',verdict:'met',...props});
    }
    for(const f of ['A','B','C','D']){
        for(let i=0;i<count;i++){
            nodes.push({id:f+i,title:f+i,facets:{field:[f]}});
            if(i)edge(f+Math.floor((i-1)/2),f+i);
        }
    }
    for(let i=0;i<7;i++){
        edge('A'+i,'B'+i);
        edge('B'+i,'C'+i);
        edge('B'+i,'D'+i);
    }
    edge('B9','A9');
    return {nodes,edges,round:0,destinationRound:0};
}
