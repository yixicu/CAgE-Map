import {Worker} from 'node:worker_threads';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {dir,library} from './runtime.mjs';
import {validate} from './catalog.mjs';
import {loadCatalog,saveCatalog,location,base,parentFor,available,inventory,createFolder,copyMap,cleanFiles,legacy} from './map-storage.mjs';

async function connect(tr,folder,sample,create) {
    const worker=new Worker(new URL('./map-worker.mjs',import.meta.url),{
        stdout:true,workerData:{dir:folder,tr,sample,create},
        env:{...process.env,TRILIUM_DATA_DIR:folder,TEMP:folder,TMP:folder,APPDATA:folder,
            LOCALAPPDATA:folder,HOME:folder,USERPROFILE:folder}
    });
    // Keep the desktop handshake on stdout separate from asynchronous Trilium logs.
    worker.stdout.pipe(process.stderr,{end:false});
    const pending=new Map();
    let seq=0,closed=false;
    function fail(error) {
        closed=true;
        for (const task of pending.values()) task.reject(error);
        pending.clear();
    }
    const ready=new Promise((resolve,reject)=>pending.set(0,{resolve,reject}));
    worker.on('error',fail);
    worker.on('exit',()=>fail(Error('Map service stopped')));
    worker.on('message',message=>{
        const id=message.ready?0:message.seq;
        const task=pending.get(id);
        pending.delete(id);
        if (message.error) task.reject(Object.assign(Error(message.error),{field:message.field,expected:message.expected}));
        else task.resolve(message.result);
    });
    try {await ready;} catch(error){await worker.terminate();throw error;}
    return {
        busy:()=>pending.size>0,
        close:()=>worker.terminate(),
        run(web,name,args) {
            if (closed) throw Error('Map service stopped');
            const id=++seq;
            return new Promise((resolve,reject)=>{
                pending.set(id,{resolve,reject});
                worker.postMessage({seq:id,web,name,args});
            });
        }
    };
}

