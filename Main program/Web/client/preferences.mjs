import {paintPalette} from './artwork.mjs';
const key='cage-preferences-1';
export const defaults={
    language:'en',theme:'light',accent:'violet',canvasTheme:'dark',labelFace:'humanist',readerFace:'serif',readerSize:16,editorSize:14,
    surface:'plane',altitude:100,elevation:100,starfield:false,renderer:'auto',galaxy:100,musicAuto:true,musicVolume:45,shapes:{},mode:'network',depth:0,axis:'horizontal',spacing:100,repulsion:100,attraction:100,edgeOpacity:27,arrows:100,nodeSize:100,
    labelSize:13,importance:true,regions:true,grid:true,minimap:true,preview:true,hover:true,latexHints:true,latexBrackets:true,
    lineHeight:175,pathDepth:8,direction:'both'
};
const old=JSON.parse(localStorage.getItem(key)||'{}');
// Earlier clients stored an implicit two-hop limit even on unrestricted tabs.
if (!('axis' in old)&&old.depth===2) delete old.depth;
const legacy=localStorage.getItem('map-theme');
export const config={...defaults,...(legacy==='dark'?{theme:legacy}:{}),...old};
export const L=(en,zh)=>config.language==='zh'?zh:en;
const faces={
    humanist:'"Trebuchet MS","Segoe UI Variable","Microsoft YaHei UI",sans-serif',
    sans:'var(--sans)',serif:'Georgia,"Cambria","Noto Serif CJK SC","STSong","SimSun",serif',
    mono:'"Cascadia Mono",Consolas,"Microsoft YaHei UI",monospace'
};
const media=matchMedia('(prefers-color-scheme:dark)');
function apply() {
    const root=document.documentElement;
    root.dataset.accent=config.accent;
    paintPalette(root,config.accent);
    root.lang=L('en','zh-CN');
    root.classList.toggle('dark',config.theme==='dark'||config.theme==='system'&&media.matches);
    root.classList.toggle('light-canvas',config.canvasTheme==='light'||config.canvasTheme==='auto'&&!root.classList.contains('dark'));
    root.classList.toggle('plain',!config.grid);
    root.classList.toggle('no-map',!config.minimap);
    root.classList.toggle('no-wash',!config.regions);
    for (const [name,value] of Object.entries({
        'edge-opacity':config.edgeOpacity/100,'map-font':faces[config.labelFace],
        'read-font':faces[config.readerFace],'read-size':config.readerSize+'px',
        'edit-size':config.editorSize+'px','read-leading':config.lineHeight/100
    })) root.style.setProperty('--'+name,value);
}
export function updatePrefs(change) {
    const next=JSON.stringify({...config,...change});
    if(next.length>2000000)throw Error(L('Icon storage full. Remove an icon before adding another.','图标存储已满，请先移除部分图标。'));
    try{localStorage.setItem(key,next);}
    catch{throw Error(L('Not enough space to save preferences.','保存偏好的空间不足。'));}
    Object.assign(config,change);
    apply();
}
apply();
media.addEventListener('change',apply);
