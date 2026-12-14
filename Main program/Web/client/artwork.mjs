// Brand ink, button, pale paper, night canvas, sky, hills, sun.
const palettes={
    violet:['Iris','鸢尾','#6948b4','#7253be','#f0edff','#344256','#cec0f2','#8773ba','#ffe2a9'],
    teal:['Sea','海水','#087367','#087c70','#dbf3ef','#174044','#a6dcce','#459794','#fff1c8'],
    blue:['Azure','天蓝','#2761b5','#3164bd','#e3edff','#233e62','#b4d9f1','#668dc3','#ffefca'],
    lilies:['Water Lilies','睡莲','#326a62','#356c64','#e2f1e7','#284847','#c4d6cd','#76a794','#efb2c7'],
    harvest:['Haystacks','干草堆','#8b492b','#98512c','#faebd7','#503c3a','#f4c89b','#cb8854','#ffecab'],
    cathedral:['Rouen at Dusk','鲁昂暮色','#944564','#9a4565','#f8e5ec','#493549','#ecbdd4','#ae799a','#ffdbab'],
    starry:['Starry Night','星夜','#244f8d','#285598','#e5ebf7','#162e52','#729cce','#395f99','#ffdb69'],
    olive:['Olive Grove','橄榄林','#515f2b','#55642d','#eff1dc','#3a4530','#d8d7a6','#92a05f','#f7cd72']
};
export function paintPalette(root,key){
    const entry=Object.hasOwn(palettes,key)&&palettes[key];
    root.toggleAttribute('data-paint',!!entry&&!['blue','teal','violet'].includes(key));
    if(!entry)return;
    const names=['ink','solid','light','deep','sky','hills','sun'];
    names.forEach((name,i)=>root.style.setProperty('--art-'+name,entry[i+2]));
}
export function palettePicker(L,selected){
    return `<div class="palette-grid" role="group" aria-label="${L('Palette','配色')}">${Object.entries(palettes).map(([key,[en,zh,ink,solid,light,deep,sky,hills,sun]])=>
        `<button data-pref="accent" data-value="${key}" aria-pressed="${selected===key}">
          <svg aria-hidden="true" viewBox="0 0 112 39" preserveAspectRatio="none">
            <rect width="112" height="39" fill="${sky}"/><circle cx="82" cy="13" r="7" fill="${sun}"/>
            <path fill="${light}" opacity=".48" d="M0 14Q13 3 30 10T67 11Q44 16 0 14"/>
            <path fill="${hills}" d="M0 21Q24 8 45 17T89 18L112 12V39H0Z"/>
            <path fill="${solid}" d="M0 16Q22 19 43 26T86 26L112 22V39H0Z"/>
            <path fill="${deep}" d="M0 31Q30 35 54 29T112 26V39H0Z"/>
            <path stroke="${sun}" opacity=".85" d="M74 26h16m-11 3h9m-14 3h10"/>
          </svg><span>${L(en,zh)}</span></button>`).join('')}</div>`;
}

export function isPicture(value) {
    return typeof value==='string'&&value.length<=65536&&/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(value);
}
// Rasterize once. No file path, external resource or user-supplied markup enters the SVG.
export async function readPicture(file,L) {
    const invalid=()=>Error(L('Choose a PNG, WebP, JPEG, SVG or ICO image under 2 MiB.','请选择小于 2 MiB 的 PNG、WebP、JPEG、SVG 或 ICO 图标。'));
    if(!/\.(?:png|webp|jpe?g|svg|ico)$/i.test(file.name)||file.size>2097152)throw invalid();
    const url=URL.createObjectURL(file),image=new Image();
    try{
        image.src=url;
        await image.decode();
        const w=image.naturalWidth,h=image.naturalHeight;
        if(!w||!h||w>4096||h>4096)throw invalid();
        const canvas=document.createElement('canvas'),side=96;
        canvas.width=canvas.height=side;
        const ctx=canvas.getContext('2d'),scale=side/Math.max(w,h);
        ctx.imageSmoothingQuality='high';
        ctx.drawImage(image,(side-w*scale)/2,(side-h*scale)/2,w*scale,h*scale);
        const png=canvas.toDataURL('image/png');
        if(!isPicture(png))throw invalid();
        return png;
    }catch{throw invalid();}
    finally{URL.revokeObjectURL(url);}
}