export async function openMaps(tr) {
    let index=loadCatalog(),switching=false,active,service;
    const describe=({id,name})=>({id,name});
    const list=()=>({active:active.id,base,maps:index.maps.map(describe)});
    function storage(){
        const entry=m=>({...describe(m),path:location(m),custom:!!m.parent,missing:!available(m)});
        return {active:active.id,base,maps:index.maps.map(entry),trash:index.trash.map(entry)};
    }
    function open(m,create=false) {
        if(!create&&!available(m))throw Error('The map folder is unavailable');
        return connect(tr,location(m),m.id==='default'&&(library==='review'||library.startsWith('test-sample-')),create);
    }
    function commit(patch){
        const next={...index,...patch};
        saveCatalog(next);
        index=next;
    }
    function title(name,except) {
        if(typeof name!=='string'||!name.trim()||name.length>64||/[\u0000-\u001f]/.test(name))throw Error('Invalid map name');
        if([...index.maps,...index.trash].some(m=>m.id!==except&&m.name.toLowerCase()===name.trim().toLowerCase()))
            throw Error('Map name already exists');
        return name.trim();
    }
    async function discard(m){
        try{await cleanFiles(m,await inventory(m));}
        catch{console.error('Unused staging folder could not be cleared');}
    }
    // Publish the new catalog only after the candidate service has opened.
    async function activate(target,patch,create=false,data) {
        let next;
        if(create)await createFolder(target);
        try {
            next=await open(target,create);
            if(data!==undefined)await next.run(true,'importGraph',{data,requestId:randomUUID()});
            commit({...patch,active:target.id});
        }catch(error){
            if(next)await next.close();
            if(create)await discard(target);
            throw error;
        }
        const prior=service;
        active=target;
        service=next;
        await prior?.close();
    }
    async function fallback(maps,trash) {
        const target=maps.find(available);
        if(target)return activate(target,{maps,trash});
        // No mounted map remains. A fresh ID keeps stale agent sessions unbound.
        let name='Untitled',i=1;
        while([...index.maps,...index.trash].some(m=>m.name.toLowerCase()===name.toLowerCase()))name='Untitled '+(++i);
        const blank={id:'m-'+randomUUID(),name};
        return activate(blank,{maps:[...maps,blank],trash},true);
    }
    active=index.maps.find(m=>m.id===index.active);
    if(index.first&&active&&!existsSync(join(dir,'document.db')))service=await open(active,true);
    else if(active&&available(active))service=await open(active);
    else if(index.first)throw Error('Cannot open the initial map');
    else await fallback(index.maps,index.trash);

    async function move(m,parent){
        const home=parentFor(parent);
        if(!legacy(m)&&home===m.parent)return storage();
        if(!available(m))throw Error('The map folder is unavailable');
        const dest={...m,parent:home,key:m.key??(m.id==='default'?'m-'+randomUUID():undefined)};
        const live=active.id===m.id;
        await createFolder(dest);
        let plan,next;
        try{
            if(live){await service.close();service=null;}
            plan=await inventory(m);
            await copyMap(m,dest,plan);
            if(live)next=await open(dest);
            commit({maps:index.maps.map(item=>item.id===m.id?dest:item)});
            if(live){service=next;active=dest;}
        }catch(error){
            if(next)await next.close();
            if(live&&!service)service=await open(m);
            await discard(dest);
            throw error;
        }
        // If old files are locked, keep the verified destination authoritative.
        try{await cleanFiles(m,plan);}
        catch{return {...storage(),retained:location(m)};}
        return storage();
    }
    async function change(action,{id,name,data,parent,confirmName}){
        if(service?.busy())throw Error('Map busy');
        if(action==='newMap'){
            const target={id:'m-'+randomUUID(),name:title(name),parent:parentFor(parent)};
            await activate(target,{maps:[...index.maps,target]},true,data);
            return list();
        }
        const removed=action==='restoreMap'||action==='eraseMap';
        const m=(removed?index.trash:index.maps).find(row=>row.id===id);
        if(!m)throw Error('Unknown map');
        if(action==='switchMap'){
            if(m.id!==active.id)await activate(m,{});
            return list();
        }
        if(action==='moveMap')return move(m,parent);
        if(action==='renameMap'){
            const item={...m,name:title(name,id)};
            commit({maps:index.maps.map(row=>row.id===id?item:row)});
            if(active.id===id)active=item;
        }
        if(action==='removeMap'){
            const maps=index.maps.filter(row=>row.id!==id),trash=[...index.trash,m];
            if(id===active.id)await fallback(maps,trash);
            else commit({maps,trash});
        }
        if(removed){
            const trash=index.trash.filter(row=>row.id!==id);
            if(action==='restoreMap')commit({maps:[...index.maps,m],trash});
            else {
                if(confirmName!==m.name)throw Error('Enter the exact map name');
                if(!available(m))throw Error('Reconnect the map folder before deleting it');
                const plan=await inventory(m),before=index.trash;
                // A read-only catalog must never leave a dangling entry after a destructive operation.
                commit({trash});
                try{await cleanFiles(m,plan);}
                catch(error){
                    if(!available(m))return {...storage(),retained:location(m)};
                    commit({trash:before});
                    throw error;
                }
            }
        }
        return storage();
    }
    const operations=new Set(['newMap','switchMap','renameMap','moveMap','removeMap','restoreMap','eraseMap']);
    return (web,name,args,mapId='default')=>{
        if(switching)throw Error('Switching maps');
        if(web&&name==='maps')return list();
        if(name==='workspace'){
            validate(name,args);
            return {library,...describe(active),bound:mapId,matched:mapId===active.id};
        }
        if(mapId!==active.id)throw Error('Active map changed');
        if(web&&name==='mapStorage')return storage();
        if(web&&operations.has(name)){
            switching=true;
            return change(name,args).finally(()=>{switching=false;});
        }
        if(!service)throw Error('Reopen this library');
        return service.run(web,name,args);
    };
}
