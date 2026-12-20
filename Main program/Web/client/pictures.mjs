import {L} from './preferences.mjs';
import {esc} from './icons.mjs';

const MiB=1024*1024;
const syntax=/!\[([^\]\r\n]{0,240})\]\(cage-img:([a-f0-9]{64})\)/g;
const caption=name=>name.replace(/\.[^.]+$/,'').replace(/[\[\]\\\r\n]/g,' ').trim().slice(0,120)||L('Figure','插图');
let mapId;
export function bindFigures(id){mapId=id;}
const imagePath=hash=>'/figure/'+mapId+'/'+hash;

// Only this local syntax can create an img. Raw HTML and remote Markdown images stay disabled.
export function figureRule(md){
    const local=new RegExp(syntax.source,'y');
    md.inline.ruler.before('image','figure',(state,silent)=>{
        if(state.src[state.pos]!=='!'||state.linkLevel)return false;
        local.lastIndex=state.pos;
        const match=local.exec(state.src);
        if(!match||local.lastIndex>state.posMax)return false;
        if(!silent)state.push('figure','img',0).meta=match.slice(1);
        state.pos=local.lastIndex;
        return true;
    });
    md.renderer.rules.figure=(tokens,i,options,env)=>{
        const [label,hash]=tokens[i].meta,url=env.pictures?.get(hash)?.url||imagePath(hash);
        return `<button class="figure" type="button" data-action="viewFigure" aria-label="${esc(L('Enlarge','放大')+' · '+label)}"><img loading="lazy" decoding="async" src="${esc(url)}" alt="${esc(label)}"></button>`;
    };
}
const encode=blob=>new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
});
async function idOf(blob){
    const bytes=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
}
async function raster(file){
    if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>24*MiB)
        throw Error(L('Choose a PNG, JPEG or WebP up to 24 MiB.','请选择不超过 24 MiB 的 PNG、JPEG 或 WebP。'));
    const image=await createImageBitmap(file).catch(()=>{throw Error(L('Unreadable image','无法解码图片'));});
    const canvas=document.createElement('canvas');
    try{
        const ratio=Math.min(1,3072/Math.max(image.width,image.height));
        canvas.width=Math.max(1,Math.round(image.width*ratio));
        canvas.height=Math.max(1,Math.round(image.height*ratio));
        canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
        const pack=(mime,quality)=>new Promise(resolve=>canvas.toBlob(resolve,mime,quality));
        // Preserve fine lines losslessly on diagrams. Strip EXIF and rasterize only once.
        if(file.type==='image/png'&&file.size<=2*MiB){
            const png=await pack('image/png');
            if(png&&png.size<=2*MiB)return png;
        }
        for(const quality of [.94,.82,.68]){
            const webp=await pack('image/webp',quality);
            if(webp&&webp.size<=3*MiB)return webp;
        }
        throw Error(L('Please crop the image or use a smaller file.','请裁剪图片或选择更小的文件。'));
    }finally{image.close();canvas.width=canvas.height=0;}
}
// Reuse decoded pictures while typing. A template holds new markup inert until
// the previous img elements have been moved over, avoiding duplicate requests.
export function previewFigures(preview,html){
    const old=preview.querySelectorAll('.figure img');
    if(!old.length){preview.innerHTML=html;return;}
    const images=new Map();
    for(const img of old){
        const key=img.getAttribute('src');
        if(!images.has(key))images.set(key,[]);
        images.get(key).push(img);
    }
    const next=document.createElement('template');
    next.innerHTML=html;
    for(const img of next.content.querySelectorAll('.figure img')){
        const loaded=images.get(img.getAttribute('src'))?.pop();
        if(loaded){loaded.alt=img.alt;img.replaceWith(loaded);}
    }
    preview.replaceChildren(next.content);
}
export function attachPictures(el,{insert,guard,initial=new Map()}){
    const box=el.elements.markdown,items=new Map();
    let busy=false,total=0;
    const keep=(digest,blob)=>{
        if(items.has(digest))return;
        if(total+blob.size>24*MiB)throw Error(L('Save before adding more images.','请先保存，再继续添加配图。'));
        items.set(digest,{blob,url:URL.createObjectURL(blob)});total+=blob.size;
    };
    for(const [id,blob] of initial)keep(id,blob);
    async function add(files){
        if(busy||!files.length)return;
        busy=true;
        const button=el.querySelector('[data-action=picture]');
        button.disabled=true;
        try{
            const lines=[];
            for(const file of files){
                const blob=await raster(file),id=await idOf(blob);
                if(!el.isConnected)return;
                keep(id,blob);
                lines.push('!['+caption(file.name)+'](cage-img:'+id+')');
            }
            insert((box.selectionStart?'\n\n':'')+lines.join('\n\n')+'\n\n');
        }finally{busy=false;button.disabled=false;}
    }
    box.addEventListener('paste',e=>{
        const files=[...e.clipboardData.files].filter(f=>f.type.startsWith('image/'));
        if(files.length){e.preventDefault();guard(()=>add(files));}
    });
    el.addEventListener('dragover',e=>{
        if(e.dataTransfer.types.includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';}
    });
    el.addEventListener('drop',e=>{
        if(e.dataTransfer.files.length){e.preventDefault();guard(()=>add([...e.dataTransfer.files]));}
    });
    return {
        items,
        choose(){
            const file=document.createElement('input');
            file.type='file';file.accept='image/png,image/jpeg,image/webp';file.multiple=true;
            file.onchange=()=>guard(()=>add([...file.files]));
            file.click();
        },
        async collect(markdown){
            if(busy)throw Error(L('Image still processing','图片正在处理'));
            if(!items.size)return [];
            const used=new Map();
            for(const [, ,id] of markdown.matchAll(syntax)){
                if(items.has(id))used.set(id,items.get(id).blob);
            }
            return packedImages(used);
        },
        dispose(){for(const item of items.values())URL.revokeObjectURL(item.url);items.clear();}
    };
}

// A single exported Markdown file travels without an adjacent asset folder.
export async function portableMarkdown(markdown){
    const encoded=new Map();
    let size=0;
    for(const [, ,id] of markdown.matchAll(syntax)){
        if(encoded.has(id))continue;
        const response=await fetch(imagePath(id));
        if(!response.ok)throw Error(L('Missing illustration','缺少配图'));
        const blob=await response.blob();
        size+=blob.size;
        if(size>24*MiB)throw Error(L('Use Full graph package for a large illustrated note.','配图较多，请导出整图包。'));
        encoded.set(id,await encode(blob));
    }
    let length=markdown.length;
    for(const [, ,id] of markdown.matchAll(syntax)){
        length+=encoded.get(id).length;
        if(length>48*MiB)throw Error(L('Use Full graph package for repeated images.','重复配图较多，请导出整图包。'));
    }
    return markdown.replace(syntax,(_,alt,id)=>'!['+alt+']('+encoded.get(id)+')');
}
export async function unpackMarkdown(markdown,images){
    const pattern=/!\[([^\]\r\n]{0,240})\]\(data:(image\/(?:png|webp));base64,([a-zA-Z0-9+/]+={0,2})\)/g;
    const parts=[];
    let end=0,total=0;
    for(const {0:full,1:alt,2:mime,3:data,index} of markdown.matchAll(pattern)){
        if(data.length>4*MiB)throw Error(L('Embedded image too large','内嵌图片过大'));
        const blob=new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:mime});
        const id=await idOf(blob);
        if(!images.has(id))total+=blob.size;
        if(total>24*MiB)throw Error(L('Too many embedded images','内嵌配图过多'));
        images.set(id,blob);
        parts.push(markdown.slice(end,index),'!['+alt+'](cage-img:'+id+')');
        end=index+full.length;
    }
    return parts.length?parts.join('')+markdown.slice(end):markdown;
}
export async function packedImages(items){
    const result=[];
    for(const [digest,blob] of items)result.push({digest,mime:blob.type,data:(await encode(blob)).split(',')[1]});
    return result;
}
export function viewFigure(button){
    const src=button.querySelector('img'),box=document.createElement('dialog');
    box.className='figure-view';
    box.setAttribute('aria-label',src.alt||L('Figure','配图'));
    const image=src.cloneNode();
    image.loading='eager';
    const close=document.createElement('button');
    close.type='button';close.textContent='×';close.setAttribute('aria-label',L('Close','关闭'));
    box.append(image,close);
    if(src.alt){const label=document.createElement('p');label.textContent=src.alt;box.append(label);}
    box.onclick=e=>{if(e.target===image)box.classList.toggle('actual-size');else box.close();};
    box.onclose=()=>box.remove();
    document.body.append(box);box.showModal();
}
