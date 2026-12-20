import {L} from './preferences.mjs';
import {icon} from './icons.mjs';

// Shared visual vocabulary for the settings atlas and the in-map lens dialog.
export const lenses=()=>[
    ['whole',L('Whole nodes','整体节点'),L('Find clusters with strong mutual contact.','看哪些节点来往紧密。')],
    ['roles',L('Send / receive','收发角色'),L('Separate a node’s inputs and outputs.','分开观察同一节点的输入与输出。')],
    ['strength',L('Link strength','联系强度'),L('Emphasize the strongest direct links.','突出最强的直接联系。')],
    ['foundations',L('Shared foundations','共同基础'),L('Which results rely on the same premise?','哪些结果依赖同一前提？')],
    ['applications',L('Shared applications','共同应用'),L('Which premises lead to the same result?','哪些前提通向同一结果？')]
];
const surfaces=()=>[
    ['plane',L('Plane','平面'),L('Arrange branches and compare paths.','排列分支，对比推导路径。')],
    ['sphere',L('Sphere','球面'),L('Turn the globe to inspect other fields.','转动球面，查看背面的领域。')],
    ['strata',L('Strata','多层'),L('See individual nodes below and groups above.','下层看节点，上层看群组。')],
    ['universe',L('Universe','沉浸宇宙'),L('Fly to nodes and distant fields in 3D.','飞向三维空间中的节点或远方领域。')]
];
export const surfaceLabels=()=>Object.fromEntries(surfaces());
const stroke=(d,width=1.6)=>`<path d="${d}" fill="none" stroke="currentColor" stroke-width="${width}"/>`;
const spot=(x,y,r=5,other=false)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="var(--${other?'guide-gold':'brand'})" stroke="var(--paper)" stroke-width="1.6"/>`;
const dots=points=>points.map(p=>spot(...p)).join('');
function arrow(x,y,u,v){
    const d=Math.hypot(u-x,v-y);
    return `<g transform="translate(${x} ${y}) rotate(${Math.atan2(v-y,u-x)*180/Math.PI})">${stroke('M7 0H'+(d-10)+'m-5 -4 6 4-6 4')}</g>`;
}
export function diagram(key){
    let body;
    switch(key){
        case 'plane':
            body=stroke('M25 51 68 26 113 50 159 26M68 26V76L113 50 158 77')+
                dots([[25,51],[68,26],[68,76],[113,50,8],[159,26,5,true],[158,77,5,true]]);break;
        case 'sphere':
            body='<g fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="92" cy="51" r="39"/><g transform="rotate(-22 92 51)"><ellipse cx="92" cy="51" rx="39" ry="15"/><ellipse cx="92" cy="51" rx="16" ry="39"/></g></g>'+
                dots([[57,66],[83,39],[117,56],[106,17,5,true],[86,74,4,true]]);break;
        case 'strata':
            body='<g stroke="currentColor" fill="var(--brand)" fill-opacity=".09"><path d="M21 71 79 51 163 68 103 90Z"/><path d="M21 31 79 11 163 28 103 50Z"/></g>'+
                '<g stroke-dasharray="3 4">'+stroke('M60 66V30M96 77 60 30M128 69V28')+'</g>'+
                stroke('M60 66 96 77 128 69M60 30 128 28')+dots([[60,66,4],[96,77,4],[128,69,4,true],[60,30,8],[128,28,8,true]]);break;
        case 'universe':
            body='<rect x="5" y="5" width="174" height="92" fill="#141f36" rx="17"/><g fill="#badbff"><path d="M131 22l2 7 7 2-7 2-2 7-2-7-7-2 7-2Z"/>'+
                Array.from({length:28},(_,i)=>`<circle cx="${16+i*87%149}" cy="${13+i*37%75}" r="${i%4?.65:1.35}"/>`).join('')+'</g><g stroke-dasharray="4 4">'+stroke('M71 69Q110 75 131 31')+'</g><circle cx="52" cy="57" r="23" fill="#91a9f6"/><path d="M42 36a23 23 0 1 1-5 38q30-13 5-38" fill="#5266ad"/><ellipse cx="52" cy="57" rx="37" ry="8" transform="rotate(-22 52 57)" stroke="#ffd29c" fill="none" stroke-width="2"/>';break;
        case 'whole':
            body=stroke('M28 40 69 28 57 70ZM125 34 156 63 117 73ZM69 28 117 73')+
                dots([[28,40],[69,28],[57,70],[125,34,5,true],[156,63,5,true],[117,73,5,true]]);break;
        case 'roles':
            body=arrow(32,26,85,51)+arrow(32,76,85,51)+arrow(99,51,152,26)+arrow(99,51,152,76)+
                dots([[32,26],[32,76],[85,51,9],[99,51,9,true],[152,26,5,true],[152,76,5,true]]);break;
        case 'strength':
            body=stroke('M38 49 142 22M38 49 142 80',1)+stroke('M38 49H142',5)+dots([[38,49,7],[142,22,4,true],[142,49,7],[142,80,4,true]]);break;
        case 'foundations':case 'applications':{
            const pair=[[140,26],[140,76]],source=[44,51],left=key==='foundations';
            body=pair.map(p=>left?arrow(...source,...p):arrow(...p,...source)).join('')+spot(...source,8,true)+dots(pair);
            if(!left)body=`<g transform="translate(184 0) scale(-1 1)">${body}</g>`;
            break;
        }
    }
    return `<svg class="view-sketch" viewBox="0 0 184 102" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}
