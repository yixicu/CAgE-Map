import {btn,icon,esc} from './icons.mjs';
import {L} from './preferences.mjs';

export function locationPicker(custom=false,path='',base='') {
    const pick=window.cageDesktop&&window.ipc;
    return `<div class="location-picker">
        <div class="location-mode"><span>${L('Location','存储位置')}</span>
            <div class="location-buttons" role="group" aria-label="${L('Location','存储位置')}">
                <button type="button" data-home="default" aria-pressed="${!custom}">${L('Default','默认')}</button>
                <button type="button" data-home="custom" aria-pressed="${custom}">${L('Custom','自定义')}</button>
            </div>
        </div>
        ${base?`<small class="folder-default" title="${esc(base)}">${esc(base)}</small>`:''}
        <div class="folder-line" ${custom?'':'hidden'}>
            <input name="mapParent" aria-label="${L('Parent folder','上级文件夹')}" value="${esc(path)}" ${custom?'':'disabled'} required
                autocomplete="off" placeholder="${L('Choose an existing folder','选择现有文件夹')}">
            ${pick?btn('folder',L('Browse','浏览'),'browseFolder'):''}
        </div>
    </div>`;
}

export function bindLocation(el){
    const picker=el.querySelector('.location-picker');
    const input=picker.querySelector('input'),browse=picker.querySelector('[data-action=browseFolder]');
    const select=custom=>{
        input.disabled=!custom;
        input.parentElement.hidden=!custom;
        for(const button of picker.querySelectorAll('[data-home]'))
            button.setAttribute('aria-pressed',(button.dataset.home==='custom')===custom);
    };
    for(const button of picker.querySelectorAll('[data-home]'))button.onclick=e=>{
        e.stopPropagation();
        const custom=button.dataset.home==='custom';
        select(custom);
        if(custom){
            if(browse&&!input.value)browse.click();
            else input.focus();
        }
    };
    if(browse)browse.onclick=e=>{
        e.stopPropagation();
        if(browse.disabled)return;
        browse.disabled=true;
        window.addEventListener('cage-folder',event=>{
            browse.disabled=false;
            if(!input.isConnected)return;
            if(event.detail)input.value=event.detail;
            if(!input.value)select(false);
            else {input.focus();input.setSelectionRange(input.value.length,input.value.length);}
        },{once:true});
        window.ipc.postMessage('choose-map-folder');
    };
    return ()=>{
        if(input.disabled)return null;
        if(!input.value.trim())throw Error(L('Choose an existing folder','请选择已有文件夹'));
        return input.value.trim();
    };
}

export function storagePanel(root,{api,manage,guard}){
    let data,editing=null,parent;
    const actions={
        renameMap:L('Rename','重命名'),moveMap:L('Move','迁移'),removeMap:L('Remove','移除'),
        restoreMap:L('Restore','恢复'),eraseMap:L('Delete permanently','永久删除')
    };
    const control=(name,op,disabled=false)=>`<button type="button" data-op="${op}" aria-label="${actions[op]}" title="${actions[op]}" ${disabled?'disabled':''}>${icon(name,16)}</button>`;
    function editor(m){
        const {op}=editing;
        const value=op==='moveMap'?locationPicker(m.custom,m.custom?m.path.slice(0,Math.max(m.path.lastIndexOf('/'),m.path.lastIndexOf('\\'))+1):''):
            op==='renameMap'?`<input name="name" required aria-label="${actions[op]}" maxlength="64" value="${esc(m.name)}">`:
            op==='removeMap'?`<p>${L('Remove from the library? Files stay in place and can be restored below.','从图库移除？文件保留在原位置，可从下方恢复。')}
            ${m.id===data.active?L('Another map will open. If none are available, a blank map will be created.','将打开另一张图。没有可用图谱时会新建空图。'):''}</p>`:
            `<label>${L('This deletes all map files and history. Type the name to confirm.','将删除本图的文件和全部历史。输入图谱名称确认。')}
                <input name="confirmName" required maxlength="64" placeholder="${esc(m.name)}" autocomplete="off"></label>`;
        return `<form class="form storage-edit">${value}
            <div class="storage-actions"><button type="button" data-op="cancel">${L('Cancel','取消')}</button>
            <button type="submit" class="primary ${op==='eraseMap'?'erase':''}">${op==='moveMap'?L('Move entire map','整体迁移'):actions[op]}</button></div></form>`;
    }
    function item(m,trash){
        const current=m.id===data.active;
        const tools=trash?control('rotate','restoreMap')+control('trash','eraseMap',m.missing):
            control('edit','renameMap')+control('folder','moveMap',m.missing)+control('trash','removeMap');
        return `<div class="stored-map" data-map="${esc(m.id)}">
            <div class="storage-line"><div class="storage-info">
            <div><strong title="${esc(m.name)}">${esc(m.name)}</strong>
            ${current?`<b>${L('Open','当前')}</b>`:''}${m.missing?`<b class="offline">${L('Offline','位置不可用')}</b>`:''}</div>
            <small title="${esc(m.path)}">${esc(m.path)}</small></div>
            <div class="storage-actions">${tools}</div></div>
            ${editing?.id===m.id?editor(m):''}</div>`;
    }
    function paint(){
        root.innerHTML=`<section class="setting-group map-list"><h2>${L('Library','图库')}<small>${data.maps.length}</small></h2>
            ${data.maps.map(m=>item(m,false)).join('')}</section>
            <div class="storage-base">${icon('folder',16)}<div>${L('Default location','默认位置')}<small>${esc(data.base)}</small></div></div>
            ${data.trash.length?`<section class="setting-group map-list"><h2>${L('Removed maps','已移除图谱')}<small>${data.trash.length}</small></h2>
            ${data.trash.map(m=>item(m,true)).join('')}</section>`:''}`;
        const form=root.querySelector('form');
        if(!form)return;
        if(editing.op==='moveMap')parent=bindLocation(form);
        const input=form.querySelector('input:enabled');
        if(input){input.focus();input.select();}
        form.scrollIntoView({block:'nearest'});
    }
    async function apply(op,id,extra={}){
        const result=await manage(op,{id,...extra});
        if(!result||!root.isConnected)return;
        data=result;editing=null;paint();
    }
    root.addEventListener('click',e=>{
        e.stopPropagation();
        const op=e.target.closest('[data-op]')?.dataset.op;
        if(!op)return;
        const id=e.target.closest('[data-map]').dataset.map;
        if(op==='restoreMap')return guard(()=>apply(op,id));
        editing=op==='cancel'?null:{op,id};paint();
    });
    root.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&editing){e.stopPropagation();editing=null;paint();}
    });
    root.addEventListener('submit',e=>{
        e.stopPropagation();e.preventDefault();
        const {op,id}=editing;
        guard(()=>apply(op,id,op==='moveMap'?{parent:parent()}:Object.fromEntries(new FormData(e.target))));
    });
    guard(async()=>{
        data=await api('mapStorage');
        if(root.isConnected)paint();
    });
}
