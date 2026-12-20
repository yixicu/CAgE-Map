import {locationPicker,bindLocation} from './storage.mjs';
import {L} from './preferences.mjs';
import {icon,btn,esc} from './icons.mjs';
import {unpackMarkdown,packedImages} from './pictures.mjs';

const limit=96*1024*1024;
const label=file=>file.name.replace(/\.[^.]+$/,'').trim();
const counts=data=>{
    const names={nodes:L('Nodes','节点'),assertions:L('Links','关系'),supports:L('Proofs','证明'),terms:L('Terms','词条')};
    return `<div class="package-counts">${Object.keys(names).map(k=>`<div><b>${data[k]?.length??data[k]??0}</b><span>${names[k]}</span></div>`).join('')}</div>`;
};

export function transfers({api,guard,modal,dialog,footer,input,editor,changeMap,base,merge,current,fields}) {
    function submit(action,run) {
        const button=dialog.querySelector('[data-action="'+action+'"]');
        if (!button) return;
        button.onclick=e=>{
            e.stopPropagation();
            const form=button.closest('form');
            if (form&&!form.reportValidity()) return;
            guard(async()=>{
                if (button.disabled) return;
                button.disabled=true;
                try {await run(form);} finally {button.disabled=false;}
            });
        };
        if (button.form) button.form.onsubmit=e=>{e.preventDefault();button.click();};
    }
    function newMap(data,name='') {
        const title=data?L('Import as new map','导入为新图谱'):L('New map','新建图谱');
        modal(title,`<form class="form">
           ${input(L('Map name','图谱名称'),'mapName',name.slice(0,64),'maxlength="64" required autofocus')}
           ${locationPicker(false,'',base())}
           ${data?counts(data)+`<small>${L('Only import trusted, approved content.','仅导入可信、已核准的内容。')}</small>`:''}
           ${footer('createMap',data?L('Import & open','导入并打开'):L('Create & open','创建并打开'))}</form>`);
        const folder=bindLocation(dialog);
        submit('createMap',form=>changeMap('newMap',{name:form.elements.mapName.value,data,parent:folder()}));
    }
    async function packageFile(source,combine) {
        let data;
        if (/\.json$/i.test(source.name)) {
            try {data=JSON.parse(await source.text());} catch {throw Error(L('Invalid JSON file','JSON 格式不正确'));}
        } else {
            const response=await fetch('/database',{method:'POST',headers:{'content-type':'application/octet-stream','x-map-id':current()},body:source});
            const received=await response.json();
            if (!response.ok) throw Error(received.error);
            data=received.result;
        }
        if (data?.format!=='CAgE.Map/1'||!['nodes','assertions','supports','terms'].every(k=>Array.isArray(data[k])))
            throw Error(L('Choose a full CAgE Map package.','请选择完整的 CAgE Map 整图包。'));
        if (!combine) return newMap(data,label(source).replace(/\.cage$/i,''));
        const check=await api('inspectGraph',{data});
        const changed=Object.values(check.counts).some(n=>n>0);
        modal(L('Merge into current map','合并至当前图谱'),`<div class="body"><strong>${esc(source.name)}</strong>
            ${counts(check.counts)}
            ${check.conflictCount?`<p>${L('Conflicting IDs','冲突 ID')} · ${check.conflictCount}</p><code>${check.conflicts.map(x=>esc(x)).join(' · ')}</code>`:
              changed?`<p>${L('Only new records are shown. Confirm to approve them in this map.','只列出新增内容。确认后将在本图核准这些记录。')}</p>`:
              `<p>${L('Already in this map.','当前图谱已包含这些内容。')}</p>`}</div>
            ${changed&&!check.conflictCount?footer('confirmGraph',L('Import & approve','导入并核准')):''}`);
        submit('confirmGraph',()=>merge(data));
    }
    async function files(mode,items) {
        if (!items.length) return;
        if (items.reduce((n,f)=>n+f.size,0)>limit) throw Error(L('Selection exceeds 96 MiB','所选文件超过 96 MiB'));
        if (mode==='map'||mode==='merge') return packageFile(items[0],mode==='merge');
        const nodes=[],images=new Map();
        for (const source of items) {
            const markdown=await unpackMarkdown(await source.text(),images);
            if (!/\.(md|markdown|txt)$/i.test(source.name)||markdown.length>4000000||markdown.includes('\0')||!markdown.trim())
                throw Error(L('Invalid text or size in ','内容或大小无效 ')+source.name);
            nodes.push({id:'n-'+crypto.randomUUID(),title:label(source).slice(0,200)||'Untitled',markdown,statements:[]});
        }
        if (mode==='single') return editor(null,null,{...nodes[0],images});
        modal(L('Import nodes','批量导入节点'),`<form class="form">
            <label>${L('Primary field','主领域')}<select name="field">${fields().map(f=>`<option ${f==='Unfiled'?'selected':''}>${esc(f)}</option>`).join('')}</select></label>
            <div class="file-list">${nodes.map(n=>`<div>${icon('file',15)} ${esc(n.title)}</div>`).join('')}</div>
            ${footer('importBatch',L('Import & approve','导入并核准')+' · '+nodes.length)}</form>`);
        submit('importBatch',async form=>{
            const field=form.elements.field.value;
            const terms=[{facet:'field',value:field},{facet:'kind',value:'Note'}];
            return merge({format:'CAgE.Map/1',terms,figures:await packedImages(images),assertions:[],supports:[],
                nodes:nodes.map(n=>({...n,facets:{field:[field],kind:['Note']}}))});
        });
    }
    function choose(mode) {
        const file=document.createElement('input');
        file.type='file';file.multiple=mode==='batch';
        file.accept=mode==='map'||mode==='merge'?'.json,.db,.sqlite,.sqlite3':'.md,.markdown,.txt';
        file.onchange=()=>guard(()=>files(mode,[...file.files]));
        file.click();
    }
    function menu() {
        const row=(sym,mode,title)=>btn(sym,title,'import-'+mode,'',title);
        modal(L('Import','导入'),`<div class="results import-options">
            ${row('library','map',L('Import as new map','导入为独立图谱'))}
            <small class="package-note">${L('Full CAgE JSON or a closed CAgE Map database','整图 JSON 或已关闭的 CAgE Map 数据库')}</small>
            ${row('file','single',L('Single node','单个节点'))}
            ${row('folder','batch',L('Multiple nodes','批量导入节点'))}
            <small class="package-note">Markdown · TXT</small>
            ${row('layers','merge',L('Merge into current map','合并至当前图谱'))}</div>`);
        for (const mode of ['map','single','batch','merge']) submit('import-'+mode,()=>choose(mode));
    }
    return {newMap,menu};
}