function mouse(side,label){
    const key=(x,on)=>`<rect x="${x}" y="6" width="12" height="16" rx="5" fill="${on?'var(--brand)':'var(--rule)'}"/>`;
    return `<div><svg viewBox="0 0 40 54" aria-hidden="true"><rect x="3" y="2" width="34" height="49" rx="16" fill="none" stroke="currentColor" stroke-width="2"/>
        ${key(7,side&1)}${key(21,side&2)}<rect x="17" y="9" width="6" height="11" rx="3" stroke="var(--paper)" fill="var(--${side?'muted':'brand'})"/></svg>${label}</div>`;
}
export function guide(){
    const strip=items=>`<div class="sketches">${items.map(([key,title,caption])=>`<div>${diagram(key)}<b>${title}</b><p>${caption}</p></div>`).join('')}</div>`;
    const tools=[
        ['down',L('Show map tools','展开图谱工具')],['fit',L('Fit the whole view','适应画布')],['focus',L('Center selection','居中选中节点')],
        ['filter',L('Filter or trace a path','筛选或查找路径')],['legend',L('Show or hide links','查看或隐藏连线')],['signals',L('Inspect potential links','查看潜在联系')],
        ['pan',L('Free pan','自由平移')],['pickArea',L('Box (B) or lasso (L)','框选 B 或套索 L')],['layers',L('Change observation scale','切换观测尺度')]
    ];
    return `<div class="atlas"><h2>${L('Surfaces','显示视图')}</h2>${strip(surfaces())}
        <h2>${L('Camera','镜头')}</h2><div class="mouse-keys">${mouse(1,L('Pan','拖动平移'))}${mouse(2,L('Turn or tilt','转向或俯仰'))}${mouse(3,L('Roll','绕视线旋转'))}${mouse(0,L('Zoom at pointer','指向缩放'))}</div>
        <h2>${L('Map controls','图谱控制')}</h2><div class="map-keys">${tools.map(([k,t])=>`<div>${icon(k)}${t}</div>`).join('')}</div>
        <h2>${L('Organization','组织视角')}</h2>${strip(lenses())}
        <h2>${L('Universe','沉浸宇宙')}</h2>
        <p>${L('Navigate → target → Fly. For a linked route, choose a start node, lock the destination and use Route → Jump or Follow. Hold Shift for an arc. Esc stops flight.','导航 → 锁定目标 → 直航。沿知识路径飞行时先选起点，再锁定终点，选择路径 → 跳跃或连续。按住 Shift 抬高跨越，Esc 停止航行。')}</p>
        <p>${L('Drag a reader by its header. Resize from any edge. Double-click the header to reset.','拖动窗口顶部移动正文，从边缘拉伸，双击顶部复位。')}</p></div>`;
}
