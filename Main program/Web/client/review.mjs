import {L} from './preferences.mjs';
import {esc,icon,btn} from './icons.mjs';

// Keep unmodified lines out of the DOM. Limit the edit search on long or unrelated texts.
function changes(a,b) {
    const result=[];
    const add=(label,before,after,line,was,now)=>{
        if (before!==after) result.push({label,before,after,line,was,now});
    };
    add(L('Title','标题'),a.title,b.title);
    for (const key of new Set([...Object.keys(a.facets),...Object.keys(b.facets)])) {
        const label={field:L('Primary field','主领域'),secondaryFields:L('Secondary fields','副领域'),kind:L('Type','类型'),tags:L('Tags','标签')}[key]??key;
        const list=n=>JSON.stringify(n.facets[key]??[]);
        if (list(a)!==list(b)) add(label,list(a),list(b));
    }
    if (a.markdown===b.markdown) return result;
    const before=a.markdown.split('\n'),after=b.markdown.split('\n');
    const parts=before.length+after.length<100000&&Diff.diffArrays(before,after,{maxEditLength:1800,timeout:130});
    if (!parts) {
        let i=0,j=0;
        const n=Math.min(before.length,after.length);
        while (i<n&&before[i]===after[i]) i++;
        while (j<n-i&&before.at(-1-j)===after.at(-1-j)) j++;
        add(L('Body','正文'),before.slice(i,before.length-j).join('\n'),after.slice(i,after.length-j).join('\n'),i+1,
            before.length-i-j,after.length-i-j);
        return result;
    }
    let x=0,y=0;
    for (let k=0;k<parts.length;k++) {
        if (!parts[k].removed&&!parts[k].added) {x+=parts[k].count;y+=parts[k].count;continue;}
        const left=x,right=y;
        while(k<parts.length&&(parts[k].removed||parts[k].added)) {
            if (parts[k].removed) x+=parts[k].count; else y+=parts[k].count;
            k++;
        }
        k--;
        const was=x-left,now=y-right;
        result.push({label:`L${left+1} → L${right+1}`,line:right+1,was,now,
            before:before.slice(left,x).join('\n'),after:after.slice(right,y).join('\n'),
            context:after.slice(Math.max(0,right-2),right).join('\n'),tail:after.slice(y,y+2).join('\n')});
    }
    return result;
}
function block(h) {
    const {before,after}=h;
    const words=before&&after&&before.length+after.length<6000&&Diff.diffWordsWithSpace(before,after,{maxEditLength:500,timeout:15});
    function side(plus) {
        if (h.line&&(plus?!h.now:!h.was)) return '';
        const value=words?words.filter(p=>!(plus?p.removed:p.added)).map(p=>p.removed||p.added?`<mark>${esc(p.value)}</mark>`:esc(p.value)).join(''):esc(plus?after:before);
        return `<div class="${plus?'added':'removed'}"><b>${plus?'+':'−'}</b><code>${value||' '}</code></div>`;
    }
    return `<section class="hunk"><header>${esc(h.label)}</header>${h.context?`<pre>${esc(h.context)}</pre>`:''}
        ${side(false)}${side(true)}${h.tail?`<pre>${esc(h.tail)}</pre>`:''}</section>`;
}
export function compare(host,{prior,draft},render) {
    const hunks=changes(prior,draft);
    const tabs=[L('Changes','差异'),L('Before','修改前'),L('After','修改后')];
    let at=0;
    host.innerHTML=`<div class="compare-bar"><div class="choices">${tabs.map((name,i)=>`<button data-mode="${i}">${name}</button>`).join('')}</div>
        <div class="jump" ${hunks.length?'':'hidden'}><button data-step="-1" title="${L('Previous change','上一处')}">${icon('left',16)}</button>
        <select aria-label="${L('Jump to change','跳转至差异')}">${hunks.map((h,i)=>`<option value="${i}">${i+1} / ${hunks.length} · ${esc(h.label)}</option>`).join('')}</select>
        <button data-step="1" title="${L('Next change','下一处')}">${icon('right',16)}</button></div></div>
        <div class="compare-content"></div>`;
    const target=host.lastElementChild,select=host.querySelector('select');
    function show(mode=0) {
        for (const b of host.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed',Number(b.dataset.mode)===mode);
        if (mode) target.innerHTML=render(mode===1?prior:draft);
        else if (!hunks.length) target.textContent=L('No content changes','内容没有变化');
        else {
            select.value=at;
            target.innerHTML=block(hunks[at]);
        }
        target.scrollTop=0;
    }
    select.onchange=()=>{at=+select.value;show();};
    host.onclick=e=>{
        const b=e.target.closest('button');
        if (b?.dataset.mode!==undefined) show(+b.dataset.mode);
        if (b?.dataset.step) {at=(at+Number(b.dataset.step)+hunks.length)%hunks.length;show();}
    };
    show();
}

// Keep selection bound to the displayed snapshot. Pagination and opening a diff never broaden it.
export function reviewQueue(rows,origin,preferTags=false) {
    const requests=rows.filter(r=>r.type==='tag');
    const proposals=new Map();
    for(const tag of requests)for(const {id} of tag.targets){
        if(!proposals.has(id))proposals.set(id,[]);
        proposals.get(id).push(tag.value);
    }
    const content=reviewList(rows.filter(r=>r.type!=='tag'),origin,false);
    const tags=reviewList(requests,origin,true);
    let current=requests.length&&(preferTags||!content.items.length)?tags:content;
    return {
        get items(){return current.items;},get offset(){return current.offset;},
        proposals,
        switchList(){current=current===tags?content:tags;},
        list(offset){
            const tabs=requests.length?`<div class="queue-tabs seg">
                ${[[content,L('Content','内容')],[tags,L('Tags','标签')]].map(([panel,label])=>`
                    <button data-action="queueTab" aria-pressed="${panel===current}" class="${panel===current?'on':''}"
                    ${panel===current||!panel.items.length?'disabled':''}>${label} <small>${panel.items.length}</small></button>`).join('')}
                </div>`:'';
            return tabs+current.list(offset);
        },
        bind:host=>current.bind(host),plan:(accept,single)=>current.plan(accept,single)
    };
}
function reviewList(items,origin,tagMode) {
    const size=100,chosen=new Set(),ai=items.filter(r=>r.origin==='ai'&&!r.inherited);
    const nodes=new Map(items.filter(r=>r.type==='node').map(r=>[r.id,r]));
    const removing=r=>r.type==='removeNode'||r.type==='removeLink';
    const name=r=>tagMode?r.value:r.type==='assertion'||r.type==='removeLink'?r.subjectTitle+' → '+r.objectTitle:r.title;
    const description=r=>tagMode?r.targets.length+L(r.targets.length===1?' node':' nodes',' 个节点'):
        r.type==='removeNode'?L('Move to Trash','移入垃圾桶'):
        r.type==='removeLink'?L('Revoke','撤销关系')+' · '+r.predicate:
        r.type==='assertion'?r.predicate:r.type==='edit'?L('Revision','修订'):L('New node','新节点');
    let offset=0;
    function list(start=0) {
        offset=Math.max(0,Math.min(start,size*Math.floor((items.length-1)/size)));
        if(!items.length)return `<div class="empty">${L('All caught up','没有待审核的内容')}</div>`;
        const end=Math.min(items.length,offset+size);
        const rows=items.slice(offset,end).map((r,i)=>`<div class="queue-row">
            <input type="checkbox" data-pick-row="${offset+i}" aria-label="${esc(name(r))}">
            <button data-action="review" ${removing(r)?'class="danger"':''} data-index="${offset+i}" title="${esc(name(r))}">
            ${icon(tagMode?'tag':removing(r)?'trash':r.type==='node'?'file':r.type==='edit'?'edit':'link')}
            <span>${esc(name(r))}</span><small>${r.inherited?L('Retained','继承'):origin[r.origin]} · ${esc(description(r))}</small></button></div>`).join('');
        const pager=items.length<=size?'':`<div class="queue-pager">
            ${btn('back',L('Previous page','上一页'),'inboxPage',offset?'data-index="'+(offset-size)+'"':'disabled')}
            <span>${offset+1} – ${end} / ${items.length}</span>
            ${btn('arrow',L('Next page','下一页'),'inboxPage',end<items.length?'data-index="'+end+'"':'disabled')}</div>`;
        return `<div class="queue-list">
            <div class="queue-bar"><label><input type="checkbox" data-pick-all>${L('Select all','全选')} · ${items.length}</label>
            ${ai.length&&ai.length<items.length?`<button type="button" data-only-ai>${L('Select AI','选择 AI')} · ${ai.length}</button>`:''}
            <small role="status"></small></div><div class="results">${rows}</div>
            <div class="foot">${pager}<div class="queue-actions">
            <button data-action="rejectBatch" class="danger">${tagMode?L('Reject tags','驳回标签'):L('Reject','驳回')}</button>
            <button data-action="approveBatch" class="primary">${tagMode?L('Approve tags','通过标签'):L('Approve','通过')}</button></div></div></div>`;
    }
    function bind(host) {
        if(!host)return;
        const all=host.querySelector('[data-pick-all]');
        function sync(){
            const n=chosen.size;
            all.checked=n===items.length;
            all.indeterminate=!!n&&!all.checked;
            host.querySelector('[role=status]').textContent=n?n+L(' selected',' 项已选'):'';
            for(const b of host.querySelectorAll('.queue-actions button'))b.disabled=!n;
            for(const box of host.querySelectorAll('[data-pick-row]'))box.checked=chosen.has(items[+box.dataset.pickRow]);
        }
        function pick(rows) {chosen.clear();for(const r of rows)chosen.add(r);sync();}
        host.querySelector('[data-only-ai]')?.addEventListener('click',()=>pick(ai));
        host.onchange=e=>{
            if(e.target===all)return pick(all.checked?items:[]);
            const r=items[+e.target.dataset.pickRow];
            if(!r)return;
            if(e.target.checked)chosen.add(r);else chosen.delete(r);
            sync();
        };
        sync();
    }
    function plan(accept,single) {
        const selected=new Set(single?[single]:chosen),extra=[];
        if(tagMode){
            const rows=[...selected];
            const count=new Set(rows.flatMap(r=>r.targets.map(t=>t.id))).size;
            return {tags:true,accept,items:rows.map(({type,value,stamp})=>({type,value,stamp})),
                body:`<div class="body"><div class="queue-counts">${rows.map(r=>`<span>${esc(r.value)} <b>${r.targets.length}</b></span>`).join('')}</div>
                    <small>${count} ${L('nodes · Content decisions stay unchanged.','个节点 · 内容审核状态不变。')}</small></div>`};
        }
        const include=r=>{if(r&&!selected.has(r)){extra.push(r);selected.add(r);}};
        if(accept) {
            const revisions=new Set();
            for(const r of selected) {
                if(r.type==='edit'){
                    if(revisions.has(r.id))throw Error('Competing revisions');
                    if(r.version!==r.currentVersion)throw Error('Outdated revision');
                    revisions.add(r.id);
                }
                if(r.type==='assertion'){include(nodes.get(r.subject));include(nodes.get(r.object));}
            }
        } else {
            for(const r of items)if(r.type==='assertion'&&(selected.has(nodes.get(r.subject))||selected.has(nodes.get(r.object))))include(r);
        }
        const removals=[...selected].filter(removing);
        const rows=[...selected].map(({type,id,version,batch,impact})=>({type,id,version,batch,...(impact?{impact}:{})}));
        const total=type=>rows.filter(r=>r.type===type).length;
        const counts=[['node',L('Nodes','节点')],['assertion',L('Links','关系')],['edit',L('Revisions','修订')],
            ['removeNode',L('To Trash','移入垃圾桶')],['removeLink',L('Revoke','撤销关系')]]
            .filter(([type])=>total(type)).map(([type,label])=>`<span>${label} <b>${total(type)}</b></span>`).join('');
        const why=accept?L('Required pending nodes','需要一同通过的待审节点'):L('Links depending on rejected nodes','随节点一起驳回的关系');
        const note=extra.length?`<details open class="queue-extra"><summary>${why} · ${extra.length}</summary>
            ${extra.map(r=>`<div>${esc(name(r))}</div>`).join('')}</details>`:'';
        const warn=accept&&total('edit')?`<small>${L('Links affected by changed text will need a fresh review.','正文或标题变化后，受影响的关系仍须复核。')}</small>`:'';
        const destructive=accept&&removals.length>0;
        const warning=destructive?`<details class="queue-extra" open><summary class="danger">${L('Confirm removals','确认移除')}</summary>
            ${removals.map(r=>`<div><b>${esc(description(r))} · ${esc(name(r))}</b>
            <br>${esc(r.id)} · v${r.version}${r.type==='removeNode'?' · '+r.affected+L(r.affected===1?' affected link':' affected links',' 条关联'):''}
            <br>${esc(r.reason)}</div>`).join('')}
            <small>${L('Restoring a node brings back its links except those revoked separately.','恢复节点时会找回原有关系，单独撤销的关系除外。')}</small></details>`:'';
        return {accept,items:rows,destructive,extra:extra.length,body:`<div class="body"><div class="queue-counts">${counts}</div>${warning}${note}${warn}</div>`};
    }
    return {items,list,bind,plan,get offset(){return offset;}};
}
