import {Worker} from 'node:worker_threads';
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync,rmSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {dir,library} from './runtime.mjs';
import {validate} from './catalog.mjs';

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
    await ready;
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
    const file=join(dir,'maps.json'),base=join(dir,'Maps');
    const index=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{active:'default',maps:[]};
    const first={id:'default',name:library==='review'||library.startsWith('test-sample-')?'Example':'Personal'};
    const list=()=>[first,...index.maps];
    function folder(id) {
        if (id==='default') return dir;
        if (!/^m-[a-f0-9-]{36}$/.test(id)) throw Error('Invalid map ID');
        return join(base,id);
    }
    function open(id,create=false) {
        const path=folder(id);
        if (id!=='default'&&(lstatSync(base).isSymbolicLink()||lstatSync(path).isSymbolicLink())) throw Error('Invalid map directory');
        return connect(tr,path,id==='default'&&first.name==='Example',create||id==='default');
    }
    let active=list().find(m=>m.id===index.active)??first;
    let service=await open(active.id),switching=false;
    const catalog=()=>({active:active.id,maps:list()});
    async function change(create,{id,name,data}) {
        if (service.busy()) throw Error('Map busy');
        if (create) {
            if (typeof name!=='string'||!name.trim()||name.length>64||/[\u0000-\u001f]/.test(name)) throw Error('Invalid map name');
            name=name.trim();
            if (list().some(m=>m.name.toLowerCase()===name.toLowerCase())) throw Error('Map name already exists');
            id='m-'+randomUUID();
        }
        const target=create?{id,name}:list().find(m=>m.id===id);
        if (!target) throw Error('Unknown map');
        if (target.id===active.id) return catalog();
        switching=true;
        let next,created=false;
        try {
            if (create) {
                mkdirSync(base,{recursive:true});
                if (lstatSync(base).isSymbolicLink()) throw Error('Invalid map directory');
                mkdirSync(folder(id));
                created=true;
            }
            next=await open(id,create);
            if (create&&data!==undefined) await next.run(true,'importGraph',{data,requestId:randomUUID()});
            const maps=create?[...index.maps,target]:index.maps;
            writeFileSync(file+'.tmp',JSON.stringify({active:id,maps}),{mode:0o600});
            renameSync(file+'.tmp',file);
            index.maps=maps;
            const prior=service;
            active=target;
            service=next;
            created=false;
            next=null;
            await prior.close();
            return catalog();
        } finally {
            try {
                if (next) await next.close();
                // Only this call's brand-new, unpublished UUID directory can be removed.
                if (created) rmSync(folder(id),{recursive:true,force:true,maxRetries:4});
            } finally {switching=false;}
        }
    }
    return (web,name,args,mapId='default')=>{
        if (switching) throw Error('Switching maps');
        if (web&&name==='maps') return catalog();
        if (name==='workspace') {
            validate(name,args);
            return {library,...active,bound:mapId,matched:mapId===active.id};
        }
        if (mapId!==active.id) throw Error('Active map changed');
        if (web&&(name==='newMap'||name==='switchMap')) return change(name==='newMap',args);
        return service.run(web,name,args);
    };
}
