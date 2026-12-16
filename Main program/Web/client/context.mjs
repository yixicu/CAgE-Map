import {esc,icon} from './icons.mjs';
import {L} from './preferences.mjs';

// The ellipsis, secondary click and keyboard all invoke the same commands.
export function contextMenu({visit,inspect,choose,connect,hide,create,copy,trace,fit,filter,dragLink}) {
    let box,anchor;
    function close(restore=false) {
        if (!box) return;
        box.remove();
        anchor?.classList.remove('menu-open');
        if (restore) anchor?.focus({preventScroll:true});
        anchor=box=null;
    }
    document.addEventListener('pointerdown',e=>{
        if (box&&!box.contains(e.target)&&!e.target.closest('[data-grip=actions]')) close();
    },true);
    document.addEventListener('keydown',e=>{
        if (box&&e.key==='Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(true); }
        if (box&&(e.ctrlKey||e.metaKey||e.altKey)) close();
    },true);
    window.addEventListener('blur',()=>close());
    function open(x,y,n,edge,current,keyboard=false,toggle=false) {
        const same=anchor&&anchor===n?.el;
        close();
        if (toggle&&same) return;
        anchor=n?.el||edge?.el;
        anchor?.classList.add('menu-open');
        const items=[];
        const add=(key,symbol,label,run,divider=false)=>items.push({key,symbol,label,run,divider});
        const endpoint=(node,side)=>add(side,side==='from'?'back':'arrow',
            (side==='from'?L('From','出发'):L('To','到达'))+' · '+node.title,
            ()=>node.group?choose(node.group):visit(node.id));
        if (n?.commands) {
            for (const command of n.commands) add(...command);
        } else if (edge) {
            add('inspect','info',edge.flow?L('Source links','查看原始联系'):L('Inspect link','查看关系依据'),()=>inspect(edge));
            endpoint(edge.a,'from');
            if (edge.a!==edge.b) endpoint(edge.b,'to');
        } else if (n?.group) {
            add('members','layers',L('Show members','查看成员'),()=>choose(n.group));
            if (n.group.exception) add('exception','file',L('Open outlier','查看偏差最大的成员'),()=>visit(n.group.exception,true));
        } else if (n) {
            add('details','book',L('View details','查看详情'),()=>visit(n.id));
            add('newtab','newtab',L('Open in new tab','在新标签页打开'),()=>visit(n.id,true));
            if (current&&current!==n.id) add('path','route',L('Path from selection','从选中节点查找路径'),()=>trace(current,n.id));
            add('link','link',L('Add link','添加关系'),()=>connect(null,n.id),true);
            add('related','add',L('New linked node','新建关联节点'),()=>create(n));
            add('copy','copy',L('Copy reference','复制内链'),()=>copy(n.id),true);
            add('hide','minus',L('Hide from view','从当前视图隐藏'),()=>hide(n.id));
        } else {
            add('new','add',L('New node','新建节点'),()=>create());
            add('filter','filter',L('View & filters','视角与筛选'),filter);
            add('fit','fit',L('Fit view','适应画布'),fit);
        }
        box=document.createElement('div');
        box.className='context-menu';
        box.setAttribute('role','menu');
        const label=(n?.title||edge?.predicate||L('Map','图谱'));
        box.setAttribute('aria-label',label);
        box.innerHTML=`<strong>${esc(label)}</strong>`+items.map(({key,symbol,label,divider})=>
            (divider?'<hr>':'')+`<button type="button" role="menuitem" data-command="${key}" tabindex="-1">
            ${icon(symbol,16)}<span>${esc(label)}</span></button>`).join('');
        document.body.append(box);
        box.style.left=Math.max(6,Math.min(x+4,innerWidth-box.offsetWidth-7))+'px';
        box.style.top=Math.max(6,Math.min(y+3,innerHeight-box.offsetHeight-7))+'px';
        const buttons=[...box.querySelectorAll('button')];
        buttons.forEach((button,i)=>{
            button.onclick=()=>{close();items[i].run();};
            if (dragLink&&items[i].key==='link') {
                button.title=L('Click or drag to another node','点击或拖动到另一个节点');
                button.onpointerdown=e=>{
                    if (e.button!==0) return;
                    e.preventDefault();
                    close();
                    dragLink(e,n);
                };
            }
        });
        box.oncontextmenu=e=>e.preventDefault();
        box.onkeydown=e=>{
            const i=buttons.indexOf(document.activeElement),last=buttons.length-1;
            const next={Home:0,End:last,ArrowDown:(i+1)%buttons.length,ArrowUp:(i+last)%buttons.length}[e.key];
            if (e.key==='Tab') {close(true);return;}
            if (typeof next==='number') {e.preventDefault();buttons[next].focus();}
        };
        if (keyboard) buttons[0].focus();
        else {box.tabIndex=-1;box.focus({preventScroll:true});}
    }
    return {open,close};
}
