import {L} from './preferences.mjs';
import {btn,esc,field,secondary,icon} from './icons.mjs';
import {contextMenu} from './context.mjs';
import {choices} from './choices.mjs';

export const fieldNames=n=>[field(n),...secondary(n)].join(' · ');

export function markers(n,palette) {
    const names=secondary(n);
    if (!names.length) return '';
    const label=L('Secondary fields','副领域')+' · '+names.join(' · ');
    return `<i class="field-marks" role="img" aria-label="${esc(label)}" title="${esc(label)}">${names.slice(0,3).map(f=>
        `<i style="--tone:${palette.get(f)}"></i>`).join('')}${names.length>3?'+'+(names.length-3):''}</i>`;
}

// Both the full editor and the move dialog use the same single-primary invariant.
export function chooseField(button,draft,fields,changed) {
    const key=button.dataset.key,multiple=key==='secondaryFields';
    const exclude=multiple?draft.field:undefined;
    choices(button,{label:multiple?L('Secondary fields','副领域'):L('Primary field','主领域'),
        items:[...new Set([...fields,draft.field,...draft.secondaryFields])].filter(f=>f!==exclude),
        value:draft[key],multiple,exclude,custom:120,change(value){
            if (!multiple) draft.secondaryFields=draft.secondaryFields.filter(f=>f!==value);
            draft[key]=value;
            changed();
        }});
}
export function extraFields(draft) {
    const label=L('Secondary fields','副领域');
    return btn('layers',label,'chooseMeta','class="pill extra-fields" data-key="secondaryFields"',
        (draft.secondaryFields.length?esc(draft.secondaryFields.join(' · ')):label)+icon('down',13));
}

