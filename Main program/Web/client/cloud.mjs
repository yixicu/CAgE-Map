import {esc} from './icons.mjs';

// Measure the actual CJK/Latin fonts. Place high-use terms first, walking out from
// the centre. Only complete label boxes can occupy a slot and every term is unique.
function arrange(box) {
    const w=box.clientWidth,h=box.clientHeight;
    if (!w||!h) return;
    const words=[...box.children];
    const seed=+box.dataset.seed;
    const cap=Math.min(54,w*.112)*(words.length>28?.8:1);
    let placements;
    for (const scale of [1,.84,.68,.54]) {
        for (const el of words) {
            el.hidden=false;
            el.style.fontSize=Math.max(12,Math.round((14+(cap-14)*el.dataset.ratio)*scale))+'px';
        }
        const sizes=words.map(el=>el.getBoundingClientRect());
        placements=[];
        for (let i=0;i<sizes.length;i++) {
            const {width,height}=sizes[i];
            const a=width/2+3,b=height/2+3;
            const phase=(i*2.4+seed*1.93);
            for (let k=0;k<1250;k++) {
                const t=phase+k*.145,r=k/1130;
                const x=Math.cos(t)*r*w*.54,y=Math.sin(t)*r*h*.53;
                if (Math.abs(x)+a>w/2||Math.abs(y)+b>h/2) continue;
                if (placements.some(p=>Math.abs(p.x-x)<a+p.a&&Math.abs(p.y-y)<b+p.b)) continue;
                placements.push({a,b,x,y,i});break;
            }
        }
        if (words.length===placements.length) break;
    }
    words.forEach(el=>el.hidden=true);
    for (const {i,x,y} of placements) {
        const el=words[i];
        el.style.left=w/2+x+'px';el.style.top=h/2+y+'px';el.hidden=false;
    }
}
const resize=new ResizeObserver(entries=>entries.forEach(e=>arrange(e.target)));
export function cloud(box,rows,seed=0) {
    resize.disconnect();
    box.parentElement.hidden=!rows.length;
    box.dataset.seed=seed;
    const peak=Math.log1p(rows[0]?.count||1);
    box.innerHTML=rows.slice(0,48).map(({value,count},i)=>{
        const ratio=Math.log1p(count)/peak;
        const turn=(i+seed*3)%9;
        const vertical=i>1&&turn===3&&value.length<=5&&/^[\u3400-\u9fff]+$/.test(value);
        const angle=i<2||vertical?0:[-8,0,0,6,-5,4,0,0,7][turn];
        const text=esc(value);
        return `<button data-cloud="${text}" data-ratio="${ratio}" title="${text} · ${count}" aria-label="${text} · ${count}"
            class="${vertical?'vertical':''}" style="--angle:${angle}deg;--color:var(--c${i%6});font-weight:${count===0?450:ratio>.7?740:600}">${text}</button>`;
    }).join('');
    resize.observe(box);
}
