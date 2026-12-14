import {L} from './preferences.mjs';
import {esc,icon} from './icons.mjs';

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