export function outline({sidebar,api,guard,modal,dialog,footer,input,commit,visit,locate,editor,fields,order,quiet,paintSide}) {
    const menu=contextMenu({});
    const request=()=>crypto.randomUUID();
    function on(action,run) {
        const button=dialog.querySelector('[data-action="'+action+'"]');
        button.onclick=e=>{
            e.stopPropagation();
            if (!button.form||button.form.reportValidity()) guard(run);
        };
        if (button.form) button.form.onsubmit=e=>{e.preventDefault();button.click();};
        return button;
    }
    function newField() {
        modal(L('New field','新建领域'),`<form class="form">
            ${input(L('Field name','领域名称'),'field','','maxlength="120" required autofocus')}
            ${footer('createField',L('Create field','创建领域'))}</form>`);
        on('createField',()=>{
            const value=dialog.querySelector('input').value.trim();
            if (!value||order().includes(value)) throw Error(L('Enter a new field name','请填写新的领域名称'));
            return commit('term',{facet:'field',value,requestId:request()},value);
        });
    }
    function move(row) {
        const draft={field:field(row),secondaryFields:secondary(row).slice()};
        modal(L('Move to field','移动到领域'),`<div class="body"><strong>${esc(row.title)}</strong><div class="move-fields"></div></div>
            ${footer('applyFields',L('Apply','应用'))}`);
        const host=dialog.querySelector('.move-fields');
        function paint() {
            host.innerHTML=`<span>${L('Primary field','主领域')}</span>
                ${btn('folder',L('Primary field','主领域'),'chooseMeta','class="pill" data-key="field"',esc(draft.field)+icon('down',13))}
                ${extraFields(draft)}`;
        }
        paint();
        host.onclick=e=>{
            const action=e.target.closest('button');
            if (action) { e.stopPropagation();chooseField(action,draft,fields(),paint); }
        };
        on('applyFields',()=>commit('fields',{id:row.id,version:row.version,...draft,requestId:request()},draft.field));
    }
    async function trash(row) {
        const {total}=await api('affected',{id:row.id});
        modal(L('Move to Trash?','移入垃圾桶？'),`<div class="body"><strong>${esc(row.title)}</strong>
            <p>${L('Hidden links','一同隐藏的关系')} · ${total}　${L('You can restore this node and its links.','可连同节点关系一起恢复。')}</p></div>
            ${footer('moveToTrash',L('Move to Trash','移入垃圾桶'),btn('close',L('Cancel','取消'),'dismiss','autofocus',L('Cancel','取消')))}`);
        on('moveToTrash',()=>commit('trash',{nodes:[{id:row.id,version:row.version}],requestId:request()}));
    }
    async function trashList() {
        const items=await api('trashList');
        const label=L('Delete permanently','永久删除');
        modal(L('Trash','垃圾桶')+' · '+items.length,!items.length?`<div class="empty">${L('Trash is empty','垃圾桶为空')}</div>`:
            `<label class="trash-all"><input type="checkbox">${L('Select all','全选')}</label>
            <div class="trash-rows">${items.map(n=>`<label title="${esc(n.id)}"><input type="checkbox"><span>${esc(n.title)}</span></label>`).join('')}</div>
            ${footer('restoreNodes',L('Restore','恢复'),btn('trash',label,'purge','class="danger"',label))}`);
        if (!items.length) return;
        const all=dialog.querySelector('.trash-all input'),rows=[...dialog.querySelectorAll('.trash-rows input')];
        const apply=action=>{
            const nodes=items.filter((_,i)=>rows[i].checked).map(({id,version})=>({id,version}));
            if (nodes.length&&(action!=='purge'||confirm(L('Permanently delete selected nodes, links and dependent proof steps? This cannot be undone.',
                '永久删除选中节点、关联及依赖它们的证明步骤？此操作无法撤销。')+' ('+nodes.length+')'))) return commit(action,{nodes,requestId:request()});
        };
        const restore=on('restoreNodes',()=>apply('restore')),purge=on('purge',()=>apply('purge'));
        function update() {
            const n=rows.filter(r=>r.checked).length;
            all.indeterminate=n>0&&n<rows.length;
            all.checked=n===rows.length;
            restore.disabled=purge.disabled=!n;
        }
        all.onchange=()=>{for (const r of rows) r.checked=all.checked;update();};
        dialog.querySelector('.trash-rows').onchange=update;
        update();
    }
    function open(e,el,keyboard=false) {
        e.preventDefault();
        const {id}=el.dataset,rect=el.getBoundingClientRect();
        const read=run=>()=>guard(async()=>run(await api('read',{id,limit:4000000})));
        const brief=run=>()=>guard(async()=>run(await api('summary',{id})));
        const commands=[
            ['locate','focus',L('Locate on map','在图谱中定位'),()=>guard(()=>locate(id))],
            ['newtab','newtab',L('Open in new tab','在新标签页打开'),()=>visit(id,true)],
            ['edit','edit',L('Edit node','编辑节点'),read(row=>{
                if (row.statements.length) throw Error('Statement version pinned');
                editor(row);
            }),true],
            ['fields','folder',L('Move to field','移动到领域'),brief(move)],
            ['trash','trash',L('Move to Trash','移入垃圾桶'),brief(trash),true]
        ];
        menu.open(keyboard?rect.right: e.clientX,keyboard?rect.top:e.clientY,{el,title:el.title,commands},null,null,keyboard);
    }
    sidebar.oncontextmenu=e=>{
        const node=e.target.closest('.tree-node');
        if (node) open(e,node,!e.clientX&&!e.clientY);
    };
    function collapse() {
        quiet('opened',[]);
        for (const d of sidebar.querySelectorAll('details[open]')) d.open=false;
    }
    function reorder(source,index) {
        const list=order().filter(f=>f!==source);
        list.splice(Math.max(0,index),0,source);
        quiet('fieldOrder',list);
        paintSide();
        sidebar.querySelectorAll('.tree summary')[list.indexOf(source)]?.focus({preventScroll:true});
    }
    sidebar.onkeydown=e=>{
        const node=e.target.closest('.tree-node');
        if (node&&(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))) return open(e,node,true);
        const name=e.target.closest('.tree summary')?.dataset.field;
        if (!name||!e.altKey||!['ArrowUp','ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        collapse();
        reorder(name,order().indexOf(name)+(e.key==='ArrowUp'?-1:1));
    };
    // Capture on the sidebar so the source can fold while the pointer is down.
    let drag;
    sidebar.onpointerdown=e=>{
        const source=e.target.closest('.tree summary');
        if (source&&e.button===0) drag={source,tree:source.closest('.tree'),y:e.clientY,id:e.pointerId};
    };
    sidebar.onpointermove=e=>{
        if (!drag||e.pointerId!==drag.id||!(e.buttons&1)) return;
        const {source,tree}=drag;
        if (!drag.moving) {
            if (Math.abs(e.clientY-drag.y)<5) return;
            drag.moving=true;
            sidebar.setPointerCapture(e.pointerId);
            collapse();
            tree.classList.add('reordering');
            source.classList.add('lifting');
        }
        const rect=tree.getBoundingClientRect();
        if (e.clientY<rect.top+17) tree.scrollTop-=14;
        if (e.clientY>rect.bottom-17) tree.scrollTop+=14;
        const targets=[...tree.querySelectorAll('summary')].filter(s=>s!==source);
        drag.mark?.classList.remove('above','below');
        const next=targets.findIndex(s=>{const r=s.getBoundingClientRect();return r.top+r.height/2>e.clientY;});
        drag.index=next<0?targets.length:next;
        drag.mark=next<0?targets.at(-1):targets[next];
        drag.mark?.classList.add(next<0?'below':'above');
    };
    function end(e) {
        if (!drag||e&&e.pointerId!==drag.id) return;
        const {moving,source,tree,mark,index}=drag;
        drag=null;
        if (!moving) return;
        source.classList.remove('lifting');
        tree.classList.remove('reordering');
        mark?.classList.remove('above','below');
        if (e?.type==='pointerup') reorder(source.dataset.field,index);
    }
    document.addEventListener('pointerup',end,true);
    sidebar.onpointercancel=sidebar.onlostpointercapture=end;
    window.addEventListener('blur',()=>end());
    sidebar.onpointerover=e=>{
        const node=e.target.closest('.tree-node');
        if (!node||node.contains(e.relatedTarget)) return;
        const clip=node.querySelector('.title-clip'),length=clip.scrollWidth-clip.clientWidth;
        clip.style.setProperty('--slide',-length+'px');
        clip.style.setProperty('--duration',Math.max(2,length/48)+'s');
        clip.classList.toggle('long',length>2);
    };
    return {collapse,trashList,newField};
}
