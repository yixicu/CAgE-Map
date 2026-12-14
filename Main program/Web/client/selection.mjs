// Selection is temporary. Store vertices in projected coordinates so panning and
// zooming don't change the set of points or the outline drawn around it.
function inside(points,x,y) {
    let hit=false;
    for(let i=0,j=points.length-1;i<points.length;j=i++){
        const [a,b]=points[j],[c,d]=points[i];
        if((b>y)!==(d>y)&&x<a+(y-b)*(c-a)/(d-b))hit=!hit;
    }
    return hit;
}
const local=(pt,cam)=>[(pt.x-cam.x)/cam.z,(pt.y-cam.y)/cam.z];

export function areaSelection(root) {
    let tool='',members=new Set(),shape=[],outline,undo=null;
    const find=selector=>root.parentElement.querySelector(selector);
    function show(next,points) {
        for(const n of members)if(!next.has(n)){
            n.el.classList.remove('picked');
            n.el.querySelector('.pick-ring')?.remove();
        }
        for(const n of next)if(!members.has(n)){
            n.el.classList.add('picked');
            n.el.insertAdjacentHTML('beforeend',`<circle class="pick-ring" r="${n.r+7}"/>`);
        }
        members=next;
        shape=points;
        if(outline){
            outline.setAttribute('d',points.length?'M'+points.join('L')+'Z':'');
            outline.classList.toggle('movable',!!members.size);
        }
        const count=find('#selectionCount');
        if(count&&count.value!==String(members.size))count.value=members.size;
    }
    function setUndo(value) {
        undo=value;
        const button=find('[data-action=undoMove]');
        if(button)button.disabled=!undo;
    }
    function use(name,cam){
        show(new Set(),[]);
        setUndo(null);
        tool=name;
        root.classList.toggle('selecting',!!tool);
        outline?.remove();
        outline=null;
        const controls=find('#selectionTools');
        if(!controls)return;
        controls.hidden=!tool;
        find('[data-action=selectArea]').setAttribute('aria-pressed',!!tool);
        for(const el of controls.querySelectorAll('[data-tool]'))el.setAttribute('aria-pressed',el.dataset.tool===tool);
        if(!tool)return;
        outline=document.createElementNS('http://www.w3.org/2000/svg','path');
        outline.setAttribute('class','area-outline');
        outline.setAttribute('transform','scale('+cam.z+')');
        root.querySelector('.regions').after(outline);
        root.focus({preventScroll:true});
    }
    function toggle(n){
        const next=new Set(members);
        if(!n||n.upper)next.clear();
        else if(!next.delete(n))next.add(n);
        show(next,[]);
    }
    function begin(d,cam) {
        d.batch=true;
        d.grip=null;
        d.original={members,shape};
        const point=local(d.pt,cam);
        if(members.size&&(members.has(d.n)||inside(shape,...point)))return [...members];
        d.trace=[point];
    }
    function sweep(d,pt,cam,nodes) {
        const end=local(pt,cam),[x,y]=d.trace[0];
        if(tool==='box') {
            d.trace=[[x,y],[end[0],y],end,[x,end[1]]];
        }else{
            const [a,b]=d.trace.at(-1);
            if(Math.hypot(end[0]-a,end[1]-b)*cam.z<2)return;
            if(d.trace.length>=640)d.trace=d.trace.filter((_,i)=>!(i%2));
            d.trace.push(end);
        }
        show(new Set(nodes.filter(n=>!n.upper&&inside(d.trace,n.x,n.y))),d.trace);
    }
    return {
        get state(){return {shape,members};},get tool(){return tool;},get members(){return [...members];},get undo(){return undo;},
        use,begin,sweep,toggle,setUndo,
        scale(z){outline?.setAttribute('transform','scale('+z+')');},
        slide(points,dx,dy){show(members,points.map(([x,y])=>[x+dx,y+dy]));},
        restore({members,shape}){show(members,shape);},
        finish(d){
            if(!d.moved)toggle(d.n);
            else if(!members.size)show(members,[]);
        }
    };
}
