import {L} from './preferences.mjs';
// Export the projected SVG, never the surrounding editor, tools or credentials.
export function download(name,data) {
    const link=document.createElement('a');
    link.href=URL.createObjectURL(data);
    link.download=name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}

function snapshot(board,w,h) {
    const copy=board.cloneNode(true);
    // Bake a composited pan or wheel preview into the drawing, keeping the page background fixed.
    if(board.style.transform){
        const world=copy.querySelector('.world');
        world.setAttribute('transform',new DOMMatrix(board.style.transform)+' '+world.getAttribute('transform'));
        copy.style.transform='';
    }
    const elements=copy.querySelectorAll('*');
    const keys=['opacity','visibility','fill','fill-opacity','stroke','stroke-opacity','stroke-width','stroke-dasharray','vector-effect',
        'stroke-linecap','stroke-linejoin','font-family','font-size','font-weight','text-anchor','dominant-baseline','paint-order'];
    board.querySelectorAll('*').forEach((source,i)=>{
        const node=elements[i];
        node.removeAttribute('tabindex');
        if(source.localName==='stop')node.style.stopColor=getComputedStyle(source).stopColor;
        if (!source.matches('g,text,circle,rect,path,ellipse')) return;
        const style=getComputedStyle(source);
        if(style.display==='none')node.setAttribute('display','none');
        if(source.matches('.caption')&&style.transform!=='none')node.setAttribute('transform',style.transform);
        for (const key of keys) {
            if(key==='vector-effect'&&style.vectorEffect!=='non-scaling-stroke')continue;
            if (key.endsWith('opacity')&&style.getPropertyValue(key)==='1') continue;
            if (key==='visibility'&&style.visibility==='visible') continue;
            if (key.startsWith('stroke-')&&style.stroke==='none') continue;
            if (key.startsWith('font-')&&source.localName!=='text') continue;
            node.setAttribute(key,style.getPropertyValue(key));
        }
    });
    copy.querySelectorAll('.hit,.target,.grip,.draft-link,.signal-mark,.area-outline,.pick-ring').forEach(el=>el.remove());
    copy.removeAttribute('style');
    copy.setAttribute('viewBox',[0,0,w,h].join(' '));
    copy.setAttribute('width',w);
    copy.setAttribute('height',h);
    const background=document.createElementNS(board.namespaceURI,'rect');
    background.setAttribute('width','100%');
    background.setAttribute('height','100%');
    background.setAttribute('fill',getComputedStyle(document.querySelector('#canvas')).backgroundColor);
    copy.prepend(background);
    return new Blob([new XMLSerializer().serializeToString(copy)],{type:'image/svg+xml;charset=utf-8'});
}

export async function exportCanvas(png) {
    const board=document.querySelector('#network .board');
    if (!board) throw Error(L('Empty canvas','当前画布为空'));
    const {clientWidth:w,clientHeight:h}=board.parentElement;
    const svg=snapshot(board,w,h);
    if (!png) return download('CAgE-Map.svg',svg);
    const image=new Image();
    image.src=URL.createObjectURL(svg);
    try {
        await image.decode();
        const canvas=document.createElement('canvas');
        const scale=Math.min(2,4096/Math.max(w,h));
        canvas.width=w*scale;
        canvas.height=h*scale;
        canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
        const data=await new Promise(resolve=>canvas.toBlob(resolve));
        if (!data) throw Error(L('Cannot export image','无法导出图片'));
        download('CAgE-Map.png',data);
    } finally { URL.revokeObjectURL(image.src); }
}
